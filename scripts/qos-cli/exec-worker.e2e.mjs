// e2e: exec-worker.mjs joins a real room and exchanges one announce and one
// verify-result with a browser-shaped peer (a QOSPeer driver), then answers a
// challenge. This is the issue's acceptance scenario, automated.
//
// Needs the qos-cli dependencies (ws + werift): `npm install` first.
// Run: node exec-worker.e2e.mjs

import { startRelay } from "./mini-relay.mjs";
import { spawn } from "node:child_process";
import { mkdtempSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { QOSPeer } from "./qospeer.mjs";
import { generateCapability } from "./zfa.mjs";
import { chatLine, relayEnvelope } from "./exec-worker-protocol.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const PORT = 4466;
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
const out = (o) => process.stdout.write(JSON.stringify(o) + "\\n");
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
    out({ schema: "qos.worker/1", id: m.msg, ok: true,
      result: { verified: true, documents: 8, payloads: 3, rgen_bundles: 1, problems: [] } });
  }
});
rl.on("close", () => setTimeout(() => process.exit(0), 50));
`);

let out = "";
let err = "";
const child = spawn(process.execPath, [
  join(here, "exec-worker.mjs"),
  "--room", ROOM,
  "--signal", `ws://127.0.0.1:${PORT}`,
  "--name", "exec-worker-e2e",
  "--packet", "fake-packet",
  "--rgen", "antoine=/tmp/antoine",
  "--command", `node ${JSON.stringify(fakePath)}`,
  "--wait", "15000",
], { cwd: here, stdio: ["ignore", "pipe", "pipe"] });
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

const waitFor = async (predicate, tries = 80) => {
  for (let i = 0; i < tries; i++) {
    if (predicate()) return true;
    await sleep(250);
  }
  return false;
};

try {
  ok(await waitFor(() => driver.channels.size > 0), "the driver reached the relay");
  ok(await waitFor(() => received.some((t) => t.includes("M01 announce") && t.includes('"schema":"qos-relay/1"'))),
    "the driver received the packet's announce", err.slice(-400));
  ok(await waitFor(() => received.some((t) => t.includes('"msg":"verify"') && t.includes("verify-result") &&
    t.includes("verified=true") && t.includes('"about":"qos-pump"'))),
  "the driver received one tagged verify-result", err.slice(-400));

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

  ok([...kinds].every((kind) => kind === "chat" || kind === "name"),
    "the relay sent only name and chat envelopes", [...kinds].join(","));
  ok(!out.includes(ROOM) && !err.includes(ROOM), "the room capability never appears in output");

  child.kill("SIGTERM");
  const code = await Promise.race([childClosed, sleep(5000).then(() => "timeout")]);
  ok(code === 0, `the relay shut down cleanly (got ${code})`, err.slice(-400));
} catch (error) {
  fail++;
  console.error("TEST ERROR:", error?.stack ?? error);
} finally {
  try { child.kill(); } catch { /* already gone */ }
  try { driver.disconnect(); } catch { /* already gone */ }
  try { wss.close(); } catch { /* already closed */ }
  try { rmSync(dir, { recursive: true, force: true }); } catch { /* best effort */ }
  console.log(`\n${fail === 0 ? "PASS" : "FAIL"}: exec-worker.e2e.mjs`);
  setTimeout(() => process.exit(fail === 0 ? 0 : 1), 200);
}
