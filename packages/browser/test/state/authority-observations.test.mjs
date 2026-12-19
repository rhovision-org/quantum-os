import {
  createRunner, loadModule, assert, assertEqual, assertThrows, FaultyStorage, makeClock,
} from "./helpers/harness.mjs";

const authorityMod = await loadModule("./src/chain/authority.ts");
const obsMod = await loadModule("./src/chain/observations.ts");
const {
  SigningAuthority, authorityRecordSpec, validateSecretHex, normalizeNodeUrl,
  AUTHORITY_RECORD_KIND,
} = authorityMod;
const {
  mergeObservation, chainIdKey, sameChain, localAnnotation, isLocalAnnotation,
  chainValueOf, cursorKeyFor, parseCursorKey, advanceCursor, cursorApplies,
  emptyCursorBook, cursorBookGet, cursorBookSet,
} = obsMod;

const runner = createRunner("authority-observations.test.mjs");
const SECRET_A = "11".repeat(32);
const SECRET_B = "22".repeat(32);

function makeAuthority(storage = new FaultyStorage(), clock = makeClock(100)) {
  let seq = 0;
  return new SigningAuthority({ storage, now: clock.now, idSource: { next: () => `op-${++seq}` } });
}

await runner.test("secret lives in one dedicated authority record, outside config snapshots", async () => {
  const storage = new FaultyStorage();
  const auth = makeAuthority(storage);
  assertEqual(auth.loadStatus, "empty");
  assertEqual(auth.hasSecret(), false);
  auth.setSecret(SECRET_A);
  assertEqual(auth.secret, SECRET_A);
  const record = JSON.parse(storage.getItem("qos-signing-authority"));
  assertEqual(record.v, 1);
  assertEqual(record.kind, AUTHORITY_RECORD_KIND);
  assertEqual(record.data.keys.deploy.secretHex, SECRET_A);
  // Fresh authority over same storage sees the secret.
  const reloaded = makeAuthority(storage);
  assertEqual(reloaded.secret, SECRET_A);
  assertThrows(() => auth.setSecret("not-hex"), /base16/i, "invalid secret refused");
  assertEqual(auth.secret, SECRET_A);
  assertEqual(validateSecretHex("0x" + SECRET_B.toUpperCase()), SECRET_B);
});

await runner.test("clearSecret removes key material durably", async () => {
  const storage = new FaultyStorage();
  const auth = makeAuthority(storage);
  auth.setSecret(SECRET_A);
  auth.clearSecret();
  assertEqual(auth.hasSecret(), false);
  assertEqual(makeAuthority(storage).hasSecret(), false);
});

await runner.test("reserveAndSign persists a write-ahead reservation before releasing a signature", async () => {
  const storage = new FaultyStorage();
  const clock = makeClock(10);
  const auth = makeAuthority(storage, clock);
  auth.setSecret(SECRET_A);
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
  const auth = new SigningAuthority({ storage, idSource: { next: () => `op-${++n}` } });
  auth.setSecret(SECRET_A);
  const first = await auth.reserveAndSign({ nodeUrl: "https://a", shard: "/root", slotNonce: 0 }, (s, nonce) => nonce);
  assertEqual(first.nonce, 1);
  let blocked = false;
  try {
    await auth.reserveAndSign({ nodeUrl: "https://a", shard: "/root", slotNonce: 0 }, () => 0);
  } catch (error) {
    blocked = /unresolved nonce reservation/.test(error.message);
  }
  assert(blocked, "second allocation blocked while reservation unresolved");

  // Chain evidence: slot advanced to 1 => consumed and reconciled.
  assertEqual(auth.reconcileFromSlot({ nodeUrl: "https://a", slotNonce: 1 }), 1);
  assertEqual(auth.unresolved().length, 0);
  const second = await auth.reserveAndSign({ nodeUrl: "https://a", shard: "/root", slotNonce: 1 }, (s, nonce) => nonce);
  assertEqual(second.nonce, 2);
  assertEqual(second.reconciled, 0);

  // A higher slot nonce is respected.
  auth.markConfirmed(second.opId);
  const third = await auth.reserveAndSign({ nodeUrl: "https://a", shard: "/root", slotNonce: 20 }, (s, nonce) => nonce);
  assertEqual(third.nonce, 21);
});

await runner.test("explicit node refusal releases reservation; ambiguous failure stays unresolved", async () => {
  const auth = makeAuthority(new FaultyStorage());
  auth.setSecret(SECRET_A);
  const first = await auth.reserveAndSign({ nodeUrl: "https://a", shard: "/root", slotNonce: 0 }, () => "x");
  assertEqual(auth.markSubmitted(first.opId), true);
  assertEqual(auth.markFailed(first.opId, "node rejected"), true);
  assertEqual(auth.unresolved().length, 0);
  const next = await auth.reserveAndSign({ nodeUrl: "https://a", shard: "/root", slotNonce: 0 }, () => "y");
  assertEqual(next.nonce, 2);

  const pending = await auth.reserveAndSign({ nodeUrl: "https://a", shard: "/root", slotNonce: 2 }, () => "z");
  assertEqual(auth.markSubmitted(pending.opId), true);
  assertEqual(auth.unresolved().length, 1, "submitted but not confirmed remains unresolved");
  // Different node has its own independent ledger.
  const otherNode = await auth.reserveAndSign({ nodeUrl: "https://b", shard: "/root", slotNonce: 0 }, () => 1);
  assertEqual(otherNode.nonce, 1);
});

await runner.test("signing failure releases the reservation and records no signature", async () => {
  const auth = makeAuthority(new FaultyStorage());
  auth.setSecret(SECRET_A);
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
  auth.setSecret(SECRET_A);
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

await runner.test("newer authority record is preserved read-only; corrupt record quarantines", async () => {
  const newerRaw = JSON.stringify({ v: 4, kind: AUTHORITY_RECORD_KIND, data: { keys: {}, reservations: [] } });
  const storage = new FaultyStorage({ "qos-signing-authority": newerRaw });
  const auth = makeAuthority(storage);
  assertEqual(auth.loadStatus, "newer");
  assertThrows(() => auth.setSecret(SECRET_A), /read-only|newer/, "write refused");

  const corrupt = new FaultyStorage({ "qos-signing-authority": "{bad" });
  const q = makeAuthority(corrupt);
  assertEqual(q.loadStatus, "quarantined");
  q.setSecret(SECRET_A);
  assert(corrupt.getItem("qos-signing-authority:quarantine") !== null, "corrupt record kept");
});

await runner.test("serialized() preserves order across async operations", async () => {
  const auth = makeAuthority(new FaultyStorage());
  auth.setSecret(SECRET_A);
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
  assertEqual(spec.version, 1);
  assert(spec.atomicUnit.includes("signing authority"));
  assertEqual(normalizeNodeUrl("https://x/"), "https://x");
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
