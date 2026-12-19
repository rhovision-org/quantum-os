import {
  createRunner, loadModule, loadSource, assert, assertEqual, FaultyStorage,
} from "./helpers/harness.mjs";

const runner = createRunner("rholang-authority.test.mjs");
const SECRET = "ab".repeat(32);
const SECRET_B = "cd".repeat(32);

// rholang.ts's config functions read the browser localStorage global; stub it
// before the module is used (module import itself has no storage side effects).
const storage = new FaultyStorage();
Object.defineProperty(globalThis, "localStorage", { value: storage, configurable: true, writable: true });

const mod = await loadSource(`
  export {
    loadConfig, saveConfig, setSigningAuthorityForTests, signingAuthority,
    migrateLegacyConfig, setDeployKey, clearDeployKey, signDeployData,
  } from "./src/rholang.ts";
  export { SigningAuthority } from "./src/chain/authority.ts";
`);
const {
  loadConfig, saveConfig, setSigningAuthorityForTests,
  migrateLegacyConfig, setDeployKey, clearDeployKey, SigningAuthority, signDeployData,
} = mod;

function fakeLocks() {
  const tails = new Map();
  return {
    request(name, _opts, callback) {
      const prev = tails.get(name) ?? Promise.resolve();
      let release;
      const current = new Promise((res) => { release = res; });
      tails.set(name, prev.then(() => current));
      return prev.then(async () => {
        try { return await callback(); }
        finally { release(); }
      });
    },
  };
}

function resetStorage(initial = {}) {
  const next = new FaultyStorage(initial);
  Object.defineProperty(globalThis, "localStorage", { value: next, configurable: true, writable: true });
  setSigningAuthorityForTests(new SigningAuthority({
    storage: next,
    locks: fakeLocks(),
    now: () => 1,
  }));
  return next;
}

await runner.test("legacy plaintext key in qos-rnode-config migrates into the authority record and is scrubbed", async () => {
  const store = resetStorage({
    "qos-rnode-config": JSON.stringify({
      url: "https://rnode.example", shard: "/root", phloLimit: 1000, phloPrice: 2, key: SECRET, resultNonce: 3,
    }),
  });
  const cfg = loadConfig();
  assertEqual(cfg.url, "https://rnode.example");
  assertEqual(cfg.key, SECRET, "signing boundary sees the legacy key before migration");
  await migrateLegacyConfig();
  const persisted = JSON.parse(store.getItem("qos-rnode-config"));
  assertEqual(Object.hasOwn(persisted, "key"), false, "preference config no longer contains key");
  assertEqual(persisted.url, "https://rnode.example");
  const secretRecord = JSON.parse(store.getItem("qos-signing-authority"));
  assertEqual(secretRecord.v, 2);
  assertEqual(secretRecord.data.keys.deploy.secretHex, SECRET);
  // A fresh authority instance (simulating reload) still resolves the key.
  setSigningAuthorityForTests(null);
  assertEqual(loadConfig().key, SECRET);
});

await runner.test("legacy migration never overwrites a key another context already replaced", async () => {
  const store = resetStorage({
    "qos-rnode-config": JSON.stringify({
      url: "https://rnode.example", shard: "/root", phloLimit: 1000, phloPrice: 2, key: SECRET,
    }),
  });
  await setDeployKey(SECRET_B);
  await migrateLegacyConfig();
  assertEqual(loadConfig().key, SECRET_B);
  const persisted = JSON.parse(store.getItem("qos-rnode-config"));
  assertEqual(Object.hasOwn(persisted, "key"), false, "legacy plaintext config scrubbed");
});

await runner.test("key changes go only through the signing authority, never preference config", async () => {
  const store = resetStorage();
  await setDeployKey(SECRET);
  saveConfig({
    url: "https://rnode.example", shard: "/root", phloLimit: 500, phloPrice: 1, key: SECRET,
  });
  const persisted = JSON.parse(store.getItem("qos-rnode-config"));
  assertEqual(Object.hasOwn(persisted, "key"), false);
  assertEqual(JSON.parse(store.getItem("qos-signing-authority")).data.keys.deploy.secretHex, SECRET);

  // Updating a non-secret field keeps the secret intact.
  const cfg = loadConfig();
  saveConfig({ ...cfg, url: "https://other.example" });
  const again = loadConfig();
  assertEqual(again.url, "https://other.example");
  assertEqual(again.key, SECRET);

  // Explicit key forget clears the authority.
  await clearDeployKey();
  assertEqual(loadConfig().key, undefined);
  assertEqual(JSON.parse(store.getItem("qos-signing-authority")).data.keys.deploy, undefined);
});

await runner.test("stale non-secret config save cannot resurrect a replaced deploy key", async () => {
  const store = resetStorage();
  await setDeployKey(SECRET);
  const staleCfg = loadConfig();
  await setDeployKey(SECRET_B);
  saveConfig({ ...staleCfg, url: "https://other.example" });
  assertEqual(loadConfig().url, "https://other.example");
  assertEqual(loadConfig().key, SECRET_B);
  assertEqual(JSON.parse(store.getItem("qos-signing-authority")).data.keys.deploy.secretHex, SECRET_B);
});

await runner.test("D-1 genesis-bound signing matches the Rholo deploy vector", async () => {
  const key = "0".repeat(63) + "1";
  const data = {
    term: '@"test"!(7)', timestamp: 123456789, phloPrice: 1, phloLimit: 1000000,
    validAfterBlockNumber: 4, shardId: "/testnet",
  };
  const genesisHash = "ab".repeat(32);
  const signed = signDeployData(data, key, genesisHash);
  assertEqual(signed.deployer, "0479be667ef9dcbbac55a06295ce870b07029bfcdb2dce28d959f2815b16f81798483ada7726a3c4655da4fbfc0e1108a8fd17b448a68554199c47d08ffb10d4b8");
  assertEqual(signed.signature, "3044022007d761b1620d303405702693e4c1cce01f363f6ab2f78822d180a47c761588a90220365eb0f601be4aeca5c4df23f438afec634ce7407ff08b6be2450269b72d7fb1");
  assert(signDeployData(data, key).signature !== signed.signature, "legacy preimage remains distinct");
  assert(signDeployData(data, key, "cd".repeat(32)).signature !== signed.signature, "genesis binds the signature");
});

await runner.test("copied config never leaks the secret into a snapshot string", async () => {
  const store = resetStorage();
  await setDeployKey(SECRET);
  saveConfig({ url: "https://rnode.example", shard: "/root", phloLimit: 500, phloPrice: 1, key: SECRET });
  const persisted = store.getItem("qos-rnode-config");
  assert(!persisted.includes(SECRET), "config raw does not contain secret");
  assertEqual(persisted.includes("deploy key"), false);
});
runner.summary();
