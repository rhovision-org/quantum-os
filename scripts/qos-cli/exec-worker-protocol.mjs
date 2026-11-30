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

function sortValue(value) {
  if (Array.isArray(value)) return value.map(sortValue);
  if (value && typeof value === "object") {
    const out = {};
    for (const key of Object.keys(value).sort()) out[key] = sortValue(value[key]);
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
  if (envelope.schema !== RELAY_SCHEMA) {
    return { ok: false, reason: `unknown relay schema ${JSON.stringify(envelope.schema)}` };
  }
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
} = {}) {
  return {
    schema: RELAY_SCHEMA,
    packet: String(packet),
    packet_hash: String(packet_hash),
    msg: String(msg),
    kind: String(kind),
    refs: Array.isArray(refs) ? refs.map(String) : [],
    requires_response: requires_response === true,
    text: String(text),
  };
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
