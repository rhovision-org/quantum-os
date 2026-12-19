// appearance.ts — how the room looks: style × colour scheme.
//
// This is deliberately separate from tiers.ts. Experience controls WHAT is on
// screen (surfaces, commands, packs); appearance controls HOW it looks. Neither
// affects capability. The two dimensions are orthogonal: a Simple room can be
// IDE-styled and an Expert room Consumer-styled.
//
// Two axes:
//   style   consumer | standard | ide
//   scheme  light    | neutral  | dark
//
// Style follows the Experience until the user overrides it:
//   Simple → Consumer · Advanced → Standard · Expert → IDE
// Picking a style in Settings turns Follow off; rechecking it snaps back.
//
// Storage is three flat keys (like the tier system) so the pre-paint script can
// read them synchronously and a corrupt value in one axis cannot discard the
// others. There is no legacy key or migration prompt: this preference is new.
//
//   qos-style          "consumer" | "standard" | "ide"
//   qos-style-follows  "yes" | "no"   (absent/other = follow, the default)
//   qos-scheme         "light" | "neutral" | "dark"

import type { StorageLike, Tier } from "./tiers.js";

export type AppearanceStyle = "consumer" | "standard" | "ide";
export type ColorScheme = "light" | "neutral" | "dark";

export interface AppearanceState {
  /** The explicit choice; effective only when `follows` is false. */
  style: AppearanceStyle;
  /** True = derive the style from the current Experience tier. */
  follows: boolean;
  scheme: ColorScheme;
}

export const STYLE_KEY = "qos-style";
export const FOLLOW_KEY = "qos-style-follows";
export const SCHEME_KEY = "qos-scheme";

export const APPEARANCE_STYLES: readonly AppearanceStyle[] = ["consumer", "standard", "ide"];
export const COLOR_SCHEMES: readonly ColorScheme[] = ["light", "neutral", "dark"];

export const DEFAULT_STYLE: AppearanceStyle = "standard";
export const DEFAULT_SCHEME: ColorScheme = "neutral";

export function parseStyle(v: unknown): AppearanceStyle | null {
  return v === "consumer" || v === "standard" || v === "ide" ? v : null;
}

export function parseScheme(v: unknown): ColorScheme | null {
  return v === "light" || v === "neutral" || v === "dark" ? v : null;
}

/** Simple → Consumer, Advanced → Standard, Expert → IDE. */
export function styleForTier(tier: Tier): AppearanceStyle {
  return tier === "simple" ? "consumer" : tier === "expert" ? "ide" : "standard";
}

export function effectiveStyle(a: AppearanceState, tier: Tier): AppearanceStyle {
  return a.follows ? styleForTier(tier) : a.style;
}

export function styleLabel(s: AppearanceStyle): string {
  return s === "consumer" ? "Consumer" : s === "ide" ? "IDE" : "Standard";
}

export function schemeLabel(s: ColorScheme): string {
  return s === "light" ? "Light" : s === "neutral" ? "Neutral" : "Dark";
}

function defaultStorage(): StorageLike | null {
  try { return typeof localStorage !== "undefined" ? localStorage : null; } catch { return null; }
}

export function resolveAppearance(storage: StorageLike | null = defaultStorage()): AppearanceState {
  if (!storage) {
    return { style: DEFAULT_STYLE, follows: true, scheme: DEFAULT_SCHEME };
  }
  let follows = true;
  let style: AppearanceStyle = DEFAULT_STYLE;
  let scheme: ColorScheme = DEFAULT_SCHEME;
  try {
    follows = storage.getItem(FOLLOW_KEY) !== "no";
    style = parseStyle(storage.getItem(STYLE_KEY)) ?? DEFAULT_STYLE;
    scheme = parseScheme(storage.getItem(SCHEME_KEY)) ?? DEFAULT_SCHEME;
  } catch { /* storage refused: defaults still apply */ }
  return { style, follows, scheme };
}

export function saveAppearance(a: AppearanceState, storage: StorageLike | null = defaultStorage()): void {
  if (!storage) return;
  try {
    storage.setItem(STYLE_KEY, a.style);
    storage.setItem(FOLLOW_KEY, a.follows ? "yes" : "no");
    storage.setItem(SCHEME_KEY, a.scheme);
  } catch { /* storage refused: the choice still applies for this visit */ }
}

/** Choosing a style is an explicit choice, so it turns Follow off. */
export function withStyle(a: AppearanceState, style: AppearanceStyle): AppearanceState {
  return { ...a, style, follows: false };
}

/**
 * Turn Follow on or off. Turning it off captures the style currently visible,
 * so the look does not jump; turning it on snaps to the tier's style.
 */
export function withFollow(a: AppearanceState, follows: boolean, tier: Tier): AppearanceState {
  if (follows) return { ...a, follows: true, style: styleForTier(tier) };
  return { ...a, follows: false, style: effectiveStyle(a, tier) };
}

export function withScheme(a: AppearanceState, scheme: ColorScheme): AppearanceState {
  return { ...a, scheme };
}

/**
 * Paint the appearance attributes. Appearance never writes `data-tier` or
 * `data-packs` — those belong to tiers.ts — and tiers.ts never writes these.
 * `colorScheme` is set inline as well as in CSS so native controls and
 * scrollbars switch immediately, including after a runtime change.
 */
export function applyAppearanceToDocument(
  a: AppearanceState,
  tier: Tier,
  doc: Document = document,
): void {
  if (!doc?.documentElement) return;
  doc.documentElement.dataset.style = effectiveStyle(a, tier);
  doc.documentElement.dataset.scheme = a.scheme;
  doc.documentElement.style.colorScheme = a.scheme === "light" ? "light" : "dark";
}
