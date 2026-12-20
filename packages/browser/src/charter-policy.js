// Shared by QuantumOS and RhoGov. Issue/4 accepts a caller-supplied roll.
// A commitment detects changes but cannot prove membership at the opening block.
import { sha256 } from "@noble/hashes/sha2.js";

export const OPTIONS = Object.freeze(["approve", "reject", "abstain"]);
const PREFIX = "qos/charter-ref/1:";
const RULE = "rho:gov:tally/approval;quorum=2*cast>roll;pass=2*approve>castWeight;abstain=cast";
const hex = /^[0-9a-f]{64}$/;
const pub = /^0[23][0-9a-f]{64}$/;
function canonical(v) {
  if (Array.isArray(v)) return "[" + v.map(canonical).join(",") + "]";
  if (!v || typeof v !== "object") return JSON.stringify(v);
  return "{" + Object.keys(v).sort().map(k => JSON.stringify(k)+":"+canonical(v[k])).join(",") + "}";
}
const digest = v => Array.from(sha256(new TextEncoder().encode(canonical(v))), b => b.toString(16).padStart(2,"0")).join("");

export function frozenRoll(voters) {
  if (!Array.isArray(voters) || !voters.length || new Set(voters).size !== voters.length ||
      voters.some(v => typeof v !== "string" || !/^[A-Za-z0-9_-]{1,128}$/.test(v)))
    throw new Error("invalid or empty charter electorate");
  return [...voters].sort();
}

function encode(hash, locator, signers, roll) {
  if (typeof hash !== "string" || !hex.test(hash) || typeof locator !== "string" ||
      !/^urn:sha256:[a-f0-9]{64}$/.test(locator) || !Array.isArray(signers) || !signers.length ||
      signers.some((s,i) => typeof s !== "string" || !pub.test(s) || (i && s <= signers[i-1])))
    throw new Error("invalid charter reference");
  const title = PREFIX + encodeURIComponent(canonical({ hash, locator, signers, roll, rule: RULE }));
  if (title.length > 4096) throw new Error("charter reference too large");
  return title;
}

// A legacy artifact cannot promise settings that the /1 reference ignores.
export function assertLegacyCharterPolicy(charter) {
  if (Object.hasOwn(charter, "charterRule"))
    throw new Error("explicit charterRule requires a versioned charter reference");
}

export function opening(charter, voters) {
  assertLegacyCharterPolicy(charter);
  const {charterHash, signatures, ...body} = charter;
  if (digest(body) !== charterHash) throw new Error("CHAIN_CONTENT_HASH_MISMATCH");
  const roll = frozenRoll(voters);
  const signers = signatures.map(s => s.split(":")[2]).sort();
  const locator = "urn:sha256:" + digest(charter);
  return { voters: roll, options: [...OPTIONS], locator,
    title: encode(charterHash, locator, signers, digest(roll)) };
}

export function inspectReference(issue, gid, hash) {
  if (issue.gid !== gid || issue.mode !== "approval" || canonical(issue.options) !== canonical(OPTIONS)
      || !["open","locked","closed"].includes(issue.status) || typeof issue.title !== "string"
      || !issue.title.startsWith(PREFIX) || issue.title.length > 4096)
    throw new Error("CHAIN_PROPOSAL_METADATA_MISMATCH");
  const voters = frozenRoll(issue.voters);
  if (!Array.isArray(issue.guests) || issue.guests.length ||
      !Array.isArray(issue.rollLog) || issue.rollLog.length)
    throw new Error("changed roll or guest electorate");
  const ref = JSON.parse(decodeURIComponent(issue.title.slice(PREFIX.length)));
  if (ref.hash !== hash || encode(hash, ref.locator, ref.signers, digest(voters)) !== issue.title)
    throw new Error("CHAIN_REFERENCE_MISMATCH");
  return { locator: ref.locator, signers: ref.signers, voters };
}

// A diagnostic, never a finality certificate. Include abstentions in both
// denominators. A native plurality cannot by itself demonstrate a majority.
export function auditVote(voters, ballots, native) {
  const roll = new Set(frozenRoll(voters));
  if (!ballots || typeof ballots !== "object" || Array.isArray(ballots)) throw new Error("missing ballots");
  const entries = Object.entries(ballots);
  for (const [addr, choices] of entries) {
    if (!roll.has(addr) || !Array.isArray(choices) || choices.length !== 1 || !OPTIONS.includes(choices[0]))
      throw new Error("invalid charter ballot");
  }
  const cast = entries.length;
  if (cast * 2 <= roll.size) return { cast, finding: "no-quorum" };
  if (!native || native.mode !== "approval" || canonical(native.ballots) !== canonical(ballots))
    throw new Error("native tally snapshot mismatch");
  let total = 0n, yes = 0n;
  for (const [addr, [choice]] of entries) {
    const weight = native.weights?.[addr];
    if (!Number.isSafeInteger(weight) || weight < 0) throw new Error("invalid native weight");
    total += BigInt(weight);
    if (choice === "approve") yes += BigInt(weight);
  }
  if (total === 0n || (yes * 2n > total && native.winner !== "approve"))
    throw new Error("inconsistent native tally");
  return { cast, finding: yes * 2n > total ? "majority" : "no-majority" };
}

// Keep the canonical signed bytes off chain. A URN is a lookup key, not a
// claim of public availability. Refuse a write if the local copy is lost.
export function archiveCharter(charter, locator, storage = globalThis.localStorage) {
  const bytes = canonical(charter);
  if ("urn:sha256:" + digest(charter) !== locator) throw new Error("archive hash mismatch");
  storage.setItem(locator, bytes);
  if (storage.getItem(locator) !== bytes) throw new Error("charter archive unavailable");
}

export function resolveCharter(locator, storage = globalThis.localStorage) {
  const raw = storage.getItem(locator);
  if (!raw) throw new Error("signed charter unavailable");
  const charter = JSON.parse(raw);
  if (canonical(charter) !== raw || "urn:sha256:" + digest(charter) !== locator)
    throw new Error("archive hash mismatch");
  return charter;
}

// Missing bytes are an explicit limitation of a reference-only read. A present
// but corrupt copy must fail verification rather than masquerade as absent.
export function checkLocalCopy(issue, ref, storage = globalThis.localStorage) {
  if (!storage?.getItem(ref.locator)) return "unavailable";
  const charter = resolveCharter(ref.locator, storage);
  if (charter.group?.id !== issue.gid || opening(charter, ref.voters).title !== issue.title)
    throw new Error("CHAIN_CONTENT_HASH_MISMATCH");
  return "hash-verified";
}
