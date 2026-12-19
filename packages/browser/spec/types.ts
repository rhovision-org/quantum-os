// types.ts — shapes for the state-management specification registry.
//
// This directory is test-only: the app never imports it. The registry pins the
// normative clauses in docs/state-management.md to evidence, gaps and decidable
// checks so the specification cannot silently drift from itself or overclaim.

export type ClauseGroup = "L" | "P" | "U" | "C" | "T";

export type ConformanceVerdict = "met" | "partial" | "violated" | "unverified";

export type EvidenceKind = "check" | "test" | "inspection" | "proof";

/** A file and a literal that must occur exactly once in it (T-LOCATE). */
export interface TestLocator {
  file: string;
  contains: string;
}

export interface Clause {
  id: string;
  title: string;
  group: ClauseGroup;
  statement: string;
  dependsOn?: string[];
}

export interface ConformanceRecord {
  clauseId: string;
  verdict: ConformanceVerdict;
  kind: EvidenceKind;
  /** Required for `met`; may be present for other verdicts. */
  checkIds?: string[];
  locators?: TestLocator[];
  note?: string;
}

export interface GapRecord {
  id: string;
  clauses: string[];
  summary: string;
  consequence: string;
  /** Negative evidence: a locator showing the observed violation. */
  locator: TestLocator;
  resolution?: string;
}

export interface Exemption {
  reason: string;
  owner: string;
  paths: string[];
}

export interface CheckSpec {
  id: string;
  title: string;
  /** The finite predicate this check decides — no more. */
  predicate: string;
  scope: string[];
  /**
   * `whole-clause` is the only coverage that may support a `met` verdict;
   * `partial` checks can only inform `partial` or gaps.
   */
  coverage: "whole-clause" | "partial";
  covers: string[];
  exemptions: Exemption[];
}

export interface StorageKeySpec {
  /** Exact key, or a prefix ending in `*`. */
  pattern: string;
  scope: "per-room" | "per-browser" | "session";
  role: string;
  /** Files permitted to read/write this key. */
  owners: string[];
  /** Atomic-unit / multi-key exception description, when applicable. */
  atomicUnit?: string;
}

export interface MirrorPair {
  canonical: string;
  port: string;
  parityTest?: TestLocator;
  note: string;
}

export interface AliasBanConfig {
  paths: string[];
  patterns: string[];
  note: string;
}

export interface SpecScopeConfig {
  pureModules: string[];
  forbiddenPureImports: string[];
  storageScanRoots: string[];
  storageKeys: StorageKeySpec[];
  mirrors: MirrorPair[];
  aliasBan: AliasBanConfig;
  retiredClauseIds: string[];
}


export type StateClass =
  | "authoritative-domain"
  | "persisted-replica"
  | "transport-session"
  | "derived"
  | "ephemeral-ui"
  | "async-job";

export type StateScope = "per-room" | "per-browser" | "per-daemon" | "signaling" | "chain";

export interface StateOwnerSpec {
  id: string;
  /** Production module that owns transitions for the cell. */
  file: string;
  /** Logical cell name inside the owner module. */
  cell: string;
  scope: StateScope;
  stateClass: StateClass;
  /** Record kinds from `records` that this owner persists. */
  records?: string[];
  /** Surface ids from `surfaces` that project this cell. */
  surfaces?: string[];
}

export interface RecordKindSpec {
  kind: string;
  /** Declared storage key pattern (must match a storageKeys entry). */
  keyPattern: string;
  version: number;
  atomicUnit: string;
  ownerFile: string;
  /** Locator for the record spec declaration. */
  locator: TestLocator;
}

export interface UiSurfaceSpec {
  id: string;
  /** Production module owning the projection (or host wiring). */
  ownerFile: string;
  /** Locator for the pure projection declaration. */
  projection: TestLocator;
  /** At least one conformance scenario locator for this surface. */
  scenarios: TestLocator[];
}

export interface SpecManifest {
  stateOwners: StateOwnerSpec[];
  records: RecordKindSpec[];
  surfaces: UiSurfaceSpec[];
}

export type ExperienceLevel = "simple" | "advanced" | "expert";

export interface ParticipationRequirement {
  id: string;
  text: string;
}

export interface ParticipationStory {
  id: string;
  level: ExperienceLevel;
  /** Requirement ids this story demonstrates in the real browser. */
  requirementIds: string[];
  /** One-sentence user story at this Experience level. */
  statement: string;
  /** Locator for the real-browser Playwright story (not a pure/projection test). */
  test: TestLocator;
}

export interface ParticipationModuleSpec {
  id: string;
  title: string;
  /** Why the module is shaped this way; stories are part of this justification. */
  justification: string;
  requirements: ParticipationRequirement[];
  /** Exactly one story for each of simple, advanced, expert. */
  stories: ParticipationStory[];
  /** Registered UI surface ids (spec/manifest.ts) this module owns or projects. */
  surfaces: string[];
}
