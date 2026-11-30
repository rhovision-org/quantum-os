// Offline selftest for exec-worker.mjs — no dependencies, no network, no room.
//
// Part 1 pins the pure protocol (marker, schema, caps, sizes, canonical JSON,
// argv splitting, result mapping). Part 2 spawns exec-worker.mjs --dry-run
// against a temporary fake worker and walks the full control sequence:
// hello → render → verify → shutdown, plus one inbound challenge.
//
// Run: node exec-worker.selftest.mjs

import { spawn } from "node:child_process";
import { mkdtempSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import {
  RELAY_SCHEMA,
  WORKER_SCHEMA,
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

// ── 1. pure protocol ───────────────────────────────────────────────────────

{
  const parsed = parseRelayText(LINE);
  ok(parsed.ok && parsed.envelope.schema === RELAY_SCHEMA, "parse: a marker line yields the envelope");
  ok(parsed.ok && parsed.envelope.msg === "M01", "parse: message id survives");
  ok(parseRelayText("just chat").ok === false, "parse: a line with no marker is refused");
  ok(parseRelayText("qos-relay/1 {not json").ok === false, "parse: bad JSON is refused");
  ok(parseRelayText(`qos-relay/1 {"schema":"qos-relay/2"}`).ok === false, "parse: an unknown schema is refused");
  ok(parseRelayText(`qos-relay/1 {"schema":"qos-relay/1","text":"cap:room:0123"}`).ok === false, "parse: a cap: token is refused");
  ok(parseRelayText(LINE, { maxBytes: 32 }).ok === false, "parse: an over-size line is refused");

  const reordered = canonicalJson({ b: 1, a: [2, { d: 3, c: 4 }] });
  ok(reordered === '{"a":[2,{"c":4,"d":3}],"b":1}', "canonical JSON sorts keys and stays compact", reordered);

  const line = chatLine(RELAY);
  ok(line.ok && line.text.startsWith("[qos-pump M01 announce] "), "chatLine: human head");
  ok(line.ok && line.text.includes(" qos-relay/1 "), "chatLine: carries the marker");
  ok(line.ok && parseRelayText(line.text).ok, "chatLine: round-trips through parseRelayText");
  ok(chatLine(relayEnvelope({ ...RELAY, text: "see cap:room:0123" })).ok === false, "chatLine: refuses a cap: token");

  ok(deriveResultKind("verify-request") === "verify-result", "kind: verify-request → verify-result");
  ok(deriveResultKind("challenge") === "verify-result", "kind: challenge → verify-result");
  ok(deriveResultKind("render") === "render-result", "kind: render → render-result");
  ok(deriveResultKind("claim") === "claim-result", "kind: claim → claim-result");
  ok(deriveResultKind("") === "result", "kind: none → result");

  const resultSummary = summaryText({ verified: false, documents: 8, problems: ["bad hash", "missing bundle"] });
  ok(/verified=false/.test(resultSummary) && /documents=8/.test(resultSummary) && /bad hash/.test(resultSummary), "summary: carries the verdict and problems", resultSummary);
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
  ok(validateRelayMeta(undefined).ok && validateRelayMeta(null).ok, "taxonomy: absent meta is fine");
  ok(validateRelayMeta(TAX).ok, "taxonomy: a valid claim meta is accepted");
  ok(TAXONOMY_CATEGORIES.every((category) => validateRelayMeta({ ...TAX, category }).ok),
    "taxonomy: every category validates");

  const taggedLine = chatLine(relayEnvelope({ ...RELAY, meta: TAX }));
  ok(taggedLine.ok && taggedLine.text.includes('"meta"'), "taxonomy: chatLine carries meta");
  const parsedTagged = parseRelayText(taggedLine.text);
  ok(parsedTagged.ok && parsedTagged.envelope.meta.category === "claim" &&
    parsedTagged.envelope.meta.about === "C01", "taxonomy: meta round-trips through chat");
  ok(validateRelayMeta({ ...TAX, future_key: "kept" }).ok, "taxonomy: unknown meta keys are preserved");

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
}

// ── 2. process walkthrough against a fake worker ───────────────────────────

const dir = mkdtempSync(join(tmpdir(), "qos-exec-worker-"));
const fakePath = join(dir, "fake-worker.mjs");
writeFileSync(fakePath, `import { createInterface } from "node:readline";
const out = (o) => process.stdout.write(JSON.stringify(o) + "\\n");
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
      result: { packet_hash: "${PACKET_HASH}", messages: [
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
    out({ schema: "qos.worker/1", id: m.msg, ok: true,
      result: { verified: true, documents: 8, payloads: 3, rgen_bundles: 1, problems: [] } });
    return;
  }
});
rl.on("close", () => setTimeout(() => process.exit(0), 50));
`);

const command = `node ${JSON.stringify(fakePath)}`;
let stdout = "";
let stderr = "";
const child = spawn(process.execPath, [
  join(here, "exec-worker.mjs"),
  "--dry-run",
  "--packet", "fake-packet",
  "--rgen", "antoine=/tmp/antoine",
  "--command", command,
], { cwd: here, stdio: ["pipe", "pipe", "pipe"] });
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

try {
  ok(await waitFor(() => stdout.includes("[exec-worker] worker fake-worker/1")), "process: hello was driven", stderr.slice(-300));
  ok(await waitFor(() => stdout.includes("M01 announce") && stdout.includes("M02 claim")), "process: render posted the packet's messages", stderr.slice(-300));
  ok(await waitFor(() => stdout.includes('"category":"announce"') && stdout.includes('"category":"claim"')),
    "process: render meta passes through", stderr.slice(-300));
  ok(await waitFor(() => stderr.includes("taxonomy: announce=1 claim=1 unclassified=0")),
    "process: render logs a taxonomy summary", stderr.slice(-300));
  ok(await waitFor(() => stdout.includes('"msg":"verify"') && stdout.includes("verify-result") && stdout.includes("verified=true")),
    "process: verify posted one verify-result", stderr.slice(-300));
  ok(await waitFor(() => stdout.includes('"about":"qos-pump"') && stdout.includes('"category":"verify-result"')),
    "process: the startup verify is labelled", stderr.slice(-300));

  // A tagged challenge reaches the worker and comes back paired by about +
  // in_reply_to.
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
  child.stdin.write(`${chatLine(challenge).text}\n`);
  ok(await waitFor(() => stdout.includes('"msg":"M03-reply"') && stdout.includes('"about":"C02"') &&
    stdout.includes('"in_reply_to":"M03"')),
  "process: a tagged challenge became a tagged verify-result", stderr.slice(-300));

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
  const beforeBad = stdout;
  const badPayload = {
    schema: RELAY_SCHEMA,
    packet: "qos-pump",
    msg: "M07",
    kind: "challenge",
    requires_response: true,
    text: "bad meta",
    meta: { schema: "qos-relay-taxonomy/2", category: "challenge", about: "C02" },
  };
  child.stdin.write(`[qos-pump M07 challenge] bad meta qos-relay/1 ${JSON.stringify(badPayload)}\n`);
  await sleep(300);
  ok(stdout === beforeBad, "process: an invalid meta line is dropped");
  ok(stderr.includes("meta:"), "process: the invalid meta reason is reported");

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
  try { rmSync(dir, { recursive: true, force: true }); } catch { /* best effort */ }
}

console.log(`\n${fail === 0 ? "ALL PASS" : `${fail} FAILED`}`);
process.exit(fail === 0 ? 0 : 1);
