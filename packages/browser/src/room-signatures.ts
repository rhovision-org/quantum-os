import { ed25519 } from "@noble/curves/ed25519.js";
import { sha256 } from "@noble/hashes/sha2.js";
import { bytesToHex, hexToBytes, utf8ToBytes } from "@noble/hashes/utils.js";
import { canonicalJson } from "./canonical-json.mjs";

export interface RoomRecord<T> {
  author: string;
  data: T;
  signature: string;
}

export const KEY_HEX = /^[0-9a-f]{64}$/;
const SIGNATURE_HEX = /^[0-9a-f]{128}$/;

export function digest(value: unknown): string {
  return bytesToHex(sha256(utf8ToBytes(canonicalJson(value))));
}

export function randomHex(bytes: number): string {
  return bytesToHex(crypto.getRandomValues(new Uint8Array(bytes)));
}

function payload(scope: string, author: string, data: unknown): Uint8Array {
  return utf8ToBytes(canonicalJson(["quantum-os/signed-room-record/1", scope, author, data]));
}

/** Use a different signing key in every room, derived from the local identity seed.
 *  `keyScope` signs a second kind of record with the key made for another scope
 *  (a group seat's key); the record itself stays bound to `scope`. */
export function roomSigner(seed: Uint8Array, scope: string, keyScope = scope) {
  const secret = sha256(utf8ToBytes(canonicalJson(["quantum-os/room-signing-key/1", keyScope, bytesToHex(seed)])));
  const author = bytesToHex(ed25519.getPublicKey(secret));
  return {
    author,
    sign<T>(data: T): RoomRecord<T> {
      return { author, data, signature: bytesToHex(ed25519.sign(payload(scope, author, data), secret)) };
    },
  };
}

/**
 * A signing key for one round alone, under the same record scope. Nothing
 * links it to `roomSigner`'s key or to another round's, so an anonymous round
 * says only "someone in this room wrote this". It is derived, not stored, so a
 * reload signs with the same key.
 */
export function roundSigner(seed: Uint8Array, scope: string, round: string) {
  const secret = sha256(utf8ToBytes(canonicalJson(["quantum-os/round-signing-key/1", scope, round, bytesToHex(seed)])));
  const author = bytesToHex(ed25519.getPublicKey(secret));
  return {
    author,
    sign<T>(data: T): RoomRecord<T> {
      return { author, data, signature: bytesToHex(ed25519.sign(payload(scope, author, data), secret)) };
    },
  };
}

/** An Ed25519 record can be verified after relay or reload without a transport peer ID. */
export function verifyRoomRecord<T>(scope: string, value: unknown): value is RoomRecord<T> {
  if (!value || typeof value !== "object") return false;
  const record = value as RoomRecord<T>;
  if (Object.keys(record).length !== 3 || typeof record.author !== "string" || !KEY_HEX.test(record.author)
    || typeof record.signature !== "string" || !SIGNATURE_HEX.test(record.signature)) return false;
  try {
    const bytes = payload(scope, record.author, record.data);
    return bytes.length <= 110_000 && ed25519.verify(hexToBytes(record.signature), bytes, hexToBytes(record.author), { zip215: false });
  } catch { return false; }
}
