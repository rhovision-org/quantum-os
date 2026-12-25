// share-delivery.js — deliver a secret-ballot packet to its tallier, so that
// only that tallier can read it. EXPERIMENTAL, and a proposed exception to the
// hash-only rule: see docs/secret-ballots.md "Share delivery" and SECURITY.md.
// Aria concurred on the narrow design exception (#504); the implementation is still a draft under review on #512.
//
// Why this is needed. A secret-ballot packet is a tallier's share of a vote.
// The room's control plane is sealed with ONE key derived from the room token
// (room-crypto.js), which every member holds, so a packet sent there could be
// read by any member who also sees the relay's traffic. A direct WebRTC channel
// is readable only by the tallier, but its DTLS key exchange is classical
// ECDHE, so a recorded copy could be opened by a future quantum computer.
//
// What this does. Each tallier makes an ML-KEM-768 key pair (FIPS 203) and
// announces the public key. A voter encapsulates to that key, which gives the
// two of them a shared secret; HKDF-SHA256 turns it into an AES-256-GCM key,
// and AES-GCM is what keeps the packet confidential and detects tampering.
// The envelope can then travel over any channel, the room's included, because
// only the holder of the tallier's secret key can derive that AES key. The
// version, issue, voter, tallier number and the public key's fingerprint are
// bound in as GCM additional data, so an envelope cannot be re-labelled.
//
// What the claim is, and is not. FIPS 203 is the algorithm standard; this
// library is not a CMVP-validated module, and the ACVP vectors in
// test/share-delivery.test.mjs check the primitive's outputs, not this
// protocol. Opening an envelope proves only that it was sealed to this key
// with this context. It does not prove the packet is the one the voter
// committed to (secret-ballot.js verifyPacket against the commitment read at
// close does), that the round is authorized, or who the tallier is. Nothing
// here gives anonymity or everlasting privacy by itself; see
// docs/secret-ballots.md "Guarantees and limits".
//
// The scope of the exception (concurred narrowly by Aria on #504):
//   - ML-KEM is used ONLY here, to encrypt packets to talliers;
//   - it never signs anything and never touches tokens, dyncap or the vault;
//   - nothing it encrypts goes on chain;
//   - a tallier key is per issue.
//
// Not enforced here, and so the caller's and the tallier's job:
//   - authenticating the tallier's public key (ballot-flow.js seals only to a
//     key whose fingerprint the tallier recorded on chain, Issue/5 secret key);
//   - keeping the seed private and deleting it once the tally is published
//     (ballot-flow.js forgetKey exists; nothing calls it automatically);
//   - deciding what to do with a packet that fails its commitment.
//
// Library: @noble/post-quantum 0.8.1, pinned. Its README (0.8.1) says it has
// not been independently audited; it was self-audited at 0.6.1, is tested
// against ACVP, and independent ACVP reproducibility evidence exists for
// 0.7.0. Symmetric parts are WebCrypto.
import { ml_kem768 } from "@noble/post-quantum/ml-kem.js";

export const DELIVERY_VERSION = "secret-ballot-delivery/1";
const SEED_BYTES = 64; // ML-KEM-768 deterministic keygen seed (d || z)

/** The envelope format, secret-ballot-delivery/1. Anything else is refused. */
export const ENVELOPE_LIMITS = Object.freeze({
  idMax: 128,          // iid and voter: non-empty strings up to this many characters
  tallierMax: 32,      // tallier number: 1 to this (secret-ballot.js MAX_TALLIERS)
  kemBytes: 1088,      // ML-KEM-768 ciphertext
  ivBytes: 12,         // AES-GCM nonce
  ctMaxBytes: 1 << 20, // sealed packet, tag included
  publicKeyBytes: 1184,
});
const FIELDS = ["v", "iid", "voter", "tallier", "key", "kem", "iv", "ct"];

const enc = new TextEncoder();
const dec = new TextDecoder();
const subtle = () => {
  const s = globalThis.crypto?.subtle;
  if (!s) throw new Error("WebCrypto unavailable (needs a secure context, or Node >= 20)");
  return s;
};
const toHex = (b) => Array.from(b, (x) => x.toString(16).padStart(2, "0")).join("");
const fromHex = (h) => {
  if (typeof h !== "string" || h.length % 2 || /[^0-9a-f]/.test(h)) throw new Error("not hex");
  return Uint8Array.from(h.match(/../g) ?? [], (x) => parseInt(x, 16));
};
const toB64 = (b) => { let s = ""; for (const x of b) s += String.fromCharCode(x); return btoa(s); };
const fromB64 = (s) => {
  if (typeof s !== "string" || !/^[A-Za-z0-9+/]*={0,2}$/.test(s) || s.length % 4) throw new Error("not base64");
  return Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
};
const validId = (x) => typeof x === "string" && x.length > 0 && x.length <= ENVELOPE_LIMITS.idMax;

/**
 * Check an envelope's shape before any cryptography: exactly the known fields,
 * each in range. Returns the decoded bytes, or throws saying what is wrong.
 */
export function validateEnvelope(e) {
  if (!e || typeof e !== "object" || Array.isArray(e)) throw new Error("an envelope is an object");
  const extra = Object.keys(e).filter((k) => !FIELDS.includes(k));
  if (extra.length) throw new Error(`unknown envelope field: ${extra.join(", ")}`);
  if (e.v !== DELIVERY_VERSION) throw new Error("not a secret-ballot delivery");
  if (!validId(e.iid) || !validId(e.voter)) throw new Error("bad issue or voter id");
  if (!Number.isInteger(e.tallier) || e.tallier < 1 || e.tallier > ENVELOPE_LIMITS.tallierMax) throw new Error("bad tallier number");
  if (typeof e.key !== "string" || !/^[0-9a-f]{64}$/.test(e.key)) throw new Error("bad key fingerprint");
  const kem = fromB64(e.kem), iv = fromB64(e.iv), ct = fromB64(e.ct);
  if (kem.length !== ENVELOPE_LIMITS.kemBytes) throw new Error("bad ML-KEM ciphertext length");
  if (iv.length !== ENVELOPE_LIMITS.ivBytes) throw new Error("bad nonce length");
  if (ct.length < 17 || ct.length > ENVELOPE_LIMITS.ctMaxBytes) throw new Error("bad sealed length");
  return { kem, iv, ct };
}

/** SHA-256 fingerprint of a public key, as hex. */
export async function keyFingerprint(publicKeyHex) {
  return toHex(new Uint8Array(await subtle().digest("SHA-256", fromHex(publicKeyHex))));
}

/** A tallier's key for one issue. Keep `seed` private; announce `publicKey`. */
export function newTallierKey(rng = (n) => globalThis.crypto.getRandomValues(new Uint8Array(n))) {
  const seed = rng(SEED_BYTES);
  return { seed: toHex(seed), publicKey: tallierPublicKey(toHex(seed)) };
}

/** The public key for a seed (the seed is all a tallier needs to keep). */
export function tallierPublicKey(seedHex) {
  const seed = fromHex(seedHex);
  if (seed.length !== SEED_BYTES) throw new Error("a tallier seed is 64 bytes");
  return toHex(ml_kem768.keygen(seed).publicKey);
}

const aadOf = (iid, voter, tallier, fingerprint) =>
  enc.encode([DELIVERY_VERSION, iid, voter, String(tallier), fingerprint].join("|"));

async function aesKey(sharedSecret, kemCt) {
  const ikm = await subtle().importKey("raw", sharedSecret, "HKDF", false, ["deriveKey"]);
  const salt = new Uint8Array(await subtle().digest("SHA-256", kemCt));
  return subtle().deriveKey({ name: "HKDF", hash: "SHA-256", salt, info: enc.encode(DELIVERY_VERSION) },
    ikm, { name: "AES-GCM", length: 256 }, false, ["encrypt", "decrypt"]);
}

/**
 * Seal one packet (from secret-ballot.js makeBallot) for its tallier.
 * `packet` must name the same iid, voter and tallier that the envelope does.
 */
export async function sealPacket(packet, tallierPublicKeyHex) {
  const { iid, voter, tallier } = packet ?? {};
  if (typeof iid !== "string" || typeof voter !== "string" || !Number.isInteger(tallier)) throw new Error("not a secret-ballot packet");
  if (!validId(iid) || !validId(voter) || tallier < 1 || tallier > ENVELOPE_LIMITS.tallierMax) throw new Error("packet ids out of range");
  const pk = fromHex(tallierPublicKeyHex);
  if (pk.length !== ENVELOPE_LIMITS.publicKeyBytes) throw new Error("not an ML-KEM-768 public key");
  const fingerprint = await keyFingerprint(tallierPublicKeyHex);
  let cipherText, sharedSecret;
  // FIPS 203 encapsulation-key check: a malformed key is refused, not used.
  try { ({ cipherText, sharedSecret } = ml_kem768.encapsulate(pk)); } catch { throw new Error("the tallier key fails the ML-KEM key check"); }
  const key = await aesKey(sharedSecret, cipherText);
  const iv = globalThis.crypto.getRandomValues(new Uint8Array(12));
  const body = JSON.stringify(packet, (_, v) => (typeof v === "bigint" ? v.toString(16) : v));
  const ct = new Uint8Array(await subtle().encrypt({ name: "AES-GCM", iv, additionalData: aadOf(iid, voter, tallier, fingerprint) }, key, enc.encode(body)));
  return { v: DELIVERY_VERSION, iid, voter, tallier, key: fingerprint, kem: toB64(cipherText), iv: toB64(iv), ct: toB64(ct) };
}

/**
 * Open an envelope with the tallier's seed. Throws unless it is well formed,
 * was sealed to this key for this issue and tallier number, and the packet
 * inside names the same issue, voter and tallier as the envelope.
 *
 * Opening is not acceptance. The caller must still check the packet against
 * the voter's commitment as recorded at close (secret-ballot.js verifyPacket)
 * and that the round is the authorized one; ballot-flow.js step() does.
 */
export async function openPacket(envelope, seedHex, { iid, tallier }) {
  const e = envelope;
  const bytes = validateEnvelope(e);
  if (e.iid !== iid || e.tallier !== tallier) throw new Error("this envelope is for another issue or tallier");
  const { secretKey, publicKey } = ml_kem768.keygen(fromHex(seedHex));
  const fingerprint = await keyFingerprint(toHex(publicKey));
  if (e.key !== fingerprint) throw new Error("this envelope was sealed to a different key");
  // ML-KEM decapsulation never fails: a modified ciphertext yields a different,
  // pseudorandom secret (implicit rejection), and AES-GCM then refuses it.
  const key = await aesKey(ml_kem768.decapsulate(bytes.kem, secretKey), bytes.kem);
  let plain;
  try {
    plain = await subtle().decrypt({ name: "AES-GCM", iv: bytes.iv, additionalData: aadOf(e.iid, e.voter, e.tallier, fingerprint) }, key, bytes.ct);
  } catch {
    throw new Error("the envelope does not open: wrong key or altered");
  }
  const packet = JSON.parse(dec.decode(plain));
  if (packet?.iid !== e.iid || packet?.voter !== e.voter || packet?.tallier !== e.tallier) throw new Error("the packet inside does not match its envelope");
  return packet;
}
