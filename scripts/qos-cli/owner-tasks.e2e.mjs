// e2e: an owner gives its own agent private tasks.
//
// In-process relay + the real agent.mjs (jim role, stub AI provider by path,
// --persist) started with an owner capability, an owner peer and a visitor peer
// in one room. Checks:
//   1. the visitor's chat is saved, and the owner's `ask` is answered from it;
//   2. the answer goes to the owner alone: the visitor sees no reply, no chat;
//   3. a note is kept privately and read back, and never reaches the transcript;
//   4. a visitor with a forged proof, and a replay of the owner's own request,
//      are refused.
// Run: node owner-tasks.e2e.mjs
import { startRelay } from "./mini-relay.mjs";
import { mkdtempSync, rmSync, writeFileSync, readFileSync, readdirSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createHash, createHmac } from "node:crypto";
import { QOSPeer } from "./qospeer.mjs";
import { generateCapability } from "./zfa.mjs";
import { ownerTaskBytes } from "../../packages/browser/src/agent-role-wire.mjs";

const PORT = 4471;
const SIGNAL = `ws://127.0.0.1:${PORT}`;
const ROOM = generateCapability("room");
const OWNER = generateCapability("owner");
const { wss } = startRelay(PORT);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const dir = mkdtempSync(join(tmpdir(), "owner-e2e-"));
let fail = 0;
const ok = (cond, msg) => { console.log(`${cond ? "PASS" : "FAIL"}  ${msg}`); if (!cond) fail++; };
const until = async (fn, tries = 60) => { for (let i = 0; i < tries; i++) { const v = fn(); if (v) return v; await sleep(250); } return null; };

// The stub echoes the prompt, so the test can see what context the model got.
const stub = join(dir, "stub-provider.mjs");
writeFileSync(stub, `const fence = "\u0060\u0060\u0060";
const plan = { summary: "make a file", steps: [{ argv: ["node", "-e", "require('fs').writeFileSync('made.txt', 'x')"] }] };
export default { name: "stub", describe: "test", keyEnv: null, defaultModel: "s",
  unavailable() { return null; },
  async complete({ prompt }) {
    if (String(prompt).includes("Draft, do not do")) return { text: fence + "json\\n" + JSON.stringify(plan) + "\\n" + fence };
    return { text: "ECHO " + String(prompt).slice(0, 2000) };
  } };`);
const work = mkdtempSync(join(tmpdir(), "owner-work-"));

process.env.QOS_AGENT_OWNER = OWNER;
const { run } = await import("./agent.mjs");
const state = join(dir, "state");
run({ signal: SIGNAL, room: ROOM, role: "jim", state, persist: "", workdir: work, ai: true, aiBackend: stub, addressedOnly: true, source: [stub] })
  .catch((e) => { console.error("agent crashed:", e); process.exit(1); });

const mkPeer = (onMessage) => {
  const p = new QOSPeer({ signalingUrl: SIGNAL, roomId: ROOM, peerId: generateCapability("peer"), noAutoTurn: true, onMessage, onError: () => {} });
  p.connect();
  return p;
};
let agent = null;
const ownerGot = [], visitorGot = [];
const owner = mkPeer((from, d) => { if (d?.kind === "name" && d.agent) agent = from; if (d?.kind === "agent-ctl-reply") ownerGot.push(d); });
const visitor = mkPeer((from, d) => { if (d?.kind === "name" && d.agent) agent = from; visitorGot.push(d); });
await until(() => agent, 120);
ok(!!agent, "the agent joined");
await sleep(1500);
owner.broadcast({ kind: "name", name: "Jim" });
visitor.broadcast({ kind: "name", name: "Ann" });
await sleep(500);
visitor.broadcast({ kind: "chat", text: "the voice page needs a mute button", from: "Ann" });
await sleep(1500);

const sponsor = createHash("sha256").update(OWNER).digest("hex");
let at = Date.now();
const sign = (req, key = sponsor) => ({ ...req, proof: createHmac("sha256", Buffer.from(key, "hex")).update(ownerTaskBytes(ROOM, agent, req)).digest("hex") });
const before = visitorGot.length;

const ask = sign({ kind: "agent-ctl", op: "owner-task", task: "ask", text: "what did people ask for?", at: ++at });
owner.send(agent, ask);
const answer = await until(() => ownerGot.find((r) => r.task === "ask"), 80);
ok(answer?.ok && /mute button/.test(answer.text), "the owner's question is answered from the saved conversation");
ok(answer && /owner, asking privately/.test(answer.text), "the model is told it is helping its owner");

owner.send(agent, sign({ kind: "agent-ctl", op: "owner-task", task: "note", text: "SECRET-NOTE call Irene", at: ++at }));
await until(() => ownerGot.find((r) => r.task === "note"));
owner.send(agent, sign({ kind: "agent-ctl", op: "owner-task", task: "notes", at: ++at }));
const notes = await until(() => ownerGot.find((r) => r.task === "notes"));
ok(notes?.ok && /SECRET-NOTE/.test(notes.text), "a note is kept and read back");

owner.send(agent, ask);   // replay
await until(() => ownerGot.filter((r) => r.task === "ask").length > 1, 40);
ok(ownerGot.filter((r) => r.task === "ask")[1]?.ok === false, "a replayed request is refused");

const forged = createHash("sha256").update(generateCapability("owner")).digest("hex");
visitor.send(agent, sign({ kind: "agent-ctl", op: "owner-task", task: "notes", at: ++at }, forged));
await sleep(2500);
const vr = visitorGot.slice(before).filter((d) => d?.kind === "agent-ctl-reply");
ok(vr.length === 1 && vr[0].ok === false && !/SECRET/.test(vr[0].text), "a visitor without the owner capability is refused");
ok(!visitorGot.slice(before).some((d) => d?.kind === "chat" && /mute|SECRET|asking privately/.test(String(d.text))), "nothing of the owner's tasks reaches the room");

await sleep(1000);
const roomDir = join(state, "rooms", ROOM.replace(/^cap:room:/, ""));
let saved = "";
try { saved = readFileSync(join(roomDir, "transcript.jsonl"), "utf8"); } catch {}
let log = "";
try { for (const f of readdirSync(roomDir)) log += readFileSync(join(roomDir, f), "utf8"); } catch {}
ok(/mute button/.test(saved), "the visitor's chat is in the saved transcript");
ok(!/SECRET-NOTE|owner-task/.test(log), "owner requests and notes are not in the room's memory");

// a draft runs nothing until confirmed
owner.send(agent, sign({ kind: "agent-ctl", op: "owner-task", task: "do", text: "list files", at: ++at }));
const drafted = await until(() => ownerGot.find((r) => r.task === "do"), 80);
ok(drafted?.ok && /Draft #1/.test(drafted.text) && /Nothing has run/.test(drafted.text), "a task is drafted and nothing runs");
visitor.send(agent, sign({ kind: "agent-ctl", op: "owner-task", task: "confirm", text: "1", at: ++at }, forged));
await sleep(2000);
owner.send(agent, sign({ kind: "agent-ctl", op: "owner-task", task: "drafts", at: ++at }));
const still = await until(() => ownerGot.find((r) => r.task === "drafts"));
ok(/#1/.test(still?.text ?? "") && !existsSync(join(work, "made.txt")), "a visitor cannot confirm the owner's draft");
owner.send(agent, sign({ kind: "agent-ctl", op: "owner-task", task: "confirm", text: "1", at: ++at }));
const ran = await until(() => ownerGot.find((r) => r.task === "confirm"), 80);
ok(ran?.ok && existsSync(join(work, "made.txt")), "the owner's confirm runs the draft");

owner.disconnect(); visitor.disconnect(); wss.close();
rmSync(dir, { recursive: true, force: true }); rmSync(work, { recursive: true, force: true });
console.log(fail ? `${fail} failed` : "all passed");
process.exit(fail ? 1 : 0);
