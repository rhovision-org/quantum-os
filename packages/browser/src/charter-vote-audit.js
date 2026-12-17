// Read-only audit of the signed V2 vote policy against a matched post-state
// observation. No transports, writes, defaults, or ratification certificates.
import { readCharterReferenceV2 } from "./charter-protocol-v2.js";
const HASH = /^[a-f0-9]{64}$/;
const URI = /^rho:id:[a-z0-9]+$/;
const OPTIONS = ["approve", "reject", "abstain"];
const plain = v => !!v && Object.getPrototypeOf(v) === Object.prototype;
const sameBallots = (a, b) => plain(b) && Object.keys(a).length === Object.keys(b).length
  && Object.entries(a).every(([who, vote]) => Object.hasOwn(b, who)
    && Array.isArray(b[who]) && b[who].length === 1 && b[who][0] === vote[0]);

/** Input is a separately observed Issue/4 post-state and native tally from
 * the SAME explicit block (not a latest, unpinned retally), normalized to
 * {nodeUrl,groupUri,observedBlockHash,issueUri,proposalId,groupId,mode,ballots,weights,winner}.
 * This verifies internal consistency, not finality or closing-time weights.
 * An earlier opening receipt is not a closing/native-tally observation.
 */
export function auditCharterVoteV2(issue, artifact, projectLegacy, verifyWallet, native = null) {
  const ref = readCharterReferenceV2(issue, artifact, projectLegacy, verifyWallet);
  const pending = (reason, finding = "unverified") => ({
    ...ref, status: "pending", voteAudit: { finding, reason },
  });
  if (!ref.ruleVerified) return pending("signed-artifact-unverified");
  if (issue.status !== "closed") return pending("issue-not-closed");
  if (native == null) return pending("matched-native-tally-unavailable");
  if (!plain(native) || !HASH.test(issue.observedBlockHash || "")
      || !URI.test(issue.issueUri || "") || !URI.test(issue.groupUri || "") || typeof issue.nodeUrl !== "string"
      || native.nodeUrl !== issue.nodeUrl || native.groupUri !== issue.groupUri
      || native.observedBlockHash !== issue.observedBlockHash
      || native.issueUri !== issue.issueUri || native.proposalId !== issue.id
      || native.groupId !== issue.gid || native.mode !== issue.mode
      || !plain(issue.ballots) || !plain(native.weights))
    throw new Error("native tally snapshot mismatch");
  const roll = new Set(issue.voters);
  const entries = Object.entries(issue.ballots);
  for (const [who, vote] of entries) {
    if (!roll.has(who) || !Array.isArray(vote) || vote.length !== 1 || !OPTIONS.includes(vote[0]))
      throw new Error("invalid charter ballot");
  }
  if (!sameBallots(issue.ballots, native.ballots)) throw new Error("native tally ballot snapshot mismatch");
  for (const [who, weight] of Object.entries(native.weights)) {
    if (!roll.has(who) || !Number.isSafeInteger(weight) || weight < 0)
      throw new Error("invalid native weight");
  }
  const cast = entries.length, eligible = roll.size;
  const result = (finding, reason) => ({
    ...ref, status: "pending", voteAudit: { finding, reason, cast, eligible,
      observedBlockHash: issue.observedBlockHash, evidence: "matched-native-observation" },
  });
  if (!cast) return result("no-ballots", "absence-of-votes-is-not-consent");

  let total = 0n, yes = 0n, no = 0n, abstain = 0n;
  for (const [who, [vote]] of entries) {
    if (!Object.hasOwn(native.weights, who)) throw new Error("missing native ballot weight");
    const w = BigInt(native.weights[who]);
    total += w;
    if (vote === "approve") yes += w;
    else if (vote === "reject") no += w;
    else abstain += w;
  }
  if (total === 0n) return result("unverified", "zero-effective-weight");
  // Native Issue/4 approval reports a plurality winner. It is not the
  // charter's policy outcome. Reject a contradictory winner; ties are valid.
  const tallies = { approve: yes, reject: no, abstain };
  if (typeof native.winner !== "string" || !Object.hasOwn(tallies, native.winner)
      || Object.values(tallies).some(v => v > tallies[native.winner]))
    throw new Error("inconsistent native tally winner");

  // Jim approved the settings shape, not abstention or equality semantics.
  // Keep those inputs explicit and inconclusive until specified.
  if (entries.some(([, [vote]]) => vote === "abstain"))
    return result("unverified", "abstention-policy-unselected");
  if (yes === no) return result("unverified", "no-unique-weighted-winner");
  if (ref.rule.id === "majority-with-quorum") {
    const { numerator, denominator } = ref.rule.settings.quorum;
    const den = BigInt(cast) * BigInt(denominator), num = BigInt(eligible) * BigInt(numerator);
    if (den < num) return result("no-quorum", "below-signed-share");
    if (den === num) return result("unverified", "quorum-equality-policy-unselected");
  }
  return result(yes * 2n > total ? "majority" : "no-majority", "diagnostic-only");
}
