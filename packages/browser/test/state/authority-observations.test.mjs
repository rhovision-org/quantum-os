import {
  createRunner, loadModule, assert, assertEqual, assertThrows, FaultyStorage, makeClock,
} from "./helpers/harness.mjs";

const authorityMod = await loadModule("./src/chain/authority.ts");
const obsMod = await loadModule("./src/chain/observations.ts");
const {
  SigningAuthority, authorityRecordSpec, validateSecretHex, normalizeNodeUrl,
  AUTHORITY_RECORD_KIND, isSigningAuthorityState, migrateAuthorityStateV1ToV2,
} = authorityMod;
const {
  mergeObservation, chainIdKey, sameChain, localAnnotation, isLocalAnnotation,
  chainValueOf, cursorKeyFor, parseCursorKey, advanceCursor, cursorApplies,
  emptyCursorBook, cursorBookGet, cursorBookSet,
} = obsMod;

const runner = createRunner("authority-observations.test.mjs");
const SECRET_A = "11".repeat(32);
const SECRET_B = "22".repeat(32);

/** Deterministic fake Web Locks manager: exclusive queue per resource. */
function fakeLocks() {
  const tails = new Map();
  const log = [];
  return {
    log,
    request(name, _opts, callback) {
      const prev = tails.get(name) ?? Promise.resolve();
      let release;
      const current = new Promise((res) => { release = res; });
      tails.set(name, prev.then(() => current));
      return prev.then(async () => {
        log.push(`acquire:${name}`);
        try { return await callback(); }
        finally { log.push(`release:${name}`); release(); }
      });
    },
  };
}

async function assertRejects(fn, pattern = null, message = "") {
  let threw = false;
  try { await fn(); } catch (error) {
    threw = true;
    if (pattern && !pattern.test(error instanceof Error ? error.message : String(error))) {
      throw new Error(`${message} rejected unexpectedly: ${error instanceof Error ? error.message : String(error)}`);
    }
  }
  if (!threw) throw new Error(message ? `${message}: expected rejection` : "expected rejection");
}

function makeAuthority(storage = new FaultyStorage(), clock = makeClock(100), options = {}) {
  let seq = 0;
  return new SigningAuthority({
    storage,
    now: clock.now,
    idSource: { next: () => `op-${++seq}` },
    locks: options.locks ?? fakeLocks(),
    ...options,
  });
}

await runner.test("secret lives in one dedicated authority record, outside config snapshots", async () => {
  const storage = new FaultyStorage();
  const auth = makeAuthority(storage);
  assertEqual(auth.loadStatus, "empty");
  assertEqual(auth.hasSecret(), false);
  await auth.setSecret(SECRET_A);
  assertEqual(auth.secret, SECRET_A);
  const record = JSON.parse(storage.getItem("qos-signing-authority"));
  assertEqual(record.v, 2);
  assertEqual(record.kind, AUTHORITY_RECORD_KIND);
  assertEqual(record.data.keys.deploy.secretHex, SECRET_A);
  // Fresh authority over same storage sees the secret.
  const reloaded = makeAuthority(storage);
  assertEqual(reloaded.secret, SECRET_A);
  await assertRejects(() => auth.setSecret("not-hex"), /base16/i, "invalid secret refused");
  assertEqual(auth.secret, SECRET_A);
  assertEqual(validateSecretHex("0x" + SECRET_B.toUpperCase()), SECRET_B);
});

await runner.test("clearSecret removes key material durably", async () => {
  const storage = new FaultyStorage();
  const auth = makeAuthority(storage);
  await auth.setSecret(SECRET_A);
  await auth.clearSecret();
  assertEqual(auth.hasSecret(), false);
  assertEqual(makeAuthority(storage).hasSecret(), false);
});

await runner.test("reserveAndSign persists a write-ahead reservation before releasing a signature", async () => {
  const storage = new FaultyStorage();
  const clock = makeClock(10);
  const auth = makeAuthority(storage, clock);
  await auth.setSecret(SECRET_A);
  let seenSecret = "";
  const signed = await auth.reserveAndSign({ nodeUrl: "https://node.example/", shard: "/root", slotNonce: 4 }, (secret, nonce) => {
    seenSecret = secret;
    // The durable record already contains the reservation when sign runs.
    const saved = JSON.parse(storage.getItem("qos-signing-authority"));
    assertEqual(saved.data.reservations.length, 1);
    assertEqual(saved.data.reservations[0].nonce, nonce);
    assertEqual(saved.data.reservations[0].state, "reserved");
    return `sig-${nonce}`;
  });
  assertEqual(seenSecret, SECRET_A);
  assertEqual(signed.nonce, 5);
  assertEqual(signed.result, "sig-5");
  assertEqual(signed.opId, "op-1");
  assertEqual(auth.reservations[0].nodeUrl, "https://node.example");
  assertEqual(auth.unresolved().length, 1);
});

await runner.test("allocations serialize; unresolved reservations block until chain evidence", async () => {
  const storage = new FaultyStorage();
  let n = 0;
  const auth = makeAuthority(storage, makeClock(100), { idSource: { next: () => `op-${++n}` } });
  await auth.setSecret(SECRET_A);
  const first = await auth.reserveAndSign({ nodeUrl: "https://a", shard: "/root", slotNonce: 0 }, (s, nonce) => nonce);
  assertEqual(first.nonce, 1);
  await assertRejects(
    () => auth.reserveAndSign({ nodeUrl: "https://a", shard: "/root", slotNonce: 0 }, () => 0),
    /unresolved nonce reservation/,
    "second allocation blocked while reservation unresolved",
  );

  // Chain evidence: slot advanced to 1 => consumed and reconciled.
  assertEqual(await auth.reconcileFromSlot({ nodeUrl: "https://a", slotNonce: 1 }), 1);
  assertEqual(auth.unresolved().length, 0);
  const second = await auth.reserveAndSign({ nodeUrl: "https://a", shard: "/root", slotNonce: 1 }, (s, nonce) => nonce);
  assertEqual(second.nonce, 2);
  assertEqual(second.reconciled, 0);

  // A higher slot nonce is respected.
  await auth.markConfirmed(second.opId);
  const third = await auth.reserveAndSign({ nodeUrl: "https://a", shard: "/root", slotNonce: 20 }, (s, nonce) => nonce);
  assertEqual(third.nonce, 21);
});

await runner.test("explicit node refusal releases reservation; ambiguous failure stays unresolved", async () => {
  const auth = makeAuthority(new FaultyStorage());
  await auth.setSecret(SECRET_A);
  const first = await auth.reserveAndSign({ nodeUrl: "https://a", shard: "/root", slotNonce: 0 }, () => "x");
  assertEqual(await auth.markSubmitted(first.opId), true);
  assertEqual(await auth.markFailed(first.opId, "node rejected"), true);
  assertEqual(auth.unresolved().length, 0);
  const next = await auth.reserveAndSign({ nodeUrl: "https://a", shard: "/root", slotNonce: 0 }, () => "y");
  assertEqual(next.nonce, 2);

  const pending = await auth.reserveAndSign({ nodeUrl: "https://a", shard: "/root", slotNonce: 2 }, () => "z");
  assertEqual(await auth.markSubmitted(pending.opId), true);
  assertEqual(auth.unresolved().length, 1, "submitted but not confirmed remains unresolved");
  // Different node has its own independent ledger.
  const otherNode = await auth.reserveAndSign({ nodeUrl: "https://b", shard: "/root", slotNonce: 0 }, () => 1);
  assertEqual(otherNode.nonce, 1);
});

await runner.test("signing failure releases the reservation and records no signature", async () => {
  const auth = makeAuthority(new FaultyStorage());
  await auth.setSecret(SECRET_A);
  let threw = false;
  try {
    await auth.reserveAndSign({ nodeUrl: "https://a", shard: "/root", slotNonce: 0 }, () => { throw new Error("signer failed"); });
  } catch (error) {
    threw = /signer failed/.test(error.message);
  }
  assert(threw, "signing error propagates");
  assertEqual(auth.unresolved().length, 0);
  assertEqual(auth.reservations[0].state, "failed");
});

await runner.test("persistence failure before release prevents signing and leaves state unchanged", async () => {
  const storage = new FaultyStorage();
  const auth = makeAuthority(storage);
  await auth.setSecret(SECRET_A);
  storage.failSet = true;
  let signed = false;
  let threw = false;
  try {
    await auth.reserveAndSign({ nodeUrl: "https://a", shard: "/root", slotNonce: 0 }, () => { signed = true; return 1; });
  } catch (error) {
    threw = /quota/.test(error.message);
  }
  assert(threw, "storage failure propagates");
  assertEqual(signed, false, "no signature released when reservation was not persisted");
  assertEqual(auth.reservations.length, 0);
  storage.failSet = false;
  const ok = await auth.reserveAndSign({ nodeUrl: "https://a", shard: "/root", slotNonce: 0 }, () => 1);
  assertEqual(ok.nonce, 1);
});

await runner.test("newer authority record is preserved read-only; corrupt record quarantines under lock and refuses until recovery", async () => {
  const newerRaw = JSON.stringify({ v: 4, kind: AUTHORITY_RECORD_KIND, data: { keys: {}, reservations: [] } });
  const storage = new FaultyStorage({ "qos-signing-authority": newerRaw });
  const auth = makeAuthority(storage);
  assertEqual(auth.loadStatus, "newer");
  await assertRejects(() => auth.setSecret(SECRET_A), /read-only|newer/, "write refused");

  const corruptRaw = "{bad";
  const corrupt = new FaultyStorage({ "qos-signing-authority": corruptRaw });
  const writesBefore = corrupt.writes;
  const locks = fakeLocks();
  // Record storage repairs in the same event log as lock acquire/release so
  // the test can assert quarantine happened inside the authority lease.
  const originalSet = corrupt.setItem.bind(corrupt);
  corrupt.setItem = (key, value) => { locks.log.push(`set:${key}`); return originalSet(key, value); };
  const originalRemove = corrupt.removeItem.bind(corrupt);
  corrupt.removeItem = (key) => { locks.log.push(`remove:${key}`); return originalRemove(key); };
  const q = makeAuthority(corrupt, makeClock(100), { locks });
  assertEqual(q.loadStatus, "quarantined");
  assert(/invalid JSON/.test(q.loadReason ?? ""), "validation-only read reports the corruption");
  // Ordinary reads must be side-effect-free: no quarantine write, no removal,
  // no migration write, and no secret/reservations from a corrupt record.
  assertEqual(q.secret, undefined);
  assertEqual(q.hasSecret(), false);
  assertEqual(q.reservations, []);
  assertEqual(q.unresolved(), []);
  assertEqual(corrupt.writes, writesBefore, "validation-only reads do not write storage");
  assertEqual(corrupt.getItem("qos-signing-authority"), corruptRaw, "corrupt primary preserved by reads");
  assertEqual(corrupt.getItem("qos-signing-authority:quarantine"), null, "no quarantine written by reads");

  // A locked mutation quarantines the corrupt primary under the authority lock
  // and refuses the mutation (never treats the record as a fresh ledger).
  await assertRejects(() => q.setSecret(SECRET_A), /quarantined/, "key change refused while corrupt");
  assert(locks.log.some((x) => x.startsWith("acquire:")), "quarantine ran under the authority lock");
  assert(locks.log.some((x) => x.startsWith("release:")), "authority lock released");
  assertEqual(corrupt.getItem("qos-signing-authority"), null, "corrupt primary moved under lock");
  assert(corrupt.getItem("qos-signing-authority:quarantine") !== null, "corrupt record kept in quarantine");
  const acquireAt = locks.log.findIndex((x) => x.startsWith("acquire:"));
  const releaseAt = locks.log.findLastIndex((x) => x.startsWith("release:"));
  const quarantineSetAt = locks.log.indexOf("set:qos-signing-authority:quarantine");
  const primaryRemoveAt = locks.log.indexOf("remove:qos-signing-authority");
  assert(acquireAt >= 0 && acquireAt < quarantineSetAt && quarantineSetAt < releaseAt,
    "quarantine write occurs inside the authority lock");
  assert(acquireAt < primaryRemoveAt && primaryRemoveAt < releaseAt,
    "corrupt primary removal occurs inside the authority lock");

  // A fresh authority (or reloaded tab) sees the quarantine artifact and
  // refuses signing/key changes until explicit recovery.
  const fresh = makeAuthority(corrupt, makeClock(100), { locks });
  assertEqual(fresh.loadStatus, "quarantined");
  const freshWrites = corrupt.writes;
  assertEqual(fresh.secret, undefined);
  assertEqual(fresh.reservations, []);
  assertEqual(corrupt.writes, freshWrites, "reads after quarantine are nonmutating");
  await assertRejects(() => fresh.setSecret(SECRET_A), /quarantined|explicit recovery/, "fresh authority refuses key change");
  let signed = false;
  await assertRejects(
    () => fresh.reserveAndSign({ nodeUrl: "https://a", shard: "/root", slotNonce: 0 }, () => { signed = true; return 1; }),
    /quarantined|explicit recovery/,
    "fresh authority refuses signing",
  );
  assertEqual(signed, false, "signer callback never ran while quarantined");

  // Explicit recovery clears the quarantine under the lock; only then may a
  // key be set and a reservation allocated.
  const recovered = await fresh.recoverQuarantined();
  assertEqual(recovered.recovered, true);
  assert(typeof recovered.raw === "string" && recovered.raw.includes("{bad"), "explicit recovery returns the discarded raw evidence");
  assertEqual(corrupt.getItem("qos-signing-authority:quarantine"), null, "quarantine cleared by explicit recovery");
  await fresh.setSecret(SECRET_A);
  assertEqual(fresh.secret, SECRET_A);
  const ok = await fresh.reserveAndSign({ nodeUrl: "https://a", shard: "/root", slotNonce: 0 }, (secret, nonce) => nonce);
  assertEqual(ok.nonce, 1);
});

await runner.test("serialized() preserves order across async operations", async () => {
  const auth = makeAuthority(new FaultyStorage());
  await auth.setSecret(SECRET_A);
  const order = [];
  const p1 = auth.serialized(async (secret) => {
    order.push(`start-${secret.slice(0, 2)}`);
    await new Promise((r) => setTimeout(r, 10));
    order.push("end-1");
  });
  const p2 = auth.serialized(async () => { order.push("start-2"); order.push("end-2"); });
  await Promise.all([p1, p2]);
  assertEqual(order, ["start-11", "end-1", "start-2", "end-2"]);
});

await runner.test("authority record spec declares key, version, and unit", async () => {
  const spec = authorityRecordSpec();
  assertEqual(spec.kind, AUTHORITY_RECORD_KIND);
  assertEqual(spec.key, "qos-signing-authority");
  assertEqual(spec.version, 2);
  assert(spec.atomicUnit.includes("signing authority"));
  assertEqual(normalizeNodeUrl("https://x/"), "https://x");
});

await runner.test("two authorities over shared storage serialize allocations with Web Locks", async () => {
  const storage = new FaultyStorage();
  const locks = fakeLocks();
  const clock = makeClock(100);
  const a = new SigningAuthority({ storage, locks, now: clock.now });
  const b = new SigningAuthority({ storage, locks, now: clock.now });
  await a.setSecret(SECRET_A);
  let signatures = 0;
  const opts = { nodeUrl: "https://a", shard: "/root", slotNonce: 0 };
  const results = await Promise.allSettled([
    a.reserveAndSign(opts, (secret, nonce) => {
      assertEqual(secret, SECRET_A);
      signatures++;
      return `first-${nonce}`;
    }),
    b.reserveAndSign(opts, (secret, nonce) => {
      assertEqual(secret, SECRET_A);
      signatures++;
      return `second-${nonce}`;
    }),
  ]);
  const fulfilled = results.filter((r) => r.status === "fulfilled");
  const rejected = results.filter((r) => r.status === "rejected");
  assertEqual(fulfilled.length, 1, "exactly one tab releases a signature");
  assertEqual(rejected.length, 1, "the other tab refuses while unresolved");
  assert(/unresolved nonce reservation/.test(rejected[0].reason.message), "loser sees unresolved reservation");
  assertEqual(signatures, 1, "signer callback ran once");
  const record = JSON.parse(storage.getItem("qos-signing-authority"));
  assertEqual(record.data.reservations.length, 1, "only one reservation persisted");
  assertEqual(record.data.reservations[0].nonce, 1);
  assertEqual(record.data.reservations[0].state, "reserved");

  // Verified reconciliation allows the next allocation to proceed.
  await a.reconcileFromSlot({ nodeUrl: "https://a", slotNonce: 1 });
  const next = await b.reserveAndSign({ ...opts, slotNonce: 1 }, (secret, nonce) => nonce);
  assertEqual(next.nonce, 2);
});

await runner.test("without cross-tab locks signing and key changes refuse", async () => {
  const storage = new FaultyStorage();
  const seeded = makeAuthority(storage);
  await seeded.setSecret(SECRET_A);
  const unlocked = new SigningAuthority({ storage, locks: null, now: makeClock(100).now });
  await assertRejects(() => unlocked.setSecret(SECRET_B), /cross-tab lock unavailable/, "key change refused");
  await assertRejects(
    () => unlocked.reserveAndSign({ nodeUrl: "https://a", shard: "/root", slotNonce: 0 }, () => 1),
    /cross-tab lock unavailable/,
    "signing refused",
  );
  assertEqual(unlocked.secret, SECRET_A, "existing key preserved");
  assertEqual(JSON.parse(storage.getItem("qos-signing-authority")).data.reservations.length, 0);
});

await runner.test("reload and storage failure retain the original reservation", async () => {
  const storage = new FaultyStorage();
  const locks = fakeLocks();
  const clock = makeClock(100);
  const a = new SigningAuthority({ storage, locks, now: clock.now });
  await a.setSecret(SECRET_A);
  const first = await a.reserveAndSign({ nodeUrl: "https://a", shard: "/root", slotNonce: 0 }, (s, n) => n);
  assertEqual(first.nonce, 1);

  // Reload: a fresh authority sees the durable reservation and refuses.
  const reloaded = new SigningAuthority({ storage, locks, now: clock.now });
  await assertRejects(
    () => reloaded.reserveAndSign({ nodeUrl: "https://a", shard: "/root", slotNonce: 0 }, () => 2),
    /unresolved nonce reservation/,
    "reloaded authority still blocked",
  );

  // Storage failure on another node releases no signature and leaves the
  // original reservation intact.
  storage.failSet = true;
  let signed = false;
  await assertRejects(
    () => reloaded.reserveAndSign({ nodeUrl: "https://b", shard: "/root", slotNonce: 0 }, () => { signed = true; return 3; }),
    /quota/,
    "write failure propagates",
  );
  assertEqual(signed, false, "no signature on failed persistence");
  storage.failSet = false;
  const record = JSON.parse(storage.getItem("qos-signing-authority"));
  assertEqual(record.data.reservations.length, 1);
  assertEqual(record.data.reservations[0].opId, first.opId);
  assertEqual(record.data.reservations[0].nonce, 1);
  assertEqual(record.data.reservations[0].state, "reserved");
});

await runner.test("stale contexts preserve reservations and do not resurrect replaced keys", async () => {
  const storage = new FaultyStorage();
  const locks = fakeLocks();
  const clock = makeClock(100);
  const a = new SigningAuthority({ storage, locks, now: clock.now });
  const b = new SigningAuthority({ storage, locks, now: clock.now });
  await a.setSecret(SECRET_A);
  // b was constructed with the old state; a replaces the key.
  await a.setSecret(SECRET_B);

  // b fresh-reads the replacement key and preserves reservations when signing.
  const first = await b.reserveAndSign(
    { nodeUrl: "https://a", shard: "/root", slotNonce: 0, expectedSecretHex: SECRET_B },
    (secret, nonce) => {
      assertEqual(secret, SECRET_B);
      return nonce;
    },
  );
  assertEqual(first.nonce, 1);
  let record = JSON.parse(storage.getItem("qos-signing-authority"));
  assertEqual(record.data.keys.deploy.secretHex, SECRET_B);
  assertEqual(record.data.reservations.length, 1);

  // A stale expected key refuses without rewriting the key or reservation.
  await assertRejects(
    () => b.reserveAndSign(
      { nodeUrl: "https://b", shard: "/root", slotNonce: 0, expectedSecretHex: SECRET_A },
      () => 99,
    ),
    /deploy key changed/,
    "stale key refused",
  );
  record = JSON.parse(storage.getItem("qos-signing-authority"));
  assertEqual(record.data.keys.deploy.secretHex, SECRET_B);
  assertEqual(record.data.reservations.length, 1);

  // A key change in one context keeps the other context's outstanding reservation.
  await a.setSecret(SECRET_A);
  record = JSON.parse(storage.getItem("qos-signing-authority"));
  assertEqual(record.data.keys.deploy.secretHex, SECRET_A);
  assertEqual(record.data.reservations.length, 1, "reservation preserved across key change");

  // Clearing the key in one context makes the stale context refuse rather than
  // writing the old key back.
  await a.clearSecret();
  await assertRejects(
    () => b.reserveAndSign({ nodeUrl: "https://c", shard: "/root", slotNonce: 0 }, () => 5),
    /no deploy key/,
    "stale context refuses after key removal",
  );
  record = JSON.parse(storage.getItem("qos-signing-authority"));
  assertEqual(Object.hasOwn(record.data.keys, "deploy"), false, "old key not resurrected");
  assertEqual(record.data.reservations.length, 1);
});

await runner.test("default operation IDs stay distinct across reinitialization and transitions target the new entry", async () => {
  const storage = new FaultyStorage();
  const locks = fakeLocks();
  const clock = makeClock(100);
  const firstAuth = new SigningAuthority({ storage, locks, now: clock.now });
  await firstAuth.setSecret(SECRET_A);
  const first = await firstAuth.reserveAndSign(
    { nodeUrl: "https://a", shard: "/root", slotNonce: 0 },
    (s, n) => n,
  );
  assert(/^op-/.test(first.opId), "production default ID has op- prefix");
  assertEqual(await firstAuth.markConfirmed(first.opId), true);

  const secondAuth = new SigningAuthority({ storage, locks, now: clock.now });
  const second = await secondAuth.reserveAndSign(
    { nodeUrl: "https://a", shard: "/root", slotNonce: 0 },
    (s, n) => n,
  );
  assertEqual(second.nonce, 2);
  assert(second.opId !== first.opId, "new reservation gets a fresh operation ID");
  assertEqual(await secondAuth.markSubmitted(second.opId), true);
  const record = JSON.parse(storage.getItem("qos-signing-authority"));
  const oldEntry = record.data.reservations.find((r) => r.opId === first.opId);
  const newEntry = record.data.reservations.find((r) => r.opId === second.opId);
  assertEqual(oldEntry.state, "confirmed", "old terminal entry preserved");
  assertEqual(newEntry.state, "submitted", "transition addresses the new reservation");

  // An ID source that repeats an existing ID is refused before persistence.
  let repeat = false;
  const dupAuth = makeAuthority(storage, clock, {
    idSource: { next: () => (repeat ? first.opId : ((repeat = true), "op-fresh-1")) },
  });
  const fresh = await dupAuth.reserveAndSign({ nodeUrl: "https://b", shard: "/root", slotNonce: 0 }, () => 1);
  assertEqual(fresh.opId, "op-fresh-1");
  assertEqual(await dupAuth.markFailed(fresh.opId, "test cleanup"), true);
  let signedDup = false;
  await assertRejects(
    () => dupAuth.reserveAndSign({ nodeUrl: "https://b", shard: "/root", slotNonce: 0 }, () => { signedDup = true; return 2; }),
    /duplicate operation id/,
    "duplicate operation ID refused",
  );
  assertEqual(signedDup, false);
});

await runner.test("v1 duplicate operation IDs migrate conservatively and validator rejects duplicates", async () => {
  const baseReservation = {
    keyId: "deploy", nodeUrl: "https://a", shard: "/root",
    createdAt: 1, updatedAt: 2,
  };
  const v1State = {
    keys: { deploy: { id: "deploy", secretHex: SECRET_A, createdAt: 1 } },
    reservations: [
      { ...baseReservation, opId: "op-1", nonce: 1, state: "confirmed" },
      { ...baseReservation, opId: "op-1", nonce: 2, state: "reserved" },
    ],
  };
  assertEqual(isSigningAuthorityState(v1State), false, "v2 validator rejects duplicate op IDs");
  const migratedOnce = migrateAuthorityStateV1ToV2(v1State);
  const migratedTwice = migrateAuthorityStateV1ToV2(v1State);
  assertEqual(migratedOnce, migratedTwice, "migration is deterministic");
  assertEqual(isSigningAuthorityState(migratedOnce), true);
  const storage = new FaultyStorage({
    "qos-signing-authority": JSON.stringify({ v: 1, kind: AUTHORITY_RECORD_KIND, data: v1State }),
  });
  const auth = makeAuthority(storage);
  assertEqual(auth.loadStatus, "ok");
  assertEqual(
    JSON.parse(storage.getItem("qos-signing-authority")).v,
    1,
    "unlocked read leaves the migration for the locked write path",
  );

  // The locked transition migrates and persists v2 with the new unique IDs.
  assertEqual(await auth.markSubmitted("op-1"), true);
  const record = JSON.parse(storage.getItem("qos-signing-authority"));
  assertEqual(record.v, 2, "migration writes the current record version");
  assertEqual(record.data.reservations.length, 2, "no reservation discarded");
  const ids = record.data.reservations.map((r) => r.opId);
  assertEqual(new Set(ids).size, 2, "migrated IDs are unique");
  const unresolvedEntry = record.data.reservations.find((r) => r.opId === "op-1");
  assertEqual(unresolvedEntry.nonce, 2);
  assertEqual(unresolvedEntry.state, "submitted", "in-flight transition reached the unresolved entry");
  const confirmedEntry = record.data.reservations.find((r) => r.state === "confirmed");
  assertEqual(confirmedEntry.nonce, 1);
  assert(confirmedEntry.opId.startsWith("op-1#migrated-"), "terminal duplicate renamed");
  assert(/duplicate opId migrated from op-1/.test(confirmedEntry.note), "migration note recorded");

  // Multiple unresolved duplicates are all preserved, none discarded.
  const bothUnresolved = migrateAuthorityStateV1ToV2({
    keys: v1State.keys,
    reservations: [
      { ...baseReservation, opId: "op-9", nonce: 1, state: "reserved" },
      { ...baseReservation, opId: "op-9", nonce: 2, state: "submitted" },
    ],
  });
  assertEqual(bothUnresolved.reservations.length, 2);
  assertEqual(new Set(bothUnresolved.reservations.map((r) => r.opId)).size, 2);
  assert(bothUnresolved.reservations.every((r) => r.state === "reserved" || r.state === "submitted"));
});

// ---- chain observations ---------------------------------------------------

const chain = { node: "https://node.example/", shard: "/root" };
const base = { chain, contract: "rho:id:abc", blockNumber: 10, blockHash: "bbb", confirmation: "optimistic", value: "v10" };

await runner.test("confirmed observations are never replaced by optimistic or lower-block reads", async () => {
  const confirmed = mergeObservation(undefined, { ...base, confirmation: "confirmed" });
  const opt = mergeObservation(confirmed.observation, { ...base, blockNumber: 11, confirmation: "optimistic", value: "opt" });
  assertEqual(opt.changed, false);
  assertEqual(opt.observation.value, "v10");
  const lowerConfirmed = mergeObservation(confirmed.observation, { ...base, blockNumber: 9, confirmation: "confirmed", value: "old" });
  assertEqual(lowerConfirmed.changed, false);
  const higherConfirmed = mergeObservation(confirmed.observation, { ...base, blockNumber: 12, confirmation: "confirmed", value: "v12" });
  assertEqual(higherConfirmed.changed, true);
  assertEqual(higherConfirmed.observation.value, "v12");
  // Optimistic -> confirmed upgrades.
  const fresh = mergeObservation(undefined, base);
  const up = mergeObservation(fresh.observation, { ...base, confirmation: "confirmed" });
  assertEqual(up.changed, true);
  assertEqual(up.observation.confirmation, "confirmed");
});

await runner.test("same-block conflicting observations tie-break deterministically", async () => {
  const a = { ...base, confirmation: "confirmed", blockHash: "aaa", value: "A" };
  const b = { ...base, confirmation: "confirmed", blockHash: "zzz", value: "Z" };
  const ab = mergeObservation(a, b);
  const ba = mergeObservation(b, a);
  assertEqual(ab.observation.value, "Z");
  assertEqual(ba.observation.value, "Z");
  const replay = mergeObservation(a, { ...a });
  assertEqual(replay.changed, false);
});

await runner.test("chain identity is enforced and local annotations are separate", async () => {
  assertEqual(sameChain(chain, { node: "https://node.example", shard: "/root" }), true);
  assertEqual(chainIdKey(chain), chainIdKey({ node: "https://node.example", shard: "/root" }));
  assertThrows(() => mergeObservation(
    { ...base, confirmation: "confirmed" },
    { ...base, chain: { node: "https://other", shard: "/root" } },
  ), /chain identity mismatch/, "cross-chain merge refused");
  const ann = localAnnotation("group-record-uri", "rho:id:abc");
  assertEqual(isLocalAnnotation(ann), true);
  assertEqual(isLocalAnnotation(base), false);
  assertEqual(chainValueOf(undefined), undefined);
  assertEqual(chainValueOf({ ...base, confirmation: "confirmed" }), "v10");
});

await runner.test("cursors advance contiguously, replay idempotently, and refuse gaps/other scopes", async () => {
  const scope = { node: "https://node.example/", shard: "/root", contract: "rho:id:abc" };
  const key = cursorKeyFor(scope, "news");
  assertEqual(parseCursorKey(key), { node: "https://node.example", shard: "/root", contract: "rho:id:abc", channel: "news" });
  assertEqual(cursorApplies(key, scope, "news"), true);
  assertEqual(cursorApplies(key, scope, "other"), false);
  assertEqual(cursorApplies(key, { ...scope, shard: "/testnet" }, "news"), false);
  assertEqual(parseCursorKey("{bad"), null);

  let entry = { scope, channel: "news", position: 10 };
  const gap = advanceCursor(entry, { chain: scope, contract: scope.contract, blockNumber: 12 });
  assertEqual(gap.status, "gap-refused");
  assertEqual(gap.entry.position, 10);
  const replay = advanceCursor(entry, { chain: scope, contract: scope.contract, blockNumber: 10 });
  assertEqual(replay.status, "replay");
  const next = advanceCursor(entry, { chain: scope, contract: scope.contract, blockNumber: 11 });
  assertEqual(next.status, "advanced");
  assertEqual(next.entry.position, 11);
  entry = next.entry;
  const wrongChain = advanceCursor(entry, { chain: { node: "https://other", shard: "/root" }, contract: scope.contract, blockNumber: 12 });
  assertEqual(wrongChain.status, "chain-mismatch");

  let book = emptyCursorBook();
  assertEqual(cursorBookGet(book, scope, "news"), null);
  book = cursorBookSet(book, scope, "news", 11);
  assertEqual(cursorBookGet(book, scope, "news"), 11);
  assertEqual(cursorBookGet(book, scope, "other"), null);
  assertThrows(() => cursorBookSet(book, scope, "news", -1), /non-negative/, "negative cursor refused");
});

runner.summary();
