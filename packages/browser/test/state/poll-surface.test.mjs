import {
  createRunner, loadModule, assert, assertEqual,
} from "./helpers/harness.mjs";

const projections = await loadModule("./src/ui/polls.ts");
const surfaceMod = await loadModule("./src/ui/surface.ts");
const { projectPollCard, projectPollSidebar, projectPollListLine } = projections;
const { SurfaceHost } = surfaceMod;

const runner = createRunner("poll-surface.test.mjs");

function poll(overrides = {}) {
  return {
    id: "p1",
    question: "Lunch?",
    options: [
      { id: "o1", text: "Park", by: "Alice", at: 1 },
      { id: "o2", text: "Beach", by: "Bob", at: 2 },
    ],
    method: "approval",
    creator: "alice",
    creatorLabel: "Alice",
    createdAt: 10,
    status: "open",
    ballots: {},
    ...overrides,
  };
}

await runner.test("open approval card projection carries badges, counts, labels, and footer", async () => {
  const view = projectPollCard(poll({ ballots: { bob: ["o1"] } }), {
    viewerPeerId: "bob",
    decisionRecorded: () => false,
  });
  assertEqual(view.kind, "card");
  assertEqual(view.question, "Lunch?");
  assertEqual(view.methodBadge, "approval");
  assertEqual(view.badges, ["approval", "open for ideas"]);
  assertEqual(view.options.map((o) => [o.id, o.count, o.voted, o.winner, o.voteLabel]), [
    ["o1", 1, true, false, "✓ approved"],
    ["o2", 0, false, false, "approve"],
  ]);
  assertEqual(view.options.map((o) => o.fraction), [1, 0]);
  assertEqual(view.footer, "you voted: Park");
  assertEqual(view.canAddOption, true);
  assertEqual(view.canClearRanking, false);
  assertEqual(view.canLockNominations, false);
  assertEqual(view.canClose, false);
  assertEqual(view.removeLabel, "hide");
});

await runner.test("ranked card shows ordering labels, clear control, and creator controls", async () => {
  const view = projectPollCard(poll({
    method: "ranked",
    creator: "bob",
    ballots: { bob: ["o2", "o1"] },
  }), { viewerPeerId: "bob", decisionRecorded: () => false });
  assertEqual(view.methodBadge, "ranked-choice");
  assertEqual(view.options.map((o) => o.rankLabel), ["②", "①"]);
  assertEqual(view.options.map((o) => o.voteLabel), ["ranked", "ranked"]);
  assertEqual(view.footer, "you voted: Beach > Park");
  assertEqual(view.canClearRanking, true);
  assertEqual(view.canLockNominations, true);
  assertEqual(view.canClose, true);
  assertEqual(view.removeLabel, "remove");
});

await runner.test("closed poll projects winner, rounds, and decision-record state", async () => {
  const ranked = poll({
    method: "ranked",
    status: "closed",
    options: [
      { id: "a", text: "A", by: "Alice", at: 1 },
      { id: "b", text: "B", by: "Bob", at: 2 },
      { id: "c", text: "C", by: "Cara", at: 3 },
    ],
    ballots: { x: ["a", "b", "c"], y: ["b", "a"], z: ["c", "b"] },
  });
  const closed = projectPollCard(ranked, { viewerPeerId: "alice", decisionRecorded: () => false });
  assertEqual(closed.status, undefined, "status is on poll, not view");
  assertEqual(closed.badges.includes("closed"), true);
  assertEqual(closed.options.find((o) => o.id === "b").winner, true);
  assertEqual(closed.options.every((o) => o.voteLabel === null), true);
  assert(closed.roundsText && closed.roundsText.startsWith("round 1:"), "rounds text drawn");
  assert(closed.roundsText.includes("out:"), "elimination recorded");
  assertEqual(closed.decision.recorded, false);
  assert(closed.decision.name.startsWith("decision-"), "decision handle deterministic");
  assertEqual(closed.canAddOption, false);
  assertEqual(closed.canClose, false);

  const recorded = projectPollCard(ranked, { viewerPeerId: "alice", decisionRecorded: (name) => name === closed.decision.name });
  assertEqual(recorded.decision.recorded, true);
});

await runner.test("missing poll slot distinguishes removed from unavailable", async () => {
  assertEqual(projectPollCard(undefined, { viewerPeerId: "x", decisionRecorded: () => false, retracted: true }).text, "🗳 poll removed");
  assertEqual(projectPollCard(undefined, { viewerPeerId: "x", decisionRecorded: () => false }).text, "🗳 poll unavailable");
});

await runner.test("sidebar projection orders newest first and labels creator vs other actions", async () => {
  const rows = projectPollSidebar([
    poll({ id: "old", question: "Old?", createdAt: 5, creator: "alice", status: "closed", ballots: { a: ["o1"] } }),
    poll({ id: "new", question: "A very long question that should truncate", createdAt: 20, creator: "bob" }),
  ], "alice");
  assertEqual(rows.map((r) => r.id), ["new", "old"]);
  assertEqual(rows[0].label, "● A very long question tha (2◦ 0✓)");
  assertEqual(rows[0].removeLabel, "hide");
  assertEqual(rows[1].label, "✓ Old? (2◦ 1✓)");
  assertEqual(rows[1].removeLabel, "remove");
  assertEqual(rows[0].title, "approval · Park, Beach");
  assertEqual(projectPollListLine(poll({ id: "p1", ballots: { a: ["o1"] } })), '● p1  "Lunch?"  [approval]  2 options · 1 ballots');
});

await runner.test("projection is pure and renders one snapshot into independent surface hosts", async () => {
  const snapshot = { polls: { p1: poll({ ballots: { bob: ["o1"] } }) } };
  const paints = [];
  const host = new SurfaceHost();
  host.register({
    id: "poll-card",
    target: ".poll-card",
    project: (snap, view) => projectPollCard(snap.polls.p1, view),
    paint: (model) => paints.push(model.options.map((o) => o.count)),
  });
  host.register({
    id: "poll-sidebar",
    target: "#poll-list",
    project: (snap, view) => projectPollSidebar(Object.values(snap.polls), view.viewerPeerId),
    paint: (model) => paints.push(model.map((r) => r.id)),
  });
  const frozen = JSON.stringify(snapshot);
  host.renderAll(snapshot, { viewerPeerId: "bob", decisionRecorded: () => false });
  assertEqual(paints, [[1, 0], ["p1"]]);
  assertEqual(JSON.stringify(snapshot), frozen, "projection never mutates snapshot");
  assertEqual(host.painted().length, 2);
  assertEqual(host.painted()[0].snapshot, snapshot);
});

await runner.test("hide-until-voted: no counts before you vote, all of them after (#484)", async () => {
  const blind = poll({ hideUntilVoted: true, ballots: { alice: ["o1"], bob: ["o1", "o2"] } });
  const before = projectPollCard(blind, { viewerPeerId: "carol", decisionRecorded: () => false });
  assertEqual(before.options.map((o) => [o.countText, o.fraction]), [["?", 0], ["?", 0]]);
  assert(before.badges.includes("counts hidden until you vote"));
  assert(before.footer.includes("2 voted so far"));
  assert(before.footer.includes("ballots are not secret"));
  const after = projectPollCard(blind, { viewerPeerId: "bob", decisionRecorded: () => false });
  assertEqual(after.options.map((o) => o.countText), ["2", "1"]);
  assert(after.badges.includes("counts shown: you voted"));
  // closed: everyone sees the result
  const closed = projectPollCard({ ...blind, status: "closed" }, { viewerPeerId: "carol", decisionRecorded: () => false });
  assertEqual(closed.options.map((o) => o.countText), ["2", "1"]);
  // an ordinary poll is unchanged
  const plain = projectPollCard(poll({ ballots: { alice: ["o1"] } }), { viewerPeerId: "carol", decisionRecorded: () => false });
  assertEqual(plain.options.map((o) => o.countText), ["1", "0"]);
});

await runner.test("a group poll shown to a non-member: count only, or nothing (#484 step 8)", async () => {
  const p = poll({ ballots: { alice: ["o1"], bob: ["o1", "o2"] } });
  const count = projectPollCard(p, { viewerPeerId: "carol", decisionRecorded: () => false, shown: "count", opennessNote: "non-members see the count" });
  assertEqual(count.options.map((o) => o.countText), ["?", "?"]);
  assert(count.footer.includes("2 answered so far"));
  assert(count.badges.includes("non-members see the count"));
  const nothing = projectPollCard({ ...p, status: "closed" }, { viewerPeerId: "carol", decisionRecorded: () => false, shown: "nothing" });
  assertEqual(nothing.options.map((o) => [o.countText, o.winner]), [["?", false], ["?", false]]);
  assert(nothing.footer.includes("keeps the result within the group"));
  const closedCount = projectPollCard({ ...p, status: "closed" }, { viewerPeerId: "carol", decisionRecorded: () => false, shown: "count" });
  assert(closedCount.footer.includes("2 votes"));
});

runner.summary();
