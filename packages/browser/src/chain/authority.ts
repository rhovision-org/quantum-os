// chain/authority.ts — one serialized owner for a chain signing key and its
// nonce reservations (C-SIGN, P-SERIAL).
//
// The secret and the nonce ledger live in one dedicated versioned record
// (`qos-signing-authority`), never in the node preference config or a room
// snapshot. Nonce allocation is serialized and durable: a reservation is
// persisted before the signature is released, and an unresolved reservation
// blocks further allocation until chain evidence reconciles it.

import {
  loadRecord, saveRecord, type RecordSpec, type StorageLike,
} from "../state/persist/records.js";
import type { IdSource } from "../state/kernel.js";

export const AUTHORITY_RECORD_KIND = "qos.signing-authority";
export const AUTHORITY_RECORD_VERSION = 1;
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
  for (const r of raw.reservations) {
    if (!isObject(r) || typeof r.opId !== "string" || typeof r.keyId !== "string"
        || typeof r.nodeUrl !== "string" || typeof r.shard !== "string"
        || typeof r.nonce !== "number" || !Number.isSafeInteger(r.nonce) || r.nonce < 1
        || typeof r.state !== "string" || !RESERVATION_STATES.has(r.state as ReservationState)
        || typeof r.createdAt !== "number" || typeof r.updatedAt !== "number") return false;
  }
  return true;
}

export function authorityRecordSpec(options: { key?: string; now?: () => number } = {}): RecordSpec<SigningAuthorityState> {
  return {
    kind: AUTHORITY_RECORD_KIND,
    key: options.key ?? AUTHORITY_STORAGE_KEY,
    version: AUTHORITY_RECORD_VERSION,
    atomicUnit: "signing authority: key material and durable nonce reservations for one browser",
    migrations: {},
    validate: isSigningAuthorityState,
    now: options.now,
  };
}

export interface AuthorityOptions {
  storage: StorageLike;
  keyId?: string;
  now?: () => number;
  idSource?: IdSource;
  recordKey?: string;
}

export interface ReserveOptions {
  nodeUrl: string;
  shard: string;
  slotNonce: number;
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
  readonly loadStatus: "ok" | "empty" | "quarantined" | "newer" | "unavailable";
  readonly loadReason: string | undefined;
  private state: SigningAuthorityState;
  private readonly record: RecordSpec<SigningAuthorityState>;
  private readonly now: () => number;
  private readonly idSource: IdSource;
  private readonly canWrite: boolean;
  private readonly readOnlyReason: string | undefined;
  private queue: Promise<unknown> = Promise.resolve();

  constructor(private readonly options: AuthorityOptions) {
    this.keyId = options.keyId ?? DEFAULT_KEY_ID;
    this.now = options.now ?? (() => 0);
    let seq = 0;
    this.idSource = options.idSource ?? { next: () => `op-${++seq}` };
    this.record = authorityRecordSpec({ key: options.recordKey, now: this.now });
    let loaded;
    try {
      loaded = loadRecord(options.storage, this.record);
    } catch (error) {
      loaded = { status: "unavailable" as const, reason: error instanceof Error ? error.message : String(error) };
    }
    let state = emptyAuthorityState();
    let status: SigningAuthority["loadStatus"];
    let reason: string | undefined;
    let writable = true;
    switch (loaded.status) {
      case "ok": status = "ok"; state = loaded.value; break;
      case "empty": status = "empty"; break;
      case "quarantined": status = "quarantined"; reason = loaded.reason; break;
      case "newer": status = "newer"; reason = loaded.reason; writable = false; break;
      case "unavailable": status = "unavailable"; reason = loaded.reason; writable = false; break;
    }
    this.loadStatus = status;
    this.loadReason = reason;
    this.canWrite = writable;
    this.readOnlyReason = writable ? undefined : reason;
    this.state = state;
  }

  get secret(): string | undefined {
    return this.state.keys[this.keyId]?.secretHex;
  }

  hasSecret(): boolean { return !!this.secret; }

  get reservations(): readonly NonceReservation[] {
    return this.state.reservations;
  }

  unresolved(nodeUrl?: string): NonceReservation[] {
    const node = nodeUrl === undefined ? undefined : normalizeNodeUrl(nodeUrl);
    return this.state.reservations.filter((r) =>
      (r.state === "reserved" || r.state === "submitted")
      && r.keyId === this.keyId
      && (node === undefined || r.nodeUrl === node));
  }

  /** Serialize every allocation/sign step through one owner. */
  private enqueue<T>(fn: () => T | Promise<T>): Promise<T> {
    const next = this.queue.then(fn, fn);
    this.queue = next.then(() => undefined, () => undefined);
    return next;
  }

  private persist(next: SigningAuthorityState): void {
    if (!this.canWrite) throw new Error(this.readOnlyReason ?? "signing authority is read-only");
    saveRecord(this.options.storage, this.record, next);
  }

  setSecret(secretHex: string): void {
    const normalized = validateSecretHex(secretHex);
    const now = this.now();
    const existing = this.state.keys[this.keyId];
    const next: SigningAuthorityState = {
      ...this.state,
      keys: {
        ...this.state.keys,
        [this.keyId]: { id: this.keyId, secretHex: normalized, createdAt: existing?.createdAt ?? now },
      },
    };
    this.persist(next);
    this.state = next;
  }

  clearSecret(): void {
    if (!Object.hasOwn(this.state.keys, this.keyId)) return;
    const keys = { ...this.state.keys };
    delete keys[this.keyId];
    const next: SigningAuthorityState = { ...this.state, keys };
    this.persist(next);
    this.state = next;
  }

  /** Chain evidence: any unresolved reservation at/below the slot nonce was consumed. */
  reconcileFromSlot(options: { nodeUrl: string; slotNonce: number }): number {
    const node = normalizeNodeUrl(options.nodeUrl);
    const now = this.now();
    let reconciled = 0;
    const reservations = this.state.reservations.map((r) => {
      if (r.keyId !== this.keyId || r.nodeUrl !== node) return r;
      if ((r.state === "reserved" || r.state === "submitted") && options.slotNonce >= r.nonce) {
        reconciled++;
        return { ...r, state: "confirmed" as const, updatedAt: now };
      }
      return r;
    });
    if (reconciled === 0) return 0;
    const next = { ...this.state, reservations };
    this.persist(next);
    this.state = next;
    return reconciled;
  }

  /**
   * Allocate a durable nonce reservation and sign inside the same serialized
   * critical section. The reservation is persisted before `sign` is called.
   * Unresolved earlier reservations block allocation (the caller must supply
   * chain evidence via reconcileFromSlot, or the explicit-refusal markFailed).
   */
  reserveAndSign<T>(
    options: ReserveOptions,
    sign: (secretHex: string, nonce: number) => T,
  ): Promise<SignedReservation<T>> {
    return this.enqueue(() => {
      const secret = this.secret;
      if (!secret) throw new Error("no deploy key — /rholang key generate, or /rholang key <hex>");
      const node = normalizeNodeUrl(options.nodeUrl);
      const now = this.now();

      let reservations = [...this.state.reservations];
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
      const reservation: NonceReservation = {
        opId, keyId: this.keyId, nodeUrl: node, shard: options.shard,
        nonce, state: "reserved", createdAt: now, updatedAt: now,
      };
      const reservedState: SigningAuthorityState = {
        ...this.state,
        reservations: [...reservations, reservation],
      };
      // Write-ahead: the reservation is durable before any signature exists.
      this.persist(reservedState);
      this.state = reservedState;

      let result: T;
      try {
        result = sign(secret, nonce);
      } catch (error) {
        // Nothing was released; release the reservation as failed and surface error.
        this.transition(opId, "failed", "signing failed");
        throw error;
      }
      return { opId, nonce, keyId: this.keyId, reconciled, result };
    });
  }

  private transition(opId: string, state: ReservationState, note?: string): boolean {
    const idx = this.state.reservations.findIndex((r) => r.opId === opId);
    if (idx < 0) return false;
    const current = this.state.reservations[idx];
    if (current.state === "confirmed" || current.state === "failed") return false;
    const now = this.now();
    const reservations = [...this.state.reservations];
    reservations[idx] = { ...current, state, updatedAt: now, ...(note === undefined ? {} : { note }) };
    const next = { ...this.state, reservations };
    this.persist(next);
    this.state = next;
    return true;
  }

  markSubmitted(opId: string): boolean {
    return this.transition(opId, "submitted");
  }

  markConfirmed(opId: string): boolean {
    const idx = this.state.reservations.findIndex((r) => r.opId === opId);
    if (idx < 0) return false;
    const current = this.state.reservations[idx];
    if (current.state === "confirmed") return false;
    const now = this.now();
    const reservations = [...this.state.reservations];
    reservations[idx] = { ...current, state: "confirmed", updatedAt: now };
    const next = { ...this.state, reservations };
    this.persist(next);
    this.state = next;
    return true;
  }

  /** An explicit node refusal releases the reservation; ambiguous failures stay unresolved. */
  markFailed(opId: string, note = "rejected by node"): boolean {
    return this.transition(opId, "failed", note);
  }

  /** Run an operation under the same serialized owner without allocating a nonce. */
  serialized<T>(fn: (secret: string | undefined) => T | Promise<T>): Promise<T> {
    return this.enqueue(() => fn(this.secret));
  }
}
