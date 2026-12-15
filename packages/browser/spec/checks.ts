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
