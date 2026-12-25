// share-delivery.js — deliver a secret-ballot packet to its tallier, so that
// only that tallier can read it. EXPERIMENTAL, and a proposed exception to the
// hash-only rule: see docs/secret-ballots.md "Share delivery" and SECURITY.md.
// Do not merge until Aria concurs on quantum-os#504.
//
// Why this is needed. A secret-ballot packet is a tallier's share of a vote.
// The room's control plane is sealed with ONE key derived from the room token
// (room-crypto.js), which every member holds, so a packet sent there could be
// read by any member who also sees the relay's traffic. A direct WebRTC channel
// is readable only by the tallier, but its DTLS key exchange is classical
// ECDHE, so a recorded copy could be opened by a future quantum computer.
//
// What this does. Each tallier makes an ML-KEM-768 key pair (FIPS 203) and
// announces the public key. A voter encapsulates a fresh secret to that key,
// derives an AES-256-GCM key from it with HKDF-SHA256, and encrypts the packet.
// The envelope can then travel over ANY channel, the room's included, because
// only the holder of the tallier's secret key can open it. The issue, voter,
// tallier number and the public key's fingerprint are bound in as GCM
// additional data, so an envelope cannot be re-labelled for another voter,
// tallier or issue.
//
// The scope of the exception, kept narrow on purpose:
//   - ML-KEM is used ONLY here, to encrypt packets to talliers;
//   - it never signs anything and never touches tokens, dyncap or the vault;
//   - nothing it encrypts goes on chain;
//   - a tallier key is per issue and is thrown away after the tally.
//
// What it does not do: authenticate the tallier's public key. A key announced
// in the room must be dyncap-signed by the tallier (the app does that), or a
// relay that swaps keys reads every share. Recording each key's fingerprint
// on chain at `start` is the stronger follow-up; it is not built.
//
// Library: @noble/post-quantum (pinned), until browsers ship ML-KEM in
// WebCrypto. Symmetric parts are WebCrypto.
import { ml_kem768 } from "@noble/post-quantum/ml-kem.js";

export const DELIVERY_VERSION = "secret-ballot-delivery/1";
const SEED_BYTES = 64; // ML-KEM-768 deterministic keygen seed (d || z)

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
const fromB64 = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));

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
  const pk = fromHex(tallierPublicKeyHex);
  const fingerprint = await keyFingerprint(tallierPublicKeyHex);
  const { cipherText, sharedSecret } = ml_kem768.encapsulate(pk);
  const key = await aesKey(sharedSecret, cipherText);
  const iv = globalThis.crypto.getRandomValues(new Uint8Array(12));
  const body = JSON.stringify(packet, (_, v) => (typeof v === "bigint" ? v.toString(16) : v));
  const ct = new Uint8Array(await subtle().encrypt({ name: "AES-GCM", iv, additionalData: aadOf(iid, voter, tallier, fingerprint) }, key, enc.encode(body)));
  return { v: DELIVERY_VERSION, iid, voter, tallier, key: fingerprint, kem: toB64(cipherText), iv: toB64(iv), ct: toB64(ct) };
}

/**
 * Open an envelope with the tallier's seed. Throws unless it was sealed to this
 * key, for this issue and tallier number, and the packet inside names the same
 * issue, voter and tallier as the envelope. The caller still checks the packet
 * against the voter's on-chain commitment (secret-ballot.js verifyPacket).
 */
export async function openPacket(envelope, seedHex, { iid, tallier }) {
  const e = envelope ?? {};
  if (e.v !== DELIVERY_VERSION) throw new Error("not a secret-ballot delivery");
  if (e.iid !== iid || e.tallier !== tallier) throw new Error("this envelope is for another issue or tallier");
  const { secretKey, publicKey } = ml_kem768.keygen(fromHex(seedHex));
  const fingerprint = await keyFingerprint(toHex(publicKey));
  if (e.key !== fingerprint) throw new Error("this envelope was sealed to a different key");
  const kemCt = fromB64(e.kem);
  const key = await aesKey(ml_kem768.decapsulate(kemCt, secretKey), kemCt);
  let plain;
  try {
    plain = await subtle().decrypt({ name: "AES-GCM", iv: fromB64(e.iv), additionalData: aadOf(e.iid, e.voter, e.tallier, fingerprint) }, key, fromB64(e.ct));
  } catch {
    throw new Error("the envelope does not open: wrong key or altered");
  }
  const packet = JSON.parse(dec.decode(plain));
  if (packet?.iid !== e.iid || packet?.voter !== e.voter || packet?.tallier !== e.tallier) throw new Error("the packet inside does not match its envelope");
  return packet;
}
