import { FACTORIAL_CONDITIONS, manifestDigest } from "./factorial-manifest.mjs";

export const ARMS = Object.freeze([...FACTORIAL_CONDITIONS, "direct"]);
const makeTask = (id, text, expected) => ({
  id, prompt: text + " Return just the answer, without explanation.",
  memories: [], verifier: { kind: "exact-string", expected },
});
export const PILOT = {
  schema: "qos.factorial/v1", frozen: false, purpose: "offline-harness-pilot",
  design: { memory: ["rag", "listener"], candidates: ["single", "multiple"], closure: ["model", "verifier"] },
  conditions: [...FACTORIAL_CONDITIONS],
  tasks: [
    makeTask("xor", "Compute 1 XOR 1 XOR 1.", "1"),
    makeTask("same-source", "A saw the event; B and C both copied A's account. How many independent observations are there?", "1"),
    makeTask("lost-reply", "The owner recorded the unique committed receipt R7 before a client lost the reply. Which receipt ID should a fresh client recover?", "R7"),
    makeTask("closure", "A need and an offer are finalized; fulfillment is missing. Which state applies: pending or closed?", "pending"),
  ],
  outcomes: ["verifiedAccuracy", "tokensPerVerified", "callsPerVerified"],
  analysisPlan: "Synthetic fixture checks only; no model performance estimates or formal preregistration.",
};

export function pilotPlan() {
  const digest = manifestDigest(PILOT);
  return PILOT.tasks.flatMap(({ id }) => ARMS.map(arm => ({ digest, id, arm, replicate: 0 })));
}

function key({ id, arm, replicate }) {
  return JSON.stringify([id, arm, replicate]);
}

// Keep the scorer blind to arm, controller verdicts, and resource usage.
function verified(verifier, answer) {
  return typeof answer === "string" && answer.trim() === verifier.expected;
}

export function scorePilot(rows) {
  if (!Array.isArray(rows)) throw new TypeError("expected an array of synthetic outputs");
  const plan = pilotPlan();
  const expected = new Map(plan.map(row => [key(row), row]));
  const observed = new Map();
  for (const row of rows) {
    if (!row || row.source !== "synthetic-fixture" || row.digest !== plan[0].digest) {
      throw new Error("expected synthetic fixture provenance and matching pilot digest");
    }
    const k = key(row);
    if (!expected.has(k)) throw new Error("unplanned pilot output: " + k);
    if (observed.has(k)) throw new Error("duplicate pilot output: " + k);
    observed.set(k, row.answer);
  }
  if (observed.size !== expected.size) throw new Error("missing pilot outputs");
  const verifiers = new Map(PILOT.tasks.map(task => [task.id, task.verifier]));
  return plan.map(row => ({
    ...row, verified: verified(verifiers.get(row.id), observed.get(key(row))),
  }));
}
