// Evaluate the closed room ratification poll with the exact rule that will be
// committed by the V2 charter. Pure: no app state, storage, or network access.
import { charterRuleV2 } from "./charter-protocol-v2.js";
import { sha256 } from "@noble/hashes/sha2.js";

const digest = value => Array.from(sha256(new TextEncoder().encode(JSON.stringify(value))),
  byte => byte.toString(16).padStart(2, "0")).join("");
const labelOf = text => {
  const value = String(text ?? "").trim().toLowerCase().replace(/\s+/g, " ");
  if (/^(approve|adopt|yes|ratify)$/.test(value)) return "approve";
  if (/^(reject|no)$/.test(value)) return "reject";
  if (/^(abstain|stand aside)$/.test(value)) return "abstain";
  return null;
};

/**
 * `members` is the current room membership snapshot. One accepted direct
 * ballot set drives both delegation-weight resolution and quorum. A ballot
 * belongs to the current seat only when its admission matches the member's
 * admission (including legacy members with neither admission recorded).
 * Quorum counts distinct participating members, including abstentions.
 * Approval is a weighted strict majority of approve vs reject; abstentions
 * are excluded from that denominator. A missing ballot is not an abstention.
 * Quorum equality meets the configured threshold.
 */
export function evaluateCharterPollGate(rule, poll, members, weightsForAccepted) {
  const signedRule = charterRuleV2(rule);
  if (!poll || poll.status !== "closed" || poll.method !== "approval")
    throw new Error("ratification requires a closed approval poll");
  if (!members || typeof members !== "object" || Array.isArray(members))
    throw new Error("invalid charter poll electorate");
  const eligiblePeers = Object.keys(members);
  if (!eligiblePeers.length || eligiblePeers.some(peer => {
    const member = members[peer];
    return !member || typeof member !== "object" || Array.isArray(member)
      || (member.admission !== undefined && (typeof member.admission !== "string" || !member.admission));
  })) throw new Error("invalid charter poll electorate");
  if (!Array.isArray(poll.options) || poll.options.length < 2 || poll.options.length > 3)
    throw new Error("ratification poll must have approve, reject, and optionally abstain options");

  const optionIds = new Map();
  const seenIds = new Set();
  for (const option of poll.options) {
    const kind = labelOf(option?.text);
    if (!kind || optionIds.has(kind) || typeof option.id !== "string" || !option.id || seenIds.has(option.id))
      throw new Error("ratification poll options must uniquely identify approve, reject, and optional abstain");
    optionIds.set(kind, option.id);
    seenIds.add(option.id);
  }
  if (!optionIds.has("approve") || !optionIds.has("reject"))
    throw new Error("ratification poll requires approve and reject options");

  const ballots = poll.ballots;
  if (!ballots || typeof ballots !== "object" || Array.isArray(ballots))
    throw new Error("ratification poll ballots are unavailable");
  const admissions = poll.ballotAdmissions === undefined ? {} : poll.ballotAdmissions;
  if (!admissions || typeof admissions !== "object" || Array.isArray(admissions))
    throw new Error("invalid charter poll ballot admissions");
  const kindById = new Map([...optionIds].map(([kind, id]) => [id, kind]));
  const omitted = { empty: 0, invalid: 0, ineligible: 0 };
  const ballotSnapshot = [];
  for (const [peer, choices] of Object.entries(ballots)) {
    if (!Object.hasOwn(members, peer) || members[peer].admission !==
        (Object.hasOwn(admissions, peer) ? admissions[peer] : undefined)) {
      omitted.ineligible++;
      continue;
    }
    // Deselection is withdrawal, not abstention; approval controls may also
    // leave more than one selected option. Neither is a charter ballot.
    if (Array.isArray(choices) && choices.length === 0) {
      omitted.empty++;
      continue;
    }
    if (!Array.isArray(choices) || choices.length !== 1 || !kindById.has(choices[0])) {
      omitted.invalid++;
      continue;
    }
    ballotSnapshot.push([peer, choices[0]]);
  }
  ballotSnapshot.sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0);
  const accepted = new Set(ballotSnapshot.map(([peer]) => peer));
  const weights = weightsForAccepted(new Set(accepted));
  if (!weights || typeof weights !== "object" || Array.isArray(weights)
      || Object.keys(weights).some(peer => !accepted.has(peer)))
    throw new Error("ratification weights do not match accepted ballots");

  const counts = { approve: 0, reject: 0, abstain: 0 };
  let totalWeight = 0;
  for (const [peer, choice] of ballotSnapshot) {
    const weight = Object.hasOwn(weights, peer) ? weights[peer] : undefined;
    if (!Number.isSafeInteger(weight) || weight < 0)
      throw new Error("ratification poll contains an invalid vote weight");
    totalWeight += weight;
    counts[kindById.get(choice)] += weight;
  }
  if (!Number.isSafeInteger(totalWeight)) throw new Error("ratification vote weight overflow");

  const cast = ballotSnapshot.length;
  const eligible = eligiblePeers.length;
  const electorateSnapshot = [...eligiblePeers].sort();
  const weightSnapshot = ballotSnapshot.map(([peer]) => [peer, weights[peer]]);
  let quorumMet = true;
  if (signedRule.id === "majority-with-quorum") {
    const { numerator, denominator } = signedRule.settings.quorum;
    quorumMet = BigInt(cast) * BigInt(denominator) >= BigInt(eligible) * BigInt(numerator);
  }
  const decisiveWeight = counts.approve + counts.reject;
  const hasEffectiveVotes = decisiveWeight > 0;
  const strictMajority = hasEffectiveVotes && counts.approve > counts.reject;
  const passed = quorumMet && strictMajority;
  return {
    rule: signedRule,
    passed,
    reason: !quorumMet ? "quorum-not-met" : !hasEffectiveVotes ? "no-effective-votes"
      : strictMajority ? "passed" : "no-strict-approving-majority",
    approve: counts.approve,
    reject: counts.reject,
    abstain: counts.abstain,
    totalWeight,
    cast,
    eligible,
    omitted,
    quorumMet,
    ballotHash: digest(ballotSnapshot),
    electorateHash: digest(electorateSnapshot),
    weightHash: digest(weightSnapshot),
  };
}
