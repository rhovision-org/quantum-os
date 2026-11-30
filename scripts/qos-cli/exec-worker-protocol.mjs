// exec-worker-protocol.mjs — the pure half of exec-worker.mjs.
//
// No imports and no side effects, so the relay's wire rules can be tested
// without `npm install` (scripts/qos-cli has ws + werift) and without a room.
//
// Two schemas cross this boundary:
//
//   qos-relay/1  — an APPLICATION envelope inside ordinary `{kind:"chat"}`
//                  text. It is not a `qos.event/1` type and the core never
//                  learns about it. The marker is `qos-relay/1 ` followed by
//                  canonical JSON; azoth's renderer emits exactly
//                      [<packet> <msg> <kind>] <text> qos-relay/1 {…}
//                  and its verifier splits on ` qos-relay/1 `.
//
//   qos.worker/1 — the external command's stdio contract: one JSON object per
//                  line on stdout, `{schema, id, ok, result}`, diagnostics on
//                  stderr. The relay also writes control requests in this
//                  schema on stdin; application input is forwarded verbatim as
//                  a qos-relay/1 line (the worker dispatches on `schema`).
//
// The hash convention is azoth's: canonical JSON (sorted keys, compact
// separators, UTF-8) and BLAKE2b-256. q-os event hashes are SHA-256; the relay
// computes neither and never compares the two.

export const RELAY_SCHEMA = "qos-relay/1";
export const RELAY_MARKER = "qos-relay/1 ";
export const WORKER_SCHEMA = "qos.worker/1";

/**
 * The optional classification an external tool may attach as `meta`. It lets
 * Q-OS organise tasks, claims, sign-offs and the rest instead of receiving
 * indistinguishable text. It is NOT a `qos.event/1` type, a new wire kind, or
 * an authority: the room is unchanged, and a tool that omits it still works.
 */
export const TAXONOMY_SCHEMA = "qos-relay-taxonomy/1";
export const TAXONOMY_CATEGORIES = Object.freeze([
  "announce",
  "task",          // azoth calls this a work-item
  "claim",
  "challenge",
  "sign-off",
  "verify-request",
  "verify-result",
  "decision",
]);

const ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/;
const ATTR_KEY_PATTERN = /^[A-Za-z][A-Za-z0-9._-]{0,63}$/;
const DANGEROUS_KEYS = new Set(["__proto__", "constructor", "prototype"]);
const MAX_META_BYTES = 2048;

const hasOwn = (object, key) => Object.prototype.hasOwnProperty.call(object, key);

/** The deepest container nesting in a parsed JSON value (bounded walk). */
function jsonDepth(value, depth = 0) {
  if (depth > MAX_JSON_DEPTH) return depth;
  if (Array.isArray(value)) {
    let deepest = depth;
    for (const item of value) deepest = Math.max(deepest, jsonDepth(item, depth + 1));
    return deepest;
  }
  if (value && typeof value === "object") {
    let deepest = depth;
    for (const key of Object.keys(value)) deepest = Math.max(deepest, jsonDepth(value[key], depth + 1));
    return deepest;
  }
  return depth;
}
const CONTROL_CHARS = /[\u0000-\u001f\u007f]/;
const MAX_TEXT = 256;
const MAX_ATTRS = 16;
const MAX_JSON_DEPTH = 8;

/** azoth's render.MAX_CHAT_BYTES — the packet's own chat-line contract. */
export const DEFAULT_MAX_BYTES = 4096;
/** The qos.worker/1 request-line cap. */
export const WORKER_LINE_MAX = 65536;
const MIN_MAX_BYTES = 256;
const WORKER_RESPONSE_MAX = 1024 * 1024;

const encoder = new TextEncoder();

export function utf8Length(text) {
  return encoder.encode(String(text)).length;
}

/** A room capability must never enter an external process or chat output. */
export function capTokenPresent(text) {
  return /cap:/i.test(String(text));
}

function truncateBytes(text, maxBytes) {
  const s = String(text);
  if (utf8Length(s) <= maxBytes) return s;
  if (maxBytes <= 1) return "";
  // Binary search the longest prefix that fits, leaving room for the ellipsis.
  let lo = 0;
  let hi = s.length;
  while (lo < hi) {
    const mid = Math.ceil((lo + hi) / 2);
    if (utf8Length(s.slice(0, mid)) + 3 <= maxBytes) lo = mid;
    else hi = mid - 1;
  }
  return `${s.slice(0, lo)}…`;
}

function sortValue(value, depth = 0) {
  if (depth > MAX_JSON_DEPTH) {
    throw new TypeError("JSON nesting is too deep to canonicalize");
  }
  if (Array.isArray(value)) return value.map((item) => sortValue(item, depth + 1));
  if (value && typeof value === "object") {
    // Null-prototype: a `__proto__` key stays data instead of becoming a
    // prototype setter (and is not silently dropped by `{}`).
    const out = Object.create(null);
    for (const key of Object.keys(value).sort()) {
      out[key] = sortValue(value[key], depth + 1);
    }
    return out;
  }
  if (typeof value === "number" && !Number.isFinite(value)) {
    throw new TypeError("a non-finite number has no canonical JSON form");
  }
  return value;
}

/**
 * Validate an optional `meta` taxonomy object. Absent is always fine (a tool
 * that does not opt in still works); a present one must be well-formed.
 *
 * @returns {{ok: true, meta: object|null} | {ok: false, reason: string}}
 */
export function validateRelayMeta(meta) {
  if (meta === undefined || meta === null) return { ok: true, meta: null };
  if (typeof meta !== "object" || Array.isArray(meta)) {
    return { ok: false, reason: "meta is not an object" };
  }
  for (const key of Object.keys(meta)) {
    if (DANGEROUS_KEYS.has(key)) return { ok: false, reason: `meta.${key} is not allowed` };
  }
  if (!hasOwn(meta, "schema") || meta.schema !== TAXONOMY_SCHEMA) {
    return { ok: false, reason: `meta.schema must be ${JSON.stringify(TAXONOMY_SCHEMA)}` };
  }
  if (!hasOwn(meta, "category") || !TAXONOMY_CATEGORIES.includes(meta.category)) {
    return { ok: false, reason: "meta.category is not a known taxonomy category" };
  }
  if (!hasOwn(meta, "about") || typeof meta.about !== "string" || !ID_PATTERN.test(meta.about)) {
    return { ok: false, reason: "meta.about must be the 1-128 char id of the object classified (e.g. C01)" };
  }
  if (hasOwn(meta, "in_reply_to") && (typeof meta.in_reply_to !== "string" || !ID_PATTERN.test(meta.in_reply_to))) {
    return { ok: false, reason: "meta.in_reply_to must use the same id form as meta.about" };
  }
  for (const key of ["status", "title", "owner", "checker", "signer", "verdict"]) {
    if (!hasOwn(meta, key)) continue;
    const value = meta[key];
    if (typeof value !== "string" || value.length > MAX_TEXT || CONTROL_CHARS.test(value)) {
      return { ok: false, reason: `meta.${key} must be a string of at most ${MAX_TEXT} chars without control characters` };
    }
  }
  if (hasOwn(meta, "attributes")) {
    const attributes = meta.attributes;
    if (!attributes || typeof attributes !== "object" || Array.isArray(attributes)) {
      return { ok: false, reason: "meta.attributes must be an object" };
    }
    const keys = Object.keys(attributes);
    if (keys.length > MAX_ATTRS) {
      return { ok: false, reason: `meta.attributes has more than ${MAX_ATTRS} keys` };
    }
    for (const key of keys) {
      if (!ATTR_KEY_PATTERN.test(key) || DANGEROUS_KEYS.has(key)) {
        return { ok: false, reason: `meta.attributes.${key} is not a valid key` };
      }
      const value = attributes[key];
      if (typeof value === "string") {
        if (value.length > MAX_TEXT || CONTROL_CHARS.test(value)) {
          return { ok: false, reason: `meta.attributes.${key} must be a string of at most ${MAX_TEXT} chars` };
        }
        continue;
      }
      if (typeof value === "number") {
        if (!Number.isFinite(value)) {
          return { ok: false, reason: `meta.attributes.${key} must be a finite number` };
        }
        continue;
      }
      if (typeof value !== "boolean") {
        return { ok: false, reason: `meta.attributes.${key} must be a string, number or boolean` };
      }
    }
  }
  try {
    const bytes = utf8Length(canonicalJson(meta));
    if (bytes > MAX_META_BYTES) {
      return { ok: false, reason: `meta is ${bytes} bytes (limit ${MAX_META_BYTES})` };
    }
  } catch (error) {
    return { ok: false, reason: `meta is not canonical JSON: ${error.message}` };
  }
  return { ok: true, meta };
}

/** Sorted keys, compact separators, UTF-8 — azoth's canonical.dumps. */
export function canonicalJson(value) {
  return JSON.stringify(sortValue(value));
}

/**
 * Parse a chat line that carries `qos-relay/1`. Fails closed: no marker, bad
 * JSON, an unknown schema, an over-size line or a `cap:` token is a drop.
 *
 * @returns {{ok: true, envelope: object} | {ok: false, reason: string}}
 */
export function parseRelayText(text, { maxBytes = DEFAULT_MAX_BYTES } = {}) {
  if (typeof text !== "string") return { ok: false, reason: "chat text is not a string" };
  const bytes = utf8Length(text);
  if (bytes > maxBytes) {
    return { ok: false, reason: `chat line is ${bytes} bytes (limit ${maxBytes})` };
  }
  if (capTokenPresent(text)) {
    return { ok: false, reason: "chat line contains a capability token" };
  }
  const at = text.indexOf(RELAY_MARKER);
  if (at < 0) return { ok: false, reason: "no qos-relay/1 marker" };
  let envelope;
  try {
    envelope = JSON.parse(text.slice(at + RELAY_MARKER.length));
  } catch {
    return { ok: false, reason: "relay payload is not JSON" };
  }
  if (!envelope || typeof envelope !== "object" || Array.isArray(envelope)) {
    return { ok: false, reason: "relay payload is not an object" };
  }
  if (hasOwn(envelope, "__proto__")) {
    return { ok: false, reason: "relay payload has a __proto__ key" };
  }
  if (!hasOwn(envelope, "schema") || envelope.schema !== RELAY_SCHEMA) {
    return { ok: false, reason: `unknown relay schema ${JSON.stringify(envelope.schema)}` };
  }
  if (jsonDepth(envelope) > MAX_JSON_DEPTH) {
    return { ok: false, reason: "relay payload is nested too deeply" };
  }
  const checked = validateRelayMeta(hasOwn(envelope, "meta") ? envelope.meta : null);
  if (!checked.ok) return { ok: false, reason: `meta: ${checked.reason}` };
  return { ok: true, envelope };
}

/** Build a qos-relay/1 envelope with the fields the wire names. */
export function relayEnvelope({
  packet = "",
  packet_hash = "",
  msg = "",
  kind = "",
  refs = [],
  requires_response = false,
  text = "",
  meta = null,
} = {}) {
  const envelope = {
    schema: RELAY_SCHEMA,
    packet: String(packet),
    packet_hash: String(packet_hash),
    msg: String(msg),
    kind: String(kind),
    refs: Array.isArray(refs) ? refs.map(String) : [],
    requires_response: requires_response === true,
    text: String(text),
  };
  if (meta !== null && meta !== undefined) envelope.meta = meta;
  return envelope;
}

/**
 * The one chat line the room receives for an envelope. Mirrors azoth's
 * message_text: a human sentence, then the marker, then canonical JSON.
 *
 * @returns {{ok: true, text: string} | {ok: false, reason: string}}
 */
export function chatLine(envelope, { maxBytes = DEFAULT_MAX_BYTES } = {}) {
  if (capTokenPresent(envelope?.text ?? "")) {
    return { ok: false, reason: "outbound text contains a capability token" };
  }
  const meta = envelope && typeof envelope === "object" && hasOwn(envelope, "meta") ? envelope.meta : null;
  const checked = validateRelayMeta(meta);
  if (!checked.ok) return { ok: false, reason: `meta: ${checked.reason}` };
  let json;
  try {
    json = canonicalJson(envelope);
  } catch (error) {
    return { ok: false, reason: `not canonical JSON: ${error.message}` };
  }
  if (capTokenPresent(json)) {
    return { ok: false, reason: "outbound envelope contains a capability token" };
  }
  const head = `[${envelope?.packet ?? "?"} ${envelope?.msg ?? "?"} ${envelope?.kind ?? "?"}] ${envelope?.text ?? ""} `;
  const line = `${head}${RELAY_MARKER}${json}`;
  const bytes = utf8Length(line);
  if (bytes > maxBytes) {
    return { ok: false, reason: `chat line is ${bytes} bytes (limit ${maxBytes})` };
  }
  return { ok: true, text: line };
}

/** A qos.worker/1 control request. */
export function workerRequest(id, op, args = {}) {
  return { schema: WORKER_SCHEMA, id: String(id), op: String(op), args };
}

/**
 * The relay derives the response kind from the request it answered, so the
 * worker need not know the room's vocabulary.
 */
export function deriveResultKind(kind) {
  if (!kind) return "result";
  const k = String(kind);
  if (k === "verify" || k === "verify-request" || k === "challenge") return "verify-result";
  if (k === "render") return "render-result";
  return k.endsWith("-result") ? k : `${k}-result`;
}

/** A one-line, human-readable account of a worker result. */
export function summaryText(result, maxBytes = DEFAULT_MAX_BYTES) {
  if (typeof result === "string") return truncateBytes(result, maxBytes);
  if (result === null || result === undefined) return "done";
  if (typeof result !== "object") return truncateBytes(String(result), maxBytes);
  const parts = [];
  const verified = result.verified ?? result.ok;   // azoth's report uses `ok`
  if (verified !== undefined) parts.push(`verified=${verified === true}`);
  for (const key of ["documents", "payloads", "rgen_bundles"]) {
    if (result[key] !== undefined) parts.push(`${key}=${result[key]}`);
  }
  if (Array.isArray(result.problems)) {
    if (result.problems.length) {
      parts.push(`problems: ${result.problems.map(String).join("; ")}`);
    } else {
      parts.push("problems=0");
    }
  }
  let text;
  try {
    text = parts.length ? parts.join(", ") : canonicalJson(result);
  } catch {
    text = String(result);
  }
  return truncateBytes(text, maxBytes);
}

/**
 * Count the taxonomy of a set of envelopes, so the relay can say what it
 * organised. Untagged envelopes are counted, never dropped.
 *
 * @returns {{tagged: number, untagged: number, categories: {category: string, count: number}[]}}
 */
export function taxonomySummary(envelopes = []) {
  const counts = new Map();
  let tagged = 0;
  let untagged = 0;
  for (const envelope of envelopes) {
    const category = envelope && typeof envelope === "object" ? envelope.meta?.category : undefined;
    if (typeof category === "string") {
      counts.set(category, (counts.get(category) || 0) + 1);
      tagged++;
    } else {
      untagged++;
    }
  }
  const categories = [...counts]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([category, count]) => ({ category, count }));
  return { tagged, untagged, categories };
}

/** `announce=1 claim=3 task=2; unclassified=0` */
export function formatTaxonomySummary(summary) {
  const parts = summary.categories.map(({ category, count }) => `${category}=${count}`);
  parts.push(`unclassified=${summary.untagged}`);
  return parts.join(" ");
}

/**
 * The taxonomy a relay-generated answer to a tagged request carries. Only
 * verification requests have a matching category in the closed set; other
 * request categories return null (the reply stays untagged).
 */
export function resultMetaFor(requestMeta, result, inReplyTo = "") {
  if (!requestMeta || typeof requestMeta !== "object") return null;
  const about = requestMeta.about;
  if (typeof about !== "string" || !ID_PATTERN.test(about)) return null;
  const verified = result?.verified ?? result?.ok;
  const attributes = {};
  for (const key of ["documents", "payloads", "rgen_bundles"]) {
    const value = result?.[key];
    if (typeof value === "number" && Number.isFinite(value)) attributes[key] = value;
    else if (typeof value === "string") attributes[key] = value;
  }
  if (Array.isArray(result?.problems)) attributes.problems = result.problems.length;
  const meta = {
    schema: TAXONOMY_SCHEMA,
    category: "verify-result",
    about,
    status: verified === true ? "verified" : "failed",
    verdict: verified === true ? "PASS" : "FAIL",
  };
  if (typeof inReplyTo === "string" && ID_PATTERN.test(inReplyTo)) meta.in_reply_to = inReplyTo;
  if (Object.keys(attributes).length) meta.attributes = attributes;
  return meta;
}

/**
 * Split a `--command` string into argv WITHOUT a shell. Quotes group; a
 * backslash escapes the next character (outside single quotes). No variable
 * expansion, globbing, pipes or redirection — those characters are literal.
 */
export function splitCommand(command) {
  const argv = [];
  let current = "";
  let started = false;
  let quote = null;
  for (let i = 0; i < command.length; i++) {
    const ch = command[i];
    if (quote === "'") {
      if (ch === "'") quote = null;
      else current += ch;
      continue;
    }
    if (quote === '"') {
      if (ch === '"') quote = null;
      else if (ch === "\\" && i + 1 < command.length) current += command[++i];
      else current += ch;
      continue;
    }
    if (ch === "'" || ch === '"') {
      quote = ch;
      started = true;
      continue;
    }
    if (ch === "\\") {
      if (i + 1 < command.length) {
        current += command[++i];
        started = true;
      }
      continue;
    }
    if (/\s/.test(ch)) {
      if (started) {
        argv.push(current);
        current = "";
        started = false;
      }
      continue;
    }
    current += ch;
    started = true;
  }
  if (quote) throw new Error(`unbalanced ${quote} quote in --command`);
  if (started) argv.push(current);
  if (!argv.length) throw new Error("--command is empty");
  return argv;
}

/** A bare `cap:room:…`, or any URL with a `room=` fragment (qos-cli's helper). */
export function extractRoomCap(s) {
  if (!s) return null;
  if (s.startsWith("cap:room:")) return s;
  const frag = s.includes("#") ? s.slice(s.indexOf("#") + 1) : s;
  const m = /room=([^&]+)/.exec(frag);
  if (m) {
    try {
      return decodeURIComponent(m[1]);
    } catch {
      return m[1];
    }
  }
  return s.startsWith("cap:") ? s : null;
}

/** Parse repeatable `--rgen id=path` pairs (azoth's `_pairs`). */
export function parsePairs(values = []) {
  const out = [];
  const seen = new Set();
  for (const raw of values) {
    const value = String(raw);
    const at = value.indexOf("=");
    if (at <= 0 || at === value.length - 1) {
      throw new Error(`--rgen expects id=path, got ${JSON.stringify(value)}`);
    }
    const id = value.slice(0, at);
    const path = value.slice(at + 1);
    if (seen.has(id)) throw new Error(`--rgen names ${JSON.stringify(id)} twice`);
    seen.add(id);
    out.push({ id, path });
  }
  return out;
}

/** Keep --max-bytes inside the relay's own contract. */
export function clampMaxBytes(value) {
  const n = Number(value);
  if (!Number.isFinite(n)) return DEFAULT_MAX_BYTES;
  return Math.max(MIN_MAX_BYTES, Math.min(WORKER_LINE_MAX, Math.trunc(n)));
}

/** A dry-run input line may be raw text or a qos-cli chat envelope. */
export function textFromDryLine(line) {
  const trimmed = String(line).trim();
  if (trimmed.startsWith("{")) {
    try {
      const obj = JSON.parse(trimmed);
      if (obj && obj.kind === "chat" && typeof obj.text === "string") return obj.text;
    } catch {
      // Not a chat envelope — treat it as raw text.
    }
  }
  return line;
}

export const LIMITS = Object.freeze({
  DEFAULT_MAX_BYTES,
  MIN_MAX_BYTES,
  WORKER_LINE_MAX,
  WORKER_RESPONSE_MAX,
});
