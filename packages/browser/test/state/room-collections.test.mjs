import {
  createRunner, loadModule, assert, assertEqual, assertThrows, FaultyStorage,
} from "./helpers/harness.mjs";

const col = await loadModule("./src/state/persist/room-collections.ts");
const records = await loadModule("./src/state/persist/records.ts");
const {
  lemmasRecordSpec, groupsRecordSpec, retractedRecordSpec, chatRecordSpec,
  estimateRecordSpec, ignoredSyncRecordSpec, channelSubsRecordSpec, dyncapChainsRecordSpec,
  loadCollection, saveCollection, libraryRecordSpec, loadLibraryBundle, saveLibraryBundle,
  wikiRecordSpec, loadWikiBundle, saveWikiBundle,
} = col;
const { loadRecord } = records;
const runner = createRunner("room-collections.test.mjs");

await runner.test("simple collection specs migrate legacy plain JSON and round-trip versioned envelopes", async () => {
  const storage = new FaultyStorage({
    "qos-lemmas-r": JSON.stringify({ a: { twists: "01", who: "x" } }),
    "qos-retracted-r": JSON.stringify(["lemma:a", "poll:p1"]),
    "qos-chat-r": JSON.stringify([{ from: "a", text: "hi", at: 1 }]),
    "qos-estimate-r": JSON.stringify({ id: "e1", question: "Q", creator: "a", values: [] }),
    "qos-groups-r": JSON.stringify({ g1: { id: "g1", name: "G" } }),
  });
  const lemmas = loadCollection(storage, lemmasRecordSpec("r"), () => ({}));
  assertEqual(lemmas.status, "ok");
  assertEqual(lemmas.migratedFrom, 0);
  assertEqual(lemmas.value.a.twists, "01");
  assertEqual(JSON.parse(storage.getItem("qos-lemmas-r")).v, 1);

  const retracted = loadCollection(storage, retractedRecordSpec("r"), () => []);
  assertEqual(retracted.value, ["lemma:a", "poll:p1"]);
  const chat = loadCollection(storage, chatRecordSpec("r"), () => []);
  assertEqual(chat.value[0].text, "hi");
  const est = loadCollection(storage, estimateRecordSpec("r"), () => ({}));
  assertEqual(est.value.id, "e1");
  const groups = loadCollection(storage, groupsRecordSpec("r"), () => ({}));
  assertEqual(groups.value.g1.name, "G");

  saveCollection(storage, ignoredSyncRecordSpec("r"), ["peer-1"]);
  saveCollection(storage, channelSubsRecordSpec("r"), ["news"]);
  saveCollection(storage, dyncapChainsRecordSpec("r"), { p: { anchor: "a", lastSeq: 1, witnesses: [], contested: false } });
  assertEqual(loadCollection(storage, ignoredSyncRecordSpec("r"), () => []).value, ["peer-1"]);
  assertEqual(loadCollection(storage, channelSubsRecordSpec("r"), () => []).value, ["news"]);
  assertEqual(loadCollection(storage, dyncapChainsRecordSpec("r"), () => ({})).value.p.lastSeq, 1);
});

await runner.test("collection corruption quarantines, newer stays preserved, quota failure is atomic", async () => {
  const corrupt = new FaultyStorage({ "qos-groups-r": "{bad" });
  const c = loadCollection(corrupt, groupsRecordSpec("r"), () => ({}));
  assertEqual(c.status, "quarantined");
  assert(corrupt.getItem("qos-groups-r:quarantine") !== null, "quarantine kept");

  const newerRaw = JSON.stringify({ v: 5, kind: "qos.lemmas", data: {} });
  const newer = new FaultyStorage({ "qos-lemmas-r": newerRaw });
  assertEqual(loadCollection(newer, lemmasRecordSpec("r"), () => ({})).status, "newer");
  assertThrows(() => saveCollection(newer, lemmasRecordSpec("r"), { a: {} }), /refusing to overwrite newer/, "newer read-only");

  const storage = new FaultyStorage();
  saveCollection(storage, retractedRecordSpec("r"), ["a"]);
  const before = storage.getItem("qos-retracted-r");
  storage.failSet = true;
  assertThrows(() => saveCollection(storage, retractedRecordSpec("r"), ["a", "b"]), /quota/, "quota throws");
  assertEqual(storage.getItem("qos-retracted-r"), before);
});

await runner.test("library bundle migrates three legacy keys atomically, verifies, and removes them", async () => {
  const storage = new FaultyStorage({
    "qos-library-r": JSON.stringify({ hash1: { hash: "hash1", name: "a.txt" } }),
    "qos-library-held-r": JSON.stringify(["hash1"]),
    "qos-library-seen-r": JSON.stringify({ hash1: 123 }),
  });
  const loaded = loadLibraryBundle(storage, "r");
  assertEqual(loaded.status, "ok");
  assertEqual(loaded.migratedFromLegacy, true);
  assertEqual(loaded.value.entries.hash1.name, "a.txt");
  assertEqual(loaded.value.held, ["hash1"]);
  assertEqual(loaded.value.seen.hash1, 123);
  assert(storage.getItem("qos-library-ledger-r") !== null, "new bundle record written");
  for (const key of ["qos-library-r", "qos-library-held-r", "qos-library-seen-r"]) {
    assertEqual(storage.getItem(key), null, `legacy ${key} removed`);
  }
  saveLibraryBundle(storage, "r", { entries: {}, held: [], seen: {} });
  assertEqual(loadLibraryBundle(storage, "r").value.entries, {});
});

await runner.test("library legacy corrupt key is quarantined while remaining keys migrate; failed write keeps legacy", async () => {
  const storage = new FaultyStorage({
    "qos-library-r": JSON.stringify({ hash1: { hash: "hash1", name: "a.txt" } }),
    "qos-library-held-r": "{bad",
  });
  const loaded = loadLibraryBundle(storage, "r");
  assertEqual(loaded.status, "ok");
  assertEqual(loaded.value.entries.hash1.name, "a.txt");
  assertEqual(loaded.quarantinedKeys.length, 1);
  assert(storage.getItem("qos-library-held-r:quarantine") !== null, "corrupt held key quarantined");

  const failed = new FaultyStorage({ "qos-library-r": JSON.stringify({ h: { hash: "h" } }) });
  failed.failSet = true;
  const res = loadLibraryBundle(failed, "r");
  assertEqual(res.migratedFromLegacy, false);
  assert(failed.getItem("qos-library-r") !== null, "legacy source kept on failed write");
  assertEqual(failed.getItem("qos-library-ledger-r"), null);
});

await runner.test("wiki bundle migrates page/proposal keys into one record", async () => {
  const storage = new FaultyStorage({
    "qos-wiki-r": JSON.stringify({ "canonical/page": { key: "canonical/page", items: [] } }),
    "qos-wiki-proposals-r": JSON.stringify([{ id: "p1" }]),
  });
  const loaded = loadWikiBundle(storage, "r");
  assertEqual(loaded.status, "ok");
  assertEqual(loaded.migratedFromLegacy, true);
  assertEqual(Object.keys(loaded.value.pages).length, 1);
  assertEqual(loaded.value.proposals[0].id, "p1");
  assert(storage.getItem("qos-wiki-ledger-r") !== null);
  assertEqual(storage.getItem("qos-wiki-r"), null);
  assertEqual(storage.getItem("qos-wiki-proposals-r"), null);
  saveWikiBundle(storage, "r", { pages: {}, proposals: [] });
  assertEqual(loadWikiBundle(storage, "r").value.proposals, []);
});

runner.summary();
