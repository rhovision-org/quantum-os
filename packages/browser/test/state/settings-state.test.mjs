// settings-state.test.mjs — Settings view transitions, versioned preference
// records, cross-tab commits, legacy fallback/migration, quarantine/newer policy.
import {
  createRunner, loadModule, assert, assertEqual, FaultyStorage, makeClock,
} from "./helpers/harness.mjs";

const viewMod = await loadModule("./src/state/domains/settings.ts");
const recordsMod = await loadModule("./src/state/persist/settings-records.ts");
const ownerMod = await loadModule("./src/state/owners/settings-preferences.ts");
const runner = createRunner("settings-state.test.mjs");

const {
  EMPTY_SETTINGS_VIEW, decideSettingsView, settingsSaveFailed,
} = viewMod;
const {
  EXPERIENCE_RECORD_KEY, APPEARANCE_RECORD_KEY,
  experienceRecordFromState, experienceStateFromRecord,
  appearanceRecordFromState, appearanceStateFromRecord,
  isExperienceRecord, isAppearanceRecord,
  experiencePreferenceSpec, appearancePreferenceSpec,
  readExperienceRecord, readAppearanceRecord,
} = recordsMod;
const { SettingsPreferences } = ownerMod;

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

const exp = (tier = "advanced", packs = ["value", "governance"], showAll = false, pending = false) => ({
  tier, packs: new Set(packs), showAllCommands: showAll, legacyChoicePending: pending,
});
const appearance = (style = "consumer", follows = false, scheme = "dark") => ({ style, follows, scheme });

await runner.test("settings view transitions declare open/close/chooser/save state and reset rules", async () => {
  let v = EMPTY_SETTINGS_VIEW;
  v = decideSettingsView(v, { type: "open", chooser: true });
  assertEqual([v.open, v.chooser, v.chosen, v.saveError], [true, true, false, null]);
  v = decideSettingsView(v, { type: "tier-selected" });
  assertEqual(v.chosen, true, "tier selected marks chooser chosen");
  v = decideSettingsView(v, { type: "save-start" });
  assertEqual(v.saving, true);
  v = decideSettingsView(v, { type: "save-failed", error: "quota" });
  assertEqual([v.saving, v.saveError, settingsSaveFailed(v)], [false, "quota", true]);
  v = decideSettingsView(v, { type: "save-succeeded" });
  assertEqual(v.saveError, null, "success clears the error");
  v = decideSettingsView(v, { type: "close" });
  assertEqual([v.open, v.chooser, v.saving, v.saveError], [false, false, false, null]);
  // Opening resets chooser/dismissed/error; focus key survives.
  const withFocus = decideSettingsView(v, { type: "focus", key: "tier-simple" });
  v = decideSettingsView(withFocus, { type: "open" });
  assertEqual([v.open, v.chooser, v.dismissedSuggestion, v.focusKey], [true, false, false, "tier-simple"]);
  const dismissed = decideSettingsView(v, { type: "suggestion-dismissed" });
  assertEqual(dismissed.dismissedSuggestion, true);
  assertEqual(decideSettingsView(dismissed, { type: "suggestion-dismissed" }), dismissed, "idempotent");
  assertEqual(decideSettingsView(v, { type: "tier-selected" }), v, "chooser-only transition is a no-op outside chooser");
});

await runner.test("settings records validate shapes and round-trip state", async () => {
  const r = experienceRecordFromState(exp("advanced", ["value", "governance", "automation"], true));
  assertEqual(r, { tier: "advanced", packs: ["value", "governance", "automation"], showAllCommands: true });
  assertEqual(isExperienceRecord(r), true);
  const back = experienceStateFromRecord(r);
  assertEqual([back.tier, [...back.packs].sort(), back.showAllCommands, back.legacyChoicePending],
    ["advanced", ["automation", "governance", "value"], true, false]);
  assertEqual(isExperienceRecord({ tier: "advanced", packs: ["unknown"], showAllCommands: false }), false);
  assertEqual(isExperienceRecord({ tier: "advanced", packs: ["value", "value"], showAllCommands: false }), false);
  const a = appearanceRecordFromState(appearance("ide", true, "light"));
  assertEqual(a, { style: "ide", follows: true, scheme: "light" });
  assertEqual(isAppearanceRecord(a), true);
  assertEqual(appearanceStateFromRecord(a), a);
  assertEqual(isAppearanceRecord({ style: "neon", follows: true, scheme: "light" }), false);
  assertEqual(experiencePreferenceSpec().version, 1);
  assertEqual(experiencePreferenceSpec().kind, "qos.experience");
  assertEqual(experiencePreferenceSpec().atomicUnit.includes("qos-experience"), true);
  assertEqual(appearancePreferenceSpec().kind, "qos.appearance");
});

await runner.test("settings owner commits versioned records atomically, mirrors legacy keys, and loads record first", async () => {
  const storage = new FaultyStorage();
  const clock = makeClock(50);
  const owner = new SettingsPreferences({ storage, locks: null, now: clock.now, tabId: "tab-a" });
  const e = exp("advanced", ["value", "governance", "automation"], true);
  const r = await owner.commitExperience(e);
  assertEqual(r.ok, true);
  assertEqual(r.mode, "last-writer-wins");
  assertEqual(r.revision, 1);
  const raw = JSON.parse(storage.getItem(EXPERIENCE_RECORD_KEY));
  assertEqual([raw.v, raw.kind, raw.data.revision, raw.data.tabId, raw.data.value.tier],
    [1, "qos.experience", 1, "tab-a", "advanced"]);
  assertEqual(storage.getItem("qos-tier"), "advanced", "legacy key mirror written");
  assertEqual(JSON.parse(storage.getItem("qos-packs")).automation, true);

  const a = appearance("standard", false, "dark");
  const ar = await owner.commitAppearance(a);
  assertEqual(ar.ok, true);
  const araw = JSON.parse(storage.getItem(APPEARANCE_RECORD_KEY));
  assertEqual([araw.v, araw.kind, araw.data.value.scheme], [1, "qos.appearance", "dark"]);
  assertEqual(storage.getItem("qos-scheme"), "dark", "legacy appearance mirror written");

  const loaded = owner.loadExperience();
  assertEqual([loaded.source, loaded.status, loaded.experience.tier], ["record", "ok", "advanced"]);
  assertEqual(loaded.experience.packs.has("automation"), true);
  assertEqual(loaded.experience.showAllCommands, true);
  const aloaded = owner.loadAppearance();
  assertEqual([aloaded.source, aloaded.status, aloaded.appearance.scheme], ["record", "ok", "dark"]);
});

await runner.test("settings owner serializes cross-tab writes under a lease and reports lease mode", async () => {
  const storage = new FaultyStorage();
  const locks = fakeLocks();
  const a = new SettingsPreferences({ storage, locks, tabId: "tab-a", now: () => 1 });
  const b = new SettingsPreferences({ storage, locks, tabId: "tab-b", now: () => 2 });
  await a.commitAppearance(appearance("ide", false, "dark"));
  const [ra, rb] = await Promise.all([
    a.commitAppearance(appearance("consumer", false, "light")),
    b.commitAppearance(appearance("standard", true, "neutral")),
  ]);
  assertEqual([ra.ok, rb.ok], [true, true]);
  assertEqual([ra.mode, rb.mode], ["lease", "lease"]);
  assertEqual(rb.revision, ra.revision + 1, "revisions are sequential under the lease");
  assertEqual(locks.log.filter((x) => x.startsWith("acquire:")).length, 3);
  assertEqual(locks.log.filter((x) => x.startsWith("release:")).length, 3);
  const final = readAppearanceRecord(storage);
  assertEqual(final.status, "ok");
  assertEqual(final.value.scheme, "neutral");
});

await runner.test("legacy flat keys are read as fallback and migrated once without discarding the chooser", async () => {
  const legacy = new FaultyStorage({
    "qos-tier": "advanced",
    "qos-packs": JSON.stringify({ automation: true }),
    "qos-style": "ide",
    "qos-style-follows": "no",
    "qos-scheme": "light",
  });
  const owner = new SettingsPreferences({ storage: legacy, locks: null, now: () => 1, tabId: "tab-a" });
  const loaded = owner.loadExperience();
  assertEqual([loaded.source, loaded.status, loaded.experience.tier], ["legacy", "empty", "advanced"]);
  assertEqual(loaded.experience.packs.has("automation"), true);
  assertEqual(owner.loadAppearance().source, "legacy");
  assertEqual(legacy.getItem(EXPERIENCE_RECORD_KEY), null, "read does not silently write a record");
  await owner.migrateLegacy();
  assertEqual(readExperienceRecord(legacy).status, "ok");
  assertEqual(readAppearanceRecord(legacy).status, "ok");
  assertEqual(owner.loadExperience().source, "record");
  assertEqual(owner.loadAppearance().appearance.scheme, "light");

  const pending = new FaultyStorage({ "qos-geek-level": "medium" });
  const powner = new SettingsPreferences({ storage: pending, locks: null, tabId: "tab-p" });
  const pendingState = powner.loadExperience();
  assertEqual([pendingState.experience.tier, pendingState.experience.legacyChoicePending], ["expert", true]);
  await powner.migrateLegacy();
  assertEqual(pending.getItem(EXPERIENCE_RECORD_KEY), null, "unanswered chooser is not marked answered by migration");
});

await runner.test("corrupt records quarantine visibly, newer records stay read-only, and storage refusal is returned", async () => {
  const corrupt = new FaultyStorage({ [EXPERIENCE_RECORD_KEY]: "{bad json" });
  const owner = new SettingsPreferences({ storage: corrupt, locks: null, tabId: "tab-a" });
  const loaded = owner.loadExperience();
  assertEqual(loaded.status, "quarantined");
  assertEqual(loaded.error.includes("quarantined"), true);
  assert(corrupt.getItem(`${EXPERIENCE_RECORD_KEY}:quarantine`) !== null, "quarantine copy kept");
  assertEqual(corrupt.getItem(EXPERIENCE_RECORD_KEY), null, "corrupt source removed after quarantine");
  const recovered = await owner.commitExperience(exp("simple", [], false));
  assertEqual(recovered.ok, true, "a fresh record can be written after quarantine");

  const newerRaw = JSON.stringify({ v: 99, kind: "qos.appearance", data: { future: true } });
  const newer = new FaultyStorage({ [APPEARANCE_RECORD_KEY]: newerRaw });
  const nowner = new SettingsPreferences({ storage: newer, locks: null, tabId: "tab-a" });
  const nloaded = nowner.loadAppearance();
  assertEqual(nloaded.status, "newer");
  assertEqual(nloaded.error.includes("newer"), true);
  const refused = await nowner.commitAppearance(appearance("ide", false, "dark"));
  assertEqual(refused.ok, false);
  assertEqual(refused.error.includes("unavailable"), true);
  assertEqual(newer.getItem(APPEARANCE_RECORD_KEY), newerRaw, "newer record preserved untouched");

  const refusing = new FaultyStorage();
  refusing.failSet = true;
  const rowner = new SettingsPreferences({ storage: refusing, locks: null, tabId: "tab-a" });
  const failed = await rowner.commitExperience(exp("simple", [], false));
  assertEqual(failed.ok, false);
  assertEqual(failed.error.includes("quota exceeded"), true);
});

await runner.test("record specs keep atomic units and key/version declarations", async () => {
  const s1 = experiencePreferenceSpec();
  const s2 = appearancePreferenceSpec();
  assertEqual([s1.key, s1.version, s1.kind], [EXPERIENCE_RECORD_KEY, 1, "qos.experience"]);
  assertEqual([s2.key, s2.version, s2.kind], [APPEARANCE_RECORD_KEY, 1, "qos.appearance"]);
  assert(s1.atomicUnit.includes("tier") || s1.atomicUnit.includes("qos-experience"));
});

runner.summary();
