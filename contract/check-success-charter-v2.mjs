import { strict as assert } from "node:assert";
import { createHash, createPublicKey, ECDH, verify } from "node:crypto";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";

const read = (name) => JSON.parse(readFileSync(new URL(name, import.meta.url), "utf8"));
const vectors = read("./success-charter-2-vector.json");
const legacy = read("./success-charter-1-vector.json");
const hashText = (bytes) => createHash("sha256").update(bytes).digest("hex");
const modulePath = process.argv[2];
assert.ok(modulePath && process.argv.length === 3, "Supply the repository's production v2 codec path");
const { buildCharterV2, charterReferenceV2 } = await import(pathToFileURL(resolve(modulePath)));

// Exercise the same production protocol module in each repository. The exact
// canonical v1 fixture is already normalized. Client-specific projection and
// signer membership/permissions remain in those clients' separate adapter tests.
const canonicalFixtureProjection = (value) => structuredClone(value);
assert.equal(vectors.legacyCharterHash, legacy.charterHash);
assert.equal(legacy.content.schema, "success-charter/1");
assert.equal(legacy.content.version, 1);
const pub = ECDH.convertKey(Buffer.from(vectors.signerPublicKey,"hex"), "secp256k1",
  undefined, undefined, "uncompressed");
const key = createPublicKey({
  key: Buffer.concat([Buffer.from("3056301006072a8648ce3d020106052b8104000a034200","hex"),pub]),
  format: "der", type: "spki",
});
const hashes = new Set(), titles = new Set();
for (const row of vectors.cases) {
  const { rule, charterHash, fixtureSignature, locator, titleSha256 } = row;
  const built = buildCharterV2(structuredClone(legacy.content), structuredClone(rule), canonicalFixtureProjection);
  assert.deepEqual(built, {
    content: { ...legacy.content, schema:"success-charter/2", version:2, charterRule:rule },
    charterHash,
  });
  const [tag, anchor, signer, compact, extra] = fixtureSignature.split(":");
  assert.deepEqual([tag, anchor, signer, extra], ["sc1", legacy.content.proposer, vectors.signerPublicKey, undefined]);
  assert.match(compact, /^[0-9a-f]{128}$/u);
  // The fixture key is explicitly synthetic. Verify the saved non-secret KAT
  // signatures using Node/OpenSSL, not a fresh invocation of the codec or signer.
  const authorization = ["qos:success-charter/1:handoff", charterHash, anchor].join("\n");
  assert.ok(verify("sha256", Buffer.from(authorization), { key, dsaEncoding:"ieee-p1363" },
    Buffer.from(compact,"hex")), "fixture signature must authenticate its exact v2 content hash");
  const artifact = { ...built.content, charterHash, signatures:[fixtureSignature] };
  const encoded = charterReferenceV2(artifact, vectors.voters, canonicalFixtureProjection);
  assert.deepEqual(encoded.reference,
    { hash:charterHash, locator, roll:vectors.rollDigest, signers:[signer], rule });
  assert.match(encoded.title, /^qos\/charter-ref\/2:/u);
  assert.equal(hashText(encoded.title), titleSha256);
  assert.deepEqual(charterReferenceV2(artifact, [...vectors.voters].reverse(), canonicalFixtureProjection), encoded);
  hashes.add(charterHash);
  titles.add(encoded.title);
}
assert.equal(vectors.cases.length, 3);
assert.equal(hashes.size, vectors.cases.length);
assert.equal(titles.size, vectors.cases.length);
assert.throws(() => buildCharterV2(legacy.content, undefined, canonicalFixtureProjection));
console.log("PASS success-charter/2 known-answer codec vectors (3); no native execution or ratification claimed");
