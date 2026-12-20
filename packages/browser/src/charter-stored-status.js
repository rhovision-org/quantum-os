// Read-only status routing. Local receipt and canonical archive are inputs,
// not authorization to submit or a certificate of vote ratification.
import { savedCharterReceipt, readCharterSigningIdentity } from "./charter-deploy.js";
import { resolveCharter } from "./charter-policy.js";
import { charterProposalId } from "./charter-chain.js";
import { readCharterStatusByHash, readCharterOpeningReceipt,
  readReceiptBoundCharterClosedVoteAuditV2 } from "./charter-rhogov.js";

const V2_RECEIPT = "qos-charter-receipt/2";

/** @param {{
 *  groupId: string, charterHash: string, fallbackNodeUrl?: string,
 *  fallbackIssueUri?: string, projectLegacy?: (body: any) => any,
 *  trustedMembers?: ReadonlyArray<{anchor:string,revAddr:string,role:"admin"|"member"}>,
 *  storage?: Pick<Storage,"getItem">
 * }} options */
export async function readStoredCharterStatus(options) {
  const { groupId, charterHash, fallbackNodeUrl, fallbackIssueUri,
    projectLegacy, trustedMembers, storage = globalThis.localStorage } = options;
  const proposalId = charterProposalId(charterHash);
  if (typeof groupId !== "string" || !groupId) throw new Error("Missing charter group");
  const unverified = (reason, extra = {}) => ({ status:"unknown", proposalId, openingEvidence:"unverified",
    statusSource:"reference-only", reason, ...extra });

  async function verifyDestination(receipt) {
    const identity = await readCharterSigningIdentity(receipt.nodeUrl);
    if (identity.genesis !== receipt.genesis || identity.networkId !== receipt.networkId ||
        identity.shardId !== receipt.shardId)
      throw new Error("Stored charter destination does not match signed network");
  }
  async function referenceOnly(reason, receipt = null) {
    const pinnedDestination = receipt?.schema === V2_RECEIPT;
    const nodeUrl = pinnedDestination ? receipt.nodeUrl : fallbackNodeUrl;
    const issueUri = pinnedDestination ? receipt.issueUri : fallbackIssueUri;
    if (!nodeUrl || !issueUri) return unverified(reason);
    if (pinnedDestination) await verifyDestination(receipt);
    const observed = await readCharterStatusByHash(nodeUrl,issueUri,charterHash,groupId);
    if (pinnedDestination) await verifyDestination(receipt);
    return { ...observed, statusSource:"reference-only", openingEvidence:"unverified",
      referenceLimitation:reason };
  }

  let receipt;
  try { receipt = storage ? savedCharterReceipt(groupId,charterHash,storage) : null; }
  catch (cause) { throw new Error("Stored charter receipt invalid; no fallback", {cause}); }
  if (!receipt) return referenceOnly("stored-receipt-unavailable");

  if (storage.getItem(receipt.locator) === null)
    return referenceOnly("archived-charter-unavailable",receipt);
  let artifact;
  try { artifact = resolveCharter(receipt.locator,storage); }
  catch (cause) { throw new Error("Stored charter archive corrupt or noncanonical; no fallback", {cause}); }
  if (artifact?.charterHash !== charterHash || artifact.group?.id !== groupId)
    throw new Error("Stored charter archive does not match the receipt");

  if (artifact.schema === "success-charter/1" && artifact.version === 1) {
    const opening = await readCharterOpeningReceipt(receipt.nodeUrl,receipt.groupUri,receipt.issueUri,artifact,receipt);
    return { ...opening, statusSource:"stored-receipt" };
  }
  if (artifact.schema !== "success-charter/2" || artifact.version !== 2)
    throw new Error("Unsupported archived charter schema");
  if (receipt.schema !== V2_RECEIPT) throw new Error("V2 archive requires a signed receipt/2");
  if ((projectLegacy !== undefined && typeof projectLegacy !== "function")
      || (trustedMembers !== undefined && !Array.isArray(trustedMembers)))
    throw new Error("Malformed independent charter verification context");
  if (!projectLegacy || !trustedMembers?.length)
    return referenceOnly("independent-charter-context-unavailable",receipt);

  const context = {projectLegacy,trustedMembers};
  let opening;
  try {
    opening = await readCharterOpeningReceipt(receipt.nodeUrl,receipt.groupUri,receipt.issueUri,artifact,receipt,context);
  } catch (error) {
    // HTTP 404 supplies no positive opening evidence; do not reinterpret it.
    // A malformed receipt, mismatched scope or contradictory response is not missing.
    if (error?.message !== "Rholo GET 404") throw error;
    return referenceOnly("opening-receipt-readback-unavailable",receipt);
  }

  // Independent later snapshot, never the historical opening receipt replay.
  // A current node/standing failure cannot rewrite earlier verified facts.
  try {
    const current = await readReceiptBoundCharterClosedVoteAuditV2(
      receipt.nodeUrl,receipt.groupUri,receipt.issueUri,artifact,receipt,context);
    return { ...opening, statusSource:"stored-receipt", currentVoteAudit:{
      ...(current.voteAudit ?? {finding:"unverified",reason:"current-issue-readback-unavailable"}),
      status:"pending", chainPhase:current.chainPhase ?? null,
      ...(current.nativeStandingEvidence ? { nativeStandingEvidence:current.nativeStandingEvidence } : {}),
    }};
  } catch (error) {
    const reason = /mismatch|does not match|malformed|inconsistent|invalid|unauthori[sz]ed/i.test(error?.message ?? "")
      ? "current-standing-evidence-refused" : "current-standing-unavailable";
    return { ...opening, statusSource:"stored-receipt",
      currentVoteAudit:{status:"pending",finding:"unverified",reason} };
  }
}
