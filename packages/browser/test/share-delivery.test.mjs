// share-delivery.test.mjs — ML-KEM delivery of secret-ballot packets (draft; #504).
import test from "node:test";
import assert from "node:assert/strict";
import * as S from "../src/secret-ballot.js";
import * as D from "../src/share-delivery.js";

const spec = { mode: "approval", options: ["A", "B", "C"] };
const committee = { t: 2, n: 3 };
const ballot = () => S.makeBallot({ iid: "i1", voter: "1111voter", spec, choice: ["B"], committee });
const wire = (p) => S.packetFromWire(JSON.parse(JSON.stringify(p, (_, v) => (typeof v === "bigint" ? v.toString(16) : v))), spec);

test("each tallier opens only its own packet, and it matches the commitment", async () => {
  const b = await ballot();
  const keys = [1, 2, 3].map(() => D.newTallierKey());
  const envs = await Promise.all(b.packets.map((p, j) => D.sealPacket(p, keys[j].publicKey)));
  for (let j = 0; j < 3; j++) {
    const opened = wire(await D.openPacket(envs[j], keys[j].seed, { iid: "i1", tallier: j + 1 }));
    assert.ok(await S.verifyPacket(opened, b.commitments[j]), "opened packet matches its commitment");
    const other = (j + 1) % 3;
    await assert.rejects(D.openPacket(envs[j], keys[other].seed, { iid: "i1", tallier: j + 1 }), /different key/);
  }
});

test("an envelope cannot be re-labelled or altered", async () => {
  const b = await ballot();
  const k = D.newTallierKey();
  const env = await D.sealPacket(b.packets[0], k.publicKey);
  await assert.rejects(D.openPacket({ ...env, voter: "1111someone" }, k.seed, { iid: "i1", tallier: 1 }), /does not open/);
  await assert.rejects(D.openPacket(env, k.seed, { iid: "i2", tallier: 1 }), /another issue/);
  await assert.rejects(D.openPacket(env, k.seed, { iid: "i1", tallier: 2 }), /another issue or tallier/);
  const ct = Buffer.from(env.ct, "base64"); ct[0] ^= 1;
  await assert.rejects(D.openPacket({ ...env, ct: ct.toString("base64") }, k.seed, { iid: "i1", tallier: 1 }), /does not open/);
});

test("a key is reproducible from its seed and the envelope carries no plaintext", async () => {
  const k = D.newTallierKey();
  assert.equal(D.tallierPublicKey(k.seed), k.publicKey);
  assert.equal(k.publicKey.length, 1184 * 2, "ML-KEM-768 public key");
  const b = await ballot();
  const env = await D.sealPacket(b.packets[0], k.publicKey);
  assert.doesNotMatch(JSON.stringify(env), /"cells"|"salt"/);
  assert.equal(env.key, await D.keyFingerprint(k.publicKey));
});

// ── conformance: NIST ACVP vectors for the primitive, independent of this library ──
import { readFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { ml_kem768 } from "@noble/post-quantum/ml-kem.js";

const acvp = JSON.parse(readFileSync(new URL("./data/acvp-ml-kem-768.json", import.meta.url)));
const hx = (h) => Uint8Array.from(Buffer.from(h, "hex"));
const sha = (b) => createHash("sha256").update(b).digest("hex");
const hexOf = (b) => Buffer.from(b).toString("hex");

test(`ACVP ML-KEM-768 (NIST ACVP-Server ${acvp.commit.slice(0, 7)}): keyGen, encapsulation, decapsulation, key check`, () => {
  assert.equal(acvp.parameterSet, "ML-KEM-768");
  for (const t of acvp.keyGen) {
    const k = ml_kem768.keygen(hx(t.d + t.z));
    assert.equal(sha(k.publicKey), t.ekSha256, `keyGen ${t.tcId} ek`);
    assert.equal(sha(k.secretKey), t.dkSha256, `keyGen ${t.tcId} dk`);
    assert.equal(D.tallierPublicKey(t.d + t.z), hexOf(k.publicKey), "a tallier seed is FIPS 203 d || z");
  }
  for (const t of acvp.encapsulation) {
    const e = ml_kem768.encapsulate(hx(t.ek), hx(t.m));
    assert.equal(sha(e.cipherText), t.cSha256, `encapsulation ${t.tcId} c`);
    assert.equal(hexOf(e.sharedSecret), t.k, `encapsulation ${t.tcId} k`);
  }
  for (const t of acvp.decapsulation) {
    assert.equal(hexOf(ml_kem768.decapsulate(hx(t.c), hx(t.dk))), t.k, `decapsulation ${t.tcId} (${t.reason})`);
  }
  for (const t of acvp.encapsulationKeyCheck) {
    let refused = false;
    try { ml_kem768.encapsulate(hx(t.ek)); } catch { refused = true; }
    assert.equal(refused, !t.testPassed, `key check ${t.tcId} (${t.reason})`);
  }
});

test("a malformed tallier key is refused before any envelope is made", async () => {
  const bad = acvp.encapsulationKeyCheck.find((t) => !t.testPassed);
  const b = await ballot();
  await assert.rejects(D.sealPacket(b.packets[0], bad.ek), /key check/);
  await assert.rejects(D.sealPacket(b.packets[0], "ab".repeat(100)), /ML-KEM-768 public key/);
});

test("the envelope format: exactly the known fields, each in range", async () => {
  const k = D.newTallierKey();
  const env = await D.sealPacket((await ballot()).packets[0], k.publicKey);
  assert.doesNotThrow(() => D.validateEnvelope(env));
  const bad = [
    [{ ...env, extra: 1 }, /unknown envelope field/],
    [{ ...env, v: "secret-ballot-delivery/2" }, /not a secret-ballot delivery/],
    [{ ...env, iid: "" }, /bad issue or voter/],
    [{ ...env, voter: "x".repeat(129) }, /bad issue or voter/],
    [{ ...env, tallier: 0 }, /bad tallier/],
    [{ ...env, tallier: 33 }, /bad tallier/],
    [{ ...env, tallier: 1.5 }, /bad tallier/],
    [{ ...env, key: "AB".repeat(32) }, /fingerprint/],
    [{ ...env, kem: env.kem.slice(0, -8) }, /ML-KEM ciphertext length/],
    [{ ...env, kem: "!!!!" }, /not base64/],
    [{ ...env, iv: Buffer.alloc(16).toString("base64") }, /nonce length/],
    [{ ...env, ct: "" }, /sealed length/],
    [null, /an envelope is an object/],
  ];
  for (const [e, re] of bad) {
    assert.throws(() => D.validateEnvelope(e), re);
    await assert.rejects(D.openPacket(e, k.seed, { iid: "i1", tallier: 1 }), re);
  }
  // A modified ML-KEM ciphertext decapsulates to a different secret (implicit rejection); AES-GCM refuses it.
  const kem = Buffer.from(env.kem, "base64"); kem[0] ^= 1;
  await assert.rejects(D.openPacket({ ...env, kem: kem.toString("base64") }, k.seed, { iid: "i1", tallier: 1 }), /does not open/);
});
