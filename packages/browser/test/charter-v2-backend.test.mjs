import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";
import { blake2b } from "@noble/hashes/blake2.js";

const bundle = await build({
  stdin: {
    contents: [
      'export * from "./src/charter-v2-consumer.ts";',
      'export * from "./src/charter-rhogov.js";',
      'export { readStoredCharterStatus } from "./src/charter-stored-status.js";',
      'export { charterOpeningPlan } from "./src/charter-opening-plan.js";',
      'export { projectLegacySuccessCharterBody } from "./src/success-charter.js";',
      'export { charterProposalId, revAddressFromPublicKey, signCharterAuthorization } from "./src/charter-chain.js";',
      'export { submitDurableCharter, savedCharterReceipt } from "./src/charter-deploy.js";',
      'export { archiveCharter, resolveCharter } from "./src/charter-policy.js";',
      'export { openIssueProgram } from "./src/rgov-core.js";',
    ].join("\n"),
    resolveDir: fileURLToPath(new URL("../", import.meta.url)), loader: "ts",
  }, bundle: true, write: false, format: "esm", platform: "node",
});
const m = await import("data:text/javascript;base64," + Buffer.from(bundle.outputFiles[0].text).toString("base64"));
const { content: legacy } = JSON.parse(readFileSync(new URL("../../../contract/success-charter-1-vector.json",import.meta.url), "utf8"));
const rule = { id: "majority-with-quorum", version: 1, settings: { quorum: { numerator: 1, denominator: 4 } } };
const { content, charterHash } = m.buildQosCharterV2(legacy, rule);
const key = "01".repeat(32);
const signature = m.signCharterAuthorization(charterHash, legacy.proposer, key);
const wallet = m.revAddressFromPublicKey(signature.split(":")[2]);
const charter = { ...content, charterHash, signatures:[signature] };
const preview = { groupUri:"rho:id:group", wallet, voters:[wallet],
  projectLegacy:m.projectLegacySuccessCharterBody,
  trustedMembers:[{anchor:legacy.proposer,revAddr:wallet,role:"admin"}] };
const plan = m.charterOpeningPlan(charter, preview.voters, preview.projectLegacy);
const pid = m.charterProposalId(charterHash);
const gid = charter.group.id, url = "https://fixture.invalid", issueUri = "rho:id:issue";
const genesis = "aa".repeat(32), preBlock = "ab".repeat(32);
const target = { nodeUrl:url, groupUri:preview.groupUri, issueUri,wallet,phloLimit:1000000,phloPrice:1 };
const identity = { nodeUrl:url,networkId:"test",shardId:"/root",genesis };
const cfg = { url,key,phloLimit:target.phloLimit,phloPrice:target.phloPrice };
const term = m.openIssueProgram(issueUri,pid,gid,plan.title,plan.mode,plan.options,plan.voters);
const bounds = new Map();
const storage = { getItem:k=>bounds.get(k)??null,setItem:(k,v)=>bounds.set(k,v) };
const locks = { request:async (_key, f)=>f() };
const vint = n => { let v=BigInt(n),a=[];do{const b=Number(v&127n);v>>=7n;a.push(b|(v?128:0));}while(v);return Buffer.from(a); };
const cat=(...a)=>Buffer.concat(a);
const field=(n,v)=>{const b=Buffer.from(v);return cat(vint(n*8+2),vint(b.length),b);};
const int=(n,v)=>cat(vint(n*8),vint(v));
const rawBlock = r => {
  const d=r.data;
  const deploy=cat(field(1,Buffer.from(r.deployer,"hex")),field(2,d.term),int(3,d.timestamp),
    field(4,Buffer.from(r.sig,"hex")),field(5,"secp256k1"),int(7,d.phloPrice),
    int(8,d.phloLimit),int(10,d.validAfterBlockNumber),field(11,d.shardId));
  const body=cat(int(1,1),field(2,d.shardId),field(3,Buffer.alloc(32)),int(4,10),
    field(7,Buffer.alloc(32,1)),field(8,Buffer.alloc(32,2)),field(14,field(1,field(1,deploy))));
  return {blockHash:Buffer.from(blake2b(body,{dkLen:32})).toString("hex"),encoded:body.toString("hex")};
};
const issue = {gid,title:plan.title,by:wallet,status:"open",mode:plan.mode,options:plan.options,
  voters:{[wallet]:true},guests:{},ballots:{},results:{}};
let record = null, known = null, raw = null, sends=0, callbacks=0, reads=0, admin = true;
let statusReadUncertain=false, unpinnedAudit=false;
let standingRow=null, standingCalls=0, standingBlock=null, driftAfterStanding=false, nodeGenesis=genesis, statusTip=null;
const prior = globalThis.fetch;
globalThis.fetch = async (u,o={})=>{
  const req = new URL(u);
  assert.equal(req.origin,url);
  const path=req.pathname;
  if(path==="/api/deploy") {
    assert.equal(o.method,"POST");
    assert.equal(++sends,1);
    known=m.savedCharterReceipt(gid,charterHash,storage);
    assert.ok(known);
    assert.deepEqual(m.resolveCharter(known.locator,storage),charter);
    const body=JSON.parse(o.body);
    assert.deepEqual(body.data,known.data);
    assert.equal(body.signature,known.sig);
    raw=rawBlock(known);
    record={...issue};
    return Response.json("Success!\nDeployId is: "+known.sig);
  }
  reads++;
  const top = statusTip??raw?.blockHash??preBlock;
  if(path==="/api/blocks/0/0")return Response.json([{blockNumber:0,blockHash:nodeGenesis}]);
  if(path==="/api/blocks/1")return Response.json(unpinnedAudit?[]:[{blockNumber:10,blockHash:top}]);
  if(path==="/api/explore-deploy" && unpinnedAudit) return Response.json({expr:[record]});
  if(path==="/api/status")return Response.json({acceptsDeploys:true,shardId:"/root",networkId:"test",latestBlockNumber:10});
  if(path==="/api/v1/shards")return Response.json({primaryShard:"/root",shards:[{shardId:"/root",genesisHash:nodeGenesis}]});
  if(path.startsWith("/api/v1/deploy-settlement/")) {
    assert.ok(path.endsWith(known.sig));
    if(statusReadUncertain)return new Response("",{status:404});
    return Response.json({deployId:known.sig,finalized:true,settlementConfirmed:true,stage:"finalizedSuccess",
      blockHash:raw.blockHash});
  }
  if(path==="/api/v1/block/"+(raw?.blockHash??top)+"/raw")return Response.json(raw);
  if(path.startsWith("/api/v1/deploy-status/"))return Response.json({ProcessedWithSuccess:{
    block:{blockHash:raw.blockHash,blockNumber:10},
    deployResult:[{ExprTuple:{data:["opened",pid,gid,wallet]}}]}});
  if(path==="/api/explore-deploy-by-block-hash"){
    assert.equal(o.method,"POST");
    const q=JSON.parse(o.body);
    assert.ok(q.blockHash===top || (statusTip!==null && q.blockHash===raw?.blockHash));
    assert.equal(q.usePreStateHash,false);
    if(q.term.includes("rho:gov:resolveWeights")){
      assert.equal(q.blockHash,top);
      standingCalls++;
      for(const proc of ["rho:gov:trustLevels","rho:gov:censure","rho:gov:resolveWeights","rho:gov:tally"]) assert.ok(q.term.includes(proc));
      for(const verb of ["ratingsOf","adminsOf","censuresOf","delegationsOf","ballotsOf","modeOf"]) assert.ok(q.term.includes('"'+verb+'"'));
      assert.ok(q.term.includes(pid)); assert.ok(q.term.includes(gid)); assert.ok(q.term.includes(issueUri)); assert.ok(q.term.includes(preview.groupUri));
      assert.ok(!q.term.includes('"self"')); assert.ok(!q.term.includes("deployerId"));
      if(driftAfterStanding) nodeGenesis="6".repeat(64);
      return Response.json({block:{blockHash:standingBlock??top},expr:standingRow?[standingRow]:[]});
    }
    const observedRecord=statusTip!==null && q.blockHash===raw?.blockHash ? issue : record;
    const value=q.term.includes('"groupOf"')?{members:{[wallet]:true},admins:admin?{[wallet]:true}:{}}:
      q.term.includes('"issues"')?(observedRecord?[pid]:[]):observedRecord;
    return Response.json({block:{blockHash:q.blockHash},expr:[value]});
  }
  assert.fail("Unexpected mock request "+path);
};
const call = (p=preview, send) => m.submitCharter(url,issueUri,charter,send??(async(actual,g)=>{
  callbacks++;
  assert.equal(actual,term); assert.equal(g,genesis);
  m.archiveCharter(charter,plan.locator,storage);
  return m.submitDurableCharter(cfg,actual,target,identity,gid,charterHash,plan.locator,()=>{},storage,locks);
}),p);
try {
  await assert.rejects(call({...preview,projectLegacy:undefined}),/projector/);
  await assert.rejects(call({...preview,projectLegacy:async x=>x}),/JSON data/);
  await assert.rejects(call({...preview,trustedMembers:[]}),/independent/);
  await assert.rejects(call({...preview,trustedMembers:[{...preview.trustedMembers[0],role:"member"}]}),/admin/);
  assert.deepEqual([reads,sends,callbacks],[0,0,0]);

  const result=await call();
  assert.deepEqual([sends,callbacks],[1,1]);
  assert.equal(result.status,"pending");
  assert.equal(result.ruleVerified,true);
  assert.equal(result.rollHistory,"not-reported");
  assert.equal(result.openingEvidence,"unverified");
  assert.equal(result.nodeOpeningEvidence,"reported-opened");
  assert.equal(result.signedTermEvidence,"signature-and-exact-term");
  assert.equal(result.inclusionEvidence,"hash-bound-deploy-inclusion");
  assert.deepEqual(result.rule,rule);
  assert.equal(result.openingReceipt.sig,known.sig);

  const observed=await call();
  assert.equal(observed.submitted,false);
  assert.equal(observed.status,"pending");
  assert.equal(observed.ruleVerified,false);
  assert.deepEqual([sends,callbacks],[1,1]);
  const read = receipt => m.readCharterOpeningReceipt(url,preview.groupUri,issueUri,charter,receipt,preview);
  // Separate browser startup: no in-memory draft, restore only serial persisted bytes.
  const restoredBacking = new Map(JSON.parse(JSON.stringify([...bounds])));
  const restoredStorage = {getItem:k=>restoredBacking.get(k)??null,setItem:k=>assert.fail("unexpected recovery write "+k)};
  const receiptRestored = m.savedCharterReceipt(gid,charterHash,restoredStorage);
  assert.equal(receiptRestored.sig,known.sig);
  assert.equal(receiptRestored.locator,plan.locator);
  const restored = m.resolveCharter(receiptRestored.locator,restoredStorage);
  assert.notEqual(restored,charter);
  assert.deepEqual(restored,charter);
  assert.equal(m.charterOpeningPlan(restored,[wallet],preview.projectLegacy).title,plan.title);
  const recovered = await m.readCharterOpeningReceipt(receiptRestored.nodeUrl,receiptRestored.groupUri,receiptRestored.issueUri,restored,receiptRestored,preview);
  assert.equal(recovered.openingReceipt.sig,known.sig);
  assert.equal(recovered.signedTermEvidence,"signature-and-exact-term");
  assert.equal(recovered.ruleVerified,true);
  assert.equal(recovered.status,"pending");
  assert.equal(recovered.rollHistory,"not-reported");
  const beforeMissingContext=reads;
  await assert.rejects(m.readCharterOpeningReceipt(receiptRestored.nodeUrl,receiptRestored.groupUri,receiptRestored.issueUri,restored,receiptRestored),/projector and independent trusted membership/);
  assert.equal(reads,beforeMissingContext);
  const rawCopy=restoredBacking.get(plan.locator);
  restoredBacking.delete(plan.locator);
  assert.throws(()=>m.resolveCharter(plan.locator,restoredStorage),/unavailable/);
  const hashOnly=await m.readCharterStatusByHash(url,issueUri,charterHash,gid);
  assert.equal(hashOnly.ruleVerified,false);
  assert.equal(hashOnly.status,"pending");
  restoredBacking.set(plan.locator,rawCopy+" ");
  assert.throws(()=>m.resolveCharter(plan.locator,restoredStorage),/archive hash mismatch/);
  assert.deepEqual([sends,callbacks],[1,1]);
  console.log("PASS disk-only simulated reload: archive present before deploy, original receipt and exact rule/title restore, no POST during recovery, no context fail-before-read, missing archive reference-only, corrupt archive refused");
  record={...issue,rollLog:[]};
  const withHistory=await read(known);
  assert.equal(withHistory.openingEvidence,"reported-opened");
  assert.equal(withHistory.status,"pending");
  await assert.rejects(read({...known,schema:"qos-charter-receipt/1"}),/receipt\/2/);
  admin=false; await assert.rejects(read(known),/admin/); admin=true;
  record={...issue,voters:{[wallet]:false}};
  await assert.rejects(call(),/CHAIN_V2_REFERENCE_MISMATCH/);
  record={...issue,id:"unexpected"};
  await assert.rejects(call(),/CHAIN_V2_REFERENCE_MISMATCH/);
  record={...issue,title:issue.title+"changed"};
  await assert.rejects(call(),/CHAIN_V2_REFERENCE_MISMATCH/);
  record={...issue,rollLog:[{ballotsBefore:0}]};
  await assert.rejects(read(known), error =>
    error.message === "CHAIN_V2_REFERENCE_MISMATCH" && /not a v2 charter reference/.test(error.cause?.message));
  record={...issue};
  statusReadUncertain=true;
  await assert.rejects(read(known),/404/);
  statusReadUncertain=false;
  assert.equal((await read(known)).status,"pending");
  assert.deepEqual([sends,callbacks],[1,1]);

  record=null;
  // Closed-vote diagnostic is separate from the historical opening receipt.
  const audit = (readNativeTally, opts=preview) => m.readCharterClosedVoteAuditV2(url,preview.groupUri,issueUri,charter,
    {...opts,readNativeTally});
  let nativeCalls=0;
  const supply=scope=>{
    nativeCalls++;
    assert.ok(Object.isFrozen(scope));
    assert.deepEqual(scope,{nodeUrl:url,groupUri:preview.groupUri,issueUri,groupId:gid,
      proposalId:pid,observedBlockHash:raw.blockHash});
    return {...scope,mode:plan.mode,ballots:{[wallet]:["approve"]},weights:{[wallet]:1},winner:"approve"};
  };
  record={...issue};
  assert.equal((await audit(supply)).voteAudit.reason,"issue-not-closed");
  assert.equal(nativeCalls,0);
  record={...issue,status:"closed",ballots:{[wallet]:["approve"]}};
  unpinnedAudit=true;
  assert.equal((await audit(supply)).voteAudit.reason,"closed-snapshot-unpinned");
  unpinnedAudit=false;
  assert.equal(nativeCalls,0);
  const beforeNoContext=reads;
  await assert.rejects(audit(supply,{...preview,trustedMembers:[]}),/independent/);
  assert.equal(reads,beforeNoContext);
  const noSupplier=await audit(undefined);
  assert.equal(noSupplier.voteAudit.reason,"matched-native-tally-unavailable");
  assert.equal(noSupplier.ruleVerified,true);
  assert.equal(nativeCalls,0);
  const diagnostic=await audit(supply);
  assert.equal(diagnostic.status,"pending");
  assert.equal(diagnostic.voteAudit.finding,"majority");
  assert.equal(diagnostic.voteAudit.observedBlockHash,raw.blockHash);
  assert.equal(diagnostic.rollHistory,"not-reported");
  assert.equal(nativeCalls,1);
  await assert.rejects(audit(scope=>({...supply(scope),observedBlockHash:"5".repeat(64)})),/snapshot mismatch/);
  assert.equal(nativeCalls,2);
  assert.deepEqual([sends,callbacks],[1,1]);
  record=null;
  console.log("PASS separate read-only closed V2 native audit: same pinned contexts, optional supplier and no resend");
  // Exercise the production-shaped read-only supplier with the same fixture.
  const receiptBound = (receipt=known) =>
    m.readReceiptBoundCharterClosedVoteAuditV2(url,preview.groupUri,issueUri,charter,receipt,preview);
  record={...issue,status:"closed",ballots:{[wallet]:["approve"]},results:{[wallet]:"reject"}};
  standingRow={mode:plan.mode,ballots:record.ballots,weights:{[wallet]:1},winner:"approve",
    admins:[wallet],ratings:[],censures:[],delegations:{}};
  const auditFromNative=await receiptBound();
  assert.equal(auditFromNative.status,"pending");
  assert.equal(auditFromNative.voteAudit.finding,"majority");
  assert.deepEqual(auditFromNative.nativeStandingEvidence,{source:"rho:gov-current-standing",
    observedBlockHash:raw.blockHash,genesis,networkId:"test",shardId:"/root",
    weightTiming:"observed-post-state-not-close-time",finality:"unverified"});
  assert.equal(standingCalls,1);
  await assert.rejects(receiptBound({...known,schema:"qos-charter-receipt/1"}),/original signed receipt/);
  await assert.rejects(receiptBound({...known,issueUri:"rho:id:another"}),/Signed charter context mismatch/);
  assert.equal(standingCalls,1);
  nodeGenesis="5".repeat(64);
  await assert.rejects(receiptBound(),/Native standing chain identity does not match signed receipt/);
  nodeGenesis=genesis;
  assert.equal(standingCalls,1);
  driftAfterStanding=true;
  await assert.rejects(receiptBound(),/Native standing chain identity does not match signed receipt/);
  driftAfterStanding=false; nodeGenesis=genesis;
  standingBlock="4".repeat(64);
  await assert.rejects(receiptBound(),/response block does not match requested snapshot/);
  standingBlock=null;
  standingRow={...standingRow,delegations:{outside:wallet}};
  const outsider=await receiptBound();
  assert.equal(outsider.voteAudit.reason,"matched-native-tally-unavailable");
  assert.equal(outsider.nativeStandingEvidence,undefined);
  standingRow={...standingRow,delegations:{},ratings:[["outside",wallet,1]]};
  const outOfScopeTrust=await receiptBound();
  assert.equal(outOfScopeTrust.voteAudit.finding,"unverified");
  assert.equal(outOfScopeTrust.nativeStandingEvidence,undefined);
  standingRow={...standingRow,ratings:[],weights:{outside:1}};
  assert.equal((await receiptBound()).voteAudit.finding,"unverified");
  standingRow=null;
  assert.equal((await receiptBound()).voteAudit.reason,"matched-native-tally-unavailable");
  assert.deepEqual([sends,callbacks],[1,1]);
  console.log("PASS mock native reader: authentic receipt, immutable block and chain scope, on-chain native term only, stale/foreign inputs refused, no close or finality proof");
  record=null;
  // The app's stored-status path must preserve the original opening block
  // and report the current closed-block diagnostic in a separate namespace.
  statusTip="7".repeat(64);
  record={...issue,status:"closed",ballots:{[wallet]:["approve"]}};
  standingRow={mode:plan.mode,ballots:record.ballots,weights:{[wallet]:1},winner:"approve",
    admins:[wallet],ratings:[],censures:[],delegations:{}};
  const statusOptions={groupId:gid,charterHash,fallbackNodeUrl:"https://must-not-contact.invalid",
    fallbackIssueUri:"rho:id:other",projectLegacy:preview.projectLegacy,trustedMembers:preview.trustedMembers,storage};
  const answer=await m.readStoredCharterStatus(statusOptions);
  assert.equal(answer.status,"pending");
  assert.equal(answer.statusSource,"stored-receipt");
  assert.equal(answer.openingReceipt.blockHash,raw.blockHash);
  assert.equal(answer.signedTermEvidence,"signature-and-exact-term");
  assert.equal(answer.currentVoteAudit.status,"pending");
  assert.equal(answer.currentVoteAudit.finding,"majority");
  assert.equal(answer.currentVoteAudit.nativeStandingEvidence.observedBlockHash,statusTip);
  assert.notEqual(answer.openingReceipt.blockHash,statusTip);
  const nativeAfterPositive=standingCalls;
  const noTrust=await m.readStoredCharterStatus({...statusOptions,trustedMembers:undefined});
  assert.equal(noTrust.statusSource,"reference-only");
  assert.equal(noTrust.referenceLimitation,"independent-charter-context-unavailable");
  assert.equal(noTrust.ruleVerified,false);
  assert.equal(standingCalls,nativeAfterPositive);
  const fromMap = b => ({getItem:k=>b.get(k)??null,setItem:()=>assert.fail("unexpected status write")});
  const missingArchive=new Map(bounds);
  missingArchive.delete(plan.locator);
  const missing=await m.readStoredCharterStatus({...statusOptions,storage:fromMap(missingArchive)});
  assert.equal(missing.statusSource,"reference-only");
  assert.equal(missing.referenceLimitation,"archived-charter-unavailable");
  assert.equal(missing.ruleVerified,false);
  const corruptArchive=new Map(bounds);
  corruptArchive.set(plan.locator,corruptArchive.get(plan.locator)+" ");
  const readsBeforeCorruption=reads;
  await assert.rejects(m.readStoredCharterStatus({...statusOptions,storage:fromMap(corruptArchive)}),/archive corrupt/);
  const invalidReceipt=new Map(bounds);
  const receiptKey=[...bounds.keys()].find(k=>k.startsWith("qos-charter-receipt/1:"));
  assert.ok(receiptKey);
  invalidReceipt.set(receiptKey,"{}");
  await assert.rejects(m.readStoredCharterStatus({...statusOptions,storage:fromMap(invalidReceipt)}),/receipt invalid/);
  invalidReceipt.set(receiptKey,JSON.stringify({...known,schema:"qos-charter-receipt/1"}));
  await assert.rejects(m.readStoredCharterStatus({...statusOptions,storage:fromMap(invalidReceipt)}),/requires a signed receipt\/2/);
  assert.equal(reads,readsBeforeCorruption);
  const configured=await m.readStoredCharterStatus({...statusOptions,storage:fromMap(new Map()),
    fallbackNodeUrl:url,fallbackIssueUri:issueUri});
  assert.equal(configured.referenceLimitation,"stored-receipt-unavailable");
  assert.equal(configured.ruleVerified,false);
  statusReadUncertain=true;
  const notIndexed=await m.readStoredCharterStatus(statusOptions);
  assert.equal(notIndexed.referenceLimitation,"opening-receipt-readback-unavailable");
  assert.equal(notIndexed.ruleVerified,false);
  assert.equal(standingCalls,nativeAfterPositive);
  statusReadUncertain=false;
  standingBlock="4".repeat(64);
  const pinnedMismatch=await m.readStoredCharterStatus(statusOptions);
  assert.equal(pinnedMismatch.openingReceipt.blockHash,raw.blockHash);
  assert.equal(pinnedMismatch.currentVoteAudit.finding,"unverified");
  assert.equal(pinnedMismatch.currentVoteAudit.reason,"current-standing-evidence-refused");
  standingBlock=null;
  nodeGenesis="5".repeat(64);
  await assert.rejects(m.readStoredCharterStatus({...statusOptions,storage:fromMap(missingArchive)}),/signed network/);
  nodeGenesis=genesis;
  assert.deepEqual([sends,callbacks],[1,1]);
  console.log("PASS app-compatible stored-status routing: historical opening distinct from pinned current vote, safe reference-only reads, no resubmit");
  statusTip=null; standingRow=null; record=null;
  let noReceiptCalls=0;
  await assert.rejects(call(preview, async () => {
    noReceiptCalls++;
    return {ok:true,sig:known.sig,genesis};
  }),/receipt\/2.*do not resubmit/);
  assert.equal(noReceiptCalls,1);
  assert.deepEqual([sends,callbacks],[1,1]);
  console.log("PASS explicit v2 submit/recovery: one fake POST, journal before POST, raw receipt and exact term, scoped independent authority, roll history separate, no fallback");
} finally {
  globalThis.fetch=prior;
}
