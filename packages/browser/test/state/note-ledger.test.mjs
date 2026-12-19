import {
  createRunner, loadModule, assert, assertEqual, assertThrows, FaultyStorage,
} from "./helpers/harness.mjs";

const ledger = await loadModule("./src/state/persist/note-ledger.ts");
const records = await loadModule("./src/state/persist/records.ts");
const { loadNoteLedger, saveNoteLedger, noteLedgerRecordSpec, legacyNoteKeys, emptyNoteLedgerState,
        isNoteLedgerState, releaseOrphanLocks, NOTE_LEDGER_KIND } = ledger;
const { loadRecord } = records;

const runner = createRunner("note-ledger.test.mjs");

function sampleState() {
  return {
    currencies: { USD: "cap:note-USD:01010101" },
    notes: { "cap:note-USD:01010101": { token: "cap:note-USD:01010101", currency: "USD", denomination: 5, receivedFrom: "alice" } },
    receipts: { "cap:receipt-USD:020202": { token: "cap:receipt-USD:020202", currency: "USD", denomination: 5, issuer: "alice" } },
    redemptions: { "cap:note-USD:01010101": { token: "cap:note-USD:01010101", currency: "USD", denomination: 5, redeemer: "bob", at: 42 } },
    knownCurrencies: { "cap:note-USD:01010101": { currency: "USD", token: "cap:note-USD:01010101", issuer: "alice" } },
    seriesTerms: { "USD~a1b2c3d4": { seriesKey: "USD~a1b2c3d4", baseCurrency: "USD", termsHash: "a1b2c3d4", terms: "pay on delivery", issuer: "alice" } },
    acceptedTerms: { "USD~a1b2c3d4": { termsHash: "a1b2c3d4", at: 10 } },
    lockedNotes: {},
  };
}

await runner.test("save/load round-trips one versioned ledger record", async () => {
  const storage = new FaultyStorage();
  const state = sampleState();
  saveNoteLedger(storage, "room-1", state);
  const stored = JSON.parse(storage.getItem("qos-note-ledger-room-1"));
  assertEqual(stored.v, 1);
  assertEqual(stored.kind, NOTE_LEDGER_KIND);
  const loaded = loadNoteLedger(storage, "room-1");
  assertEqual(loaded.status, "ok");
  assertEqual(loaded.state, state);
  assertEqual(loaded.releasedLocks, 0);
});

await runner.test("legacy eight-key layout migrates atomically, verifies, and removes source keys", async () => {
  const keys = legacyNoteKeys("r");
  const state = sampleState();
  state.lockedNotes = {
    "cap:note-USD:locked": { token: "cap:note-USD:locked", currency: "USD", denomination: 9, proposalId: "p1", lockedAt: 100 },
  };
  const legacy = {
    [keys.currencies]: JSON.stringify(state.currencies),
    [keys.notes]: JSON.stringify(state.notes),
    [keys.receipts]: JSON.stringify(state.receipts),
    [keys.redemptions]: JSON.stringify(state.redemptions),
    [keys.knownCurrencies]: JSON.stringify(state.knownCurrencies),
    [keys.seriesTerms]: JSON.stringify(state.seriesTerms),
    [keys.acceptedTerms]: JSON.stringify(state.acceptedTerms),
    [keys.lockedNotes]: JSON.stringify(state.lockedNotes),
  };
  const storage = new FaultyStorage(legacy);
  const loaded = loadNoteLedger(storage, "r");
  assertEqual(loaded.status, "ok");
  assertEqual(loaded.migratedFromLegacy, true);
  // Locked orphan is released back to the wallet.
  assertEqual(loaded.releasedLocks, 1);
  assertEqual(loaded.state.lockedNotes, {});
  assertEqual(loaded.state.notes["cap:note-USD:locked"].denomination, 9);
  assertEqual(loaded.state.notes["cap:note-USD:01010101"].denomination, 5);
  // New record exists and legacy keys are removed.
  const stored = JSON.parse(storage.getItem("qos-note-ledger-r"));
  assertEqual(stored.v, 1);
  for (const key of Object.values(keys)) {
    assertEqual(storage.getItem(key), null, `legacy ${key} removed`);
  }
  // A second load reads the ledger directly.
  const again = loadNoteLedger(storage, "r");
  assertEqual(again.status, "ok");
  assertEqual(again.migratedFromLegacy, undefined);
  assertEqual(again.releasedLocks, 0);
});

await runner.test("corrupt legacy value is quarantined while valid collections still migrate", async () => {
  const keys = legacyNoteKeys("r");
  const state = sampleState();
  const storage = new FaultyStorage({
    [keys.currencies]: JSON.stringify(state.currencies),
    [keys.notes]: "{not json",
    [keys.receipts]: JSON.stringify({ bad: { token: "x" } }),
  });
  const loaded = loadNoteLedger(storage, "r");
  assertEqual(loaded.status, "ok");
  assertEqual(loaded.migratedFromLegacy, true);
  assertEqual(loaded.state.currencies, state.currencies);
  assertEqual(loaded.state.notes, {});
  assertEqual(loaded.state.receipts, {});
  assertEqual(loaded.quarantinedKeys.length, 2);
  assert(storage.getItem(`${keys.notes}:quarantine`) !== null, "corrupt notes value preserved");
  assert(storage.getItem(`${keys.receipts}:quarantine`) !== null, "malformed receipts value preserved");
});

await runner.test("failed migration write keeps legacy keys intact", async () => {
  const keys = legacyNoteKeys("r");
  const state = sampleState();
  const storage = new FaultyStorage({
    [keys.currencies]: JSON.stringify(state.currencies),
    [keys.notes]: JSON.stringify(state.notes),
  });
  storage.failSet = true;
  const loaded = loadNoteLedger(storage, "r");
  assertEqual(loaded.status, "ok");
  assertEqual(loaded.migratedFromLegacy, false);
  assertEqual(loaded.state.notes, state.notes);
  // Legacy source keys survived because the new record was not written.
  assertEqual(JSON.parse(storage.getItem(keys.notes)).constructor, Object);
  assertEqual(storage.getItem("qos-note-ledger-r"), null);
});

await runner.test("legacy lock entry is released even without other collections", async () => {
  const keys = legacyNoteKeys("r");
  const storage = new FaultyStorage({
    [keys.lockedNotes]: JSON.stringify({
      t1: { token: "t1", currency: "USD", denomination: 3, proposalId: "p", lockedAt: 1 },
    }),
  });
  const loaded = loadNoteLedger(storage, "r");
  assertEqual(loaded.status, "ok");
  assertEqual(loaded.releasedLocks, 1);
  assertEqual(loaded.state.notes.t1.denomination, 3);
});

await runner.test("quota failure on save is atomic: previous ledger remains intact", async () => {
  const storage = new FaultyStorage();
  const first = sampleState();
  saveNoteLedger(storage, "r", first);
  const before = storage.getItem("qos-note-ledger-r");
  const changed = sampleState();
  changed.notes["cap:note-USD:01010101"].denomination = 999;
  storage.failSet = true;
  assertThrows(() => saveNoteLedger(storage, "r", changed), /quota exceeded/, "quota throws");
  assertEqual(storage.getItem("qos-note-ledger-r"), before);
  storage.failSet = false;
  assertEqual(loadNoteLedger(storage, "r").state.notes["cap:note-USD:01010101"].denomination, 5);
});

await runner.test("corrupt ledger quarantines; newer ledger is preserved read-only", async () => {
  const corrupt = new FaultyStorage({ "qos-note-ledger-r": "{bad" });
  const q = loadNoteLedger(corrupt, "r");
  assertEqual(q.status, "quarantined");
  assertEqual(q.state, emptyNoteLedgerState());
  assert(corrupt.getItem("qos-note-ledger-r:quarantine") !== null, "quarantine kept");

  const newerRaw = JSON.stringify({ v: 7, kind: NOTE_LEDGER_KIND, data: { future: true } });
  const newer = new FaultyStorage({ "qos-note-ledger-r": newerRaw });
  const n = loadNoteLedger(newer, "r");
  assertEqual(n.status, "newer");
  assertEqual(newer.getItem("qos-note-ledger-r"), newerRaw);
  assertThrows(() => saveNoteLedger(newer, "r", sampleState()), /refusing to overwrite newer/, "write refused");
});

await runner.test("validation rejects malformed ledger states and record spec declares its unit", async () => {
  assertEqual(isNoteLedgerState(emptyNoteLedgerState()), true);
  assertEqual(isNoteLedgerState({ ...emptyNoteLedgerState(), notes: { x: { token: "x" } } }), false);
  assertEqual(isNoteLedgerState({ ...emptyNoteLedgerState(), currencies: [] }), false);
  assertEqual(isNoteLedgerState(null), false);
  const spec = noteLedgerRecordSpec("r");
  assertEqual(spec.version, 1);
  assertEqual(spec.key, "qos-note-ledger-r");
  assert(spec.atomicUnit.includes("notes ledger"));
  assertEqual(loadRecord(new FaultyStorage(), spec).status, "empty");
});

await runner.test("releaseOrphanLocks is pure and idempotent", async () => {
  const base = sampleState();
  base.lockedNotes = { x: { token: "x", currency: "USD", denomination: 2, proposalId: "p", lockedAt: 1 } };
  const frozen = JSON.stringify(base);
  const first = releaseOrphanLocks(base);
  assertEqual(first.released, 1);
  assertEqual(first.state.lockedNotes, {});
  assertEqual(first.state.notes.x.denomination, 2);
  assertEqual(JSON.stringify(base), frozen, "input unchanged");
  const second = releaseOrphanLocks(first.state);
  assertEqual(second.released, 0);
  assertEqual(second.state, first.state);
});

runner.summary();
