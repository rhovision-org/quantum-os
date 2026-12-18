// chain/authority.ts — one serialized owner for a chain signing key and its
// nonce reservations (C-SIGN, P-SERIAL).
//
// The secret and the nonce ledger live in one dedicated versioned record
// (`qos-signing-authority`), never in the node preference config or a room
// snapshot. Nonce allocation is serialized and durable: a reservation is
// persisted before the signature is released, and an unresolved reservation
// blocks further allocation until chain evidence reconciles it.
//
// Serialization is origin-wide, not per-instance: every read-modify-write runs
// under a Web Lock and reloads the record inside the lock. A browser context
// without Web Locks refuses signing/key mutations rather than trusting a
// per-tab queue.

import {
  loadRecord, saveRecord, quarantineKeyFor, type RecordSpec, type StorageLike,
} from "../state/persist/records.js";
import {
  browserLockManager, withExclusiveLease, type LockManagerLike,
} from "../state/persist/cross-tab.js";
import type { IdSource } from "../state/kernel.js";

export const AUTHORITY_RECORD_KIND = "qos.signing-authority";
export const AUTHORITY_RECORD_VERSION = 2;
export const AUTHORITY_STORAGE_KEY = "qos-signing-authority";

export interface SigningKeyEntry {
  id: string;
  secretHex: string;
  createdAt: number;
}

export type ReservationState = "reserved" | "submitted" | "confirmed" | "failed";

export interface NonceReservation {
  opId: string;
  keyId: string;
  nodeUrl: string;
  shard: string;
  nonce: number;
  state: ReservationState;
  createdAt: number;
  updatedAt: number;
  note?: string;
}

export interface SigningAuthorityState {
  keys: Record<string, SigningKeyEntry>;
  reservations: NonceReservation[];
}

export const DEFAULT_KEY_ID = "deploy";
const SECRET_RE = /^[0-9a-f]{64}$/;
const RESERVATION_STATES = new Set<ReservationState>(["reserved", "submitted", "confirmed", "failed"]);
const UNRESOLVED_STATES = new Set<ReservationState>(["reserved", "submitted"]);

export function normalizeNodeUrl(url: string): string {
  return url.trim().replace(/\/+$/, "");
}

export function validateSecretHex(secretHex: string): string {
  const normalized = secretHex.trim().replace(/^0x/i, "").toLowerCase();
  if (!SECRET_RE.test(normalized)) throw new Error("secret must be 32 bytes of base16");
  return normalized;
}

export function emptyAuthorityState(): SigningAuthorityState {
  return { keys: {}, reservations: [] };
}

function isObject(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === "object" && !Array.isArray(value);
}

export function isSigningAuthorityState(raw: unknown): raw is SigningAuthorityState {
  if (!isObject(raw) || !isObject(raw.keys) || !Array.isArray(raw.reservations)) return false;
  for (const [id, key] of Object.entries(raw.keys)) {
    if (!isObject(key) || key.id !== id || typeof key.secretHex !== "string" || !SECRET_RE.test(key.secretHex)
        || typeof key.createdAt !== "number") return false;
  }
  const seenOpIds = new Set<string>();
  for (const r of raw.reservations) {
    if (!isObject(r) || typeof r.opId !== "string" || r.opId.length === 0
        || typeof r.keyId !== "string" || typeof r.nodeUrl !== "string"
        || typeof r.shard !== "string"
        || typeof r.nonce !== "number" || !Number.isSafeInteger(r.nonce) || r.nonce < 1
        || typeof r.state !== "string" || !RESERVATION_STATES.has(r.state as ReservationState)
        || typeof r.createdAt !== "number" || typeof r.updatedAt !== "number"
        || (r.note !== undefined && typeof r.note !== "string")) return false;
    if (seenOpIds.has(r.opId)) return false;
    seenOpIds.add(r.opId);
  }
  return true;
}

/**
 * Conservative v1 -> v2 migration: earlier records could contain duplicate
 * operation IDs because the default ID counter restarted on every construction.
 * Preserve every key and reservation, keep the original ID on the unresolved
 * entry when one duplicate is unresolved so an in-flight transition still
 * addresses it, and deterministically rename the other duplicates.
 */
export function migrateAuthorityStateV1ToV2(raw: unknown): unknown {
  if (!isObject(raw) || !isObject(raw.keys) || !Array.isArray(raw.reservations)) return raw;
  const groups = new Map<string, number[]>();
  raw.reservations.forEach((entry, index) => {
    if (isObject(entry) && typeof entry.opId === "string") {
      const indices = groups.get(entry.opId) ?? [];
      indices.push(index);
      groups.set(entry.opId, indices);
    }
  });
  const reservations = raw.reservations.map((entry) =>
    (isObject(entry) ? { ...entry } : entry)) as unknown[];
  const used = new Set<string>();
  for (const [opId, indices] of groups) {
    if (indices.length === 1) used.add(opId);
  }
  for (const [opId, indices] of groups) {
    if (indices.length <= 1) continue;
    const unresolved = indices.filter((index) => {
      const entry = reservations[index];
      return isObject(entry) && typeof entry.state === "string"
        && UNRESOLVED_STATES.has(entry.state as ReservationState);
    });
    const keeper = unresolved.length === 1 ? unresolved[0] : indices[0];
    used.add(opId);
    let suffix = 1;
    for (const index of indices) {
      if (index === keeper) continue;
      let candidate = `${opId}#migrated-${suffix}`;
      while (used.has(candidate)) {
        suffix++;
        candidate = `${opId}#migrated-${suffix}`;
      }
      used.add(candidate);
      const entry = reservations[index];
      if (!isObject(entry)) continue;
      const prior = typeof entry.note === "string" && entry.note.length > 0 ? `${entry.note}; ` : "";
      entry.opId = candidate;
      entry.note = `${prior}duplicate opId migrated from ${opId}`;
      suffix++;
    }
  }
  return { ...raw, reservations };
}

export function authorityRecordSpec(options: { key?: string; now?: () => number } = {}): RecordSpec<SigningAuthorityState> {
  return {
    kind: AUTHORITY_RECORD_KIND,
    key: options.key ?? AUTHORITY_STORAGE_KEY,
    version: AUTHORITY_RECORD_VERSION,
    atomicUnit: "signing authority: key material and durable nonce reservations for one browser",
    migrations: { 1: migrateAuthorityStateV1ToV2 },
    validate: isSigningAuthorityState,
    now: options.now,
  };
}

function secureDefaultIdSource(): IdSource {
  const cryptoApi = (globalThis as unknown as {
    crypto?: { randomUUID?: () => string };
  }).crypto;
  if (!cryptoApi || typeof cryptoApi.randomUUID !== "function") {
    return {
      next() {
        throw new Error("secure operation-id source unavailable; refusing to allocate a signing reservation");
      },
    };
  }
  return { next: () => `op-${cryptoApi.randomUUID!()}` };
}

export interface AuthorityOptions {
  storage: StorageLike;
  keyId?: string;
  now?: () => number;
  idSource?: IdSource;
  recordKey?: string;
  locks?: LockManagerLike | null;
}

export interface ReserveOptions {
  nodeUrl: string;
  shard: string;
  slotNonce: number;
  /** When supplied, the deploy refuses if the stored key was replaced/cleared. */
  expectedSecretHex?: string;
}

export interface SignedReservation<T> {
  opId: string;
  nonce: number;
  keyId: string;
  reconciled: number;
  result: T;
}

export class SigningAuthority {
  readonly keyId: string;
  private _loadStatus: "ok" | "empty" | "quarantined" | "newer" | "unavailable";
  private _loadReason: string | undefined;
  private state: SigningAuthorityState;
  private readonly record: RecordSpec<SigningAuthorityState>;
  private readonly now: () => number;
  private readonly idSource: IdSource;
  private readonly locks: LockManagerLike | null;

  get loadStatus(): "ok" | "empty" | "quarantined" | "newer" | "unavailable" {
    return this._loadStatus;
  }

  get loadReason(): string | undefined {
    return this._loadReason;
  }

  constructor(private readonly options: AuthorityOptions) {
    this.keyId = options.keyId ?? DEFAULT_KEY_ID;
    this.now = options.now ?? (() => 0);
    this.idSource = options.idSource ?? secureDefaultIdSource();
    this.locks = options.locks !== undefined ? options.locks : browserLockManager();
    this.record = authorityRecordSpec({ key: options.recordKey, now: this.now });
    let loaded;
    try {
      // Validation-only read: never migrate, quarantine, or remove anything.
      loaded = loadRecord(options.storage, this.record, { persistMigration: false, quarantineWrites: false });
    } catch (error) {
      loaded = { status: "unavailable" as const, reason: error instanceof Error ? error.message : String(error) };
    }
    let state = emptyAuthorityState();
    let status: "ok" | "empty" | "quarantined" | "newer" | "unavailable";
    let reason: string | undefined;
    switch (loaded.status) {
      case "ok": status = "ok"; state = loaded.value; break;
      case "empty": status = "empty"; break;
      case "quarantined": status = "quarantined"; reason = loaded.reason; break;
      case "newer": status = "newer"; reason = loaded.reason; break;
      case "unavailable": status = "unavailable"; reason = loaded.reason; break;
    }
    let quarantinePresent = false;
    try {
      quarantinePresent = options.storage.getItem(quarantineKeyFor(this.record.key)) !== null;
    } catch {
      /* storage read error is already reflected by loadRecord */
    }
    if (quarantinePresent) {
      // A quarantined authority is never treated as an empty/fresh ledger.
      status = "quarantined";
      reason = loaded.status === "quarantined"
        ? loaded.reason
        : "unresolved signing-authority quarantine; explicit recovery required";
      state = emptyAuthorityState();
    }
    this._loadStatus = status;
    this._loadReason = reason;
    this.state = state;
  }

  /** Read the latest committed record for display/config reads without writing. */
  private readSnapshot(): SigningAuthorityState {
    let loaded;
    try {
      loaded = loadRecord(this.options.storage, this.record, { persistMigration: false, quarantineWrites: false });
    } catch {
      // Keep the last known snapshot when storage is temporarily unavailable.
      return this.state;
    }
    let quarantinePresent = false;
    try {
      quarantinePresent = this.options.storage.getItem(quarantineKeyFor(this.record.key)) !== null;
    } catch {
      // A read failure is handled as unavailable below.
    }
    if (quarantinePresent || loaded.status === "quarantined") {
      this.state = emptyAuthorityState();
      return this.state;
    }
    if (loaded.status === "ok") {
      this.state = loaded.value;
    } else if (loaded.status === "empty") {
      this.state = emptyAuthorityState();
    }
    return this.state;
  }

  /** Load the latest committed record inside the lock, refusing unsafe states. */
  private readLive(): SigningAuthorityState {
    const qKey = quarantineKeyFor(this.record.key);
    let quarantinePresent: boolean;
    try {
      quarantinePresent = this.options.storage.getItem(qKey) !== null;
    } catch (error) {
      throw new Error(`signing authority storage unavailable: ${error instanceof Error ? error.message : String(error)}`);
    }
    if (quarantinePresent) {
      // An earlier locked repair quarantined the record. Refuse signing/key
      // mutations until recoverQuarantined() explicitly resolves it.
      this.state = emptyAuthorityState();
      this._loadStatus = "quarantined";
      this._loadReason = "quarantine artifact present; explicit recovery required";
      throw new Error("signing authority record is quarantined; explicit recovery required before signing or key changes");
    }
    // Called only from inside the origin-wide lock: migration/quarantine
    // repairs are serialized with allocation and key changes.
    const loaded = loadRecord(this.options.storage, this.record);
    switch (loaded.status) {
      case "ok":
        this.state = loaded.value;
        return loaded.value;
      case "empty":
        this.state = emptyAuthorityState();
        return this.state;
      case "quarantined":
        this.state = emptyAuthorityState();
        this._loadStatus = "quarantined";
        this._loadReason = loaded.reason;
        throw new Error(`signing authority record is quarantined (${loaded.reason}); explicit recovery required before signing or key changes`);
      case "newer":
        this._loadStatus = "newer";
        this._loadReason = loaded.reason;
        throw new Error(`signing authority record is newer (version ${loaded.version}); refusing to overwrite`);
      case "unavailable":
        this._loadStatus = "unavailable";
        this._loadReason = loaded.reason;
        throw new Error(`signing authority storage unavailable: ${loaded.reason}`);
    }
  }

  private commit(next: SigningAuthorityState): void {
    saveRecord(this.options.storage, this.record, next);
    this.state = next;
  }

  /**
   * Serialize a read-modify-write across every browser context sharing this
   * origin. The record is reloaded inside the lock; a cached copy is never
   * written back.
   */
  private exclusive<T>(fn: (current: SigningAuthorityState) => T | Promise<T>): Promise<T> {
    return withExclusiveLease(this.record.key, async () => {
      const current = this.readLive();
      return fn(current);
    }, { locks: this.locks });
  }

  /**
   * Explicit recovery from a quarantined/corrupt record. Runs under the same
   * origin-wide lock as signing and key changes. The corrupt primary (if still
   * present) is quarantined under the lock, the quarantine artifact is cleared,
   * and the returned raw value is the evidence the caller chose to discard.
   * Signing and key changes remain refused until this is called.
   */
  async recoverQuarantined(): Promise<{ recovered: boolean; raw?: string; reason?: string }> {
    return withExclusiveLease(this.record.key, async () => {
      const storage = this.options.storage;
      const qKey = quarantineKeyFor(this.record.key);
      const primaryRaw = storage.getItem(this.record.key);
      const quarantineRaw = storage.getItem(qKey);
      if (primaryRaw === null && quarantineRaw === null) {
        this.state = emptyAuthorityState();
        this._loadStatus = "empty";
        this._loadReason = undefined;
        return { recovered: false };
      }
      if (primaryRaw !== null) {
        const pure = loadRecord(storage, this.record, { persistMigration: false, quarantineWrites: false });
        switch (pure.status) {
          case "ok":
            if (quarantineRaw === null) return { recovered: false };
            storage.removeItem?.(qKey);
            this.state = pure.value;
            this._loadStatus = "ok";
            this._loadReason = undefined;
            return { recovered: true, raw: quarantineRaw };
          case "empty":
            if (quarantineRaw === null) return { recovered: false };
            storage.removeItem?.(qKey);
            this.state = emptyAuthorityState();
            this._loadStatus = "empty";
            this._loadReason = undefined;
            return { recovered: true, raw: quarantineRaw };
          case "quarantined": {
            let raw = quarantineRaw;
            if (raw === null) {
              const moved = loadRecord(storage, this.record, { persistMigration: true, quarantineWrites: true });
              raw = storage.getItem(qKey);
              if (moved.status !== "quarantined" || raw === null) {
                throw new Error(`failed to quarantine corrupt signing authority record during recovery: ${moved.status}`);
              }
            } else {
              storage.removeItem?.(this.record.key);
            }
            storage.removeItem?.(qKey);
            this.state = emptyAuthorityState();
            this._loadStatus = "empty";
            this._loadReason = undefined;
            return { recovered: true, raw, reason: pure.reason };
          }
          case "newer":
            throw new Error(`signing authority record is newer (version ${pure.version}); refusing recovery overwrite`);
          case "unavailable":
            throw new Error(`signing authority storage unavailable: ${pure.reason}`);
        }
      }
      if (quarantineRaw !== null) storage.removeItem?.(qKey);
      this.state = emptyAuthorityState();
      this._loadStatus = "empty";
      this._loadReason = undefined;
      return { recovered: true, ...(quarantineRaw !== null ? { raw: quarantineRaw } : {}) };
    }, { locks: this.locks });
  }

  get secret(): string | undefined {
    return this.readSnapshot().keys[this.keyId]?.secretHex;
  }

  hasSecret(): boolean { return !!this.secret; }

  get reservations(): readonly NonceReservation[] {
    return this.readSnapshot().reservations;
  }

  unresolved(nodeUrl?: string): NonceReservation[] {
    const node = nodeUrl === undefined ? undefined : normalizeNodeUrl(nodeUrl);
    return this.readSnapshot().reservations.filter((r) =>
      (r.state === "reserved" || r.state === "submitted")
      && r.keyId === this.keyId
      && (node === undefined || r.nodeUrl === node));
  }

  async setSecret(secretHex: string): Promise<void> {
    const normalized = validateSecretHex(secretHex);
    await this.exclusive((current) => {
      const existing = current.keys[this.keyId];
      if (existing?.secretHex === normalized) return;
      const now = this.now();
      const next: SigningAuthorityState = {
        ...current,
        keys: {
          ...current.keys,
          [this.keyId]: { id: this.keyId, secretHex: normalized, createdAt: existing?.createdAt ?? now },
        },
      };
      this.commit(next);
    });
  }

  /** Adopt a legacy key only when no key is stored; never replaces an existing key. */
  async adoptSecretIfAbsent(secretHex: string): Promise<boolean> {
    const normalized = validateSecretHex(secretHex);
    return this.exclusive((current) => {
      if (Object.hasOwn(current.keys, this.keyId)) return false;
      const now = this.now();
      const next: SigningAuthorityState = {
        ...current,
        keys: {
          ...current.keys,
          [this.keyId]: { id: this.keyId, secretHex: normalized, createdAt: now },
        },
      };
      this.commit(next);
      return true;
    });
  }

  async clearSecret(): Promise<void> {
    await this.exclusive((current) => {
      if (!Object.hasOwn(current.keys, this.keyId)) return;
      const keys = { ...current.keys };
      delete keys[this.keyId];
      this.commit({ ...current, keys });
    });
  }

  /** Chain evidence: any unresolved reservation at/below the slot nonce was consumed. */
  async reconcileFromSlot(options: { nodeUrl: string; slotNonce: number }): Promise<number> {
    return this.exclusive((current) => {
      const node = normalizeNodeUrl(options.nodeUrl);
      const now = this.now();
      let reconciled = 0;
      const reservations = current.reservations.map((r) => {
        if (r.keyId !== this.keyId || r.nodeUrl !== node) return r;
        if ((r.state === "reserved" || r.state === "submitted") && options.slotNonce >= r.nonce) {
          reconciled++;
          return { ...r, state: "confirmed" as const, updatedAt: now };
        }
        return r;
      });
      if (reconciled === 0) return 0;
      this.commit({ ...current, reservations });
      return reconciled;
    });
  }

  /**
   * Allocate a durable nonce reservation and sign inside the same origin-wide
   * critical section. The reservation is persisted before `sign` is called.
   * Unresolved earlier reservations block allocation (the caller must supply
   * chain evidence via reconcileFromSlot, or the explicit-refusal markFailed).
   */
  reserveAndSign<T>(
    options: ReserveOptions,
    sign: (secretHex: string, nonce: number) => T,
  ): Promise<SignedReservation<T>> {
    return this.exclusive((current) => {
      const secret = current.keys[this.keyId]?.secretHex;
      if (!secret) throw new Error("no deploy key — /rholang key generate, or /rholang key <hex>");
      if (options.expectedSecretHex !== undefined
          && secret !== validateSecretHex(options.expectedSecretHex)) {
        throw new Error("deploy key changed in another tab; reload the config and retry");
      }
      const node = normalizeNodeUrl(options.nodeUrl);
      const now = this.now();

      let reservations = [...current.reservations];
      let reconciled = 0;
      reservations = reservations.map((r) => {
        if (r.keyId === this.keyId && r.nodeUrl === node
            && (r.state === "reserved" || r.state === "submitted")
            && options.slotNonce >= r.nonce) {
          reconciled++;
          return { ...r, state: "confirmed" as const, updatedAt: now };
        }
        return r;
      });

      const unresolved = reservations.filter((r) =>
        r.keyId === this.keyId && r.nodeUrl === node && (r.state === "reserved" || r.state === "submitted"));
      if (unresolved.length > 0) {
        throw new Error(
          `unresolved nonce reservation ${unresolved[0].nonce} (${unresolved[0].state}) for ${node}; `
          + "supply chain evidence to reconcile before allocating another nonce",
        );
      }

      const used = reservations
        .filter((r) => r.keyId === this.keyId && r.nodeUrl === node)
        .reduce((max, r) => Math.max(max, r.nonce), 0);
      const nonce = Math.max(options.slotNonce, used) + 1;
      const opId = this.idSource.next();
      if (typeof opId !== "string" || opId.length === 0) {
        throw new Error("operation id source returned an invalid id");
      }
      if (reservations.some((r) => r.opId === opId)) {
        throw new Error(`duplicate operation id ${opId}; refusing to allocate a reservation`);
      }
      const reservation: NonceReservation = {
        opId, keyId: this.keyId, nodeUrl: node, shard: options.shard,
        nonce, state: "reserved", createdAt: now, updatedAt: now,
      };
      const reservedState: SigningAuthorityState = {
        ...current,
        reservations: [...reservations, reservation],
      };
      // Write-ahead: the reservation is durable before any signature exists.
      this.commit(reservedState);

      let result: T;
      try {
        result = sign(secret, nonce);
      } catch (error) {
        // Nothing was released; release the reservation as failed and surface error.
        this.applyTransition(reservedState, opId, "failed", "signing failed");
        throw error;
      }
      return { opId, nonce, keyId: this.keyId, reconciled, result };
    });
  }

  private applyTransition(
    base: SigningAuthorityState,
    opId: string,
    state: ReservationState,
    note?: string,
  ): boolean {
    const matches = base.reservations
      .map((reservation, index) => ({ reservation, index }))
      .filter(({ reservation }) => reservation.opId === opId);
    if (matches.length === 0) return false;
    if (matches.length > 1) {
      throw new Error(`duplicate operation id ${opId} in signing authority record`);
    }
    const { reservation: current, index } = matches[0];
    if (current.state === "confirmed" || current.state === "failed") return false;
    const now = this.now();
    const reservations = [...base.reservations];
    reservations[index] = {
      ...current, state, updatedAt: now, ...(note === undefined ? {} : { note }),
    };
    this.commit({ ...base, reservations });
    return true;
  }

  private transition(opId: string, state: ReservationState, note?: string): Promise<boolean> {
    return this.exclusive((current) => this.applyTransition(current, opId, state, note));
  }

  markSubmitted(opId: string): Promise<boolean> {
    return this.transition(opId, "submitted");
  }

  markConfirmed(opId: string): Promise<boolean> {
    return this.transition(opId, "confirmed");
  }

  /** An explicit node refusal releases the reservation; ambiguous failures stay unresolved. */
  markFailed(opId: string, note = "rejected by node"): Promise<boolean> {
    return this.transition(opId, "failed", note);
  }

  /** Run an operation under the same serialized owner without allocating a nonce. */
  serialized<T>(fn: (secret: string | undefined) => T | Promise<T>): Promise<T> {
    return this.exclusive((current) => fn(current.keys[this.keyId]?.secretHex));
  }
}
