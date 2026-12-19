// owners/settings-preferences.ts — single owner for Settings preference state.
//
// Experience and appearance are per-browser preferences persisted as versioned
// records (see settings-records.ts) through the cross-tab PreferenceStore:
// writes run under a Web Locks lease where available, else the declared
// last-writer-wins read-modify-write revision rule. The legacy flat keys remain
// a read fallback and compatibility mirror; the versioned record is authority.
// A persistence refusal/unavailable lease is returned as a visible result, not
// swallowed.

import {
  resolveExperience, saveExperience, type ExperienceState, type StorageLike,
} from "../../tiers.js";
import {
  resolveAppearance, saveAppearance, type AppearanceState,
} from "../../appearance.js";
import { PreferenceStore, type CrossTabOptions, type LockManagerLike } from "../persist/cross-tab.js";
import {
  EXPERIENCE_RECORD_KEY, APPEARANCE_RECORD_KEY,
  appearanceRecordFromState, appearanceStateFromRecord, experienceRecordFromState, experienceStateFromRecord,
  hasLegacyAppearanceKeys, hasLegacyExperienceKeys, isAppearanceRecord, isExperienceRecord,
  readAppearanceRecord, readExperienceRecord,
  type AppearanceRecord, type ExperienceRecord, type StoredPreference,
} from "../persist/settings-records.js";

export interface SettingsCommitResult {
  ok: boolean;
  error?: string;
  revision?: number;
  mode?: "lease" | "last-writer-wins";
}

export interface SettingsOwnerOptions extends CrossTabOptions {
  storage?: StorageLike | null;
}

function browserStorage(): StorageLike | null {
  try { return typeof localStorage !== "undefined" ? localStorage : null; } catch { return null; }
}

const UNAVAILABLE: StorageLike = {
  getItem() { throw new Error("storage unavailable"); },
  setItem() { throw new Error("storage unavailable"); },
};

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

export interface LoadedExperience {
  experience: ExperienceState;
  source: "record" | "legacy" | "default";
  status: StoredPreference<ExperienceRecord>["status"];
  error?: string;
}

export interface LoadedAppearance {
  appearance: AppearanceState;
  source: "record" | "legacy" | "default";
  status: StoredPreference<AppearanceRecord>["status"];
  error?: string;
}

export class SettingsPreferences {
  private readonly storage: StorageLike;
  private readonly now: () => number;
  private readonly locks: LockManagerLike | null | undefined;
  private readonly tab: string | undefined;
  private experienceStore: PreferenceStore<ExperienceRecord>;
  private appearanceStore: PreferenceStore<AppearanceRecord>;

  constructor(options: SettingsOwnerOptions = {}) {
    this.storage = options.storage === undefined ? (browserStorage() ?? UNAVAILABLE) : (options.storage ?? UNAVAILABLE);
    this.now = options.now ?? (() => Date.now());
    this.locks = options.locks;
    this.tab = options.tabId;
    const storeOptions = { storage: this.storage, now: this.now, locks: this.locks, tabId: this.tab };
    this.experienceStore = new PreferenceStore<ExperienceRecord>({
      ...storeOptions,
      kind: "qos.experience",
      key: EXPERIENCE_RECORD_KEY,
      validate: isExperienceRecord,
    });
    this.appearanceStore = new PreferenceStore<AppearanceRecord>({
      ...storeOptions,
      kind: "qos.appearance",
      key: APPEARANCE_RECORD_KEY,
      validate: isAppearanceRecord,
    });
  }

  /** Synchronous initial load: versioned record first, then legacy flat keys. */
  loadExperience(): LoadedExperience {
    const stored = readExperienceRecord(this.storage, { now: this.now, tabId: this.tab });
    if (stored.status === "ok") {
      return { experience: experienceStateFromRecord(stored.value), source: "record", status: "ok" };
    }
    const legacy = resolveExperience(this.storage);
    const source = hasLegacyExperienceKeys(this.storage) ? "legacy" : "default";
    if (stored.status === "empty") return { experience: legacy, source, status: "empty" };
    return {
      experience: legacy,
      source,
      status: stored.status,
      error: `${stored.status}: ${stored.reason}`,
    };
  }

  loadAppearance(): LoadedAppearance {
    const stored = readAppearanceRecord(this.storage, { now: this.now, tabId: this.tab });
    if (stored.status === "ok") {
      return { appearance: appearanceStateFromRecord(stored.value), source: "record", status: "ok" };
    }
    const legacy = resolveAppearance(this.storage);
    const source = hasLegacyAppearanceKeys(this.storage) ? "legacy" : "default";
    if (stored.status === "empty") return { appearance: legacy, source, status: "empty" };
    return {
      appearance: legacy,
      source,
      status: stored.status,
      error: `${stored.status}: ${stored.reason}`,
    };
  }

  /** Write the legacy keys as a compatibility mirror after the record commits. */
  private mirrorExperience(exp: ExperienceState): void {
    try { saveExperience(exp, this.storage); } catch { /* compatibility mirror only */ }
  }

  private mirrorAppearance(a: AppearanceState): void {
    try { saveAppearance(a, this.storage); } catch { /* compatibility mirror only */ }
  }

  /** Persist the whole Experience as one versioned record under the cross-tab rule. */
  async commitExperience(exp: ExperienceState): Promise<SettingsCommitResult> {
    try {
      const result = await this.experienceStore.mutate(
        () => experienceRecordFromState(exp),
        { locks: this.locks },
      );
      if (!result.changed) return { ok: false, error: "experience change was not committed" };
      this.mirrorExperience(exp);
      return { ok: true, revision: result.revision, mode: result.mode };
    } catch (error) {
      return { ok: false, error: errorMessage(error) };
    }
  }

  async commitAppearance(a: AppearanceState): Promise<SettingsCommitResult> {
    try {
      const result = await this.appearanceStore.mutate(
        () => appearanceRecordFromState(a),
        { locks: this.locks },
      );
      if (!result.changed) return { ok: false, error: "appearance change was not committed" };
      this.mirrorAppearance(a);
      return { ok: true, revision: result.revision, mode: result.mode };
    } catch (error) {
      return { ok: false, error: errorMessage(error) };
    }
  }

  /**
   * One-time legacy migration: when no versioned record exists yet and legacy
   * flat keys do, write the record through the same lease/LWW path. The legacy
   * keys stay as the compatibility mirror; for Experience an unresolved one-time
   * chooser is left for the user to answer (not silently marked chosen).
   */
  async migrateLegacy(): Promise<SettingsCommitResult> {
    try {
      const expRead = readExperienceRecord(this.storage, { now: this.now, tabId: this.tab });
      if (expRead.status === "empty" && hasLegacyExperienceKeys(this.storage)) {
        const legacy = resolveExperience(this.storage);
        if (!legacy.legacyChoicePending) {
          const r = await this.experienceStore.mutate(() => experienceRecordFromState(legacy), { locks: this.locks });
          if (!r.changed) return { ok: false, error: "legacy experience migration was not committed" };
        }
      }
      const appRead = readAppearanceRecord(this.storage, { now: this.now, tabId: this.tab });
      if (appRead.status === "empty" && hasLegacyAppearanceKeys(this.storage)) {
        const legacy = resolveAppearance(this.storage);
        const r = await this.appearanceStore.mutate(() => appearanceRecordFromState(legacy), { locks: this.locks });
        if (!r.changed) return { ok: false, error: "legacy appearance migration was not committed" };
      }
      return { ok: true };
    } catch (error) {
      return { ok: false, error: errorMessage(error) };
    }
  }
}
