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
  parseRelayText,
  chatLine,
  relayEnvelope,
  canonicalJson,
  deriveResultKind,
  summaryText,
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

  const summary = summaryText({ verified: false, documents: 8, problems: ["bad hash", "missing bundle"] });
  ok(/verified=false/.test(summary) && /documents=8/.test(summary) && /bad hash/.test(summary), "summary: carries the verdict and problems", summary);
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
        { msg: "M01", kind: "announce", refs: ["R01", "R02"], requires_response: false, text: "Pump duty screen ready for review." },
        { msg: "M02", kind: "claim", refs: ["C01"], requires_response: false, text: "Base power is 10 874 W." }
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
  ok(await waitFor(() => stdout.includes('"msg":"verify"') && stdout.includes("verify-result") && stdout.includes("verified=true")),
    "process: verify posted one verify-result", stderr.slice(-300));

  // An inbound challenge must reach the worker and come back as a verify-result.
  const challenge = relayEnvelope({
    schema: RELAY_SCHEMA,
    packet: "qos-pump",
    packet_hash: PACKET_HASH,
    msg: "M03",
    kind: "challenge",
    refs: ["C02"],
    requires_response: true,
    text: "Confirm the sensitivity keeps the card.",
  });
  child.stdin.write(`${chatLine(challenge).text}\n`);
  ok(await waitFor(() => stdout.includes('"msg":"M03"') && stdout.includes("verify-result")),
    "process: a challenge became a verify-result", stderr.slice(-300));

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
