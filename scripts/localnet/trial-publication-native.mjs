// Module-level A3 acceptance on a fresh GitHub Actions loopback node.
// Nothing here contacts or represents the public Playground.
// To reproduce an existing PR result, re-run its Trial publication native
// workflow in GitHub Actions and download a3-native-publication-evidence.
// The workflow runs this script with a fresh disposable loopback node; a
// plain local invocation is intentionally unsupported.
// SHA256SUMS checks the bytes emitted by this same run. It is not an
// independent witness of publication or finality.
import assert from "node:assert/strict";
import { createECDH, createHash } from "node:crypto";
import { lstatSync, readFileSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const pin = "f2806bdd028259135a90d52fc80eda35b7446709";
const loop = "http://127.0.0.1:40403";
const cap = /^[a-f0-9]{64}$/;
const publicationDir = join(process.env.RUNNER_TEMP || "", "qos-a3-publication-native");
assert.equal(process.env.GITHUB_ACTIONS, "true");
assert.ok(process.env.RUNNER_TEMP?.startsWith("/"));
assert.equal(process.env.QOS_RNODE_DATA, publicationDir);
assert.ok(lstatSync(publicationDir).isDirectory(), "dedicated fixture data required");
assert.equal(process.env.QOS_D1_SOURCE, pin);
assert.match(process.env.QOS_D1_BINARY_SHA256 || "", cap);
assert.match(process.env.QOS_HEAD_SHA || "", /^[a-f0-9]{40}$/);

const browser = new URL("../../packages/browser/", import.meta.url);
const {build} = createRequire(new URL("package.json", browser))("esbuild");
const artifacts = new Map();
const report = {
  schema: "qos-trial-publication-native/1",
  scope: "single disposable loopback native node; not hosted UI or public Playground",
  head: process.env.QOS_HEAD_SHA, source: pin, binarySha256: process.env.QOS_D1_BINARY_SHA256,
  independentFinalityVerified: false, registryBindingVerified: false, publicPlaygroundVerified: false,
  stages: [],
};
const sha256 = text => createHash("sha256").update(text).digest("hex");
const stage = (name, data = {}) => {
  report.stages.push({name, ...data});
  console.log("A3_PUBLICATION", name, JSON.stringify(data));
};
function artifact(name, value) {
  const text = JSON.stringify(value, null, 2) + "\n";
  assert.ok(Buffer.byteLength(text) <= 8 * 1024 * 1024, "artifact exceeds fixture budget");
  artifacts.set(name, sha256(text));
  writeFileSync(name, text, {mode: 0o600});
}
const originalFetch = globalThis.fetch;
const native = (path, options = {}) => originalFetch(loop + path, {
  signal: AbortSignal.timeout(7000), ...options, redirect: "error",
});
async function get(path) {
  const response = await native(path);
  assert.ok(response.ok, "GET " + path + " HTTP " + response.status);
  return response.json();
}
async function settle(sig) {
  let last = "not observed";
  for (let i = 0; i < 60; i++) {
    const row = await get("/api/v1/deploy-settlement/" + sig).catch(e => {
      last = String(e);
      return null;
    });
    if (row?.deployId === sig && row.finalized === true) {
      assert.equal(row.stage, "finalizedSuccess");
      assert.equal(row.settlementConfirmed, true);
      assert.match(row.blockHash, cap);
      return row;
    }
    if (row) last = String(row.stage);
    await new Promise(resolve => setTimeout(resolve, 1500));
  }
  assert.fail("finalizedSuccess not observed: " + last);
}
const submitBody = (data, signed) => ({data, ...signed, sigAlgorithm:"secp256k1"});
const post = body => ({method: "POST", headers: {"content-type":"application/json"},
  body: JSON.stringify(body), signal: AbortSignal.timeout(10000)});
async function accepted(response, signature) {
  assert.ok(response.ok, "deploy HTTP " + response.status);
  const body = await response.json();
  assert.equal(typeof body, "string");
  assert.equal(body.match(/^Success!\s*DeployId is:\s*([a-f0-9]+)\s*$/i)?.[1].toLowerCase(),
    signature, "native acceptance must name this exact signature");
}
const map = new Map();
const storage = {getItem: k => map.get(k) ?? null, setItem: (k, v) => map.set(k, v), removeItem: k => map.delete(k)};
let tail = Promise.resolve();
const locks = {request: (_key, fn) => {
  const next = tail.then(fn);
  tail = next.catch(() => {});
  return next;
}};
const journalPath = join(process.env.RUNNER_TEMP, "qos-a3-publication-journal.json");
function journal() {
  const read = () => {
    try { return JSON.parse(readFileSync(journalPath, "utf8")); }
    catch (e) { if (e.code === "ENOENT") return {}; throw e; }
  };
  return {getItem: key => read()[key] ?? null, setItem: (key, value) =>
    writeFileSync(journalPath, JSON.stringify({...read(), [key]:value}), {mode:0o600})};
}

let faucetPosts = 0, installPosts = 0, decisionPosts = 0;
try {
  const E = await build({
    stdin: {
      contents: [
        "trial-decision-link.ts", "trial-publication.ts", "trial-funding.js", "charter-deploy.js",
        "charter-block-evidence.js", "charter-rhogov.js", "rgov-core.js", "room-consent.ts",
        "sealed-ideation.ts", "ideation-command.ts",
      ].map(p => "export * from './src/" + p + "';").join("\n"),
      resolveDir: fileURLToPath(browser), loader:"ts",
    }, bundle:true, format:"esm", platform:"node", write:false,
  });
  const modulePath = join(process.env.RUNNER_TEMP, "qos-a3-publication-bundle.mjs");
  writeFileSync(modulePath, E.outputFiles[0].text);
  const m = await import(pathToFileURL(modulePath).href);
  assert.equal(m.TRIAL_NODE, "https://playground.rhobot.net");
  const lost = new Error("fixture: native acceptance response intentionally withheld");
  let recoverJournal;
  globalThis.fetch = async (url, opts = {}) => {
    const target = new URL(url);
    assert.equal(target.origin, m.TRIAL_NODE);
    assert.ok(!target.search && !target.hash && !target.username && !target.password);
    const path = target.pathname, method = opts.method || "GET";
    if (method === "GET") {
      assert.ok(["/api/status", "/api/v1/shards", "/api/blocks/0/0"].includes(path) ||
        /^\/api\/v1\/deploy-(settlement|status)\/[a-f0-9]{16,144}$/.test(path) ||
        /^\/api\/v1\/block\/[a-f0-9]{64}\/raw$/.test(path), "unexpected GET");
      return native(path, opts);
    }
    assert.equal(method, "POST");
    if (path === "/api/faucet") {
      assert.equal(faucetPosts++, 0, "duplicate fixture faucet request");
      return native(path, opts);
    }
    if (path === "/api/deploy") {
      assert.equal(decisionPosts, 0, "duplicate decision submission");
      const body = JSON.parse(opts.body), before = recoverJournal();
      assert.ok(before, "on-disk journal must exist before transmission");
      // Compare the persisted candidate with the existing client's actual POST.
      assert.deepEqual(body, submitBody(before.data, {deployer:before.deployer, signature:before.sig}));
      artifact("a3-publication-submission.json", {receipt:before, wireSha256:sha256(opts.body)});
      decisionPosts++;
      await accepted(await native(path, opts), before.sig);
      stage("NATIVE_ACCEPTANCE_RESPONSE_WITHHELD", {signature:before.sig});
      throw lost;
    }
    assert.ok(["/api/explore-deploy", "/api/explore-deploy-by-block-hash"].includes(path),
      "unexpected read-only explore endpoint");
    return native(path, opts);
  };

  const identity = async () => {
    const id = await m.readCharterPublicationIdentity(m.TRIAL_NODE);
    assert.equal(id.networkId, "playground");
    assert.equal(id.shardId, "/playground");
    const status = await get("/api/status");
    assert.equal(status.devMode, true);
    assert.equal(status.networkId, id.networkId);
    assert.equal(status.shardId, id.shardId);
    return id;
  };
  const {genesis, shardId, networkId} = await identity();
  stage("NATIVE_IDENTITY", {genesis, shardId, networkId});

  const wallet = createECDH("secp256k1");
  wallet.generateKeys();
  const key = wallet.getPrivateKey("hex").padStart(64, "0");
  const pub = wallet.getPublicKey("hex", "compressed");
  const installLimit = 8_000_000, phloLimit = 8_000_000, phloPrice = 1;
  const target = await m.prepareTrialFunding(pub);
  assert.equal(target.genesis, genesis);
  const funded = await m.requestInitialTrialFunding(target, pub, () => true, storage, locks);
  assert.equal(funded.state, "pending");
  assert.match(funded.deployId, /^[a-f0-9]{16,144}$/);
  await settle(funded.deployId);
  const fundedBalance = (await m.inspectTrialBalance(target, pub)).dust;
  assert.equal(fundedBalance, funded.amount);
  assert.ok(fundedBalance >= (installLimit + phloLimit) * phloPrice, "fixture budget");
  stage("FIXTURE_WALLET_FUNDED", {deployId: funded.deployId, amount: fundedBalance});

  const installationIdentity = await identity();
  assert.equal(installationIdentity.genesis, genesis);
  const installationData = {
    term: "new return in {\n" + m.installChannelProgram() + "\n}", timestamp: Date.now(),
    phloLimit: installLimit, phloPrice, validAfterBlockNumber: installationIdentity.height - 1, shardId,
  };
  const installation = m.signCharterDeploy(installationData, key, genesis);
  installPosts++;
  await accepted(await native("/api/deploy", post(submitBody(installationData, installation))), installation.signature);
  const installed = await settle(installation.signature);
  const status = (await get("/api/v1/deploy-status/" + installation.signature)).ProcessedWithSuccess;
  assert.equal(status?.block?.blockHash, installed.blockHash);
  const values = status.deployResult.map(m.decodeRhoExpr).filter(v =>
    Array.isArray(v) && v.length === 4 && v[0] === "installed" && v[1] === "Channel");
  assert.equal(values.length, 1, "exact Channel installation result");
  const [, , channels, owner] = values[0];
  assert.equal(owner, target.wallet);
  assert.match(channels, /^rho:id:[a-z0-9]+$/);
  const installRaw = await get("/api/v1/block/" + installed.blockHash + "/raw");
  assert.equal(m.verifyRawDeploy(installRaw, installed.blockHash, genesis, installation.signature,
    shardId, installationData, installation.deployer).wallet, owner);
  stage("CHANNEL_INSTALLED", {channels, blockHash:installed.blockHash, signature:installation.signature});

  const room = "disposable-a3-room";
  const alice = new Uint8Array(32).fill(1), bob = new Uint8Array(32).fill(2);
  const clock = Date.now() - 120000;
  const ideation = new m.IdeationCommand(room, storage), records = [];
  const ideate = (arg, at) => ideation.handle(arg, alice, r => records.push(r), assert.fail, () => {}, at);
  ideate("open Which reversible approach? | 10", clock);
  const id = records[0].data.id;
  ideate("commit " + id + " Try B", clock + 1);
  ideate("lock " + id, clock + 10000);
  ideate("reveal " + id, clock + 10001);
  ideate("close " + id, clock + 20000);
  const consent = new m.RoomConsent(room, storage);
  const linked = m.openLinkedConsent(consent, m.ideationScope(room), ideation.records(),
    id, "Try B", 10, alice, storage, () => {}, clock + 21000);
  assert.ok(linked.id, linked.message);
  const consentRecords = [];
  const emit = record => consentRecords.push(record);
  consent.handle("object " + linked.id + " Record a rollback plan", bob, emit, () => {}, clock + 21001);
  consent.handle("withdraw " + linked.id, bob, emit, () => {}, clock + 21002);
  consent.handle("close " + linked.id, alice, emit, () => {}, clock + 31000);
  assert.equal(consentRecords.length, 3);
  assert.equal(consent.view(linked.id, alice).status, "safe enough to try");
  const readEvidence = () => m.buildLinkedDecisionEvidence(consent, linked.id, storage);
  const evidence = readEvidence();
  assert.equal(evidence.forecast, null);
  assert.equal(evidence.consent.closing.data.responses[0].data.reason, "Record a rollback plan");
  const cfg = {url:m.TRIAL_NODE, shard:shardId, channels, key, phloLimit, phloPrice};
  const preview = await m.prepareTrialPublication(evidence, cfg);
  assert.equal(preview.genesis, genesis);
  recoverJournal = () => m.savedTrialPublication(consent.scope, linked.id, journal());
  assert.equal(recoverJournal(), null);
  const current = () => readEvidence().recordHash === evidence.recordHash;
  await assert.rejects(m.submitTrialPublication(preview, evidence, cfg, current, journal(), locks),
    e => e === lost);
  const receipt = recoverJournal();
  assert.ok(receipt);
  await assert.rejects(m.submitTrialPublication(preview, evidence, cfg, current, journal(), locks),
    /do not resend/);
  const final = await settle(receipt.sig);
  const observed = await m.inspectTrialPublication(receipt);
  assert.equal(observed.state, "node-reported-finalized-readback");
  assert.equal(observed.blockHash, final.blockHash);
  assert.equal(observed.recordHash, evidence.recordHash);
  assert.equal(observed.deployId, receipt.sig);
  assert.equal(observed.independentFinalityVerified, false);
  assert.equal(observed.registryBindingVerified, false);
  const raw = await get("/api/v1/block/" + final.blockHash + "/raw");
  assert.equal(m.verifyRawDeploy(raw, final.blockHash, genesis, receipt.sig,
    shardId, receipt.data, receipt.deployer).wallet, target.wallet);
  artifact("a3-publication-raw-block.json", raw);
  const block = await get("/api/block/" + final.blockHash);
  assert.equal(block.blockInfo?.blockHash, final.blockHash);
  const rows = block.deploys?.filter(d => d.sig === receipt.sig) || [];
  assert.equal(rows.length, 1, "exact deploy required for cost attribution");
  const cost = rows[0].cost;
  assert.equal(rows[0].phloLimit, receipt.data.phloLimit);
  assert.ok(Number.isSafeInteger(cost) && cost > 0 && cost <= receipt.data.phloLimit);
  stage("PINNED_NATIVE_READBACK", {...observed, signedPhloLimit:receipt.data.phloLimit,
    nodeReportedChargedPhlo:cost, postBytes:preview.postBytes});
  assert.deepEqual([faucetPosts, installPosts, decisionPosts], [1, 1, 1]);
  report.verdict = "PASS_NATIVE_TRIAL_PUBLICATION";
  console.log(report.verdict);
} catch (error) {
  report.verdict = "FAIL_NATIVE_TRIAL_PUBLICATION";
  report.error = String(error);
  throw error;
} finally {
  globalThis.fetch = originalFetch;
  artifact("a3-publication-native.json", {...report, faucetPosts, installPosts, decisionPosts});
  writeFileSync("a3-publication-native.SHA256SUMS",
    [...artifacts].map(([name, hash]) => hash + "  " + name + "\n").join(""));
}
