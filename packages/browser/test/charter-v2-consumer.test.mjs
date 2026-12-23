import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";

const bundle = await build({
  stdin: {
    contents: 'export * from "./src/charter-v2-consumer.ts"; ' +
      'export { charterProposalId, revAddressFromPublicKey, signCharterAuthorization } from "./src/charter-chain.js"; ' +
      'export { readCharterStatusByHash } from "./src/charter-rhogov.js";',
    resolveDir: fileURLToPath(new URL("../", import.meta.url)),
    loader: "ts",
  },
  bundle: true, format: "esm", platform: "node", write: false,
});
const m = await import("data:text/javascript;base64," + Buffer.from(bundle.outputFiles[0].text).toString("base64"));
const fixture = JSON.parse(readFileSync(new URL("../../../contract/success-charter-1-vector.json", import.meta.url), "utf8"));
const vectors = JSON.parse(readFileSync(new URL("../../../contract/success-charter-2-vector.json", import.meta.url), "utf8"));
const sign = hash => m.signCharterAuthorization(hash, fixture.content.proposer, "01".repeat(32));
const addr = m.revAddressFromPublicKey(sign(fixture.charterHash).split(":")[2]);
const groupId = fixture.content.group.id;
const members = [{ anchor: fixture.content.proposer, revAddr: addr, role: "admin" }];
const voters = [addr];
const observe = artifact => ({
  id: m.charterProposalId(artifact.charterHash), gid: groupId,
  title: m.encodeQosCharterReferenceV2(artifact, voters).title,
  mode: "approval", options: ["approve", "reject", "abstain"], status: "closed",
  voters, guests: [], rollLog: [],
});
const oldFetch = globalThis.fetch;
let calls = 0;
globalThis.fetch = async () => { calls++; throw new Error("unexpected transport"); };
try {
  const signed = vectors.cases.map(row => {
    const { content, charterHash } = m.buildQosCharterV2(fixture.content, row.rule);
    assert.equal(charterHash, row.charterHash);
    const artifact = { ...content, charterHash, signatures: [sign(charterHash)] };
    const observation = observe(artifact);
    const ctx = { groupId, charterHash, members };
    assert.deepEqual(m.readQosCharterReferenceV2(observation, artifact, ctx),
      { status: "pending", charterHash, ruleVerified: true, rule: row.rule });
    const { rollLog: _missing, ...fresh } = observation;
    const freshStatus = m.readQosCharterReferenceV2(fresh, artifact, ctx);
    assert.equal(freshStatus.status, "pending");
    assert.equal(freshStatus.ruleVerified, true);
    assert.equal(freshStatus.rollHistory, "not-reported");
    assert.equal(freshStatus.openingEvidence, "unverified");
    assert.throws(() => m.readQosCharterReferenceV2({ ...fresh, rollLog: [{}] }, artifact, ctx));
    assert.deepEqual(m.readQosCharterReferenceV2(observation, null, { groupId, charterHash }),
      { status: "pending", charterHash, ruleVerified: false });
    assert.throws(() => m.readQosCharterReferenceV2(observation, artifact,
      { ...ctx, members: [{ ...members[0], role: "member" }] }), /admin|wallet/i);
    assert.throws(() => m.readQosCharterReferenceV2({ ...observation, id: "unexpected" }, null, ctx),
      /proposal or group/);
    return artifact;
  });
  const [, low, high] = signed;
  const stale = { ...high, signatures: low.signatures };
  assert.throws(() => m.readQosCharterReferenceV2(observe(stale), stale,
    { groupId, charterHash: stale.charterHash, members }), /signature|wallet/i);
  assert.equal(calls, 0);
  console.log("PASS QOS v2 consumer verifies exact content and independent wallet authorization; no transport");

  const observed = observe(low);
  const { id, rollLog, ...record } = observed; // Issue/4 omits these on a fresh stored row.
  record.voters = Object.fromEntries(observed.voters.map(v => [v, true]));
  record.guests = {};
  let issueReads = 0;
  globalThis.fetch = async (url, options) => {
    const path = new URL(url).pathname;
    if (path === "/api/blocks/1" && options.method === "GET")
      return { ok: true, json: async () => [] };
    assert.equal(path, "/api/explore-deploy");
    assert.equal(options.method, "POST");
    assert.ok(JSON.parse(options.body).includes("issueOf"));
    issueReads++;
    return { ok: true, text: async () => JSON.stringify({ expr: [record] }) };
  };
  const pending = await m.readCharterStatusByHash("https://fixture.invalid", "rho:id:fixture", low.charterHash, groupId);
  assert.equal(pending.status, "pending");
  assert.equal(pending.ruleVerified, false);
  assert.equal(pending.proposalId, id);
  assert.equal(issueReads, 1);
  await assert.rejects(m.readCharterStatusByHash("https://fixture.invalid", "rho:id:fixture", low.charterHash, "wrong-group"));
  record.voters = { [addr]: false };
  await assert.rejects(m.readCharterStatusByHash("https://fixture.invalid", "rho:id:fixture", low.charterHash, groupId),
    /roll/);
  console.log("PASS QOS v2 status dispatch uses only observed metadata, never a send");
} finally {
  globalThis.fetch = oldFetch;
}
