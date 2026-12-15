// checks.ts — the decidable source checks and their declared predicates.

import type { CheckSpec } from "./types.js";

export const CHECKS: CheckSpec[] = [
  {
    id: "purity",
    title: "Registered pure modules are syntactically free of ambient effects",
    predicate:
      "For each file in scope.pureModules: after removing comments, the file must not import a "
      + "forbidden state owner, contain storage/network/clock/random/crypto/DOM API references, "
      + "or declare a top-level `let`/`var` binding.",
    scope: ["packages/browser/spec/scopes.ts"],
    coverage: "partial",
    covers: ["L-PURE"],
    exemptions: [],
  },
  {
    id: "storage-keys",
    title: "Direct browser storage keys are registered with declared owners",
    predicate:
      "For every scanned source file, every direct localStorage/sessionStorage getItem/setItem/"
      + "removeItem call must have a literal, template-literal-prefix, or same-file-const-resolvable "
      + "key matching a registered pattern whose owners include the file. Calls whose key cannot be "
      + "resolved are findings.",
    scope: ["packages/browser/src", "scripts/qos-cli", "packages/signaling/src"],
    coverage: "partial",
    covers: ["L-PERSIST", "C-STORAGE"],
    exemptions: [],
  },
  {
    id: "mirrors",
    title: "Registered mirrors name existing canonical/port files and parity evidence",
    predicate:
      "Each mirror pair's canonical and port files exist; if parityTest is declared its locator "
      + "resolves uniquely; a pair with no parity test is reported as a finding.",
    scope: ["packages/browser/spec/scopes.ts"],
    coverage: "partial",
    covers: ["L-MIRROR", "C-MIRROR"],
    exemptions: [],
  },
  {
    id: "state-manifest",
    title: "Migrated state owners, records, and UI surfaces are declared and locatable",
    predicate:
      "Every manifest state owner, record kind and surface has a unique id, an existing owner file, "
      + "valid scope/class; each record keyPattern matches a registered storageKeys pattern and its "
      + "owner is an allowed owner; each record/projection/scenario locator resolves uniquely, and "
      + "every surface has at least one scenario locator in the state test suite.",
    scope: ["packages/browser/spec/manifest.ts"],
    coverage: "partial",
    covers: ["L-CLASS", "L-OWN", "T-LOCATE"],
    exemptions: [],
  },
  {
    id: "participation",
    title: "Core participation modules have per-level real-browser stories and surface coverage",
    predicate:
      "Every module in spec/participation.ts has unique requirement ids and exactly one story for "
      + "simple, advanced and expert; every story's requirementIds reference its module's requirements "
      + "and its test locator resolves uniquely to a Playwright spec under packages/browser/test/ux/; "
      + "every module surface is a registered manifest surface and every manifest surface belongs to at least one module.",
    scope: ["packages/browser/spec/participation.ts", "packages/browser/test/ux", "docs/participation.md"],
    coverage: "partial",
    covers: ["U-LOCAL", "U-SNAPSHOT", "U-COMPOSE", "U-ERROR", "L-PERSIST", "C-STORAGE"],
    exemptions: [],
  },
  {
    id: "alias-ban",
    title: "Migrated areas do not introduce active-room module alias anchors",
    predicate:
      "Every line of files under scope.aliasBan.paths matching one of the declared active-room "
      + "alias patterns is a finding. Existing findings are baselined; a new match fails CI.",
    scope: ["packages/browser/src"],
    coverage: "partial",
    covers: ["L-SCOPE", "U-SCOPE"],
    exemptions: [],
  },
];
