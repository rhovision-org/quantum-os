// e2e: exec-worker.mjs joins a real room and exchanges one announce and one
// verify-result with a browser-shaped peer (a QOSPeer driver), then answers a
// challenge. This is the issue's acceptance scenario, automated. It also checks
// the room capability supplied through QOS_ROOM never reaches the worker, and
// that a room with nobody in it exits 2.
//
// Needs the qos-cli dependencies (ws + werift): `npm install` first.
// Run: node exec-worker.e2e.mjs

import { startRelay } from "./mini-relay.mjs";
import { spawn } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { QOSPeer } from "./qospeer.mjs";
import { generateCapability } from "./zfa.mjs";
import { chatLine, relayEnvelope, requestCorrelation } from "./exec-worker-protocol.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const PORT = Number(process.env.QOS_E2E_PORT || 4466);
const ROOM = generateCapability("room");
const PACKET_HASH = "b".repeat(64);
const { wss } = startRelay(PORT);
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

let fail = 0;
const ok = (condition, message, detail = "") => {
  console.log(`${condition ? "PASS" : "FAIL"}  ${message}${detail ? `  (${detail})` : ""}`);
  if (!condition) fail++;
};

const dir = mkdtempSync(join(tmpdir(), "qos-exec-worker-e2e-"));
const fakePath = join(dir, "fake-worker.mjs");
writeFileSync(fakePath, `import { createInterface } from "node:readline";
import { appendFileSync, writeFileSync } from "node:fs";
const dir = process.argv[2];
const out = (o) => process.stdout.write(JSON.stringify(o) + "\\n");
writeFileSync(dir + "/env.json", JSON.stringify({ QOS_ROOM: process.env.QOS_ROOM ?? null }));
const record = (o) => appendFileSync(dir + "/forwarded.jsonl", JSON.stringify(o) + "\\n");
const rl = createInterface({ input: process.stdin, crlfDelay: Infinity });
rl.on("line", (line) => {
  let m;
  try { m = JSON.parse(line); } catch { return; }
  if (m.schema === "qos.worker/1") {
    if (m.op === "hello") out({ schema: "qos.worker/1", id: m.id, ok: true,
      result: { worker: "fake-worker/1", ops: ["hello", "render", "verify", "shutdown"], max_line_bytes: 65536, network: false } });
    else if (m.op === "render") out({ schema: "qos.worker/1", id: m.id, ok: true,
      result: { packet_hash: "${PACKET_HASH}", messages: [
        { packet: "qos-pump", msg: "M01", kind: "announce", refs: ["R01"], requires_response: false, text: "Pump duty screen ready for review." }
      ] } });
    else if (m.op === "verify") out({ schema: "qos.worker/1", id: m.id, ok: true,
      result: { verified: true, documents: 8, payloads: 3, rgen_bundles: 1, levels: {}, problems: [] } });
    else if (m.op === "shutdown") { out({ schema: "qos.worker/1", id: m.id, ok: true, result: { by: "signal" } }); setTimeout(() => process.exit(0), 10); }
    return;
  }
  if (m.schema === "qos-relay/1") {
    record(m);
    out({ schema: "qos.worker/1", id: (m.relay && m.relay.id) || m.msg, ok: true,
      result: { verified: true, documents: (m.relay && m.relay.id) || 8, payloads: 3, rgen_bundles: 1, problems: [] } });
  }
});
rl.on("close", () => setTimeout(() => process.exit(0), 50));
`);

let out = "";
let err = "";
const child = spawn(process.execPath, [
  join(here, "exec-worker.mjs"),
  "--signal", `ws://127.0.0.1:${PORT}`,
  "--name", "exec-worker-e2e",
  "--packet", "fake-packet",
  "--rgen", "antoine=/tmp/antoine",
  "--command", `node ${JSON.stringify(fakePath)} ${JSON.stringify(dir)}`,
  "--wait", "15000",
], {
  cwd: here,
  stdio: ["ignore", "pipe", "pipe"],
  // The room comes through QOS_ROOM here, so the test proves the capability is
  // not inherited by the worker.
  env: { ...process.env, QOS_ROOM: ROOM },
});
child.stdout.on("data", (d) => { out += d.toString(); });
child.stderr.on("data", (d) => { err += d.toString(); });
const childClosed = new Promise((resolve) => child.on("close", resolve));

const received = [];
const kinds = new Set();
const driver = new QOSPeer({
  signalingUrl: `ws://127.0.0.1:${PORT}`,
  roomId: ROOM,
  peerId: generateCapability("peer"),
  noAutoTurn: true,
  onMessage: (_from, data) => {
    if (!data || typeof data !== "object") return;
    kinds.add(data.kind);
    if (data.kind === "chat" && typeof data.text === "string") received.push(data.text);
  },
  onError: () => {},
});
driver.connect();

const received2 = [];
const driver2 = new QOSPeer({
  signalingUrl: `ws://127.0.0.1:${PORT}`,
  roomId: ROOM,
  peerId: generateCapability("peer"),
  noAutoTurn: true,
  onMessage: (_from, data) => {
    if (data && data.kind === "chat" && typeof data.text === "string") received2.push(data.text);
  },
  onError: () => {},
});
driver2.connect();

const waitFor = async (predicate, tries = 80) => {
  for (let i = 0; i < tries; i++) {
    if (predicate()) return true;
    await sleep(250);
  }
  return false;
};
const forwarded = () => (existsSync(join(dir, "forwarded.jsonl"))
  ? readFileSync(join(dir, "forwarded.jsonl"), "utf8").trim().split("\n").filter(Boolean).map((line) => JSON.parse(line))
  : []);

try {
  ok(await waitFor(() => driver.channels.size > 0), "the driver reached the relay");
  ok(await waitFor(() => driver2.channels.size > 0), "the second driver reached the relay");
  ok(await waitFor(() => received.some((t) => t.includes("M01 announce") && t.includes('"schema":"qos-relay/1"'))),
    "the driver received the packet's announce", err.slice(-400));
  ok(await waitFor(() => received.some((t) => t.includes('"msg":"verify"') && t.includes("verify-result") &&
    t.includes("verified=true") && t.includes('"about":"qos-pump"'))),
  "the driver received one tagged verify-result", err.slice(-400));

  ok(await waitFor(() => existsSync(join(dir, "env.json"))), "the worker reported its environment", err.slice(-400));
  const seen = JSON.parse(readFileSync(join(dir, "env.json"), "utf8"));
  ok(seen.QOS_ROOM === null, "the room capability supplied by QOS_ROOM never reaches the worker");

  const challenge = relayEnvelope({
    packet: "qos-pump",
    packet_hash: PACKET_HASH,
    msg: "M03",
    kind: "challenge",
    refs: ["C02"],
    requires_response: true,
    text: "Confirm the sensitivity keeps the card.",
    meta: { schema: "qos-relay-taxonomy/1", category: "challenge", about: "C02" },
  });
  const challengeLine = chatLine(challenge);
  ok(challengeLine.ok, "the driver built a tagged challenge line");
  driver.broadcast({ kind: "chat", text: challengeLine.text });
  ok(await waitFor(() => received.some((t) => t.includes('"msg":"M03-reply"') && t.includes('"about":"C02"') &&
    t.includes('"in_reply_to":"M03"') && t.includes('"category":"verify-result"'))),
  "the relay answered the tagged challenge with a tagged verify-result", err.slice(-400));
  ok(await waitFor(() => forwarded().some((envelope) => envelope.msg === "M03" &&
    envelope.meta?.category === "challenge" && envelope.requires_response === true &&
    envelope.relay?.from === driver.peerId)),
  "the worker received the decoded challenge with its meta and sender", err.slice(-400));

  // Two different peers using the same msg are independent: distinct relay ids
  // and distinct relay.from values, and both are answered.
  const sameMsgA = relayEnvelope({
    packet: "qos-pump", packet_hash: PACKET_HASH, msg: "M04", kind: "challenge",
    requires_response: true, text: "same msg from driver A",
  });
  const sameMsgB = relayEnvelope({
    packet: "qos-pump", packet_hash: PACKET_HASH, msg: "M04", kind: "challenge",
    requires_response: true, text: "same msg from driver B",
  });
  driver.broadcast({ kind: "chat", text: chatLine(sameMsgA).text });
  driver2.broadcast({ kind: "chat", text: chatLine(sameMsgB).text });
  ok(await waitFor(() => forwarded().filter((envelope) => envelope.msg === "M04").length === 2),
    "the same msg from two peers is forwarded twice", err.slice(-400));
  const sameMsg = forwarded().filter((envelope) => envelope.msg === "M04");
  const relayIds = sameMsg.map((envelope) => envelope.relay?.id);
  const senders = sameMsg.map((envelope) => envelope.relay?.from);
  ok(relayIds.length === 2 && relayIds[0] !== relayIds[1] &&
    relayIds.every((id) => /^r:\d+$/.test(id || "")),
  "same-msg requests carry distinct relay ids", relayIds.join(","));
  ok(new Set(senders).size === 2 && senders.includes(driver.peerId) && senders.includes(driver2.peerId),
    "the worker sees each requester's peer id",
    senders.map((sender) => String(sender).slice(0, 18)).join(","));
  ok(await waitFor(() => received.filter((text) => text.includes('"msg":"M04-reply"')).length === 2),
    "both same-msg requests are answered in the room", err.slice(-400));
  const m04Replies = received.filter((text) => text.includes('"msg":"M04-reply"'));
  const correlations = m04Replies.map((text) => /"correlation":"([^"]+)"/.exec(text)?.[1]);
  ok(correlations.includes(requestCorrelation(driver.peerId, "M04")) &&
    correlations.includes(requestCorrelation(driver2.peerId, "M04")),
    "each requester can match its own reply by room-safe correlation", correlations.join(","));

  ok([...kinds].every((kind) => kind === "chat" || kind === "name"),
    "the relay sent only name and chat envelopes", [...kinds].join(","));
  ok(!out.includes(ROOM) && !err.includes(ROOM), "the room capability never appears in output");
  ok(!readFileSync(join(dir, "forwarded.jsonl"), "utf8").includes(ROOM),
    "the room capability never appears in a forwarded line");

  child.kill("SIGTERM");
  const code = await Promise.race([childClosed, sleep(5000).then(() => "timeout")]);
  ok(code === 0, `the relay shut down cleanly (got ${code})`, err.slice(-400));

  // A room with nobody in it: exit 2 within --wait.
  const emptyRoom = generateCapability("room");
  const emptyDir = mkdtempSync(join(tmpdir(), "qos-exec-worker-empty-"));
  try {
    const noPeer = spawn(process.execPath, [
      join(here, "exec-worker.mjs"),
      "--signal", `ws://127.0.0.1:${PORT}`,
      "--name", "exec-worker-no-peer",
      "--command", `node ${JSON.stringify(fakePath)} ${JSON.stringify(emptyDir)}`,
      "--wait", "800",
    ], {
      cwd: here,
      stdio: ["ignore", "pipe", "pipe"],
      env: { ...process.env, QOS_ROOM: emptyRoom },
    });
    let noPeerErr = "";
    noPeer.stderr.on("data", (d) => { noPeerErr += d.toString(); });
    const noPeerClosed = new Promise((resolve) => noPeer.on("close", resolve));
    const noPeerCode = await Promise.race([noPeerClosed, sleep(8000).then(() => "timeout")]);
    ok(noPeerCode === 2, `a room with no peer exits 2 (got ${noPeerCode})`, noPeerErr.slice(-400));
  } finally {
    try { rmSync(emptyDir, { recursive: true, force: true }); } catch { /* best effort */ }
  }
} catch (error) {
  fail++;
  console.error("TEST ERROR:", error?.stack ?? error);
} finally {
  try { child.kill(); } catch { /* already gone */ }
  try { driver.disconnect(); } catch { /* already gone */ }
  try { driver2.disconnect(); } catch { /* already gone */ }
  try { wss.close(); } catch { /* already closed */ }
  try { rmSync(dir, { recursive: true, force: true }); } catch { /* best effort */ }
  console.log(`\n${fail === 0 ? "PASS" : "FAIL"}: exec-worker.e2e.mjs`);
  setTimeout(() => process.exit(fail === 0 ? 0 : 1), 200);
}
