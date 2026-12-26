// vote-weights.test.mjs — quantum-os#484 step 1: a rating never changes how a
// group's votes count by itself. Only the group's recorded rule does.
//
// Covers gov.ts (the browser) and its Node port in scripts/qos-cli/gov.mjs,
// which the room agents use to weigh a game's votes.

import { join } from "node:path";
import { createRunner, loadModule, assertEqual, assert, BROWSER_ROOT } from "./helpers/harness.mjs";

const gov = await loadModule("./src/gov.ts");
const nodeGov = await import(join(BROWSER_ROOT, "..", "..", "scripts", "qos-cli", "gov.mjs"));
const runner = createRunner("vote-weights.test.mjs");

const member = (peerId, role = "member") => ({ peerId, role, label: peerId, at: 0 });
function group(extra = {}) {
  return {
    id: "g1", name: "G", creator: "admin", creatorLabel: "admin", createdAt: 1,
    members: { admin: member("admin", "admin"), ana: member("ana"), bo: member("bo") },
    delegations: {}, issues: [], ...extra,
  };
}
const flat = { admin: 1, ana: 1, bo: 1 };

await runner.test("a new group counts one member, one vote", () => {
  const g = group({ voteWeights: { rule: "equal", at: 0 } });
  assertEqual(gov.trustWeightsFor(g), flat);
  assertEqual(gov.voteWeightRule(g), { rule: "equal", decided: false });
});

await runner.test("the first rating does not change the count", () => {
  const g = group({ voteWeights: { rule: "equal", at: 0 } });
  g.trustRatings = { admin: { ana: 4 } };
  assertEqual(gov.trustWeightsFor(g), flat, "rating alone leaves every vote at 1");
  assertEqual(gov.trustLevels(g).ana, 4, "the rating itself is kept");
});

await runner.test("a group with no rule and no ratings is pinned to equal, so a later rating can't flip it", () => {
  const g = group();
  assert(gov.pinVoteWeights(g), "pinned");
  assertEqual(g.voteWeights, { rule: "equal", at: 0 });
  g.trustRatings = { admin: { ana: 4 } };
  assertEqual(gov.trustWeightsFor(g), flat);
  assert(!gov.pinVoteWeights(g), "pinning again is a no-op");
});

await runner.test("an older group that already has ratings keeps counting by trust until it confirms", () => {
  const g = group({ trustRatings: { admin: { ana: 4 } } });
  assertEqual(gov.voteWeightRule(g), { rule: "trust", decided: false });
  gov.pinVoteWeights(g);
  assertEqual(g.voteWeights, { rule: "trust", at: 0 });
  assertEqual(gov.trustWeightsFor(g), { admin: 6, ana: 5, bo: 1 });
});

await runner.test("the recorded rule decides, and the latest one wins", () => {
  const g = group({ trustRatings: { admin: { ana: 4 } }, voteWeights: { rule: "trust", at: 0 } });
  assert(gov.mergeVoteWeights(g, { rule: "equal", at: 10 }), "a decision replaces the default");
  assertEqual(gov.voteWeightRule(g), { rule: "equal", decided: true });
  assertEqual(gov.trustWeightsFor(g), flat);
  assert(!gov.mergeVoteWeights(g, { rule: "trust", at: 5 }), "an older one is ignored");
  assert(!gov.mergeVoteWeights(g, { rule: "trust", at: -1 }), "a malformed one is ignored");
  assert(!gov.mergeVoteWeights(g, { rule: "weighted", at: 20 }), "an unknown rule is ignored");
  assert(gov.mergeVoteWeights(g, { rule: "trust", at: 20 }), "a newer one applies");
  assertEqual(gov.trustWeightsFor(g), { admin: 6, ana: 5, bo: 1 });
});

await runner.test("trust rule with no ratings is still one vote each", () => {
  const g = group({ voteWeights: { rule: "trust", at: 10 } });
  assertEqual(gov.trustWeightsFor(g), flat);
});

await runner.test("resolveWeights with the rule: three ballots count 1, 1, 1 after a rating", () => {
  const g = group({ voteWeights: { rule: "equal", at: 0 }, trustRatings: { admin: { ana: 1 } } });
  const r = gov.resolveWeights(Object.keys(g.members), {}, new Set(["admin", "ana", "bo"]), gov.trustWeightsFor(g));
  assertEqual(r.weightByVoter, flat);
});

await runner.test("a closed vote's record says how it was counted", () => {
  const eq = group({ voteWeights: { rule: "equal", at: 0 } });
  const all = new Set(["admin", "ana", "bo"]);
  assertEqual(gov.countedByFor(eq, gov.resolveWeights(Object.keys(eq.members), {}, all, gov.trustWeightsFor(eq))), "democratic");
  const del = gov.resolveWeights(Object.keys(eq.members), { bo: "ana" }, new Set(["admin", "ana"]), gov.trustWeightsFor(eq));
  assertEqual(gov.countedByFor(eq, del), "assigned");
  const tr = group({ voteWeights: { rule: "trust", at: 5 }, trustRatings: { admin: { ana: 2 } } });
  assertEqual(gov.countedByFor(tr, gov.resolveWeights(Object.keys(tr.members), {}, all, gov.trustWeightsFor(tr))), "trust");
});

await runner.test("parity: the agents' port reads the rule the same way", () => {
  const cases = [
    group(), group({ trustRatings: { admin: { ana: 4 } } }),
    group({ trustRatings: { admin: { ana: 4 } }, voteWeights: { rule: "equal", at: 0 } }),
    group({ trustRatings: { admin: { ana: 4 } }, voteWeights: { rule: "trust", at: 9 } }),
    group({ voteWeights: { rule: "trust", at: 9 } }),
  ];
  for (const g of cases) {
    assertEqual(nodeGov.voteWeightRule(g), gov.voteWeightRule(g));
    const byTrust = Object.values(gov.trustWeightsFor(g)).some((w) => w !== 1);
    assertEqual(nodeGov.countsByTrust(g), byTrust && gov.groupHasRatings(g));
  }
});

await runner.test("who may change the rule: an admin by default, a vote always, only a vote once the group says so", () => {
  const g = group();
  assertEqual(gov.ruleChangeMode(g), "admin");
  // admin mode: an admin records it, a member alone cannot, a vote can
  assert(gov.mayChangeRule(g, "weights", "trust", { admin: true, decidedBy: null }));
  assert(!gov.mayChangeRule(g, "weights", "trust", { admin: false, decidedBy: null }));
  assert(gov.mayChangeRule(g, "weights", "trust", { admin: false, decidedBy: "trust" }));
  assert(!gov.mayChangeRule(g, "weights", "trust", { admin: false, decidedBy: "equal" }), "a vote decides only what it decided");
  assert(gov.mayChangeRule(g, "change", "vote", { admin: true, decidedBy: null }), "an admin may hand the rule to the group");
  // vote mode: no admin alone, in either direction
  assert(gov.mergeRuleChange(g, { mode: "vote", at: 5 }));
  assertEqual(gov.ruleChangeMode(g), "vote");
  assert(!gov.mayChangeRule(g, "weights", "trust", { admin: true, decidedBy: null }));
  assert(!gov.mayChangeRule(g, "change", "admin", { admin: true, decidedBy: null }), "only a vote hands it back");
  assert(gov.mayChangeRule(g, "change", "admin", { admin: false, decidedBy: "admin" }));
  assert(gov.mayChangeRule(g, "weights", "equal", { admin: false, decidedBy: "equal" }));
  // latest wins, malformed is refused
  assert(!gov.mergeRuleChange(g, { mode: "admin", at: 5 }));
  assert(!gov.mergeRuleChange(g, { mode: "nobody", at: 9 }));
  assert(gov.mergeRuleChange(g, { mode: "admin", at: 9, byIssue: "i1" }));
  assertEqual(g.ruleChange, { mode: "admin", at: 9, byIssue: "i1" });
});

await runner.test("a rule vote's options read back as the rule, case and spacing aside", () => {
  for (const kind of ["weights", "change"]) {
    for (const [value, label] of Object.entries(gov.RULE_ISSUES[kind].options)) {
      assertEqual(gov.ruleValueOf(kind, label), value);
      assertEqual(gov.ruleValueOf(kind, `  ${label.toUpperCase()} `), value);
    }
  }
  assertEqual(gov.ruleValueOf("weights", "Pizza"), null);
  assertEqual(gov.ruleValueOf("weights", gov.RULE_ISSUES.change.options.vote), null);
});

await runner.test("a group's rating: root mean square by default, median or max by choice (#484)", () => {
  const options = gov.RATING_OPTIONS.map((text, i) => ({ id: `o${i + 1}`, text }));
  const poll = (ballots) => ({ options, ballots });
  const m = (b, w) => gov.groupRating(poll(b), w, "median");
  // the median: one vote each 1, 4, 5 → 4
  assertEqual(m({ a: ["o1"], b: ["o4"], c: ["o5"] }, { a: 1, b: 1, c: 1 }),
    { value: 4, voters: 3, weight: 3, method: "median", min: 1, max: 5 });
  // weight moves it: a carries 3 (assigned votes) → 1
  assertEqual(m({ a: ["o1"], b: ["o4"], c: ["o5"] }, { a: 3, b: 1, c: 1 }).value, 1);
  // an even split takes the lower median, so every browser agrees
  assertEqual(m({ a: ["o2"], b: ["o4"] }, { a: 1, b: 1 }).value, 2);
  // a ballot naming several stars counts as their median; no weight, no vote
  assertEqual(m({ a: ["o5", "o1", "o3"] }, { a: 1 }).value, 3);
  // the default: sqrt((1+16+25)/3) = 3.74 → 3.7, leaning above the mean (3.3)
  assertEqual(gov.groupRating(poll({ a: ["o1"], b: ["o4"], c: ["o5"] }), { a: 1, b: 1, c: 1 }).value, 3.7);
  // many low ratings don't drown a strong one as they do in the mean: 1,1,1,5 → mean 2, rms 2.6
  assertEqual(gov.groupRating(poll({ a: ["o1"], b: ["o1"], c: ["o1"], d: ["o5"] }), { a: 1, b: 1, c: 1, d: 1 }).value, 2.6);
  // weight counts linearly: d at weight 3 → sqrt((1+1+1+75)/6) = 3.6
  assertEqual(gov.groupRating(poll({ a: ["o1"], b: ["o1"], c: ["o1"], d: ["o5"] }), { a: 1, b: 1, c: 1, d: 3 }).value, 3.6);
  // a trust-counted rms question freezes w = (1 + trust)²: two at trust 4 rating 5,
  // ten at trust 0 rating 1 → sqrt((2·25·25 + 10·1·1)/60) = 4.6; the crowd counts little
  const crowd = { x: ["o5"], y: ["o5"] }, cw = { x: 25, y: 25 };
  for (let i = 0; i < 10; i++) { crowd[`z${i}`] = ["o1"]; cw[`z${i}`] = 1; }
  assertEqual(gov.groupRating(poll(crowd), cw).value, 4.6);
  // the same in any ballot order
  assertEqual(gov.groupRating(poll({ d: ["o5"], c: ["o1"], b: ["o1"], a: ["o1"] }), { a: 1, b: 1, c: 1, d: 3 }).value, 3.6);
  // max: the highest rating with weight; a weightless 5 is not counted
  assertEqual(gov.groupRating(poll({ a: ["o2"], b: ["o3"], c: ["o5"] }), { a: 1, b: 1 }, "max").value, 3);
  for (const method of gov.RATING_METHODS) {
    assertEqual(gov.groupRating(poll({ a: ["o5"] }), {}, method), null);
    assertEqual(gov.groupRating(poll({}), {}, method), null);
    assert(gov.isRatingMethod(method));
  }
  assert(!gov.isRatingMethod("mean"));
  assertEqual(gov.ratingOptionValue(" 4 Stars "), 4);
  assertEqual(gov.ratingOptionValue("Pizza"), null);
  assert(gov.isRatedSubject({ kind: "claim", id: "lemma:x:1", label: "@x" }));
  assert(!gov.isRatedSubject({ kind: "planet", id: "x", label: "x" }));
});

await runner.test("how open a group is: open by default; members always see all; partly shows counts; closed nothing (#484 step 8)", () => {
  const g = { id: "g", members: {}, issues: [] };
  assertEqual(gov.opennessOf(g), gov.OPEN);
  assertEqual(gov.shownTo(undefined, false, false), "all");
  const o = { whileDeciding: "closed", onceDecided: "partly", at: 5 };
  assert(gov.isGroupOpenness(o));
  assert(!gov.isGroupOpenness({ whileDeciding: "secret", onceDecided: "open", at: 1 }));
  assertEqual(gov.shownTo(o, false, true), "all");
  assertEqual(gov.shownTo(o, false, false), "nothing");
  assertEqual(gov.shownTo(o, true, false), "count");
  assertEqual(gov.shownTo({ whileDeciding: "open", onceDecided: "open", at: 1 }, true, false), "all");
  // a public chain is only for questions open both ways
  assert(gov.chainPublishable(undefined));
  assert(!gov.chainPublishable(o));
  assert(!gov.chainPublishable({ whileDeciding: "open", onceDecided: "partly", at: 1 }));
  // latest wins; an older setting does not replace a newer one
  assert(gov.mergeOpenness(g, o));
  assert(!gov.mergeOpenness(g, { whileDeciding: "open", onceDecided: "open", at: 4 }));
  assertEqual(gov.opennessOf(g), o);
});

await runner.test("connecting groups takes both sides; a release sends what the group's openness allows (#484 step 9)", () => {
  const a = { id: "a", name: "A", members: {}, issues: [] }, b = { id: "b", name: "B", members: {}, issues: [] };
  assert(!gov.connected(a, b));
  assert(gov.mergeLink(a, "b", { name: "B", on: true, at: 1 }));
  assert(!gov.connected(a, b));                       // an offer, not a connection
  assert(gov.mergeLink(b, "a", { name: "A", on: true, at: 2 }));
  assert(gov.connected(a, b));
  assert(!gov.mergeLink(a, "b", { name: "B", on: false, at: 1 }));   // older word loses
  assert(gov.mergeLink(a, "b", { name: "B", on: false, at: 3 }));
  assert(!gov.connected(a, b));                       // either side can withdraw
  const closed = { winners: ["yes"], count: 3, ballots: { x: ["yes"] }, weights: { x: 1 } };
  const open = gov.releasePayload(a, { id: "i1", title: "Q?", by: "x", at: 1, status: "closed" }, closed, b, "Ann", 10);
  assert(open.record && open.record.weights.x === 1);
  assert(gov.isRelease(open));
  const partly = gov.releasePayload(a, { id: "i2", title: "Q2?", by: "x", at: 1, status: "closed",
    openness: { whileDeciding: "closed", onceDecided: "closed", at: 1 } }, closed, b, "Ann", 10);
  assertEqual("record" in partly, false);
  assertEqual([partly.winners, partly.count], [["yes"], 3]);
  // one per question, the latest
  assert(gov.mergeRelease(b, open));
  assert(!gov.mergeRelease(b, { ...open, at: 9 }));
  assert(gov.mergeRelease(b, { ...open, at: 11, count: 4 }));
  assert(gov.mergeRelease(b, partly));
  assertEqual(b.received.map((r) => [r.issueId, r.count]), [["i2", 3], ["i1", 4]]);
  assertEqual(b.received.length, 2);
  assert(!gov.isRelease({ from: "a" }));
});

await runner.test("a vote delegated outside counts once, as one linked ballot (#484 step 10)", () => {
  const now = 1000;
  const mk = (id, name, members) => ({ id, name, members: Object.fromEntries(members.map((m) => [m, { peerId: m, role: "member", label: m, at: 0 }])), delegations: {}, issues: [] });
  const a = mk("a", "A", ["x", "y", "z"]), b = mk("b", "B", ["y", "q"]);
  gov.mergeLink(a, "b", { name: "B", on: true, at: 1 }); gov.mergeLink(b, "a", { name: "A", on: true, at: 1 });
  const issue = { id: "i1", title: "Q?", by: "x", at: 1, status: "open" };
  a.issues.push(issue);
  const opts = [{ id: "o-yes", text: "Yes" }, { id: "o-no", text: "No" }];
  const rel = { from: "b", fromName: "B", to: "a", issueId: "bi1", title: "Q?", winners: ["yes"], count: 2, by: "q", at: 5, forIssue: "i1" };
  gov.mergeRelease(a, rel);
  // Off by default: no linked ballot, and the delegation is not in the map.
  assertEqual(gov.linkedBallots(a, issue, opts, (id) => (id === "b" ? b : a)), {});
  assert(/doesn't count/.test(gov.linkRefusal(a, issue, rel, b)));
  a.outside = { on: true, at: 2 };
  const od = (at, until) => ({ group: "b", groupName: "B", at, ...(until ? { until } : {}) });
  gov.mergeOutsideDelegation(a, "y", "*", od(3), 3);
  gov.mergeOutsideDelegation(a, "z", "i1", od(3, 2000), 3);
  const linked = gov.linkedBallots(a, issue, opts, (id) => (id === "b" ? b : a));
  assertEqual(linked, { "group:b": ["o-yes"] });
  const deleg = gov.delegationMapWithOutside(a, "i1", now);
  assertEqual([deleg.y, deleg.z], ["group:b", "group:b"]);
  // y votes directly too (y is also a member of B): counted by that ballot only.
  const direct = new Set(["y", "group:b"]);
  const r = gov.resolveWeights(["x", "y", "z"], deleg, direct, {}, new Set(["group:b"]));
  assertEqual(r.weightByVoter, { y: 1, "group:b": 1 });
  assertEqual(r.abstained, ["x"]);
  // The end date lapses; a later inside delegation in the same scope wins; take back clears.
  assertEqual(gov.delegationMapWithOutside(a, "i1", 3000).z, undefined);
  a.delegations.y = { delegate: "x", at: 9 };
  assertEqual(gov.delegationMapWithOutside(a, "i1", now).y, "x");
  assert(gov.mergeOutsideDelegation(a, "z", "i1", null, 10));
  assertEqual(gov.outsideDelegateFor(a, "z", "i1", now), undefined);
  // A members-only question refuses it; a linked ballot with no voter carried is a dead end.
  assert(/kept for members/.test(gov.linkRefusal(a, { ...issue, membersOnly: true }, rel, b)));
  const none = gov.resolveWeights(["x"], { x: "group:c" }, new Set(), {}, new Set());
  assertEqual(none.abstained, ["x"]);
  // An answer to an asked question carries forIssue back only to the group that asked.
  const bq = { id: "bi1", title: "Q?", by: "q", at: 1, status: "closed", askedBy: { group: "a", groupName: "A", issueId: "i1" } };
  const closed = { winners: ["Yes"], count: 2, ballots: {}, weights: {} };
  assertEqual(gov.releasePayload(b, bq, closed, a, "q", 6).forIssue, "i1");
  assertEqual("forIssue" in gov.releasePayload(b, bq, closed, mk("c", "C", []), "q", 6), false);
  // The answering group counts once in its own right (coordinator, per Jim 2026-12-25): its own weight,
  // 1 + its level from members outside it where A counts by trust, plus what lands on it.
  const own = gov.resolveWithLinked(["x", "y", "z"], { z: "group:b" }, new Set(["y", "group:b"]), {}, { "group:b": 3 });
  assertEqual(own.weightByVoter, { y: 1, "group:b": 4 });
  a.members.x.role = "admin";                          // x is level 5, y level 0
  gov.mergeGroupRating(a, "x", "b", 3, 1);
  gov.mergeGroupRating(a, "y", "b", 5, 1);              // y is in B: left out
  assertEqual(gov.groupLevelIn(a, b), 3);
  assertEqual(gov.linkedOwnWeight(a, b), 1);            // A counts equally
  a.voteWeights = { rule: "trust", at: 1 };
  assertEqual(gov.linkedOwnWeight(a, b), 4);
  assert(!gov.mergeGroupRating(a, "x", "b", 4, 0));     // older word loses
  const ask = { from: "a", fromName: "A", to: "b", issueId: "i1", title: "Q?", options: ["Yes", "No"], method: "approval", by: "x", at: 4 };
  assert(gov.isAsk(ask) && gov.mergeAsk(b, ask) && !gov.mergeAsk(b, { ...ask, at: 3 }));
});

await runner.test("how a group hands work over: a wait needs its time, and a voted one is always a day", () => {
  const G = gov, day = 86_400_000;
  assert(G.isDelegating({ mode: "wait", at: 5, wait: 7_200_000 }));
  assert(!G.isDelegating({ mode: "wait", at: 5 }) && !G.isDelegating({ mode: "second", at: 5, wait: day }));
  assert(G.isDelegating({ mode: "wait", at: 5, wait: day, byIssue: "i" }) && !G.isDelegating({ mode: "wait", at: 5, wait: 60_000, byIssue: "i" }));
  const g = {};
  assertEqual(G.delegatingStart(g), { mode: "second" });
  G.mergeDelegating(g, { mode: "wait", at: 5, wait: day });
  G.mergeDelegating(g, { mode: "go", at: 4 });
  assertEqual(G.delegatingStart(g), { mode: "wait", wait: day });
});

runner.summary();
