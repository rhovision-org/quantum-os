// trust-view.test.mjs — quantum-os#484 steps 3–4: rate anything, privately,
// and your own view with the reason for each level.

import { createRunner, loadModule, assertEqual, assert } from "./helpers/harness.mjs";

const tv = await loadModule("./src/trust-view.ts");
const runner = createRunner("trust-view.test.mjs");

const mem = () => { const m = new Map(); return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => m.set(k, v), m }; };
const A = (c) => c.repeat(64);
const me = A("a"), ana = A("b"), bo = A("c"), cy = A("d");
const person = (id, label) => ({ kind: "person", id, label });
const file = { kind: "file", id: "f".repeat(64), label: "plan.pdf" };

await runner.test("ratings are private, identity-scoped and survive a reload", () => {
  const s = mem();
  const r = new tv.RatingStore(s, me);
  r.set(person(ana, "Ana"), 4, "met at the meetup");
  r.set(file, 3);
  const again = new tv.RatingStore(s, me);
  assertEqual(again.get(person(ana)).value, 4);
  assertEqual(again.get(person(ana)).note, "met at the meetup");
  assertEqual(again.get(file).value, 3);
  assertEqual(new tv.RatingStore(s, bo).list().length, 0, "another identity sees none");
  assertEqual([...s.m.keys()], [`qos-ratings:${me}`]);
});

await runner.test("clearing removes a rating; out-of-range values are refused", () => {
  const r = new tv.RatingStore(mem(), me);
  r.set(file, 3); r.set(file, 0);
  assertEqual(r.get(file), undefined);
  r.set(file, 9);
  assertEqual(r.get(file), undefined);
});

await runner.test("a person is an anchor, never a name", () => {
  assertEqual(tv.subjectFrom({ kind: "person", id: "Ana", label: "Ana" }), null);
  assert(tv.subjectFrom(person(ana, "Ana")));
  assertEqual(tv.subjectFrom({ kind: "vibe", id: "x" }), null);
});

await runner.test("nothing rated is 'not rated yet'", () => {
  const view = tv.viewOf([], [], me);
  assertEqual(tv.viewLine(view, person(bo)), "not rated yet");
});

await runner.test("the reason: 3, because you gave Ana 4 and Ana gave this 5", () => {
  const r = new tv.RatingStore(mem(), me);
  r.set(person(ana, "Ana"), 4);
  const heard = [tv.heardFrom({ subject: file, value: 5, at: 1 }, ana, "Ana", "room")];
  const v = tv.viewOf(r.list(), heard, me);
  assertEqual(tv.viewLine(v, file), "3, because you gave Ana 4 and Ana gave this 5");
});

await runner.test("a stranger's published rating lends nothing, and your own rating wins", () => {
  const r = new tv.RatingStore(mem(), me);
  r.set(file, 2);
  const heard = [tv.heardFrom({ subject: file, value: 5, at: 1 }, ana, "Ana", "room"),
                 tv.heardFrom({ subject: person(bo, "Bo"), value: 5, at: 1 }, cy, "Cy", "room")];
  const v = tv.viewOf(r.list(), heard, me);
  assertEqual(v.get(`file:${file.id}`).level, 2);
  assertEqual(tv.viewLine(v, person(bo)), "not rated yet", "Cy is untrusted, so Bo stays unrated");
});

await runner.test("trust descends along a chain and stops at zero", () => {
  const r = new tv.RatingStore(mem(), me);
  r.set(person(ana, "Ana"), 3);
  const heard = [tv.heardFrom({ subject: person(bo, "Bo"), value: 5, at: 1 }, ana, "Ana", "r"),
                 tv.heardFrom({ subject: person(cy, "Cy"), value: 5, at: 1 }, bo, "Bo", "r"),
                 tv.heardFrom({ subject: file, value: 5, at: 1 }, cy, "Cy", "r")];
  const v = tv.viewOf(r.list(), heard, me);
  assertEqual(v.get(`person:${bo}`).level, 2);
  assertEqual(v.get(`person:${cy}`).level, 1);
  assertEqual(v.get(`file:${file.id}`), undefined);
});

await runner.test("nobody rates themselves; a bot is named as one", () => {
  assertEqual(tv.heardFrom({ subject: person(ana, "Ana"), value: 5 }, ana, "Ana", "r"), null);
  const r = new tv.RatingStore(mem(), me);
  r.set(person(bo, "Helper"), 3);
  // A bot rates as freely as a person (Jim, 2026-12-26): a reason is shown when given, never required.
  assert(tv.heardFrom({ subject: file, value: 4, at: 1 }, bo, "Helper", "r", true) !== null);
  const v = tv.viewOf(r.list(), [tv.heardFrom({ subject: file, value: 4, at: 1, reason: "checked it" }, bo, "Helper", "r", true)], me);
  assert(v.get(`file:${file.id}`).reason.includes("Helper (a bot)"));
  assert(v.get(`file:${file.id}`).reason.includes("“checked it”"));
  // A person may give one too; it is capped.
  assertEqual(tv.heardFrom({ subject: file, value: 4, at: 1, reason: "x".repeat(400) }, ana, "Ana", "r").reason.length, 300);
});

await runner.test("/gov trust ratings come in by anchor, once", () => {
  const r = new tv.RatingStore(mem(), me);
  r.set(person(ana, "Ana"), 2);
  const n = r.importExisting([
    { anchor: ana, label: "Ana", value: 5, from: "/gov trust in Team" },
    { anchor: bo, label: "Bo", value: 4, from: "/gov trust in Team" },
    { anchor: undefined, label: "Old", value: 4, from: "/gov trust in Team" },
  ]);
  assertEqual(n, 1);
  assertEqual(r.get(person(ana)).value, 2, "a person you rated keeps your rating");
  assertEqual(r.get(person(bo)).from, "/gov trust in Team");
});

await runner.test("published ratings: latest wins, and only the rater withdraws", () => {
  const h = new tv.HeardStore(mem());
  assert(h.add(tv.heardFrom({ subject: file, value: 2, at: 5 }, ana, "Ana", "r")));
  assert(!h.add(tv.heardFrom({ subject: file, value: 4, at: 3 }, ana, "Ana", "r")));
  assertEqual(h.about(file)[0].value, 2);
  assert(!h.withdraw(bo, file, 9), "someone else's withdrawal does nothing");
  assert(h.withdraw(ana, file, 9));
  assertEqual(h.about(file).length, 0);
});

await runner.test("publishing is recorded per room on your own rating", () => {
  const s = mem(); const r = new tv.RatingStore(s, me);
  r.set(file, 4); r.markPublished(file, "room1", true);
  assertEqual(new tv.RatingStore(s, me).get(file).publishedTo, ["room1"]);
  r.set(file, 5);
  assertEqual(r.get(file).publishedTo, ["room1"], "re-rating keeps where it was published");
  r.markPublished(file, "room1", false);
  assertEqual(r.get(file).publishedTo, undefined);
});

await runner.test("a group is rated like anyone, only from outside it (Jim, 2026-12-25)", () => {
  const garden = { kind: "group", id: "g-garden", label: "Garden" };
  const decided = (value) => ({ ...file, rater: "g-garden", raterKind: "group", raterLabel: "Garden", value, at: 1, room: "r" });
  const members = (ids) => (gid) => new Set(gid === "g-garden" ? ids : []);
  // Unrated group: its decision counts for nothing.
  let v = tv.viewOf([], [decided(5)], me, members([ana]));
  assertEqual(v.get(tv.subjectKey(file)), undefined);
  // Rated 4 by you (an outsider): it lends at most 3, like a person at 4.
  v = tv.viewOf([{ ...garden, value: 4, at: 1 }], [decided(5)], me, members([ana]));
  assertEqual(v.get(tv.subjectKey(file)).level, 3);
  assert(v.get(tv.subjectKey(file)).reason.includes("Garden"), "the reason names the group");
  // A member's rating of their own group is not counted — yours included.
  v = tv.viewOf([{ ...garden, value: 5, at: 1 }], [decided(5)], me, members([me, ana]));
  assertEqual(v.get(tv.subjectKey(garden)).level, 0);
  assert(v.get(tv.subjectKey(garden)).reason.includes("you are in this group"));
  assertEqual(v.get(tv.subjectKey(file)), undefined);
  // Ana (a member) publishing 5 about Garden is ignored; Bo (outside) publishing counts through your trust in Bo.
  const pub = (rater, value) => ({ ...garden, rater, raterLabel: rater === ana ? "Ana" : "Bo", value, at: 1, room: "r" });
  v = tv.viewOf([person(ana, "Ana"), person(bo, "Bo")].map((p) => ({ ...p, value: 5, at: 1 })), [pub(ana, 5)], me, members([ana]));
  assertEqual(v.get(tv.subjectKey(garden)), undefined);
  v = tv.viewOf([person(ana, "Ana"), person(bo, "Bo")].map((p) => ({ ...p, value: 5, at: 1 })), [pub(bo, 5), decided(5)], me, members([ana]));
  assertEqual(v.get(tv.subjectKey(garden)).level, 4, "Bo at 5 lends Garden 4");
  assertEqual(v.get(tv.subjectKey(file)).level, 3, "Garden at 4 lends its decision 3");
  // A group's decision about itself does not count.
  v = tv.viewOf([{ ...garden, value: 4, at: 1 }], [{ ...decided(5), kind: "group", id: "g-garden", label: "Garden" }], me, members([]));
  assertEqual(v.get(tv.subjectKey(garden)).level, 4);
  // A published rating can't pose as a group's: heardFrom never sets raterKind.
  assertEqual(tv.heardFrom({ subject: file, value: 5, at: 1, raterKind: "group" }, ana, "Ana", "r").raterKind, undefined);
});

runner.summary();
