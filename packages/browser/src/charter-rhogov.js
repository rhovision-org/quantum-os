// #291 — concrete RhoGov Issue/4/Rholo read and submit path.
// Deliberately no private-key or room-capability handling in this module.
// Caller must enforce authorization and require explicit human confirmation.
import { authenticateCharterOpening, readCharterSigningIdentity } from "./charter-deploy.js";
import { verifyRawDeploy, verifyInstallationAncestry } from "./charter-block-evidence.js";
import * as rgov from "./rgov-core.js";
import { charterProposalId, charterIssueTitle,
         inspectCharterIssue, canonicalJson, revAddressFromPublicKey, verifyCharterAuthorizations } from "./charter-chain.js";
import { frozenRoll } from "./charter-policy.js";
import { charterOpeningPlan } from "./charter-opening-plan.js";
import { auditCharterVoteV2 } from "./charter-vote-audit.js";
import { charterStandingProgram, charterStandingOutcome } from "./charter-native-standing.js";
import { observeCharterV2Issue, readCharterReferenceV2, snapshotCharterV2Artifact } from "./charter-protocol-v2.js";

export function decodeRhoExpr(node) {
  if (node === null || node === undefined || typeof node !== "object") return node;
  if (Array.isArray(node)) return node.map(decodeRhoExpr);
  const keys = Object.keys(node);
  if (keys.length !== 1 || !keys[0].startsWith("Expr")) return node;
  const tag = keys[0];
  const wrapped = node[tag];
  const body = wrapped && typeof wrapped === "object" && !Array.isArray(wrapped)
          && Object.keys(wrapped).length === 1 && "data" in wrapped ? wrapped.data : wrapped;
  if (tag === "ExprMap") {
    const pairs = Array.isArray(body) ? body : Object.entries(body || {});
    return Object.fromEntries(pairs.map(([k, v]) => [String(decodeRhoExpr(k)), decodeRhoExpr(v)]));
  }
  if (["ExprPar","ExprTuple","ExprList","ExprSet"].includes(tag)) return (body || []).map(decodeRhoExpr);
  if (["ExprInt","ExprString","ExprBool","ExprUri"].includes(tag)) return body;
  if (tag === "ExprBytes") return "0x" + String(body);
  return body;
}
function verifyBase(url) {
  const parsed = new URL(url);
  if (!["http:", "https:"].includes(parsed.protocol) || !parsed.hostname
      || parsed.username || parsed.password || parsed.search || parsed.hash
      || !["", "/"].includes(parsed.pathname)) throw new Error("unsafe Rholo API base URL");
  if (parsed.port === "40405") throw new Error("admin HTTP port must never be used");
  return parsed.href.replace(/\/$/, "");
}
async function getJson(url) {
  const res = await fetch(url, { method: "GET", signal: AbortSignal.timeout(7000) });
  if (!res.ok) throw new Error("Rholo GET " + res.status);
  return res.json();
}
async function explore(nodeUrl, term, pinned = null) {
  const base = verifyBase(nodeUrl);
  async function post(path, body) {
    const res = await fetch(base + path, {method:"POST",
      headers: {"content-type":"application/json"},
      body: JSON.stringify(body), signal: AbortSignal.timeout(10000)});
    const text = await res.text();
    if (!res.ok) throw new Error("Rholo explore HTTP " + res.status);
    let result;
    try { result = JSON.parse(text); } catch { throw new Error("invalid Rholo response"); }
    if (typeof result === "string") throw new Error(result.slice(0, 200));
    if (!result || !Array.isArray(result.expr)) throw new Error("missing Rholo expr");
    return { values: result.expr.map(decodeRhoExpr), block: result.block ?? null };
  }
  // A compound absence proof must use the *same* post-state snapshot.
  // Never fall back to an unpinned read when an explicit pin is required.
  if (pinned) {
    const r = await post("/api/explore-deploy-by-block-hash", {
      term, blockHash:pinned.observedHash, usePreStateHash:false
    });
    if (r.block?.blockHash !== pinned.observedHash)
      throw new Error("Rholo response block does not match requested snapshot");
    return { ...r, readAt:pinned.readAt, observedHash:pinned.observedHash,
             observedHeight:pinned.observedHeight };
  }
  // RhoGov uses the latest block for an immediately readable proposal;
  // this is *not* necessarily finalized. Snapshot the actual block hash.
  let latest = null, latestHeight = null;
  try {
    const blocks = await getJson(base + "/api/blocks/1");
    latest = Array.isArray(blocks) && blocks[0]?.blockHash ? blocks[0].blockHash : null;
    latestHeight = Array.isArray(blocks) && Number.isSafeInteger(blocks[0]?.blockNumber)
      ? blocks[0].blockNumber : null;
  } catch {}
  if (latest) {
    try {
      const r = await post("/api/explore-deploy-by-block-hash", {term, blockHash:latest, usePreStateHash:false});
      if (r.block?.blockHash !== latest)
        throw new Error("Rholo response block does not match requested snapshot");
      return { ...r, readAt:"latest-block-unfinalized-possible", observedHash:latest,
               observedHeight:latestHeight };
    } catch (err) {
      if (!/404|unknown route|not found/i.test(String(err))) throw err;
    }
  }
  const r = await post("/api/explore-deploy", term);
  return { ...r, readAt:"finalized-fringe-or-node-default", observedHash:r.block?.blockHash ?? null };
}
export async function readRhoGovGroup(nodeUrl, groupUri, groupId) {
  if (!/^rho:id:[a-z0-9]+$/.test(groupUri)) throw new Error("invalid Group contract URI");
  const r = await explore(nodeUrl, rgov.readProgram(groupUri, "groupOf", [JSON.stringify(groupId)]));
  if (r.values.length !== 1) throw new Error("Group/4 did not return exactly one value");
  const g = r.values[0];
  if (!g || typeof g !== "object" || Array.isArray(g) || !g.members || typeof g.members !== "object" || Array.isArray(g.members) || !g.admins || typeof g.admins !== "object" || Array.isArray(g.admins)) {
    throw new Error("no on-chain RhoGov group or invalid group record");
  }
  return { group: g, readAt: r.readAt, observedBlockHash:r.observedHash };
}
export async function readCharterIssue(nodeUrl, issueUri, charterHash) {
  const id = charterProposalId(charterHash);
  if (!/^rho:id:[a-z0-9]+$/.test(issueUri)) throw new Error("invalid Issue contract URI");
  const term = rgov.readProgram(issueUri, "issueOf", [JSON.stringify(id)]);
  const result = await explore(nodeUrl, term);
  if (result.values.length > 1) throw new Error("Issue/4 returned multiple values");
  const entry = result.values[0];
  if (Array.isArray(entry) && entry[0] === "gov-error") throw new Error("RhoGov read: " + String(entry[1]));
  const raw = result.values.length === 0 || entry === null || entry === "Nil" ? null : entry;
  if (raw === null) {
    // Nil may also mean the contract is missing. Prove index absence against
    // the identical block, not a subsequent tip or default fringe.
    if (result.readAt !== "latest-block-unfinalized-possible" || !result.observedHash || result.block?.blockHash !== result.observedHash)
      throw new Error("Issue/4 absence requires a pinned block snapshot");
    const probe = await explore(nodeUrl, rgov.readProgram(issueUri, "issues", []), result);
    if (probe.values.length !== 1 || !Array.isArray(probe.values[0])) {
      throw new Error("Issue/4 contract presence not proven; refusing absence claim");
    }
    if (probe.values[0].includes(id)) {
      throw new Error("Issue id indexed but issueOf returned Nil; inconsistent read");
    }
  }
  return { raw, readAt: result.readAt, block: result.block,
           observedBlockHash:result.observedHash, observedHeight:result.observedHeight };
}
export async function readCharterStatus(nodeUrl, issueUri, charter) {
  const record = await readCharterIssue(nodeUrl,issueUri,charter.charterHash);
  return inspectObservedCharter(record, issueUri, charter);
}
async function inspectObservedCharter(record, issueUri, charter) {
  const status = await inspectCharterIssue(record.raw,charter);
  return { ...status, issueUri, chainRef:issueUri+"/"+charterProposalId(charter.charterHash),
           observedBlockHash:record.observedBlockHash, readAt:record.readAt,
           blockNumber:record.observedHeight ?? record.block?.blockNumber ?? null };
}
const HASH = /^[a-f0-9]{64}$/i;
const map = v => !!v && typeof v === "object" && !Array.isArray(v);
const isV2Charter = charter => charter?.schema === "success-charter/2" || charter?.version === 2;

// Only an explicitly provided local canonicalizer and independent signer
// roster enable this backend route. Snapshot before any awaited operation.
function prepareV2Context(artifact, options) {
  if (typeof options?.projectLegacy !== "function" || !Array.isArray(options.trustedMembers) ||
      !options.trustedMembers.length)
    throw new Error("V2 charter requires a canonical projector and independent trusted membership");
  const charter = snapshotCharterV2Artifact(artifact, options.projectLegacy);
  const members = options.trustedMembers.map(m => {
    if (!m || typeof m.anchor !== "string" || !HASH.test(m.anchor) ||
        typeof m.revAddr !== "string" || !m.revAddr || !["admin", "member"].includes(m.role))
      throw new Error("Invalid independent charter member");
    return Object.freeze({ anchor: m.anchor, revAddr: m.revAddr, role: m.role });
  });
  if (new Set(members.map(m => m.anchor)).size !== members.length ||
      new Set(members.map(m => m.revAddr)).size !== members.length)
    throw new Error("Duplicate independent charter member");

  verifyCharterAuthorizations(charter, members);
  // The shared codec checked the actual projector against these immutable
  // bytes. Future reconstructions compare exactly those bytes, rather than
  // invoking a mutable authoring callback again.
  const { charterHash: _hash, signatures: _signatures, charterRule: _rule, schema: _schema,
    version: _version, ...fields } = charter;
  const legacy = Object.freeze({ ...fields, schema: "success-charter/1", version: 1 });
  const expected = canonicalJson(legacy);
  const projectLegacy = body => {
    if (canonicalJson(body) !== expected) throw new Error("V2 canonical charter body changed");
    return legacy;
  };
  return { charter, projectLegacy, members: Object.freeze(members) };
}

function verifyV2Group(context, group, artifact = context.charter) {
  if (!map(group?.members) || !map(group?.admins)) throw new Error("Malformed V2 Group state");
  const members = new Map(context.members.map(m => [m.anchor, m]));
  const signers = artifact.signatures.map(signature => {
    const [, anchor, pub] = signature.split(":");
    const revAddr = revAddressFromPublicKey(pub);
    const member = members.get(anchor);
    if (member?.revAddr !== revAddr || !Object.hasOwn(group.members, revAddr))
      throw new Error("Charter signer absent from trusted Group membership");
    return { anchor, revAddr, role: member.role === "admin" && group.admins[revAddr] === true ? "admin" : "member" };
  });
  return verifyCharterAuthorizations(artifact, signers).valid === true;
}

function observeV2Plan(record, issueUri, charter, plan) {
  if (record.raw == null) return inspectObservedCharter(record, issueUri, charter);
  const proposalId = charterProposalId(charter.charterHash);
  if (record.raw.title !== plan.title)
    throw new Error("CHAIN_V2_REFERENCE_MISMATCH");
  let observed;
  try {
    observed = observeCharterV2Issue(record.raw, { proposalId, groupId: charter.group.id });
  } catch (error) {
    throw new Error("CHAIN_V2_REFERENCE_MISMATCH", { cause: error });
  }
  if (observed.storedHash !== charter.charterHash ||
      canonicalJson(frozenRoll(Object.keys(record.raw.voters))) !== canonicalJson(plan.voters))
    throw new Error("CHAIN_V2_REFERENCE_MISMATCH");
  return { ...observed, issueUri, chainRef: issueUri + "/" + proposalId,
    observedBlockHash: record.observedBlockHash, readAt: record.readAt,
    blockNumber: record.observedHeight ?? record.block?.blockNumber ?? null, chainPhase: record.raw.status };
}
async function observedGenesis(nodeUrl) {
  const blocks = await getJson(verifyBase(nodeUrl) + "/api/blocks/0/0");
  const zero = Array.isArray(blocks) ? blocks.filter(b => b?.blockNumber === 0) : [];
  if (zero.length !== 1 || !HASH.test(zero[0].blockHash || ""))
    throw new Error("Unverified genesis");
  return zero[0].blockHash.toLowerCase();
}

/**
 * Node-reported settlement and end-of-block diagnostic, never a certificate
 * of execution-time electorate, signed term, contract identity or ratification.
 * The expected genesis comes from the caller's pre-submit observation.
 * @param {unknown} [v2Options] Independent membership and canonical projector for V2 only.
 */
export async function readCharterOpeningReceipt(nodeUrl, groupUri, issueUri, charter, receipt, v2Options) {
  const v2 = isV2Charter(charter) ? prepareV2Context(charter, v2Options) : null;
  if (v2) {
    if (receipt?.schema !== "qos-charter-receipt/2")
      throw new Error("V2 charter requires a signed receipt/2");
    charter = v2.charter;
  } else charterIssueTitle(charter);
  if (!/^rho:id:[a-z0-9]+$/.test(groupUri) || !/^rho:id:[a-z0-9]+$/.test(issueUri))
    throw new Error("Invalid charter contract URI");
  if (!receipt?.sig || !HASH.test(receipt.genesis || "") ||
      (receipt.blockHash !== undefined && !HASH.test(receipt.blockHash)))
    throw new Error("Invalid opening receipt");
  const base = verifyBase(nodeUrl);
  if (await observedGenesis(nodeUrl) !== receipt.genesis.toLowerCase())
    throw new Error("Receipt genesis mismatch");
  if (receipt.schema === "qos-charter-receipt/2") {
    const identity = await readCharterSigningIdentity(nodeUrl);
    if (identity.networkId !== receipt.networkId || identity.shardId !== receipt.shardId ||
        identity.genesis !== receipt.genesis)
      throw new Error("Signed receipt network identity mismatch");
  }
  const sig = encodeURIComponent(receipt.sig);
  const row = await getJson(base + "/api/v1/deploy-settlement/" + sig);
  if (row?.deployId !== receipt.sig || row.finalized !== true ||
      row.stage !== "finalizedSuccess" || row.settlementConfirmed !== true ||
      !HASH.test(row.blockHash || "") ||
      (receipt.blockHash !== undefined && receipt.blockHash !== row.blockHash))
    throw new Error("Unconfirmed or inconsistent opening settlement");
  const executed = (await getJson(base + "/api/v1/deploy-status/" + sig))?.ProcessedWithSuccess;
  if (executed?.block?.blockHash !== row.blockHash || !Array.isArray(executed.deployResult) ||
      executed.deployResult.length !== 1)
    throw new Error("Opening execution block or result mismatch");
  let inclusionEvidence = "unverified", recordedTrace = null;
  if (receipt.schema === "qos-charter-receipt/2") {
    const raw = await getJson(base + "/api/v1/block/" + row.blockHash + "/raw");
    const included = verifyRawDeploy(raw,row.blockHash,receipt.genesis,receipt.sig,
      receipt.shardId,receipt.data,receipt.deployer);
    if (included.blockNumber !== executed.block.blockNumber)
      throw new Error("Raw block evidence height mismatch");
    inclusionEvidence = included.evidence;
    recordedTrace = included.trace;
  }
  const answer = decodeRhoExpr(executed.deployResult[0]);
  const id = charterProposalId(charter.charterHash), gid = charter.group.id;
  if (!Array.isArray(answer) || answer[1] !== id ||
      !((answer[0] === "already" && answer.length === 2) ||
        (answer[0] === "opened" && answer.length === 4 && answer[2] === gid &&
         typeof answer[3] === "string" && answer[3].length > 0)))
    throw new Error("Unrecognized charter opening result");
  const openingEvidence = answer[0] === "opened" ? "reported-opened" : "already";
  const pin = {observedHash:row.blockHash, observedHeight:executed.block.blockNumber ?? null,
    readAt:"settlement-block-post-state"};
  // Rholo may expose only one explore admission slot. Keep these reads
  // sequential while retaining the same explicit block pin.
  const gr = await explore(nodeUrl, rgov.readProgram(groupUri,"groupOf",[JSON.stringify(gid)]),pin);
  const ir = await explore(nodeUrl, rgov.readProgram(issueUri,"issueOf",[JSON.stringify(id)]),pin);
  if (gr.values.length !== 1 || ir.values.length !== 1)
    throw new Error("Expected one Group and Issue result");
  const group = gr.values[0], issue = ir.values[0];
  if (!map(group) || !map(group.members) || !map(group.admins) ||
      !map(issue) || !map(issue.voters) || Object.values(issue.voters).some(v=>v!==true))
    throw new Error("Malformed opening state");
  if (openingEvidence === "reported-opened" && issue.by !== answer[3])
    throw new Error("Opening result opener mismatch");
  if (v2) {
    verifyV2Group(v2, group);
  } else {
    const signers = charter.signatures.map(signature => {
      const [,anchor,pub] = signature.split(":");
      const revAddr = revAddressFromPublicKey(pub);
      if (!Object.hasOwn(group.members,revAddr)) throw new Error("Signer absent from opening block");
      return {anchor,revAddr,role:group.admins[revAddr]===true?"admin":"member"};
    });
    verifyCharterAuthorizations(charter,signers);
  }
  const plan = charterOpeningPlan(charter, Object.keys(group.members), v2?.projectLegacy);
  if (plan.title !== issue.title) throw new Error("Opening electorate or artifact mismatch");
  const signedTermEvidence = receipt.schema === "qos-charter-receipt/2"
    ? authenticateCharterOpening(receipt,nodeUrl,groupUri,issueUri,charter,Object.keys(issue.voters),
        openingEvidence === "reported-opened" ? issue.by : undefined,v2?.projectLegacy)
    : "unverified";
  const observation = {raw:issue,observedBlockHash:row.blockHash,
    observedHeight:pin.observedHeight,readAt:pin.readAt};
  let status;
  if (v2) {
    const pending = observeV2Plan(observation,issueUri,charter,plan);
    const checked = readCharterReferenceV2({ ...issue, id, voters: Object.keys(issue.voters),
      guests: Object.keys(issue.guests) }, charter, v2.projectLegacy,
      artifact => verifyV2Group(v2, group, artifact));
    status = { ...pending, ...checked, locator: plan.locator, artifact: "hash-and-wallet-verified",
      reason: "awaiting verified settlement and tally" };
  } else status = await inspectObservedCharter(observation,issueUri,charter);
  if (await observedGenesis(nodeUrl) !== receipt.genesis.toLowerCase())
    throw new Error("Receipt genesis changed during read");
  return {...status,openingEvidence:status.rollHistory === "not-reported" ? "unverified" : openingEvidence,
    ...(status.rollHistory === "not-reported" ? { nodeOpeningEvidence: openingEvidence } : {}),
    signedTermEvidence,inclusionEvidence,recordedTrace,
    executionOrderEvidence:"unverified",contractIdentityEvidence:"unverified",openingReceipt:Object.freeze({sig:receipt.sig,
    genesis:receipt.genesis.toLowerCase(),blockHash:row.blockHash})};
}

/**
 * Idempotent prepare+submit. Reads first. Unknown outcomes are NOT retried
 * automatically: a deploy might already have been accepted at the node.
 */
export async function submitCharter(nodeUrl, issueUri, charter, submitTerm, preview) {
  if (!isV2Charter(charter)) throw new Error("Legacy charters are read-only; prepare a signed V2 charter");
  return submitCheckedCharter(nodeUrl, issueUri, charter, submitTerm, preview);
}

// Only the historical compatibility tests reconstruct V1 proposals on a disposable node.
export async function submitLegacyLoopbackFixture(nodeUrl, issueUri, charter, submitTerm, preview) {
  if (nodeUrl !== "http://127.0.0.1:40403" || isV2Charter(charter))
    throw new Error("Legacy fixture requires the disposable loopback endpoint and V1");
  return submitCheckedCharter(nodeUrl, issueUri, charter, submitTerm, preview);
}

async function submitCheckedCharter(nodeUrl, issueUri, charter, submitTerm, preview) {
  // Refuse malformed/hash-mismatched input before any read or signing callback.
  const v2 = isV2Charter(charter) ? prepareV2Context(charter, preview) : null;
  let previewPlan;
  if (v2) {
    charter = v2.charter;
    if (!/^rho:id:[a-z0-9]+$/.test(preview.groupUri || "") ||
        typeof preview.wallet !== "string" || !preview.wallet)
      throw new Error("missing charter electorate preview");
    previewPlan = charterOpeningPlan(charter, preview.voters, v2.projectLegacy);
    preview = Object.freeze({ groupUri: preview.groupUri, wallet: preview.wallet, voters: previewPlan.voters });
  } else charterIssueTitle(charter);
  const read = async () => v2
    ? observeV2Plan(await readCharterIssue(nodeUrl,issueUri,charter.charterHash),issueUri,charter,previewPlan)
    : readCharterStatus(nodeUrl,issueUri,charter);
  const before = await read();
  if (before.storedHash === charter.charterHash) return { ...before, submitted:false, idempotent:true, openingEvidence:"unverified" };
  if (before.status !== "unknown" || before.reason !== "not found") {
    throw new Error("cannot confirm proposal absence; refusing automatic write");
  }
  const pid = charterProposalId(charter.charterHash);
  if (!preview?.groupUri || !preview.wallet) throw new Error("missing charter electorate preview");
  const {group} = await readRhoGovGroup(nodeUrl, preview.groupUri, charter.group.id);
  const voters = frozenRoll(Object.keys(group.members));
  if (!voters.includes(preview.wallet) || (v2 ? group.admins[preview.wallet] !== true : !group.admins[preview.wallet]) ||
      canonicalJson(voters) !== canonicalJson(v2 ? previewPlan.voters : preview.voters))
    throw new Error("Group electorate or admin changed since preview");
  if (v2) verifyV2Group(v2, group);
  const plan = v2 ? previewPlan : charterOpeningPlan(charter, voters);
  const term = rgov.openIssueProgram(issueUri, pid, charter.group.id,
    plan.title, plan.mode, plan.options, plan.voters);
  const genesis = await observedGenesis(nodeUrl);
  const send = await submitTerm(term, genesis);
  if (send?.genesis !== undefined && send.genesis !== genesis)
    throw new Error("Submission genesis differs from preflight; keep receipt, do not resubmit");
  if (!send || !send.ok || !send.sig) throw new Error("RhoGov deploy not accepted: " + String(send?.message ?? "unknown"));
  if (v2 && send.receipt?.schema !== "qos-charter-receipt/2")
    throw new Error("V2 charter callback did not return receipt/2; do not resubmit");
  if (send.receipt && (send.receipt.sig !== send.sig || send.receipt.genesis !== genesis))
    throw new Error("Submission receipt mismatch; do not resubmit");
  // A node lacking settlement support can still yield a legacy observation,
  // but never opening provenance. Do not reinterpret a read-back as a receipt.
  let receiptReason = "settlement not available";
  // Acceptance is not execution. A separate read may lag until the deploy
  // becomes visible in a block; never perform a second submission automatically.
  for (let i=0; i<12; i++) {
    await new Promise((resolve)=>setTimeout(resolve,1600));
    try {
      const after = await read();
      if (after.storedHash === charter.charterHash) {
        try {
          const bound = await readCharterOpeningReceipt(nodeUrl,preview.groupUri,issueUri,charter,
            send.receipt ?? {sig:send.sig,genesis},
            v2 ? { projectLegacy:v2.projectLegacy, trustedMembers:v2.members } : undefined);
          return {...bound,submitted:true,idempotent:false,signedDeployReference:send.sig};
        } catch (err) {
          receiptReason = String(err);
          return {...after,submitted:true,idempotent:false,signedDeployReference:send.sig,
            openingEvidence:"unverified",receiptReason,observedGenesis:genesis};
        }
      }
    } catch (error) {
      if (/MISMATCH|noncanonical|invalid Issue/.test(String(error))) throw error;
    }
  }
  return { status:"unknown", proposalId:pid, submitted:true, idempotent:false,
           signedDeployReference:send.sig, openingEvidence:"unverified", observedGenesis:genesis, receiptReason, reason:"accepted but read-back not yet observed" };
}

/**
 * @typedef {{nodeUrl:string,groupUri:string,issueUri:string,groupId:string,proposalId:string,observedBlockHash:string,genesis?:string,networkId?:string,shardId?:string,frozenVoters?:ReadonlyArray<string>}} CharterVoteAuditScope
 * @typedef {CharterVoteAuditScope & {mode:string,ballots:Record<string,string[]>,weights:Record<string,number>,winner:string|null}} CharterNativeTallyObservation
 */
/**
 * Read a V2 closed issue for a diagnostic only. The independent adapter, if
 * supplied, must query the native tally/weights on exactly the pinned block
 * and destinations in `scope`. No inferred/fallback native tally.
 * @param {string} nodeUrl
 * @param {string} groupUri
 * @param {string} issueUri
 * @param {any} charter
 * @param {{projectLegacy:(body:any)=>any,trustedMembers:Array<{anchor:string,revAddr:string,role:"admin"|"member"}>,openingReceipt?:any,readNativeTally?:(scope:Readonly<CharterVoteAuditScope>)=>CharterNativeTallyObservation|null|Promise<CharterNativeTallyObservation|null>}} options
 */
export async function readCharterClosedVoteAuditV2(nodeUrl, groupUri, issueUri, charter, options) {
  if (!isV2Charter(charter)) throw new Error("Closed vote audit requires a V2 charter");
  const v2 = prepareV2Context(charter, options);
  charter = v2.charter;
  if (!/^rho:id:[a-z0-9]+$/.test(groupUri) || !/^rho:id:[a-z0-9]+$/.test(issueUri))
    throw new Error("Invalid charter contract URI");
  if (options.readNativeTally !== undefined && typeof options.readNativeTally !== "function")
    throw new Error("Invalid native tally supplier");
  const base = verifyBase(nodeUrl);
  const record = await readCharterIssue(base,issueUri,charter.charterHash);
  if (record.raw == null) return inspectObservedCharter(record,issueUri,charter);
  const plan = charterOpeningPlan(charter,Object.keys(record.raw.voters ?? {}),v2.projectLegacy);
  const pending = observeV2Plan(record,issueUri,charter,plan);
  const notAudited = reason => ({ ...pending, voteAudit: { finding:"unverified", reason } });
  if (record.raw.status !== "closed") return notAudited("issue-not-closed");
  if (record.readAt !== "latest-block-unfinalized-possible"
      || !HASH.test(record.observedBlockHash || "") || record.block?.blockHash !== record.observedBlockHash)
    return notAudited("closed-snapshot-unpinned");

  const supplier = options.readNativeTally;
  const expected = options.openingReceipt === undefined ? undefined : JSON.parse(JSON.stringify(options.openingReceipt));
  if (expected !== undefined) {
    if (typeof record.raw.by !== "string" || !record.raw.by)
      throw new Error("Missing Issue/4 opener in closed snapshot");
    authenticateCharterOpening(expected,base,groupUri,issueUri,charter,plan.voters,record.raw.by,v2.projectLegacy);
    await verifyStandingChainIdentity(base,expected);
  }
  const scope = Object.freeze({ nodeUrl:base, groupUri, issueUri,
    groupId:charter.group.id, proposalId:pending.proposalId, observedBlockHash:record.observedBlockHash,
    ...(expected ? {genesis:expected.genesis, networkId:expected.networkId, shardId:expected.shardId,
      frozenVoters:plan.voters} : {}) });
  const pin = {observedHash:scope.observedBlockHash, observedHeight:record.observedHeight, readAt:record.readAt};
  const gr = await explore(base,rgov.readProgram(groupUri,"groupOf",[JSON.stringify(scope.groupId)]),pin);
  if (gr.values.length !== 1) throw new Error("Expected one Group result for vote audit");
  const group = gr.values[0];
  verifyV2Group(v2,group);
  const native = supplier ? await supplier(scope) : null;
  if (expected) {
    await verifyStandingChainIdentity(base,expected);
    if (native && (native.genesis !== expected.genesis || native.networkId !== expected.networkId ||
        native.shardId !== expected.shardId))
      throw new Error("Native standing chain identity does not match signed receipt");
  }
  const issue = { ...record.raw, id:scope.proposalId, voters:plan.voters,
    guests:Object.keys(record.raw.guests), observedBlockHash:scope.observedBlockHash, nodeUrl:base, groupUri, issueUri };
  const audited = auditCharterVoteV2(issue,charter,v2.projectLegacy,artifact => verifyV2Group(v2,group,artifact),native);
  return { ...pending, ...audited, locator:plan.locator, artifact:"hash-and-wallet-verified",
    reason:"vote diagnostic only; ratification and finality unverified" };
}

async function verifyStandingChainIdentity(base, expected) {
  const observed = await readCharterSigningIdentity(base);
  if (observed.networkId !== expected.networkId || observed.shardId !== expected.shardId ||
      observed.genesis !== expected.genesis)
    throw new Error("Native standing chain identity does not match signed receipt");
}

/** Explicit production supplier. Reads current standing from a closed snapshot
 * on the network bound by the original signed receipt, not the opener's
 * separate proposed result. Does not claim weights at close or finality.
 */
export async function readReceiptBoundCharterClosedVoteAuditV2(nodeUrl, groupUri, issueUri, charter, openingReceipt, options) {
  if (openingReceipt?.schema !== "qos-charter-receipt/2")
    throw new Error("Native standing requires the original signed receipt/2");
  let evidence = null;
  const result = await readCharterClosedVoteAuditV2(nodeUrl,groupUri,issueUri,charter,{
    projectLegacy:options?.projectLegacy, trustedMembers:options?.trustedMembers, openingReceipt,
    readNativeTally: async scope => {
      const pin = {observedHash:scope.observedBlockHash, readAt:"latest-block-unfinalized-possible"};
      const term = charterStandingProgram(scope.groupUri,scope.groupId,scope.issueUri,scope.proposalId);
      const standing = await explore(scope.nodeUrl,term,pin);
      if (standing.values.length === 0) return null;
      if (standing.values.length !== 1) throw new Error("Expected exactly one pinned native standing response");
      const outcome = charterStandingOutcome(standing.values[0],scope.frozenVoters ?? []);
      if (!outcome) return null;
      evidence = { source:"rho:gov-current-standing", observedBlockHash:scope.observedBlockHash,
        genesis:scope.genesis,networkId:scope.networkId,shardId:scope.shardId,
        weightTiming:"observed-post-state-not-close-time",finality:"unverified" };
      return { ...scope, ...outcome };
    },
  });
  return evidence ? { ...result, nativeStandingEvidence:evidence } : result;
}

/** Read by hash after a reload; this checks the reference only, without claiming possession of the artifact. */
export async function readCharterStatusByHash(nodeUrl, issueUri, hash, groupId) {
  const record = await readCharterIssue(nodeUrl, issueUri, hash);
  if (!record.raw) return { status:"unknown", proposalId:charterProposalId(hash),reason:"not found" };
  if (typeof record.raw.title === "string" && record.raw.title.startsWith("qos/charter-ref/2:")) {
    const proposalId = charterProposalId(hash);
    const pending = observeCharterV2Issue(record.raw, { proposalId, groupId });
    return { ...pending, issueUri, chainRef: issueUri + "/" + proposalId,
      chainPhase: record.raw.status, observedBlockHash: record.observedBlockHash,
      readAt: record.readAt, blockNumber: record.observedHeight ?? record.block?.blockNumber ?? null };
  }
  return inspectObservedCharter(record, issueUri, { charterHash: hash, group: { id: groupId } });
}

/** Compare a D-1 installation deploy against the exact local installer and
 * its reported registry URI. This is not proof of the registry COMM event
 * or of subsequent resolution of the installed capability. */
export async function readCharterInstallationEvidence(nodeUrl,genesis,shard,kind,uri,receipt) {
  if(!["Group","Issue"].includes(kind)||!/^rho:id:[a-z0-9]+$/.test(uri)||
     !HASH.test(genesis||"")||!receipt?.sig||!HASH.test(receipt.blockHash||""))
    throw new Error("Invalid contract installation evidence input");
  const base=verifyBase(nodeUrl);
  if(await observedGenesis(nodeUrl)!==genesis.toLowerCase())throw new Error("Installation genesis mismatch");
  const sig=encodeURIComponent(receipt.sig);
  const row=await getJson(base+"/api/v1/deploy-settlement/"+sig);
  if(row?.deployId!==receipt.sig||row.stage!=="finalizedSuccess"||row.finalized!==true||
     row.settlementConfirmed!==true||row.blockHash!==receipt.blockHash)
    throw new Error("Installation settlement mismatch");
  const raw=await getJson(base+"/api/v1/block/"+row.blockHash+"/raw");
  const inclusion=verifyRawDeploy(raw,row.blockHash,genesis,receipt.sig,shard);
  const program=kind==="Group"?rgov.installGroupProgram():rgov.installIssueProgram();
  if(inclusion.data.term!=="new return in {\n"+program+"\n}")
    throw new Error("Installation signed term mismatch");
  const execution=(await getJson(base+"/api/v1/deploy-status/"+sig))?.ProcessedWithSuccess;
  if(execution?.block?.blockHash!==row.blockHash||execution.block.blockNumber!==inclusion.blockNumber||
     !Array.isArray(execution.deployResult)||execution.deployResult.length!==1)
    throw new Error("Installation execution mismatch");
  const answer=decodeRhoExpr(execution.deployResult[0]);
  if(!Array.isArray(answer)||answer.length!==4||answer[0]!=="installed"||
     answer[1]!==kind||answer[2]!==uri||answer[3]!==inclusion.wallet)
    throw new Error("Installation result mismatch");
  if(await observedGenesis(nodeUrl)!==genesis.toLowerCase())throw new Error("Installation genesis changed");
  return {kind,uri,genesis,blockHash:row.blockHash,deployId:receipt.sig,owner:inclusion.wallet,
    evidence:"hash-bound-install-deploy-plus-reported-uri",recordedTrace:inclusion.trace,registryBinding:"unverified"};
}

/** Bind separately checked installation blocks to the opening DAG ancestry.
 * The registry lookup and replay semantics remain independent proof gates. */
export async function readCharterInstallationAncestry(nodeUrl,genesis,shard,openingBlock,installations,maxBlocks=128) {
  if(!Array.isArray(installations)||installations.length!==2||
     new Set(installations.map(x=>x?.kind)).size!==2||
     !installations.every(x=>["Group","Issue"].includes(x?.kind)&&x.genesis===genesis&&
       x.evidence==="hash-bound-install-deploy-plus-reported-uri"))
    throw new Error("Expected both scoped installation diagnostics");
  const base=verifyBase(nodeUrl);
  if(await observedGenesis(nodeUrl)!==genesis)throw new Error("Ancestry genesis mismatch");
  const result=await verifyInstallationAncestry(
    hash=>getJson(base+"/api/v1/block/"+hash+"/raw"),openingBlock,
    installations.map(x=>x.blockHash),shard,maxBlocks);
  if(await observedGenesis(nodeUrl)!==genesis)throw new Error("Ancestry genesis changed");
  return result;
}
