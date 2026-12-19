import {
  createRunner, loadModule, loadSource, assert, assertEqual, FaultyStorage,
} from "./helpers/harness.mjs";

const runner = createRunner("rholang-authority.test.mjs");
const SECRET = "ab".repeat(32);

// rholang.ts's config functions read the browser localStorage global; stub it
// before the module is used (module import itself has no storage side effects).
const storage = new FaultyStorage();
Object.defineProperty(globalThis, "localStorage", { value: storage, configurable: true, writable: true });

const mod = await loadSource(`
  export { loadConfig, saveConfig, setSigningAuthorityForTests, signingAuthority } from "./src/rholang.ts";
  export { SigningAuthority } from "./src/chain/authority.ts";
`);
const { loadConfig, saveConfig, setSigningAuthorityForTests, SigningAuthority } = mod;

function resetStorage(initial = {}) {
  const next = new FaultyStorage(initial);
  Object.defineProperty(globalThis, "localStorage", { value: next, configurable: true, writable: true });
  setSigningAuthorityForTests(null);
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
  assertEqual(cfg.key, SECRET, "signing boundary sees the key");
  const persisted = JSON.parse(store.getItem("qos-rnode-config"));
  assertEqual(Object.hasOwn(persisted, "key"), false, "preference config no longer contains key");
  assertEqual(persisted.url, "https://rnode.example");
  const secretRecord = JSON.parse(store.getItem("qos-signing-authority"));
  assertEqual(secretRecord.v, 1);
  assertEqual(secretRecord.data.keys.deploy.secretHex, SECRET);
  // A fresh authority instance (simulating reload) still resolves the key.
  setSigningAuthorityForTests(null);
  assertEqual(loadConfig().key, SECRET);
});

await runner.test("saveConfig stores key changes only in the authority, never in preference config", async () => {
  const store = resetStorage();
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

  // Saving a config without `key` is the /rholang key forget path.
  const { key: _drop, ...without } = again;
  saveConfig(without);
  assertEqual(loadConfig().key, undefined);
  assertEqual(JSON.parse(store.getItem("qos-signing-authority")).data.keys.deploy, undefined);
});

await runner.test("copied config never leaks the secret into a snapshot string", async () => {
  const store = resetStorage();
  saveConfig({ url: "https://rnode.example", shard: "/root", phloLimit: 500, phloPrice: 1, key: SECRET });
  const persisted = store.getItem("qos-rnode-config");
  assert(!persisted.includes(SECRET), "config raw does not contain secret");
  assertEqual(persisted.includes("deploy key"), false);
});
runner.summary();
