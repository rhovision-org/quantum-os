// Native faucet qualification on a disposable GitHub Actions loopback node.
// Only the transport origin and deployment labels are adapted. All genesis,
// admission, faucet, deploy-status and balance observations come from Rholo.
import assert from "node:assert/strict";
import { createECDH, createHash } from "node:crypto";
import { writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { prepareTrialFunding, prepareTrialFundingInspection, requestInitialTrialFunding,
  readTrialFunding, inspectTrialFunding, inspectTrialBalance, TRIAL_NODE } from "../../packages/browser/src/trial-funding.js";

const pin = "2f762a949f612030a23e837ea4627927fe0e5173";
const loop = "http://127.0.0.1:40403";
assert.equal(process.env.GITHUB_ACTIONS,"true");
assert.equal(process.env.QOS_D1_SOURCE,pin);
assert.match(process.env.QOS_D1_BINARY_SHA256 || "",/^[a-f0-9]{64}$/);
const data = resolve(process.env.QOS_RNODE_DATA || "/nonexistent");
assert.ok(data.startsWith("/home/runner/") || data.startsWith("/tmp/"));
const actual = globalThis.fetch;
const sleep = ms => new Promise(r=>setTimeout(r,ms));
async function get(path) {
  const r = await actual(loop + path,{redirect:"error",signal:AbortSignal.timeout(7000)});
  assert.ok(r.ok, path + " HTTP " + r.status);
  return r.json();
}
const status = await get("/api/status");
const topology = await get("/api/v1/shards");
assert.equal(status.devMode,true);
assert.equal(status.acceptsDeploys,true);
assert.ok(typeof status.networkId === "string" && status.networkId);
assert.ok(typeof status.shardId === "string" && status.shardId);
assert.equal(topology.primaryShard,status.shardId);
const rows = topology.shards.filter(r=>r.shardId===status.shardId);
assert.equal(rows.length,1);
assert.match(rows[0].genesisHash,/^[a-f0-9]{64}$/i);
const genesis = rows[0].genesisHash.toLowerCase();
const report = {schema:"qos-trial-funding-native/1",scope:"disposable native node, adapter transport remap; not hosted UI",
  head:process.env.QOS_HEAD_SHA,source:pin,binarySha256:process.env.QOS_D1_BINARY_SHA256,
  nativeNetwork:status.networkId,nativeShard:status.shardId,genesis,stages:[],
  independentFinalityVerified:false,publicPlaygroundVerified:false};
let posts=0;
function stage(name,detail={}) {
  report.stages.push({name,...detail}); console.log("A3_NATIVE",name,JSON.stringify(detail));
}
function save() {
  report.faucetPosts=posts;
  const bytes=JSON.stringify(report,null,2)+"\n";
  writeFileSync("a3-funding-native.json",bytes);
  writeFileSync("a3-funding-native.SHA256SUMS",createHash("sha256").update(bytes).digest("hex")+"  a3-funding-native.json\n");
}
globalThis.fetch=async (url,opts={})=>{
  const u = new URL(url);
  assert.equal(u.origin,TRIAL_NODE,"adapter must target the exact configured trial origin");
  assert.ok(!u.search && !u.hash);
  const path=u.pathname;
  assert.ok(["/api/status","/api/v1/shards","/api/blocks/0/0","/api/faucet","/api/explore-deploy"].includes(path) ||
    /^\/api\/v1\/deploy-status\/[a-f0-9]+$/i.test(path),"unexpected endpoint");
  if(path==="/api/faucet") {
    assert.equal(opts.method,"POST"); posts++; assert.equal(posts,1,"duplicate native faucet request");
  }
  if(path==="/api/explore-deploy") {
    assert.equal(opts.method,"POST"); assert.match(JSON.parse(opts.body),/revVault!\("getBalance", "1111/);
  }
  const r=await actual(loop+path,{...opts,redirect:"error"});
  if(!r.ok) return r;
  if(path==="/api/status") {
    const j=await r.json(); assert.equal(j.networkId,status.networkId); assert.equal(j.shardId,status.shardId);
    return Response.json({...j,networkId:"playground",shardId:"/playground"});
  }
  if(path==="/api/v1/shards") {
    const j=await r.json(); assert.equal(j.primaryShard,status.shardId);
    return Response.json({...j,primaryShard:"/playground",shards:j.shards.map(x=>
      x.shardId===status.shardId?{...x,shardId:"/playground"}:x)});
  }
  return r;
};
const map=new Map();
const storage=()=>({getItem:k=>map.get(k)??null,setItem:(k,v)=>map.set(k,v)});
let tail=Promise.resolve();
const locks={request:(_k,cb)=>{const n=tail.then(cb);tail=n.catch(()=>{});return n;}};
try {
  const ecdh=createECDH("secp256k1"); ecdh.generateKeys();
  const pub=ecdh.getPublicKey("hex","compressed");
  const target=await prepareTrialFunding(pub);
  assert.equal(target.genesis,genesis);
  const before=await inspectTrialBalance(target,pub);
  // A brand-new random address may have no vault, which is unknown rather than
  // an asserted zero. An explicit positive balance would invalidate the fixture.
  assert.ok(before.dust===null||before.dust===0);
  stage("PREVIEW_AND_FRESH_RECIPIENT",{wallet:target.wallet,before:before.dust});
  assert.deepEqual(await requestInitialTrialFunding(target,pub,()=>false,storage(),locks),{state:"cancelled"});
  assert.equal(posts,0);
  const receipt=await requestInitialTrialFunding(target,pub,()=>true,storage(),locks);
  assert.equal(posts,1);
  assert.equal(receipt.state,"pending",JSON.stringify(receipt));
  assert.ok(Number.isSafeInteger(receipt.amount)&&receipt.amount>0);
  assert.match(receipt.deployId,/^[a-f0-9]+$/i);
  stage("NATIVE_FAUCET_RECEIPT",{deployId:receipt.deployId,amount:receipt.amount});
  const recovered=await prepareTrialFundingInspection(pub);
  assert.deepEqual(readTrialFunding(recovered,storage()),receipt);
  await assert.rejects(requestInitialTrialFunding(recovered,pub,()=>true,storage(),locks),/do not resend/);
  assert.equal(posts,1);
  stage("JOURNAL_RECOVERED_NO_RESEND");
  let observed,balance,settled=null;
  for(let i=0;i<45;i++){
    observed=await inspectTrialFunding(recovered,pub,storage());
    balance=await inspectTrialBalance(recovered,pub);
    assert.notEqual(observed.state,"reported-failed");
    if(observed.state==="reported-processed" && balance.dust===receipt.amount){
      const row=await get("/api/v1/deploy-settlement/"+encodeURIComponent(receipt.deployId)).catch(()=>null);
      if(row?.deployId===receipt.deployId && row.finalized===true &&
        row.stage==="finalizedSuccess" && row.settlementConfirmed===true &&
        row.blockHash===observed.blockHash){settled=row;break;}
    }
    await sleep(1500);
  }
  assert.equal(observed?.state,"reported-processed");
  assert.equal(balance?.dust,receipt.amount);
  stage("NATIVE_BALANCE_AND_PROCESSING",{dust:balance.dust,blockHash:observed.blockHash});
  assert.ok(settled,"node-reported finalizedSuccess not observed");
  stage("NODE_REPORTED_FINALIZED_SUCCESS",{blockHash:settled.blockHash});
  assert.deepEqual(readTrialFunding(recovered,storage()),receipt);
  assert.equal(posts,1);
  report.verdict="PASS_NATIVE_FUNDING_RECOVERY";
  console.log(report.verdict);
} catch(error) {
  report.verdict="FAIL_NATIVE_FUNDING_RECOVERY";
  report.error=String(error);
  throw error;
} finally {globalThis.fetch=actual;save();}
