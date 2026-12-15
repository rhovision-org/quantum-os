import {
  createRunner, loadSource, assert, assertEqual, FaultyStorage,
} from "./helpers/harness.mjs";

const mod = await loadSource(`
  export { PollStore } from "./src/state/owners/poll-store.ts";
  export { pollRecordSpec, POLL_RECORD_KIND } from "./src/state/domains/polls.ts";
  export { counterIdSource } from "./src/state/kernel.ts";
`);
const { PollStore, pollRecordSpec, POLL_RECORD_KIND, counterIdSource } = mod;

const runner = createRunner("poll-store.test.mjs");

const openEvent = (overrides = {}) => ({
  type: "open", source: "local", id: "p1", question: "Lunch?", method: "approval",
  options: [{ id: "o1", text: "Park", by: "Alice", at: 1 }],
  creator: "alice", creatorLabel: "Alice", createdAt: 10,
  ...overrides,
});

await runner.test("constructs empty, persists versioned records, and emits effects with event context", async () => {
  const storage = new FaultyStorage();
  const effects = [];
  const store = new PollStore({
    roomId: "room-1",
    storage,
    idSource: counterIdSource("poll-evt"),
    onEffects: (fx, commit, event) => effects.push({ ids: fx.map((e) => e.id), kinds: fx.map((e) => e.kind), event: event.type, version: commit.version }),
  });
  assertEqual(store.loadStatus, "empty");
  assertEqual(store.size, 0);

  const commit = store.dispatch(openEvent());
  assertEqual(commit.changed, true);
  assertEqual(commit.eventId, "poll-evt-1");
  assertEqual(store.size, 1);
  assertEqual(store.get("p1").question, "Lunch?");
  assertEqual(effects.length, 1);
  assertEqual(effects[0].kinds, ["broadcast", "card-added", "repaint"]);
  assertEqual(effects[0].ids, ["poll-evt-1#0", "poll-evt-1#1", "poll-evt-1#2"]);
  assertEqual(effects[0].event, "open");

  const stored = JSON.parse(storage.getItem("qos-polls-room-1"));
  assertEqual(stored.v, 1);
  assertEqual(stored.kind, POLL_RECORD_KIND);
  assertEqual(stored.data.polls.p1.question, "Lunch?");
});

await runner.test("duplicate event ids through the store are reported and not re-applied", async () => {
  const storage = new FaultyStorage();
  const store = new PollStore({ roomId: "r", storage, idSource: counterIdSource("e") });
  const first = store.dispatch(openEvent(), { id: "same" });
  assertEqual(first.changed, true);
  const second = store.dispatch(openEvent({ id: "p2", question: "Other?" }), { id: "same" });
  assertEqual(second.changed, false);
  assertEqual(second.duplicate, true);
  assertEqual(store.size, 1);
});

await runner.test("persistence failure rejects the transition, leaves state, and allows retry", async () => {
  const storage = new FaultyStorage();
  const effects = [];
  const store = new PollStore({ roomId: "r", storage, onEffects: (fx) => effects.push(fx) });
  storage.failSet = true;
  const failed = store.dispatch(openEvent(), { id: "e1" });
  assertEqual(failed.changed, false);
  assert(/persist-failed/.test(failed.reason));
  assertEqual(store.size, 0);
  assertEqual(effects.length, 0);
  assertEqual(storage.getItem("qos-polls-r"), null);

  storage.failSet = false;
  const retried = store.dispatch(openEvent(), { id: "e1" });
  assertEqual(retried.changed, true);
  assertEqual(store.size, 1);
  assertEqual(effects.length, 1);
});

await runner.test("quota failure mid-stream rolls back only the rejected transition", async () => {
  const storage = new FaultyStorage();
  const store = new PollStore({ roomId: "r", storage });
  store.dispatch(openEvent(), { id: "e1" });
  const before = JSON.stringify(store.state);
  storage.failSet = true;
  const failed = store.dispatch({
    type: "option", source: "local", pollId: "p1", opt: { id: "o2", text: "Beach", by: "Alice", at: 2 },
  }, { id: "e2" });
  assertEqual(failed.changed, false);
  assertEqual(JSON.stringify(store.state), before);
  storage.failSet = false;
  const retried = store.dispatch({
    type: "option", source: "local", pollId: "p1", opt: { id: "o2", text: "Beach", by: "Alice", at: 2 },
  }, { id: "e2" });
  assertEqual(retried.changed, true);
  assertEqual(store.get("p1").options.length, 2);
});

await runner.test("loads and migrates legacy plain-map records, rewriting at the new version", async () => {
  const legacy = {
    p1: {
      id: "p1", question: "Old?", method: "ranked", creator: "alice", creatorLabel: "Alice",
      createdAt: 1, status: "open", options: [{ id: "a", text: "A", by: "Alice", at: 1 }], ballots: {},
    },
  };
  const storage = new FaultyStorage({ "qos-polls-room-x": JSON.stringify(legacy) });
  const store = new PollStore({ roomId: "room-x", storage });
  assertEqual(store.loadStatus, "ok");
  assertEqual(store.migratedFrom, 0);
  assertEqual(store.get("p1").question, "Old?");
  assertEqual(JSON.parse(storage.getItem("qos-polls-room-x")).v, 1);
});

await runner.test("corrupt records are quarantined and a fresh record can be written", async () => {
  const storage = new FaultyStorage({ "qos-polls-r": "{bad" });
  const store = new PollStore({ roomId: "r", storage });
  assertEqual(store.loadStatus, "quarantined");
  assertEqual(store.size, 0);
  assert(storage.getItem("qos-polls-r:quarantine") !== null, "quarantine written");
  assertEqual(store.writable, true);
  const commit = store.dispatch(openEvent());
  assertEqual(commit.changed, true);
  assert(JSON.parse(storage.getItem("qos-polls-r")).v === 1, "fresh record written");
});

await runner.test("a newer-version record is preserved and the store refuses writes", async () => {
  const newer = JSON.stringify({ v: 99, kind: POLL_RECORD_KIND, data: { future: true } });
  const storage = new FaultyStorage({ "qos-polls-r": newer });
  const store = new PollStore({ roomId: "r", storage });
  assertEqual(store.loadStatus, "newer");
  assertEqual(store.writable, false);
  const commit = store.dispatch(openEvent());
  assertEqual(commit.changed, false);
  assert(/persist-failed/.test(commit.reason));
  assertEqual(storage.getItem("qos-polls-r"), newer);
});

await runner.test("unavailable storage is visible and refuses authoritative writes", async () => {
  const storage = new FaultyStorage();
  storage.failGet = true;
  const store = new PollStore({ roomId: "r", storage });
  assertEqual(store.loadStatus, "unavailable");
  assertEqual(store.writable, false);
  const commit = store.dispatch(openEvent());
  assertEqual(commit.changed, false);
  assert(/persist-failed/.test(commit.reason));
});

await runner.test("per-room stores are isolated", async () => {
  const a = new FaultyStorage();
  const b = new FaultyStorage();
  const storeA = new PollStore({ roomId: "a", storage: a });
  const storeB = new PollStore({ roomId: "b", storage: b });
  storeA.dispatch(openEvent({ id: "pa" }), { id: "a1" });
  assertEqual(storeA.has("pa"), true);
  assertEqual(storeB.size, 0);
  storeB.dispatch(openEvent({ id: "pb", question: "B?" }), { id: "b1" });
  assertEqual(storeA.has("pb"), false);
  assertEqual(storeB.has("pb"), true);
});

await runner.test("poll record spec declares version, atomic unit, and key", async () => {
  const spec = pollRecordSpec("r");
  assertEqual(spec.version, 1);
  assertEqual(spec.key, "qos-polls-r");
  assert(spec.atomicUnit.includes("polls"), "atomic unit declared");
  assert(typeof spec.migrations[0] === "function", "legacy migration present");
});

runner.summary();
