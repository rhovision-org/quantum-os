import {
  createRunner, loadModule, assert, assertEqual, makeClock,
} from "./helpers/harness.mjs";

const jobsMod = await loadModule("./src/state/jobs.ts");
const scopeMod = await loadModule("./src/state/scope.ts");
const { JobCell } = jobsMod;
const { RoomRegistry } = scopeMod;

const runner = createRunner("jobs.test.mjs");

function roomRef(id = "r1") {
  return new RoomRegistry().ensure(id);
}

await runner.test("start/succeed applies one terminal outcome in the captured epoch", async () => {
  const clock = makeClock(100);
  const cell = new JobCell({
    room: roomRef(),
    now: clock.now,
    epoch: () => 3,
    version: () => 7,
    idSource: () => "job-1",
  });
  const started = cell.start({ q: "search" });
  assertEqual(started.jobId, "job-1");
  assertEqual(started.epoch, 3);
  assertEqual(cell.snapshot().status, "running");
  assertEqual(cell.snapshot().request.input, { q: "search" });
  assertEqual(cell.snapshot().request.startedAt, 100);
  assertEqual(cell.succeed("job-1", 3, { answer: 42 }), "applied");
  assertEqual(cell.snapshot().status, "succeeded");
  assertEqual(cell.snapshot().result, { answer: 42 });
  // A second completion is meaningless and recorded as discarded.
  assertEqual(cell.succeed("job-1", 3, { answer: 43 }), "discarded");
  assertEqual(cell.snapshot().discarded, 1);
  assertEqual(cell.snapshot().result, { answer: 42 });
});

await runner.test("epoch, scope version, and room incarnation changes discard late results", async () => {
  const registry = new RoomRegistry();
  let ref = registry.ensure("room-x");
  let epoch = 0;
  let version = 0;
  const cell = new JobCell({
    room: ref,
    epoch: () => epoch,
    version: () => version,
    idSource: () => "job",
  });

  // Epoch advances after start.
  const a = cell.start("a");
  epoch = 1;
  assertEqual(cell.succeed(a.jobId, a.epoch, "late"), "discarded");
  assertEqual(cell.snapshot().status, "running");

  // Cell version advances (unrelated commit) after start.
  const b = cell.start("b");
  version = 5;
  assertEqual(cell.succeed(b.jobId, b.epoch, "stale-cell"), "discarded");

  // Room incarnation changes after start: a fresh JobCell bound to the new ref
  // cannot accept a result carrying the old ref; the stale job cell reports it discarded.
  const oldCell = new JobCell({ room: ref, idSource: () => "old", isScopeCurrent: (r) => registry.isCurrent(r) });
  const oldStart = oldCell.start("old-work");
  const newRef = registry.replace("room-x");
  const newCell = new JobCell({ room: newRef, idSource: () => "new", isScopeCurrent: (r) => registry.isCurrent(r) });
  const newStart = newCell.start("new-work");
  assertEqual(oldCell.succeed(oldStart.jobId, oldStart.epoch, "result"), "discarded", "old ref no longer current");
  assertEqual(newCell.succeed(newStart.jobId, newStart.epoch, "result"), "applied");
});

await runner.test("cancellation aborts the signal, is observable, and ignores late completion", async () => {
  const cancelled = [];
  const cell = new JobCell({
    room: roomRef(),
    idSource: () => "j",
    onCancel: (id, reason) => cancelled.push([id, reason]),
  });
  const started = cell.start("input");
  assertEqual(started.signal.aborted, false);
  assertEqual(cell.cancel(), true);
  assertEqual(started.signal.aborted, true);
  assertEqual(cell.snapshot().status, "cancelled");
  assertEqual(cell.snapshot().reason, "cancelled");
  assertEqual(cancelled, [["j", "cancelled"]]);
  assertEqual(cell.succeed("j", 0, "late"), "discarded");
  assertEqual(cell.snapshot().status, "cancelled");
  assertEqual(cell.cancel(), false);
});

await runner.test("a new request supersedes the previous running one", async () => {
  const cancelled = [];
  let n = 0;
  const cell = new JobCell({
    room: roomRef(),
    idSource: () => `j${++n}`,
    onCancel: (id, reason) => cancelled.push([id, reason]),
  });
  const first = cell.start("first");
  const second = cell.start("second");
  assertEqual(cancelled, [["j1", "superseded"]]);
  assertEqual(first.signal.aborted, true);
  assertEqual(second.signal.aborted, false);
  assertEqual(cell.snapshot().status, "running");
  assertEqual(cell.snapshot().request.input, "second");
  assertEqual(cell.succeed("j1", 0, "late-first"), "discarded");
  assertEqual(cell.succeed("j2", 0, "ok-second"), "applied");
});

await runner.test("failure is a visible terminal state and dispose cancels in-flight work", async () => {
  const cell = new JobCell({ room: roomRef(), idSource: () => "j" });
  const started = cell.start("work");
  assertEqual(cell.fail(started.jobId, started.epoch, new Error("network down")), "applied");
  assertEqual(cell.snapshot().status, "failed");
  assertEqual(cell.snapshot().error, "network down");

  cell.start("again");
  assertEqual(cell.dispose(), true);
  assertEqual(cell.snapshot().status, "cancelled");
  assertEqual(cell.snapshot().reason, "scope-disposed");
  // dispose when idle/terminal is a no-op
  assertEqual(cell.dispose(), false);
});

await runner.test("wrong job id cannot complete a running job", async () => {
  const cell = new JobCell({ room: roomRef(), idSource: () => "real" });
  const started = cell.start("work");
  assertEqual(cell.succeed("other", started.epoch, "x"), "discarded");
  assertEqual(cell.snapshot().status, "running");
});

runner.summary();
