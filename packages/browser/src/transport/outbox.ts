// transport/outbox.ts — durable accepted intent for the control-plane outbox
// (P-RESUME, P-ORDER, C-RELAY).
//
// The outbox is keyed by this browser identity's peer id (so concurrent tabs
// have separate records) and holds sealed frames accepted for delivery while
// the signaling socket is unavailable. Acceptance persists before returning;
// capacity refusal happens before acceptance rather than silently dropping the
// oldest intent. Entries remain across reconnect/disconnect and reload; the
// transport removes an entry only after handing its frame to an open socket.
// Delivery duplicates after a crash between send and removal are harmless for
// idempotent envelopes (the application merges by identity).

import {
  loadRecord, saveRecord, type RecordSpec, type StorageLike,
} from "../state/persist/records.js";

export const OUTBOX_RECORD_KIND = "qos.transport-outbox";
export const OUTBOX_RECORD_VERSION = 1;
export const OUTBOX_DEFAULT_CAPACITY = 256;

export interface OutboxEntry {
  id: string;
  /** Hashed room id the frame belongs to. */
  roomHash: string;
  target?: string;
  /** Sealed control-plane frame ready to write to the signaling socket. */
  frame: string;
  createdAt: number;
  attempts: number;
  lastAttemptAt?: number;
}

export interface OutboxState {
  entries: OutboxEntry[];
}

export class OutboxFullError extends Error {
  constructor(readonly capacity: number) {
    super(`outbox full (capacity ${capacity})`);
    this.name = "OutboxFullError";
  }
}

export function emptyOutboxState(): OutboxState {
  return { entries: [] };
}

function isObject(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === "object" && !Array.isArray(value);
}

export function isOutboxState(raw: unknown): raw is OutboxState {
  if (!isObject(raw) || !Array.isArray(raw.entries)) return false;
  for (const e of raw.entries) {
    if (!isObject(e) || typeof e.id !== "string" || !e.id
        || typeof e.roomHash !== "string" || typeof e.frame !== "string"
        || typeof e.createdAt !== "number" || typeof e.attempts !== "number") return false;
    if (e.target !== undefined && typeof e.target !== "string") return false;
    if (e.lastAttemptAt !== undefined && typeof e.lastAttemptAt !== "number") return false;
  }
  return true;
}

export function outboxRecordSpec(options: { key: string; now?: () => number }): RecordSpec<OutboxState> {
  return {
    kind: OUTBOX_RECORD_KIND,
    key: options.key,
    version: OUTBOX_RECORD_VERSION,
    atomicUnit: "transport outbox: accepted unsent sealed frames for one browser identity",
    migrations: {},
    validate: isOutboxState,
    now: options.now,
  };
}

export interface DurableOutboxOptions {
  storage: StorageLike;
  /** Storage record key — per browser identity (peer id). */
  recordKey: string;
  capacity?: number;
  now?: () => number;
  idSource?: (() => string) | { next(): string };
}

export interface AcceptOptions {
  roomHash: string;
  frame: string;
  target?: string;
}

export class DurableOutbox {
  private readonly record: RecordSpec<OutboxState>;
  private readonly capacity: number;
  private readonly now: () => number;
  private readonly idSource: () => string;
  private seq = 0;

  constructor(private readonly options: DurableOutboxOptions) {
    this.capacity = Math.max(1, options.capacity ?? OUTBOX_DEFAULT_CAPACITY);
    this.now = options.now ?? (() => 0);
    let n = 0;
    const source = options.idSource;
    this.idSource = typeof source === "function"
      ? source
      : source && typeof source.next === "function"
        ? () => source.next()
        : () => `out-${this.now()}-${++n}`;
    this.record = outboxRecordSpec({ key: options.recordKey, now: this.now });
  }

  private read(): { state: OutboxState; writable: boolean; reason?: string } {
    let loaded;
    try {
      loaded = loadRecord(this.options.storage, this.record);
    } catch (error) {
      return { state: emptyOutboxState(), writable: false, reason: error instanceof Error ? error.message : String(error) };
    }
    switch (loaded.status) {
      case "ok": return { state: loaded.value, writable: true };
      case "empty": return { state: emptyOutboxState(), writable: true };
      case "quarantined": return { state: emptyOutboxState(), writable: true };
      case "newer":
      case "unavailable":
        return { state: emptyOutboxState(), writable: false, reason: loaded.reason };
    }
  }

  private write(state: OutboxState): void {
    saveRecord(this.options.storage, this.record, state);
  }

  /** Accept a frame before any delivery attempt; refusal throws, never drops. */
  accept(options: AcceptOptions): OutboxEntry {
    const { state, writable, reason } = this.read();
    if (!writable) throw new Error(reason ?? "outbox storage is read-only");
    if (state.entries.length >= this.capacity) throw new OutboxFullError(this.capacity);
    const entry: OutboxEntry = {
      id: this.idSource(),
      roomHash: options.roomHash,
      ...(options.target === undefined ? {} : { target: options.target }),
      frame: options.frame,
      createdAt: this.now(),
      attempts: 0,
    };
    const next: OutboxState = { entries: [...state.entries, entry] };
    this.write(next);
    return entry;
  }

  pending(roomHash?: string): OutboxEntry[] {
    const { state } = this.read();
    return state.entries
      .filter((e) => roomHash === undefined || e.roomHash === roomHash)
      .slice()
      .sort((a, b) => (a.createdAt - b.createdAt) || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  }

  count(): number {
    return this.read().state.entries.length;
  }

  markAttempt(id: string): boolean {
    const { state, writable } = this.read();
    if (!writable) return false;
    const idx = state.entries.findIndex((e) => e.id === id);
    if (idx < 0) return false;
    const entries = state.entries.slice();
    const current = entries[idx];
    entries[idx] = {
      ...current,
      attempts: current.attempts + 1,
      lastAttemptAt: this.now(),
    };
    this.write({ entries });
    return true;
  }

  /** Remove after the frame was handed to an open socket (or abandoned). */
  remove(id: string): boolean {
    const { state, writable } = this.read();
    if (!writable) return false;
    const entries = state.entries.filter((e) => e.id !== id);
    if (entries.length === state.entries.length) return false;
    this.write({ entries });
    return true;
  }

  removeForRoom(roomHash: string): number {
    const { state, writable } = this.read();
    if (!writable) return 0;
    const entries = state.entries.filter((e) => e.roomHash !== roomHash);
    const removed = state.entries.length - entries.length;
    if (removed > 0) this.write({ entries });
    return removed;
  }
}
