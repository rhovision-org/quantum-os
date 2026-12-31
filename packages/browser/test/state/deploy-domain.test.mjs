import { join } from "node:path";
import { build } from "esbuild";
import { createRunner, loadModule, assert, assertEqual, FaultyStorage, BROWSER_ROOT } from "./helpers/harness.mjs";

// The state suite runs before standalone CLI dependencies are installed.
// Use its existing mirror-parity bundling pattern to test the actual CLI
// source with the already installed browser dependencies.
const cliBundle = await build({
  entryPoints: [join(BROWSER_ROOT, "..", "..", "scripts", "qos-cli", "rholang-client.mjs")],
  nodePaths: [join(BROWSER_ROOT, "node_modules")],
  bundle: true, format: "esm", platform: "node", write: false,
});
const cli = await import(
  "data:text/javascript;base64," + Buffer.from(cliBundle.outputFiles[0].text).toString("base64")
);

const browser = await loadModule("./src/rholang.ts");
const runner = createRunner("deploy-domain.test.mjs");
const key = "0".repeat(63) + "1"; // synthetic test fixture only
const testnet = { url: "https://testnet.rhobot.net", networkId: "testnet-b8ff68fc33437e42",
  shardId: "/testnet", genesis: "b8ff68fc33437e42528a340d8e69b13ccc4fc6be25b6bb8848362d7e77e38919" };
const playground = { url: "https://playground.rhobot.net", networkId: "playground", shardId: "/playground",
  genesis: "04627886594c5fd5a213ef7d0caa6ec85801b32ef24b7be2e9162080d6c82cbe" };
const local = { url: "http://127.0.0.1:40403", networkId: "fixture", shardId: "/root", genesis: "ab".repeat(32) };
const good = (chain) => ({
  status: { networkId: chain.networkId, shardId: chain.shardId, latestBlockNumber: 31 },
  topology: { primaryShard: chain.shardId, shards: [{ shardId: chain.shardId, genesisHash: chain.genesis }] },
  blocks: [{ blockNumber: 0, blockHash: chain.genesis }],
});
const missing = { status: 404, body: { error: "no route" } };
const implementations = [
  ["browser deployTerm", browser.signDeployData, (cfg) => browser.deployTerm(cfg, "return!(1)")],
  ["browser deployToNode", browser.signDeployData, (cfg) => browser.deployToNode({ ...cfg, url: "http://localhost:40403" }, cfg.url, "return!(1)", 0)],
  ["headless CLI deployTerm", cli.signDeployData, (cfg) => cli.deployTerm(cfg, "return!(1)", { waitAttempts: 0 })],
];

async function exercise(name, sign, deploy, chain, fixture, legacy = false) {
  let reserve = 0;
  const submitted = [];
  const originalFetch = globalThis.fetch;
  const originalStorage = Object.getOwnPropertyDescriptor(globalThis, "localStorage");
  Object.defineProperty(globalThis, "localStorage", { value: new FaultyStorage(), configurable: true, writable: true });
  browser.setSigningAuthorityForTests({
    async reserveAndSign(_options, fn) { ++reserve; return { opId: "fixture", nonce: 1, result: fn(key, 1) }; },
    async markSubmitted() {}, async markFailed() {},
  });
  globalThis.fetch = async (url, options = {}) => {
    const path = new URL(url).pathname;
    let value;
    if (path.endsWith("/api/status")) value = fixture.status;
    else if (path.endsWith("/api/v1/shards")) value = fixture.topology;
    else if (path.endsWith("/api/blocks/0/0")) value = fixture.blocks;
    else if (path.endsWith("/api/explore-deploy")) value = { expr: [] };
    else if (path.endsWith("/api/deploy")) {
      assertEqual(options.method, "POST");
      submitted.push(JSON.parse(options.body));
      value = "Success!";
    } else throw new Error("unexpected mocked API route: " + path);
    if (value instanceof Error) throw value;
    if (value?.status === 404) return new Response(JSON.stringify(value.body), { status: 404 });
    return new Response(JSON.stringify(value));
  };
  try {
    let outcome;
    try {
      outcome = await deploy({ url: chain.url, key, shard: chain.shardId, phloLimit: 1000, phloPrice: 1,
        legacyLoopbackFixture: legacy });
    } catch (error) {
      outcome = { ok: false, message: String(error) };
    }
    return { outcome, reserve, submitted, sign };
  } finally {
    globalThis.fetch = originalFetch;
    browser.setSigningAuthorityForTests(null);
    if (originalStorage) Object.defineProperty(globalThis, "localStorage", originalStorage);
    else delete globalThis.localStorage;
  }
}

for (const [name, sign, deploy] of implementations) {
  for (const [label, mutate, chain = testnet, legacy = false] of [
    ["missing topology", f => ({ ...f, topology: missing })],
    ["unavailable topology", f => ({ ...f, topology: new Error("offline") })],
    ["malformed genesis", f => ({ ...f, topology: { ...f.topology, shards: [{ shardId: testnet.shardId, genesisHash: "nope" }] } })],
    ["wrong advertised genesis", f => ({ ...f, topology: { ...f.topology, shards: [{ shardId: testnet.shardId, genesisHash: "ff".repeat(32) }] } })],
    ["wrong block-zero genesis", f => ({ ...f, blocks: [{ blockNumber: 0, blockHash: "ff".repeat(32) }] })],
    ["wrong network", f => ({ ...f, status: { ...f.status, networkId: "other" } })],
    ["duplicate shard", f => ({ ...f, topology: { ...f.topology, shards: [...f.topology.shards, ...f.topology.shards] } })],
    ["wrong shard", f => ({ ...f, status: { ...f.status, shardId: "/other" } })],
    ["public explicit legacy override", f => ({ ...f, topology: missing }), testnet, true],
    ["unconfigured historical local fallback", f => ({ ...f, topology: missing }), local],
    ["public HTTP downgrade", f => f, { ...testnet, url: "http://testnet.rhobot.net" }],
    ["trailing-dot hostname", f => f, { ...testnet, url: "https://testnet.rhobot.net." }],
    ["public shard at alternate endpoint with wrong genesis", f => ({ ...f, topology: { ...f.topology, shards: [{ shardId: testnet.shardId, genesisHash: "ff".repeat(32) }] }, blocks: [{ blockNumber: 0, blockHash: "ff".repeat(32) }] }), { ...testnet, url: "https://relay.fixture.invalid" }],
    ["legacy fixture malformed hash", f => ({ ...f, topology: { ...f.topology, shards: [{ shardId: local.shardId, genesisHash: "nope" }] } }), local, true],
    ["legacy fixture transport failure", f => ({ ...f, topology: new Error("offline") }), local, true],
    ["playground other genesis", f => ({ ...f, topology: { ...f.topology, shards: [{ shardId: playground.shardId, genesisHash: "ff".repeat(32) }] } }), playground],
  ]) {
    await runner.test(name + " refuses " + label + " before signing or submission", async () => {
      const result = await exercise(name, sign, deploy, chain, mutate(good(chain)), legacy);
      assert(!result.outcome.ok, "expected fail-closed deploy refusal");
      assertEqual(result.submitted.length, 0, "deploy POST");
      assertEqual(result.reserve, 0, "browser signer reservation");
    });
  }
  for (const [chain, legacy] of [[testnet, false], [playground, false], [{ ...playground, url: "https://rnodeapi.rhobot.net" }, false], [local, false], [local, true]]) {
    await runner.test(name + " signs " + chain.networkId + (legacy ? " explicit historical fixture" : " D-1") + " with correct preimage", async () => {
      const f = good(chain);
      if (legacy) f.topology = missing;
      const result = await exercise(name, sign, deploy, chain, f, legacy);
      assert(result.outcome.ok, result.outcome.message);
      assertEqual(result.submitted.length, 1);
      const body = result.submitted[0];
      assertEqual(body.data.shardId, chain.shardId);
      assertEqual(body.signature, sign(body.data, key, legacy ? undefined : chain.genesis).signature);
      if (!legacy) assert(body.signature !== sign(body.data, key).signature, "D-1 must not be legacy");
    });
  }
}
runner.summary();
