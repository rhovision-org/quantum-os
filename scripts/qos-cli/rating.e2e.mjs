// e2e: an agent rates only when its owner turns it on, and gives the reason (#484 step 11).
//
// In-process relay + the real agent.mjs (skeptic, with an owner capability) +
// an owner peer and a visitor peer:
//   1. off by default: a lemma gets no rating;
//   2. a visitor asking to turn it on is refused;
//   3. the owner turns it on: the next lemma is rated, signed, with its reason;
//   4. the owner turns it off again, and a further lemma gets no rating.
// Run: node rating.e2e.mjs
import { startRelay } from "./mini-relay.mjs";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { QOSPeer } from "./qospeer.mjs";
import { generateCapability } from "./zfa.mjs";

const PORT = 4473;
const SIGNAL = `ws://127.0.0.1:${PORT}`;
const ROOM = generateCapability("room");
const OWNER = generateCapability("owner");
const { wss } = startRelay(PORT);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const dir = mkdtempSync(join(tmpdir(), "rating-e2e-"));
let fail = 0;
const ok = (cond, msg) => { console.log(`${cond ? "PASS" : "FAIL"}  ${msg}`); if (!cond) fail++; };
const until = async (fn, tries = 60) => { for (let i = 0; i < tries; i++) { const v = fn(); if (v) return v; await sleep(250); } return null; };

process.env.QOS_AGENT_OWNER = OWNER;
const { run } = await import("./agent.mjs");
run({ signal: SIGNAL, room: ROOM, role: "skeptic", state: join(dir, "state"), verbose: false })
  .catch((e) => { console.error("agent crashed:", e); process.exit(1); });

const mkPeer = (onMessage) => {
  const p = new QOSPeer({ signalingUrl: SIGNAL, roomId: ROOM, peerId: generateCapability("peer"), noAutoTurn: true, onMessage, onError: () => {} });
  p.connect();
  return p;
};
let agent = null;
const ratings = [], replies = [], visitorReplies = [];
const owner = mkPeer((from, d) => {
  if (d?.kind === "name" && d.agent) agent = from;
  if (d?.kind === "agent-ctl-reply") replies.push(d);
  if (d?.kind === "rating-publish") ratings.push(d);
});
const visitor = mkPeer((from, d) => { if (d?.kind === "name" && d.agent) agent = from; if (d?.kind === "agent-ctl-reply") visitorReplies.push(d); });
try {
  await until(() => agent, 120);
  ok(!!agent, "the agent joined");
  await sleep(800);
  owner.broadcast({ kind: "lemma", name: "one", twists: "^v", who: "owner" });
  await sleep(1500);
  ok(ratings.length === 0, "off by default: no rating");

  visitor.send(agent, { kind: "agent-ctl", op: "rate", owner: generateCapability("owner"), on: true });
  await until(() => visitorReplies.length);
  ok(visitorReplies[0]?.ok === false, "a visitor can't turn rating on");

  owner.send(agent, { kind: "agent-ctl", op: "rate", owner: OWNER, on: true });
  await until(() => replies.length);
  ok(replies[0]?.ok === true && /rating is on/.test(replies[0].text), "the owner turns it on");
  owner.broadcast({ kind: "lemma", name: "two", twists: "^^<<", who: "owner" });
  const r = await until(() => ratings[0]);
  ok(!!r, "the lemma is rated");
  ok(r && r.value === 2 && /pairwise/.test(r.reason ?? ""), `with its reason — "${r?.reason}"`);
  ok(r && r.subject?.kind === "claim" && r.subject.id === "lemma:two:^^<<", "the subject is the lemma, as the browser names it");
  ok(r && !!r.dyncap, "the rating is signed");

  owner.send(agent, { kind: "agent-ctl", op: "rate", owner: OWNER, on: false });
  await until(() => replies.length > 1);
  owner.broadcast({ kind: "lemma", name: "three", twists: "^v", who: "owner" });
  await sleep(1500);
  ok(ratings.length === 1, "off again: no further rating");
} finally {
  try { owner.disconnect(); visitor.disconnect(); } catch {}
  try { wss.close(); } catch {}
  rmSync(dir, { recursive: true, force: true });
  await sleep(200);
  console.log(fail ? `\n${fail} FAILED` : "\nrating e2e: all passed");
  process.exit(fail ? 1 : 0);
}
