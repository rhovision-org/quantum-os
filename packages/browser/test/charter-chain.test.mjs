// #291: shared content-addressed RhoGov Issue/4 handoff contract, no network.
import { strict as assert } from "node:assert";
import { readFileSync } from "node:fs";
import { opening } from "../src/charter-policy.js";
import { charterProposalId, charterIssueTitle, parseCharterIssueTitle,
         revAddressFromPublicKey, signCharterAuthorization,
         verifyCharterAuthorizations, inspectCharterIssue, canonicalJson
       } from "../src/charter-chain.js";
import { submitCharter, readCharterStatus, readCharterStatusByHash, readCharterIssue, submitLegacyLoopbackFixture, decodeRhoExpr, readCharterOpeningReceipt } from "../src/charter-rhogov.js";
import { revAddressOf } from "../../../scripts/qos-cli/rholang-client.mjs";
import { sha256 } from "@noble/hashes/sha2.js";
const fixture=JSON.parse(readFileSync(new URL("../../../contract/success-charter-1-vector.json",import.meta.url),"utf8"));
const KEY = "01".repeat(32); // public disposable fixture only
const input = fixture.content;
const anchor = input.proposer;
const bytes = [...sha256(new TextEncoder().encode(canonicalJson(input)))];
const hash = bytes.map((n)=>n.toString(16).padStart(2,"0")).join("");
assert.equal(hash, fixture.charterHash);
const sig = signCharterAuthorization(hash,anchor,KEY);
const charter={...input,charterHash:hash,signatures:[sig]};
const pub=sig.split(":")[2];
assert.equal(revAddressFromPublicKey(pub),revAddressOf(KEY));
const members=[{anchor,revAddr:revAddressOf(KEY),role:"admin"}];
assert.deepEqual(verifyCharterAuthorizations(charter,members),{valid:true,approvals:1,adminApprovals:1});
assert.equal(charterProposalId(hash),fixture.proposalId);
const title=charterIssueTitle(charter);
assert(title.startsWith("qos/success-charter/1:"));
assert.deepEqual(parseCharterIssueTitle(title),charter);
const unsupportedPolicy = { ...charter, charterRule: { id: "simple-majority", version: 1, settings: {} } };
assert.throws(() => charterIssueTitle(unsupportedPolicy), /explicit charterRule requires a versioned charter reference/);
assert.throws(() => opening(unsupportedPolicy, [members[0].revAddr]), /explicit charterRule requires a versioned charter reference/);
const plan = opening(charter, [members[0].revAddr]);
const stored={gid:input.group.id,title:plan.title,mode:"approval",options:plan.options,
  voters:{[members[0].revAddr]:true}, guests:{}, status:"open",ballots:{},results:{}};
const good=await inspectCharterIssue(stored,charter);
assert.equal(good.status,"pending");
assert.equal(good.proposalId,fixture.proposalId);
assert.equal(good.storedHash,hash);
assert.equal((await inspectCharterIssue({...stored,status:"closed"},charter)).status,"pending",
             "closed+opener claimed results are not independently verified tally");
for (const wrong of [{...stored,title:plan.title+"x"},
                      {...stored,options:["approve"]}, {...stored,gid:"wrong"}]) {
  await assert.rejects(inspectCharterIssue(wrong,charter));
}
assert.throws(()=>verifyCharterAuthorizations({...charter,signatures:["not-a-signature"]},members));
assert.throws(()=>verifyCharterAuthorizations({...charter,signatures:[sig,sig]},members));
assert.throws(()=>verifyCharterAuthorizations(charter,[{...members[0],revAddr:"wrong"}]));
assert.throws(()=>verifyCharterAuthorizations(charter,[{...members[0],role:"member"}]));
const tampered={...charter,objectives:[{...charter.objectives[0],title:"tampered"}]};
assert.throws(()=>charterIssueTitle(tampered), /CHAIN_CONTENT_HASH_MISMATCH/);
assert.throws(()=>charterIssueTitle({...charter,group:{...charter.group,cap:"cap:room:abcdef"}}));
assert.equal(decodeRhoExpr({ExprMap:{data:[[{ExprString:{data:"gid"}},{ExprString:{data:input.group.id}}]]}}).gid,input.group.id);
assert.equal(decodeRhoExpr({ExprTuple:{data:[{ExprString:{data:"opened"}},{ExprString:{data:fixture.proposalId}}]}})[0],"opened");
// Zero network calls made in this test. No status claim from a nonexistent chain.
console.log("PASS: charter-chain #291 signer, canonical payload, maps, collision/tamper/authorization");


// Regression: TOFU attribution must never be promoted to a signature.
const trustBoundary = await import("../src/charter-chain.js");
assert.equal(trustBoundary.CHARTER_AUTHORIZATION_TRUST.walletSignature, "secp256k1-wallet-verified");
assert.equal(trustBoundary.CHARTER_AUTHORIZATION_TRUST.dyncapAttribution, "hash-only-tofu-unverified");
assert.equal(trustBoundary.CHARTER_AUTHORIZATION_TRUST.pollRatification, "not-independently-verified");

// Mock only the transport: prove absence cannot be assembled from different
// snapshots or inferred from an explicit Nil without the contract index.
const originalFetch = globalThis.fetch;
const fakeNode = "http://127.0.0.1:40403";
const fakeUri = "rho:id:fixture";
await assert.rejects(submitCharter(fakeNode, fakeUri, charter, () => assert.fail("V1 write")), /read-only/);
await assert.rejects(submitLegacyLoopbackFixture("https://example.invalid", fakeUri, charter, () => assert.fail("nonlocal write")), /loopback/);
const blockA = "a".repeat(64), blockB = "b".repeat(64);
const calls = [];
let mode = "moving";
try {
  globalThis.fetch = async (url, opts) => {
    const path = new URL(url).pathname;
    if (path === "/api/blocks/1") {
      const blockHash = calls.some(c => c.path === "/api/blocks/1") ? blockB : blockA;
      calls.push({path});
      return Response.json(mode === "unpinned" ? [] : [{blockHash, blockNumber: 10}]);
    }
    const body = JSON.parse(opts.body);
    const term = typeof body === "string" ? body : body.term;
    const blockHash = body.blockHash;
    calls.push({path, blockHash, term});
    const index = term.includes('"issues"');
    if (!index) return Response.json({block:{blockHash},expr: mode === "nil" ? ["Nil"] : []});
    return Response.json({block:{blockHash},expr: [mode === "nil" ? [fixture.proposalId] : []]});
  };
  const absent = await readCharterIssue(fakeNode, fakeUri, hash);
  assert.equal(absent.raw, null);
  assert.equal(calls.filter(c=>c.path === "/api/blocks/1").length, 1, "one block selected for absence proof");
  assert.deepEqual(calls.filter(c=>c.term).map(c=>c.blockHash), [blockA, blockA]);
  calls.length = 0; mode = "nil";
  await assert.rejects(readCharterIssue(fakeNode, fakeUri, hash), /indexed/);
  calls.length = 0; mode = "unpinned";
  await assert.rejects(readCharterIssue(fakeNode, fakeUri, hash), /snapshot|block/i);
} finally { globalThis.fetch = originalFetch; }
console.log("PASS: same-block absence proof, explicit Nil index check, unpinned refusal");
// Preview binds public configuration, not the deploy private key. Refuse any
// change in destination, signer or fee before the charged callback.
const cfgFixture = {url:fakeNode,shard:"/root",phloLimit:500000,phloPrice:1,key:"private-fixture"};
const refsFixture = {group:"rho:id:groupfixture",issue:fakeUri};
const walletFixture = members[0].revAddr;
const preview = trustBoundary.charterPreviewTarget(cfgFixture,refsFixture,walletFixture);
assert(Object.isFrozen(preview));
assert(!JSON.stringify(preview).includes(cfgFixture.key));
assert.doesNotThrow(()=>trustBoundary.assertCharterPreviewTarget(preview,
  trustBoundary.charterPreviewTarget({...cfgFixture,resultNonce:2},refsFixture,walletFixture)));
for (const [cfgNow,refsNow,walletNow] of [
  [{...cfgFixture,url:"https://example.invalid"},refsFixture,walletFixture],
  [{...cfgFixture,shard:"/other"},refsFixture,walletFixture],
  [{...cfgFixture,phloLimit:500001},refsFixture,walletFixture],
  [{...cfgFixture,phloPrice:2},refsFixture,walletFixture],
  [cfgFixture,{...refsFixture,group:"rho:id:othergroup"},walletFixture],
  [cfgFixture,{...refsFixture,issue:"rho:id:otherissue"},walletFixture],
  [cfgFixture,refsFixture,"other-wallet"],
]) {
  assert.throws(()=>trustBoundary.assertCharterPreviewTarget(preview,
    trustBoundary.charterPreviewTarget(cfgNow,refsNow,walletNow)),/changed since preview/);
}
assert.throws(()=>trustBoundary.charterPreviewTarget(cfgFixture,{},walletFixture),/missing/);
console.log("PASS: preview destination, wallet, shard and fee binding; no secret retained");


// Correctly rehashed and wallet-authorized content must still respect privacy.
const negative=JSON.parse(readFileSync(new URL("../../../contract/success-charter-1-negative-vector.json",import.meta.url),"utf8"));
function reauthorized(content) {
  const h=[...sha256(new TextEncoder().encode(canonicalJson(content)))].map(x=>x.toString(16).padStart(2,"0")).join("");
  return {...content,charterHash:h,signatures:[signCharterAuthorization(h,anchor,KEY)]};
}
const invalid=[tampered,...negative.cases.map(c=>reauthorized({...input,objectives:[{...input.objectives[0],[c.field]:c.value}]})),reauthorized({...input,members:input.members.map((m,i)=>i===0?{...m,signature:"synthetic-claim"}:m)})];
let reads=0,writes=0;
try {
  globalThis.fetch=async()=>{reads++;throw Error("unexpected network");};
  for(const bad of invalid) {
    assert.throws(()=>charterIssueTitle(bad),/MISMATCH|forbidden|signature/);
    await assert.rejects(submitLegacyLoopbackFixture(fakeNode,fakeUri,bad,async()=>{writes++;}),/MISMATCH|forbidden|signature/);
  }
  assert.equal(reads,0);assert.equal(writes,0);
  globalThis.fetch=async(url,opts)=>{
    const path=new URL(url).pathname;
    if(path==="/api/blocks/1") {reads++;return Response.json([{blockHash:reads===1?blockA:blockB,blockNumber:10}]);}
    assert.equal(JSON.parse(opts.body).blockHash,blockA);
    return Response.json({block:{blockHash:blockA},expr:[stored]});
  };
  const observation=await readCharterStatusByHash(fakeNode,fakeUri,hash,input.group.id);
  assert.equal(observation.status,"pending");assert.equal(observation.observedBlockHash,blockA);assert.equal(reads,1);
} finally {globalThis.fetch=originalFetch;}
console.log("PASS: shared private-field vectors, member signature and stale hash refused before network; single-observation status");

// An unchanged admin cannot sign on behalf of a changed electorate.
const rollPreview = { groupUri: fakeUri, wallet: members[0].revAddr, voters: plan.voters };
let attempts = 0;
try {
  globalThis.fetch = async (url, opts) => {
    if (url.endsWith("/api/blocks/1")) return Response.json([{blockHash:blockA,blockNumber:10}]);
    const {term} = JSON.parse(opts.body);
    if (term.includes('"groupOf"')) return Response.json({block:{blockHash:blockA},expr:[{
      members:{...stored.voters, newMember:true},admins:stored.voters
    }]});
    return Response.json({block:{blockHash:blockA},expr:term.includes('"issues"') ? [[]] : []});
  };
  await assert.rejects(submitLegacyLoopbackFixture(fakeNode,fakeUri,charter,async()=>{ attempts++; },rollPreview),
    /electorate or admin changed/);
  assert.equal(attempts,0);
} finally {globalThis.fetch=originalFetch;}
import * as policyModule from "../src/charter-policy.js";
import {checkPolicy} from "../../../contract/check-charter-policy.mjs";
checkPolicy(policyModule, charter);

// Receipt-bound opening evidence is distinct from latest-tip observation.
const genesis = "1".repeat(64), deploySig = "ab".repeat(70);
const receipt = {sig:deploySig,genesis,blockHash:blockA};
const opener = members[0].revAddr;
let receiptMode = "opened", submittedOnce = 0, genesisReads = 0, opened = true;
const receiptCalls = [];
const receiptRead = () => readCharterOpeningReceipt(fakeNode,refsFixture.group,fakeUri,charter,receipt);
try {
  globalThis.fetch = async (url,opts) => {
    const path=new URL(url).pathname;
    receiptCalls.push(path);
    if(path==="/api/blocks/0/0") {
      genesisReads++;
      return Response.json([{blockNumber:0,blockHash:receiptMode==="wrongGenesis"||
        (receiptMode==="changedGenesis"&&genesisReads>1)?blockB:genesis}]);
    }
    if(path==="/api/blocks/1")return Response.json([{blockHash:blockA,blockNumber:10}]);
    if(path.startsWith("/api/v1/deploy-settlement/")){
      if(receiptMode==="unsupported")return new Response("",{status:404});
      return Response.json({deployId:receiptMode==="wrongSig"?"other":deploySig,
        finalized:receiptMode!=="unfinalized",settlementConfirmed:receiptMode!=="unconfirmed",
        stage:receiptMode==="unfinalized"?"includedUnfinalized":"finalizedSuccess",
        blockHash:receiptMode==="wrongSettlementBlock"?blockB:blockA});
    }
    if(path.startsWith("/api/v1/deploy-status/")){
      const a=["opened",fixture.proposalId,input.group.id,opener];
      if(receiptMode==="wrongId")a[1]="other";
      if(receiptMode==="wrongGroup")a[2]="other";
      if(receiptMode==="wrongOpener")a[3]="other";
      const answers=receiptMode==="already"?[["already",fixture.proposalId]]:
        receiptMode==="empty"?[]:receiptMode==="doubleResult"?[a,a]:[a];
      return Response.json({ProcessedWithSuccess:{block:{blockHash:receiptMode==="wrongExecutionBlock"?blockB:blockA,blockNumber:10},
        deployResult:answers.map(data=>({ExprTuple:{data}}))}});
    }
    if(path==="/api/explore-deploy-by-block-hash"){
      const {term,blockHash,usePreStateHash}=JSON.parse(opts.body);
      assert.equal(blockHash,blockA);assert.equal(usePreStateHash,false);
      const group=term.includes('"groupOf"'), index=term.includes('"issues"');
      const groupMembers=receiptMode==="changedRoll"?{[opener]:{role:"admin"},late:{role:"member"}}:{[opener]:{role:"admin"}};
      const state=group?{members:groupMembers,admins:receiptMode==="noAdmin"?{}:{[opener]:true}}:
        index?(opened?[fixture.proposalId]:[]):opened?{...stored,by:opener,
          voters:receiptMode==="falseVoter"?{[opener]:false}:stored.voters}:null;
      return Response.json({block:receiptMode==="missingBlock"?{}:{blockHash:receiptMode==="wrongReadBlock"?blockB:blockA},
        expr:receiptMode==="doubleRead"?[state,state]:[state]});
    }
    throw Error("unexpected path "+path);
  };
  const result=await receiptRead();
  assert.equal(result.status,"pending");
  assert.equal(result.openingEvidence,"reported-opened");
  assert.deepEqual(result.openingReceipt,receipt);
  assert(Object.isFrozen(result.openingReceipt));
  assert(!receiptCalls.includes("/api/blocks/1"));
  receiptMode="already";
  assert.equal((await receiptRead()).openingEvidence,"already");
  for(const bad of ["wrongGenesis","changedGenesis","wrongSig","unfinalized","unconfirmed","wrongSettlementBlock",
    "wrongExecutionBlock","wrongId","wrongGroup","wrongOpener","empty","doubleResult","missingBlock","wrongReadBlock",
    "doubleRead","changedRoll","falseVoter","noAdmin","unsupported"]){
    receiptMode=bad;genesisReads=0;
    await assert.rejects(receiptRead(),undefined,bad);
    console.log("PASS refused receipt",bad);
  }
  receiptMode="missingBlock";
  await assert.rejects(readCharterIssue(fakeNode,fakeUri,hash),/response block/);
  receiptMode="opened";opened=false;
  const bound=await submitLegacyLoopbackFixture(fakeNode,fakeUri,charter,async()=>{
    submittedOnce++;opened=true;return {ok:true,sig:deploySig};
  },{groupUri:refsFixture.group,wallet:opener,voters:plan.voters});
  assert.equal(bound.openingEvidence,"reported-opened");
  assert.equal(bound.status,"pending");
  assert.equal(submittedOnce,1);
  const existing=await submitLegacyLoopbackFixture(fakeNode,fakeUri,charter,async()=>assert.fail("repeat submitted"));
  assert.equal(existing.openingEvidence,"unverified");assert.equal(existing.submitted,false);
  receiptMode="unsupported";opened=false;
  const legacy=await submitLegacyLoopbackFixture(fakeNode,fakeUri,charter,async()=>{
    submittedOnce++;opened=true;return {ok:true,sig:deploySig};
  },{groupUri:refsFixture.group,wallet:opener,voters:plan.voters});
  assert.equal(legacy.status,"pending");assert.equal(legacy.openingEvidence,"unverified");
  assert.equal(legacy.openingReceipt,undefined);assert.match(legacy.receiptReason,/404/);
  assert.equal(submittedOnce,2);
  console.log("PASS receipt-bound handoff, read-only idempotency, legacy observation explicitly unverified");
} finally {globalThis.fetch=originalFetch;}
