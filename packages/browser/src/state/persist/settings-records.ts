// persist/settings-records.ts — versioned per-browser records for the Settings
// preferences (L-PERSIST, C-STORAGE).
//
// Experience and appearance each have one record and one atomic unit. Both are
// stored behind the cross-tab PreferenceStore envelope (revision, updatedAt,
// tabId), so two tabs coordinate through a Web Locks lease where available or
// the declared last-writer-wins revision rule. Legacy flat keys remain a
// read/fallback and compatibility mirror, never an independent authority.

import { ALL_PACKS, type ExperienceState, type PackId, type Tier } from "../../tiers.js";
import {
  APPEARANCE_STYLES, COLOR_SCHEMES,
  type AppearanceState, type AppearanceStyle, type ColorScheme,
} from "../../appearance.js";
import { loadRecord, type LoadRecordResult, type StorageLike } from "./records.js";
import { preferenceRecordSpec, type PreferenceEnvelope } from "./cross-tab.js";

export const EXPERIENCE_RECORD_KEY = "qos-experience";
export const APPEARANCE_RECORD_KEY = "qos-appearance";
export const EXPERIENCE_RECORD_KIND = "qos.experience";
export const APPEARANCE_RECORD_KIND = "qos.appearance";

export interface ExperienceRecord {
  tier: Tier;
  packs: PackId[];
  showAllCommands: boolean;
}

export interface AppearanceRecord {
  style: AppearanceStyle;
  follows: boolean;
  scheme: ColorScheme;
}

const TIER_VALUES: readonly Tier[] = ["simple", "advanced", "expert"];
const STYLE_VALUES: readonly AppearanceStyle[] = APPEARANCE_STYLES;
const SCHEME_VALUES: readonly ColorScheme[] = COLOR_SCHEMES;
const PACK_VALUES: readonly string[] = ALL_PACKS;

export function isExperienceRecord(raw: unknown): raw is ExperienceRecord {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return false;
  const r = raw as Record<string, unknown>;
  if (!TIER_VALUES.includes(r.tier as Tier)) return false;
  if (typeof r.showAllCommands !== "boolean") return false;
  if (!Array.isArray(r.packs) || !r.packs.every((p) => typeof p === "string" && PACK_VALUES.includes(p))) return false;
  return new Set(r.packs).size === r.packs.length;
}

export function isAppearanceRecord(raw: unknown): raw is AppearanceRecord {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return false;
  const r = raw as Record<string, unknown>;
  return STYLE_VALUES.includes(r.style as AppearanceStyle)
    && typeof r.follows === "boolean"
    && SCHEME_VALUES.includes(r.scheme as ColorScheme);
}

export function experienceRecordFromState(exp: ExperienceState): ExperienceRecord {
  return {
    tier: exp.tier,
    packs: ALL_PACKS.filter((p) => exp.packs.has(p)),
    showAllCommands: exp.showAllCommands,
  };
}

export function experienceStateFromRecord(rec: ExperienceRecord): ExperienceState {
  return {
    tier: rec.tier,
    packs: new Set(rec.packs),
    showAllCommands: rec.showAllCommands,
    legacyChoicePending: false,
  };
}

export function appearanceRecordFromState(a: AppearanceState): AppearanceRecord {
  return { style: a.style, follows: a.follows, scheme: a.scheme };
}

export function appearanceStateFromRecord(rec: AppearanceRecord): AppearanceState {
  return { style: rec.style, follows: rec.follows, scheme: rec.scheme };
}

export function experiencePreferenceSpec(options: { now?: () => number; tabId?: string } = {}) {
  return preferenceRecordSpec<ExperienceRecord>(
    EXPERIENCE_RECORD_KIND,
    EXPERIENCE_RECORD_KEY,
    isExperienceRecord,
    options,
  );
}

export function appearancePreferenceSpec(options: { now?: () => number; tabId?: string } = {}) {
  return preferenceRecordSpec<AppearanceRecord>(
    APPEARANCE_RECORD_KIND,
    APPEARANCE_RECORD_KEY,
    isAppearanceRecord,
    options,
  );
}

export type StoredPreference<T> =
  | { status: "ok"; value: T; revision: number; migratedFrom?: number }
  | { status: "empty" }
  | { status: "quarantined" | "newer" | "unavailable"; reason: string };

function readPreference<T>(
  storage: StorageLike,
  spec: ReturnType<typeof preferenceRecordSpec<T>>,
): StoredPreference<T> {
  let loaded: LoadRecordResult<PreferenceEnvelope<T>>;
  try {
    loaded = loadRecord(storage, spec);
  } catch (error) {
    return { status: "unavailable", reason: error instanceof Error ? error.message : String(error) };
  }
  switch (loaded.status) {
    case "ok":
      return {
        status: "ok",
        value: loaded.value.value,
        revision: loaded.value.revision,
        ...(loaded.migratedFrom !== undefined ? { migratedFrom: loaded.migratedFrom } : {}),
      };
    case "empty":
      return { status: "empty" };
    case "quarantined":
    case "newer":
    case "unavailable":
      return { status: loaded.status, reason: loaded.reason };
  }
}

export function readExperienceRecord(
  storage: StorageLike,
  options: { now?: () => number; tabId?: string } = {},
): StoredPreference<ExperienceRecord> {
  return readPreference(storage, experiencePreferenceSpec(options));
}

export function readAppearanceRecord(
  storage: StorageLike,
  options: { now?: () => number; tabId?: string } = {},
): StoredPreference<AppearanceRecord> {
  return readPreference(storage, appearancePreferenceSpec(options));
}

export function hasLegacyExperienceKeys(storage: StorageLike): boolean {
  const keys = ["qos-tier", "qos-packs", "qos-show-all-commands", "qos-geek-level"];
  return keys.some((key) => {
    try { return storage.getItem(key) !== null; } catch { return false; }
  });
}

export function hasLegacyAppearanceKeys(storage: StorageLike): boolean {
  const keys = ["qos-style", "qos-style-follows", "qos-scheme"];
  return keys.some((key) => {
    try { return storage.getItem(key) !== null; } catch { return false; }
  });
}
