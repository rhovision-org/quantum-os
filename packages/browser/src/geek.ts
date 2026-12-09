// geek.ts — the one-release compatibility adapter for the old geek level.
//
// The level setting was replaced by tiers.ts (Simple / Advanced / Expert). This
// module survives only to read a legacy `qos-geek-level` and to mirror the new
// tier back into it, so an old cached bundle sharing this origin still finds a
// value it understands. New code should import from tiers.ts.

import type { Tier } from "./tiers.js";

export type GeekLevel = "low" | "medium" | "high";

export const GEEK_KEY = "qos-geek-level";
export const GEEK_LEVELS: readonly GeekLevel[] = ["low", "medium", "high"];

export function readLegacyGeekLevel(): GeekLevel | null {
  try {
    const v = localStorage.getItem(GEEK_KEY);
    return v === "low" || v === "medium" || v === "high" ? v : null;
  } catch {
    return null;
  }
}

/** Mirror a tier into the old key. Simple → low, Advanced → medium, Expert → high. */
export function mirrorLegacyGeekLevel(tier: Tier): void {
  const old: GeekLevel = tier === "simple" ? "low" : tier === "advanced" ? "medium" : "high";
  try { localStorage.setItem(GEEK_KEY, old); } catch { /* storage refused */ }
}

/** Old → new, for migration tests and any cached caller. */
export function tierFromGeekLevel(level: GeekLevel | null): Tier {
  if (level === "low") return "simple";
  if (level === "medium") return "advanced";
  if (level === "high") return "expert";
  return "simple";
}
