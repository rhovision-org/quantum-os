import { createRunner, loadModule, assert, assertEqual } from "./helpers/harness.mjs";

const merge = await loadModule("./src/state/merge.ts");
const viewMod = await loadModule("./src/state/view.ts");
const projection = await loadModule("./src/ui/projection.ts");
const surface = await loadModule("./src/ui/surface.ts");
const runner = createRunner("merge-view-surface.test.mjs");

await runner.test("first-write-wins keeps the first value and reports duplicates as no-ops", async () => {
  const first = merge.firstWriteWins({}, "a", 1);
  assertEqual(first.changed, true);
  const second = merge.firstWriteWins(first.state, "a", 2);
  assertEqual(second.changed, false);
  assertEqual(second.state, { a: 1 });
  const other = merge.firstWriteWins(second.state, "b", 3);
  assertEqual(other.state, { a: 1, b: 3 });
});

await runner.test("last-write-wins uses declared timestamps and deterministic equal-time tie-break", async () => {
  const first = merge.lastWriteWins(undefined, { at: 10, value: "a", tieBreak: "x" });
  assertEqual(first.changed, true);
  const stale = merge.lastWriteWins(first.value, { at: 9, value: "b", tieBreak: "z" }, "x");
  assertEqual(stale.changed, false);
  const newer = merge.lastWriteWins(first.value, { at: 11, value: "c", tieBreak: "a" }, "x");
  assertEqual(newer.changed, true);
  assertEqual(newer.value.value, "c");
  // Equal timestamps resolve the same on both orderings (commutative tie-break by tieBreak max).
  const ab = merge.lastWriteWins({ at: 5, value: "A" }, { at: 5, value: "B", tieBreak: "z" }, "a");
  const ba = merge.lastWriteWins({ at: 5, value: "B" }, { at: 5, value: "A", tieBreak: "a" }, "z");
  assertEqual(ab.value.value, "B");
  assertEqual(ba.value.value, "B");
});

await runner.test("unionSorted is idempotent and order-independent", async () => {
  assertEqual(merge.unionSorted(["b", "a"], ["c", "a"]), ["a", "b", "c"]);
  assertEqual(merge.unionSorted(["c"], ["a", "b"]), merge.unionSorted(["a", "b"], ["c"]));
  assertEqual(merge.unionSorted(["a"], ["a"]), ["a"]);
});

await runner.test("tombstone GC requires the declared no-replay safety boundary", async () => {
  const t = { id: "poll:1", removedAt: 100, reason: "retracted" };
  assertEqual(merge.canGarbageCollectTombstone(t, 150, 120), true);
  assertEqual(merge.canGarbageCollectTombstone(t, 150, 90), false);
  assertEqual(merge.canGarbageCollectTombstone(t, 99, 200), false);
});

await runner.test("view state preserves composition across unrelated updates and commits drafts explicitly", async () => {
  let view = viewMod.createViewState("tab-1", "room-a");
  view = viewMod.updateView(view, {
    composerDraft: "half-typed",
    drafts: { "poll:1:add": "beach" },
    focus: "poll-add-input",
    selection: "line-3",
  });
  const afterUpdate = viewMod.preserveLocal(view, { panel: "settings", selection: "line-4" });
  assertEqual(afterUpdate.composerDraft, "half-typed");
  assertEqual(afterUpdate.drafts, { "poll:1:add": "beach" });
  assertEqual(afterUpdate.focus, "poll-add-input");
  assertEqual(afterUpdate.panel, "settings");

  const committed = viewMod.commitDraft(view, "poll:1:add", "beach");
  assertEqual(committed.drafts, {});
  assertEqual(committed.composerHistory.at(-1), "beach");
  const reset = viewMod.resetForRoom(view, "tab-1", "room-b");
  assertEqual(reset.roomId, "room-b");
  assertEqual(reset.drafts, {});
  assertEqual(reset.composerDraft, "");
});

await runner.test("surface host renders every surface from one captured snapshot", async () => {
  let snapshotReads = 0;
  const snapshot = { version: 1, items: ["a", "b"] };
  const painted = [];
  const host = new surface.SurfaceHost();
  host.register({
    id: "list",
    target: "#list",
    project: (snap) => ({ count: snap.items.length }),
    paint: (model) => painted.push(["list", model.count]),
  });
  host.register({
    id: "detail",
    target: "#detail",
    project: (snap) => ({ first: snap.items[0], count: snap.items.length }),
    paint: (model) => painted.push(["detail", model.first, model.count]),
  });
  host.renderFrom(["list", "detail"], () => { snapshotReads++; return snapshot; }, null);
  assertEqual(snapshotReads, 1);
  assertEqual(painted, [["list", 2], ["detail", "a", 2]]);
  assertEqual(host.painted().length, 2);
  assertEqual(host.ids(), ["list", "detail"]);

  host.clearPaintLog();
  host.renderAll(snapshot, null);
  assertEqual(host.painted().length, 2);

  let threw = false;
  try { host.render(["missing"], snapshot, null); } catch { threw = true; }
  assert(threw, "unregistered surface throws");

  const p = projection.defineProjection("demo", (snap) => snap.version);
  assertEqual(p.project(snapshot, null), 1);
});

runner.summary();
