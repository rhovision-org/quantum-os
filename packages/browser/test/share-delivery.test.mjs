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
