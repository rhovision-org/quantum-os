// persist/cross-tab.ts — cross-tab coordination for per-browser records (C-STORAGE).
//
// Authoritative read-modify-write preference updates run under a Web Locks
// lease where the browser provides one (navigator.locks, atomic across tabs).
// Where Web Locks are unavailable the declared conflict rule is last-writer-
// wins: each update reads the latest committed revision immediately before
// writing and records the new monotonically increasing revision, so a stale
// tab never writes an older revision over a newer one without an observable
// result. Lease loss/refusal is visible as a rejected mutation, not silently
// ignored.

import {
  loadRecord, saveRecord, type RecordSpec, type StorageLike,
} from "./records.js";

export interface LockManagerLike {
  request<T>(
    name: string,
    options: { mode: "exclusive" | "shared" },
    callback: () => T | Promise<T>,
  ): Promise<T>;
}

export function browserLockManager(): LockManagerLike | null {
  try {
    if (typeof navigator === "undefined") return null;
    const locks = (navigator as unknown as { locks?: LockManagerLike }).locks;
    return locks && typeof locks.request === "function" ? locks : null;
  } catch {
    return null;
  }
}

export type CoordinationMode = "lease" | "last-writer-wins";

export interface CrossTabOptions {
  locks?: LockManagerLike | null;
  now?: () => number;
  tabId?: string;
}

export function tabId(): string {
  try {
    return typeof sessionStorage !== "undefined" && sessionStorage.getItem("qos-tab-id")
      || (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
        ? crypto.randomUUID()
        : `tab-${Math.random().toString(36).slice(2)}`);
  } catch {
    return "tab-local";
  }
}

/**
 * Run a read-modify-write operation under a lease if locks exist; otherwise
 * report the declared last-writer-wins mode. Callback errors propagate and the
 * lease is released by the lock manager.
 */
export async function withTabLease<T>(
  resource: string,
  fn: () => T | Promise<T>,
  options: CrossTabOptions & { locks?: LockManagerLike | null } = {},
): Promise<{ value: T; mode: CoordinationMode }> {
  const locks = options.locks !== undefined ? options.locks : browserLockManager();
  if (!locks) {
    return { value: await fn(), mode: "last-writer-wins" };
  }
  const value = await locks.request(`qos-tab-lease:${resource}`, { mode: "exclusive" }, fn);
  return { value, mode: "lease" };
}

/**
 * Run an exclusive read-modify-write under an origin-wide Web Lock, or refuse
 * when no lock manager is available. Used where a per-tab queue or a
 * last-writer-wins fallback is unsafe (for example signing authority nonce
 * reservations and key material).
 */
export async function withExclusiveLease<T>(
  resource: string,
  fn: () => T | Promise<T>,
  options: { locks?: LockManagerLike | null } = {},
): Promise<T> {
  const locks = options.locks !== undefined ? options.locks : browserLockManager();
  if (!locks) {
    throw new Error(
      `cross-tab lock unavailable for ${resource}; refusing unsafe concurrent mutation`,
    );
  }
  return locks.request(`qos-tab-lease:${resource}`, { mode: "exclusive" }, fn);
}

export interface PreferenceEnvelope<T> {
  revision: number;
  value: T;
  updatedAt: number;
  tabId: string;
}

export function preferenceRecordSpec<T>(
  kind: string,
  key: string,
  validate: (value: unknown) => value is T,
  options: { now?: () => number; tabId?: string } = {},
): RecordSpec<PreferenceEnvelope<T>> {
  const now = options.now ?? (() => 0);
  return {
    kind,
    key,
    version: 1,
    atomicUnit: `preference record ${key}`,
    migrations: {
      0: (raw) => ({ revision: 1, value: raw, updatedAt: now(), tabId: options.tabId ?? "legacy" }),
    },
    validate: (raw): raw is PreferenceEnvelope<T> => {
      if (!raw || typeof raw !== "object" || Array.isArray(raw)) return false;
      const r = raw as Record<string, unknown>;
      return typeof r.revision === "number" && Number.isSafeInteger(r.revision) && r.revision >= 0
        && typeof r.updatedAt === "number"
        && typeof r.tabId === "string"
        && validate(r.value);
    },
    now,
  };
}

export type PreferenceRead<T> =
  | { status: "ok"; value: T; revision: number }
  | { status: "empty"; value: undefined }
  | { status: "quarantined" | "newer" | "unavailable"; reason: string };

export interface PreferenceStoreOptions<T> extends CrossTabOptions {
  storage: StorageLike;
  kind: string;
  key: string;
  validate: (value: unknown) => value is T;
}

export class PreferenceStore<T> {
  private readonly record: RecordSpec<PreferenceEnvelope<T>>;
  private readonly now: () => number;
  private readonly tab: string;

  constructor(private readonly options: PreferenceStoreOptions<T>) {
    this.now = options.now ?? (() => 0);
    this.tab = options.tabId ?? tabId();
    this.record = preferenceRecordSpec(options.kind, options.key, options.validate, {
      now: this.now, tabId: this.tab,
    });
  }

  read(): PreferenceRead<T> {
    let loaded;
    try {
      loaded = loadRecord(this.options.storage, this.record);
    } catch (error) {
      return { status: "unavailable", reason: error instanceof Error ? error.message : String(error) };
    }
    if (loaded.status === "ok") return { status: "ok", value: loaded.value.value, revision: loaded.value.revision };
    if (loaded.status === "empty") return { status: "empty", value: undefined };
    if (loaded.status === "quarantined" || loaded.status === "newer" || loaded.status === "unavailable") {
      return { status: loaded.status, reason: loaded.reason };
    }
    return { status: "unavailable", reason: "unknown record status" };
  }

  /**
   * Read the latest committed value and compute the next one under a cross-tab
   * lease (or declared LWW fallback). `mutate` receives the current value (or
   * undefined when empty) and returns the next value; returning `undefined`
   * leaves the record unchanged. The result reports the coordination mode and
   * the revision written.
   */
  async mutate(
    mutate: (current: T | undefined) => T | undefined,
    options: { locks?: LockManagerLike | null } = {},
  ): Promise<{ value: T | undefined; revision: number; mode: CoordinationMode; changed: boolean }> {
    const locks = options.locks !== undefined ? options.locks : this.options.locks;
    const result = await withTabLease(this.options.key, () => {
      const current = this.read();
      if (current.status === "quarantined" || current.status === "newer" || current.status === "unavailable") {
        throw new Error(`preference ${this.options.kind} unavailable: ${current.reason}`);
      }
      const base = current.status === "ok" ? current.value : undefined;
      const revision = current.status === "ok" ? current.revision : 0;
      const next = mutate(base);
      if (next === undefined) return { value: base, revision, changed: false };
      const envelope: PreferenceEnvelope<T> = {
        revision: revision + 1,
        value: next,
        updatedAt: this.now(),
        tabId: this.tab,
      };
      saveRecord(this.options.storage, this.record, envelope);
      return { value: next, revision: envelope.revision, changed: true };
    }, { locks, now: this.now, tabId: this.tab });
    return { ...result.value, mode: result.mode };
  }
}
