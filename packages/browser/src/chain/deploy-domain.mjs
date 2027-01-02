// Shared browser/headless generic deploy-domain policy. Signing remains in the
// existing clients; this module authorizes their preimage, not a deploy.
const HASH = /^[a-f0-9]{64}$/i;
const TESTNET = Object.freeze({
  networkId: "testnet-b8ff68fc33437e42", shardId: "/testnet",
  genesis: "b8ff68fc33437e42528a340d8e69b13ccc4fc6be25b6bb8848362d7e77e38919",
});
const PLAYGROUND = Object.freeze({
  networkId: "playground", shardId: "/playground",
  genesis: "04627886594c5fd5a213ef7d0caa6ec85801b32ef24b7be2e9162080d6c82cbe",
});
// Reviewed 2026-12-31 network identities; a genesis reset is an explicit
// profile change, never a first-observed pin update.
const PUBLIC = new Map([
  ["testnet.rhobot.net", TESTNET],
  ["playground.rhobot.net", PLAYGROUND],
  ["rnodeapi.rhobot.net", PLAYGROUND],
]);
const reject = (reason) => { throw new Error("D-1 deploy identity: " + reason); };

async function json(base, path) {
  const response = await fetch(base + path, {
    headers: { accept: "application/json" }, cache: "no-store", redirect: "error",
    signal: AbortSignal.timeout(7000),
  });
  if (!response.ok) {
    const error = new Error("D-1 deploy identity: " + path + " HTTP " + response.status);
    error.status = response.status;
    throw error;
  }
  return response.json();
}

/** Resolve a fresh signing domain before a signer or nonce reservation is used.
 * The reviewed public profiles require exact network/shard/genesis. Custom
 * endpoints remain operator-selected, but only D-1 with consistent primary
 * shard/block-zero evidence is permitted. The explicit historical exception is
 * restricted to the dedicated loopback fixture and a demonstrably absent D-1
 * route/hash; malformed or contradictory identity never downgrades. */
export async function readDeployDomain(cfg) {
  const u = new URL(cfg.url);
  if (!["http:", "https:"].includes(u.protocol) || u.username || u.password || u.search || u.hash)
    reject("invalid node URL");
  let expected = PUBLIC.get(u.hostname.replace(/\.$/, ""));
  const loopback = ["localhost", "127.0.0.1", "[::1]"].includes(u.hostname);
  if (expected && (u.protocol !== "https:" || u.port || u.pathname !== "/" || u.hostname.endsWith(".")))
    reject("public profile requires the reviewed HTTPS origin");
  const base = u.href.replace(/\/+$/, "");
  const legacyFixture = cfg.legacyLoopbackFixture === true;
  if (legacyFixture && base !== "http://127.0.0.1:40403")
    reject("legacy signing is restricted to an explicit disposable loopback fixture");

  const status = await json(base, "/api/status");
  if (typeof status?.networkId !== "string" || !status.networkId ||
      typeof status?.shardId !== "string" || !status.shardId ||
      !Number.isSafeInteger(status.latestBlockNumber) || status.latestBlockNumber < 0)
    reject("node did not report network, shard and height");
  const shardId = status.shardId;
  // A public identity advertised through another host does not evade its pin.
  // Dedicated loopback fixtures may intentionally reuse public labels with
  // synthetic genesis, so they remain separate from public identity policy.
  if (!expected && !loopback) expected = [TESTNET, PLAYGROUND].find(profile =>
    status.networkId === profile.networkId || shardId === profile.shardId);
  if (expected && (status.networkId !== expected.networkId || shardId !== expected.shardId || status.latestBlockNumber < 1))
    reject("network or shard does not match reviewed public profile");

  let topology;
  try {
    topology = await json(base, "/api/v1/shards");
  } catch (error) {
    if (legacyFixture && (error?.status === 404 || error?.status === 405))
      return { status, shardId, genesisHash: undefined };
    throw error;
  }
  const rows = Array.isArray(topology?.shards) ? topology.shards.filter(row => row?.shardId === shardId) : [];
  if (topology?.primaryShard !== shardId || rows.length !== 1)
    reject("node did not identify exactly one primary shard");
  const hash = rows[0].genesisHash;
  if (legacyFixture && hash === undefined)
    return { status, shardId, genesisHash: undefined };
  if (typeof hash !== "string" || !HASH.test(hash))
    reject("missing or malformed shard genesis");
  const blocks = await json(base, "/api/blocks/0/0");
  const zeros = Array.isArray(blocks) ? blocks.filter(block => block?.blockNumber === 0) : [];
  if (zeros.length !== 1 || typeof zeros[0].blockHash !== "string" || !HASH.test(zeros[0].blockHash) ||
      zeros[0].blockHash.toLowerCase() !== hash.toLowerCase())
    reject("primary shard genesis and block zero disagree");
  const genesisHash = hash.toLowerCase();
  if (expected && genesisHash !== expected.genesis)
    reject("genesis does not match reviewed public profile");
  return { status, shardId, genesisHash };
}
