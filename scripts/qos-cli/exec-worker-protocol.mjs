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
//                  schema on stdin; application input is forwarded as a JSON
//                  line carrying the decoded, validated envelope (semantic
//                  JSON forwarding — never the raw source bytes).
//
// The hash convention is azoth's: canonical JSON (sorted keys, compact
// separators, UTF-8) and BLAKE2b-256. q-os event hashes are SHA-256; the relay
// computes neither and never compares the two.

export const RELAY_SCHEMA = "qos-relay/1";
export const RELAY_MARKER = "qos-relay/1 ";
export const WORKER_SCHEMA = "qos.worker/1";
/** Relay-generated control ids use this prefix; room message ids may not. */
export const CONTROL_ID_PREFIX = "ctl:";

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
/** A packet id may be a path-like slug (azoth's packet directory/id). */
const PACKET_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._:/-]{0,127}$/;
const KIND_PATTERN = /^[A-Za-z][A-Za-z0-9._:-]{0,63}$/;
const HASH_PATTERN = /^(?:[0-9a-fA-F]{64})?$/;
const ATTR_KEY_PATTERN = /^[A-Za-z][A-Za-z0-9._-]{0,63}$/;
const ENV_KEY_PATTERN = /^[A-Za-z_][A-Za-z0-9_]*$/;
const DANGEROUS_KEYS = new Set(["__proto__", "constructor", "prototype"]);
const MAX_META_BYTES = 2048;

const hasOwn = (object, key) => Object.prototype.hasOwnProperty.call(object, key);

/** Inbound message ids leave room for the relay's `-reply` suffix. */
const MAX_INBOUND_MSG = 120;
/** Inbound kinds leave room for `-result`. */
const MAX_INBOUND_KIND = 56;
const MAX_REFS = 64;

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
const LINE_BREAKS = /[\r\n\u0000]/;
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

/** Number of times the carrier marker appears in a string. */
export function markerCount(text) {
  const s = String(text);
  let count = 0;
  let at = 0;
  while ((at = s.indexOf(RELAY_MARKER, at)) >= 0) {
    count++;
    at += RELAY_MARKER.length;
  }
  return count;
}

/**
 * Does a decoded JSON value (keys or string values, at any depth) contain a
 * capability token? This is the check that closes `cap:`-style escapes:
 * the raw chat text does not spell `cap:`, but the decoded object does.
 */
export function containsCapToken(value) {
  const stack = [{ value, depth: 0 }];
  while (stack.length) {
    const { value: item, depth } = stack.pop();
    if (depth > MAX_JSON_DEPTH) continue;
    if (typeof item === "string") {
      if (capTokenPresent(item)) return true;
      continue;
    }
    if (Array.isArray(item)) {
      for (const child of item) stack.push({ value: child, depth: depth + 1 });
      continue;
    }
    if (item && typeof item === "object") {
      for (const key of Object.keys(item)) {
        if (capTokenPresent(key)) return true;
        stack.push({ value: item[key], depth: depth + 1 });
      }
    }
  }
  return false;
}

/**
 * The first unsafe thing in a decoded JSON value: a capability token or a
 * prototype-poisoning key at any depth. Unknown extension keys are preserved,
 * so this walk (not just the top-level check) is what keeps forwarding them
 * safe.
 */
function scanForUnsafe(value, depth = 0) {
  if (depth > MAX_JSON_DEPTH) return "JSON nesting is too deep";
  if (typeof value === "string") {
    return capTokenPresent(value) ? "the payload contains a capability token" : null;
  }
  if (Array.isArray(value)) {
    for (const item of value) {
      const reason = scanForUnsafe(item, depth + 1);
      if (reason) return reason;
    }
    return null;
  }
  if (value && typeof value === "object") {
    for (const key of Object.keys(value)) {
      if (DANGEROUS_KEYS.has(key)) return `the payload contains the forbidden key ${JSON.stringify(key)}`;
      if (capTokenPresent(key)) return "a payload key contains a capability token";
      const reason = scanForUnsafe(value[key], depth + 1);
      if (reason) return reason;
    }
  }
  return null;
}

/**
 * Truncate a string to at most maxBytes of UTF-8, without splitting a
 * surrogate pair. Appends `…` when truncation happens.
 */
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
  if (lo > 0 && lo < s.length && isHighSurrogate(s.charCodeAt(lo - 1))) lo--;
  return `${s.slice(0, lo)}…`;
}

function isHighSurrogate(code) {
  return code >= 0xd800 && code <= 0xdbff;
}

/** A prefix of at most n UTF-16 code units, never split through a surrogate. */
function prefixUnits(text, n) {
  let end = Math.max(0, Math.min(n, text.length));
  if (end > 0 && end < text.length && isHighSurrogate(text.charCodeAt(end - 1))) end--;
  return text.slice(0, end);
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

/** Sorted keys, compact separators, UTF-8 — azoth's canonical.dumps. */
export function canonicalJson(value) {
  return JSON.stringify(sortValue(value));
}

/**
 * Validate an optional `meta` taxonomy object. Absent (`undefined`) is always
 * fine — a tool that does not opt in still works. A present value must be
 * well-formed: a present `null` is malformed, not "absent".
 *
 * @returns {{ok: true, meta: object|null} | {ok: false, reason: string}}
 */
export function validateRelayMeta(meta) {
  if (meta === undefined) return { ok: true, meta: null };
  if (meta === null) return { ok: false, reason: "meta is null (omit it entirely, or send an object)" };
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
  let canonical;
  try {
    canonical = canonicalJson(meta);
  } catch (error) {
    return { ok: false, reason: `meta is not canonical JSON: ${error.message}` };
  }
  const bytes = utf8Length(canonical);
  if (bytes > MAX_META_BYTES) {
    return { ok: false, reason: `meta is ${bytes} bytes (limit ${MAX_META_BYTES})` };
  }
  if (canonical.includes(RELAY_MARKER)) {
    return { ok: false, reason: "meta may not contain the carrier marker" };
  }
  return { ok: true, meta };
}

const fail = (code, reason) => ({ ok: false, code, reason });

/**
 * Validate a qos-relay/1 envelope's decoded shape. Used inbound by
 * `parseRelayText` (with `inbound: true`, whose tighter length limits leave
 * room for the relay's derived reply ids) and outbound by `chatLine`.
 *
 * Unknown top-level keys are allowed and preserved (forward compatibility);
 * they are still scanned for capability tokens and prototype keys, and the
 * final rendered line must contain exactly one carrier marker.
 *
 * @returns {{ok: true, envelope: object} | {ok: false, code: string, reason: string}}
 */
export function validateRelayEnvelope(envelope, { inbound = false } = {}) {
  if (!envelope || typeof envelope !== "object" || Array.isArray(envelope)) {
    return fail("schema", "relay payload is not an object");
  }
  if (hasOwn(envelope, "__proto__")) return fail("schema", "relay payload has a __proto__ key");
  if (!hasOwn(envelope, "schema") || envelope.schema !== RELAY_SCHEMA) {
    return fail("schema", `unknown relay schema ${JSON.stringify(envelope.schema)}`);
  }
  if (jsonDepth(envelope) > MAX_JSON_DEPTH) return fail("schema", "relay payload is nested too deeply");

  if (!hasOwn(envelope, "packet") || typeof envelope.packet !== "string" ||
    !PACKET_PATTERN.test(envelope.packet)) {
    return fail("schema", "packet must be a non-empty id (alphanumeric, then [A-Za-z0-9._:/-])");
  }
  if (!hasOwn(envelope, "packet_hash") || typeof envelope.packet_hash !== "string" ||
    !HASH_PATTERN.test(envelope.packet_hash)) {
    return fail("schema", "packet_hash must be empty or 64 hex digits");
  }
  if (!hasOwn(envelope, "msg") || typeof envelope.msg !== "string" || !ID_PATTERN.test(envelope.msg) ||
    envelope.msg.startsWith(CONTROL_ID_PREFIX) || (inbound && envelope.msg.length > MAX_INBOUND_MSG)) {
    return fail("schema", "msg must be a non-empty message id that does not use the reserved ctl: prefix");
  }
  if (!hasOwn(envelope, "kind") || typeof envelope.kind !== "string" || !KIND_PATTERN.test(envelope.kind) ||
    (inbound && envelope.kind.length > MAX_INBOUND_KIND)) {
    return fail("schema", "kind must be a short non-empty word ([A-Za-z][A-Za-z0-9._:-]*)");
  }
  if (!hasOwn(envelope, "refs") || !Array.isArray(envelope.refs) || envelope.refs.length > MAX_REFS ||
    !envelope.refs.every((ref) => typeof ref === "string" && ID_PATTERN.test(ref))) {
    return fail("schema", `refs must be an array of at most ${MAX_REFS} ids`);
  }
  if (!hasOwn(envelope, "requires_response") || typeof envelope.requires_response !== "boolean") {
    return fail("schema", "requires_response must be a boolean");
  }
  if (!hasOwn(envelope, "text") || typeof envelope.text !== "string") {
    return fail("schema", "text must be a string");
  }
  if (LINE_BREAKS.test(envelope.text)) {
    return fail("schema", "text must be a single line (no CR, LF or NUL)");
  }
  if (envelope.text.includes(RELAY_MARKER)) {
    return fail("marker", `text may not contain the carrier marker ${JSON.stringify(RELAY_MARKER)}`);
  }
  if (hasOwn(envelope, "meta")) {
    const checked = validateRelayMeta(envelope.meta);
    if (!checked.ok) return fail("meta", `meta: ${checked.reason}`);
  }
  const unsafe = scanForUnsafe(envelope);
  if (unsafe) return fail("cap", unsafe);
  return { ok: true, envelope };
}

/** Is this string usable as a `refs` entry? (exported for reply sanitising) */
export function isValidRelayRef(value) {
  return typeof value === "string" && ID_PATTERN.test(value);
}

/**
 * Parse a chat line that carries `qos-relay/1`. Fails closed: no marker, more
 * than one marker (ambiguous framing), bad JSON, an unknown or malformed
 * envelope, an over-size line or a capability token is a drop.
 *
 * @returns {{ok: true, envelope: object} | {ok: false, code: string, reason: string}}
 */
export function parseRelayText(text, { maxBytes = DEFAULT_MAX_BYTES } = {}) {
  if (typeof text !== "string") return fail("schema", "chat text is not a string");
  const bytes = utf8Length(text);
  if (bytes > maxBytes) {
    return fail("too-large", `chat line is ${bytes} bytes (limit ${maxBytes})`);
  }
  if (capTokenPresent(text)) {
    return fail("cap", "chat line contains a capability token");
  }
  const markers = markerCount(text);
  if (markers === 0) return fail("marker", "no qos-relay/1 marker");
  if (markers > 1) {
    return fail("marker", `chat line contains ${markers} relay markers; the framing is ambiguous`);
  }
  const at = text.indexOf(RELAY_MARKER);
  let envelope;
  try {
    envelope = JSON.parse(text.slice(at + RELAY_MARKER.length));
  } catch {
    return fail("schema", "relay payload is not JSON");
  }
  return validateRelayEnvelope(envelope, { inbound: true });
}

/** Opaque, room-safe correlation for a sender+message pair. */
export function requestCorrelation(from, msg) {
  const text = `${String(from ?? "")}\0${String(msg ?? "")}`;
  let a = 0x811c9dc5, b = 0x9e3779b9;
  for (let i = 0; i < text.length; i++) {
    const c = text.charCodeAt(i);
    a = Math.imul(a ^ c, 0x01000193) >>> 0;
    b = Math.imul(b ^ c, 0x85ebca6b) >>> 0;
  }
  return `c:${a.toString(16).padStart(8, "0")}${b.toString(16).padStart(8, "0")}`;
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
  correlation = undefined,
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
  if (typeof correlation === "string" && correlation) envelope.correlation = correlation;
  return envelope;
}

/**
 * The one chat line the room receives for an envelope. Mirrors azoth's
 * message_text: a human sentence, then the marker, then canonical JSON.
 *
 * @returns {{ok: true, text: string} | {ok: false, code: string, reason: string}}
 */
export function chatLine(envelope, { maxBytes = DEFAULT_MAX_BYTES } = {}) {
  const checked = validateRelayEnvelope(envelope);
  if (!checked.ok) return checked;
  let json;
  try {
    json = canonicalJson(envelope);
  } catch (error) {
    return fail("schema", `not canonical JSON: ${error.message}`);
  }
  if (capTokenPresent(json)) {
    return fail("cap", "outbound envelope contains a capability token");
  }
  const head = `[${envelope.packet} ${envelope.msg} ${envelope.kind}] ${envelope.text} `;
  const line = `${head}${RELAY_MARKER}${json}`;
  const markers = markerCount(line);
  if (markers !== 1) {
    return fail("marker", `rendered line contains ${markers} relay markers (must be exactly one)`);
  }
  const bytes = utf8Length(line);
  if (bytes > maxBytes) {
    return fail("too-large", `chat line is ${bytes} bytes (limit ${maxBytes})`);
  }
  return { ok: true, text: line };
}

/**
 * Fit an envelope into the chat limit by shrinking its text. The text appears
 * twice (the human head and the JSON body), so budgeting the text alone is not
 * enough; this measures the fully rendered UTF-8 line. Non-size failures are
 * returned unchanged. If even the fixed parts (packet, refs, meta) do not fit,
 * the result is an explicit `too-large` failure.
 *
 * @returns {{ok: true, text: string, envelope: object} | {ok: false, code: string, reason: string}}
 */
export function fitTextToLine(envelope, { maxBytes = DEFAULT_MAX_BYTES } = {}) {
  const first = chatLine(envelope, { maxBytes });
  if (first.ok) return { ...first, envelope };
  if (first.code !== "too-large") return first;

  const text = typeof envelope?.text === "string" ? envelope.text : String(envelope?.text ?? "");
  const empty = chatLine({ ...envelope, text: "" }, { maxBytes });
  if (!empty.ok) {
    return fail("too-large", `the fixed envelope exceeds ${maxBytes} bytes even with no summary text`);
  }

  let lo = 0;
  let hi = text.length;
  while (lo < hi) {
    const mid = Math.ceil((lo + hi) / 2);
    const candidate = chatLine({ ...envelope, text: prefixUnits(text, mid) }, { maxBytes });
    if (candidate.ok) lo = mid;
    else if (candidate.code === "too-large") hi = mid - 1;
    else return candidate;
  }
  let fitted = prefixUnits(text, lo);
  if (lo < text.length) {
    const ellipsis = `${fitted}…`;
    const withEllipsis = chatLine({ ...envelope, text: ellipsis }, { maxBytes });
    if (withEllipsis.ok) fitted = ellipsis;
  }
  const result = chatLine({ ...envelope, text: fitted }, { maxBytes });
  if (!result.ok) return result;
  return { ok: true, text: result.text, envelope: { ...envelope, text: fitted } };
}

/** A qos.worker/1 control request. */
export function workerRequest(id, op, args = {}) {
  return { schema: WORKER_SCHEMA, id: String(id), op: String(op), args };
}

/**
 * Validate a worker response before it is allowed to resolve anything. The
 * contract echoes a string `id` and reports a boolean `ok`; numeric ids or
 * stringly booleans are a protocol error, not a coercion opportunity.
 *
 * @returns {{ok: true, response: object} | {ok: false, reason: string}}
 */
export function validateWorkerResponse(response) {
  if (!response || typeof response !== "object" || Array.isArray(response)) {
    return { ok: false, reason: "response is not an object" };
  }
  if (response.schema !== WORKER_SCHEMA) {
    return { ok: false, reason: `response schema is not ${JSON.stringify(WORKER_SCHEMA)}` };
  }
  if (typeof response.id !== "string" || response.id === "" || response.id.length > 128) {
    return { ok: false, reason: "response id must be a non-empty string of at most 128 chars" };
  }
  if (typeof response.ok !== "boolean") {
    return { ok: false, reason: "response ok must be a boolean" };
  }
  return { ok: true, response };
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

// ── worker environment ──────────────────────────────────────────────────────
//
// The child gets a fresh environment, never the relay's. This prevents the
// accidental inheritance of QOS_ROOM (a capability). It is NOT a sandbox: a
// worker runs as the same user and can still read the parent's files and
// /proc, and use the network. Treat the worker as trusted local code.

export const WORKER_ENV_ALLOWLIST = Object.freeze([
  "PATH",
  "HOME",
  "TMP",
  "TEMP",
  "TMPDIR",
  "LANG",
  "LANGUAGE",
  "LC_ALL",
  "LC_CTYPE",
  "TZ",
  // Windows process basics, so a worker still starts there.
  "SystemRoot",
  "SYSTEMROOT",
  "WINDIR",
  "COMSPEC",
  "ComSpec",
  "PATHEXT",
  "USERPROFILE",
  "APPDATA",
  "LOCALAPPDATA",
  "HOMEDRIVE",
  "HOMEPATH",
  "NUMBER_OF_PROCESSORS",
  "PROCESSOR_ARCHITECTURE",
]);

function envValue(environment, key) {
  if (!environment || typeof environment !== "object" || !hasOwn(environment, key)) return undefined;
  const value = environment[key];
  return typeof value === "string" ? value : undefined;
}

/**
 * Build the worker's environment from an explicit allowlist plus deliberate
 * `--pass-env` opt-ins. `QOS_*` variables are capability/identity-bearing and
 * are never passed — not even by name — and an opt-in whose value contains
 * `cap:` is refused rather than copied.
 *
 * @param {Record<string, string>} parentEnv
 * @param {string[]} passKeys
 * @returns {Record<string, string>}
 */
export function workerEnv(parentEnv = {}, passKeys = []) {
  const out = Object.create(null);
  for (const key of WORKER_ENV_ALLOWLIST) {
    const value = envValue(parentEnv, key);
    if (value !== undefined) out[key] = value;
  }
  // Locale categories beyond the common two (LC_* is a family, not a list).
  for (const key of Object.keys(parentEnv ?? {})) {
    if (!/^LC_[A-Z]+$/.test(key)) continue;
    const value = envValue(parentEnv, key);
    if (value !== undefined) out[key] = value;
  }
  for (const key of passKeys) {
    if (typeof key !== "string" || !ENV_KEY_PATTERN.test(key)) {
      throw new Error("--pass-env expects an environment variable name");
    }
    if (/^QOS_/i.test(key)) {
      throw new Error(`--pass-env ${key} is not allowed: QOS_* variables can carry capabilities (QOS_ROOM)`);
    }
    const value = envValue(parentEnv, key);
    if (value === undefined) continue;
    if (capTokenPresent(value)) {
      // Never echo the value: it is (or contains) a capability.
      throw new Error(`--pass-env ${key} is not allowed: its value looks like a capability token`);
    }
    out[key] = value;
  }
  return out;
}

export const LIMITS = Object.freeze({
  DEFAULT_MAX_BYTES,
  MIN_MAX_BYTES,
  WORKER_LINE_MAX,
  WORKER_RESPONSE_MAX,
  MAX_INBOUND_MSG,
  MAX_INBOUND_KIND,
  MAX_REFS,
  MAX_META_BYTES,
});
