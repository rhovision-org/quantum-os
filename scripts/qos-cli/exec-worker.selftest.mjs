// Offline selftest for exec-worker.mjs — no dependencies, no network, no room.
//
// Part 1 pins the pure protocol: marker/framing, required envelope fields,
// capability scanning after JSON decoding, meta present-vs-absent, final-byte
// fitting, worker response validation and the worker environment allowlist.
// Part 2 spawns exec-worker.mjs --dry-run against a temporary fake worker and
// walks the control sequence (hello → render → verify → shutdown), room
// requests, correlation collisions, oversize stdout, and a worker that never
// reads stdin and ignores SIGTERM.
//
// Run: node exec-worker.selftest.mjs

import { spawn, spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import {
  RELAY_SCHEMA,
  RELAY_MARKER,
  CONTROL_ID_PREFIX,
  LIMITS,
  DEFAULT_MAX_BYTES,
  TAXONOMY_SCHEMA,
  TAXONOMY_CATEGORIES,
  parseRelayText,
  chatLine,
  relayEnvelope,
  canonicalJson,
  deriveResultKind,
  summaryText,
  validateRelayMeta,
  taxonomySummary,
  formatTaxonomySummary,
  resultMetaFor,
  splitCommand,
  parsePairs,
  clampMaxBytes,
  textFromDryLine,
  extractRoomCap,
  validateRelayEnvelope,
  validateWorkerResponse,
  fitTextToLine,
  workerEnv,
  containsCapToken,
  markerCount,
  utf8Length,
  WORKER_ENV_ALLOWLIST,
} from "./exec-worker-protocol.mjs";

const here = dirname(fileURLToPath(import.meta.url));
let fail = 0;
const ok = (condition, message, detail = "") => {
  console.log(`${condition ? "PASS" : "FAIL"}  ${message}${detail ? `  (${detail})` : ""}`);
  if (!condition) fail++;
};

const PACKET_HASH = "a".repeat(64);
const RELAY = {
  schema: RELAY_SCHEMA,
  packet: "qos-pump",
  packet_hash: PACKET_HASH,
  msg: "M01",
  kind: "announce",
  refs: ["R01", "R02"],
  requires_response: false,
  text: "Pump duty screen ready for review.",
};
const LINE = `[qos-pump M01 announce] Pump duty screen ready for review. qos-relay/1 ${canonicalJson(RELAY)}`;
const rawRelay = (envelope) => `[qos-pump X claim] probe qos-relay/1 ${JSON.stringify(envelope)}`;

// ── 1. pure protocol ───────────────────────────────────────────────────────

{
  const parsed = parseRelayText(LINE);
  ok(parsed.ok && parsed.envelope.schema === RELAY_SCHEMA, "parse: a marker line yields the envelope");
  ok(parsed.ok && parsed.envelope.msg === "M01", "parse: message id survives");
  ok(parseRelayText("just chat").ok === false, "parse: a line with no marker is refused");
  ok(parseRelayText("qos-relay/1 {not json").ok === false, "parse: bad JSON is refused");
  ok(parseRelayText(`qos-relay/1 {"schema":"qos-relay/2"}`).ok === false, "parse: an unknown schema is refused");
  ok(parseRelayText(`qos-relay/1 {"schema":"qos-relay/1","text":"cap:room:0123"}`).ok === false,
    "parse: a cap: token is refused");
  ok(parseRelayText(LINE, { maxBytes: 32 }).ok === false, "parse: an over-size line is refused");
  ok(markerCount(`${LINE} ${RELAY_MARKER}{}`) === 2, "framing: marker count sees both markers");
  ok(parseRelayText(`${LINE} ${RELAY_MARKER}{}`).ok === false, "framing: two markers are ambiguous and refused");

  const reordered = canonicalJson({ b: 1, a: [2, { d: 3, c: 4 }] });
  ok(reordered === '{"a":[2,{"c":4,"d":3}],"b":1}', "canonical JSON sorts keys and stays compact", reordered);

  const line = chatLine(RELAY);
  ok(line.ok && line.text.startsWith("[qos-pump M01 announce] "), "chatLine: human head");
  ok(line.ok && line.text.includes(" qos-relay/1 "), "chatLine: carries the marker");
  ok(line.ok && parseRelayText(line.text).ok, "chatLine: round-trips through parseRelayText");
  ok(chatLine(relayEnvelope({ ...RELAY, text: "see cap:room:0123" })).ok === false, "chatLine: refuses a cap: token");
  ok(chatLine(relayEnvelope({ ...RELAY, text: `the ${RELAY_MARKER} protocol` })).ok === false,
    "framing: text containing the marker is refused by chatLine");
  ok(chatLine({ ...RELAY, meta: { schema: TAXONOMY_SCHEMA, category: "claim", about: "C01" },
    text: `a ${RELAY_MARKER} in meta` }).ok === false,
  "framing: a marker in text is refused even with meta");

  // Required fields and types.
  const missing = [
    ["packet", (copy) => { delete copy.packet; }],
    ["packet_hash", (copy) => { delete copy.packet_hash; }],
    ["msg", (copy) => { delete copy.msg; }],
    ["kind", (copy) => { delete copy.kind; }],
    ["refs", (copy) => { delete copy.refs; }],
    ["requires_response", (copy) => { delete copy.requires_response; }],
    ["text", (copy) => { delete copy.text; }],
  ];
  for (const [field, remove] of missing) {
    const copy = JSON.parse(JSON.stringify(RELAY));
    remove(copy);
    ok(parseRelayText(rawRelay(copy)).ok === false, `validate: a missing ${field} is refused`);
  }
  const badTypes = [
    [{ ...RELAY, packet: 42 }, "packet"],
    [{ ...RELAY, packet: "" }, "packet"],
    [{ ...RELAY, packet: "has space" }, "packet"],
    [{ ...RELAY, packet_hash: "zz" }, "packet_hash"],
    [{ ...RELAY, msg: "" }, "msg"],
    [{ ...RELAY, msg: "ctl:1" }, "msg"],
    [{ ...RELAY, kind: "bad kind" }, "kind"],
    [{ ...RELAY, refs: "R01" }, "refs"],
    [{ ...RELAY, refs: ["bad ref"] }, "refs"],
    [{ ...RELAY, requires_response: "yes" }, "requires_response"],
    [{ ...RELAY, text: 42 }, "text"],
    [{ ...RELAY, text: "two\nlines" }, "text"],
    [{ ...RELAY, extra: { constructor: 1 } }, "forbidden"],
  ];
  for (const [envelope, fragment] of badTypes) {
    const result = parseRelayText(rawRelay(envelope));
    ok(!result.ok && result.reason.includes(fragment), `validate: rejects a bad ${fragment}`);
  }
  ok(validateRelayEnvelope({ ...RELAY, packet: "path/to/packet" }).ok,
    "validate: a path-like packet id is accepted");
  ok(parseRelayText(rawRelay({ ...RELAY, extra: { keep: "me" } })).ok,
    "validate: unknown top-level keys are preserved");

  // The escaped-capability regression: the raw text does not spell cap:, but
  // the decoded envelope does.
  const escaped = `[qos-pump E1 claim] leak qos-relay/1 ` +
    '{"schema":"qos-relay/1","packet":"qos-pump","packet_hash":"","msg":"E1",' +
    '"kind":"claim","refs":[],"requires_response":true,"text":"c\\u0061p:room:0123"}';
  const escapedResult = parseRelayText(escaped);
  ok(!escapedResult.ok && /capab/i.test(escapedResult.reason),
    "isolation: a cap: escaped in JSON is refused after decoding", escapedResult.reason);
  ok(containsCapToken({ a: [{ b: "cap:room:0123" }] }), "isolation: containsCapToken walks arrays");
  ok(containsCapToken({ "cap:room:0123": 1 }), "isolation: containsCapToken walks keys");
  ok(!containsCapToken({ a: "ordinary" }), "isolation: containsCapToken accepts ordinary text");

  ok(deriveResultKind("verify-request") === "verify-result", "kind: verify-request → verify-result");
  ok(deriveResultKind("challenge") === "verify-result", "kind: challenge → verify-result");
  ok(deriveResultKind("render") === "render-result", "kind: render → render-result");
  ok(deriveResultKind("claim") === "claim-result", "kind: claim → claim-result");
  ok(deriveResultKind("") === "result", "kind: none → result");

  const resultSummary = summaryText({ verified: false, documents: 8, problems: ["bad hash", "missing bundle"] });
  ok(/verified=false/.test(resultSummary) && /documents=8/.test(resultSummary) && /bad hash/.test(resultSummary),
    "summary: carries the verdict and problems", resultSummary);
  ok(summaryText({ ok: true, rgen_bundles: 1 }).includes("verified=true"), "summary: accepts azoth's ok field");

  ok(JSON.stringify(splitCommand("python -m azoth.qos worker --stdio")) ===
    JSON.stringify(["python", "-m", "azoth.qos", "worker", "--stdio"]), "command: splits argv");
  ok(JSON.stringify(splitCommand('node "a b" c\\ d')) === JSON.stringify(["node", "a b", "c d"]),
    "command: quotes and escapes group without a shell");
  ok(JSON.stringify(splitCommand('node ""')) === JSON.stringify(["node", ""]), "command: keeps an empty quoted arg");
  let threw = false;
  try { splitCommand('node "unbalanced'); } catch { threw = true; }
  ok(threw, "command: an unbalanced quote is refused");

  ok(JSON.stringify(parsePairs(["antoine=/x/y"])) === JSON.stringify([{ id: "antoine", path: "/x/y" }]),
    "rgen: parses id=path");
  threw = false;
  try { parsePairs(["antoine=/x", "antoine=/y"]); } catch { threw = true; }
  ok(threw, "rgen: a duplicate id is refused");
  threw = false;
  try { parsePairs(["no-equals"]); } catch { threw = true; }
  ok(threw, "rgen: a missing = is refused");

  ok(clampMaxBytes(10) === 256 && clampMaxBytes(10 ** 9) === 65536 && clampMaxBytes(DEFAULT_MAX_BYTES) === 4096,
    "max-bytes: clamped to the relay's contract");
  ok(textFromDryLine('{"kind":"chat","text":"hello"}') === "hello", "dry-run: unwraps a chat envelope");
  ok(textFromDryLine("raw line") === "raw line", "dry-run: passes raw text through");
  ok(extractRoomCap("cap:room:0123") === "cap:room:0123", "room: a bare cap parses");
  ok(extractRoomCap("https://example/#room=cap%3Aroom%3A0123").startsWith("cap:room:"), "room: a URL fragment parses");

  // ── optional taxonomy (meta) ────────────────────────────────────────────
  const TAX = {
    schema: TAXONOMY_SCHEMA,
    category: "claim",
    about: "C01",
    status: "supported",
    title: "Base shaft power",
    verdict: "supported",
    attributes: { card: "water at 20 C", state: "base" },
  };
  ok(TAXONOMY_CATEGORIES.includes("task") && !TAXONOMY_CATEGORIES.includes("work-item"),
    "taxonomy: the category set is closed (task, not work-item)");
  ok(validateRelayMeta(undefined).ok, "taxonomy: absent meta is fine");
  ok(!validateRelayMeta(null).ok, "taxonomy: a present null meta is malformed");
  ok(validateRelayMeta(TAX).ok, "taxonomy: a valid claim meta is accepted");
  ok(TAXONOMY_CATEGORIES.every((category) => validateRelayMeta({ ...TAX, category }).ok),
    "taxonomy: every category validates");

  const taggedLine = chatLine(relayEnvelope({ ...RELAY, meta: TAX }));
  ok(taggedLine.ok && taggedLine.text.includes('"meta"'), "taxonomy: chatLine carries meta");
  const parsedTagged = parseRelayText(taggedLine.text);
  ok(parsedTagged.ok && parsedTagged.envelope.meta.category === "claim" &&
    parsedTagged.envelope.meta.about === "C01", "taxonomy: meta round-trips through chat");
  ok(validateRelayMeta({ ...TAX, future_key: "kept" }).ok, "taxonomy: unknown meta keys are preserved");
  ok(!parseRelayText(rawRelay({ ...RELAY, meta: null })).ok, "taxonomy: an envelope with meta:null is refused");

  const rejects = [
    [{ ...TAX, schema: "wrong" }, "schema"],
    [{ ...TAX, category: "work-item" }, "category"],
    [{ ...TAX, about: "" }, "about"],
    [{ ...TAX, in_reply_to: "not a valid id" }, "in_reply_to"],
    [{ ...TAX, owner: 42 }, "owner"],
    [{ ...TAX, title: "x".repeat(257) }, "title"],
    [{ ...TAX, attributes: { nested: { a: 1 } } }, "attributes"],
    [{ ...TAX, attributes: Object.fromEntries(Array.from({ length: 17 }, (_, i) => [`k${i}`, i])) }, "attributes"],
    [{ ...TAX, attributes: { "bad key": 1 } }, "attributes"],
    [{ ...TAX, attributes: { constructor: 1 } }, "attributes"],
  ];
  for (const [meta, fragment] of rejects) {
    const result = validateRelayMeta(meta);
    ok(!result.ok && result.reason.includes(fragment), `taxonomy: rejects a bad ${fragment}`);
  }
  ok(!validateRelayMeta({ schema: TAXONOMY_SCHEMA, category: "claim" }).ok, "taxonomy: about is required");
  ok(!validateRelayMeta(Object.create(TAX)).ok, "taxonomy: inherited fields do not validate");

  const protoEnvelope = JSON.parse('{"schema":"qos-relay/1","__proto__":{"x":1},"msg":"M1"}');
  ok(!parseRelayText(`qos-relay/1 ${JSON.stringify(protoEnvelope)}`).ok,
    "taxonomy: an envelope __proto__ key is refused");
  const deep = { schema: RELAY_SCHEMA, msg: "M1", a: { b: { c: { d: { e: { f: { g: { h: { i: { j: 1 } } } } } } } } } };
  ok(!parseRelayText(`qos-relay/1 ${JSON.stringify(deep)}`).ok, "taxonomy: a deeply nested payload is refused");

  const summary = taxonomySummary([
    { meta: TAX },
    { meta: { ...TAX, category: "task", about: "W01" } },
    RELAY,
  ]);
  ok(formatTaxonomySummary(summary) === "claim=1 task=1 unclassified=1",
    "taxonomy: the summary counts categories and unclassified", formatTaxonomySummary(summary));
  const replyMeta = resultMetaFor({ about: "C02" }, { verified: true, documents: 8, problems: [] }, "M03");
  ok(replyMeta.category === "verify-result" && replyMeta.about === "C02" &&
    replyMeta.in_reply_to === "M03" && replyMeta.status === "verified",
    "taxonomy: a reply pairs about + in_reply_to", JSON.stringify(replyMeta));
  const failedMeta = resultMetaFor({ about: "C02" }, { verified: false, problems: ["bad hash"] }, "M03");
  ok(failedMeta.status === "failed" && failedMeta.verdict === "FAIL" &&
    failedMeta.attributes.problems === 1, "taxonomy: a failed verification is labelled");

  // ── output fitting and worker responses ─────────────────────────────────
  const longEnvelope = relayEnvelope({ ...RELAY, text: "x".repeat(9000) });
  const fitted = fitTextToLine(longEnvelope, { maxBytes: 4096 });
  ok(fitted.ok && utf8Length(fitted.text) <= 4096, "fit: a long result fits the final UTF-8 line",
    fitted.ok ? `${utf8Length(fitted.text)} bytes` : fitted.reason);
  ok(fitted.ok && parseRelayText(fitted.text).ok, "fit: the fitted line round-trips");

  const multibyte = fitTextToLine(relayEnvelope({ ...RELAY, text: "é😀 water 温度 ".repeat(400) }), { maxBytes: 512 });
  ok(multibyte.ok && utf8Length(multibyte.text) <= 512, "fit: multibyte text fits a small limit",
    multibyte.ok ? `${utf8Length(multibyte.text)} bytes` : multibyte.reason);
  ok(multibyte.ok && (typeof multibyte.envelope.text.isWellFormed !== "function" ||
    multibyte.envelope.text.isWellFormed()), "fit: truncation never splits a surrogate pair");

  const fatMeta = {
    schema: TAXONOMY_SCHEMA,
    category: "claim",
    about: "C01",
    attributes: Object.fromEntries(Array.from({ length: 16 }, (_, i) => [`k${i}`, "y".repeat(100)])),
  };
  const impossible = fitTextToLine(relayEnvelope({ ...RELAY, meta: fatMeta, text: "summary" }), { maxBytes: 256 });
  ok(!impossible.ok && impossible.code === "too-large",
    "fit: an impossible fixed envelope reports too-large explicitly");

  ok(validateWorkerResponse({ schema: "qos.worker/1", id: "ctl:1", ok: true }).ok,
    "worker response: a valid response passes");
  ok(!validateWorkerResponse({ schema: "qos.worker/1", id: 123, ok: true }).ok,
    "worker response: a numeric id is refused");
  ok(!validateWorkerResponse({ schema: "qos.worker/1", id: "", ok: true }).ok,
    "worker response: an empty id is refused");
  ok(!validateWorkerResponse({ schema: "qos.worker/1", id: "x", ok: "yes" }).ok,
    "worker response: a non-boolean ok is refused");
  ok(!validateWorkerResponse({ schema: "other", id: "x", ok: true }).ok,
    "worker response: a wrong schema is refused");

  // ── worker environment ──────────────────────────────────────────────────
  const parentEnv = { PATH: "/usr/bin", HOME: "/home/test", QOS_ROOM: "cap:room:0123", SECRET: "s", CANARY: "c" };
  const env = workerEnv(parentEnv, ["CANARY"]);
  ok(env.PATH === "/usr/bin" && env.HOME === "/home/test", "env: the allowlist is copied");
  ok(!("QOS_ROOM" in env), "env: QOS_ROOM is never inherited");
  ok(!("SECRET" in env), "env: an unlisted variable is not inherited");
  ok(env.CANARY === "c", "env: --pass-env opts a variable in");
  ok(WORKER_ENV_ALLOWLIST.includes("PATH"), "env: PATH is on the allowlist");
  threw = false;
  try { workerEnv(parentEnv, ["QOS_ROOM"]); } catch { threw = true; }
  ok(threw, "env: --pass-env QOS_ROOM is refused");
  threw = false;
  try { workerEnv({ CAPVAR: "contains cap:room:0123" }, ["CAPVAR"]); } catch { threw = true; }
  ok(threw, "env: a pass-env value containing cap: is refused");
  threw = false;
  try { workerEnv({}, ["bad name"]); } catch { threw = true; }
  ok(threw, "env: an invalid name is refused");
}

// ── 2. process walkthrough against a fake worker ───────────────────────────

const dir = mkdtempSync(join(tmpdir(), "qos-exec-worker-"));
const fakePath = join(dir, "fake-worker.mjs");
const dumpFile = join(dir, "forwarded.jsonl");
const envFile = join(dir, "env.json");
writeFileSync(fakePath, `import { createInterface } from "node:readline";
import { appendFileSync, writeFileSync } from "node:fs";
const dir = process.argv[2];
const out = (o) => process.stdout.write(JSON.stringify(o) + "\\n");
writeFileSync(dir + "/env.json", JSON.stringify({
  QOS_ROOM: process.env.QOS_ROOM ?? null,
  QOS_TEST_SECRET: process.env.QOS_TEST_SECRET ?? null,
  TEST_CANARY: process.env.TEST_CANARY ?? null,
  PATH: process.env.PATH ?? null
}));
const record = (o) => appendFileSync(dir + "/forwarded.jsonl", JSON.stringify(o) + "\\n");
const HASH = "${PACKET_HASH}";
const rl = createInterface({ input: process.stdin, crlfDelay: Infinity });
rl.on("line", (line) => {
  let m;
  try { m = JSON.parse(line); } catch {
    out({ schema: "qos.worker/1", id: "bad", ok: false, result: { error: "bad JSON" } });
    return;
  }
  if (m.schema === "qos.worker/1") {
    if (m.op === "hello") out({ schema: "qos.worker/1", id: m.id, ok: true,
      result: { worker: "fake-worker/1", ops: ["hello", "verify", "render", "status", "shutdown"], max_line_bytes: 65536, network: false } });
    else if (m.op === "render") out({ schema: "qos.worker/1", id: m.id, ok: true,
      result: { packet_hash: HASH, messages: [
        { packet: "qos-pump", msg: "M01", kind: "announce", refs: ["R01", "R02"], requires_response: false, text: "Pump duty screen ready for review.",
          meta: { schema: "qos-relay-taxonomy/1", category: "announce", about: "qos-pump", status: "ready" } },
        { packet: "qos-pump", msg: "M02", kind: "claim", refs: ["C01"], requires_response: false, text: "Base power is 10 874 W.",
          meta: { schema: "qos-relay-taxonomy/1", category: "claim", about: "C01", verdict: "supported" } }
      ] } });
    else if (m.op === "verify") out({ schema: "qos.worker/1", id: m.id, ok: true,
      result: { verified: true, documents: 8, payloads: 3, rgen_bundles: 1, levels: {}, problems: [] } });
    else if (m.op === "status") out({ schema: "qos.worker/1", id: m.id, ok: true, result: { packet: "qos-pump" } });
    else if (m.op === "shutdown") { out({ schema: "qos.worker/1", id: m.id, ok: true, result: { by: "eof" } }); setTimeout(() => process.exit(0), 10); }
    else out({ schema: "qos.worker/1", id: m.id, ok: false, result: { error: "unknown op" } });
    return;
  }
  if (m.schema === "qos-relay/1") {
    record(m);
    const text = String(m.text ?? "");
    const good = { verified: true, documents: 8, payloads: 3, rgen_bundles: 1, problems: [] };
    if (text.includes("stall")) return;
    if (text.includes("full-mismatch")) {
      out({ schema: "qos.worker/1", id: (m.relay && m.relay.id) || m.msg, ok: true, result: {
        schema: "qos-relay/1", packet: "other-packet", packet_hash: m.packet_hash,
        msg: "M98", kind: "verify-result", refs: [], requires_response: false, text: "wrong packet envelope" } });
      return;
    }
    if (text.includes("slow-dup")) {
      setTimeout(() => {
        out({ schema: "qos.worker/1", id: (m.relay && m.relay.id) || m.msg, ok: true, result: good });
        out({ schema: "qos.worker/1", id: (m.relay && m.relay.id) || m.msg, ok: true, result: good });
      }, 300);
      return;
    }
    if (text.includes("oversize")) {
      process.stdout.write("x".repeat(1024 * 1024 + 8) + "\\n");
      out({ schema: "qos.worker/1", id: (m.relay && m.relay.id) || m.msg, ok: true, result: good });
      return;
    }
    if (text.includes("full-envelope")) {
      out({ schema: "qos.worker/1", id: (m.relay && m.relay.id) || m.msg, ok: true, result: {
        schema: "qos-relay/1", packet: m.packet, packet_hash: m.packet_hash,
        msg: "M99", kind: "verify-result", refs: [], requires_response: true, text: "worker envelope" } });
      return;
    }
    if (text.includes("full-empty-hash")) {
      out({ schema: "qos.worker/1", id: (m.relay && m.relay.id) || m.msg, ok: true, result: {
        schema: "qos-relay/1", packet: m.packet, packet_hash: "",
        msg: "M100", kind: "verify-result", refs: [], requires_response: false, text: "worker envelope without hash" } });
      return;
    }
    if (text.includes("mismatch")) {
      out({ schema: "qos.worker/1", id: (m.relay && m.relay.id) || m.msg, ok: true, result: { verified: true, packet: "other-packet", documents: 1 } });
      return;
    }
    if (text.includes("badmeta")) {
      out({ schema: "qos.worker/1", id: (m.relay && m.relay.id) || m.msg, ok: true, result: { verified: true, documents: 1,
        meta: { schema: "qos-relay-taxonomy/2", category: "claim", about: "C01" } } });
      return;
    }
    if (text.includes("badid")) {
      out({ schema: "qos.worker/1", id: 123, ok: true, result: {} });
      out({ schema: "qos.worker/1", id: "bad-ok", ok: "yes", result: {} });
      return;
    }
    if (text.includes("stale")) {
      out({ schema: "qos.worker/1", id: "stale-1", ok: true, result: {} });
    }
    out({ schema: "qos.worker/1", id: (m.relay && m.relay.id) || m.msg, ok: true, result: good });
    return;
  }
});
rl.on("close", () => setTimeout(() => process.exit(0), 50));
`);

const command = `node ${JSON.stringify(fakePath)} ${JSON.stringify(dir)}`;
let stdout = "";
let stderr = "";
const child = spawn(process.execPath, [
  join(here, "exec-worker.mjs"),
  "--dry-run",
  "--packet", "fake-packet",
  "--rgen", "antoine=/tmp/antoine",
  "--command", command,
  "--pass-env", "TEST_CANARY",
  "--request-timeout", "700",
], {
  cwd: here,
  stdio: ["pipe", "pipe", "pipe"],
  env: {
    ...process.env,
    QOS_ROOM: "cap:room:selftest-canary",
    QOS_TEST_SECRET: "do-not-pass",
    TEST_CANARY: "present",
  },
});
child.stdout.on("data", (d) => { stdout += d.toString(); });
child.stderr.on("data", (d) => { stderr += d.toString(); });
const closed = new Promise((resolve) => child.on("close", resolve));

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
async function waitFor(predicate, ms = 5000) {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    if (predicate()) return true;
    await sleep(25);
  }
  return false;
}
const forwarded = () => (existsSync(dumpFile)
  ? readFileSync(dumpFile, "utf8").trim().split("\n").filter(Boolean).map((line) => JSON.parse(line))
  : []);
const sendLine = (text) => child.stdin.write(`${text}\n`);
const replyLine = (msg) => stdout.split("\n").find((line) => line.includes(`"msg":"${msg}"`)) || "";
const replyCount = (msg) => stdout.split("\n").filter((line) => line.includes(`"msg":"${msg}"`)).length;

try {
  ok(await waitFor(() => stdout.includes("[exec-worker] worker fake-worker/1")), "process: hello was driven", stderr.slice(-300));
  ok(await waitFor(() => existsSync(envFile)), "isolation: the worker reported its environment", stderr.slice(-300));
  const seen = JSON.parse(readFileSync(envFile, "utf8"));
  ok(seen.QOS_ROOM === null, "isolation: QOS_ROOM does not reach the worker");
  ok(seen.QOS_TEST_SECRET === null, "isolation: an unlisted variable does not reach the worker");
  ok(seen.TEST_CANARY === "present", "isolation: --pass-env opts a variable in");
  ok(typeof seen.PATH === "string", "isolation: PATH reaches the worker");
  ok(!stdout.includes("selftest-canary") && !stderr.includes("selftest-canary") &&
    !stderr.includes("do-not-pass"), "isolation: capability/env canaries never appear in output");

  ok(await waitFor(() => stdout.includes("M01 announce") && stdout.includes("M02 claim")),
    "process: render posted the packet's messages", stderr.slice(-300));
  ok(await waitFor(() => stdout.includes('"category":"announce"') && stdout.includes('"category":"claim"')),
    "process: render meta passes through", stderr.slice(-300));
  ok(await waitFor(() => stderr.includes("taxonomy: announce=1 claim=1 unclassified=0")),
    "process: render logs a taxonomy summary", stderr.slice(-300));
  ok(await waitFor(() => stdout.includes('"msg":"verify"') && stdout.includes("verify-result") && stdout.includes("verified=true")),
    "process: verify posted one verify-result", stderr.slice(-300));
  ok(await waitFor(() => stdout.includes('"about":"qos-pump"') && stdout.includes('"category":"verify-result"')),
    "process: the startup verify is labelled", stderr.slice(-300));

  // A tagged challenge reaches the worker and comes back paired by about +
  // in_reply_to. The forwarded line is the decoded envelope (semantic JSON).
  const challenge = relayEnvelope({
    packet: "qos-pump",
    packet_hash: PACKET_HASH,
    msg: "M03",
    kind: "challenge",
    refs: ["C02"],
    requires_response: true,
    text: "Confirm the sensitivity keeps the card.",
    meta: { schema: TAXONOMY_SCHEMA, category: "challenge", about: "C02" },
  });
  sendLine(chatLine(challenge).text);
  ok(await waitFor(() => stdout.includes('"msg":"M03-reply"') && stdout.includes('"about":"C02"') &&
    stdout.includes('"in_reply_to":"M03"')),
  "process: a tagged challenge became a tagged verify-result", stderr.slice(-300));
  const forwardedChallenge = forwarded().find((envelope) => envelope.msg === "M03");
  ok(forwardedChallenge && forwardedChallenge.meta?.category === "challenge" &&
    forwardedChallenge.requires_response === true,
  "process: the worker received the decoded envelope with its meta");
  ok(forwardedChallenge && /^r:\d+$/.test(forwardedChallenge.relay?.id ?? ""),
    "correlation: the forwarded request carries a relay id",
    forwardedChallenge?.relay?.id);
  ok(forwardedChallenge && forwardedChallenge.relay?.from === "local",
    "correlation: the forwarded request carries the requester identity",
    forwardedChallenge?.relay?.from);

  // A room message named like a control op works: control ids are ctl:<n>.
  sendLine(chatLine(relayEnvelope({
    packet: "qos-pump", packet_hash: PACKET_HASH, msg: "verify", kind: "challenge",
    requires_response: true, text: "a room message named verify",
  })).text);
  ok(await waitFor(() => stdout.includes('"msg":"verify-reply"')),
    "correlation: a room message named verify does not collide with the control op", stderr.slice(-300));

  // Ignored inputs must not produce output.
  const before = stdout;
  child.stdin.write("ordinary chat with no marker\n");
  child.stdin.write(`[qos-pump M04 claim] leak qos-relay/1 {"schema":"qos-relay/1","msg":"M04","kind":"claim","text":"cap:room:0123"}\n`);
  const informational = relayEnvelope({
    packet: "qos-pump",
    packet_hash: PACKET_HASH,
    msg: "M05",
    kind: "announce",
    requires_response: false,
    text: "An announcement, not a request.",
  });
  child.stdin.write(`${chatLine(informational).text}\n`);
  await sleep(300);
  ok(stdout === before, "process: non-relay, cap-bearing and non-request lines are dropped");

  // Required fields, present-null meta, escaped capability, reserved ids and
  // ambiguous framing are all dropped before the worker.
  const beforeBad = forwarded().length;
  sendLine(rawRelay({ schema: RELAY_SCHEMA, requires_response: true }));
  sendLine(rawRelay({ ...RELAY, msg: "M07", meta: null }));
  sendLine("[qos-pump E1 claim] leak qos-relay/1 " +
    '{"schema":"qos-relay/1","packet":"qos-pump","packet_hash":"","msg":"E1",' +
    '"kind":"claim","refs":[],"requires_response":true,"text":"c\\u0061p:room:0123"}');
  sendLine(rawRelay({ ...RELAY, msg: "ctl:1" }));
  sendLine(`${rawRelay({ ...RELAY, msg: "M09" })} ${RELAY_MARKER}{}`);
  await sleep(400);
  ok(forwarded().length === beforeBad, "process: malformed, null-meta, escaped-cap, ctl: and two-marker lines are dropped");
  ok(stderr.includes("reserved ctl:") || stderr.includes("ctl:"), "process: the reserved id is reported");
  ok(/capab/i.test(stderr), "process: the escaped capability is reported");
  ok(stderr.includes("relay markers"), "process: the ambiguous marker line is reported");

  // Untagged request: still forwarded, and its reply stays untagged.
  const untagged = relayEnvelope({
    packet: "qos-pump",
    packet_hash: PACKET_HASH,
    msg: "M06",
    kind: "challenge",
    requires_response: true,
    text: "A request without a taxonomy.",
  });
  child.stdin.write(`${chatLine(untagged).text}\n`);
  ok(await waitFor(() => stdout.includes('"msg":"M06-reply"')),
    "process: an untagged request still round-trips", stderr.slice(-300));
  const m06Line = stdout.split("\n").find((line) => line.includes('"msg":"M06-reply"')) || "";
  ok(m06Line && !m06Line.includes('"meta"'), "process: an untagged request gets an untagged reply");

  // An opted-in but malformed meta is dropped before the worker.
  const beforeBadMeta = forwarded().length;
  const badPayload = {
    schema: RELAY_SCHEMA,
    packet: "qos-pump",
    packet_hash: PACKET_HASH,
    msg: "M07",
    kind: "challenge",
    refs: [],
    requires_response: true,
    text: "bad meta",
    meta: { schema: "qos-relay-taxonomy/2", category: "challenge", about: "C02" },
  };
  child.stdin.write(`[qos-pump M07 challenge] bad meta qos-relay/1 ${JSON.stringify(badPayload)}\n`);
  await sleep(300);
  ok(forwarded().length === beforeBadMeta, "process: an invalid meta line is dropped");
  ok(stderr.includes("meta:"), "process: the invalid meta reason is reported");

  // The same msg twice is two independent requests, not a collision: each gets
  // its own relay id. (The e2e covers two different senders.)
  const dupOne = chatLine(relayEnvelope({
    packet: "qos-pump", packet_hash: PACKET_HASH, msg: "D1", kind: "challenge",
    requires_response: true, text: "slow-dup one",
  })).text;
  const dupTwo = chatLine(relayEnvelope({
    packet: "qos-pump", packet_hash: PACKET_HASH, msg: "D1", kind: "challenge",
    requires_response: true, text: "slow-dup two",
  })).text;
  sendLine(dupOne);
  sendLine(dupTwo);
  ok(await waitFor(() => forwarded().filter((envelope) => envelope.msg === "D1").length === 2, 5000),
    "correlation: the same msg is forwarded independently per request", stderr.slice(-400));
  const d1RelayIds = forwarded().filter((envelope) => envelope.msg === "D1").map((envelope) => envelope.relay?.id);
  ok(d1RelayIds.length === 2 && d1RelayIds[0] !== d1RelayIds[1],
    "correlation: same-msg requests get distinct relay ids", d1RelayIds.join(","));
  ok(await waitFor(() => replyCount("D1-reply") >= 1, 5000),
    "correlation: a same-msg request is answered", stderr.slice(-400));
  ok(await waitFor(() => stderr.includes("late/duplicate response"), 5000),
    "correlation: a duplicate worker response is ignored");
  sendLine(chatLine(relayEnvelope({
    packet: "qos-pump", packet_hash: PACKET_HASH, msg: "D1", kind: "challenge",
    requires_response: true, text: "slow-dup three",
  })).text);
  ok(await waitFor(() => forwarded().filter((envelope) => envelope.msg === "D1").length === 3, 5000),
    "correlation: a completed msg may be reused without being squatted", stderr.slice(-400));

  // A stalled request times out, posts an error, frees its slot, and does not
  // squat the msg id.
  sendLine(chatLine(relayEnvelope({
    packet: "qos-pump", packet_hash: PACKET_HASH, msg: "T1", kind: "challenge",
    requires_response: true, text: "stall",
  })).text);
  ok(await waitFor(() => {
    const reply = replyLine("T1-reply");
    return reply !== "" && reply.includes('"kind":"error"');
  }, 5000), "timeout: an unanswered request gets an error reply", stderr.slice(-400));
  ok(stderr.includes("timed out after 700ms"), "timeout: the timeout is reported");
  sendLine(chatLine(relayEnvelope({
    packet: "qos-pump", packet_hash: PACKET_HASH, msg: "T1", kind: "challenge",
    requires_response: true, text: "after the timeout",
  })).text);
  ok(await waitFor(() => forwarded().filter((envelope) => envelope.msg === "T1").length === 2, 5000),
    "timeout: the slot is free and the msg can be sent again", stderr.slice(-400));

  // Worker-supplied full envelope is terminal, and feeding it back is not
  // forwarded (no relay echo loop).
  sendLine(chatLine(relayEnvelope({
    packet: "qos-pump", packet_hash: PACKET_HASH, msg: "F1", kind: "challenge",
    requires_response: true, text: "full-envelope",
  })).text);
  ok(await waitFor(() => replyLine("M99") !== ""), "responses: a full worker envelope is posted", stderr.slice(-300));
  const m99 = replyLine("M99");
  ok(m99.includes('"requires_response":false'), "responses: the full worker envelope is forced terminal");
  sendLine(chatLine(relayEnvelope({
    packet: "qos-pump", packet_hash: PACKET_HASH, msg: "F2", kind: "challenge",
    requires_response: true, text: "full-empty-hash",
  })).text);
  ok(await waitFor(() => replyLine("M100") !== ""), "responses: an empty-hash full worker envelope is posted", stderr.slice(-300));
  ok(replyLine("M100").includes(`"packet_hash":"${PACKET_HASH}"`),
    "responses: the request packet hash is preserved when the full envelope omits it");
  const forwardedBeforeEcho = forwarded().length;
  sendLine(m99);
  await sleep(300);
  ok(forwarded().length === forwardedBeforeEcho, "responses: feeding the terminal line back is not forwarded");

  // A contradicting packet is an error reply, never a relabelled verify-result.
  sendLine(chatLine(relayEnvelope({
    packet: "qos-pump", packet_hash: PACKET_HASH, msg: "P1", kind: "challenge",
    requires_response: true, text: "mismatch",
  })).text);
  ok(await waitFor(() => replyLine("P1-reply") !== ""), "responses: a mismatched reply is still answered", stderr.slice(-300));
  ok(replyLine("P1-reply").includes('"kind":"error"') && !replyLine("P1-reply").includes("verify-result"),
    "responses: a mismatched packet produces an error, not a verify-result");
  ok(stderr.includes("different packet"), "responses: the packet mismatch is reported");

  // The same packet/hash binding applies to a worker-authored full envelope.
  sendLine(chatLine(relayEnvelope({
    packet: "qos-pump", packet_hash: PACKET_HASH, msg: "FM1", kind: "challenge",
    requires_response: true, text: "full-mismatch",
  })).text);
  ok(await waitFor(() => replyLine("FM1-reply") !== ""),
    "responses: a mismatched full envelope is answered", stderr.slice(-300));
  ok(replyLine("FM1-reply").includes('"kind":"error"') &&
    replyLine("FM1-reply").includes('"packet":"qos-pump"'),
  "responses: the mismatched full envelope is withheld and the request identity kept");
  ok(!stdout.includes('"msg":"M98"'), "responses: no worker-authored envelope is posted on a mismatch");

  // An invalid worker meta is replaced, not allowed to drop the result.
  sendLine(chatLine(relayEnvelope({
    packet: "qos-pump", packet_hash: PACKET_HASH, msg: "B1", kind: "challenge",
    requires_response: true, text: "badmeta",
  })).text);
  ok(await waitFor(() => replyLine("B1-reply") !== ""), "responses: a bad worker meta still yields a reply", stderr.slice(-300));
  ok(!replyLine("B1-reply").includes("qos-relay-taxonomy/2"), "responses: the bad worker meta is not posted");
  ok(stderr.includes("worker meta rejected"), "responses: the bad worker meta is reported");

  // Numeric id / non-boolean ok are refused before resolving anything.
  sendLine(chatLine(relayEnvelope({
    packet: "qos-pump", packet_hash: PACKET_HASH, msg: "I1", kind: "challenge",
    requires_response: true, text: "badid",
  })).text);
  ok(await waitFor(() => (stderr.match(/ignored a worker line/g) || []).length >= 2),
    "responses: a numeric id and a non-boolean ok are ignored", stderr.slice(-400));

  // An unsolicited response id is ignored; a later legitimate request using it
  // still works (it was never completed).
  sendLine(chatLine(relayEnvelope({
    packet: "qos-pump", packet_hash: PACKET_HASH, msg: "S1", kind: "challenge",
    requires_response: true, text: "stale",
  })).text);
  ok(await waitFor(() => replyLine("S1-reply") !== ""), "correlation: the real reply after an unsolicited id arrives", stderr.slice(-300));
  ok(stderr.includes("unknown id"), "correlation: the unsolicited response id is reported");
  sendLine(chatLine(relayEnvelope({
    packet: "qos-pump", packet_hash: PACKET_HASH, msg: "stale-1", kind: "challenge",
    requires_response: true, text: "legitimate reuse",
  })).text);
  ok(await waitFor(() => replyLine("stale-1-reply") !== ""), "correlation: a never-completed id is reusable", stderr.slice(-300));

  // An over-size stdout line (newline in the same chunk) is discarded; the
  // following valid response is still handled.
  sendLine(chatLine(relayEnvelope({
    packet: "qos-pump", packet_hash: PACKET_HASH, msg: "O1", kind: "challenge",
    requires_response: true, text: "oversize",
  })).text);
  ok(await waitFor(() => replyLine("O1-reply") !== ""), "bounds: an over-size worker line is skipped, not fatal", stderr.slice(-300));
  ok(stderr.includes("over-size") || stderr.includes("discarded"), "bounds: the over-size worker line is reported");

  // Ten untagged requests (M06 plus these nine) produce one hint.
  for (let n = 8; n <= 16; n++) {
    const line = chatLine(relayEnvelope({
      packet: "qos-pump",
      msg: `M${String(n).padStart(2, "0")}`,
      kind: "challenge",
      requires_response: true,
      text: "unclassified",
    }));
    child.stdin.write(`${line.text}\n`);
  }
  ok(await waitFor(() => stderr.includes("hint:")),
    "process: ten untagged requests produce the hint", stderr.slice(-400));
  child.stdin.write(`${chatLine(relayEnvelope({
    packet: "qos-pump",
    msg: "M17",
    kind: "challenge",
    requires_response: true,
    text: "one more",
  })).text}\n`);
  await sleep(250);
  ok(stderr.split("hint:").length - 1 === 1, "process: the hint is logged only once");

  child.stdin.end();
  const code = await Promise.race([closed, sleep(5000).then(() => "timeout")]);
  ok(code === 0, `process: clean shutdown (got ${code})`, stderr.slice(-300));
  ok(stderr.includes("ignored a chat line"), "process: drops are reported on stderr");
} finally {
  try { child.kill(); } catch { /* already gone */ }
}

// ── 3. a worker that never reads stdin and ignores SIGTERM ─────────────────
//
// The shutdown deadline must not depend on stdin drainage: one queued line is
// enough, and a flooded queue must not keep the relay alive past the kill.

const sleeperPath = join(dir, "sleeper.mjs");
writeFileSync(sleeperPath, `process.on("SIGTERM", () => {});\nsetInterval(() => {}, 1000);\n`);
const sleeperCommand = `node ${JSON.stringify(sleeperPath)}`;

async function runSleeper(lines, label) {
  const proc = spawn(process.execPath, [
    join(here, "exec-worker.mjs"),
    "--dry-run",
    "--command", sleeperCommand,
  ], { cwd: here, stdio: ["pipe", "pipe", "pipe"] });
  let out = "";
  let err = "";
  proc.stdout.on("data", (d) => { out += d.toString(); });
  proc.stderr.on("data", (d) => { err += d.toString(); });
  const done = new Promise((resolve) => proc.on("close", resolve));
  const started = Date.now();
  if (lines.length) proc.stdin.write(`${lines.join("\n")}\n`);
  await sleep(400);
  proc.stdin.end();
  const result = await Promise.race([done, sleep(9000).then(() => "timeout")]);
  const ms = Date.now() - started;
  ok(result === 0, `${label}: the relay exits cleanly (got ${result})`, err.slice(-300));
  ok(result !== "timeout" && ms < 8000, `${label}: shutdown does not wait for stdin drainage (${ms}ms)`);
  return err;
}

try {
  const one = chatLine(relayEnvelope({
    packet: "qos-pump", msg: "Z1", kind: "challenge", requires_response: true, text: "one line",
  })).text;
  await runSleeper([one], "sleeper: one queued line");

  const flood = [];
  const floodText = "flood the queue with a deliberately long line so the byte cap is reached ".repeat(13);
  for (let i = 0; i < 400; i++) {
    flood.push(chatLine(relayEnvelope({
      packet: "qos-pump",
      msg: `Q${i}`,
      kind: "challenge",
      requires_response: true,
      text: floodText,
    })).text);
  }
  const floodErr = await runSleeper(flood, "sleeper: a flooded queue");
  ok(floodErr.includes("queue is full"), "sleeper: the input queue bound is reported", floodErr.slice(-300));
} finally {
  try { rmSync(dir, { recursive: true, force: true }); } catch { /* best effort */ }
}

// ── 4. --pass-env refuses capabilities without echoing them ────────────────

{
  const refusal = spawnSync(process.execPath, [
    join(here, "exec-worker.mjs"),
    "--dry-run",
    "--command", "node",
    "--pass-env", "QOS_ROOM",
  ], {
    cwd: here,
    encoding: "utf8",
    env: { ...process.env, QOS_ROOM: "cap:room:refusal-canary" },
  });
  ok(refusal.status === 1, "env: --pass-env QOS_ROOM exits 1", String(refusal.status));
  ok(refusal.stderr.includes("QOS_ROOM") && !refusal.stderr.includes("refusal-canary") &&
    !refusal.stdout.includes("refusal-canary"), "env: the refusal never echoes the capability");

  const capRefusal = spawnSync(process.execPath, [
    join(here, "exec-worker.mjs"),
    "--dry-run",
    "--command", "node",
    "--pass-env", "SECRET_CAP",
  ], {
    cwd: here,
    encoding: "utf8",
    env: { ...process.env, SECRET_CAP: "cap:room:value-canary" },
  });
  ok(capRefusal.status === 1, "env: a pass-env value that is a capability exits 1", String(capRefusal.status));
  ok(!capRefusal.stderr.includes("value-canary") && !capRefusal.stdout.includes("value-canary"),
    "env: the capability-bearing value is never echoed");
}

console.log(`\n${fail === 0 ? "ALL PASS" : `${fail} FAILED`}`);
process.exit(fail === 0 ? 0 : 1);
