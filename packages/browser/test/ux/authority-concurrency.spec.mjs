// Real same-origin two-tab regression for the signing authority: shared
// localStorage plus real navigator.locks, no injected lock manager or ID
// counter. Exercises concurrent allocations, reload durability, storage
// failure, key replacement, and operation-ID uniqueness across reinit.

import { test, expect } from "@playwright/test";
import { build } from "esbuild";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { ORIGIN, appUrl } from "./helpers.mjs";

const BROWSER_ROOT = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const SECRET_A = "1011".repeat(16);
const SECRET_B = "2022".repeat(16);

const HARNESS_ENTRY = `
import { SigningAuthority } from "./src/chain/authority.ts";

const create = () => {
  window.__qosAuthority = new SigningAuthority({
    storage: localStorage,
    now: () => Date.now(),
  });
};

const record = () => {
  const raw = localStorage.getItem("qos-signing-authority");
  return raw ? JSON.parse(raw) : null;
};

window.__qosAuthorityHarness = {
  create,
  record,
  clear() {
    localStorage.removeItem("qos-signing-authority");
    localStorage.removeItem("qos-signing-authority:quarantine");
    create();
  },
  hasWebLocks() { return !!(navigator.locks && typeof navigator.locks.request === "function"); },
  storageState() {
    return {
      primary: localStorage.getItem("qos-signing-authority"),
      quarantine: localStorage.getItem("qos-signing-authority:quarantine"),
    };
  },
  read() {
    const authority = window.__qosAuthority;
    return {
      loadStatus: authority.loadStatus,
      loadReason: authority.loadReason,
      secret: authority.secret ?? null,
      reservations: authority.reservations.map((r) => ({ ...r })),
      unresolved: authority.unresolved().map((r) => ({ ...r })),
    };
  },
  async recover() {
    try {
      return { ok: true, result: await window.__qosAuthority.recoverQuarantined() };
    } catch (error) {
      return { ok: false, error: error.message };
    }
  },
  async setSecret(secretHex) {
    try {
      await window.__qosAuthority.setSecret(secretHex);
      return { ok: true };
    } catch (error) {
      return { ok: false, error: error.message };
    }
  },
  async clearSecret() {
    try {
      await window.__qosAuthority.clearSecret();
      return { ok: true };
    } catch (error) {
      return { ok: false, error: error.message };
    }
  },
  async reserve(options, busyMs = 0) {
    let calls = 0;
    try {
      const signed = await window.__qosAuthority.reserveAndSign(options, (secret, nonce) => {
        calls++;
        if (busyMs > 0) {
          const end = Date.now() + busyMs;
          while (Date.now() < end) { /* hold the lock while the other tab queues */ }
        }
        return { secret, nonce };
      });
      return {
        ok: true,
        opId: signed.opId,
        nonce: signed.nonce,
        calls,
        result: signed.result,
      };
    } catch (error) {
      return { ok: false, error: error.message, calls };
    }
  },
  async reserveWithStorageFailure(options) {
    const original = Storage.prototype.setItem;
    let calls = 0;
    Storage.prototype.setItem = function setItem() { throw new Error("quota exceeded"); };
    try {
      await window.__qosAuthority.reserveAndSign(options, (secret, nonce) => {
        calls++;
        return nonce;
      });
      return { ok: true, calls };
    } catch (error) {
      return { ok: false, error: error.message, calls };
    } finally {
      Storage.prototype.setItem = original;
    }
  },
  async markConfirmed(opId) {
    try { return { ok: true, changed: await window.__qosAuthority.markConfirmed(opId) }; }
    catch (error) { return { ok: false, error: error.message }; }
  },
  async markSubmitted(opId) {
    try { return { ok: true, changed: await window.__qosAuthority.markSubmitted(opId) }; }
    catch (error) { return { ok: false, error: error.message }; }
  },
  async reconcile(nodeUrl, slotNonce) {
    try { return { ok: true, reconciled: await window.__qosAuthority.reconcileFromSlot({ nodeUrl, slotNonce }) }; }
    catch (error) { return { ok: false, error: error.message }; }
  },
  snapshot() {
    return {
      secret: window.__qosAuthority.secret,
      reservations: window.__qosAuthority.reservations.map((r) => ({ ...r })),
    };
  },
};
`;

async function harnessBundle() {
  const result = await build({
    stdin: {
      contents: HARNESS_ENTRY,
      resolveDir: BROWSER_ROOT,
      loader: "js",
      sourcefile: "authority-ux-harness.js",
    },
    bundle: true,
    format: "iife",
    platform: "browser",
    target: "es2022",
    write: false,
  });
  return result.outputFiles[0].text;
}

async function openTabs(browser) {
  const context = await browser.newContext({ baseURL: ORIGIN });
  await context.addInitScript({ content: await harnessBundle() });
  const pageA = await context.newPage();
  const pageB = await context.newPage();
  await Promise.all([
    pageA.goto(appUrl(), { waitUntil: "domcontentloaded" }),
    pageB.goto(appUrl(), { waitUntil: "domcontentloaded" }),
  ]);
  return { context, pageA, pageB };
}

const hasLocks = (page) => page.evaluate(() => window.__qosAuthorityHarness?.hasWebLocks() ?? false);
const create = (page) => page.evaluate(() => window.__qosAuthorityHarness.create());
const clear = (page) => page.evaluate(() => window.__qosAuthorityHarness.clear());
const setSecret = (page, secretHex) => page.evaluate((s) => window.__qosAuthorityHarness.setSecret(s), secretHex);
const clearSecret = (page) => page.evaluate(() => window.__qosAuthorityHarness.clearSecret());
const reserve = (page, options, busyMs = 0) =>
  page.evaluate(({ opts, ms }) => window.__qosAuthorityHarness.reserve(opts, ms), { opts: options, ms: busyMs });
const reserveWithStorageFailure = (page, options) =>
  page.evaluate((opts) => window.__qosAuthorityHarness.reserveWithStorageFailure(opts), options);
const markConfirmed = (page, opId) =>
  page.evaluate((id) => window.__qosAuthorityHarness.markConfirmed(id), opId);
const markSubmitted = (page, opId) =>
  page.evaluate((id) => window.__qosAuthorityHarness.markSubmitted(id), opId);
const reconcile = (page, nodeUrl, slotNonce) =>
  page.evaluate(({ node, nonce }) => window.__qosAuthorityHarness.reconcile(node, nonce), { node: nodeUrl, nonce: slotNonce });
const record = (page) => page.evaluate(() => window.__qosAuthorityHarness.record());
const snapshot = (page) => page.evaluate(() => window.__qosAuthorityHarness.snapshot());

test("authority concurrent tabs release one signature and preserve unresolved reservation", async ({ browser }) => {
  const { context, pageA, pageB } = await openTabs(browser);
  try {
    expect(await hasLocks(pageA)).toBe(true);
    expect(await hasLocks(pageB)).toBe(true);
    await clear(pageA);
    expect((await setSecret(pageA, SECRET_A)).ok).toBe(true);
    await Promise.all([create(pageA), create(pageB)]);

    const options = { nodeUrl: "https://node.example", shard: "/root", slotNonce: 0 };
    const [resultA, resultB] = await Promise.all([
      reserve(pageA, options, 250),
      reserve(pageB, options, 0),
    ]);
    const outcomes = [resultA, resultB];
    const winners = outcomes.filter((r) => r.ok);
    const losers = outcomes.filter((r) => !r.ok);
    expect(winners).toHaveLength(1);
    expect(losers).toHaveLength(1);
    expect(losers[0].error).toMatch(/unresolved nonce reservation/);
    expect(winners[0].calls + losers[0].calls).toBe(1);

    const afterFirst = await record(pageA);
    expect(afterFirst.v).toBe(2);
    expect(afterFirst.data.reservations).toHaveLength(1);
    expect(afterFirst.data.reservations[0].nonce).toBe(1);
    expect(afterFirst.data.reservations[0].state).toBe("reserved");
    expect(afterFirst.data.reservations[0].opId).toBe(winners[0].opId);

    // Reload the second tab: the fresh document still sees the durable
    // reservation and refuses another allocation at the same observed nonce.
    await pageB.reload({ waitUntil: "domcontentloaded" });
    await create(pageB);
    const afterReload = await reserve(pageB, options, 0);
    expect(afterReload.ok).toBe(false);
    expect(afterReload.error).toMatch(/unresolved nonce reservation/);
    const afterReloadRecord = await record(pageB);
    expect(afterReloadRecord.data.reservations).toHaveLength(1);
    expect(afterReloadRecord.data.reservations[0].opId).toBe(winners[0].opId);

    // A storage failure on another node releases no signature and leaves the
    // original reservation intact.
    const failed = await reserveWithStorageFailure(pageB, {
      nodeUrl: "https://other.example", shard: "/root", slotNonce: 0,
    });
    expect(failed.ok).toBe(false);
    expect(failed.error).toMatch(/quota exceeded/);
    expect(failed.calls).toBe(0);
    const afterFailure = await record(pageB);
    expect(afterFailure.data.reservations).toHaveLength(1);
    expect(afterFailure.data.reservations[0].opId).toBe(winners[0].opId);

    // Verified chain evidence reconciles the reservation; the next allocation
    // in a reloaded tab proceeds with a new nonce.
    expect((await reconcile(pageA, "https://node.example", 1)).reconciled).toBe(1);
    const next = await reserve(pageB, { ...options, slotNonce: 1 }, 0);
    expect(next.ok).toBe(true);
    expect(next.nonce).toBe(2);

    // Concurrent updates on independent node ledgers both survive the
    // cross-tab read-modify-write.
    const [extraA, extraB] = await Promise.all([
      reserve(pageA, { nodeUrl: "https://y.example", shard: "/root", slotNonce: 0 }, 120),
      reserve(pageB, { nodeUrl: "https://z.example", shard: "/root", slotNonce: 0 }, 0),
    ]);
    expect(extraA.ok).toBe(true);
    expect(extraB.ok).toBe(true);
    expect(extraA.nonce).toBe(1);
    expect(extraB.nonce).toBe(1);
    expect(extraA.opId).not.toBe(extraB.opId);
    const afterConcurrent = await record(pageA);
    expect(afterConcurrent.data.reservations).toHaveLength(4);
    expect(afterConcurrent.data.reservations.some((r) => r.opId === extraA.opId)).toBe(true);
    expect(afterConcurrent.data.reservations.some((r) => r.opId === extraB.opId)).toBe(true);
  } finally {
    await context.close();
  }
});

test("authority operation IDs and key changes stay safe across tabs and reload", async ({ browser }) => {
  const { context, pageA, pageB } = await openTabs(browser);
  try {
    await clear(pageA);
    expect((await setSecret(pageA, SECRET_A)).ok).toBe(true);
    await Promise.all([create(pageA), create(pageB)]);
    const options = { nodeUrl: "https://a.example", shard: "/root", slotNonce: 0 };
    const first = await reserve(pageA, options, 0);
    expect(first.ok).toBe(true);
    expect(first.opId).toMatch(/^op-/);
    expect((await markConfirmed(pageA, first.opId)).changed).toBe(true);

    // Recreated authority in the other tab uses the production default ID
    // source; its reservation must not reuse the old operation ID.
    await pageB.reload({ waitUntil: "domcontentloaded" });
    await create(pageB);
    const second = await reserve(pageB, { ...options, slotNonce: 1 }, 0);
    expect(second.ok).toBe(true);
    expect(second.nonce).toBe(2);
    expect(second.opId).not.toBe(first.opId);
    expect((await markSubmitted(pageB, second.opId)).changed).toBe(true);

    const afterTransitions = await record(pageB);
    const oldEntry = afterTransitions.data.reservations.find((r) => r.opId === first.opId);
    const newEntry = afterTransitions.data.reservations.find((r) => r.opId === second.opId);
    expect(oldEntry.state).toBe("confirmed");
    expect(newEntry.state).toBe("submitted");

    // Replace the key in tab A while tab B still holds an older expectation.
    expect((await setSecret(pageA, SECRET_B)).ok).toBe(true);
    const stale = await reserve(pageB, {
      nodeUrl: "https://b.example", shard: "/root", slotNonce: 0, expectedSecretHex: SECRET_A,
    }, 0);
    expect(stale.ok).toBe(false);
    expect(stale.error).toMatch(/deploy key changed in another tab/);
    const afterStale = await record(pageB);
    expect(afterStale.data.keys.deploy.secretHex).toBe(SECRET_B);
    expect(afterStale.data.reservations).toHaveLength(2);

    // The fresh context reads the replacement key, preserves reservations, and
    // signs with the new key.
    const fresh = await reserve(pageB, {
      nodeUrl: "https://b.example", shard: "/root", slotNonce: 0, expectedSecretHex: SECRET_B,
    }, 0);
    expect(fresh.ok).toBe(true);
    expect(fresh.result.secret).toBe(SECRET_B);
    expect(fresh.nonce).toBe(1);
    expect(fresh.opId).not.toBe(first.opId);
    expect(fresh.opId).not.toBe(second.opId);

    // A concurrent key change and reservation both persist.
    const [keyChange, concurrentReserve] = await Promise.all([
      setSecret(pageA, SECRET_A),
      reserve(pageB, { nodeUrl: "https://d.example", shard: "/root", slotNonce: 0 }, 120),
    ]);
    expect(keyChange.ok).toBe(true);
    expect(concurrentReserve.ok).toBe(true);
    expect(concurrentReserve.nonce).toBe(1);
    const afterConcurrentKey = await record(pageA);
    expect(afterConcurrentKey.data.keys.deploy.secretHex).toBe(SECRET_A);
    expect(afterConcurrentKey.data.reservations.some((r) => r.opId === concurrentReserve.opId)).toBe(true);
    expect(afterConcurrentKey.data.reservations).toHaveLength(4);

    // Clearing the key in tab A makes tab B refuse rather than resurrecting it.
    expect((await clearSecret(pageA)).ok).toBe(true);
    const afterClear = await record(pageA);
    expect(Object.hasOwn(afterClear.data.keys, "deploy")).toBe(false);
    expect(afterClear.data.reservations).toHaveLength(4);
    const refused = await reserve(pageB, {
      nodeUrl: "https://c.example", shard: "/root", slotNonce: 0,
    }, 0);
    expect(refused.ok).toBe(false);
    expect(refused.error).toMatch(/no deploy key/);
    const finalRecord = await record(pageA);
    expect(Object.hasOwn(finalRecord.data.keys, "deploy")).toBe(false);
    expect(finalRecord.data.reservations).toHaveLength(4);
    const finalSnapshot = await snapshot(pageA);
    expect(finalSnapshot.secret).toBeUndefined();
  } finally {
    await context.close();
  }
});

test("authority corrupt record reads are nonmutating and quarantine refuses until explicit recovery", async ({ browser }) => {
  const { context, pageA, pageB } = await openTabs(browser);
  try {
    await clear(pageA);
    await pageA.evaluate(() => {
      localStorage.setItem("qos-signing-authority", "{bad");
      localStorage.removeItem("qos-signing-authority:quarantine");
    });
    await Promise.all([create(pageA), create(pageB)]);

    const before = await pageA.evaluate(() => window.__qosAuthorityHarness.storageState());
    for (const page of [pageA, pageB]) {
      const read = await page.evaluate(() => window.__qosAuthorityHarness.read());
      expect(read.loadStatus).toBe("quarantined");
      expect(read.secret).toBeNull();
      expect(read.reservations).toEqual([]);
      expect(read.unresolved).toEqual([]);
      const after = await page.evaluate(() => window.__qosAuthorityHarness.storageState());
      expect(after).toEqual(before);
    }

    const options = { nodeUrl: "https://node.example", shard: "/root", slotNonce: 0 };
    const deniedA = await reserve(pageA, options, 0);
    expect(deniedA.ok).toBe(false);
    expect(deniedA.error).toMatch(/quarantined/);
    expect(deniedA.calls).toBe(0);
    const afterLocked = await pageA.evaluate(() => window.__qosAuthorityHarness.storageState());
    expect(afterLocked.primary).toBeNull();
    expect(afterLocked.quarantine).toContain("{bad");

    // Reloading the other tab does not turn the quarantine into a fresh ledger.
    await pageB.reload({ waitUntil: "domcontentloaded" });
    await create(pageB);
    const setB = await setSecret(pageB, SECRET_A);
    expect(setB.ok).toBe(false);
    expect(setB.error).toMatch(/quarantined|explicit recovery/);
    const deniedB = await reserve(pageB, options, 0);
    expect(deniedB.ok).toBe(false);
    expect(deniedB.calls).toBe(0);
    expect(deniedB.error).toMatch(/quarantined|explicit recovery/);

    // Explicit recovery under the lock clears quarantine and returns the discarded raw evidence.
    const recovered = await pageB.evaluate(() => window.__qosAuthorityHarness.recover());
    expect(recovered.ok).toBe(true);
    expect(recovered.result.recovered).toBe(true);
    expect(recovered.result.raw).toContain("{bad");
    expect((await pageB.evaluate(() => window.__qosAuthorityHarness.storageState())).quarantine).toBeNull();
    expect((await setSecret(pageB, SECRET_A)).ok).toBe(true);
    const next = await reserve(pageB, options, 0);
    expect(next.ok).toBe(true);
    expect(next.calls).toBe(1);
    const final = await record(pageB);
    expect(final.data.keys.deploy.secretHex).toBe(SECRET_A);
    expect(final.data.reservations).toHaveLength(1);
  } finally {
    await context.close();
  }
});
