import { readFileSync } from "node:fs";
import { join } from "node:path";
import { createRunner, assert, assertEqual, BROWSER_ROOT } from "./helpers/harness.mjs";

const ROOT = join(BROWSER_ROOT, "..", "..");
const { Room, QUEUE_MAX_MSGS, QUEUE_MAX_BYTES } = await import(join(ROOT, "packages", "signaling", "dist", "room.js"));
const runner = createRunner("signaling-queue.test.mjs");

function heldPeer(id) {
  return { id, ws: null, joinedAt: 0, graceTimer: null, queue: [], queuedBytes: 0, dropped: 0 };
}

await runner.test("queue overflow drops oldest first and counts drops; capacity is declared", async () => {
  const room = new Room("r");
  const peer = heldPeer("p1");
  room.add(peer);
  for (let i = 0; i < QUEUE_MAX_MSGS + 5; i++) room.send("p1", { seq: i }, true);
  assertEqual(peer.queue.length, QUEUE_MAX_MSGS);
  assertEqual(peer.dropped, 5);
  assertEqual(JSON.parse(peer.queue[0]).seq, 5, "oldest dropped, newest kept");
  assertEqual(JSON.parse(peer.queue[peer.queue.length - 1]).seq, QUEUE_MAX_MSGS + 4);
  const stats = room.queueStats();
  assertEqual(stats.maxMsgs, QUEUE_MAX_MSGS);
  assertEqual(stats.maxBytes, QUEUE_MAX_BYTES);
  assertEqual(stats.dropped, 5);
  assertEqual(stats.held, 1);
});

await runner.test("byte cap drops oldest to stay under the declared limit; flush replays oldest first", async () => {
  const room = new Room("r");
  const peer = heldPeer("p2");
  room.add(peer);
  const payload = "x".repeat(Math.floor(QUEUE_MAX_BYTES / 10));
  for (let i = 0; i < 14; i++) room.send("p2", { seq: i, payload }, true);
  assert(peer.queue.length < 14, "byte cap evicted entries");
  assert(peer.queuedBytes <= QUEUE_MAX_BYTES);
  assert(peer.dropped > 0, "drops counted");
  const sent = [];
  peer.ws = { readyState: 1, send: (msg) => sent.push(JSON.parse(msg)) };
  assertEqual(room.flush(peer), sent.length);
  assertEqual(sent.map((m) => m.seq), sent.map((m) => m.seq).slice().sort((a, b) => a - b));
  assertEqual(peer.queue.length, 0);
  assertEqual(peer.queuedBytes, 0);
});

await runner.test("GET / reports declared queue caps and observable drops", async () => {
  const serverSrc = readFileSync(join(ROOT, "packages", "signaling", "src", "server.ts"), "utf8");
  assert(serverSrc.includes("queueMaxMsgs: QUEUE_MAX_MSGS"), "caps reported");
  assert(serverSrc.includes("queueDropped"), "drops reported");
  assert(serverSrc.includes("heldSeats"), "grace-held seats reported");
});

runner.summary();
