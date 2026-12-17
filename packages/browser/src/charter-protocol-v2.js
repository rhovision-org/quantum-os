// Shared, offline charter protocol codec. No transport, persistence or vote policy.
import { sha256 } from "@noble/hashes/sha2.js";

const SCHEMA = "success-charter/2";
const PREFIX = "qos/charter-ref/2:";
const HEX = /^[a-f0-9]{64}$/;
const PUB = /^0[23][a-f0-9]{64}$/;
const OPTIONS = ["approve", "reject", "abstain"];
const encoder = new TextEncoder();
const deepFreeze = v => {
  if (v && typeof v === "object") { Object.values(v).forEach(deepFreeze); Object.freeze(v); }
  return v;
};
const contentKeys = "decisions,group,members,objectives,proposer,ratifiedAtSeq,schema,version";
const plain = v => !!v && typeof v === "object" && Object.getPrototypeOf(v) === Object.prototype;
const exact = (v, keys) => plain(v) && Object.keys(v).sort().join(",") === keys;

function canonical(v) {
  if (v === null || typeof v === "boolean" || typeof v === "string") return JSON.stringify(v);
  if (typeof v === "number" && Number.isFinite(v)) return JSON.stringify(v);
  if (Array.isArray(v)) {
    if (Object.keys(v).length !== v.length || Array.from({ length: v.length },
      (_, i) => Object.hasOwn(v, i)).includes(false)) throw new Error("sparse charter data");
    return "[" + v.map(canonical).join(",") + "]";
  }
  if (!plain(v)) throw new Error("charter content must be JSON data");
  return "{" + Object.keys(v).sort().map(k => JSON.stringify(k) + ":" + canonical(v[k])).join(",") + "}";
}

const digest = v => Array.from(sha256(encoder.encode(canonical(v))),
  x => x.toString(16).padStart(2, "0")).join("");

export function charterRuleV2(rule) {
  if (!exact(rule, "id,settings,version") || rule.version !== 1)
    throw new Error("unsupported charter rule or settings");
  if (rule.id === "simple-majority" && exact(rule.settings, ""))
    return { id: rule.id, version: 1, settings: {} };
  const q = rule.settings?.quorum;
  if (rule.id === "majority-with-quorum" && exact(rule.settings, "quorum")
      && exact(q, "denominator,numerator") && Number.isSafeInteger(q.numerator)
      && Number.isSafeInteger(q.denominator) && q.numerator >= 1 && q.numerator <= q.denominator) {
    return { id: rule.id, version: 1, settings: { quorum: { numerator: q.numerator, denominator: q.denominator } } };
  }
  throw new Error("unsupported charter rule or settings");
}

// The existing client's strict legacy projector must return its canonical body.
// This codec refuses a projector that strips any caller-supplied field/value.
export function buildCharterV2(legacyBody, rule, projectLegacy) {
  if (!exact(legacyBody, contentKeys) || legacyBody.schema !== "success-charter/1"
      || legacyBody.version !== 1 || typeof projectLegacy !== "function")
    throw new Error("invalid base charter content");
  if (!Number.isSafeInteger(legacyBody.ratifiedAtSeq) || legacyBody.ratifiedAtSeq < 0)
    throw new Error("invalid charter sequence");
  const wire = canonical(legacyBody);
  if (/cap:room:|room[_-]?cap|"personal[_-]?(?:goals?|notes?|habits?)"\s*:/i.test(wire))
    throw new Error("raw room capability or personal-state field is forbidden");
  const base = projectLegacy(legacyBody);
  if (canonical(base) !== wire) throw new Error("noncanonical base charter content");
  const content = { ...JSON.parse(wire), schema: SCHEMA, version: 2, charterRule: charterRuleV2(rule) };
  return { content, charterHash: digest(content) };
}

function unpackArtifact(artifact, projectLegacy) {
  if (!plain(artifact) || typeof artifact.charterHash !== "string" || !HEX.test(artifact.charterHash)
      || !Array.isArray(artifact.signatures) || !artifact.signatures.length)
    throw new Error("invalid signed charter");
  const { charterHash, signatures, charterRule, schema, version, ...fields } = artifact;
  if (schema !== SCHEMA || version !== 2) throw new Error("unsupported charter version");
  const body = buildCharterV2({ ...fields, schema: "success-charter/1", version: 1 }, charterRule, projectLegacy);
  if (body.charterHash !== charterHash) throw new Error("charter hash mismatch");
  const keys = signatures.map(s => {
    const m = typeof s === "string" && /^sc1:[a-f0-9]{64}:(0[23][a-f0-9]{64}):[a-f0-9]{128}$/.exec(s);
    if (!m) throw new Error("invalid wallet signature encoding");
    return m[1];
  });
  if (new Set(keys).size !== keys.length) throw new Error("duplicate wallet");
  return { body: body.content, keys: keys.sort() };
}

// Structural and hash preflight only. Callers must independently authorize wallets.
export function snapshotCharterV2Artifact(artifact, projectLegacy) {
  const snapshot = deepFreeze(JSON.parse(canonical(artifact)));
  unpackArtifact(snapshot, projectLegacy);
  return snapshot;
}

export function charterReferenceV2(artifact, voters, projectLegacy) {
  const { body, keys } = unpackArtifact(artifact, projectLegacy);
  if (!Array.isArray(voters) || !voters.length || new Set(voters).size !== voters.length
      || voters.some(v => typeof v !== "string" || !/^[A-Za-z0-9_-]{1,128}$/.test(v)))
    throw new Error("invalid charter roll");
  const reference = { hash: artifact.charterHash, locator: "urn:sha256:" + digest(artifact),
    signers: keys, roll: digest([...voters].sort()), rule: body.charterRule };
  const title = PREFIX + encodeURIComponent(canonical(reference));
  if (title.length > 4096) throw new Error("charter reference too large");
  return { reference, title };
}

// Until the original charter bytes and wallet authorization are verified, a
// reference is an observation only. Even a verified rule does not ratify it.
export function readCharterReferenceV2(observation, artifact, projectLegacy, verifyWallet) {
  if (!plain(observation) || typeof observation.title !== "string"
      || !observation.title.startsWith(PREFIX) || observation.title.length > 4096
      || observation.mode !== "approval" || !["open", "locked", "closed"].includes(observation.status)
      || !Array.isArray(observation.options) || canonical(observation.options) !== canonical(OPTIONS)
      || !Array.isArray(observation.guests) || observation.guests.length
      || (observation.rollLog !== undefined &&
        (!Array.isArray(observation.rollLog) || observation.rollLog.length)))
    throw new Error("not a v2 charter reference");
  const r = JSON.parse(decodeURIComponent(observation.title.slice(PREFIX.length)));
  if (!exact(r, "hash,locator,roll,rule,signers") || typeof r.hash !== "string" || !HEX.test(r.hash)
      || typeof r.roll !== "string" || !HEX.test(r.roll) || typeof r.locator !== "string"
      || !/^urn:sha256:[a-f0-9]{64}$/.test(r.locator) || !Array.isArray(r.signers) || !r.signers.length
      || r.signers.some((s, i) => typeof s !== "string" || !PUB.test(s) || (i > 0 && s <= r.signers[i - 1]))
      || PREFIX + encodeURIComponent(canonical(r)) !== observation.title)
    throw new Error("noncanonical v2 charter reference");
  charterRuleV2(r.rule);
  if (observation.id !== "success-charter-" + r.hash)
    throw new Error("charter reference proposal id mismatch");
  if (!Array.isArray(observation.voters) || !observation.voters.length
      || new Set(observation.voters).size !== observation.voters.length
      || observation.voters.some(v => typeof v !== "string" || !/^[A-Za-z0-9_-]{1,128}$/.test(v))
      || digest([...observation.voters].sort()) !== r.roll)
    throw new Error("charter reference roll mismatch");
  // A fresh Issue/4 record omits rollLog. Wallet/hash verification is
  // independent of opening history; never synthesize a log or certify it.
  const history = observation.rollLog === undefined ?
    { rollHistory: "not-reported", openingEvidence: "unverified" } : {};
  if (!artifact) return { status: "pending", charterHash: r.hash, ruleVerified: false, ...history };
  const snapshot = deepFreeze(JSON.parse(canonical(artifact)));
  if (snapshot.group?.id !== observation.gid
      || charterReferenceV2(snapshot, observation.voters, projectLegacy).title !== observation.title)
    throw new Error("charter reference does not match signed content");
  if (typeof verifyWallet !== "function" || verifyWallet(snapshot) !== true)
    throw new Error("charter wallets not verified");
  return { status: "pending", charterHash: r.hash, ruleVerified: true, rule: charterRuleV2(r.rule), ...history };
}


// Issue/4 stores the record under the requested key, not an embedded id.
// Its fresh record may omit rollLog. Preserve that absence as unverified.
export function observeCharterV2Issue(record, { proposalId, groupId }) {
  if (!plain(record) || record.gid !== groupId ||
      (Object.hasOwn(record, "id") && record.id !== proposalId) ||
      !plain(record.voters) || !plain(record.guests) ||
      Object.values(record.voters).some(marker => marker !== true))
    throw new Error("unexpected charter proposal, group or roll");
  const observed = readCharterReferenceV2(
    { ...record, id: proposalId, voters: Object.keys(record.voters), guests: Object.keys(record.guests) },
    null,
  );
  return { ...observed, proposalId, storedHash: observed.charterHash,
    artifact: "unverified", reason: "signed charter and opening evidence not verified" };
}
