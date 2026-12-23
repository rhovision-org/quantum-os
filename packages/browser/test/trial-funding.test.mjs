import assert from "node:assert/strict";
import { test } from "node:test";
import { secp256k1 } from "@noble/curves/secp256k1.js";
import { prepareTrialFunding, prepareTrialFundingInspection, inspectTrialFunding, inspectTrialBalance, requestInitialTrialFunding, readTrialFunding, TRIAL_NODE } from "../src/trial-funding.js";

const pub = n => Buffer.from(secp256k1.getPublicKey(Uint8Array.from({length:32},(_,i)=>i===31?n:0),true)).toString("hex");
const genesis = "ab".repeat(32), key = pub(1);
const store = () => {const m = new Map(); return {getItem:k=>m.get(k)??null,setItem:(k,v)=>m.set(k,v)};};
function fixture(mode="ok") {
  const original = globalThis.fetch;
  let posts=0, reads=0, queue=Promise.resolve();
  const storage=store(), locks={request:(_k,cb)=>{const next=queue.then(cb);queue=next.catch(()=>{});return next;}};
  globalThis.fetch=async (url,opts) => {
    assert.equal(new URL(url).origin,TRIAL_NODE);
    switch(new URL(url).pathname) {
      case "/api/status": return Response.json({networkId:"playground",shardId:"/playground",
        latestBlockNumber:10,acceptsDeploys:mode==="closed"?false:mode==="missing"?undefined:true,
        devMode:mode!=="not-dev"});
      case "/api/v1/shards": return Response.json({primaryShard:"/playground",shards:[
        {shardId:"/playground",genesisHash:mode==="legacy"?undefined:mode==="reset"?"cd".repeat(32):genesis}]});
      case "/api/blocks/0/0": return Response.json([{blockNumber:0,blockHash:mode==="reset"?"cd".repeat(32):genesis}]);
      case "/api/faucet": {
        posts++;
        assert.equal(opts.method,"POST"); assert.equal(opts.redirect,"error");
        const {address}=JSON.parse(opts.body);
        assert.equal(readTrialFunding({nodeUrl:TRIAL_NODE,networkId:"playground",shardId:"/playground",genesis,wallet:address},storage).state,"unknown");
        if(mode==="lost")throw Error("lost response");
        if(mode==="refused")return Response.json({error:"rate limit"},{status:429});
        return Response.json({to:mode==="wrong-recipient"?"wrong":address,
          deployId:mode==="bad-id"?"not-a-deploy":"ab".repeat(35),amount:mode==="bad-amount"?-1:1000000000,
          status:mode==="legacy-reply"?undefined:mode==="failed"?"failed":mode==="resubmitted"?"resubmitted":"pending",
          deployError:mode==="failed"?"Phlo pre-charge failed":mode==="contradictory"?"unexpected error":null});
      }
      case "/api/v1/deploy-status/"+"ab".repeat(35):
        reads++;
        assert.equal(opts.method,undefined);
        if(mode==="status-404") return Response.json({}, {status:404});
        if(mode==="status-failed") return Response.json({ProcessedWithError:{deployError:"failed"}});
        if(mode==="status-conflict") return Response.json({ProcessedWithSuccess:{block:{blockHash:genesis}},ProcessedWithError:{deployError:"failed"}});
        if(mode==="status-bad-block") return Response.json({ProcessedWithSuccess:{block:{blockHash:"invalid"}}});
        return Response.json({ProcessedWithSuccess:{block:{blockHash:genesis}}});
      case "/api/explore-deploy":
        assert.equal(opts.method,"POST");
        assert.match(JSON.parse(opts.body),/revVault!\("getBalance", "1111/);
        if(mode==="balance-empty") return Response.json({expr:[]});
        if(mode==="balance-invalid") return Response.json({expr:[{ExprInt:{data:"1000"}}]});
        if(mode==="balance-multiple") return Response.json({expr:[0,1]});
        if(mode==="balance-zero") return Response.json({expr:[0]});
        return Response.json({expr:[{ExprInt:{data:1000000000}}]});
      default: throw Error("unexpected endpoint");
    }
  };
  return {storage,locks,mode:v=>{mode=v;},posts:()=>posts,reads:()=>reads,restore:()=>{globalThis.fetch=original;},
    submit:(p,confirm=()=>true,k=key,s=storage,l=locks)=>requestInitialTrialFunding(p,k,confirm,s,l)};
}
test("prepare is read only; legacy genesis, closed admission, non-dev refuse",async()=>{
  const f=fixture();
  try {
    const p=await prepareTrialFunding(key);
    assert.equal(p.genesis,genesis);assert.equal(f.posts(),0);
    for(const mode of ["legacy","closed","missing","not-dev"]){f.mode(mode);await assert.rejects(prepareTrialFunding(key));}
    assert.equal(f.posts(),0);
  } finally {f.restore();}
});
test("fresh confirmation, signer and genesis checks; unavailable lock/storage refuse",async()=>{
  const f=fixture();
  try{
    const p=await prepareTrialFunding(key);
    assert.deepEqual(await f.submit(p,()=>false),{state:"cancelled"});
    assert.equal(readTrialFunding(p,f.storage),null);
    await assert.rejects(f.submit(p,()=>true,pub(2)),/target changed/);
    f.mode("reset");await assert.rejects(f.submit(p),/target changed/);
    f.mode("closed");await assert.rejects(f.submit(p));
    f.mode("ok");await assert.rejects(f.submit(p,()=>true,key,f.storage,{}),/Web Locks/);
    await assert.rejects(f.submit(p,()=>true,key,{getItem:()=>null,setItem:()=>{throw Error("quota");}}),/quota/);
    assert.equal(f.posts(),0);
  }finally{f.restore();}
});
test("lost/refused/malformed replies remain unknown and prevent resend",async()=>{
  for(const mode of ["lost","refused","wrong-recipient","bad-amount","bad-id","legacy-reply","contradictory"]){
    const f=fixture();
    try{
      const p=await prepareTrialFunding(key);f.mode(mode);
      assert.equal((await f.submit(p)).state,"unknown");
      assert.equal(readTrialFunding(p,f.storage).state,"unknown");
      await assert.rejects(f.submit(p),/do not resend/);
      assert.equal(f.posts(),1);
    }finally{f.restore();}
  }
});
test("concurrent attempts send once and remain pending, not confirmed",async()=>{
  const f=fixture();
  try{
    const p=await prepareTrialFunding(key);
    const results=await Promise.allSettled([f.submit(p),f.submit(p)]);
    assert.equal(results.filter(r=>r.status==="fulfilled").length,1);
    assert.equal(readTrialFunding(p,f.storage).state,"pending");
    assert.equal(f.posts(),1);
  }finally{f.restore();}
});

test("native HTTP 200 failed and resubmitted statuses stay distinct",async()=>{
  for(const mode of ["failed","resubmitted"]){
    const f=fixture();
    try {
      const p=await prepareTrialFunding(key);f.mode(mode);
      const receipt=await f.submit(p);
      assert.equal(receipt.state,mode==="failed"?"failed":"pending");
      assert.equal(receipt.reportedStatus,mode);
      assert.equal(receipt.deployId,"ab".repeat(35));
      assert.deepEqual(readTrialFunding(p,f.storage),receipt);
      f.mode("closed");
      assert.deepEqual(readTrialFunding(p,f.storage),receipt);
      await assert.rejects(f.submit(p),/do not resend/);
      assert.equal(f.posts(),1);
    } finally {f.restore();}
  }
});

test("recovery remains read only when admission is closed; observations never mutate the receipt", async()=>{
  const f=fixture();
  try {
    const p=await prepareTrialFunding(key);
    const receipt=await f.submit(p);
    f.mode("closed");
    assert.deepEqual(await prepareTrialFundingInspection(key),p);
    assert.equal((await inspectTrialFunding(p,key,f.storage)).state,"reported-processed");
    assert.equal(f.posts(),1);
    for (const [mode,state] of [["status-404","unknown"],["status-failed","reported-failed"],["status-conflict","unknown"],["status-bad-block","unknown"]]){
      f.mode(mode);
      assert.equal((await inspectTrialFunding(p,key,f.storage)).state,state);
      assert.deepEqual(readTrialFunding(p,f.storage),receipt);
    }
    f.mode("reset");
    await assert.rejects(inspectTrialFunding(p,key,f.storage),/target changed/);
    f.mode("ok");
    await assert.rejects(inspectTrialFunding(p,pub(2),f.storage),/target changed/);
    assert.equal(f.posts(),1);
  }finally{f.restore();}
});
test("lost response and missing journal do not invent a deploy id or initiate funding",async()=>{
  const f=fixture();
  try{
    const p=await prepareTrialFundingInspection(key);
    assert.equal((await inspectTrialFunding(p,key,f.storage)).state,"not-requested");
    f.mode("lost");
    await f.submit(p);
    assert.equal((await inspectTrialFunding(p,key,f.storage)).state,"unknown");
    assert.equal(f.reads(),0);
    assert.equal(f.posts(),1);
  }finally{f.restore();}
});
test("balance is a separate read-only observation; empty or malformed results remain unknown",async()=>{
  const f=fixture();
  try{
    const p=await prepareTrialFundingInspection(key);
    assert.equal((await inspectTrialBalance(p,key)).dust,1000000000);
    f.mode("balance-zero");assert.equal((await inspectTrialBalance(p,key)).dust,0);
    for(const mode of ["balance-empty","balance-invalid","balance-multiple"]){
      f.mode(mode);assert.equal((await inspectTrialBalance(p,key)).dust,null);
    }
    f.mode("reset");await assert.rejects(inspectTrialBalance(p,key),/target changed/);
    assert.equal(f.posts(),0);
  }finally{f.restore();}
});
