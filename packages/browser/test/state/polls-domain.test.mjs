import {
  createRunner, loadModule, assert, assertEqual, makePrng, permutations, FaultyStorage,
} from "./helpers/harness.mjs";

const domain = await loadModule("./src/state/domains/polls.ts");
const records = await loadModule("./src/state/persist/records.ts");
const backends = await loadModule("./src/state/persist/backends.ts");
const { decidePoll, emptyPollState, pollRecordSpec, isPollDomainState, migrateLegacyPollState, coercePollOption } = domain;
const { loadRecord } = records;
const { memoryStorage } = backends;

const runner = createRunner("polls-domain.test.mjs");

const opt = (id, text = id, at = 0) => ({ id, text, by: "A", at });
const open = (overrides = {}) => ({
  type: "open", source: "remote", id: "p1", question: "Lunch?",
  method: "approval", options: [], creator: "alice", creatorLabel: "Alice", createdAt: 10,
  ...overrides,
});

function applyAll(events, initial = emptyPollState()) {
  let state = initial;
  for (const event of events) {
    const d = decidePoll(state, event);
    state = d.state;
  }
  return state;
}

await runner.test("open creates a poll, canonicalizes options, and is idempotent by id", async () => {
  const d = decidePoll(emptyPollState(), open({
    options: [opt("b", "Beach", 2), opt("a", "Park", 1), opt("a", "park", 3), { bad: true }],
  }));
  assertEqual(d.changed, true);
  const poll = d.state.polls.p1;
  assertEqual(poll.question, "Lunch?");
  assertEqual(poll.status, "open");
  assertEqual(poll.method, "approval");
  // duplicate content id keeps canonical earliest at and deterministic text
  assertEqual(poll.options.map((o) => [o.id, o.text, o.at]), [["a", "Park", 1], ["b", "Beach", 2]]);
  assertEqual(poll.ballots, {});
  assertEqual(poll.ballotSeqs, undefined);

  const again = decidePoll(d.state, open({ question: "Different?" }));
  assertEqual(again.changed, false);
  assertEqual(again.state.polls.p1.question, "Lunch?");
});

await runner.test("local open emits broadcast/card/repaint effects; remote open only card/repaint", async () => {
  const local = decidePoll(emptyPollState(), open({ source: "local", options: [opt("a", "Park", 1)] }));
  const kinds = local.effects.map((e) => e.kind);
  assertEqual(kinds, ["broadcast", "card-added", "repaint"]);
  assertEqual(local.effects[0].payload.kind, "poll-open");
  assertEqual(local.effects[0].payload.options.map((o) => o.id), ["a"]);

  const remote = decidePoll(emptyPollState(), open({ source: "remote", options: [opt("a", "Park", 1)] }));
  assertEqual(remote.effects.map((e) => e.kind), ["card-added", "repaint"]);
});

await runner.test("noop/rejected decisions leave the input state untouched", async () => {
  const initial = decidePoll(emptyPollState(), open()).state;
  const before = JSON.stringify(initial);
  const rejected = decidePoll(initial, { type: "lock", source: "remote", pollId: "p1", actor: "mallory" });
  assertEqual(rejected.changed, false);
  assertEqual(rejected.reason, "only creator can lock");
  assertEqual(rejected.state, initial);
  const dupOption = decidePoll(initial, { type: "option", source: "remote", pollId: "p1", opt: opt("x") });
  assertEqual(dupOption.changed, true);
  // The input object was not mutated by the changed transition.
  assertEqual(JSON.stringify(initial), before);
  quiet(decidePoll(dupOption.state, { type: "option", source: "remote", pollId: "p1", opt: opt("x") }));
});

function quiet(decision) {
  assertEqual(decision.changed, false);
}

await runner.test("options merge idempotently, respect lock/close, and buffer before poll-open", async () => {
  let state = emptyPollState();
  const buffered = decidePoll(state, { type: "option", source: "remote", pollId: "p1", opt: opt("o1", "Park", 5) });
  assertEqual(buffered.changed, true);
  assertEqual(buffered.outcome.buffered, true);
  assertEqual(buffered.state.pendingOptions.p1.length, 1);
  state = buffered.state;
  const duplicate = decidePoll(state, { type: "option", source: "remote", pollId: "p1", opt: opt("o1", "Park", 5) });
  assertEqual(duplicate.changed, false);
  // Opening flushes the pending option.
  const opened = decidePoll(state, open());
  assertEqual(opened.state.polls.p1.options.map((o) => o.id), ["o1"]);
  assertEqual(opened.state.pendingOptions, {});
  state = opened.state;

  const added = decidePoll(state, { type: "option", source: "local", pollId: "p1", opt: opt("o2", "Beach", 6) });
  assertEqual(added.changed, true);
  assertEqual(added.effects.map((e) => e.kind), ["broadcast", "repaint"]);
  assertEqual(added.effects[0].payload.kind, "poll-option");
  state = added.state;
  const locked = decidePoll(state, { type: "lock", source: "remote", pollId: "p1", actor: "alice" });
  assertEqual(locked.changed, true);
  state = locked.state;
  const afterLock = decidePoll(state, { type: "option", source: "remote", pollId: "p1", opt: opt("o3") });
  assertEqual(afterLock.changed, false);
  assertEqual(afterLock.reason, "nominations closed");
});

await runner.test("ballots order by sequence metadata, reject stale/same-seq conflicts, and buffer before open", async () => {
  let state = emptyPollState();
  const pending1 = decidePoll(state, { type: "ballot", source: "remote", pollId: "p1", peer: "bob", choices: ["o1"], seq: 2 });
  const pending2 = decidePoll(pending1.state, { type: "ballot", source: "remote", pollId: "p1", peer: "bob", choices: ["o2"], seq: 5 });
  assertEqual(pending2.state.pendingBallots.p1.length, 1);
  const older = decidePoll(pending2.state, { type: "ballot", source: "remote", pollId: "p1", peer: "bob", choices: ["o1"], seq: 4 });
  assertEqual(older.changed, false);
  state = decidePoll(pending2.state, open({ options: [opt("o1", "Park", 1), opt("o2", "Beach", 2)] })).state;
  assertEqual(state.polls.p1.ballots.bob, ["o2"]);
  assertEqual(state.polls.p1.ballotSeqs.bob, 5);

  const sameSeqConflict = decidePoll(state, { type: "ballot", source: "remote", pollId: "p1", peer: "bob", choices: ["o1"], seq: 5 });
  assertEqual(sameSeqConflict.changed, false);
  assertEqual(sameSeqConflict.reason, "conflicting ballot at same sequence");
  const sameSeqSame = decidePoll(state, { type: "ballot", source: "remote", pollId: "p1", peer: "bob", choices: ["o2"], seq: 5 });
  assertEqual(sameSeqSame.changed, false);
  const stale = decidePoll(state, { type: "ballot", source: "remote", pollId: "p1", peer: "bob", choices: ["o1"], seq: 3 });
  assertEqual(stale.changed, false);
  assertEqual(stale.reason, "stale ballot");
  const newer = decidePoll(state, { type: "ballot", source: "remote", pollId: "p1", peer: "bob", choices: ["o1"], seq: 6 });
  assertEqual(newer.changed, true);
  assertEqual(newer.state.polls.p1.ballots.bob, ["o1"]);
  assertEqual(newer.state.polls.p1.ballotSeqs.bob, 6);
  const proto = decidePoll(newer.state, { type: "ballot", source: "remote", pollId: "p1", peer: "__proto__", choices: ["o1"], seq: 1 });
  assertEqual(proto.changed, false);
});

await runner.test("local ballot emits broadcast with admission metadata", async () => {
  const state = decidePoll(emptyPollState(), open({ options: [opt("o1")] })).state;
  const admission = "a".repeat(128);
  const d = decidePoll(state, {
    type: "ballot", source: "local", pollId: "p1", peer: "bob", choices: ["o1"], admission, seq: 1,
  });
  assertEqual(d.changed, true);
  assertEqual(d.state.polls.p1.ballotAdmissions.bob, admission);
  assertEqual(d.effects[0].kind, "broadcast");
  assertEqual(d.effects[0].payload, { kind: "poll-ballot", pollId: "p1", choices: ["o1"], admission });
});

await runner.test("a close keeps when it happened, live, stored and for a later joiner", () => {
  let state = decidePoll(emptyPollState(), open()).state;
  const closed = decidePoll(state, { type: "close", source: "local", pollId: "p1", actor: "alice", closedAt: 5000 });
  assertEqual([closed.state.polls.p1.closedAt, closed.effects[0].payload.closedAt], [5000, 5000]);
  assert(isPollDomainState(JSON.parse(JSON.stringify(closed.state))));
  const joined = decidePoll(emptyPollState(), { type: "sync", source: "sync", raw: closed.state.polls.p1 });
  assertEqual(joined.state.polls.p1.closedAt, 5000);
  const caughtUp = decidePoll(state, { type: "sync", source: "sync", raw: closed.state.polls.p1 });
  assertEqual(caughtUp.state.polls.p1.closedAt, 5000);
  const odd = decidePoll(state, { type: "close", source: "remote", pollId: "p1", actor: "alice", closedAt: -1 });
  assertEqual([odd.state.polls.p1.status, odd.state.polls.p1.closedAt], ["closed", undefined]);
});

await runner.test("a group vote's record keeps how it was counted, with its weights (#484)", async () => {
  let state = decidePoll(emptyPollState(), open({ options: [opt("o1", "Park", 1)] })).state;
  state = decidePoll(state, { type: "ballot", source: "remote", pollId: "p1", peer: "a", choices: ["o1"], seq: 1 }).state;
  const closed = decidePoll(state, { type: "close", source: "local", pollId: "p1", actor: "alice",
    groupWeights: { a: 2 }, countedBy: "assigned" });
  assertEqual(closed.state.polls.p1.countedBy, "assigned");
  assertEqual(closed.effects[0].payload, { kind: "poll-close", pollId: "p1", groupWeights: { a: 2 }, countedBy: "assigned" });
  const bogus = decidePoll(state, { type: "close", source: "remote", pollId: "p1", actor: "alice", groupWeights: { a: 1 }, countedBy: "loudest" });
  assertEqual(bogus.state.polls.p1.countedBy, undefined, "an unknown method is not recorded");
  const plain = decidePoll(state, { type: "close", source: "remote", pollId: "p1", actor: "alice", countedBy: "trust" });
  assertEqual(plain.state.polls.p1.countedBy, undefined, "not a group vote (no weights): nothing to record");
});

await runner.test("close is creator-only, computes approval/ranked results, and closes the ballot gate", async () => {
  let state = decidePoll(emptyPollState(), open({ options: [opt("o1", "Park", 1), opt("o2", "Beach", 2)] })).state;
  state = decidePoll(state, { type: "ballot", source: "remote", pollId: "p1", peer: "a", choices: ["o1"], seq: 1 }).state;
  state = decidePoll(state, { type: "ballot", source: "remote", pollId: "p1", peer: "b", choices: ["o1", "o2"], seq: 1 }).state;
  const refused = decidePoll(state, { type: "close", source: "remote", pollId: "p1", actor: "mallory" });
  assertEqual(refused.changed, false);
  assertEqual(refused.reason, "only creator can close");

  const closed = decidePoll(state, { type: "close", source: "local", pollId: "p1", actor: "alice" });
  assertEqual(closed.changed, true);
  assertEqual(closed.effects.map((e) => e.kind), ["broadcast", "repaint", "closed-message"]);
  const poll = closed.state.polls.p1;
  assertEqual(poll.status, "closed");
  assertEqual(poll.result.method, "approval");
  assertEqual(poll.result.winners, ["o1"]);
  assertEqual(poll.result.totalBallots, 2);
  const again = decidePoll(closed.state, { type: "close", source: "local", pollId: "p1", actor: "alice" });
  assertEqual(again.changed, false);
  assertEqual(again.reason, "already closed");
  const lateBallot = decidePoll(closed.state, { type: "ballot", source: "remote", pollId: "p1", peer: "c", choices: ["o2"], seq: 1 });
  assertEqual(lateBallot.changed, false);
  assertEqual(lateBallot.reason, "poll closed");

  let ranked = decidePoll(emptyPollState(), open({
    id: "r1", method: "ranked", options: [opt("a", "A", 1), opt("b", "B", 2), opt("c", "C", 3)],
  })).state;
  ranked = decidePoll(ranked, { type: "ballot", source: "remote", pollId: "r1", peer: "x", choices: ["a", "b", "c"], seq: 1 }).state;
  ranked = decidePoll(ranked, { type: "ballot", source: "remote", pollId: "r1", peer: "y", choices: ["b", "a"], seq: 1 }).state;
  ranked = decidePoll(ranked, { type: "ballot", source: "remote", pollId: "r1", peer: "z", choices: ["c", "b"], seq: 1 }).state;
  const closedRanked = decidePoll(ranked, { type: "close", source: "local", pollId: "r1", actor: "alice" });
  assertEqual(closedRanked.state.polls.r1.result.method, "ranked");
  assert(closedRanked.state.polls.r1.result.rounds.length >= 2, "IRV rounds recorded");
  assertEqual(closedRanked.state.polls.r1.result.winners, ["b"]);
});

await runner.test("sync merge adds, updates, closes, and preserves the declared merge rules", async () => {
  const rawNew = {
    id: "s1", question: "Sync?", method: "approval", creator: "alice", creatorLabel: "Alice", createdAt: 5,
    status: "closed", options: [opt("o2", "Beach", 2), opt("o1", "Park", 1)],
    ballots: { bob: ["o1"], carol: ["o2", "o1"] },
    groupWeights: { bob: 1, carol: 2 },
  };
  const added = decidePoll(emptyPollState(), { type: "sync", source: "sync", raw: rawNew });
  assertEqual(added.changed, true);
  assertEqual(added.outcome.status, "added");
  assertEqual(added.state.polls.s1.status, "closed");
  assertEqual(added.state.polls.s1.result.totalBallots, 3);
  assertEqual(added.state.polls.s1.options.map((o) => o.id), ["o1", "o2"]);
  const kinds = added.effects.map((e) => e.kind);
  assertEqual(kinds, ["card-added", "repaint", "closed-message"]);

  const updateRaw = {
    id: "s1", question: "Sync?", method: "approval", creator: "alice", creatorLabel: "Alice", createdAt: 5,
    status: "open", nominationsLocked: true,
    options: [opt("o3", "Museum", 3)],
    ballots: { bob: ["o3"], dave: ["o1"] },
  };
  const updated = decidePoll(added.state, { type: "sync", source: "sync", raw: updateRaw });
  assertEqual(updated.changed, true);
  assertEqual(updated.outcome.status, "updated");
  const poll = updated.state.polls.s1;
  // union option; existing peer's live ballot retained; new peer's ballot adopted; lock OR'd
  assertEqual(poll.options.map((o) => o.id), ["o1", "o2", "o3"]);
  assertEqual(poll.ballots.bob, ["o1"]);
  assertEqual(poll.ballots.dave, ["o1"]);
  assertEqual(poll.nominationsLocked, true);

  const none = decidePoll(updated.state, { type: "sync", source: "sync", raw: updateRaw });
  assertEqual(none.changed, false);
  assertEqual(none.outcome.status, "none");
});

await runner.test("a poll first heard of by sync keeps ballots that carry a sequence number", async () => {
  const { state } = decidePoll(emptyPollState(), { type: "sync", source: "sync", raw: {
    id: "s2", question: "Seq?", method: "approval", creator: "alice", creatorLabel: "Alice", createdAt: 5, status: "closed",
    options: [opt("o1")], ballots: { bob: ["o1"] }, ballotSeqs: { bob: 6 }, groupWeights: { bob: 1 },
  } });
  assertEqual(state.polls.s2.ballots.bob, ["o1"]);
  assertEqual(state.polls.s2.ballotSeqs.bob, 6);
  assertEqual(state.polls.s2.result.winners, ["o1"]);
});

await runner.test("sync closure uses supplied fallback weights when the sender sent none", async () => {
  const initial = decidePoll(emptyPollState(), open({ id: "g1" })).state;
  const closed = decidePoll(initial, {
    type: "sync", source: "sync", fallbackWeights: { alice: 2 },
    raw: { id: "g1", question: "Lunch?", method: "approval", creator: "alice", creatorLabel: "Alice", createdAt: 10, status: "closed", options: [opt("o1")], ballots: { alice: ["o1"] } },
  });
  assertEqual(closed.state.polls.g1.groupWeights, { alice: 2 });
  assertEqual(closed.state.polls.g1.result.totalBallots, 2);
});

await runner.test("remove deletes the poll and its reorder buffers", async () => {
  let state = decidePoll(emptyPollState(), open({ id: "p1" })).state;
  state = decidePoll(state, { type: "option", source: "remote", pollId: "p2", opt: opt("x") }).state;
  assertEqual(Object.keys(state.pendingOptions), ["p2"]);
  const removed = decidePoll(state, { type: "remove", source: "local", pollId: "p1" });
  assertEqual(removed.changed, true);
  assertEqual(removed.state.polls.p1, undefined);
  const missing = decidePoll(removed.state, { type: "remove", source: "local", pollId: "nope" });
  assertEqual(missing.changed, false);
});

await runner.test("option and ballot events converge under permutations and duplicate delivery", async () => {
  const opened = decidePoll(emptyPollState(), open({
    options: [opt("o1", "Park", 1), opt("o2", "Beach", 2)],
  })).state;
  const middle = [
    { type: "option", source: "remote", pollId: "p1", opt: opt("o3", "Museum", 3) },
    { type: "option", source: "remote", pollId: "p1", opt: opt("o1", "Park", 1) }, // duplicate
    { type: "ballot", source: "remote", pollId: "p1", peer: "bob", choices: ["o1"], seq: 1 },
    { type: "ballot", source: "remote", pollId: "p1", peer: "bob", choices: ["o2"], seq: 2 },
    { type: "ballot", source: "remote", pollId: "p1", peer: "carol", choices: ["o1", "o2"], seq: 1 },
    { type: "ballot", source: "remote", pollId: "p1", peer: "dave", choices: ["o2"], seq: 1 },
  ];
  const lock = { type: "lock", source: "remote", pollId: "p1", actor: "alice" };
  const close = { type: "close", source: "remote", pollId: "p1", actor: "alice" };
  const baseline = applyAll([open({ options: [opt("o1", "Park", 1), opt("o2", "Beach", 2)] }), ...middle, lock, close]);
  const baselineJson = JSON.stringify(baseline);
  const perms = permutations(middle);
  assert(perms.length === 720, "expected 6! permutations");
  const prng = makePrng(7);
  // Check a seeded sample plus duplicated delivery rather than all 720 in the fast suite.
  for (let i = 0; i < 60; i++) {
    const order = i < 10 ? perms[i] : prng.shuffle(middle);
    const withDuplicates = [...order, ...prng.shuffle(order).slice(0, 2)];
    const result = applyAll([open({ options: [opt("o1", "Park", 1), opt("o2", "Beach", 2)] }), ...withDuplicates, lock, close]);
    assertEqual(JSON.stringify(result), baselineJson, `permutation ${i}`);
  }
});

await runner.test("legacy plain map migrates to domain state and malformed legacy records fail", async () => {
  const legacy = {
    p1: {
      id: "p1", question: "Lunch?", method: "approval", creator: "alice", creatorLabel: "Alice",
      createdAt: 10, status: "closed", options: [opt("o1", "Park", 1), opt("o2", "Beach", 2)],
      ballots: { bob: ["o1"], carol: ["o2"] }, result: { stale: true },
    },
  };
  const migrated = migrateLegacyPollState(legacy);
  assert(isPollDomainState(migrated), "migrated state validates");
  assertEqual(migrated.polls.p1.options.map((o) => o.id), ["o1", "o2"]);
  assertEqual(migrated.polls.p1.result.winners, ["o1", "o2"]);
  assertEqual(migrated.pendingOptions, {});

  const storage = memoryStorage({ "qos-polls-r": JSON.stringify(legacy) });
  const loaded = loadRecord(storage, pollRecordSpec("r"));
  assertEqual(loaded.status, "ok");
  assertEqual(loaded.migratedFrom, 0);
  assertEqual(JSON.parse(storage.getItem("qos-polls-r")).v, 1);

  const corrupt = memoryStorage({ "qos-polls-r": JSON.stringify({ p1: 5 }) });
  const bad = loadRecord(corrupt, pollRecordSpec("r"));
  assertEqual(bad.status, "quarantined");

  // Validation rejects a poll whose map key disagrees with its id.
  const mismatch = { polls: { p1: { ...migrated.polls.p1, id: "other" } }, pendingOptions: {}, pendingBallots: {} };
  assertEqual(isPollDomainState(mismatch), false);
  assertEqual(isPollDomainState(migrated), true);
});

await runner.test("coercePollOption sanitizes untrusted option shapes deterministically", async () => {
  assertEqual(coercePollOption({ text: "  Park  " }), { id: coercePollOption({ text: "Park" }).id, text: "Park", by: "?", at: 0 });
  assertEqual(coercePollOption({ nope: 1 }), null);
  assertEqual(coercePollOption([]), null);
});

await runner.test("hide-until-voted is fixed at open and survives broadcast, sync and storage (#484)", () => {
  const opened = decidePoll(emptyPollState(), { type: "open", source: "local", id: "b1", question: "Q?",
    method: "approval", options: [], creator: "alice", creatorLabel: "Alice", createdAt: 1, hideUntilVoted: true });
  assertEqual(opened.state.polls.b1.hideUntilVoted, true);
  assertEqual(opened.effects.find((e) => e.kind === "broadcast").payload.hideUntilVoted, true);
  const synced = decidePoll(emptyPollState(), { type: "sync", source: "sync", raw: { ...opened.state.polls.b1 } });
  assertEqual(synced.state.polls.b1.hideUntilVoted, true);
  assert(domain.isPollDomainState(opened.state));
  const plain = decidePoll(emptyPollState(), { type: "open", source: "local", id: "b2", question: "Q?",
    method: "approval", options: [], creator: "alice", creatorLabel: "Alice", createdAt: 1 });
  assertEqual("hideUntilVoted" in plain.state.polls.b2, false);
});

runner.summary();
