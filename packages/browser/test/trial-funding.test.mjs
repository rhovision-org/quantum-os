import assert from "node:assert/strict";
import { test } from "node:test";
import { secp256k1 } from "@noble/curves/secp256k1.js";
import { prepareTrialFunding, requestInitialTrialFunding, readTrialFunding, TRIAL_NODE } from "../src/trial-funding.js";

const pub = n => Buffer.from(secp256k1.getPublicKey(Uint8Array.from({length:32},(_,i)=>i===31?n:0),true)).toString("hex");
const genesis = "ab".repeat(32), key = pub(1);
const store = () => {const m = new Map(); return {getItem:k=>m.get(k)??null,setItem:(k,v)=>m.set(k,v)};};
function fixture(mode="ok") {
  const original = globalThis.fetch;
  let posts=0, queue=Promise.resolve();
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
      default: throw Error("unexpected endpoint");
    }
  };
  return {storage,locks,mode:v=>{mode=v;},posts:()=>posts,restore:()=>{globalThis.fetch=original;},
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
