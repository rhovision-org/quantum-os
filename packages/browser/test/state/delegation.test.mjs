// delegation.test.mjs — handing a task or a decision to someone (#484).
import { createRunner, loadModule, assertEqual, assert } from "./helpers/harness.mjs";

const D = await loadModule("./src/delegation.ts");
const runner = createRunner("delegation.test.mjs");
const P = (c, label) => ({ anchor: c.repeat(64), label });
const jim = P("a", "Jim"), ana = P("b", "Ana"), bo = P("c", "Bo");
const make = (o = {}) => D.makeDelegation({ kind: "task", who: ana, what: "book the hall", mode: "second", by: jim, at: 100, ...o });
const say = (item, verb, by, at, extra = {}) => D.statementFrom({ item: item.id, verb, by, at, ...extra });
const bookOf = (items, statements = []) => { const b = new D.DelegationBook(); items.forEach((i) => b.add(i)); statements.forEach((s) => b.state(s)); return b; };
const permutations = (xs) => xs.length < 2 ? [xs] : xs.flatMap((x, i) => permutations(xs.filter((_, j) => j !== i)).map((p) => [x, ...p]));

await runner.test("proposed, then assigned by a second person, never by the proposer", () => {
  const t = make(), b = bookOf([t]);
  assertEqual(b.view(t.id).status, "proposed");
  assertEqual(b.state(say(t, "second", jim, 110)), false, "the proposer can't second it");
  assertEqual(b.view(t.id).status, "proposed");
  assert(b.state(say(t, "second", bo, 120)));
  const v = b.view(t.id);
  assertEqual(v.status, "assigned");
  assertEqual(v.accepted, false, "assigned is not the same as accepted");
  b.state(say(t, "accept", ana, 130));
  assertEqual(b.view(t.id).accepted, true);
});

await runner.test("the assignee seconding it is also their yes", () => {
  const t = make(), v = bookOf([t], [say(t, "second", ana, 110)]).view(t.id);
  assertEqual([v.status, v.accepted], ["assigned", true]);
});

await runner.test("an objection stops it; withdrawing puts it back", () => {
  const t = make(), b = bookOf([t], [say(t, "second", bo, 110), say(t, "objection", bo, 120, { text: "too dear" })]);
  assertEqual(b.view(t.id).status, "stopped");
  b.state(say(t, "objection", bo, 130, { on: false }));
  assertEqual(b.view(t.id).status, "assigned");
});

await runner.test("status never depends on the order statements arrive", () => {
  const t = make();
  const said = [say(t, "second", bo, 110), say(t, "objection", jim, 115), say(t, "objection", jim, 116, { on: false }),
    say(t, "objection", bo, 118), say(t, "accept", ana, 112), say(t, "done", ana, 130)];
  const seen = new Set(permutations(said).map((p) => JSON.stringify(bookOf([t], p).view(t.id))));
  assertEqual(seen.size, 1);
  assertEqual(JSON.parse([...seen][0]).status, "stopped", "the objection was made before it was finished");
});

await runner.test("a later objection doesn't undo finished work", () => {
  const t = make();
  assertEqual(bookOf([t], [say(t, "second", bo, 110), say(t, "done", ana, 120), say(t, "objection", bo, 130)]).view(t.id).status, "done");
});

await runner.test("only the assignee can accept, decline or finish", () => {
  const t = make(), b = bookOf([t], [say(t, "second", bo, 110)]);
  for (const verb of ["accept", "decline", "done"]) assertEqual(b.state(say(t, verb, bo, 120)), false);
});

await runner.test("nothing is finished before it is assigned", () => {
  const t = make();
  assertEqual(bookOf([t], [say(t, "done", ana, 120)]).view(t.id).status, "proposed");
});

await runner.test("a decision takes only a listed answer", () => {
  const t = make({ kind: "decision", what: "the hall", options: ["Oak Room", "Library"] });
  const b = bookOf([t], [say(t, "second", bo, 110)]);
  assertEqual(b.state(say(t, "done", ana, 120, { text: "Barn" })), false);
  assertEqual(b.state(say(t, "done", ana, 120)), false, "a decision needs an answer");
  assert(b.state(say(t, "done", ana, 120, { text: "Library" })));
  assertEqual(D.decisionText(b.view(t.id)), "the hall: Library, decided by Ana for the room");
});

await runner.test("a declined item is open, and is replaced once someone else has it", () => {
  const t = make(), b = bookOf([t], [say(t, "second", bo, 110), say(t, "decline", ana, 120)]);
  assertEqual(b.view(t.id).status, "open");
  const n = make({ who: bo, by: bo, at: 130, from: t.id });
  b.add(n);
  assertEqual(b.view(t.id).status, "open", "offering is not having");
  b.state(say(n, "second", jim, 140));
  assertEqual([b.view(t.id).status, b.view(n.id).status], ["replaced", "assigned"]);
});

await runner.test("a stranger's change doesn't take over an item", () => {
  const t = make(), b = bookOf([t], [say(t, "second", ana, 110)]);
  const n = make({ who: bo, by: bo, at: 130, from: t.id, mode: "go" });
  b.add(n);
  assertEqual([b.view(t.id).status, b.view(n.id).status], ["assigned", "lapsed"]);
});

// Below: at most one version of an item ever stands.
await runner.test("two versions agreed at once: the first agreed stands, in every arrival order", () => {
  const t = make({ kind: "decision", what: "the hall" });
  const x = make({ kind: "decision", what: "the hall", who: bo, by: ana, at: 120, from: t.id });
  const y = make({ kind: "decision", what: "the hall under $300", by: jim, at: 121, from: t.id });
  const said = [say(t, "second", bo, 110), say(x, "second", jim, 131), say(y, "second", bo, 130),
    say(x, "done", bo, 140, { text: "Barn" }), say(y, "done", ana, 150, { text: "Library" })];
  for (const items of permutations([t, x, y])) for (const p of permutations(said)) {
    const b = bookOf(items, p);
    assertEqual([t, x, y].map((i) => b.view(i.id).status), ["replaced", "lapsed", "done"]);
    assertEqual([t, x, y].map((i) => D.decisionText(b.view(i.id))).filter(Boolean), ["the hall under $300: Library, decided by Ana for the room"]);
  }
});

await runner.test("agreed at the same moment, the lower id stands", () => {
  const t = make(), x = make({ who: bo, by: ana, at: 120, from: t.id }), y = make({ who: jim, by: ana, at: 120, from: t.id });
  const b = bookOf([t, x, y], [say(x, "second", bo, 130), say(y, "second", jim, 130)]);
  const [low, high] = [x, y].sort((p, q) => (p.id < q.id ? -1 : 1));
  assertEqual([b.view(low.id).status, b.view(high.id).status], ["assigned", "lapsed"]);
});

await runner.test("finished before a change was agreed stands; finished after doesn't", () => {
  const t = make(), n = make({ who: bo, by: ana, at: 120, from: t.id });
  const at = (done) => { const b = bookOf([t, n], [say(t, "second", bo, 110), say(t, "done", ana, done), say(n, "second", bo, 130)]);
    return [b.view(t.id).status, b.view(n.id).status]; };
  assertEqual(at(125), ["done", "lapsed"]);
  assertEqual(at(130), ["done", "lapsed"]);
  assertEqual(at(135), ["replaced", "assigned"]);
});

await runner.test("an objection to the version that stands doesn't bring another one back", () => {
  const t = make(), x = make({ who: bo, by: ana, at: 120, from: t.id }), y = make({ who: jim, by: ana, at: 121, from: t.id });
  const b = bookOf([t, x, y], [say(t, "second", bo, 110), say(x, "second", bo, 130), say(y, "second", jim, 131), say(x, "objection", jim, 140)]);
  assertEqual([t, x, y].map((i) => b.view(i.id).status), ["replaced", "stopped", "lapsed"]);
});

await runner.test("passed on down a line: one person has it, and side branches lapse", () => {
  const t = make(), x = make({ who: bo, by: ana, at: 120, from: t.id }), y = make({ who: jim, by: bo, at: 125, from: x.id });
  const z = make({ who: jim, by: ana, at: 126, from: t.id });
  const b = bookOf([t, x, y, z], [say(t, "second", bo, 110)]);
  assertEqual(b.view(t.id).status, "assigned", "it stays Ana's while no one has agreed");
  b.state(say(y, "second", jim, 130));   // passed back to Jim, who asked; Bo never said yes
  b.state(say(z, "second", bo, 140));
  assertEqual([t, x, y, z].map((i) => b.view(i.id).status), ["replaced", "replaced", "assigned", "lapsed"]);
});

await runner.test("whoever was asked can pass it on, before or after saying no", () => {
  const t = make(), b = bookOf([t]);
  assert(D.actionsFor(b.view(t.id), ana.anchor).includes("pass"));
  assert(!D.actionsFor(b.view(t.id), bo.anchor).includes("pass"));
  b.state(say(t, "decline", ana, 120));
  assertEqual(D.actionsFor(b.view(t.id), ana.anchor), ["pass"]);
  assertEqual(D.actionsFor(b.view(t.id), bo.anchor), ["take"]);
});

await runner.test("an item other versions depend on isn't dropped", () => {
  const t = make(), n = make({ who: bo, by: ana, at: 120, from: t.id }), b = bookOf([t, n]);
  assertEqual([b.remove(t.id), b.remove(n.id), b.items.size], [false, false, 2]);
  const lone = make({ what: "x" });
  b.add(lone);
  assertEqual(b.remove(lone.id), true);
});

await runner.test("go starts at once; a vote needs a group", () => {
  const t = make({ mode: "go" });
  assertEqual(bookOf([t]).view(t.id).status, "assigned");
  assertEqual(make({ mode: "vote" }), null);
  const s = (mode, wait) => ({ mode, ...(wait ? { wait } : {}) });
  assert(D.looser(s("go"), s("second")) && D.looser(s("second"), s("wait", 1)) && D.looser(s("wait", 1), s("wait", 2)) && D.looser(s("wait", 9), s("vote")));
  assert(!D.looser(s("vote"), s("vote")) && !D.looser(s("wait", 2), s("wait", 2)) && !D.looser(s("wait", 2), s("second")));
});

await runner.test("where the group votes, only its yes assigns, and its no refuses", () => {
  const t = make({ mode: "vote", group: "g1" }), b = bookOf([t], [say(t, "second", bo, 110)]);
  assertEqual(b.view(t.id).status, "proposed", "a second is not enough");
  assert(!D.actionsFor(b.view(t.id), bo.anchor).includes("second"));
  b.votes = () => ({ open: false, answers: [{ yes: true, at: 120 }] });
  assertEqual(b.view(t.id).status, "assigned");
  b.votes = () => ({ open: false, answers: [{ yes: false, at: 120 }] });
  assertEqual(b.view(t.id).status, "refused");
});

await runner.test("a group vote settles an objection, either way", () => {
  const t = make({ group: "g1" }), b = bookOf([t], [say(t, "second", ana, 110), say(t, "objection", bo, 115)]);
  assert(D.actionsFor(b.view(t.id), bo.anchor).includes("vote"));
  b.votes = () => ({ open: true, answers: [] });
  assertEqual(b.view(t.id).status, "stopped", "an open vote changes nothing yet");
  b.votes = () => ({ open: false, answers: [{ yes: true, at: 120 }] });
  assertEqual(b.view(t.id).status, "assigned");
  b.votes = () => ({ open: false, answers: [{ yes: false, at: 120 }] });
  assertEqual(b.view(t.id).status, "refused");
  const d = bookOf([t], [say(t, "second", ana, 110), say(t, "done", ana, 112)]);
  d.votes = b.votes;
  assertEqual(d.view(t.id).status, "done", "a later no doesn't undo finished work");
});

const yes = (at) => ({ yes: true, at }), no = (at) => ({ yes: false, at });
const voted = (item, statements, ...answers) => { const b = bookOf([item], statements); b.votes = () => ({ open: false, answers }); return b; };

await runner.test("needing a vote: work finished under the group's yes stands when the group later says no", () => {
  const t = make({ mode: "vote", group: "g1" }), done = say(t, "done", ana, 130);
  const v = voted(t, [done], yes(120), no(140)).view(t.id);
  assertEqual([v.status, v.done?.at, v.vote.answers.length], ["done", 130, 2]);
  assertEqual(voted(t, [], yes(120), no(140)).view(t.id).status, "refused", "unfinished, the later no counts");
  assertEqual(voted(t, [done], yes(120), no(125)).view(t.id).status, "refused", "the no came before the finish");
  assertEqual(voted(t, [done], yes(120), no(130)).view(t.id).status, "refused", "at the same moment, the no counts");
  assertEqual(voted(t, [done]).view(t.id).status, "proposed", "never agreed, so not finished");
  assertEqual(voted(t, [done], no(120)).view(t.id).status, "refused");
  assertEqual(voted(t, [done], yes(120), no(125), yes(140), no(150)).view(t.id).status, "done", "the second yes let the finish stand");
  assertEqual(voted(t, [say(t, "done", ana, 110)], yes(120), no(140)).view(t.id).status, "done", "said early, it counts from the yes");
  const s = make({ group: "g1" });
  assertEqual(voted(s, [say(s, "second", bo, 110), say(s, "done", ana, 130)], yes(120), no(140), no(150)).view(s.id).status, "done");
});

await runner.test("finished under a vote, it still stands against a version agreed later, and after a reload", () => {
  const t = make({ mode: "vote", group: "g1" }), n = make({ mode: "vote", group: "g1", who: bo, by: ana, at: 121, from: t.id });
  const votes = (i) => ({ open: false, answers: i.id === t.id ? [yes(120), no(140)] : [yes(150)] });
  for (const said of [[say(t, "done", ana, 130)], []]) {
    const b = bookOf([t, n], said), again = D.DelegationBook.from(JSON.parse(JSON.stringify(b)));
    for (const book of [b, again]) {
      book.votes = votes;
      assertEqual([t, n].map((i) => book.view(i.id).status), said.length ? ["done", "lapsed"] : ["replaced", "assigned"]);
    }
  }
});

await runner.test("a vote counts from when it closed; a tie or an empty one changes nothing", () => {
  const vote = (closedAt, ...winners) => ({ open: false, closedAt, winners });
  assertEqual(D.groupVoteFrom([]), undefined);
  assertEqual(D.groupVoteFrom([vote(140, "No"), vote(120, "Yes"), vote(150, "Yes", "No"), vote(160), { open: true, closedAt: 1, winners: [] }]),
    { open: true, answers: [yes(120), no(140)] });
  const t = make({ mode: "vote", group: "g1" }), b = bookOf([t]);
  b.votes = () => D.groupVoteFrom([vote(120, "Yes", "No")]);
  assertEqual(b.view(t.id).status, "proposed");
  b.votes = () => D.groupVoteFrom([vote(120, "Yes"), vote(130)]);
  assertEqual(b.view(t.id).status, "assigned", "an empty vote doesn't take back the yes");
});

const HOUR = 3_600_000;
const waiting = (statements, now, answers) => {
  const t = make({ mode: "wait", wait: HOUR }), b = bookOf([t], statements(t));
  b.now = () => now;
  if (answers) b.votes = () => ({ open: false, answers });
  return b.view(t.id);
};

await runner.test("an item that waits starts once the time passes after the first person agrees", () => {
  assertEqual([waiting(() => [], 9 * HOUR).status, waiting(() => [], 9 * HOUR).startsAt], ["proposed", undefined]);
  const agreed = (t) => [say(t, "second", bo, 200), say(t, "second", ana, 300)];
  const before = waiting(agreed, 199 + HOUR);
  assertEqual([before.status, before.startsAt], ["proposed", 200 + HOUR]);
  assert(!D.actionsFor(before, ana.anchor).includes("done") && D.actionsFor(before, bo.anchor).includes("objection"));
  const after = waiting(agreed, 200 + HOUR);
  assertEqual([after.status, after.startsAt], ["assigned", undefined]);
  assertEqual(waiting(agreed, 300, [yes(250)]).status, "assigned", "the group's yes starts it at once");
});

await runner.test("an objection during the wait means it never started; finished work counts from the start", () => {
  const said = (at, on = true) => (t) => [say(t, "second", bo, 200), say(t, "objection", jim, at, { on }), say(t, "done", ana, 400)];
  assertEqual(waiting(said(300), 9 * HOUR).status, "stopped");
  assertEqual(waiting(said(300, false), 300).status, "proposed", "withdrawn, it still waits");
  assertEqual(waiting(said(300, false), 9 * HOUR).status, "done", "said early, it counts once it starts");
  assertEqual(waiting(said(201 + HOUR), 9 * HOUR).status, "done", "an objection after that is too late for finished work");
});

await runner.test("a wait is part of the item, and only a sensible one is taken", () => {
  const t = make({ mode: "wait", wait: HOUR });
  assertEqual(D.delegationFrom(JSON.parse(JSON.stringify(t))), t);
  assertEqual(D.delegationFrom({ ...t, wait: 60_000 }), null);
  assertEqual([make({ mode: "wait" }), make({ mode: "wait", wait: 5 }), make({ wait: HOUR })], [null, null, null]);
  assertEqual(["30m", "2h", "3d", "", "31d", "0h", "soon"].map(D.parseWait), [1_800_000, 2 * HOUR, 72 * HOUR, 24 * HOUR, null, null, null]);
  assertEqual([1_800_000, HOUR, 48 * HOUR].map(D.waitText), ["30 minutes", "1 hour", "2 days"]);
  assertEqual(D.parseRequest("Ana to sell the van --wait 2h"), { who: "Ana", kind: "task", what: "sell the van", wait: 2 * HOUR });
  assertEqual(D.parseRequest("Ana to sell the van --wait").wait, 24 * HOUR);
  assertEqual(D.parseRequest("Ana to sell the van --wait 90d"), null);
});

await runner.test("an item can't be altered on the way", () => {
  const t = make();
  assert(D.delegationFrom(t));
  assertEqual(D.delegationFrom({ ...t, what: "sell the hall" }), null);
});

await runner.test("a book survives storage", () => {
  const t = make(), b = bookOf([t], [say(t, "second", bo, 110)]);
  const again = D.DelegationBook.from(JSON.parse(JSON.stringify(b)));
  assertEqual(again.view(t.id), b.view(t.id));
  assertEqual(D.DelegationBook.from({ items: [1, null], statements: "x" }).items.size, 0);
});

await runner.test("yours come first, then waiting, then stopped", () => {
  const a = make({ who: bo, at: 1, what: "stopped" }), b = make({ who: bo, at: 2, what: "waiting" }), c = make({ at: 3, what: "yours" });
  const book = bookOf([a, b, c], [say(a, "objection", ana, 9)]);
  assertEqual(book.openList(ana.anchor).map((v) => v.item.what), ["yours", "waiting", "stopped"]);
});

await runner.test("plain sentences", () => {
  assertEqual(D.parseRequest("Ana to book the hall"), { who: "Ana", kind: "task", what: "book the hall" });
  assertEqual(D.parseRequest("Ana decides the hall | Oak Room, Library"), { who: "Ana", kind: "decision", what: "the hall", options: ["Oak Room", "Library"] });
  assertEqual(D.parseRequest("Ana to decide the hall").kind, "decision");
  assertEqual(D.parseRequest("in Garden: me to bring chairs"), { who: "me", kind: "task", what: "bring chairs", group: "Garden" });
  assertEqual(D.parseRequest("me to bring chairs --go").go, true);
  assertEqual(D.parseRequest("book the hall"), null);
});

await runner.test("a group's no to the version that stands lets the next one stand", () => {
  const G = { group: "g1" };
  const t = make(G), x = make({ ...G, who: bo, by: ana, at: 120, from: t.id }), y = make({ ...G, who: jim, by: ana, at: 121, from: t.id });
  const b = bookOf([t, x, y], [say(t, "second", bo, 110), say(x, "second", bo, 130), say(y, "second", jim, 131)]);
  assertEqual([t, x, y].map((i) => b.view(i.id).status), ["replaced", "assigned", "lapsed"]);
  b.votes = (i) => (i.id === x.id ? { open: false, answers: [{ yes: false, at: 140 }] } : undefined);
  assertEqual([t, x, y].map((i) => b.view(i.id).status), ["replaced", "lapsed", "assigned"]);
});

await runner.test("a decision becomes something to do, in words a request can hold", () => {
  assertEqual(D.taskFromDecision("Decision: Where? — winner: Library"), "carry out: Where? — Library");
  assertEqual(D.taskFromDecision("We buy a kettle"), "carry out: We buy a kettle");
  const req = D.parseRequest(`Ana to ${D.taskFromDecision("Decision: Who decides\n| pays? — winner: Bo")}`);
  assertEqual(req, { who: "Ana", kind: "task", what: "carry out: Who decides pays? — Bo" });
});

runner.summary();
