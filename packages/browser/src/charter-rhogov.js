// #291 — concrete RhoGov Issue/4/Rholo read and submit path.
// Deliberately no private-key or room-capability handling in this module.
// Caller must enforce authorization and require explicit human confirmation.
import { authenticateCharterOpening, readCharterSigningIdentity } from "./charter-deploy.js";
import { verifyRawDeploy, verifyInstallationAncestry } from "./charter-block-evidence.js";
import * as rgov from "./rgov-core.js";
import { charterProposalId, charterIssueTitle,
         inspectCharterIssue, canonicalJson, revAddressFromPublicKey, verifyCharterAuthorizations } from "./charter-chain.js";
import { opening, frozenRoll } from "./charter-policy.js";
import { observeCharterV2Issue } from "./charter-protocol-v2.js";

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
 */
export async function readCharterOpeningReceipt(nodeUrl, groupUri, issueUri, charter, receipt) {
  charterIssueTitle(charter);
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
  const signers = charter.signatures.map(signature => {
    const [,anchor,pub] = signature.split(":");
    const revAddr = revAddressFromPublicKey(pub);
    if (!Object.hasOwn(group.members,revAddr)) throw new Error("Signer absent from opening block");
    return {anchor,revAddr,role:group.admins[revAddr]===true?"admin":"member"};
  });
  verifyCharterAuthorizations(charter,signers);
  if (opening(charter,Object.keys(group.members)).title !== issue.title)
    throw new Error("Opening electorate or artifact mismatch");
  const signedTermEvidence = receipt.schema === "qos-charter-receipt/2"
    ? authenticateCharterOpening(receipt,nodeUrl,groupUri,issueUri,charter,Object.keys(issue.voters),
        openingEvidence === "reported-opened" ? issue.by : undefined)
    : "unverified";
  const status = await inspectObservedCharter({raw:issue,observedBlockHash:row.blockHash,
    observedHeight:pin.observedHeight,readAt:pin.readAt},issueUri,charter);
  if (await observedGenesis(nodeUrl) !== receipt.genesis.toLowerCase())
    throw new Error("Receipt genesis changed during read");
  return {...status,openingEvidence,signedTermEvidence,inclusionEvidence,recordedTrace,
    executionOrderEvidence:"unverified",contractIdentityEvidence:"unverified",openingReceipt:Object.freeze({sig:receipt.sig,
    genesis:receipt.genesis.toLowerCase(),blockHash:row.blockHash})};
}

/**
 * Idempotent prepare+submit. Reads first. Unknown outcomes are NOT retried
 * automatically: a deploy might already have been accepted at the node.
 */
export async function submitCharter(nodeUrl, issueUri, charter, submitTerm, preview) {
  // Refuse malformed/hash-mismatched input before any read or signing callback.
  charterIssueTitle(charter);
  const before = await readCharterStatus(nodeUrl, issueUri, charter);
  if (before.storedHash === charter.charterHash) return { ...before, submitted:false, idempotent:true, openingEvidence:"unverified" };
  if (before.status !== "unknown" || before.reason !== "not found") {
    throw new Error("cannot confirm proposal absence; refusing automatic write");
  }
  const pid = charterProposalId(charter.charterHash);
  if (!preview?.groupUri || !preview.wallet) throw new Error("missing charter electorate preview");
  const {group} = await readRhoGovGroup(nodeUrl, preview.groupUri, charter.group.id);
  const voters = frozenRoll(Object.keys(group.members));
  if (!voters.includes(preview.wallet) || !group.admins[preview.wallet] ||
      canonicalJson(voters) !== canonicalJson(preview.voters))
    throw new Error("Group electorate or admin changed since preview");
  const plan = opening(charter, voters);
  const term = rgov.openIssueProgram(issueUri, pid, charter.group.id,
    plan.title, "approval", plan.options, plan.voters);
  const genesis = await observedGenesis(nodeUrl);
  const send = await submitTerm(term, genesis);
  if (send?.genesis !== undefined && send.genesis !== genesis)
    throw new Error("Submission genesis differs from preflight; keep receipt, do not resubmit");
  if (!send || !send.ok || !send.sig) throw new Error("RhoGov deploy not accepted: " + String(send?.message ?? "unknown"));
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
      const after = await readCharterStatus(nodeUrl,issueUri,charter);
      if (after.storedHash === charter.charterHash) {
        try {
          const bound = await readCharterOpeningReceipt(nodeUrl,preview.groupUri,issueUri,charter,send.receipt ?? {sig:send.sig,genesis});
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
