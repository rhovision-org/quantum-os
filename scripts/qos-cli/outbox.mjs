// outbox.mjs — durable file-backed outbox for Node peers (agents/daemons).
//
// Mirrors packages/browser/src/transport/outbox.ts semantics: acceptance
// persists the sealed frame before returning, capacity refusal happens before
// acceptance (never drop the oldest intent), entries survive disconnect and
// restart, and an entry is removed only after its frame is handed to an open
// signaling socket.

import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";

export const OUTBOX_VERSION = 1;
export const OUTBOX_DEFAULT_CAPACITY = 256;

export class OutboxFullError extends Error {
  constructor(capacity) {
    super(`outbox full (capacity ${capacity})`);
    this.name = "OutboxFullError";
  }
}

function atomicWrite(file, state) {
  const dir = path.dirname(file);
  fs.mkdirSync(dir, { recursive: true });
  const tmp = path.join(dir, `.${path.basename(file)}.${process.pid}.tmp`);
  fs.writeFileSync(tmp, JSON.stringify(state));
  fs.renameSync(tmp, file);
}

export function createFileOutbox(file, { capacity = OUTBOX_DEFAULT_CAPACITY, now = () => Date.now() } = {}) {
  const cap = Math.max(1, capacity);
  function load() {
    try {
      const raw = JSON.parse(fs.readFileSync(file, "utf8"));
      if (raw && raw.version === OUTBOX_VERSION && Array.isArray(raw.entries)) {
        return { version: OUTBOX_VERSION, entries: raw.entries.filter((e) => e && typeof e.id === "string" && typeof e.frame === "string") };
      }
    } catch { /* missing or corrupt: start empty */ }
    return { version: OUTBOX_VERSION, entries: [] };
  }
  function pending(roomHash) {
    // Stored order is acceptance order; preserve it even when timestamps tie.
    return load().entries.filter((e) => roomHash === undefined || e.roomHash === roomHash);
  }
  function accept({ roomHash, target, frame }) {
    if (typeof roomHash !== "string" || typeof frame !== "string" || !frame) throw new Error("outbox accept requires roomHash and frame");
    const state = load();
    if (state.entries.length >= cap) throw new OutboxFullError(cap);
    const entry = {
      id: `out-${now()}-${crypto.randomBytes(6).toString("hex")}`,
      roomHash,
      ...(target === undefined ? {} : { target }),
      frame,
      createdAt: now(),
      attempts: 0,
    };
    state.entries.push(entry);
    atomicWrite(file, state);
    return entry;
  }
  function remove(id) {
    const state = load();
    const before = state.entries.length;
    state.entries = state.entries.filter((e) => e.id !== id);
    if (state.entries.length === before) return false;
    atomicWrite(file, state);
    return true;
  }
  function markAttempt(id) {
    const state = load();
    const entry = state.entries.find((e) => e.id === id);
    if (!entry) return false;
    entry.attempts = (entry.attempts ?? 0) + 1;
    entry.lastAttemptAt = now();
    atomicWrite(file, state);
    return true;
  }
  function removeForRoom(roomHash) {
    const state = load();
    const before = state.entries.length;
    state.entries = state.entries.filter((e) => e.roomHash !== roomHash);
    if (state.entries.length === before) return 0;
    atomicWrite(file, state);
    return before - state.entries.length;
  }
  return { file, pending, accept, remove, markAttempt, removeForRoom, count: () => load().entries.length };
}
