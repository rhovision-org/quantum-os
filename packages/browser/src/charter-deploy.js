// Charter-only D-1 signer and durable submission journal. No legacy fallback.
// No private key is stored in the journal or sent over HTTP.
import { secp256k1 } from "@noble/curves/secp256k1.js";
import { blake2b } from "@noble/hashes/blake2.js";
import { sha256 } from "@noble/hashes/sha2.js";
import { canonicalJson, revAddressFromPublicKey, charterProposalId } from "./charter-chain.js";

import { charterOpeningPlan } from "./charter-opening-plan.js";
import * as rgov from "./rgov-core.js";

const hex = b => Array.from(b,x=>x.toString(16).padStart(2,"0")).join("");
const unhex = s => Uint8Array.from(s.match(/../g)||[],x=>parseInt(x,16));
const HASH = /^[a-f0-9]{64}$/i;
const enc = new TextEncoder();
const tag = enc.encode("rchain-deploy-signature-v1");
const safeInt = n => Number.isSafeInteger(n) && n >= 0;
function varint(n) {
  if (!safeInt(n)) throw new Error("Invalid deploy integer");
  let v=BigInt(n); const out=[];
  do {const b=Number(v&127n); v>>=7n; out.push(b|(v?128:0));} while(v);
  return out;
}
const intField=(f,v)=>v===0?[]:[...varint(f<<3),...varint(v)];
function stringField(f,v) {
  if(typeof v!=="string"||!v) throw new Error("Missing deploy field");
  const b=enc.encode(v);return [...varint((f<<3)|2),...varint(b.length),...b];
}
export function charterDeployDigest(d,genesis) {
  if(!HASH.test(genesis||""))throw new Error("Invalid signing genesis");
  const proto=new Uint8Array([...stringField(2,d.term),...intField(3,d.timestamp),
    ...intField(7,d.phloPrice),...intField(8,d.phloLimit),
    ...intField(10,d.validAfterBlockNumber),...stringField(11,d.shardId)]);
  const preimage=new Uint8Array(35+tag.length+proto.length);
  new DataView(preimage.buffer).setUint16(0,tag.length);
  preimage.set(tag,2);preimage[2+tag.length]=1;
  preimage.set(unhex(genesis),3+tag.length);preimage.set(proto,35+tag.length);
  return blake2b(preimage,{dkLen:32});
}
export function signCharterDeploy(data,key,genesis) {
  if(!HASH.test(key||""))throw new Error("Invalid deploy key");
  const secret=unhex(key);
  return {deployer:hex(secp256k1.getPublicKey(secret,false)),
    signature:hex(secp256k1.sign(charterDeployDigest(data,genesis),secret,{prehash:false,format:"der"}))};
}
function baseUrl(url) {
  const u=new URL(url);
  if(!["http:","https:"].includes(u.protocol)||u.username||u.password||u.search||u.hash||
     u.port==="40405"||u.pathname!=="/")throw new Error("Invalid charter node URL");
  return u.href.replace(/\/$/,"");
}
async function json(url) {
  const r=await fetch(url,{cache:"no-store",signal:AbortSignal.timeout(7000)});
  if(!r.ok)throw new Error("Node preflight HTTP "+r.status);
  return r.json();
}
/** Node-reported identity, to be explicitly confirmed in the human preview. */
export function readCharterSigningIdentity(url) {
  return readIdentity(url,false);
}

// Admission is a point-in-time hint for new writes. Never gate receipt reads
// on spare pool capacity, or infer admission from the advisory degraded label.
export function readCharterPublicationIdentity(url) {
  return readIdentity(url,true);
}

async function readIdentity(url,forPublication) {
  const base=baseUrl(url);
  const [status,topology,blocks]=await Promise.all([
    json(base+"/api/status"),json(base+"/api/v1/shards"),json(base+"/api/blocks/0/0")]);
  if(forPublication && status?.acceptsDeploys!==true)
    throw new Error(status?.acceptsDeploys===false
      ? "Node is not accepting deploys. No new charter sent. Check node status before preparing again."
      : "Deploy admission unavailable. No new charter sent.");
  const shard=status?.shardId;
  const rows=Array.isArray(topology?.shards)?topology.shards.filter(r=>r.shardId===shard):[];
  const zeros=Array.isArray(blocks)?blocks.filter(b=>b?.blockNumber===0):[];
  if(typeof status?.networkId!=="string"||!status.networkId||typeof shard!=="string"||!shard||
     topology?.primaryShard!==shard||rows.length!==1||zeros.length!==1||
     !HASH.test(rows[0].genesisHash||"")||!HASH.test(zeros[0].blockHash||"")||
     rows[0].genesisHash.toLowerCase()!==zeros[0].blockHash.toLowerCase()||
     !safeInt(status.latestBlockNumber)||status.latestBlockNumber<1)
    throw new Error("D-1 signing requires consistent primary shard genesis and height; no legacy fallback");
  return Object.freeze({nodeUrl:base,networkId:status.networkId,shardId:shard,
    genesis:zeros[0].blockHash.toLowerCase(),height:status.latestBlockNumber});
}
// Context is signed as part of the exact term, but has no runtime authority.
// A comment commits the original target without changing Issue/4's ABI.
function signedContext(r) {
  return canonicalJson({groupId:r.groupId,charterHash:r.charterHash,locator:r.locator,
    nodeUrl:r.nodeUrl,networkId:r.networkId,shardId:r.shardId,genesis:r.genesis,
    groupUri:r.groupUri,issueUri:r.issueUri,wallet:r.wallet});
}
function wrapCharterTerm(term,r) {
  return "// qos-charter-receipt/2 " + hex(sha256(enc.encode(signedContext(r)))) +
    "\nnew return in {\n" + term + "\n}";
}
function verifyJournal(r) {
  if(!r || !["qos-charter-receipt/1","qos-charter-receipt/2"].includes(r.schema) ||
    !HASH.test(r.genesis||"")||!HASH.test(r.termHash||"")||
    !/^(?:[a-f0-9]{2}){8,72}$/i.test(r.sig||"")||!r.data||r.data.shardId!==r.shardId||
    hex(sha256(enc.encode(r.data.term)))!==r.termHash||
    !/^[a-f0-9]{130}$/i.test(r.deployer||"")||
    !secp256k1.verify(unhex(r.sig),charterDeployDigest(r.data,r.genesis),unhex(r.deployer),
      {prehash:false,format:"der"}))
    throw new Error("Saved charter receipt invalid; do not resubmit");
  if(r.schema==="qos-charter-receipt/2") {
    const pub=secp256k1.Point.fromHex(r.deployer).toBytes(true);
    const prefix="// qos-charter-receipt/2 "+hex(sha256(enc.encode(signedContext(r))))+"\n";
    if(revAddressFromPublicKey(hex(pub))!==r.wallet||!r.data.term.startsWith(prefix))
      throw new Error("Signed charter context mismatch");
  }
  return r;
}
/** Verify the saved signature and reconstruct the exact expected charter open.
 * This authenticates intent, not the node's execution or registry identity.
 */
export function authenticateCharterOpening(r, nodeUrl, groupUri, issueUri, charter, voters, opener, projectLegacy = undefined) {
  verifyJournal(r);
  if(r.schema!=="qos-charter-receipt/2")
    throw new Error("Legacy journal has no signed destination context");
  const plan=charterOpeningPlan(charter,voters,projectLegacy);
  if(r.nodeUrl!==baseUrl(nodeUrl)||r.groupUri!==groupUri||r.issueUri!==issueUri||
     r.groupId!==charter.group.id||r.charterHash!==charter.charterHash||
     r.locator!==plan.locator||(opener!==undefined&&r.wallet!==opener))
    throw new Error("Signed charter destination or opener mismatch");
  const term=rgov.openIssueProgram(issueUri,charterProposalId(charter.charterHash),
    charter.group.id,plan.title,plan.mode,plan.options,plan.voters);
  if(r.data.term!==wrapCharterTerm(term,r))throw new Error("Signed charter opening term mismatch");
  return "signature-and-exact-term";
}
const scopeKey=(groupId,hash)=>"qos-charter-receipt/1:"+JSON.stringify([groupId,hash]);
export function savedCharterReceipt(groupId,hash,storage=globalThis.localStorage) {
  const raw=storage.getItem(scopeKey(groupId,hash));
  if(raw===null)return null;
  const r=JSON.parse(raw);
  if(r?.groupId!==groupId||r.charterHash!==hash)
    throw new Error("Saved charter receipt scope mismatch");
  verifyJournal(r);
  return r;
}
function sameIdentity(a,b) {
  return ["nodeUrl","networkId","shardId","genesis"].every(k=>a?.[k]===b?.[k]);
}
/**
 * Serialize same-origin tabs via Web Locks; refuse when unavailable.
 * The journal is deliberately retained even on HTTP refusal: no automatic
 * clearing or resend, including after reload or node/chain changes.
 */
export async function submitDurableCharter(cfg,term,target,identity,groupId,hash,locator,
    checkCurrent,storage=globalThis.localStorage,locks=globalThis.navigator?.locks) {
  if(!locks?.request)throw new Error("Web Locks unavailable; charter submission refused");
  if(!HASH.test(hash)||!/^urn:sha256:[a-f0-9]{64}$/.test(locator)||!groupId)
    throw new Error("Invalid charter journal scope");
  return locks.request(scopeKey(groupId,hash),async()=>{
    if(savedCharterReceipt(groupId,hash,storage))throw new Error("Saved charter receipt exists; inspect status, do not resubmit");
    if(baseUrl(cfg.url)!==baseUrl(target.nodeUrl)||baseUrl(target.nodeUrl)!==identity.nodeUrl||
       cfg.phloLimit!==target.phloLimit||cfg.phloPrice!==target.phloPrice||
       !safeInt(cfg.phloLimit)||cfg.phloLimit<1||!safeInt(cfg.phloPrice)||cfg.phloPrice<1||
       !HASH.test(cfg.key||"")||
       revAddressFromPublicKey(hex(secp256k1.getPublicKey(unhex(cfg.key),true)))!==target.wallet)
      throw new Error("Charter signer or configuration mismatch");
    const observed=await readCharterPublicationIdentity(cfg.url);
    if(!sameIdentity(identity,observed))throw new Error("Chain changed since preview");
    checkCurrent();
    // rgov writeProgram returns on both return and deployId; bind return without
    // a shared mutable registry nonce. Recovery uses only the deploy signature.
    const context={schema:"qos-charter-receipt/2",groupId,charterHash:hash,locator,
      nodeUrl:observed.nodeUrl,networkId:observed.networkId,shardId:observed.shardId,
      genesis:observed.genesis,groupUri:target.groupUri,issueUri:target.issueUri,wallet:target.wallet};
    const data={term:wrapCharterTerm(term,context),timestamp:Date.now(),
      phloPrice:cfg.phloPrice,phloLimit:cfg.phloLimit,
      validAfterBlockNumber:observed.height-1,shardId:observed.shardId};
    const signed=signCharterDeploy(data,cfg.key,observed.genesis);
    const r={...context,termHash:hex(sha256(enc.encode(data.term))),
      sig:signed.signature,deployer:signed.deployer,data};
    const text=canonicalJson(r);
    storage.setItem(scopeKey(groupId,hash),text);
    if(storage.getItem(scopeKey(groupId,hash))!==text)
      throw new Error("Receipt persistence failed; no POST");
    // No await between the successful journal re-read and the sole POST.
    const response=await fetch(observed.nodeUrl+"/api/deploy",{method:"POST",
      headers:{"content-type":"application/json"},signal:AbortSignal.timeout(10000),
      body:JSON.stringify({data,...signed,sigAlgorithm:"secp256k1"})});
    const reply=await response.json();
    const ok=response.ok&&typeof reply==="string"&&/^Success!\s*DeployId is:\s*[a-f0-9]+\s*$/i.test(reply)&&
      reply.match(/DeployId is:\s*([a-f0-9]+)/i)?.[1].toLowerCase()===r.sig.toLowerCase();
    if(!ok)throw new Error("Submission not confirmed; saved receipt retained");
    return {ok:true,message:"Deploy accepted; receipt retained",sig:r.sig,genesis:r.genesis,receipt:r};
  });
}
