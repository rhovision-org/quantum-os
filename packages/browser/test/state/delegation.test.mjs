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
  assertEqual(b.view(t.id).status, "assigned");
});

await runner.test("go starts at once; a vote needs a group", () => {
  const t = make({ mode: "go" });
  assertEqual(bookOf([t]).view(t.id).status, "assigned");
  assertEqual(make({ mode: "vote" }), null);
  assert(D.looser("go", "second") && D.looser("second", "vote") && !D.looser("vote", "vote"));
});

await runner.test("where the group votes, only its yes assigns, and its no refuses", () => {
  const t = make({ mode: "vote", group: "g1" }), b = bookOf([t], [say(t, "second", bo, 110)]);
  assertEqual(b.view(t.id).status, "proposed", "a second is not enough");
  assert(!D.actionsFor(b.view(t.id), bo.anchor).includes("second"));
  b.votes = () => ({ open: false, decided: { yes: true, at: 120 } });
  assertEqual(b.view(t.id).status, "assigned");
  b.votes = () => ({ open: false, decided: { yes: false, at: 120 } });
  assertEqual(b.view(t.id).status, "refused");
});

await runner.test("a group vote settles an objection, either way", () => {
  const t = make({ group: "g1" }), b = bookOf([t], [say(t, "second", ana, 110), say(t, "objection", bo, 115)]);
  assert(D.actionsFor(b.view(t.id), bo.anchor).includes("vote"));
  b.votes = () => ({ open: true });
  assertEqual(b.view(t.id).status, "stopped", "an open vote changes nothing yet");
  b.votes = () => ({ open: false, decided: { yes: true, at: 120 } });
  assertEqual(b.view(t.id).status, "assigned");
  b.votes = () => ({ open: false, decided: { yes: false, at: 120 } });
  assertEqual(b.view(t.id).status, "refused");
  const d = bookOf([t], [say(t, "second", ana, 110), say(t, "done", ana, 112)]);
  d.votes = b.votes;
  assertEqual(d.view(t.id).status, "done", "a later no doesn't undo finished work");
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

runner.summary();
