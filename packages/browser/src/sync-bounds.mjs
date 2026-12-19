// #387: shared browser/carrier limits for lemma and currency snapshots.
// Local resource policy, not an authorship or consensus mechanism.
export const SYNC_LIMITS = Object.freeze({
  entries: 256,
  envelopeBytes: 128 * 1024,
  entryBytes: 8192,
  storeEntries: 1024,
  storeBytes: 1024 * 1024,
  windowMs: 60_000,
  peerFrames: 64,
  peerEntries: 4096,
  peerBytes: 4 * 1024 * 1024,
  roomFrames: 128,
  roomEntries: 8192,
  roomBytes: 8 * 1024 * 1024,
  peers: 128,
  probeEntries: 1024,
});

const L = SYNC_LIMITS;
const encoder = new TextEncoder();
const bytes = (value) => encoder.encode(JSON.stringify(value)).byteLength;
const isObject = (v) => !!v && typeof v === "object" && !Array.isArray(v);
const isText = (v, max) => typeof v === "string" && v.length <= max;
const isHex = (v) => typeof v === "string" && /^[0-9a-f]{64}$/.test(v);
const isDyncapField = (v) =>
  isObject(v) &&
  Object.keys(v).length === 3 &&
  isHex(v.anchor) &&
  isHex(v.witness) &&
  Number.isSafeInteger(v.seq) &&
  v.seq > 0 &&
  v.seq <= 0xffffffff;
const optional = (v, check) => v === undefined || check(v);

export const boundedSyncKind = (kind) =>
  kind === "sync-lemmas" || kind === "sync-currencies";

function entryOK(kind, e) {
  if (!isObject(e)) return false;
  const lemma = kind === "sync-lemmas";
  const allowed = lemma
    ? ["name", "twists", "who", "cap", "dyncap", "event", "decision", "text"]
    : ["currency", "token", "issuer", "dyncap"];
  if (Object.keys(e).some((k) => !allowed.includes(k))) return false;
  if (lemma) {
    if (
      !isText(e.name, 2048) ||
      !e.name.trim() ||
      !isText(e.twists, 4096) ||
      !e.twists.trim() ||
      !optional(e.who, (v) => isText(v, 256)) ||
      !optional(e.cap, (v) => isText(v, 4096)) ||
      !optional(e.text, (v) => isText(v, 4096)) ||
      !optional(e.event, (v) => typeof v === "boolean") ||
      !optional(e.decision, (v) => typeof v === "boolean")
    ) {
      return false;
    }
  } else if (
    !isText(e.currency, 128) ||
    !e.currency.trim() ||
    !isText(e.token, 4096) ||
    !e.token.trim() ||
    !optional(e.issuer, (v) => isText(v, 256))
  ) {
    return false;
  }
  return optional(e.dyncap, isDyncapField) && bytes(e) <= L.entryBytes;
}

/** Reject the complete envelope before processing any record. Never truncate
 * an inbound signed envelope or rewrite its witness. */
export function syncCost(d) {
  if (
    !isObject(d) ||
    !boundedSyncKind(d.kind) ||
    !Array.isArray(d.entries) ||
    d.entries.length > L.entries ||
    !optional(d.dyncap, isDyncapField)
  ) {
    return null;
  }
  const allowed = ["kind", "entries", "dyncap", "_relayId", "_hops", "_from", "_relayTo"];
  if (
    Object.keys(d).some((k) => !allowed.includes(k)) ||
    !optional(d._relayId, (v) => isText(v, 512)) ||
    !optional(d._from, (v) => isText(v, 256)) ||
    !optional(d._relayTo, (v) => isText(v, 256)) ||
    !optional(d._hops, (v) => Number.isSafeInteger(v) && v >= 0 && v <= 256)
  ) {
    return null;
  }
  let total = 256; // framing overhead before a final exact check
  for (const entry of d.entries) {
    if (!entryOK(d.kind, entry)) return null;
    total += bytes(entry) + 1;
    if (total > L.envelopeBytes) return null;
  }
  const size = bytes(d);
  return size <= L.envelopeBytes
    ? { frames: 1, entries: d.entries.length, bytes: size }
    : null;
}

const zero = () => ({ frames: 0, entries: 0, bytes: 0 });
const fits = (a, b, f, e, sz) =>
  a.frames + b.frames <= f && a.entries + b.entries <= e && a.bytes + b.bytes <= sz;
const add = (a, b) => {
  a.frames += b.frames;
  a.entries += b.entries;
  a.bytes += b.bytes;
};

/** Fixed windows on a monotonic local clock; bounded peer table, no eviction
 * that lets rotating identities reset the room budget. Reconnect does not
 * clear this object. Different rooms have independent budgets. */
export class SyncBudget {
  constructor() {
    this.start = undefined;
    this.room = zero();
    this.senders = new Map();
  }

  admit(from, d, now = performance.now()) {
    if (!boundedSyncKind(d?.kind)) return true;
    if (!isText(from, 256) || !from || !Number.isFinite(now)) return false;
    if (this.start === undefined || now - this.start >= L.windowMs) {
      this.start = now;
      this.room = zero();
      this.senders.clear();
    }
    const prev = this.senders.get(from);
    if (!prev && this.senders.size >= L.peers) return false;
    const peer = prev ?? zero();
    // Count attempts before inspecting the payload. Malformed or over-budget
    // frames must not buy unlimited validation work or new sender slots.
    const attempt = { frames: 1, entries: 0, bytes: 0 };
    if (
      !fits(peer, attempt, L.peerFrames, L.peerEntries, L.peerBytes) ||
      !fits(this.room, attempt, L.roomFrames, L.roomEntries, L.roomBytes)
    ) {
      return false;
    }
    add(peer, attempt);
    add(this.room, attempt);
    this.senders.set(from, peer);
    const cost = syncCost(d);
    if (!cost) return false;
    const payload = { ...cost, frames: 0 };
    if (
      !fits(peer, payload, L.peerFrames, L.peerEntries, L.peerBytes) ||
      !fits(this.room, payload, L.roomFrames, L.roomEntries, L.roomBytes)
    ) {
      return false;
    }
    add(peer, payload);
    add(this.room, payload);
    return true;
  }
}

/** Existing local records are never evicted. Account for the entire current
 * map once per admitted batch. Rejected additions do not consume storage.
 * This bounds sync admission, not unrelated live/local writers. */
export function syncStoreBudget(store) {
  let count = store.size;
  let size = 2;
  let over = false;
  for (const item of store) {
    size += bytes(item) + 4;
    if (size >= L.storeBytes) {
      over = true;
      break;
    }
  }
  return (key, value, replace = false) => {
    const exists = store.has(key);
    if (exists && !replace) return false;
    const n = bytes([key, value]) + 4;
    const old = exists ? bytes([key, store.get(key)]) + 4 : 0;
    // Keep an oversized legacy store intact; allow only a non-growing
    // replacement if it has already exceeded the local quota.
    if (
      n > L.entryBytes + 4096 ||
      (!exists && count >= L.storeEntries) ||
      ((over || size + n - old > L.storeBytes) && (!exists || n > old))
    ) {
      return false;
    }
    if (!exists) count++;
    size += n - old;
    return true;
  };
}

/** True when the store has reached its durable sync ceiling. */
export function syncStoreAtLimit(store) {
  let count = store.size;
  let size = 2;
  for (const item of store) {
    size += bytes(item) + 4;
    if (size >= L.storeBytes) return true;
  }
  return count >= L.storeEntries;
}

/** Split locally produced snapshots before signing. Legacy valid small
 * envelopes are unchanged. Oversized records are reported, not silently
 * truncated; their local originals remain intact. */
export function syncBatches(kind, entries, refused = () => {}) {
  const out = [];
  let batch = [];
  let size = 256;
  for (const e of entries) {
    if (!entryOK(kind, e)) {
      refused();
      continue;
    }
    const n = bytes(e) + 1;
    if (batch.length >= L.entries || size + n > L.envelopeBytes - 2048) {
      out.push({ kind, entries: batch });
      batch = [];
      size = 256;
    }
    batch.push(e);
    size += n;
  }
  if (batch.length) out.push({ kind, entries: batch });
  return out;
}
