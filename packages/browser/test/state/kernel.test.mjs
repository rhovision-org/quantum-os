import {
  createRunner, loadModule, assert, assertEqual, makePrng,
} from "./helpers/harness.mjs";

const kernel = await loadModule("./src/state/kernel.ts");
const scope = await loadModule("./src/state/scope.ts");
const { Cell, RoomRuntime } = kernel;
const { RoomRegistry } = scope;

const runner = createRunner("kernel.test.mjs");

await runner.test("a committed transition updates state, version, and emits identified effects", async () => {
  const persisted = [];
  const emitted = [];
  const cell = new Cell({
    initial: { n: 0 },
    decide: (state, event) => event.reject
      ? { state, changed: false, reason: "rejected" }
      : {
          state: { n: state.n + event.by },
          changed: true,
          effects: [{ kind: "persist-note", payload: { n: state.n + event.by } }],
        },
    persist: (state, meta) => { persisted.push([state.n, meta.eventId, meta.version]); },
    effects: (effects, commit) => { emitted.push([effects.map((e) => e.id), commit.version]); },
    idSource: { next: () => "evt-fixed" },
  });

  const commit = cell.dispatch({ by: 3 });
  assertEqual(commit.changed, true);
  assertEqual(commit.version, 1);
  assertEqual(commit.eventId, "evt-fixed");
  assertEqual(cell.state, { n: 3 });
  assertEqual(persisted, [[3, "evt-fixed", 1]]);
  assertEqual(emitted, [[["evt-fixed#0"], 1]]);
  assertEqual(commit.effects[0].id, "evt-fixed#0");

  const rejected = cell.dispatch({ reject: true }, { id: "evt-r" });
  assertEqual(rejected.changed, false);
  assertEqual(rejected.reason, "rejected");
  assertEqual(cell.state, { n: 3 });
  assertEqual(cell.version, 1);
  assertEqual(rejected.effects.length, 0);
});

await runner.test("duplicate event ids are not applied twice; bounded window evicts oldest", async () => {
  let count = 0;
  const cell = new Cell({
    initial: 0,
    decide: (state) => ({ state: state + 1, changed: true }),
    seenCapacity: 2,
  });
  assertEqual(cell.dispatch(undefined, { id: "a" }).changed, true);
  assertEqual(cell.dispatch(undefined, { id: "a" }).duplicate, true);
  assertEqual(cell.state, 1);
  assertEqual(cell.dispatch(undefined, { id: "b" }).changed, true);
  assertEqual(cell.dispatch(undefined, { id: "c" }).changed, true);
  // "a" was evicted; replaying old events outside the declared window relies on merge rules.
  assertEqual(cell.dispatch(undefined, { id: "a" }).changed, true);
  assertEqual(cell.state, 4);
  assertEqual(count, 0);
});

await runner.test("persistence failure rejects the transition and leaves state, version, and effects untouched", async () => {
  let shouldFail = true;
  let sideEffects = 0;
  const cell = new Cell({
    initial: { value: "before" },
    decide: (state) => ({ state: { value: "after" }, changed: true, effects: [{ kind: "notify" }] }),
    persist: () => { if (shouldFail) throw new Error("quota"); },
    effects: () => { sideEffects++; },
  });
  const failed = cell.dispatch(undefined, { id: "e1" });
  assertEqual(failed.changed, false);
  assert(/persist-failed/.test(failed.reason), "reason names persist failure");
  assertEqual(cell.state, { value: "before" });
  assertEqual(cell.version, 0);
  assertEqual(sideEffects, 0);

  shouldFail = false;
  const retried = cell.dispatch(undefined, { id: "e1" });
  assertEqual(retried.changed, true);
  assertEqual(cell.state, { value: "after" });
  assertEqual(cell.version, 1);
  assertEqual(sideEffects, 1);
});

await runner.test("decider exceptions are rejected without mutating state", async () => {
  const cell = new Cell({
    initial: 1,
    decide: (state) => {
      if (state === 1) throw new Error("boom");
      return { state: state + 1, changed: true };
    },
  });
  const result = cell.dispatch(undefined, { id: "boom" });
  assertEqual(result.changed, false);
  assert(/decider-error/.test(result.reason), "reason names decider error");
  assertEqual(cell.state, 1);
});

await runner.test("prng-driven event streams replay identically and have deterministic effect ids", async () => {
  const prng = makePrng(42);
  const events = Array.from({ length: 25 }, (_, i) => ({ id: `event-${i}`, by: prng.int(5) }));
  const makeCell = () => new Cell({
    initial: 0,
    decide: (state, event) => ({
      state: state + event.by,
      changed: event.by !== 0,
      effects: event.by > 0 ? [{ kind: "add", payload: { by: event.by } }] : [],
    }),
  });
  const a = makeCell();
  const b = makeCell();
  const commitsA = events.map((e) => a.dispatch(e));
  const commitsB = events.map((e) => b.dispatch(e));
  assertEqual(a.state, b.state);
  assertEqual(commitsA.map((c) => c.effects.map((e) => e.id)), commitsB.map((c) => c.effects.map((e) => e.id)));
  assertEqual(a.state, events.reduce((sum, e) => sum + e.by, 0));
});

await runner.test("RoomRuntime keeps independent cell versions and captures one snapshot", async () => {
  const registry = new RoomRegistry();
  const ref = registry.ensure("room-a");
  const runtime = new RoomRuntime(ref);
  const a = runtime.register("a", new Cell({ initial: 1, decide: (s, ev) => ({ state: s + ev, changed: true }) }));
  const b = runtime.register("b", new Cell({ initial: "x", decide: (s, ev) => ({ state: s + ev, changed: true }) }));
  a.dispatch(2);
  const snap = runtime.snapshot();
  assertEqual(snap, { a: 3, b: "x" });
  assertEqual(runtime.cellVersion("a"), 1);
  assertEqual(runtime.cellVersion("b"), 0);
  b.dispatch("y");
  assertEqual(runtime.cellVersion("b"), 1);
  assertEqual(runtime.cellVersion("a"), 1);
  assertEqual(snap, { a: 3, b: "x" }, "snapshot does not change after later dispatch");
});

await runner.test("scope incarnations invalidate stale room refs", async () => {
  const registry = new RoomRegistry();
  const first = registry.ensure("r");
  assertEqual(registry.ensure("r"), first);
  assertEqual(registry.isCurrent(first), true);
  const replaced = registry.replace("r");
  assertEqual(replaced.id, "r");
  assert(replaced.incarnation !== first.incarnation, "incarnation changes");
  assertEqual(registry.isCurrent(first), false);
  assertEqual(registry.isCurrent(replaced), true);
  registry.resetAll();
  assertEqual(registry.isCurrent(replaced), false);
});

runner.summary();
