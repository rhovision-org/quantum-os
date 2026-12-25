import assert from "node:assert/strict";
import { test } from "node:test";
import { build } from "esbuild";
import { fileURLToPath } from "node:url";

const bundle = await build({
  stdin: {
    contents: `export * from "./src/trial-registration.ts";
               export * from './src/ideation-command.ts';
               export * from './src/sealed-ideation.ts';
               export * from './src/room-signatures.ts';
               export * from './src/dyncap.ts';
               export * from './src/qos-process.ts';`,
    resolveDir: fileURLToPath(new URL("../", import.meta.url)),
    loader: "ts",
  },
  bundle: true, format: "esm", platform: "node", write: false,
});
const { verifyTrial, IdeationCommand, SealedIdeation, ideationScope, roomSigner, roundId, ideaCommitment, roundPhase, newDynCapState, signEnvelope, verifyEnvelope, verifyRoomRecord, QosEventSigner, QosEventLog, QosProcessRoom, newParticipantScope, canonicalJson, sha256Hex } = await import(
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

test("an anonymous round keeps who wrote which idea from the room, but not from the opener", () => {
  const scope = ideationScope(room);
  const host = new IdeationCommand(room, storage());
  const guest = new IdeationCommand(room, storage());
  const watcher = new IdeationCommand(room, storage());
  const broadcast = [], direct = [], lines = [];
  // The app's direct send: delivered to the named peer only.
  const nodes = { HOST: host, GUEST: guest, WATCHER: watcher };
  for (const n of [guest, watcher]) n.direct = (peer, r) => { direct.push([peer, r]); return nodes[peer].receive(JSON.parse(JSON.stringify(r)), now + 1); };
  const run = (node, seed, arg, at = now) => node.handle(arg, seed, r => broadcast.push(r), () => {}, l => lines.push(l), at);

  run(host, alice, "open Where to meet? | 10 | anonymous");
  const open = broadcast[0];
  assert.equal(open.data.anonymous, true);
  const id = open.data.id;
  assert.ok(guest.receive(open, now) && watcher.receive(open, now));
  assert.equal(guest.view(id, bob).anonymous, true);

  // No route yet: the idea is not sent and not kept as sealed.
  run(guest, bob, `commit ${id} The library`, now + 1);
  assert.ok(lines.at(-1).includes("can't be reached"));
  assert.equal(guest.view(id, bob).sealed, false);

  // A route relayed by somebody else is refused; the opener's own is taken.
  const [route] = host.routesFor(alice, "HOST");
  assert.ok(!guest.acceptRoute(route, "WATCHER"));
  assert.ok(!guest.acceptRoute(roomSigner(eve, scope).sign({ kind: "route", id, peer: "EVE" }), "EVE"));
  assert.ok(guest.acceptRoute(route, "HOST") && watcher.acceptRoute(route, "HOST"));

  run(guest, bob, `commit ${id} The library`, now + 1);
  run(watcher, eve, `commit ${id} The park`, now + 1);
  assert.equal(broadcast.length, 1, "nothing a participant does is broadcast");
  assert.equal(direct.length, 2);
  assert.ok(direct.every(([peer]) => peer === "HOST"));
  const keys = direct.map(([, r]) => r.author);
  assert.ok(!keys.includes(roomSigner(bob, scope).author) && !keys.includes(roomSigner(eve, scope).author),
    "an anonymous round's records are not signed with the room key");
  // A participant's own records are not handed to joiners.
  assert.deepEqual([...guest.records()].map(r => r.data.kind), ["open"]);

  host.advance(alice, r => broadcast.push(r), now + 10_000);
  const lock = broadcast.at(-1);
  assert.equal(lock.data.kind, "lock");
  assert.equal(lock.data.commits.length, 2);
  assert.ok(guest.receive(lock, now + 10_000) && watcher.receive(lock, now + 10_000));
  run(guest, bob, `reveal ${id}`, now + 10_001);
  run(watcher, eve, `reveal ${id}`, now + 10_001);
  assert.equal(broadcast.length, 2);
  host.advance(alice, r => broadcast.push(r), now + 20_000);
  const close = broadcast.at(-1);
  assert.equal(close.data.reveals.length, 2);
  assert.ok(guest.receive(close, now + 20_000));
  assert.deepEqual(guest.view(id, bob).ideas.sort(), ["The library", "The park"]);

  // A joiner gets the opener's snapshots, which carry only per-round keys.
  const joiner = new IdeationCommand(room, storage());
  for (const r of host.records()) assert.ok(joiner.receive(JSON.parse(JSON.stringify(r)), now + 30_000));
  assert.deepEqual([...host.records()].map(r => r.data.kind), ["open", "lock", "close"]);
  assert.deepEqual(joiner.view(id, eve).ideas.sort(), ["The library", "The park"]);
});

test("an open record only carries anonymous when it is true", () => {
  const scope = ideationScope(room);
  const a = roomSigner(alice, scope);
  const n = "cd".repeat(16);
  const id = roundId(scope, a.author, n);
  const base = { kind: "open", id, nonce: n, question: "Q", commitBy: now + 100, revealBy: now + 200 };
  assert.ok(!new SealedIdeation(scope).ingest(a.sign({ ...base, anonymous: false })));
  assert.ok(!new SealedIdeation(scope).ingest(a.sign({ ...base, extra: true })));
  assert.ok(new SealedIdeation(scope).ingest(a.sign({ ...base, anonymous: true })));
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

// #388: test the composition, not just the dyncap field in isolation.
// Disposable synthetic identities and a locally generated capability only.
// No transport, live credentials, chain, new crypto, or network calls.
test("scoped capability and canonical journal replay do not independently authenticate a cold relay", async () => {
  const roomId = "cap:room:03010563656127610341634101250325";
  const a = await newDynCapState(alice), b = await newDynCapState(bob), other = await newDynCapState(eve);
  const local = identity => new QosProcessRoom({roomId, identity, transport:{broadcast(){}}});
  const owner = local(a);
  const started = await owner.startProcess("synthetic-author-boundary", {minNominations:1, entropyHex:"00112233"});
  const pid = started.processId;
  const grant = await owner.grant(pid, started.event, b.anchor,
    newParticipantScope(pid, ["nomination"]), "11223344");
  const prefix = [started.event, grant.event];
  const legitimate = await new QosEventSigner(b,roomId).sign(pid,grant.capability,grant.event.hash,"nomination",{option:"Observed proposal"});
  const wrongSource = await new QosEventSigner(other,roomId).sign(pid,grant.capability,grant.event.hash,"nomination",{option:"Other source"});
  // Model the missing identity premise: the field names the expected anchor,
  // but the underlying private seed is not the seed corresponding to it.
  // This is a negative security witness, not an accepted production identity.
  const unbound = {...other,anchor:b.anchor,seqByRoom:{}};
  const alternate = await new QosEventSigner(unbound,roomId).sign(pid,grant.capability,grant.event.hash,"nomination",{option:"Unobserved proposal"});
  assert.equal(legitimate.source,alternate.source);
  assert.notEqual(legitimate.hash,alternate.hash);
  assert.equal(legitimate.seq,alternate.seq);
  assert.notEqual(other.anchor,b.anchor);

  async function replay(events) {
    const receiver = local(await newDynCapState());
    for (const event of events) assert.equal(await receiver.onMessage("synthetic-relay",event),true);
    return receiver.view(pid);
  }
  const real = await replay([...prefix,legitimate]);
  const wrong = await replay([...prefix,wrongSource]);
  assert.ok(real.nominations.some(n=>n.text==="Observed proposal"));
  assert.ok(!wrong.nominations.some(n=>n.text==="Other source"));
  const cold = await replay([...prefix,alternate]);
  assert.ok(cold.nominations.some(n=>n.text==="Unobserved proposal"),
    "LIMITATION: scoped grant checks the claimed anchor, not an independent proof of authorship");
  assert.notEqual(cold.stateDigest,real.stateDigest);

  // The same witnessed event set converges; an independently obtained digest
  // pins those exact bytes. A digest supplied by the relay cannot bootstrap
  // that premise. This is the existing SHA-256/replay boundary, not a signature.
  const trusted = await sha256Hex(canonicalJson([...prefix,legitimate]));
  assert.equal(await sha256Hex(canonicalJson(JSON.parse(JSON.stringify([...prefix,legitimate])))),trusted);
  assert.notEqual(await sha256Hex(canonicalJson([...prefix,alternate])),trusted);
  assert.equal((await replay([legitimate,...prefix].reverse())).stateDigest,real.stateDigest);

  const observed = new QosEventLog(roomId);
  for (const event of [...prefix,legitimate]) assert.ok((await observed.ingest(event)).ok);
  const conflict = await observed.ingest(alternate);
  assert.equal(conflict.fork,true);
  assert.ok(observed.forkedSources.has(b.anchor));
  assert.ok(!observed.events().some(event=>event.source===b.anchor));
});

test("the card view follows one identity through seal, reveal and close", () => {
  const host = new IdeationCommand(room, storage());
  const guest = new IdeationCommand(room, storage());
  const sent = [];
  const command = (node, seed, arg, at) => node.handle(arg, seed, r => sent.push(r), () => {}, () => {}, at);
  command(host, alice, "open Where to meet? | 10", now);
  const id = sent[0].data.id;
  assert.ok(guest.receive(sent[0], now));
  let v = guest.view(id, bob, now + 1);
  assert.equal(v.phase, "commit");
  assert.ok(v.canCommit && !v.sealed && !v.opener);
  assert.equal(host.view(id, alice, now + 1).opener, true);
  command(guest, bob, `commit ${id} The library`, now + 1);
  assert.ok(host.receive(sent[1], now + 1));
  v = guest.view(id, bob, now + 2);
  assert.ok(!v.canCommit && v.sealed && v.canWithdraw && !v.canReveal);
  assert.equal(host.view(id, alice, now + 2).commits, 1);
  assert.deepEqual(host.view(id, alice, now + 2).ideas, [], "nothing is visible before the reveal");
  command(host, alice, `lock ${id}`, now + 3);
  assert.ok(guest.receive(sent.at(-1), now + 3));
  v = guest.view(id, bob, now + 4);
  assert.equal(v.phase, "reveal");
  assert.ok(v.canReveal);
  command(guest, bob, `reveal ${id}`, now + 4);
  assert.ok(host.receive(sent.at(-1), now + 4));
  command(host, alice, `close ${id}`, now + 5);
  assert.ok(guest.receive(sent.at(-1), now + 5));
  v = guest.view(id, bob, now + 6);
  assert.equal(v.phase, "closed");
  assert.deepEqual(v.ideas, ["The library"]);
  assert.ok(v.revealed && !v.canReveal && !v.canWithdraw);
  assert.equal(guest.view("f".repeat(24), bob, now), null);
});

test("trial disclosure matches the signed opening after reload and keeps sealed answers private", () => {
  const s = storage();
  const host = new IdeationCommand(room, s);
  const guest = new IdeationCommand(room, storage());
  const sent = [];
  const prediction = "At least three alternatives";
  host.handle("open Which design? | 60", alice, r => sent.push(r), assert.fail, () => {}, now, "  " + prediction + "\n");
  assert.equal(sent.length, 1);
  const [opening] = sent;
  const { id } = opening.data;
  assert.ok(guest.receive(opening, now));
  assert.equal(guest.registration(id), null);
  assert.ok(!JSON.stringify(sent).includes(prediction));
  host.handle("commit " + id + " Private idea", alice, () => {}, assert.fail, () => {}, now + 1);
  const raw = new IdeationCommand(room, s).registration(id);
  assert.ok(raw && !raw.includes("Private idea"));
  const file = JSON.parse(raw);
  const scope = ideationScope(room);
  assert.equal(file.forecast.prediction, prediction);
  assert.equal(file.opening.data.question, "Which design?");
  assert.ok(verifyTrial(file, scope, opening.signature));
  assert.ok(!verifyTrial(file, ideationScope("other"), opening.signature));
  assert.ok(!verifyTrial(file, scope, "unrelated"));
  for (const mutate of [
    f => f.forecast.prediction = "Changed",
    f => f.forecast.prediction = " " + f.forecast.prediction,
    f => f.forecast.startedAt++,
    f => f.forecast.salt = "0".repeat(64),
    f => f.opening.data.question = "Something else?",
  ]) {
    const copy = JSON.parse(raw);
    mutate(copy);
    assert.ok(!verifyTrial(copy, scope, opening.signature));
    s.setItem("qos-ideation-" + scope + "-trial-" + id, JSON.stringify(copy));
    assert.equal(host.registration(id), null);
  }
});

test("invalid forecasts and either refused write leave no opening to broadcast or sync", () => {
  for (const [prediction, failure] of [[" ", 0], ["é".repeat(257), 0], ["yes", 1], ["yes", 2]]) {
    const s = storage();
    let n = 0;
    const host = new IdeationCommand(room, { ...s, setItem(k, v) {
      if (++n === failure) throw Error("quota");
      s.setItem(k, v);
    } });
    const sent = [];
    host.handle("open What next?", alice, r => sent.push(r), assert.fail, () => {}, now, prediction);
    assert.equal(sent.length, 0);
    assert.equal([...host.records()].length, 0);
    assert.equal([...new IdeationCommand(room, s).records()].length, 0);
    assert.equal(n, failure);
  }
});
