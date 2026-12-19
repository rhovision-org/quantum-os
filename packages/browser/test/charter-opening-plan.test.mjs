import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";

const bundle = await build({
  stdin: {
    contents: [
      'export { charterOpeningPlan } from "./src/charter-opening-plan.js";',
      'export { opening } from "./src/charter-policy.js";',
      'export { projectLegacySuccessCharterBody } from "./src/success-charter.ts";',
      'export { buildQosCharterV2 } from "./src/charter-v2-consumer.ts";',
      'export { signCharterAuthorization, charterProposalId } from "./src/charter-chain.js";',
      'export { openIssueProgram } from "./src/rgov-core.js";',
    ].join("\n"),
    resolveDir: fileURLToPath(new URL("../", import.meta.url)), loader: "ts",
  },
  bundle: true, format: "esm", platform: "node", write: false,
});
const priorFetch = globalThis.fetch;
let fetches = 0;
globalThis.fetch = () => { fetches++; throw new Error("opening plan must not use transport"); };
try {
  const m = await import("data:text/javascript;base64," + Buffer.from(bundle.outputFiles[0].text).toString("base64"));
  const read = name => JSON.parse(readFileSync(new URL("../../../contract/" + name, import.meta.url), "utf8"));
  const v1 = read("success-charter-1-vector.json");
  const v2 = read("success-charter-2-vector.json");
  const legacy = {
    ...v1.content, charterHash: v1.charterHash,
    signatures: [m.signCharterAuthorization(v1.charterHash, v1.content.proposer, "01".repeat(32))],
  };
  const makeTerm = (artifact, plan) => m.openIssueProgram(
    "rho:id:fixture", m.charterProposalId(artifact.charterHash), artifact.group.id,
    plan.title, plan.mode, plan.options, plan.voters,
  );
  const legacyPlan = m.opening(legacy, v2.voters);
  const { mode, ...openingWithoutMode } = m.charterOpeningPlan(legacy, v2.voters);
  assert.equal(mode, "approval");
  assert.equal(JSON.stringify(openingWithoutMode), JSON.stringify(legacyPlan));
  assert.equal(makeTerm(legacy, { mode, ...openingWithoutMode }),
    makeTerm(legacy, { ...legacyPlan, mode: "approval" }));
  assert.throws(() => m.charterOpeningPlan({ ...legacy, charterRule: v2.cases[0].rule }, v2.voters),
    /explicit charterRule/);

  const titles = new Set();
  for (const row of v2.cases) {
    const { content, charterHash } = m.buildQosCharterV2(v1.content, row.rule);
    assert.equal(charterHash, row.charterHash);
    const artifact = { ...content, charterHash, signatures: [row.fixtureSignature] };
    const fromPreview = m.charterOpeningPlan(artifact, v2.voters, m.projectLegacySuccessCharterBody);
    const fromReadBack = m.charterOpeningPlan(artifact, [...v2.voters].reverse(), m.projectLegacySuccessCharterBody);
    assert.equal(fromPreview.mode, "approval");
    assert.deepEqual(fromPreview.options, ["approve", "reject", "abstain"]);
    assert.deepEqual(fromPreview.voters, ["a", "b", "c"]);
    assert.ok(Object.isFrozen(fromPreview) && Object.isFrozen(fromPreview.voters));
    assert.equal(fromPreview.locator, row.locator);
    assert.equal(createHash("sha256").update(fromPreview.title).digest("hex"), row.titleSha256);
    assert.equal(makeTerm(artifact, fromPreview), makeTerm(artifact, fromReadBack));
    assert.deepEqual(JSON.parse(decodeURIComponent(fromPreview.title.slice("qos/charter-ref/2:".length))).rule, row.rule);
    titles.add(fromPreview.title);
    assert.throws(() => m.charterOpeningPlan(artifact, v2.voters), /invalid base charter/);
    assert.throws(() => m.charterOpeningPlan(artifact, ["a", "a"], m.projectLegacySuccessCharterBody),
      /invalid or empty charter electorate/);
    assert.throws(() => m.charterOpeningPlan({ ...artifact, charterHash: "f".repeat(64) }, v2.voters,
      m.projectLegacySuccessCharterBody), /charter hash mismatch/);
    assert.throws(() => m.charterOpeningPlan({ ...artifact, charterRule: { ...row.rule, id: "unsupported" } },
      v2.voters, m.projectLegacySuccessCharterBody), /unsupported charter rule/);
  }
  assert.equal(titles.size, v2.cases.length);
  assert.throws(() => m.charterOpeningPlan({ ...legacy, version: 2 }, v2.voters), /unsupported charter opening version/);
  assert.equal(fetches, 0);
  console.log("PASS legacy plan and term byte parity; all three v2 known answers, same reconstructed terms, fail-closed boundaries, no transport");
} finally {
  globalThis.fetch = priorFetch;
}
