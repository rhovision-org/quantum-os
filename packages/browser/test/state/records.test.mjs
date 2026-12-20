import {
  createRunner, loadModule, assert, assertEqual, assertThrows, FaultyStorage,
} from "./helpers/harness.mjs";

const records = await loadModule("./src/state/persist/records.ts");
const backends = await loadModule("./src/state/persist/backends.ts");
const { loadRecord, saveRecord, encodeRecord, quarantineKeyFor } = records;
const { InMemoryStorage, memoryStorage } = backends;

const runner = createRunner("records.test.mjs");

function spec(overrides = {}) {
  return {
    kind: "demo.record",
    key: "qos-demo-room",
    version: 2,
    atomicUnit: "demo invariant",
    migrations: {
      0: (raw) => ({ items: raw.items ?? Object.values(raw) }),
      1: (raw) => ({ ...raw, migrated: true }),
    },
    validate: (raw) => !!raw && typeof raw === "object" && Array.isArray(raw.items),
    now: () => 1234,
    ...overrides,
  };
}

await runner.test("save/load round-trips a versioned envelope", async () => {
  const storage = memoryStorage();
  const record = spec();
  saveRecord(storage, record, { items: ["a", "b"] });
  const stored = JSON.parse(storage.getItem("qos-demo-room"));
  assertEqual(stored.v, 2);
  assertEqual(stored.kind, "demo.record");
  const loaded = loadRecord(storage, record);
  assertEqual(loaded.status, "ok");
  assertEqual(loaded.value, { items: ["a", "b"] });
});

await runner.test("legacy version 0 migrates through the chain and rewrites the record", async () => {
  const legacy = { a: { n: 1 }, b: { n: 2 } };
  const storage = memoryStorage({ "qos-demo-room": JSON.stringify(legacy) });
  const loaded = loadRecord(storage, spec());
  assertEqual(loaded.status, "ok");
  assertEqual(loaded.migratedFrom, 0);
  assertEqual(loaded.value, { items: [{ n: 1 }, { n: 2 }], migrated: true });
  const upgraded = JSON.parse(storage.getItem("qos-demo-room"));
  assertEqual(upgraded.v, 2);
  assertEqual(upgraded.kind, "demo.record");
});

await runner.test("corrupt JSON, validation failure, and missing migration quarantine beside the key", async () => {
  for (const [label, raw] of [
    ["corrupt json", "{not json"],
    ["validation", JSON.stringify({ v: 2, kind: "demo.record", data: { nope: true } })],
    ["no migration", JSON.stringify({ v: 1, kind: "demo.record", data: { items: [] } })],
  ]) {
    const storage = memoryStorage({ "qos-demo-room": raw });
    const record = label === "no migration"
      ? spec({ version: 3, migrations: { 0: (raw) => ({ items: raw.items ?? Object.values(raw) }) } })
      : spec();
    const loaded = loadRecord(storage, record);
    assertEqual(loaded.status, "quarantined", label);
    assert(storage.getItem("qos-demo-room") === null, `${label}: primary removed after quarantine`);
    const q = JSON.parse(storage.getItem(quarantineKeyFor("qos-demo-room")));
    assertEqual(q.raw, raw, `${label}: raw preserved`);
    assert(typeof q.reason === "string" && q.reason.length > 0, `${label}: reason recorded`);
    assertEqual(q.at, 1234);
  }
});

await runner.test("quarantine write failure preserves the original record", async () => {
  const storage = new FaultyStorage({ "qos-demo-room": "{bad" });
  storage.failSet = true;
  const loaded = loadRecord(storage, spec());
  assertEqual(loaded.status, "quarantined");
  assertEqual(storage.getItem("qos-demo-room"), "{bad");
});

await runner.test("newer records are preserved read-only and cannot be overwritten", async () => {
  const newerRaw = JSON.stringify({ v: 9, kind: "demo.record", data: { items: ["future"] } });
  const storage = memoryStorage({ "qos-demo-room": newerRaw });
  const loaded = loadRecord(storage, spec());
  assertEqual(loaded.status, "newer");
  assertEqual(loaded.version, 9);
  assertEqual(storage.getItem("qos-demo-room"), newerRaw);
  assertThrows(() => saveRecord(storage, spec(), { items: ["old"] }), /refusing to overwrite newer/, "save refuses");
  assertEqual(storage.getItem("qos-demo-room"), newerRaw);
});

await runner.test("migration write failure still returns the migrated value", async () => {
  const storage = memoryStorage({ "qos-demo-room": JSON.stringify({ a: { n: 1 } }) });
  storage.failSet = true;
  const loaded = loadRecord(storage, spec());
  assertEqual(loaded.status, "ok");
  assertEqual(loaded.value.items.length, 1);
});

await runner.test("storage refusal is reported as unavailable and save propagates quota failure", async () => {
  const storage = new FaultyStorage();
  storage.failGet = true;
  assertEqual(loadRecord(storage, spec()).status, "unavailable");
  storage.failGet = false;
  storage.failSet = true;
  assertThrows(() => saveRecord(storage, spec(), { items: [] }), /quota exceeded/, "quota propagates");
});

await runner.test("kind mismatch quarantines rather than misreading another record", async () => {
  const storage = memoryStorage({
    "qos-demo-room": JSON.stringify({ v: 2, kind: "other.record", data: { items: [] } }),
  });
  const loaded = loadRecord(storage, spec());
  assertEqual(loaded.status, "quarantined");
  assert(/kind mismatch/.test(loaded.reason), "reason names kind mismatch");
});

await runner.test("InMemoryStorage behaves as a StorageLike and clones independently", async () => {
  const storage = new InMemoryStorage();
  storage.setItem("k", "v");
  assertEqual(storage.getItem("k"), "v");
  const copy = storage.clone();
  copy.setItem("k", "changed");
  assertEqual(storage.getItem("k"), "v");
  copy.removeItem("k");
  assertEqual(copy.getItem("k"), null);
});

await runner.test("validation-only reads do not write quarantine or migrate records", async () => {
  const raw = "{bad";
  const corrupt = memoryStorage({ "qos-demo-room": raw });
  const loaded = loadRecord(corrupt, spec(), { persistMigration: false, quarantineWrites: false });
  assertEqual(loaded.status, "quarantined");
  assertEqual(corrupt.getItem("qos-demo-room"), raw, "primary preserved");
  assertEqual(corrupt.getItem(quarantineKeyFor("qos-demo-room")), null, "no quarantine written");
  const legacyRaw = JSON.stringify({ a: { n: 1 } });
  const legacy = memoryStorage({ "qos-demo-room": legacyRaw });
  const migrated = loadRecord(legacy, spec(), { persistMigration: false, quarantineWrites: false });
  assertEqual(migrated.status, "ok");
  assertEqual(migrated.migratedFrom, 0);
  assertEqual(legacy.getItem("qos-demo-room"), legacyRaw, "migration not persisted by validation-only read");
});

await runner.test("saveRecord validates before writing", async () => {
  const storage = memoryStorage();
  assertThrows(() => saveRecord(storage, spec(), { wrong: true }), /validation/, "invalid value refused");
  assertEqual(storage.getItem("qos-demo-room"), null);
});

runner.summary();
