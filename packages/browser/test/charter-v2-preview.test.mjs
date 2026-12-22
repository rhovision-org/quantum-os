import assert from "node:assert/strict";
import { parseCharterV2PreviewRule } from "../src/charter-v2-preview.js";

assert.deepEqual(parseCharterV2PreviewRule(["--rule", "simple-majority"]),
  { id: "simple-majority", version: 1, settings: {} });
for (const denominator of [4, 2]) {
  assert.deepEqual(parseCharterV2PreviewRule(["--rule", "majority-with-quorum", "--quorum", `1/${denominator}`]),
    { id: "majority-with-quorum", version: 1, settings: { quorum: { numerator: 1, denominator } } });
}
for (const args of [
  [], ["--rule"], ["--rule", "consent-no-turnout"], ["--rule", "majority-with-quorum"],
  ["--rule", "simple-majority", "--quorum", "1/2"],
  ["--rule", "simple-majority", "--rule", "simple-majority"],
  ...["0/1", "2/1", "1/0", "1/02", "-1/2", "1.5/2", "1/9007199254740992"].map(
    share => ["--rule", "majority-with-quorum", "--quorum", share]),
]) {
  assert.throws(() => parseCharterV2PreviewRule(args), /explicit rule/);
}
console.log("PASS explicit, preview-only charter-v2 rule syntax");
