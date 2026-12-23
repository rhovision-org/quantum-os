// A3 publication candidate: existing RhoGov Channel/2, not a new vote.
import { secp256k1 } from "@noble/curves/secp256k1.js";
import { bytesToHex, hexToBytes } from "@noble/hashes/utils.js";
import { canonicalJson } from "./canonical-json.mjs";
import { digest } from "./room-signatures.js";
import { verifyLinkedDecisionEvidence, type LinkedDecisionEvidence } from "./trial-decision-link.js";
import { charterDeployDigest, signCharterDeploy, readCharterPublicationIdentity, readCharterSigningIdentity } from "./charter-deploy.js";
import { prepareTrialFunding, TRIAL_NODE } from "./trial-funding.js";
import { trialChannelUri } from "./trial-channel-pin.js";
import { revAddressFromPublicKey } from "./charter-chain.js";
import { verifyRawDeploy } from "./charter-block-evidence.js";
import { decodeRhoExpr } from "./charter-rhogov.js";
import * as rgov from "./rgov-core.js";
import type { NodeConfig } from "./rholang.js";

type Store=Pick<Storage,"getItem"|"setItem">;
type Locks=Pick<LockManager,"request">;
const HEX=/^[a-f0-9]{64}$/;
const ID=/^[a-f0-9]{24}$/;
const URI=/^rho:id:[a-z0-9]+$/;
const WALLET=/^1111[1-9A-HJ-NP-Za-km-z]{20,64}$/;
const SIG=/^(?:[a-f0-9]{2}){8,72}$/;
const enc=new TextEncoder();
export const MAX_TRIAL_POST_BYTES=12000;
const journalKey=(scope:string,id:string)=>{
  if(!HEX.test(scope)||!ID.test(id))throw Error("Invalid publication scope");
  return "qos-trial-publication/1:"+scope+":"+id;
};
const nameOf=(scope:string,id:string)=>"qos-decision-"+digest(["qos-trial-decision/1",scope,id]);
const pubOf=(key:string)=>bytesToHex(secp256k1.getPublicKey(hexToBytes(key),true));
function positive(n:number){return Number.isSafeInteger(n)&&n>0;}
type Target={nodeUrl:string;networkId:string;shardId:string;genesis:string;wallet:string;
  channelUri:string;channelName:string;scope:string;roundId:string;recordHash:string;
  phloLimit:number;phloPrice:number;postBytes:number};
type Data={term:string;timestamp:number;phloPrice:number;phloLimit:number;validAfterBlockNumber:number;shardId:string};
export interface TrialPublicationReceipt {
  schema:"qos-trial-publication/1";target:Target;evidence:LinkedDecisionEvidence;
  data:Data;deployer:string;sig:string;
}
function recordText(e:LinkedDecisionEvidence){
  if(!verifyLinkedDecisionEvidence(e))throw Error("Invalid linked decision evidence");
  const text=canonicalJson(e);
  if(enc.encode(rgov.channelText.encode(text)).length>MAX_TRIAL_POST_BYTES)
    throw Error("Decision record exceeds bounded trial post size; export it instead");
  return text;
}
function targetValid(t:Target,e:LinkedDecisionEvidence){
  const text=recordText(e);
  if(!t||Object.keys(t).length!==13||t.nodeUrl!==TRIAL_NODE||t.networkId!=="playground"||
    t.shardId!=="/playground"||!HEX.test(t.genesis)||!WALLET.test(t.wallet)||
    !URI.test(t.channelUri)||t.scope!==e.consent.scope||t.roundId!==e.consent.roundId||
    t.recordHash!==e.recordHash||t.channelName!==nameOf(t.scope,t.roundId)||
    !positive(t.phloLimit)||!positive(t.phloPrice)||!positive(t.phloLimit*t.phloPrice)||
    t.postBytes!==enc.encode(rgov.channelText.encode(text)).length)
    throw Error("Invalid publication target");
  return text;
}
function signedTerm(t:Target,e:LinkedDecisionEvidence){
  const text=targetValid(t,e);
  return "// qos-trial-publication/1 "+digest(t)+"\n"+
    rgov.channelPublishDecisionProgram(t.channelUri,t.channelName,text);
}
function checkReceipt(r:TrialPublicationReceipt,scope:string,id:string){
  if(!r||Object.keys(r).length!==6||r.schema!=="qos-trial-publication/1"||
    r.target?.scope!==scope||r.target?.roundId!==id||!SIG.test(r.sig)||
    !/^[a-f0-9]{130}$/.test(r.deployer)||!r.data||Object.keys(r.data).length!==6||
    r.data.term!==signedTerm(r.target,r.evidence)||r.data.shardId!==r.target.shardId||
    r.data.phloPrice!==r.target.phloPrice||r.data.phloLimit!==r.target.phloLimit||
    !positive(r.data.timestamp)||!Number.isSafeInteger(r.data.validAfterBlockNumber)||
    r.data.validAfterBlockNumber<0||
    revAddressFromPublicKey(bytesToHex(secp256k1.Point.fromHex(r.deployer).toBytes(true)))!==r.target.wallet||
    !secp256k1.verify(hexToBytes(r.sig),charterDeployDigest(r.data,r.target.genesis),
      hexToBytes(r.deployer),{prehash:false,format:"der"}))
    throw Error("Invalid saved publication; do not resend");
  return r;
}
export function savedTrialPublication(scope:string,id:string,store:Store=localStorage){
  const raw=store.getItem(journalKey(scope,id));
  return raw===null?null:checkReceipt(JSON.parse(raw),scope,id);
}
async function checkEmptyChannel(t:Target){
  const id=t.wallet+"/"+t.channelName;
  const response=await fetch(t.nodeUrl+"/api/explore-deploy",{
    method:"POST",redirect:"error",signal:AbortSignal.timeout(7000),
    headers:{"content-type":"application/json"},
    body:JSON.stringify(rgov.channelInfoProgram(t.channelUri,id))});
  if(!response.ok)throw Error("Channel read unavailable");
  const j=await response.json();
  const values=Array.isArray(j?.expr)?j.expr.map(decodeRhoExpr):[];
  const expected=["gov-error","no such channel",id];
  if(values.length!==1||canonicalJson(values[0])!==canonicalJson(expected))
    throw Error("Channel absence not established; inspect the configured contract, do not publish");
}
export async function prepareTrialPublication(e:LinkedDecisionEvidence,cfg:NodeConfig){
  const text=recordText(e);
  if(!cfg.key||!HEX.test(cfg.key)||(cfg.channels!==undefined&&cfg.channels!==""&&!URI.test(cfg.channels)))
    throw Error("Existing browser key required, and a configured Channel/2 URI must be a rho:id: URI");
  const f=await prepareTrialFunding(pubOf(cfg.key));
  // A configured URI wins; otherwise RhoGov's pin, only if it names this genesis.
  const channelUri=await trialChannelUri(cfg.channels||undefined,f);
  const t:Target={...f,channelUri,channelName:nameOf(e.consent.scope,e.consent.roundId),
    scope:e.consent.scope,roundId:e.consent.roundId,recordHash:e.recordHash,
    phloLimit:cfg.phloLimit,phloPrice:cfg.phloPrice,postBytes:enc.encode(rgov.channelText.encode(text)).length};
  targetValid(t,e);
  await checkEmptyChannel(t);
  return Object.freeze(t);
}
/** Confirmed intent is journaled before the only deploy POST. Scope is the
 * room round, not the forecast disclosure, wallet or genesis. Changing one
 * of those must not turn an ambiguous prior send into a new attempt.
 */
export async function submitTrialPublication(preview:Target,evidence:LinkedDecisionEvidence,
    cfg:NodeConfig,checkCurrent:()=>boolean,store:Store=localStorage,
    locks:Locks|undefined=globalThis.navigator?.locks){
  if(!locks?.request)throw Error("Web Locks unavailable; no publication");
  const t=structuredClone(preview),e=structuredClone(evidence),c={...cfg};
  targetValid(t,e);
  const k=journalKey(t.scope,t.roundId);
  return locks.request(k,async()=>{
    if(savedTrialPublication(t.scope,t.roundId,store))throw Error("Existing publication attempt; inspect, do not resend");
    const current=await prepareTrialPublication(e,c);
    if(canonicalJson(current)!==canonicalJson(t))throw Error("Publication target changed");
    const identity=await readCharterPublicationIdentity(TRIAL_NODE);
    if(identity.nodeUrl!==t.nodeUrl||identity.networkId!==t.networkId||identity.shardId!==t.shardId||
      identity.genesis!==t.genesis)throw Error("Chain changed since preview");
    if(!checkCurrent())throw Error("Decision or wallet changed; no publication");
    const data:Data={term:signedTerm(t,e),timestamp:Date.now(),phloPrice:t.phloPrice,
      phloLimit:t.phloLimit,validAfterBlockNumber:identity.height-1,shardId:t.shardId};
    const signed=signCharterDeploy(data,c.key!,t.genesis);
    const receipt:TrialPublicationReceipt={schema:"qos-trial-publication/1",target:t,evidence:e,
      data,deployer:signed.deployer,sig:signed.signature};
    checkReceipt(receipt,t.scope,t.roundId);
    const serialized=canonicalJson(receipt);
    store.setItem(k,serialized);
    if(store.getItem(k)!==serialized)throw Error("Publication journal not persisted; no POST");
    const response=await fetch(t.nodeUrl+"/api/deploy",{method:"POST",redirect:"error",
      signal:AbortSignal.timeout(10000),headers:{"content-type":"application/json"},
      body:JSON.stringify({data,...signed,sigAlgorithm:"secp256k1"})});
    const reply=await response.json();
    if(!response.ok||typeof reply!=="string"||
      reply.match(/^Success!\s*DeployId is:\s*([a-f0-9]+)\s*$/i)?.[1].toLowerCase()!==receipt.sig)
      throw Error("Submission unconfirmed; saved signed attempt retained, do not resend");
    return receipt;
  });
}

// Read-only recovery of an existing signed attempt. No admission prerequisite,
// no new signature, no POST to /api/deploy and no fallback to latest state.
export async function inspectTrialPublication(receipt:TrialPublicationReceipt){
  const r=checkReceipt(structuredClone(receipt),receipt.target.scope,receipt.target.roundId);
  const t=r.target,id=t.wallet+"/"+t.channelName;
  const identity=async()=>{
    const current=await readCharterSigningIdentity(TRIAL_NODE);
    if(current.nodeUrl!==t.nodeUrl||current.networkId!==t.networkId||
      current.shardId!==t.shardId||current.genesis!==t.genesis)
      throw Error("Publication chain identity changed; do not resend");
  };
  const get=async(path:string)=>{
    const response=await fetch(TRIAL_NODE+path,{cache:"no-store",redirect:"error",
      signal:AbortSignal.timeout(7000)});
    if(!response.ok)throw Error("Publication read HTTP "+response.status);
    return response.json();
  };
  await identity();
  const row=await get("/api/v1/deploy-settlement/"+r.sig);
  if(row?.deployId!==r.sig||row.stage!=="finalizedSuccess"||
    row.finalized!==true||row.settlementConfirmed!==true||!HEX.test(row.blockHash||""))
    return {state:"unverified" as const,deployId:r.sig};
  const blockHash:string=row.blockHash;
  const status=await get("/api/v1/deploy-status/"+r.sig);
  const processed=status?.ProcessedWithSuccess;
  if(processed?.block?.blockHash!==blockHash||!Array.isArray(processed.deployResult)||
    !processed.deployResult.map(decodeRhoExpr).some((v:unknown)=>
      canonicalJson(v)===canonicalJson(["decision-recorded",id,1])))
    throw Error("Exact Channel/2 result not established");
  const raw=await get("/api/v1/block/"+blockHash+"/raw");
  const inclusion=verifyRawDeploy(raw,blockHash,t.genesis,r.sig,t.shardId,r.data,r.deployer);
  if(inclusion.wallet!==t.wallet)throw Error("Included publisher mismatch");
  async function pinned(term:string){
    const response=await fetch(TRIAL_NODE+"/api/explore-deploy-by-block-hash",{
      method:"POST",redirect:"error",signal:AbortSignal.timeout(10000),
      headers:{"content-type":"application/json"},
      body:JSON.stringify({term,blockHash,usePreStateHash:false})});
    if(!response.ok)throw Error("Pinned publication read unavailable");
    const j=await response.json();
    if(j?.block?.blockHash!==blockHash||!Array.isArray(j.expr)||j.expr.length!==1)
      throw Error("Pinned publication response mismatch");
    return decodeRhoExpr(j.expr[0]);
  }
  const info=await pinned(rgov.channelInfoProgram(t.channelUri,id));
  const posts=await pinned(rgov.channelPostsProgram(t.channelUri,id,0,2));
  const m=info?.[1],p=posts?.[2]?.[0];
  if(!Array.isArray(info)||info.length!==2||info[0]!=="info"||!m||m.id!==id||m.owner!==t.wallet||
    m.name!==t.channelName||m.policy!=="open"||m.closed!==true||m.seq!==1||m.kept!==1||
    !Array.isArray(posts)||posts.length!==6||posts[0]!=="posts"||posts[1]!==id||
    !Array.isArray(posts[2])||posts[2].length!==1||posts[3]!==1||posts[4]!==true||
    posts[5]!==1||p?.seq!==1||p.by!==t.wallet||typeof p.text!=="string"||
    rgov.channelText.decode(p.text)!==recordText(r.evidence))
    throw Error("Exact public decision read-back not established");
  await identity();
  return {state:"node-reported-finalized-readback" as const,deployId:r.sig,blockHash,
    channelId:id,recordHash:t.recordHash,inclusion:inclusion.evidence,
    independentFinalityVerified:false,registryBindingVerified:false};
}
