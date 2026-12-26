// room-decision.test.mjs — evidence for docs/room-decision-records.md: what a
// peer who wasn't there can and can't conclude, under replay, omission,
// migration and a compromised key.
import assert from "node:assert/strict";
import { test } from "node:test";
import { build } from "esbuild";
import { fileURLToPath } from "node:url";

const bundled = await build({
  stdin: { contents: `export * from './src/room-decision.ts'; export * from './src/room-decision-store.ts'; export { tally } from './src/polls.ts'; export * from './src/group-membership.ts';
    export { optionId } from './src/polls.ts'; export { roomSigner } from './src/room-signatures.ts';
    export { verifyRoomRecord as verifyNodeRecord } from '../../scripts/qos-cli/room-records.mjs';`,
    resolveDir: fileURLToPath(new URL("../", import.meta.url)), loader: "ts" },
  bundle: true, format: "esm", platform: "node", write: false,
  nodePaths: [fileURLToPath(new URL("../node_modules", import.meta.url))],
});
const m = await import("data:text/javascript;base64," + Buffer.from(bundled.outputFiles[0].text).toString("base64"));
const { createSignedGroup, decisionScope, decisionSigner, membershipSigner, mergeMembership, nextMembershipAction,
  optionId, RoomDecisions, rosterOf, tally, verifyDecision, verifyNodeRecord } = m;

const ROOM = "cap:room:not-a-real-token";
const seed = (n) => { const s = new Uint8Array(32); s[0] = n & 255; s[1] = n >> 8; return s; };
const YES = optionId("Yes"), NO = optionId("No");

function join(g, n) {
  const admin = membershipSigner(ROOM, seed(1)), who = membershipSigner(ROOM, seed(n));
  const next = nextMembershipAction(g, who.author);
  const invite = admin.sign({ op: "invite", group: g.id, seq: next.seq, target: who.author, peer: "p" + n, label: "P" + n, role: "member", after: next.departed(who.author) });
  assert(mergeMembership(g, ROOM, [invite]));
  assert(mergeMembership(g, ROOM, [who.sign({ op: "accept", group: g.id, seq: next.seq + 1, invite: invite.signature })]));
}
const signer = (n, room = ROOM) => decisionSigner(room, seed(n));

function decide(size, votes, change = {}) {
  const g = createSignedGroup(ROOM, seed(1), "p1", "P1", "Group");
  for (let n = 2; n <= size; n++) join(g, n);
  const seat = (n) => g.members["p" + n];
  const head = { v: 1, group: g.id, poll: "poll-1" };
  const question = signer(1).sign({ ...head, kind: "question", question: "Go?", method: "approval", admission: seat(1).admission, at: 1 });
  const ballot = (n, choices, seq = 1, over = {}) =>
    signer(n).sign({ ...head, kind: "ballot", question: question.signature, admission: seat(n).admission, choices, seq, ...over });
  const ballots = Object.entries(votes).map(([n, c]) => ballot(Number(n), c));
  const closing = (over = {}, list = ballots) => signer(1).sign({ ...head, kind: "close", question: question.signature,
    roster: rosterOf(g), options: [{ id: YES, text: "Yes" }, { id: NO, text: "No" }],
    ballots: list.map((b) => b.signature).sort(), stated: {}, weights: Object.fromEntries(list.map((b) => [b.author, 1])),
    countedBy: "democratic", winners: [YES], at: 2, ...over });
  const bundle = { root: g.membership.root, membership: g.membership.records, question, ballots, close: closing(change) };
  return { g, bundle, ballot, closing };
}
const status = (b, held, room = ROOM) => verifyDecision(room, structuredClone(b), held).status;

test("someone who wasn't there recounts it from the records alone", () => {
  const { bundle } = decide(3, { 1: [YES], 2: [YES], 3: [NO] });
  const r = verifyDecision(ROOM, JSON.parse(JSON.stringify(bundle)));
  assert.deepEqual([r.status, r.verified, r.reported, r.signed, r.stated], ["proved", [YES], null, 3, []], JSON.stringify(r));
  assert(verifyNodeRecord(decisionScope(ROOM), bundle.close), "the Node verifier reads the same record");
});

test("replay: a record moved to another room, group, question or seat doesn't check", () => {
  const { bundle, ballot, closing } = decide(3, { 1: [YES], 2: [YES] });
  assert.equal(status(bundle, {}, "cap:room:another"), "invalid");
  for (const over of [{ poll: "poll-2" }, { group: "grp-v1-other" }, { question: "f".repeat(128) }, { admission: "0".repeat(128) }]) {
    const moved = [bundle.ballots[0], ballot(2, [YES], 1, over)];
    assert.equal(status({ ...bundle, ballots: moved, close: closing({}, moved) }), "invalid", JSON.stringify(over));
  }
  // The same bytes offered as another kind of record.
  assert.equal(status({ ...bundle, close: bundle.question }), "invalid");
});

test("tampering: an altered vote, an outsider's vote, a double count or a wrong result doesn't check", () => {
  const { bundle, ballot, closing } = decide(3, { 1: [YES], 2: [YES], 3: [NO] });
  const altered = structuredClone(bundle); altered.ballots[2].data.choices = [YES];
  assert.equal(status(altered), "invalid");
  const outsider = signer(9).sign({ ...bundle.ballots[1].data });
  const withOutsider = [bundle.ballots[0], outsider];
  assert.equal(status({ ...bundle, ballots: withOutsider, close: closing({}, withOutsider) }), "invalid");
  const twice = [bundle.ballots[0], bundle.ballots[1], ballot(2, [YES], 2)];
  assert.equal(status({ ...bundle, ballots: twice, close: closing({}, twice) }), "invalid");
  assert.equal(status({ ...bundle, close: closing({ winners: [NO] }) }), "invalid");
  assert.equal(status({ ...bundle, close: closing({ weights: { ...bundle.close.data.weights, [bundle.ballots[0].author]: 5 } }) }), "invalid");
  assert.equal(status({ ...bundle, close: signer(2).sign(bundle.close.data) }), "invalid", "only the asker closes");
});

test("omission: a voter left out can show it; the record alone can't", () => {
  const { bundle, closing } = decide(3, { 1: [YES], 2: [YES], 3: [NO] });
  const kept = bundle.ballots.slice(0, 2), short = { ...bundle, ballots: kept, close: closing({}, kept) };
  assert.equal(status(short), "proved", "completeness is not proved by signatures");
  const r = verifyDecision(ROOM, short, { ballots: [bundle.ballots[2]] });
  assert.deepEqual(r.uncounted, [bundle.ballots[2].author]);
});

test("two different closings by the same person are contested, never chosen between", () => {
  const { bundle, closing } = decide(3, { 1: [YES], 2: [YES], 3: [NO] });
  const only = [bundle.ballots[2]], other = closing({ winners: [NO] }, only);
  assert.equal(status(bundle, { closes: [other] }), "contested");
  assert.equal(status({ ...bundle, ballots: only, close: other }, { closes: [bundle.close] }), "contested");
  assert.equal(status(bundle, { closes: [bundle.close] }), "proved", "the same closing again is not a conflict");
});

test("an unsigned vote still counts, and the report says what rests on the closer's word", () => {
  const { bundle, closing, g } = decide(3, { 1: [YES], 2: [YES] });
  const key = g.members.p3.roomKey;
  const close = closing({ stated: { [key]: [NO] }, weights: { ...bundle.close.data.weights, [key]: 1 } });
  const r = verifyDecision(ROOM, { ...bundle, close });
  assert.deepEqual([r.status, r.stated], ["partly", ["1 vote not signed by the voter"]]);
  const trust = verifyDecision(ROOM, { ...bundle, close: closing({ countedBy: "trust", weights: Object.fromEntries(bundle.ballots.map((b) => [b.author, 6])) }) });
  assert.deepEqual([trust.status, trust.stated], ["partly", ["how much each vote weighed"]]);
  // Reported weights are context: the outcome they give is never called verified.
  assert.equal(trust.verified, null);
  assert.deepEqual([trust.reported.winners, Object.values(trust.reported.weights)], [[YES], [6, 6]]);
  assert.deepEqual([trust.signedCounts[YES], trust.signedCounts[NO] ?? 0], [2, 0], "signed ballots are counted one each");
});

test("migration: an unknown version is refused, not read as this one", () => {
  const { bundle } = decide(2, { 1: [YES], 2: [YES] });
  for (const kind of ["question", "close"]) {
    const next = signer(1).sign({ ...bundle[kind].data, v: 2 });
    assert.equal(status({ ...bundle, [kind]: next }), "invalid");
  }
});

test("a compromised voter's key can't change a decision already closed; the closer's key can only contest it", () => {
  const { bundle, ballot, closing } = decide(3, { 1: [YES], 2: [YES], 3: [NO] });
  const forged = ballot(2, [NO], 99);
  assert.equal(status({ ...bundle, ballots: [...bundle.ballots, forged] }), "proved", "the closing pins the ballots");
  assert.deepEqual(verifyDecision(ROOM, bundle, { ballots: [forged] }).verified, [YES]);
  const list = [bundle.ballots[0], forged, bundle.ballots[2]];
  const rewritten = { ...bundle, ballots: list, close: closing({ winners: [NO] }, list) };
  assert.equal(status(rewritten, { closes: [bundle.close] }), "contested");
  assert.equal(status(rewritten), "proved", "a peer holding no earlier closing can't tell: it needs a checkpoint");
});

test("members who leave afterwards don't change the decision; a key removed before it can't vote in it", () => {
  const { g, bundle, ballot, closing } = decide(3, { 1: [YES], 2: [YES] });
  const before = structuredClone(bundle);
  const p3 = g.members.p3, stale = ballot(3, [YES]);
  const next = nextMembershipAction(g, p3.roomKey);
  assert(mergeMembership(g, ROOM, [membershipSigner(ROOM, seed(1)).sign({ op: "remove", group: g.id, seq: next.seq, target: p3.roomKey })]));
  assert.equal(status(before), "proved");
  const list = [...bundle.ballots, stale];
  assert.equal(status({ ...bundle, membership: g.membership.records, ballots: list, close: closing({}, list) }), "invalid");
});

// The store, as the app uses it: Alice asks, Bob and Alice sign, Carol's vote is unsigned.
function storeCase() {
  const g = createSignedGroup(ROOM, seed(1), "p1", "P1", "Group");
  join(g, 2); join(g, 3);
  const mem = () => { const m = new Map(); return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => void m.set(k, v) }; };
  const poll = { id: "poll-9", question: "Go?", method: "approval", creator: "p1", creatorLabel: "P1", createdAt: 1, status: "open",
    options: [{ id: YES, text: "Yes", by: "", at: 0 }, { id: NO, text: "No", by: "", at: 1 }], ballots: {} };
  const disk = mem(), store = new RoomDecisions(ROOM, disk);
  const cast = (n, choices) => { poll.ballots["p" + n] = choices; };
  const finish = () => { poll.status = "closed"; poll.groupWeights = Object.fromEntries(Object.keys(poll.ballots).map((k) => [k, 1]));
    poll.countedBy = "democratic"; poll.result = tally(poll, poll.groupWeights); };
  return { g, poll, disk, mem, store, cast, finish };
}

test("store: signs only on a signed question, and a joiner given the batches reports the same", () => {
  const { g, poll, disk, mem, store, cast, finish } = storeCase();
  assert.equal(store.vote(seed(2), g, poll, [YES]), null, "no signed question, no signed vote");
  assert(store.ask(seed(1), g, poll));
  store.vote(seed(1), g, poll, [YES]); cast(1, [YES]);
  store.vote(seed(2), g, poll, [NO], 10); store.vote(seed(2), g, poll, [YES], 5); cast(2, [YES]);   // changed, with the clock set back
  cast(3, [NO]);
  finish();
  const { record } = store.close(seed(1), g, poll);
  assert.deepEqual([record.data.ballots.length, Object.keys(record.data.stated)], [2, ["unsigned-1"]]);
  assert(!JSON.stringify(record.data.weights).includes(g.members.p3.roomKey), "an unsigned voter isn't named");
  const joiner = new RoomDecisions(ROOM, mem());
  for (const batch of store.batches()) joiner.receive(JSON.parse(JSON.stringify(batch)));
  for (const s of [joiner, new RoomDecisions(ROOM, disk)]) {
    const { report } = s.check(poll, g);
    assert.deepEqual([report.status, report.signed, report.stated, report.uncounted], ["partly", 2, ["1 vote not signed by the voter"], []]);
  }
});

test("store: someone else's signed question for the same poll is never used while the asker is known", () => {
  const { g, poll, store, cast, finish } = storeCase();
  store.receive([m.signQuestion(ROOM, seed(2), g, poll)]);
  assert.equal(store.entryFor(poll, g), undefined);
  assert(store.ask(seed(1), g, poll));
  assert.equal(store.entryFor(poll, g).question.author, g.members.p1.roomKey);
  store.vote(seed(1), g, poll, [YES]); cast(1, [YES]); finish();
  assert(store.close(seed(1), g, poll).record);
  assert.equal(store.check(poll, g).report.status, "proved");
  const p2 = g.members.p2; join(g, 4);
  assert.equal(store.check(poll, g).report.status, "proved", "a later member doesn't disturb it"); assert(p2);
  store.forget(poll.id);
  assert.deepEqual([store.check(poll, g), store.batches()], [null, []]);
});

test("store: garbage, another room's records and a refused disk don't break it", () => {
  const { g, poll, store } = storeCase();
  const other = m.signQuestion("cap:room:another", seed(1), g, poll);
  assert.equal(store.receive([null, 3, {}, { data: null }, { data: { kind: "close" } }, other]).size, 0);
  const refusing = new RoomDecisions(ROOM, { getItem: () => "not json", setItem: () => { throw new Error("full"); } });
  assert(refusing.ask(seed(1), g, poll));
  assert.equal(refusing.saved, false);
  assert.equal(refusing.batches().length, 1);
});

test("size and time, for the design's table", () => {
  for (const n of [5, 30, 100]) {
    const { bundle } = decide(n, Object.fromEntries(Array.from({ length: n }, (_, i) => [i + 1, [YES]])));
    const at = performance.now(), r = verifyDecision(ROOM, bundle), ms = performance.now() - at;
    assert.equal(r.status, "proved");
    const size = (v) => (JSON.stringify(v).length / 1024).toFixed(1);
    console.log(`SIZE ${n} members: bundle ${size(bundle)} KB, closing ${size(bundle.close)} KB, one ballot ${size(bundle.ballots[0])} KB, checked in ${ms.toFixed(0)} ms`);
  }
});

const join2 = (g, n) => {   // P2, not P1, is Pond's admin
  const admin = membershipSigner(ROOM, seed(2)), who = membershipSigner(ROOM, seed(n)), next = nextMembershipAction(g, who.author);
  const invite = admin.sign({ op: "invite", group: g.id, seq: next.seq, target: who.author, peer: "p" + n, label: "P" + n, role: "member", after: "" });
  assert(mergeMembership(g, ROOM, [invite, who.sign({ op: "accept", group: g.id, seq: next.seq + 1, invite: invite.signature })]));
};
// Associations (#484 step 12, docs/associations.md): Garden (P1) and Pond (P2)
// are connected; Garden asks, Pond answers, and the answer counts as one vote.
function association({ signedAnswer = true, signLinks = true, pondWeight = 1, unsignedVoter = false } = {}) {
  const mem = () => { const x = new Map(); return { getItem: (k) => x.get(k) ?? null, setItem: (k, v) => void x.set(k, v) }; };
  const garden = createSignedGroup(ROOM, seed(1), "p1", "P1", "Garden"), pond = createSignedGroup(ROOM, seed(2), "p2", "P2", "Pond");
  const all = new Map([[garden.id, garden], [pond.id, pond]]);
  const groups = { get: (id) => all.get(id), shows: () => true };
  const store = new RoomDecisions(ROOM, mem());
  const poll = (id, creator) => ({ id, question: id, method: "approval", creator, creatorLabel: "", createdAt: 1, status: "open",
    options: [{ id: YES, text: "Yes", by: "", at: 0 }, { id: NO, text: "No", by: "", at: 1 }], ballots: {} });
  const finish = (p, countedBy, weights = {}) => { p.status = "closed"; p.countedBy = countedBy;
    p.groupWeights = { ...Object.fromEntries(Object.keys(p.ballots).map((k) => [k, 1])), ...weights }; p.result = tally(p, p.groupWeights); };
  if (signLinks) { store.link(seed(1), garden, pond.id, true, 10); store.link(seed(2), pond, garden.id, true, 11); }
  const asked = poll("asked", "p1"), answer = poll("answer", "p2");
  const question = store.ask(seed(1), garden, asked);
  if (signedAnswer) store.ask(seed(2), pond, answer, question.signature);
  store.vote(seed(2), pond, answer, [YES]); answer.ballots.p2 = [YES];
  if (unsignedVoter) { join2(pond, 5); answer.ballots.p5 = [YES]; }
  finish(answer, "democratic");
  if (signedAnswer) assert(store.close(seed(2), pond, answer).record);
  store.vote(seed(1), garden, asked, [YES]);
  asked.ballots = { p1: [YES], ["group:" + pond.id]: [YES] };
  finish(asked, "delegated", { ["group:" + pond.id]: pondWeight });
  const close = () => store.close(seed(1), garden, asked, groups);
  const reader = () => { const r = new RoomDecisions(ROOM, mem()); for (const b of store.batches()) r.receive(structuredClone(b)); return r; };
  const read = (who = reader(), g = groups) => who.check(asked, garden, g).report;
  return { garden, pond, groups, store, asked, answer, question, close, reader, read };
}

test("association: an answer is followed to the group's own signed decision, by someone who wasn't there", () => {
  const c = association(), { record } = c.close();
  assert.equal(record.data.v, 2);
  const r = c.read(), l = r.linked[c.pond.id];
  assert.deepEqual([r.status, r.verified, l.status, l.connected, l.disconnected, l.why], ["proved", [YES], "verified", true, false, []], JSON.stringify(r));
  assert.deepEqual(c.reader().answeredBy(c.question.signature), [c.pond.id]);
});

test("association: an ordinary answer, an unsigned connection and a weight above one still count, and are named", () => {
  const ordinary = association({ signedAnswer: false }); assert(ordinary.close().record);
  let r = ordinary.read();
  assert.deepEqual([r.status, r.verified, r.reported.winners, r.linked[ordinary.pond.id].status], ["partly", null, [YES], "reported"]);
  const loose = association({ signLinks: false }); assert(loose.close().record);
  r = loose.read();
  assert.deepEqual([r.status, r.linked[loose.pond.id].status, r.linked[loose.pond.id].connected], ["partly", "verified", false]);
  const mixed = association({ unsignedVoter: true }); assert(mixed.close().record);
  r = mixed.read();
  assert.deepEqual([r.status, r.linked[mixed.pond.id].status, r.linked[mixed.pond.id].why], ["partly", "partly", ["1 vote not signed by the voter"]]);
  const heavy = association({ pondWeight: 2 }); assert(heavy.close().record);
  r = heavy.read();
  assert.deepEqual([r.status, r.stated], ["partly", ["how much each vote weighed"]]);
});

test("association: a private group's answer and one whose records are gone aren't called proved", () => {
  const c = association(); assert(c.close().record);
  const hidden = c.read(undefined, { ...c.groups, shows: () => false });
  assert.deepEqual([hidden.status, hidden.linked[c.pond.id].status, hidden.linked[c.pond.id].why], ["partly", "private", []]);
  const reader = c.reader(); reader.forget("answer");
  assert.deepEqual([c.read(reader).status, c.read(reader).linked[c.pond.id].status], ["partly", "missing"]);
});

test("association: a counted answer that isn't the group's decision, or is its decision on something else, doesn't check", () => {
  const c = association();
  c.asked.ballots["group:" + c.pond.id] = [NO];
  c.asked.result = tally(c.asked, c.asked.groupWeights);
  assert.match(c.close().reason, /isn't the answer that was counted/);
  // A signed decision of Pond's on another question, pinned as if it were the answer.
  const d = association(), { record } = d.close();
  const other = { ...d.answer, id: "older", status: "open", ballots: {} };
  d.store.ask(seed(2), d.pond, other); d.store.vote(seed(2), d.pond, other, [YES]);
  const old = d.store.close(seed(2), d.pond, { ...other, status: "closed", ballots: { p2: [YES] } }).record;
  const forged = signer(1).sign({ ...record.data, at: 0, linked: { [d.pond.id]: { ...record.data.linked[d.pond.id], close: old.signature } } });
  const reader = d.reader(); reader.receive([forged]);
  assert.match(d.read(reader).reason, /for another question/);
  // The same group can't be counted under its id twice, or count itself.
  const self = signer(1).sign({ ...record.data, linked: { [d.garden.id]: record.data.linked[d.pond.id] } });
  assert.equal(m.isClose(decisionScope(ROOM), self), false);
});

test("association: a group that signed two closings is contested, and neither is chosen", () => {
  const c = association(); assert(c.close().record);
  const reader = c.reader(), pondClose = c.store.entryFor(c.answer, c.pond).closes.values().next().value;
  reader.receive([signer(2).sign({ ...pondClose.data, at: pondClose.data.at + 5 })]);
  const r = c.read(reader);
  assert.deepEqual([r.status, r.verified, r.linked[c.pond.id].status], ["contested", null, "contested"]);
});

test("association: disconnecting later doesn't rewrite the decision, and a connection admits nobody", () => {
  const c = association(); assert(c.close().record);
  const before = Object.keys(c.garden.members);
  for (let at = 100; at < 110; at++) c.store.link(seed(2), c.pond, c.garden.id, at % 2 === 1, at);
  c.store.link(seed(2), c.pond, c.garden.id, false, 200);
  const r = c.read();
  assert.deepEqual([r.status, r.linked[c.pond.id].connected, r.linked[c.pond.id].disconnected], ["proved", true, true]);
  assert.deepEqual(Object.keys(c.garden.members), before);
  assert.equal(c.store.link(seed(3), c.garden, c.pond.id, true, 1), null, "someone with no seat can't sign a connection");
  // A stranger's record of a disconnection says nothing about either group.
  const d = association(); assert(d.close().record);
  const reader = d.reader();
  reader.receive([signer(9).sign({ v: 1, kind: "link", group: d.pond.id, to: d.garden.id, on: false, admission: "0".repeat(128), at: 999 })]);
  assert.equal(d.read(reader).linked[d.pond.id].disconnected, false);
});

test("association: a member who isn't an admin can't sign a connection", () => {
  const c = association({ signLinks: false });
  join(c.garden, 4);
  assert.equal(c.store.link(seed(4), c.garden, c.pond.id, true, 1), null);
  const member = c.garden.members.p4;
  c.store.receive([signer(4).sign({ v: 1, kind: "link", group: c.garden.id, to: c.pond.id, on: true, admission: member.admission, at: 5 })]);
  c.store.link(seed(2), c.pond, c.garden.id, true, 6);
  assert(c.close().record);
  assert.equal(c.read().linked[c.pond.id].connected, false);
});
