// Real disposable Rholo D-1 module-level qualification, never a public node.
import {replayInput} from "./charter-replay.mjs";
import assert from "node:assert/strict";
import {readFileSync,writeFileSync,existsSync} from "node:fs";
import {createHash} from "node:crypto";
import {resolve,join,isAbsolute} from "node:path";
import {createRequire} from "node:module";
import {fileURLToPath} from "node:url";
import * as rgov from "../../packages/browser/src/rgov-core.js";
import {archiveCharter,resolveCharter} from "../../packages/browser/src/charter-policy.js";
import {charterOpeningPlan} from "../../packages/browser/src/charter-opening-plan.js";
import {buildCharterV2} from "../../packages/browser/src/charter-protocol-v2.js";
import {signCharterAuthorization,charterProposalId,revAddressFromPublicKey} from "../../packages/browser/src/charter-chain.js";
import {signCharterDeploy,readCharterSigningIdentity,readCharterPublicationIdentity,savedCharterReceipt,
  submitDurableCharter} from "../../packages/browser/src/charter-deploy.js";
import {verifyRawDeploy,verifyInstallationAncestry} from "../../packages/browser/src/charter-block-evidence.js";
import {readCharterOpeningReceipt,readCharterInstallationEvidence,readCharterInstallationAncestry,readRhoGovGroup,decodeRhoExpr,submitCharter} from "../../packages/browser/src/charter-rhogov.js";
const url="http://127.0.0.1:40403", pin="f2806bdd028259135a90d52fc80eda35b7446709";
const state=resolve(process.env.QOS_RNODE_DATA||"/nonexistent");
assert.equal(process.env.GITHUB_ACTIONS,"true");
assert(state.startsWith("/home/runner/")||state.startsWith("/tmp/"));
const version=process.env.QOS_D1_CHARTER_VERSION||"v1";
assert(["v1","v2"].includes(version),"Unknown charter fixture version");
const v2=version==="v2";
if(v2){
  assert(isAbsolute(process.env.RUNNER_TEMP||""),"V2 qualification requires Actions RUNNER_TEMP");
  assert.equal(state,join(resolve(process.env.RUNNER_TEMP),"qos291-d1-localnet"));
}
assert.equal(process.env.QOS_D1_SOURCE,pin);
assert.match(process.env.QOS_D1_BINARY_SHA256||"",/^[a-f0-9]{64}$/);
const report={schema:"qos-charter-d1-recovery/1",scope:"disposable loopback, module-level; not browser UI",source:pin,
  binarySha256:process.env.QOS_D1_BINARY_SHA256,head:process.env.QOS_291_HEAD_SHA||process.env.GITHUB_SHA,
  stages:[],charterVersion:version,ratificationVerified:false};
const stage=(name,detail={})=>{report.stages.push({name,...detail});console.log("D1",name);};
const write=()=>{
  const bytes=JSON.stringify(report,null,2)+"\n";
  writeFileSync("qos291-d1-recovery.json",bytes);
  writeFileSync("qos291-d1-recovery.SHA256SUMS",createHash("sha256").update(bytes).digest("hex")+"  qos291-d1-recovery.json\n"+
    (report.rawWitnessSha256?report.rawWitnessSha256+"  qos291-d1-raw-witness.json\n":""));
};
const actualFetch=globalThis.fetch;
// Never follow redirects, including those returned by an unexpected local process.
function loopbackFetch(u,o){
  const endpoint=new URL(u);
  assert.equal(endpoint.origin,url);
  assert(!endpoint.username&&!endpoint.password&&!endpoint.hash);
  return actualFetch(endpoint,{...o,redirect:"error"});
}
async function loadProjector(){
  const browser=new URL("../../packages/browser/",import.meta.url);
  const {build}=createRequire(new URL("package.json",browser))("esbuild");
  const bundle=await build({stdin:{contents:'export {projectLegacySuccessCharterBody} from "./src/success-charter.ts";',
    resolveDir:fileURLToPath(browser),loader:"ts"},bundle:true,platform:"node",format:"esm",write:false});
  const loaded=await import("data:text/javascript;base64,"+Buffer.from(bundle.outputFiles[0].text).toString("base64"));
  return loaded.projectLegacySuccessCharterBody;
}
const rawBlocks=new Map();
let rawChars=0;
async function captureFetch(u,o){
  const response=await loopbackFetch(u,o);
  const m=new URL(u).pathname.match(/^\/api\/v1\/block\/([a-f0-9]{64})\/raw$/);
  if(m&&response.ok){
    const raw=await response.clone().json(), prior=rawBlocks.get(m[1]);
    assert.equal(raw.blockHash,m[1]);
    if(prior)assert.deepEqual(raw,prior);
    else{
      assert(rawBlocks.size<128);
      rawChars+=raw.encoded.length;
      assert(rawChars<=64*1024*1024,"raw witness budget");
      rawBlocks.set(m[1],raw);
    }
  }
  return response;
}
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
async function get(path){
  const r=await loopbackFetch(url+path,{signal:AbortSignal.timeout(7000)});
  if(!r.ok)throw Error("GET "+path+" HTTP "+r.status);
  return r.json();
}
async function waitFinal(sig) {
  let last="not observed";
  for(let i=0;i<60;i++){
    const r=await get("/api/v1/deploy-settlement/"+encodeURIComponent(sig)).catch(e=>{last=String(e);return null;});
    if(r?.deployId===sig&&r.finalized===true){
      assert.equal(r.stage,"finalizedSuccess");assert.equal(r.settlementConfirmed,true);
      assert.match(r.blockHash,/^[a-f0-9]{64}$/);
      const result=(await get("/api/v1/deploy-status/"+encodeURIComponent(sig))).ProcessedWithSuccess;
      assert.equal(result?.block?.blockHash,r.blockHash);
      return {row:r,values:result.deployResult.map(decodeRhoExpr)};
    }
    if(r)last=String(r.stage);
    await sleep(1500);
  }
  throw Error("Finalized success not observed: "+last);
}
async function main(){
  globalThis.fetch=captureFetch;
  // The public throwaway fixture key is scoped to this disposable chain.
  const key=readFileSync(new URL("./pk.txt",import.meta.url),"utf8").split("\n")
    .find(l=>l.startsWith("deployer="))?.split("=")[1]?.trim();
  assert.match(key||"",/^[a-f0-9]{64}$/i);
  const zero=(await get("/api/blocks/0/0")).find(x=>x.blockNumber===0);
  assert.match(zero?.blockHash||"",/^[a-f0-9]{64}$/);
  const genesis=zero.blockHash.toLowerCase();
  report.genesis=genesis;
  let lastTimestamp=0,bootstrapPosts=0;
  async function bootstrap(term){
    const st=await get("/api/status");
    const data={term:"new return in {\n"+term+"\n}",timestamp:lastTimestamp=Math.max(Date.now(),lastTimestamp+1),
      phloPrice:1,phloLimit:8_000_000,validAfterBlockNumber:Math.max(0,st.latestBlockNumber-1),shardId:st.shardId};
    const signed=signCharterDeploy(data,key,genesis);
    bootstrapPosts++;
    const r=await loopbackFetch(url+"/api/deploy",{method:"POST",headers:{"content-type":"application/json"},
      signal:AbortSignal.timeout(10000),body:JSON.stringify({data,...signed,sigAlgorithm:"secp256k1"})});
    assert(r.ok);assert.match(await r.json(),/^Success!/);
    return waitFinal(signed.signature);
  }
  const groupResult=await bootstrap(rgov.installGroupProgram());
  const issueResult=await bootstrap(rgov.installIssueProgram());
  const uri=r=>{const m=JSON.stringify(r.values).match(/rho:id:[a-z0-9]+/);assert(m);return m[0];};
  const groupUri=uri(groupResult),issueUri=uri(issueResult);
  const liveVersion = (await get("/api/v1/status")).version.node;
  assert.ok(liveVersion.endsWith("(" + pin + ")"), "Running Rholo source differs from the charter replay pin");
  const shard=(await get("/api/status")).shardId;
  const installations=[];
  for(const [kind,uri,result] of [["Group",groupUri,groupResult],["Issue",issueUri,issueResult]]) {
    const evidence=await readCharterInstallationEvidence(url,genesis,shard,kind,uri,
      {sig:result.row.deployId,blockHash:result.row.blockHash});
    assert.equal(evidence.evidence,"hash-bound-install-deploy-plus-reported-uri");
    assert.equal(evidence.registryBinding,"unverified");
    assert(evidence.recordedTrace.eventCount>0);
    installations.push(evidence);
    stage("installation provenance",evidence);
  }
  const vector=JSON.parse(readFileSync(new URL("../../contract/success-charter-1-vector.json",import.meta.url)));
  const projectLegacy=v2?await loadProjector():undefined;
  const vectorV2=v2?JSON.parse(readFileSync(new URL("../../contract/success-charter-2-vector.json",import.meta.url))).cases[1]:null;
  const selected=v2?buildCharterV2(vector.content,vectorV2.rule,projectLegacy):vector;
  if(v2)assert.equal(selected.charterHash,vectorV2.charterHash);
  const charter={...selected.content,charterHash:selected.charterHash,
    signatures:[signCharterAuthorization(selected.charterHash,vector.content.proposer,key)]};
  const gid=charter.group.id, wallet=revAddressFromPublicKey(charter.signatures[0].split(":")[2]);
  await bootstrap(rgov.createGroupProgram(groupUri,gid,charter.group.name));
  assert.equal(bootstrapPosts,3);
  const identity=await (v2?readCharterPublicationIdentity:readCharterSigningIdentity)(url);
  assert.equal(identity.genesis,genesis);report.networkId=identity.networkId;report.shardId=identity.shardId;
  const {group}=await readRhoGovGroup(url,groupUri,gid);
  assert.equal(group.admins[wallet],true);
  const plan=charterOpeningPlan(charter,Object.keys(group.members),projectLegacy);
  const preview=v2?{groupUri,wallet,voters:plan.voters,projectLegacy,
    trustedMembers:[{anchor:vector.content.proposer,revAddr:wallet,role:"admin"}]}:undefined;
  const target={nodeUrl:url,groupUri,issueUri,wallet,phloPrice:1,phloLimit:8_000_000};
  const cfg={...target,url,key};
  const term=rgov.openIssueProgram(issueUri,charterProposalId(charter.charterHash),gid,
    plan.title,plan.mode,plan.options,plan.voters);
  const archivePath=join(state,"qos-charter-v2-signed-archive.json");
  const archive=()=>({
    setItem:(k,v)=>{assert.equal(k,plan.locator);writeFileSync(archivePath,v,{mode:0o600,flag:"wx"});},
    getItem:k=>{assert.equal(k,plan.locator);return existsSync(archivePath)?readFileSync(archivePath,"utf8"):null;},
  });
  if(v2)archiveCharter(charter,plan.locator,archive());
  stage("D-1 bootstrap and actual on-chain group",{bootstrapPosts});
  // A new adapter instance reads persisted bytes, rather than reusing a JS object.
  const file=join(state,"qos-charter-recovery-journal.json");
  assert(!existsSync(file));
  const storage=()=>({getItem:k=>existsSync(file)?JSON.parse(readFileSync(file,"utf8"))[k]??null:null,
    setItem:(k,v)=>writeFileSync(file,JSON.stringify({[k]:v}),{mode:0o600})});
  const lock={request:(_name,cb)=>cb()}; // single-process fixture, not a browser lock test
  let posts=0,adapterCalls=0;
  globalThis.fetch=async(u,o)=>{
    assert.equal(new URL(u).origin,url);
    if(new URL(u).pathname==="/api/deploy"){
      assert.equal(o?.method,"POST");
      posts++;assert.equal(posts,1,"No second charter POST may leave the fixture");
      const body=JSON.parse(o.body);
      const journal=savedCharterReceipt(gid,charter.charterHash,storage());
      assert.equal(journal.sig,body.signature);
      assert.deepEqual(journal.data,body.data);
      const response=await loopbackFetch(u,o);
      assert(response.ok);assert.match(await response.json(),/^Success!/);
      throw Error("fixture dropped accepted HTTP response");
    }
    return captureFetch(u,o);
  };
  const sendDurable=(prepared=term)=>submitDurableCharter(cfg,prepared,target,identity,gid,charter.charterHash,
    plan.locator,()=>{},storage(),lock);
  const send=()=>v2?submitCharter(url,issueUri,charter,(prepared,confirmedGenesis)=>{
    adapterCalls++;
    assert.equal(confirmedGenesis,identity.genesis);
    assert.equal(prepared,term);
    return sendDurable(prepared);
  },preview):sendDurable();
  await assert.rejects(send(),/fixture dropped accepted HTTP response/);
  if(v2)assert.equal(adapterCalls,1);
  assert.equal(posts,1);
  const saved=savedCharterReceipt(gid,charter.charterHash,storage());
  assert(saved);assert.equal(saved.genesis,genesis);
  stage("node accepted before response loss",{deployId:saved.sig});
  const final=await waitFinal(saved.sig);
  const restored=v2?resolveCharter(saved.locator,archive()):charter;
  if(v2){assert.notEqual(restored,charter);assert.deepEqual(restored,charter);}
  const result=await readCharterOpeningReceipt(url,groupUri,issueUri,restored,saved,preview);
  assert.equal(result.status,"pending");
  if(v2){
    assert.equal(result.charterHash,charter.charterHash);
    assert.equal(result.locator,plan.locator);
    assert.equal(result.ruleVerified,true);
    assert.deepEqual(result.rule,vectorV2.rule);
    assert.equal(result.artifact,"hash-and-wallet-verified");
    // Issue/4 can omit rollLog on a fresh record. Preserve that absence.
    if(result.rollHistory==="not-reported"){
      assert.equal(result.openingEvidence,"unverified");
      assert.equal(result.nodeOpeningEvidence,"reported-opened");
    }else assert.equal(result.openingEvidence,"reported-opened");
    stage("verified exact V2 signed rule from reopened archive and pinned Issue/4",{rule:result.rule,
      charterHash:result.charterHash,locator:result.locator,rollHistory:result.rollHistory??"reported"});
  }else assert.equal(result.openingEvidence,"reported-opened");
  assert.equal(result.signedTermEvidence,"signature-and-exact-term");
  assert.equal(result.inclusionEvidence,"hash-bound-deploy-inclusion");
  assert.equal(result.contractIdentityEvidence,"unverified");
  assert.equal(result.openingReceipt.blockHash,final.row.blockHash);
  assert(result.recordedTrace.eventCount>0);
  assert.equal(result.recordedTrace.replayVerified,false);
  const ancestry=await readCharterInstallationAncestry(url,genesis,shard,
    final.row.blockHash,installations);
  assert.equal(ancestry.evidence,"hash-bound-justification-path");
  assert.equal(ancestry.registryBinding,"unverified");
  stage("installation ancestry and recorded opening trace",{ancestry,trace:result.recordedTrace});
  const witness={schema:"qos-charter-raw-witness/1",source:pin,head:report.head,
    genesis,shard,opening:{blockHash:final.row.blockHash,deployId:saved.sig,
      deployer:saved.deployer,data:saved.data,trace:result.recordedTrace},
    installations,ancestry,rawBlocks:Object.fromEntries(rawBlocks)};
  const offline=async h=>{assert(rawBlocks.has(h));return rawBlocks.get(h);};
  const rechecked=await verifyInstallationAncestry(offline,final.row.blockHash,
    installations.map(x=>x.blockHash),shard);
  assert.deepEqual(rechecked,ancestry);
  const openingRaw=verifyRawDeploy(await offline(final.row.blockHash),final.row.blockHash,
    genesis,saved.sig,shard,saved.data,saved.deployer);
  assert.deepEqual(openingRaw.trace,result.recordedTrace);
  for(const item of installations){
    const included=verifyRawDeploy(await offline(item.blockHash),item.blockHash,genesis,item.deployId,shard);
    assert.deepEqual(included.trace,item.recordedTrace);
  }
  // Preserve the original inclusion witness separately from the full replay input.
  const fixture=await replayInput(witness,h=>get("/api/v1/block/"+h+"/raw"),
    ["opened",charterProposalId(charter.charterHash),gid,wallet],term);
  writeFileSync("qos291-replay-input.json",JSON.stringify(fixture)+"\n",{mode:0o600});
  const witnessBytes=JSON.stringify(witness,null,2)+"\n";
  writeFileSync("qos291-d1-raw-witness.json",witnessBytes,{mode:0o600});
  report.rawWitnessSha256=createHash("sha256").update(witnessBytes).digest("hex");
  stage("offline raw witness re-verification",{blocks:rawBlocks.size,sha256:report.rawWitnessSha256});


  await assert.rejects(sendDurable(),/receipt exists/);
  if(v2){
    const already=await submitCharter(url,issueUri,restored,()=>{throw Error("unexpected second adapter write");},preview);
    assert.equal(already.submitted,false);assert.equal(already.idempotent,true);
    assert.equal(adapterCalls,1);
  }
  assert.equal(posts,1);
  stage("recovered original finalized inclusion; no second POST",{blockHash:final.row.blockHash,
    deployId:saved.sig,termHash:saved.termHash,posts,bootstrapPosts,status:result.status,signedTermEvidence:result.signedTermEvidence,
    inclusionEvidence:result.inclusionEvidence,contractIdentityEvidence:result.contractIdentityEvidence});
  report.result=v2?"PASS_SIGNED_V2_D1_MODULE_RECOVERY":"PASS_D1_MODULE_RECOVERY";
}
try{await main();}catch(e){report.result="FAIL";report.error=String(e);throw e;}
finally{globalThis.fetch=actualFetch;write();}
