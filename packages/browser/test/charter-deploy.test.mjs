// D-1 known-answer parity with RhoGov plus transport and durability boundaries.
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {secp256k1} from "@noble/curves/secp256k1.js";
import {revAddressFromPublicKey} from "../src/charter-chain.js";
import {charterDeployDigest,signCharterDeploy,readCharterSigningIdentity,
  savedCharterReceipt,submitDurableCharter} from "../src/charter-deploy.js";
const kat=JSON.parse(readFileSync(new URL("./fixtures/rholo-genesis-deploy.json",import.meta.url)));
const key="00".repeat(31)+"01";
assert.deepEqual(signCharterDeploy(kat.data,key,kat.genesisHash),{deployer:kat.deployer,signature:kat.signature});
assert.notEqual(signCharterDeploy(kat.data,key,"cd".repeat(32)).signature,kat.signature);
assert.throws(()=>charterDeployDigest({...kat.data,timestamp:-1},kat.genesisHash));
console.log("PASS exact RhoGov D-1 KAT and altered-genesis negative vector");
const hex=b=>Array.from(b,x=>x.toString(16).padStart(2,"0")).join("");
const genesis=kat.genesisHash, hash="11".repeat(32), locator="urn:sha256:"+"22".repeat(32);
const url="http://127.0.0.1:40403", wallet=revAddressFromPublicKey(hex(secp256k1.getPublicKey(Uint8Array.from(key.match(/../g),s=>parseInt(s,16)),true)));
const cfg={url,key,phloPrice:1,phloLimit:1000000};
const target={nodeUrl:url,phloPrice:1,phloLimit:1000000,wallet,groupUri:"rho:id:group",issueUri:"rho:id:issue"};
const memory=()=>{const m=new Map();return {getItem:k=>m.get(k)??null,setItem:(k,v)=>m.set(k,v)};};
let queue=Promise.resolve();
const locks={request:(k,cb)=>{const p=queue.then(cb);queue=p.catch(()=>{});return p;}};
let mode="ok", posts=0, storage=memory(), preflight;
const originalFetch=globalThis.fetch;
globalThis.fetch=async (u,o)=>{
  const path=new URL(u).pathname;
  if(path==="/api/status")return Response.json({shardId:"/root",networkId:"test",latestBlockNumber:10});
  if(path==="/api/v1/shards")return Response.json({primaryShard:"/root",shards:[{shardId:"/root",genesisHash:
    mode==="legacy"?undefined:mode==="reset"?"33".repeat(32):genesis}]});
  if(path==="/api/blocks/0/0")return Response.json([{blockNumber:0,blockHash:mode==="reset"?"33".repeat(32):genesis}]);
  if(path==="/api/deploy"){
    posts++;
    const b=JSON.parse(o.body), r=savedCharterReceipt("g",hash,storage);
    assert.equal(r.sig,b.signature);assert.deepEqual(r.data,b.data);
    assert(!JSON.stringify(r).includes(key));assert(!JSON.stringify(b).includes(key));
    if(mode==="lost")throw new Error("lost response");
    if(mode==="refused")return Response.json("Invalid signature",{status:400});
    if(mode==="wrongId")return Response.json("Success!\nDeployId is: abcd");
    return Response.json("Success!\nDeployId is: "+b.signature);
  }
  throw Error(path);
};
const submit=(override={})=>submitDurableCharter(override.cfg??cfg,'@ "fixture"!(1)',target,
  preflight,"g",hash,locator,override.check??(()=>{}),storage,override.locks??locks);
try {
  preflight=await readCharterSigningIdentity(url);
  mode="legacy";await assert.rejects(submit(),/D-1/);assert.equal(posts,0);
  mode="reset";await assert.rejects(submit(),/Chain changed/);assert.equal(posts,0);
  mode="ok";await assert.rejects(submit({cfg:{...cfg,phloPrice:2}}),/configuration/);
  await assert.rejects(submit({check:()=>{throw Error("review cancelled")}}),/cancelled/);
  await assert.rejects(submit({locks:{}}),/Web Locks/);assert.equal(posts,0);
  storage={getItem:()=>null,setItem:()=>{throw Error("quota")}};
  await assert.rejects(submit(),/quota/);assert.equal(posts,0);
  storage={getItem:()=>null,setItem:()=>{}};
  await assert.rejects(submit(),/persistence/);assert.equal(posts,0);
  console.log("PASS legacy/reset/config/review/lock/storage refusal before POST");
  for(const bad of ["lost","refused","wrongId"]){
    storage=memory();mode=bad;const before=posts;
    await assert.rejects(submit());
    const r=savedCharterReceipt("g",hash,storage);assert(r);
    await assert.rejects(submit(),/receipt exists/);assert.equal(posts,before+1);
    console.log("PASS retained receipt and refused resend",bad);
  }
  storage=memory();mode="ok";const before=posts;
  const race=await Promise.allSettled([submit(),submit()]);
  assert.equal(race.filter(r=>r.status==="fulfilled").length,1);
  assert.equal(posts,before+1);
  assert.equal(savedCharterReceipt("g",hash,storage).genesis,genesis);
  await assert.rejects(submit(),/receipt exists/);
  console.log("PASS concurrent submission, receipt signature validation and reload barrier");
} finally {globalThis.fetch=originalFetch;}
