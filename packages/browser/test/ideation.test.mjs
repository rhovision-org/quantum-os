import assert from "node:assert/strict";
import { test } from "node:test";
import { build } from "esbuild";
import { fileURLToPath } from "node:url";

const bundle = await build({
  stdin: {
    contents: `export * from './src/ideation-command.ts';
               export * from './src/sealed-ideation.ts';
               export * from './src/room-signatures.ts';
               export * from './src/dyncap.ts';`,
    resolveDir: fileURLToPath(new URL("../", import.meta.url)),
    loader: "ts",
  },
  bundle: true, format: "esm", platform: "node", write: false,
});
const { IdeationCommand, SealedIdeation, ideationScope, roomSigner, roundId, ideaCommitment, roundPhase, newDynCapState, signEnvelope, verifyEnvelope, verifyRoomRecord } = await import(
  "data:text/javascript;base64," + Buffer.from(bundle.outputFiles[0].text).toString("base64")
);

const room = "test-sealed-room";
const alice = new Uint8Array(32).fill(1);
const bob = new Uint8Array(32).fill(2);
const eve = new Uint8Array(32).fill(3);
const now = Date.now();
const storage = () => {
  const m = new Map();
  return { getItem: k => m.get(k) ?? null, setItem: (k, v) => m.set(k, v), removeItem: k => m.delete(k) };
};

test("the command seals locally, restores a private entry on reload and seeds a poll", () => {
  const s = storage();
  const host = new IdeationCommand(room, storage());
  let guest = new IdeationCommand(room, s);
  const transmitted = [];
  const polls = [];
  const lines = [];
  const command = (node, seed, arg, at) => node.handle(arg, seed, r => transmitted.push(r), (...p) => polls.push(p), x => lines.push(x), at);
  command(host, alice, "open Which design? | 10", now);
  assert.ok(guest.receive(transmitted[0], now));
  const id = transmitted[0].data.id;
  command(guest, bob, `commit ${id} A private draft`, now + 1);
  assert.equal(transmitted[1].data.kind, "commit");
  assert.ok(!JSON.stringify(transmitted).includes("A private draft"));
  assert.ok(host.receive(transmitted[1], now + 1));
  assert.ok(!host.receive(transmitted[1], now + 1));
  command(guest, bob, `reveal ${id}`, now + 2);
  assert.equal(transmitted.length, 2);

  guest = new IdeationCommand(room, s);
  host.advance(alice, r => transmitted.push(r), now + 10_000);
  assert.ok(guest.receive(transmitted[2], now + 10_000));
  command(guest, bob, `reveal ${id}`, now + 10_001);
  assert.equal(transmitted[3].data.text, "A private draft");
  assert.ok(!host.receive(transmitted[3], now + 20_000));
  assert.ok(host.receive(transmitted[3], now + 10_001));
  host.advance(alice, r => transmitted.push(r), now + 20_000);
  command(host, alice, `poll ${id}`, now + 20_001);
  assert.deepEqual(polls, [["Which design?", ["A private draft"]]]);

  const peer = new IdeationCommand(room, storage());
  for (const r of host.records()) assert.ok(peer.receive(JSON.parse(JSON.stringify(r)), now + 60_000));
  command(peer, bob, `status ${id}`, now + 60_000);
  assert.ok(lines.at(-2).includes("closed"));
  assert.equal(lines.at(-1), "A private draft");
});

test("room and phase receipts reject foreign signers, mismatches and late messages", () => {
  const scope = ideationScope(room);
  const a = roomSigner(alice, scope), b = roomSigner(bob, scope), e = roomSigner(eve, scope);
  const n = "ab".repeat(16);
  const id = roundId(scope, a.author, n);
  const open = a.sign({ kind: "open", id, nonce: n, question: "Drafts", commitBy: now + 100, revealBy: now + 200 });
  const commit = b.sign({ kind: "commit", id, hash: ideaCommitment(scope, id, b.author, n, "Valid idea") });
  const reveal = b.sign({ kind: "reveal", id, nonce: n, text: "Valid idea" });
  const s = new SealedIdeation(scope);
  assert.ok(!new SealedIdeation(ideationScope("another room")).ingest(open));
  assert.ok(s.ingest(open));
  assert.ok(!s.ingest(reveal));
  assert.ok(!s.ingest(e.sign({ kind: "lock", id, commits: [commit] })));
  assert.ok(s.ingest(a.sign({ kind: "lock", id, commits: [commit] })));
  assert.ok(!s.ingest(commit));
  assert.ok(!s.ingest(b.sign({ ...reveal.data, text: "Another idea" })));
  assert.ok(!s.ingest(e.sign(reveal.data)));
  assert.ok(s.ingest(reveal));
  assert.ok(!s.ingest(reveal));
  assert.ok(s.ingest(a.sign({ kind: "close", id, reveals: [reveal] })));
  assert.ok(!s.ingest(reveal));
  assert.ok(s.ingest(a.sign({ kind: "close", id, reveals: [] })));
  assert.equal(roundPhase(s.rounds.get(id), now + 300), "contested");
});

test("an unpublished withdrawal and a missing reveal do not hold a round open", () => {
  const s = new IdeationCommand(room, storage());
  const out = [], lines = [];
  const run = (seed, text, at = now) => s.handle(text, seed, r => out.push(r), () => assert.fail("no ideas to poll"), l => lines.push(l), at);
  run(alice, "open Seed a decision | 10");
  const id = out[0].data.id;
  run(bob, "commit I am going to withdraw");
  run(eve, "commit I am going offline");
  run(bob, "withdraw");
  s.advance(alice, r => out.push(r), now + 10_000);
  assert.equal(out.at(-1).data.commits.length, 1);
  run(bob, "reveal", now + 10_002);
  s.advance(alice, r => out.push(r), now + 20_000);
  assert.deepEqual(out.at(-1).data.reveals, []);
  run(alice, `status ${id}`, now + 20_001);
  assert.ok(lines.at(-1).includes("closed"));
});

// Synthetic fixtures only: distinguish the existing continuity verifier from
// transferable record authentication. A passing test records a limitation,
// not a successful security guarantee of dyncap.
test("hash-only continuity is not equivalent to independent record authorship", async () => {
  const identity = await newDynCapState(alice);
  const scope = ideationScope(room);
  const signer = roomSigner(alice, scope);
  const data = {kind: "withdraw", id: "ab".repeat(12)};
  const original = {kind: "ideation-record", data};
  const field = await signEnvelope(identity, room, original);
  const pinned = await verifyEnvelope(undefined, room, original, field);
  assert.equal(pinned.kind, "tofu");
  assert.equal((await verifyEnvelope(pinned.entry, room, original, field)).kind, "ok");
  const other = await newDynCapState(bob);
  assert.equal((await verifyEnvelope(pinned.entry, room, original,
    await signEnvelope(other, room, original))).kind, "anchor-mismatch");
  const altered = {...original, data: {...data, id: "cd".repeat(12)}};
  assert.equal((await verifyEnvelope(pinned.entry, room, altered, field)).kind, "ok",
    "continuity verifier cannot independently recompute the witness from the payload");
  assert.equal((await verifyEnvelope(undefined, room, altered, field)).kind, "tofu",
    "a fresh verifier cannot authenticate a forwarded historical record");
  const record = signer.sign(data);
  assert.ok(verifyRoomRecord(scope, JSON.parse(JSON.stringify(record))));
  assert.ok(!verifyRoomRecord(scope, {...record, data: altered.data}));
  assert.ok(!verifyRoomRecord(ideationScope("different-room"), record));
});

test("opener deadlines stop when a round closes, and withdrawn evidence survives local restart", () => {
  const st=storage(), sent=[];
  let cmd=new IdeationCommand(room,st);
  const run=(seed,arg,at)=>cmd.handle(arg,seed,r=>sent.push(r),()=>{},()=>{},at);
  assert.equal(cmd.nextDeadline(alice,now),undefined);
  run(alice,"open Recovery | 10",now);
  assert.equal(cmd.nextDeadline(alice,now),now+10000);
  assert.equal(cmd.nextDeadline(bob,now),undefined);
  run(bob,"commit private",now+1);
  run(bob,"withdraw",now+2);
  cmd.advance(alice,r=>sent.push(r),now+10000);
  assert.equal(sent.at(-1).data.commits.length,0);
  assert.equal(cmd.nextDeadline(alice,now+10000),now+20000);
  cmd=new IdeationCommand(room,st);
  assert.ok([...cmd.records()].some(r=>r.data.kind==="withdraw"));
  cmd.advance(alice,r=>sent.push(r),now+20000);
  assert.equal(cmd.nextDeadline(alice,now+20000),undefined);
  assert.equal(sent.at(-1).data.kind,"close");
});
