// persist/records.ts — versioned persisted records (L-PERSIST, C-STORAGE).
//
// Each record has one key, one schema version, an explicit atomic unit, and a
// migration chain. A record is a JSON envelope `{v, kind, data}`; legacy
// values without `v` are version 0. Loading migrates forward, validates, and
// quarantines corrupt/unknown-newer values beside the key instead of silently
// treating them as empty. A save of the current version is one `setItem` call,
// which is atomic per key for localStorage.

export interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem?(key: string): void;
}

export interface RecordSpec<T> {
  /** Kind tag stored in the envelope; guards against cross-record confusion. */
  kind: string;
  /** Storage key (may include the room id). */
  key: string;
  /** Current schema version (>= 1). */
  version: number;
  /** The invariant that must hold within this one record. */
  atomicUnit: string;
  /** fromVersion -> raw data for the next version. Version 0 is legacy/plain. */
  migrations: Record<number, (raw: unknown) => unknown>;
  validate(raw: unknown): raw is T;
  /** Policy for a record newer than this code. Default: preserve read-only. */
  newerPolicy?: "preserve" | "quarantine";
  /** Optional clock for quarantine metadata (injected by tests). */
  now?: () => number;
}

export type LoadRecordResult<T> =
  | { status: "ok"; value: T; migratedFrom?: number }
  | { status: "empty" }
  | { status: "quarantined"; reason: string; quarantineKey: string }
  | { status: "newer"; reason: string; version: number }
  | { status: "unavailable"; reason: string };

export function quarantineKeyFor(key: string): string {
  return `${key}:quarantine`;
}

export function encodeRecord<T>(spec: RecordSpec<T>, value: T): string {
  return JSON.stringify({ v: spec.version, kind: spec.kind, data: value });
}

function isObject(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === "object" && !Array.isArray(value);
}

function looksLikeEnvelope(value: unknown): value is { v: number; kind?: string; data?: unknown } {
  return isObject(value) && typeof value.v === "number" && Number.isSafeInteger(value.v) && value.v >= 0;
}

function quarantine<T>(
  storage: StorageLike,
  spec: RecordSpec<T>,
  raw: string,
  reason: string,
  write: boolean,
): LoadRecordResult<T> {
  const qKey = quarantineKeyFor(spec.key);
  if (!write) {
    // Validation-only read: report the corruption without writing a quarantine
    // copy or removing the primary record. A caller that owns a lock performs
    // the actual quarantine under that lock.
    return { status: "quarantined", reason, quarantineKey: qKey };
  }
  let saved = false;
  try {
    const body = JSON.stringify({
      key: spec.key,
      kind: spec.kind,
      reason,
      at: (spec.now ?? (() => 0))(),
      raw,
    });
    storage.setItem(qKey, body);
    saved = true;
    storage.removeItem?.(spec.key);
  } catch {
    // Keep the original record in place if quarantine could not be written.
    saved = false;
  }
  return { status: "quarantined", reason: saved ? reason : `${reason} (quarantine write failed; original preserved)`, quarantineKey: qKey };
}

export interface LoadRecordOptions {
  /**
   * Rewrite a migrated record in place. Callers that perform a cross-context
   * read before acquiring a write lock can disable this so only the locked
   * read-modify-write path persists the migration.
   */
  persistMigration?: boolean;
  /**
   * On corrupt/invalid/legacy-unmigratable data, write a quarantine copy and
   * remove the primary key. Validation-only reads set this false so they never
   * mutate storage; the owning lock path performs the quarantine instead.
   */
  quarantineWrites?: boolean;
}

export function loadRecord<T>(
  storage: StorageLike,
  spec: RecordSpec<T>,
  options: LoadRecordOptions = {},
): LoadRecordResult<T> {
  let raw: string | null;
  try {
    raw = storage.getItem(spec.key);
  } catch (error) {
    return { status: "unavailable", reason: error instanceof Error ? error.message : String(error) };
  }
  if (raw === null) return { status: "empty" };

  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch (error) {
    return quarantine(storage, spec, raw, `invalid JSON: ${error instanceof Error ? error.message : String(error)}`, options.quarantineWrites !== false);
  }

  let version: number;
  let data: unknown;
  let envelopeKind: string | undefined;
  if (looksLikeEnvelope(parsed)) {
    version = parsed.v;
    envelopeKind = parsed.kind;
    data = parsed.data;
    if (envelopeKind !== undefined && envelopeKind !== spec.kind) {
      return quarantine(storage, spec, raw, `kind mismatch: expected ${spec.kind}, got ${String(envelopeKind)}`, options.quarantineWrites !== false);
    }
  } else {
    // Legacy plain value: treated as version 0.
    version = 0;
    data = parsed;
  }

  if (version > spec.version) {
    const reason = `record version ${version} is newer than supported ${spec.version}`;
    if ((spec.newerPolicy ?? "preserve") === "quarantine") {
      return quarantine(storage, spec, raw, reason, options.quarantineWrites !== false);
    }
    return { status: "newer", reason, version };
  }

  const originalVersion = version;
  while (version < spec.version) {
    const migrate = spec.migrations[version];
    if (!migrate) {
      return quarantine(storage, spec, raw, `no migration from version ${version}`, options.quarantineWrites !== false);
    }
    try {
      data = migrate(data);
    } catch (error) {
      return quarantine(storage, spec, raw, `migration from version ${version} failed: ${error instanceof Error ? error.message : String(error)}`, options.quarantineWrites !== false);
    }
    version++;
  }

  if (!spec.validate(data)) {
    return quarantine(storage, spec, raw, "record failed validation", options.quarantineWrites !== false);
  }

  if (originalVersion !== spec.version && options.persistMigration !== false) {
    try {
      storage.setItem(spec.key, encodeRecord(spec, data));
    } catch (error) {
      // The migration result is still valid in memory; the next save retries.
      // Surface nothing as conformance: the caller may inspect storage state.
      void error;
    }
  }

  return {
    status: "ok",
    value: data,
    ...(originalVersion !== spec.version ? { migratedFrom: originalVersion } : {}),
  };
}

export function saveRecord<T>(storage: StorageLike, spec: RecordSpec<T>, value: T): void {
  if (!spec.validate(value)) {
    throw new Error(`record ${spec.kind} failed validation before save`);
  }
  // Refuse to overwrite a newer-version record with an older format.
  try {
    const existing = storage.getItem(spec.key);
    if (existing !== null) {
      const parsed = JSON.parse(existing) as unknown;
      if (looksLikeEnvelope(parsed) && parsed.v > spec.version) {
        throw new Error(`refusing to overwrite newer ${spec.kind} record (version ${parsed.v})`);
      }
    }
  } catch (error) {
    if (error instanceof Error && error.message.startsWith("refusing to overwrite")) throw error;
    // Unparseable existing data does not block writing the current format.
  }
  storage.setItem(spec.key, encodeRecord(spec, value));
}
