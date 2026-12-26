// Harness unit test only: recorded expected-value stubs; no arithmetic or WASM qualification.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { checkVectors } from "./conformance.mjs";
const {vectors} = JSON.parse(readFileSync(new URL("../../crates/mre-core/tests/qlf_vectors.json", import.meta.url), "utf8"));
const fixtureMap = new Map(vectors.map(v => [JSON.stringify([v.prior, v.p_E_given_H, v.p_E_given_notH]), v]));
const recorded = (p,a,b) => {
  const v = fixtureMap.get(JSON.stringify([p,a,b]));
  return JSON.stringify({
    evidence: v.evidence, posteriorGivenE: v.posterior_given_E,
    posteriorGivenNotE: v.posterior_given_notE,
  });
};
assert.deepEqual(checkVectors(recorded, vectors), {total: 12, passed: 12, failures: []});
assert.equal(checkVectors(() => "{}", vectors).passed, 0);
assert.equal(checkVectors(() => {throw Error("unavailable")}, vectors).passed, 0);
assert.throws(() => checkVectors(recorded, vectors.slice(1)));
console.log("PASS: 4 harness-only fixture assertions. No calculation or WASM tested.");
