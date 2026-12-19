import { ed25519 } from "@noble/curves/ed25519.js";
import { createHash } from "node:crypto";
import { canonicalJson } from "../../packages/browser/src/canonical-json.mjs";

export const digest = value => createHash("sha256").update(canonicalJson(value)).digest("hex");

export function verifyRoomRecord(scope, record) {
  if (!record || typeof record !== "object" || Object.keys(record).length !== 3 ||
      typeof record.author !== "string" || !/^[0-9a-f]{64}$/.test(record.author) ||
      typeof record.signature !== "string" || !/^[0-9a-f]{128}$/.test(record.signature)) return false;
  try {
    const bytes = Buffer.from(canonicalJson(["quantum-os/signed-room-record/1", scope, record.author, record.data]));
    return bytes.length <= 110_000 && ed25519.verify(Buffer.from(record.signature, "hex"), bytes,
      Buffer.from(record.author, "hex"), { zip215: false });
  } catch {
    return false;
  }
}
