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
 * `eligiblePeers` is the room group's membership snapshot used for the poll.
 * Quorum counts distinct participating members, including abstentions.
 * Approval is a weighted strict majority of approve vs reject; abstentions
 * are excluded from that denominator. A missing ballot is not an abstention.
 * Quorum equality meets the configured threshold.
 */
export function evaluateCharterPollGate(rule, poll, weights, eligiblePeers) {
  const signedRule = charterRuleV2(rule);
  if (!poll || poll.status !== "closed" || poll.method !== "approval")
    throw new Error("ratification requires a closed approval poll");
  if (!Array.isArray(eligiblePeers) || !eligiblePeers.length || new Set(eligiblePeers).size !== eligiblePeers.length)
    throw new Error("invalid charter poll electorate");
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
  const electorate = new Set(eligiblePeers);
  const kindById = new Map([...optionIds].map(([kind, id]) => [id, kind]));
  const counts = { approve: 0, reject: 0, abstain: 0 };
  let cast = 0, totalWeight = 0;
  for (const [peer, choices] of Object.entries(ballots)) {
    if (!electorate.has(peer) || !Array.isArray(choices) || choices.length !== 1 || !kindById.has(choices[0]))
      throw new Error("ratification poll contains an invalid or non-single-choice ballot");
    const weight = weights ? (Object.hasOwn(weights, peer) ? weights[peer] : 0) : 1;
    if (!Number.isSafeInteger(weight) || weight < 0)
      throw new Error("ratification poll contains an invalid vote weight");
    cast++;
    totalWeight += weight;
    counts[kindById.get(choices[0])] += weight;
  }
  if (!Number.isSafeInteger(totalWeight)) throw new Error("ratification vote weight overflow");

  const eligible = eligiblePeers.length;
  const ballotSnapshot = Object.entries(ballots).sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0)
    .map(([peer, choices]) => [peer, choices[0]]);
  const electorateSnapshot = [...eligiblePeers].sort();
  const weightSnapshot = ballotSnapshot.map(([peer]) => [peer,
    weights ? (Object.hasOwn(weights, peer) ? weights[peer] : 0) : 1]);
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
    quorumMet,
    ballotHash: digest(ballotSnapshot),
    electorateHash: digest(electorateSnapshot),
    weightHash: digest(weightSnapshot),
  };
}
