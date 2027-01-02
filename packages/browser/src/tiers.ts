// tiers.ts — the three experiences the page can show: Simple, Advanced, Expert.
//
// A tier is a DISPLAY setting, not an authorization boundary. Every slash
// command still works when typed at any tier; hiding a surface removes no
// capability. This module decides what is on screen, what `/help` lists and
// what the toolbar offers — nothing else.
//
// One registry (`FEATURES`) describes every surface once: the minimum tier at
// which it can appear, and (for Advanced) the feature pack that reveals it.
// `COMMAND_FEATURE` maps each command to one of those surfaces. A command with
// no mapping is treated as Expert-only (fail closed), so a new command cannot
// leak into Simple by being forgotten.
//
// Storage:
//   qos-tier                 "simple" | "advanced" | "expert"
//   qos-packs                JSON object of Advanced pack overrides
//   qos-show-all-commands    "yes" — the escape hatch
//   qos-geek-level           legacy, still mirrored for one release
//
// An existing browser that has never chosen a tier is shown the one-time
// "Choose your experience" dialog by app.ts when `legacyChoicePending` is true.

export type Tier = "simple" | "advanced" | "expert";

export type PackId = "value" | "governance" | "automation" | "agents" | "chain";

export type FeatureId = string;

export interface FeatureDef {
  /** Minimum tier at which this surface can appear. */
  minTier: Tier;
  /** Advanced shows it only when this pack is on. Packs never hide Simple. */
  pack?: PackId;
  /** DOM hooks, for audit tests and documentation. */
  dom?: readonly string[];
}

export interface PackDef {
  id: PackId;
  label: string;
  blurb: string;
  /** On by default in Advanced. */
  defaultInAdvanced: boolean;
}

export interface ExperienceState {
  tier: Tier;
  /** Effective packs for this state (not the raw overrides). */
  packs: ReadonlySet<PackId>;
  showAllCommands: boolean;
  /** True until the one-time existing-user chooser is answered. */
  legacyChoicePending: boolean;
}

export interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem?(key: string): void;
}

export const TIERS: readonly Tier[] = ["simple", "advanced", "expert"];
export const TIER_KEY = "qos-tier";
export const PACKS_KEY = "qos-packs";
export const SHOW_ALL_KEY = "qos-show-all-commands";
export const LEGACY_GEEK_KEY = "qos-geek-level";
export const TIER_DEFAULT: Tier = "simple";

/** Keys that mean this browser has been used before the tier setting existed. */
const LEGACY_STATE_KEYS = [
  LEGACY_GEEK_KEY,
  "qos-name",
  "qos-joined-rooms",
  "qos-dyncap-state",
  "qos-active-room",
] as const;

export const PACKS: readonly PackDef[] = [
  {
    id: "value",
    label: "Value & notes",
    blurb: "Currencies, promissory notes, receipts and atomic swaps — the room's value surface.",
    defaultInAdvanced: true,
  },
  {
    id: "governance",
    label: "Governance",
    blurb: "Groups, roles, delegation, liquid trust and censure — the room's decision authority.",
    defaultInAdvanced: true,
  },
  {
    id: "automation",
    label: "Automation",
    blurb: "Custom +commands, text and rholang macros, and command scripts.",
    defaultInAdvanced: false,
  },
  {
    id: "agents",
    label: "AI agents",
    blurb: "Add, inspect, fork and revoke the room's AI assistants.",
    defaultInAdvanced: false,
  },
  {
    id: "chain",
    label: "Chain",
    blurb: "rnode, rholang, signing keys and on-chain channel records. Rooms are whole without it.",
    defaultInAdvanced: false,
  },
];

export const ALL_PACKS: readonly PackId[] = PACKS.map((p) => p.id);

export const DEFAULT_ADVANCED_PACKS: readonly PackId[] = PACKS
  .filter((p) => p.defaultInAdvanced)
  .map((p) => p.id);

const packById = new Map<PackId, PackDef>(PACKS.map((p) => [p.id, p]));

export function packDef(id: PackId): PackDef {
  return packById.get(id) ?? { id, label: id, blurb: "", defaultInAdvanced: false };
}

/** The registry. Every `data-feature` in index.html names one of these. */
export const FEATURES: ReadonlyMap<FeatureId, FeatureDef> = new Map<FeatureId, FeatureDef>([
  // Always available, at every tier.
  ["chat", { minTier: "simple", dom: ["#messages", "#msg-input"] }],
  ["name", { minTier: "simple", dom: ["#my-name"] }],
  ["people", { minTier: "simple", dom: ["#peer-list"] }],
  ["files", { minTier: "simple", dom: ["#library-block"] }],
  ["calls", { minTier: "simple", dom: ["#call-bar"] }],
  ["tabs", { minTier: "simple", dom: ["#tab-bar"] }],
  ["connect", { minTier: "simple", dom: ["#connect-btn", "#status-text"] }],
  // The reveal/hide toggle is next to the invite button at every tier: the
  // capability is hidden from the address bar by default, and the control that
  // puts it back (or takes it out again) is never a tier away.
  ["invite", { minTier: "simple", dom: ["#invite-btn", "#hide-btn"] }],
  ["polls", { minTier: "simple", dom: ["#poll-list"] }],
  ["estimates", { minTier: "simple" }],
  // Handing over a task or a decision; "delegation" below is assigning a vote.
  ["handoff", { minTier: "simple" }],
  ["decisions", { minTier: "simple", dom: ["#lemma-list"] }],
  // Sealed ideation and reasoned objections are the trial flow (quantum-os#420 A2).
  ["ideation", { minTier: "simple" }],
  ["consent", { minTier: "simple" }],
  ["bridge", { minTier: "simple" }],
  ["rate", { minTier: "simple", dom: ['[data-rate="true"]'] }],
  ["assistant", { minTier: "simple", dom: ['[data-action="ask"]'] }],
  ["help", { minTier: "simple" }],
  ["settings", { minTier: "simple", dom: ["#settings-btn"] }],
  ["maintenance", { minTier: "simple" }],

  // Advanced core: the responsible non-technical super-user.
  ["chrome", { minTier: "advanced", dom: ["header .tag"] }],
  ["record", { minTier: "advanced" }],
  ["claims", { minTier: "advanced" }],
  ["file-manage", { minTier: "advanced" }],
  ["identity", { minTier: "advanced" }],
  ["channel", { minTier: "advanced" }],
  ["goal", { minTier: "advanced" }],
  ["share", { minTier: "advanced" }],
  ["persist", { minTier: "advanced" }],
  ["wiki", { minTier: "advanced" }],
  ["command-browser", { minTier: "advanced", dom: ['[data-action="commands"]'] }],
  ["other-menu", { minTier: "advanced", dom: ['[data-action="other"]'] }],

  // Advanced packs.
  ["value", { minTier: "advanced", pack: "value" }],
  ["currencies", { minTier: "advanced", pack: "value", dom: ["#currency-list"] }],
  ["notes", { minTier: "advanced", pack: "value", dom: ["#note-list"] }],
  ["governance", { minTier: "advanced", pack: "governance", dom: ["#gov-list"] }],
  ["delegation", { minTier: "advanced", pack: "governance", dom: ["#delegation-summary"] }],
  ["automation", { minTier: "advanced", pack: "automation" }],
  ["commands", { minTier: "advanced", pack: "automation", dom: ["#macro-list"] }],
  ["agents", { minTier: "advanced", pack: "agents" }],
  ["chain", { minTier: "advanced", pack: "chain" }],

  // Expert: the substrate.
  ["peer-id", { minTier: "expert", dom: ["#my-id"] }],
  ["room-id", { minTier: "expert", dom: ["#room-id"] }],
  ["signaling", { minTier: "expert", dom: ["#signal-url", "#stun-url"] }],
  ["share-cap", { minTier: "expert", dom: ["#share-link", "#copy-btn"] }],
  ["room-process", { minTier: "expert", dom: ["#room-process"] }],
  ["app-version", { minTier: "expert", dom: ["#app-version"] }],
  ["capabilities", { minTier: "expert" }],
  ["qlf", { minTier: "expert" }],
  ["qos", { minTier: "expert" }],
  ["diagnostics", { minTier: "expert" }],
  ["dyncap", { minTier: "expert" }],
  ["probe", { minTier: "expert" }],
  ["render", { minTier: "expert" }],
  ["rhoqu", { minTier: "expert" }],
  ["dump", { minTier: "expert" }],
]);

/** Every command name / alias → the surface it belongs to. */
export const COMMAND_FEATURE: Readonly<Record<string, FeatureId>> = {
  help: "help",
  id: "peer-id",
  name: "name",
  password: "identity",
  login: "identity",
  cap: "capabilities",
  grant: "capabilities",
  record: "record",
  file: "file-manage",
  files: "file-manage",
  conn: "diagnostics",
  socket: "diagnostics",
  reset: "diagnostics",
  version: "diagnostics",
  build: "diagnostics",
  ice: "diagnostics",
  zfa: "capabilities",
  braket: "qlf",
  qucalc: "qlf",
  conj: "qlf",
  freq: "qlf",
  "qlf-action": "qlf",
  "zfa-check": "qlf",
  coupling: "qlf",
  search: "qlf",
  solve: "qlf",
  estimate: "estimates",
  delegate: "handoff",
  dump: "dump",
  lemma: "claims",
  request: "claims",
  pass: "claims",
  note: "value",
  poll: "polls",
  forget: "maintenance",
  remove: "maintenance",
  retract: "maintenance",
  rm: "maintenance",
  gov: "governance",
  rdv: "value",
  dyncap: "dyncap",
  agent: "agents",
  agents: "agents",
  ask: "assistant",
  goal: "goal",
  rate: "rate",
  qos: "qos",
  "qos boot-manifest": "qos",
  whoami: "qos",
  dev: "qos",
  pkg: "qos",
  svc: "qos",
  top: "qos",
  dmesg: "qos",
  trace: "qos",
  stat: "qos",
  snapshot: "qos",
  restore: "qos",
  branch: "qos",
  chmod: "qos",
  chown: "qos",
  fs: "qos",
  sh: "qos",
  spawn: "qos",
  bg: "qos",
  exec: "qos",
  fg: "qos",
  jobs: "qos",
  wait: "qos",
  ps: "qos",
  kill: "qos",
  probe: "probe",
  room: "tabs",
  share: "share",
  channel: "channel",
  render: "render",
  animate: "render",
  facil: "agents",
  facilitator: "agents",
  scribe: "agents",
  skeptic: "agents",
  observer: "agents",
  greeter: "agents",
  script: "automation",
  persist: "persist",
  rhoqu: "rhoqu",
  macro: "automation",
  macros: "automation",
  rholang: "chain",
  ballot: "chain",
  decide: "decisions",
  decision: "decisions",
  ideate: "ideation",
  consent: "consent",
  evidence: "consent",
  bridge: "bridge",
  wiki: "wiki",
};

const RANK: Record<Tier, number> = { simple: 0, advanced: 1, expert: 2 };

export function tierRank(t: Tier): number {
  return RANK[t];
}

export function parseTier(v: unknown): Tier | null {
  return v === "simple" || v === "advanced" || v === "expert" ? v : null;
}

export function tierLabel(t: Tier): string {
  return t === "simple" ? "Simple" : t === "advanced" ? "Advanced" : "Expert";
}

export function isPackId(v: unknown): v is PackId {
  return typeof v === "string" && (ALL_PACKS as readonly string[]).includes(v);
}

function defaultStorage(): StorageLike | null {
  try { return typeof localStorage !== "undefined" ? localStorage : null; } catch { return null; }
}

function readPackOverrides(storage: StorageLike): Partial<Record<PackId, boolean>> {
  try {
    const raw = storage.getItem(PACKS_KEY);
    if (!raw) return {};
    const obj = JSON.parse(raw) as Record<string, unknown>;
    if (!obj || typeof obj !== "object") return {};
    const out: Partial<Record<PackId, boolean>> = {};
    for (const id of ALL_PACKS) {
      if (typeof obj[id] === "boolean") out[id] = obj[id] as boolean;
    }
    return out;
  } catch {
    return {};
  }
}

/** Effective packs for a tier, given the stored overrides. */
export function packsForTier(tier: Tier, overrides: Partial<Record<PackId, boolean>> = {}): ReadonlySet<PackId> {
  if (tier === "simple") return new Set();
  if (tier === "expert") return new Set(ALL_PACKS);
  const set = new Set<PackId>(DEFAULT_ADVANCED_PACKS);
  for (const [id, on] of Object.entries(overrides) as [PackId, boolean][]) {
    if (on) set.add(id); else set.delete(id);
  }
  return set;
}

/**
 * Resolve the experience from storage.
 *
 * No `qos-tier` + any legacy browser state means an existing user from before
 * the tier setting: return the pre-selected tier (Simple only for a saved
 * "low", Expert for everything else) with `legacyChoicePending` set so the app
 * can show the one-time chooser. A truly fresh browser starts Simple.
 */
export function resolveExperience(storage: StorageLike | null = defaultStorage()): ExperienceState {
  if (!storage) {
    return { tier: TIER_DEFAULT, packs: packsForTier(TIER_DEFAULT), showAllCommands: false, legacyChoicePending: false };
  }
  const stored = parseTier(storage.getItem(TIER_KEY));
  if (stored) {
    return {
      tier: stored,
      packs: packsForTier(stored, readPackOverrides(storage)),
      showAllCommands: storage.getItem(SHOW_ALL_KEY) === "yes",
      legacyChoicePending: false,
    };
  }
  const legacy = LEGACY_STATE_KEYS.some((k) => {
    try { return storage.getItem(k) !== null; } catch { return false; }
  });
  if (legacy) {
    const geek = storage.getItem(LEGACY_GEEK_KEY);
    const tier: Tier = geek === "low" ? "simple" : "expert";
    return {
      tier,
      packs: packsForTier(tier, readPackOverrides(storage)),
      showAllCommands: storage.getItem(SHOW_ALL_KEY) === "yes",
      legacyChoicePending: true,
    };
  }
  return { tier: "simple", packs: packsForTier("simple"), showAllCommands: false, legacyChoicePending: false };
}

export function saveExperience(exp: ExperienceState, storage: StorageLike | null = defaultStorage()): void {
  if (!storage) return;
  try {
    storage.setItem(TIER_KEY, exp.tier);
    if (exp.tier === "advanced") {
      const overrides: Partial<Record<PackId, boolean>> = {};
      for (const id of ALL_PACKS) {
        const on = exp.packs.has(id);
        if (on !== packDef(id).defaultInAdvanced) overrides[id] = on;
      }
      storage.setItem(PACKS_KEY, JSON.stringify(overrides));
    } else if (storage.removeItem) {
      storage.removeItem(PACKS_KEY);
    } else {
      storage.setItem(PACKS_KEY, "");
    }
    storage.setItem(SHOW_ALL_KEY, exp.showAllCommands ? "yes" : "");
    // One-release mirror for an old cached bundle. high was medium's page.
    storage.setItem(LEGACY_GEEK_KEY, exp.tier === "simple" ? "low" : exp.tier === "advanced" ? "medium" : "high");
  } catch { /* storage refused: the choice still applies for this visit */ }
}

/** A new state at `tier`, keeping the user's Advanced pack choices where it can. */
export function withTier(exp: ExperienceState, tier: Tier): ExperienceState {
  let packs: ReadonlySet<PackId>;
  if (tier === exp.tier) packs = exp.packs;
  else if (tier === "advanced" && exp.tier !== "advanced") packs = new Set(DEFAULT_ADVANCED_PACKS);
  else packs = packsForTier(tier);
  return { ...exp, tier, packs, legacyChoicePending: false };
}

export function withPack(exp: ExperienceState, id: PackId, on: boolean): ExperienceState {
  const packs = new Set(exp.packs);
  if (on) packs.add(id); else packs.delete(id);
  return { ...exp, packs };
}

export function withShowAllCommands(exp: ExperienceState, on: boolean): ExperienceState {
  return { ...exp, showAllCommands: on };
}

/** An all-on state, used by the palette's default provider and tests. */
export const EXPERT_EXPERIENCE: ExperienceState = {
  tier: "expert",
  packs: new Set(ALL_PACKS),
  showAllCommands: true,
  legacyChoicePending: false,
};

export function featureVisible(id: FeatureId, exp: ExperienceState): boolean {
  const f = FEATURES.get(id);
  if (!f) return exp.tier === "expert";       // fail closed: unaudited = Expert
  if (exp.tier === "expert") return true;
  if (exp.tier === "simple") return f.minTier === "simple";
  // Advanced: Simple surfaces always; Expert surfaces never; Advanced surfaces
  // when their pack is on (or when they have no pack).
  if (f.minTier === "simple") return true;
  if (f.minTier === "expert") return false;
  return !f.pack || exp.packs.has(f.pack);
}

export function commandVisible(cmd: string, exp: ExperienceState, all = false): boolean {
  if (all || exp.showAllCommands || exp.tier === "expert") return true;
  const feature = COMMAND_FEATURE[cmd];
  if (!feature) return false;                  // fail closed for Simple/Advanced
  return featureVisible(feature, exp);
}

/** The minimum tier for a feature, for DOM annotations. */
export function minTierFor(id: FeatureId): Tier {
  return FEATURES.get(id)?.minTier ?? "expert";
}

/**
 * Apply a state to the document: set `data-tier`, and toggle `.qos-hidden` on
 * every `[data-feature]`. An element with `data-has-content="true"` stays
 * visible even when its pack is off — inbound notes and groups are never lost.
 * The static `data-tier-min`/`data-tier-max` rules in index.html handle the
 * first paint; this function handles packs and everything after init.
 */
export function applyExperienceToDocument(exp: ExperienceState, doc: Document = document): void {
  if (!doc?.documentElement) return;
  doc.documentElement.dataset.tier = exp.tier;
  doc.documentElement.dataset.packs = ALL_PACKS.filter((id) => exp.packs.has(id)).join(" ");
  const nodes = Array.from(doc.querySelectorAll<HTMLElement>("[data-feature]"));
  for (const el of nodes) {
    const ids = (el.dataset.feature ?? "").split(/\s+/).filter(Boolean);
    const on = ids.some((id) => featureVisible(id, exp)) || el.dataset.hasContent === "true";
    el.classList.toggle("qos-hidden", !on);
  }
}

/** Filter a command list (any `{name}` objects) to what this state offers. */
export function visibleCommands<T extends { name: string }>(cmds: readonly T[], exp: ExperienceState, all = false): T[] {
  return cmds.filter((c) => commandVisible(c.name, exp, all));
}
