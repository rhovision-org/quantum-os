// factorial-manifest.selftest.mjs — offline checks for preregistration manifests.
//
//   node scripts/qos-cli/factorial-manifest.selftest.mjs

import {
  FACTORIAL_CONDITIONS,
  manifestDigest,
  validateManifest,
} from "./factorial-manifest.mjs";

let pass = 0;
let fail = 0;
const ok = (label, cond, detail = "") => {
  if (cond) {
    pass++;
    console.log(`  ok   ${label}`);
  } else {
    fail++;
    console.log(`  FAIL ${label}${detail ? `  (${detail})` : ""}`);
  }
};

function validManifest() {
  return {
    schema: "qos.factorial/v1",
    frozen: true,
    preregisteredAt: "2026-12-02T00:00:00Z",
    design: {
      memory: ["rag", "listener"],
      candidates: ["single", "multiple"],
      closure: ["model", "verifier"],
    },
    conditions: [...FACTORIAL_CONDITIONS],
    tasks: [
      {
        id: "arithmetic-001",
        prompt: "2+2",
        verifier: { kind: "arithmetic", expression: "2+2", expected: 4 },
        memories: [],
      },
    ],
    outcomes: ["verifiedAccuracy", "tokensPerVerified", "callsPerVerified"],
    analysisPlan: "Paired contrasts at matched task and seed; report Wilson intervals and negatives.",
  };
}

const good = validateManifest(validManifest());
ok("a frozen complete manifest is valid", good.ok, JSON.stringify(good.errors));
ok("manifest digest is sha256", /^sha256:[0-9a-f]{64}$/.test(good.digest), good.digest);

const a = manifestDigest(validManifest());
const b = manifestDigest({ ...validManifest(), tasks: [...validManifest().tasks] });
ok("digest is stable across key order", a === b);

const changed = validManifest();
changed.tasks[0].prompt = "3+3";
ok("digest changes when the item bank changes", manifestDigest(changed) !== a);

const draft = validManifest();
draft.frozen = false;
const draftResult = validateManifest(draft);
ok("unfrozen manifests are refused", !draftResult.ok && draftResult.errors.some((e) => /frozen/.test(e)));

const missingTask = validManifest();
missingTask.tasks = [];
ok("empty item banks are refused", !validateManifest(missingTask).ok);

const missingVerifier = validManifest();
delete missingVerifier.tasks[0].verifier;
ok("tasks without verifiers are refused", !validateManifest(missingVerifier).ok);

const missingCondition = validManifest();
missingCondition.conditions = missingCondition.conditions.slice(0, -1);
ok("incomplete factorial condition lists are refused", !validateManifest(missingCondition).ok);

const duplicate = validManifest();
duplicate.conditions.push(duplicate.conditions[0]);
ok("duplicate condition names are refused", !validateManifest(duplicate).ok);

const missingOutcome = validManifest();
missingOutcome.outcomes = ["verifiedAccuracy"];
ok("missing efficiency outcomes are refused", !validateManifest(missingOutcome).ok);

console.log(`\n${fail === 0 ? "PASS" : "FAIL"}: factorial-manifest.selftest.mjs — ${pass} passed, ${fail} failed`);
process.exit(fail === 0 ? 0 : 1);
