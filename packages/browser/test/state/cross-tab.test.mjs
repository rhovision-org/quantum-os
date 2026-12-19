import {
  createRunner, loadModule, assert, assertEqual, assertThrows, FaultyStorage, makeClock,
} from "./helpers/harness.mjs";

const mod = await loadModule("./src/state/persist/cross-tab.ts");
const { PreferenceStore, withTabLease, preferenceRecordSpec } = mod;
const runner = createRunner("cross-tab.test.mjs");

/** A deterministic fake Web Locks manager: exclusive queue per resource. */
function fakeLocks() {
  const tails = new Map();
  const log = [];
  return {
    log,
    request(name, _opts, callback) {
      const prev = tails.get(name) ?? Promise.resolve();
      let release;
      const current = new Promise((res) => { release = res; });
      tails.set(name, prev.then(() => current));
      return prev.then(async () => {
        log.push(`acquire:${name}`);
        try { return await callback(); }
        finally { log.push(`release:${name}`); release(); }
      });
    },
  };
}

function makeStore(storage, extra = {}) {
  const clock = makeClock(100);
  return new PreferenceStore({
    storage,
    kind: "qos.test-pref",
    key: "qos-test-pref",
    validate: (v) => !!v && typeof v === "object" && !Array.isArray(v),
    now: clock.now,
    tabId: "tab-a",
    ...extra,
  });
}

await runner.test("preference records migrate legacy plain values and round-trip revisions", async () => {
  const storage = new FaultyStorage({ "qos-test-pref": JSON.stringify({ name: "old" }) });
  const store = makeStore(storage);
  const read = store.read();
  assertEqual(read.status, "ok");
  assertEqual(read.value, { name: "old" });
  assertEqual(read.revision, 1, "legacy migrated to revision 1");
  const res = await store.mutate((cur) => ({ ...cur, name: "new" }), { locks: null });
  assertEqual(res.changed, true);
  assertEqual(res.revision, 2);
  assertEqual(res.mode, "last-writer-wins");
  const saved = JSON.parse(storage.getItem("qos-test-pref"));
  assertEqual(saved.v, 1);
  assertEqual(saved.data.revision, 2);
  assertEqual(saved.data.value.name, "new");
  assertEqual(saved.data.tabId, "tab-a");
});

await runner.test("Web Locks serializes read-modify-write across tabs and preserves both updates", async () => {
  const storage = new FaultyStorage();
  const locks = fakeLocks();
  const a = makeStore(storage, { locks, tabId: "tab-a" });
  const b = makeStore(storage, { locks, tabId: "tab-b" });
  await a.mutate(() => ({ count: 1 }), { locks });
  const [ra, rb] = await Promise.all([
    a.mutate((cur) => ({ ...cur, a: true }), { locks }),
    b.mutate((cur) => ({ ...cur, b: true }), { locks }),
  ]);
  assertEqual(ra.mode, "lease");
  assertEqual(rb.mode, "lease");
  assertEqual(ra.revision + "" === rb.revision, false, "distinct revisions");
  const final = makeStore(storage).read();
  assertEqual(final.value, { count: 1, a: true, b: true }, "both updates preserved under serialized lease");
  assertEqual(locks.log.filter((x) => x.startsWith("acquire:")).length, 3);
  assertEqual(locks.log.filter((x) => x.startsWith("release:")).length, 3);
});

await runner.test("without Web Locks the declared last-writer-wins conflict rule is explicit and revision-monotonic", async () => {
  const storage = new FaultyStorage();
  const a = makeStore(storage, { locks: null });
  const b = makeStore(storage, { locks: null, tabId: "tab-b" });
  await a.mutate(() => ({ v: "a" }));
  const rb = await b.mutate((cur) => ({ ...cur, v: "b" }));
  assertEqual(rb.mode, "last-writer-wins");
  assertEqual(rb.revision, 2);
  assertEqual(makeStore(storage).read().value.v, "b");
  // Returning undefined leaves the record unchanged.
  const noop = await b.mutate(() => undefined);
  assertEqual(noop.changed, false);
  assertEqual(noop.revision, 2);
});

await runner.test("mutate sees a corrupt/newer record as a visible error, not an overwrite", async () => {
  const newerRaw = JSON.stringify({ v: 4, kind: "qos.test-pref", data: { revision: 1, value: {}, updatedAt: 1, tabId: "x" } });
  const storage = new FaultyStorage({ "qos-test-pref": newerRaw });
  const store = makeStore(storage, { locks: null });
  let error = null;
  try { await store.mutate(() => ({ changed: true })); } catch (e) { error = e; }
  assert(error && /unavailable/.test(error.message), "newer preference refuses mutation");
  assertEqual(storage.getItem("qos-test-pref"), newerRaw, "newer record preserved");
});

await runner.test("callback failure releases the lease and propagates the error", async () => {
  const locks = fakeLocks();
  const { value: result } = await withTabLease("res", () => 42, { locks });
  assertEqual(result, 42);
  let failed = false;
  try {
    await withTabLease("res", () => { throw new Error("boom"); }, { locks });
  } catch (e) {
    failed = /boom/.test(e.message);
  }
  assert(failed, "error propagates");
  const after = await withTabLease("res", () => 7, { locks });
  assertEqual(after.value, 7, "lock usable after failed callback");
  assertEqual(locks.log.filter((x) => x.startsWith("release:")).length, 3);
});

await runner.test("preference spec rejects malformed envelopes and declares an atomic unit", async () => {
  const spec = preferenceRecordSpec("qos.x", "qos-x", (v) => typeof v === "string", { now: () => 5 });
  assertEqual(spec.atomicUnit.includes("qos-x"), true);
  assertEqual(spec.validate({ revision: 1, value: "ok", updatedAt: 1, tabId: "t" }), true);
  assertEqual(spec.validate({ revision: -1, value: "ok", updatedAt: 1, tabId: "t" }), false);
  assertEqual(spec.validate({ revision: 1, value: 5, updatedAt: 1, tabId: "t" }), false);
});

runner.summary();
