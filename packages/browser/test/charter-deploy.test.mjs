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

// A cryptographically valid signature is not enough: the exact opening
// command must match the independently reconstructed intent.
const {authenticateCharterOpening}=await import("../src/charter-deploy.js");
const {opening}=await import("../src/charter-policy.js");
const {signCharterAuthorization,charterProposalId}=await import("../src/charter-chain.js");
const rgov=await import("../src/rgov-core.js");
const {sha256}=await import("@noble/hashes/sha2.js");
const vector=JSON.parse(readFileSync(new URL("../../../contract/success-charter-1-vector.json",import.meta.url)));
const charter={...vector.content,charterHash:vector.charterHash,
  signatures:[signCharterAuthorization(vector.charterHash,vector.content.proposer,key)]};
const plan=opening(charter,[wallet]), gid=charter.group.id;
const expectedTerm=rgov.openIssueProgram(target.issueUri,charterProposalId(charter.charterHash),gid,
  plan.title,"approval",plan.options,plan.voters);
const actualStorage=memory();
let captured;
try {
  globalThis.fetch=async(u,o)=>{
    if(u.endsWith("/api/deploy")){
      captured=JSON.parse(o.body);
      return Response.json("Success!\nDeployId is: "+captured.signature);
    }
    if(u.endsWith("/api/status"))return Response.json({shardId:"/root",networkId:"test",latestBlockNumber:10});
    if(u.endsWith("/api/v1/shards"))return Response.json({primaryShard:"/root",shards:[{shardId:"/root",genesisHash:genesis}]});
    if(u.endsWith("/api/blocks/0/0"))return Response.json([{blockNumber:0,blockHash:genesis}]);
    throw Error(u);
  };
  const sent=await submitDurableCharter(cfg,expectedTerm,target,preflight,gid,charter.charterHash,
    plan.locator,()=>{},actualStorage,locks);
  const r=savedCharterReceipt(gid,charter.charterHash,actualStorage);
  assert.deepEqual(sent.receipt,r);
  const check=(receipt=r, groupUri=target.groupUri, issueUri=target.issueUri, voters=plan.voters, by=wallet)=>
    authenticateCharterOpening(receipt,url,groupUri,issueUri,charter,voters,by);
  assert.equal(check(),"signature-and-exact-term");
  assert.throws(()=>check({...r,nodeUrl:"https://example.invalid"}),/context/);
  assert.throws(()=>check({...r,groupUri:"rho:id:other"}),/context/);
  assert.throws(()=>check({...r,issueUri:"rho:id:other"}),/context/);
  assert.throws(()=>check({...r,wallet:"other"}),/context/);
  assert.throws(()=>check({...r,locator:"urn:sha256:"+"00".repeat(32)}),/context/);
  assert.throws(()=>check(r,target.groupUri,"rho:id:other"),/destination/);
  assert.throws(()=>check(r,target.groupUri,target.issueUri,["outsider"]),/destination|term/);
  assert.throws(()=>check(r,target.groupUri,target.issueUri,plan.voters,"other"),/opener/);
  const wrongData={...r.data,term:r.data.term.replace(expectedTerm,'@"forged"!(1)')};
  assert.notEqual(wrongData.term,r.data.term);
  const wrongSigned=signCharterDeploy(wrongData,key,r.genesis);
  const forged={...r,data:wrongData,sig:wrongSigned.signature,
    termHash:hex(sha256(new TextEncoder().encode(wrongData.term)))};
  assert.throws(()=>check(forged),/term mismatch/);
  assert.throws(()=>check({...r,schema:"qos-charter-receipt/1"}),/Legacy journal/);
  console.log("PASS exact signed opening intent; rejects altered context, roll, opener, valid unrelated signed term and legacy elevation");
  const {readCharterOpeningReceipt}=await import("../src/charter-rhogov.js");
  const chainBlock="aa".repeat(32);
  const observe=async(candidate)=>{
    globalThis.fetch=async(u,o)=>{
      const path=new URL(u).pathname;
      if(path==="/api/blocks/0/0")return Response.json([{blockNumber:0,blockHash:genesis}]);
      if(path==="/api/status")return Response.json({shardId:"/root",networkId:"test",latestBlockNumber:10});
      if(path==="/api/v1/shards")return Response.json({primaryShard:"/root",shards:[{shardId:"/root",genesisHash:genesis}]});
      if(path.startsWith("/api/v1/deploy-settlement/"))return Response.json({deployId:candidate.sig,
        finalized:true,settlementConfirmed:true,stage:"finalizedSuccess",blockHash:chainBlock});
      if(path.startsWith("/api/v1/deploy-status/"))return Response.json({ProcessedWithSuccess:{
        block:{blockHash:chainBlock,blockNumber:10},
        deployResult:[{ExprTuple:{data:["opened",charterProposalId(charter.charterHash),gid,wallet]}}]}});
      if(path==="/api/explore-deploy-by-block-hash"){
        const body=JSON.parse(o.body);assert.equal(body.blockHash,chainBlock);assert.equal(body.usePreStateHash,false);
        const data=body.term.includes('"groupOf"')?{members:{[wallet]:{role:"admin"}},admins:{[wallet]:true}}:
          {gid,title:plan.title,by:wallet,status:"open",mode:"approval",options:plan.options,
            voters:{[wallet]:true},guests:{},rollLog:[],ballots:{},results:{}};
        return Response.json({block:{blockHash:chainBlock},expr:[data]});
      }
      throw Error(path);
    };
    return readCharterOpeningReceipt(url,target.groupUri,target.issueUri,charter,candidate);
  };
  const bound=await observe(r);
  assert.equal(bound.signedTermEvidence,"signature-and-exact-term");assert.equal(bound.status,"pending");
  await assert.rejects(observe(forged),/term mismatch/);
  await assert.rejects(observe({...r,networkId:"other"}),/identity mismatch/);
  assert.equal((await observe({...r,schema:"qos-charter-receipt/1"})).signedTermEvidence,"unverified");
  console.log("PASS receipt reader refuses a forged matching node tuple for an unrelated signed term");

} finally {globalThis.fetch=originalFetch;}
