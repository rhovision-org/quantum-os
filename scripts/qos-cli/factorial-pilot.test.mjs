import assert from "node:assert/strict";
import test from "node:test";
import { ARMS, PILOT, pilotPlan, scorePilot } from "./factorial-pilot.mjs";
import { validateManifest } from "./factorial-manifest.mjs";

const rows = () => pilotPlan().map(row => ({
  ...row, source: "synthetic-fixture",
  answer: PILOT.tasks.find(task => task.id === row.id).verifier.expected,
}));

test("covers the eight factorial arms and external baseline for every pilot item", () => {
  assert.equal(new Set(ARMS).size, 9);
  assert.equal(new Set(pilotPlan().map(row => JSON.stringify([row.id, row.arm]))).size, 36);
  assert.ok(scorePilot(rows().reverse()).every(row => row.verified));
});

test("scoring ignores the condition's own verdict and requires the exact answer", () => {
  const samples = rows();
  samples[0].answer = "incorrect: 1";
  samples[0].controllerVerified = true;
  samples[1].controllerVerified = false;
  assert.equal(scorePilot(samples)[0].verified, false);
  assert.equal(scorePilot(samples)[1].verified, true);
});

test("fails closed for missing, repeated, unknown, or mismatched outputs", () => {
  const samples = rows();
  assert.throws(() => scorePilot(samples.slice(1)), /missing/);
  assert.throws(() => scorePilot([...samples, samples[0]]), /duplicate/);
  assert.throws(() => scorePilot([{ ...samples[0], arm: "unknown" }, ...samples.slice(1)]), /unplanned/);
  assert.throws(() => scorePilot([{ ...samples[0], digest: "wrong" }, ...samples.slice(1)]), /digest/);
  assert.throws(() => scorePilot([{ ...samples[0], source: "live" }, ...samples.slice(1)]), /synthetic/);
});

test("the public fixture cannot pass as a frozen preregistration", () => {
  assert.equal(validateManifest(PILOT).ok, false);
  assert.equal(PILOT.frozen, false);
});
