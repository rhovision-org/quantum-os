// D-1 known-answer parity with RhoGov plus transport and durability boundaries.
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {secp256k1} from "@noble/curves/secp256k1.js";
import {revAddressFromPublicKey} from "../src/charter-chain.js";
import {charterDeployDigest,signCharterDeploy,readCharterSigningIdentity,readCharterPublicationIdentity,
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
  if(path==="/api/status"){
    assert.equal(o.cache,"no-store");
    const acceptsDeploys=mode==="missing"?undefined:mode==="malformed"?"true":mode!=="full";
    return Response.json({shardId:"/root",networkId:"test",latestBlockNumber:10,
      degraded:"throttled",acceptsDeploys});
  }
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
  preflight=await readCharterPublicationIdentity(url);
  for(mode of ["full","missing","malformed"]){
    assert.deepEqual(await readCharterSigningIdentity(url),preflight);
    await assert.rejects(readCharterPublicationIdentity(url),/No new charter sent/);
    await assert.rejects(submit(),/No new charter sent/);
    assert.equal(posts,0);
    assert.equal(savedCharterReceipt("g",hash,storage),null);
  }
  console.log("PASS admission withdrawal, missing/malformed flag, read-only identity and no journal or POST");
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
    if(u.endsWith("/api/status"))return Response.json({acceptsDeploys:true,shardId:"/root",networkId:"test",latestBlockNumber:10});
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
  const {verifyRawDeploy,verifyInstallationAncestry}=await import("../src/charter-block-evidence.js");
  const {blake2b}=await import("@noble/hashes/blake2.js");
  const vint=n=>{let v=BigInt(n),a=[];do{const b=Number(v&127n);v>>=7n;a.push(b|(v?128:0));}while(v);return Buffer.from(a);};
  const cat=(...args)=>Buffer.concat(args);
  const field=(n,v)=>{const b=Buffer.from(v);return cat(vint(n*8+2),vint(b.length),b);};
  const int=(n,v)=>cat(vint(n*8),vint(v));
  const envelope=(candidate,{duplicate=false,errored=false,attachment=false,omit=false,shard="/root",height=10,parents=[],events=[]}={})=>{
    const d=candidate.data;
    const deploy=cat(field(1,Buffer.from(candidate.deployer,"hex")),field(2,d.term),int(3,d.timestamp),
      field(4,Buffer.from(candidate.sig,"hex")),field(5,"secp256k1"),int(7,d.phloPrice),
      int(8,d.phloLimit),int(10,d.validAfterBlockNumber),field(11,d.shardId),
      ...(attachment?[field(12,"unexpected")]:[]));
    const processed=cat(field(1,deploy),...events.map(e=>field(3,e)),...(errored?[int(4,1)]:[]));
    const state=omit?Buffer.alloc(0):cat(field(1,processed),...(duplicate?[field(1,processed)]:[]));
    const b=cat(int(1,1),field(2,shard),field(3,Buffer.alloc(32)),int(4,height),
      field(7,Buffer.alloc(32,1)),field(8,Buffer.alloc(32,2)),...parents.map(h=>field(9,Buffer.from(h,"hex"))),field(14,state));
    return {blockHash:hex(blake2b(b,{dkLen:32})),encoded:b.toString("hex")};
  };
  const raw=envelope(r);
  const verify=(value=raw,sig=r.sig,gen=genesis,expected=r.data)=>verifyRawDeploy(value,value.blockHash,
    gen,sig,"/root",expected,r.deployer);
  assert.equal(verify().evidence,"hash-bound-deploy-inclusion");
  assert.throws(()=>verify({...raw,encoded:raw.encoded.slice(0,-2)+"ff"}),/hash mismatch/);
  assert.throws(()=>verify(envelope(r,{duplicate:true})),/exactly one/);
  assert.throws(()=>verify(envelope(r,{omit:true})),/exactly one/);
  assert.throws(()=>verify(envelope(r,{errored:true})),/errored/);
  assert.throws(()=>verify(envelope(r,{attachment:true})),/unsupported signed/);
  assert.throws(()=>verify(envelope(r,{shard:"/other"})),/shard/);
  assert.throws(()=>verify(raw,r.sig,"bb".repeat(32)),/signature or domain/);
  assert.throws(()=>verify(raw,r.sig,genesis,{...r.data,term:"Nil"}),/signed data mismatch/);
  console.log("PASS hash-bound raw block inclusion; refuses tamper, duplicates, absent deploy, error, attachment, wrong domain and term");
  const events=[field(1,Buffer.alloc(0)),field(2,Buffer.alloc(0)),field(3,Buffer.alloc(0))];
  const log=verify(envelope(r,{events})).trace;
  assert.deepEqual([log.eventCount,log.produce,log.consume,log.comm],[3,1,1,1]);
  assert.equal(log.replayVerified,false);
  assert.notEqual(log.digest,verify(envelope(r,{events:[...events].reverse()})).trace.digest);
  assert.throws(()=>verify(envelope(r,{events:[cat(events[0],events[1])]})),/event oneof/);
  assert.throws(()=>verify(envelope(r,{events:[Buffer.from([10,7,1])]})),/truncated/);
  const installA=envelope(r,{height:2}),installB=envelope(r,{height:3,parents:[installA.blockHash]});
  const middle=envelope(r,{height:4,parents:[installB.blockHash]});
  const openBlock=envelope(r,{height:5,parents:[middle.blockHash]});
  const fork=envelope(r,{height:3,events});
  const map=new Map([installA,installB,middle,openBlock,fork].map(b=>[b.blockHash,b]));
  const load=async h=>{assert(map.has(h));return map.get(h);};
  const ancestor=await verifyInstallationAncestry(load,openBlock.blockHash,[installA.blockHash,installB.blockHash],"/root");
  assert.deepEqual(ancestor.witnesses[0].path,[openBlock.blockHash,middle.blockHash,installB.blockHash,installA.blockHash]);
  assert.equal(ancestor.blocksRead,4);assert.equal(ancestor.finalityVerified,false);
  assert.equal(ancestor.registryBinding,"unverified");
  await assert.rejects(verifyInstallationAncestry(load,openBlock.blockHash,[fork.blockHash],"/root"),/not in observed ancestry/);
  await assert.rejects(verifyInstallationAncestry(load,openBlock.blockHash,[openBlock.blockHash],"/root"),/same-block/);
  await assert.rejects(verifyInstallationAncestry(load,openBlock.blockHash,[installA.blockHash],"/root",2),/budget/);
  const badHeight=envelope(r,{height:2,parents:[installB.blockHash]});map.set(badHeight.blockHash,badHeight);
  await assert.rejects(verifyInstallationAncestry(load,badHeight.blockHash,[installB.blockHash],"/root"),/nondecreasing/);
  await assert.rejects(verifyInstallationAncestry(async h=>h===middle.blockHash?{...middle,encoded:middle.encoded+"00"}:load(h),
    openBlock.blockHash,[installA.blockHash],"/root"),/hash mismatch/);
  console.log("PASS recorded-log digest/order and bounded justification paths; refuses fork, same block, truncation, tamper and height mismatch");
  const observe=async(candidate)=>{
    const raw=envelope(candidate), chainBlock=raw.blockHash;
    globalThis.fetch=async(u,o)=>{
      const path=new URL(u).pathname;
      if(path==="/api/blocks/0/0")return Response.json([{blockNumber:0,blockHash:genesis}]);
      if(path==="/api/status")return Response.json({acceptsDeploys:false,shardId:"/root",networkId:"test",latestBlockNumber:10});
      if(path==="/api/v1/shards")return Response.json({primaryShard:"/root",shards:[{shardId:"/root",genesisHash:genesis}]});
      if(path.startsWith("/api/v1/deploy-settlement/"))return Response.json({deployId:candidate.sig,
        finalized:true,settlementConfirmed:true,stage:"finalizedSuccess",blockHash:chainBlock});
      if(path==="/api/v1/block/"+chainBlock+"/raw")return Response.json(raw);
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
  assert.equal(bound.inclusionEvidence,"hash-bound-deploy-inclusion");
  assert.equal(bound.executionOrderEvidence,"unverified");assert.equal(bound.contractIdentityEvidence,"unverified");
  await assert.rejects(observe(forged),/term mismatch/);
  await assert.rejects(observe({...r,networkId:"other"}),/identity mismatch/);
  assert.equal((await observe({...r,schema:"qos-charter-receipt/1"})).signedTermEvidence,"unverified");
  console.log("PASS receipt reader refuses a forged matching node tuple for an unrelated signed term");
  const {readCharterInstallationEvidence}=await import("../src/charter-rhogov.js");
  for(const kind of ["Group","Issue"]){
    const uri=kind==="Group"?target.groupUri:target.issueUri;
    const installData={...kat.data,shardId:"/root",
      term:"new return in {\n"+(kind==="Group"?rgov.installGroupProgram():rgov.installIssueProgram())+"\n}"};
    const signed=signCharterDeploy(installData,key,genesis);
    const install={data:installData,sig:signed.signature,deployer:signed.deployer};
    const block=envelope(install);
    const installReceipt={sig:install.sig,blockHash:block.blockHash};
    let installMode="good";
    globalThis.fetch=async(u)=>{
      const path=new URL(u).pathname;
      if(path==="/api/blocks/0/0")return Response.json([{blockNumber:0,blockHash:genesis}]);
      if(path.startsWith("/api/v1/deploy-settlement/"))return Response.json({deployId:install.sig,
        finalized:true,settlementConfirmed:true,stage:"finalizedSuccess",blockHash:block.blockHash});
      if(path==="/api/v1/block/"+block.blockHash+"/raw")return Response.json(block);
      if(path.startsWith("/api/v1/deploy-status/"))return Response.json({ProcessedWithSuccess:{
        block:{blockHash:block.blockHash,blockNumber:10},
        deployResult:[{ExprList:{data:["installed",kind,installMode==="uri"?"rho:id:other":uri,
          installMode==="owner"?"other":wallet]}}]}});
      throw Error(path);
    };
    const read=(which=kind)=>readCharterInstallationEvidence(url,genesis,"/root",which,uri,installReceipt);
    const evidence=await read();
    assert.equal(evidence.evidence,"hash-bound-install-deploy-plus-reported-uri");
    assert.equal(evidence.registryBinding,"unverified");
    assert.equal(evidence.owner,wallet);
    await assert.rejects(read(kind==="Group"?"Issue":"Group"),/signed term mismatch/);
    installMode="uri";await assert.rejects(read(),/result mismatch/);
    installMode="owner";await assert.rejects(read(),/result mismatch/);
  }
  console.log("PASS exact Group/Issue installation diagnostics; wrong installer, URI and owner refused");


} finally {globalThis.fetch=originalFetch;}

// Versioned opening plan parity without sending any real request. A fixed signed
// KAT identifies the body/locator; reconstruct the Issue/4 title independently
// for this fixture electorate so the writer and reader cannot merely agree.
const {charterOpeningPlan}=await import("../src/charter-opening-plan.js");
const v2vectors=JSON.parse(readFileSync(new URL("../../../contract/success-charter-2-vector.json",import.meta.url)));
const [v2case, changedRule]=v2vectors.cases;
const v2artifact=({rule,charterHash,fixtureSignature})=>({
  ...vector.content,schema:"success-charter/2",version:2,charterRule:rule,
  charterHash,signatures:[fixtureSignature],
});
const v2=v2artifact(v2case);
const v2url="https://charter-v2-fixture.invalid";
const v2wallet=revAddressFromPublicKey(v2vectors.signerPublicKey);
const v2target={...target,nodeUrl:v2url,wallet:v2wallet};
const v2cfg={...cfg,url:v2url,key:"01".repeat(32)}; // fixed public test fixture key
const v2voters=[v2wallet,"othermember"], v2gid=v2.group.id;
const v2options=["approve","reject","abstain"];
const shaText=s=>hex(sha256(new TextEncoder().encode(s)));
const ordered=o=>Array.isArray(o)?o.map(ordered):o&&typeof o==="object"
  ?Object.fromEntries(Object.keys(o).sort().map(k=>[k,ordered(o[k])])):o;
const canon=o=>JSON.stringify(ordered(o));
// This one KAT starts with an already normalized v1 body. The real browser
// projector and member/wallet authorization are covered in the consumer suite.
const projectFixture=o=>{
  assert.deepEqual(o,vector.content);
  return structuredClone(vector.content);
};
const v2plan=charterOpeningPlan(v2,v2voters,projectFixture);
const v2roll=[...v2voters].sort();
const v2reference={hash:v2case.charterHash,locator:v2case.locator,roll:shaText(canon(v2roll)),
  rule:v2case.rule,signers:[v2vectors.signerPublicKey]};
const v2expectedTitle="qos/charter-ref/2:"+encodeURIComponent(canon(v2reference));
assert.deepEqual(v2plan,{title:v2expectedTitle,voters:v2roll,options:v2options,mode:"approval",locator:v2case.locator});
assert.throws(()=>charterOpeningPlan(v2,v2voters));
const v2term=rgov.openIssueProgram(v2target.issueUri,charterProposalId(v2.charterHash),v2gid,
  v2plan.title,v2plan.mode,v2plan.options,v2plan.voters);
const journal=new Map();
const adapter=snapshot=>({getItem:k=>snapshot.get(k)??null,setItem:(k,v)=>snapshot.set(k,v)});
let v2posts=0, v2reads=0;
try {
  globalThis.fetch=async(u,o)=>{
    const {origin,pathname,search,hash:fragment}=new URL(u);
    assert.equal(origin,v2url);assert.equal(search,"");assert.equal(fragment,"");
    if(pathname==="/api/deploy"){
      assert.equal(o.method,"POST");v2posts++;
      const posted=JSON.parse(o.body);
      const recorded=savedCharterReceipt(v2gid,v2.charterHash,adapter(journal));
      assert(recorded,"receipt must already be durable before POST");
      assert.equal(posted.signature,recorded.sig);
      assert.deepEqual(posted.data,recorded.data);
      assert.equal(recorded.locator,v2case.locator);
      assert(recorded.data.term.endsWith("\nnew return in {\n"+v2term+"\n}"));
      throw Error("synthetic acknowledgement lost");
    }
    assert.equal(o.cache,"no-store");v2reads++;
    if(pathname==="/api/status")
      return Response.json({acceptsDeploys:true,shardId:"/root",networkId:"test",latestBlockNumber:10});
    if(pathname==="/api/v1/shards")
      return Response.json({primaryShard:"/root",shards:[{shardId:"/root",genesisHash:genesis}]});
    if(pathname==="/api/blocks/0/0")return Response.json([{blockNumber:0,blockHash:genesis}]);
    throw Error("unexpected V2 fixture read: "+pathname);
  };
  const v2identity=await readCharterPublicationIdentity(v2url);
  const v2submit=store=>submitDurableCharter(v2cfg,v2term,v2target,v2identity,v2gid,v2.charterHash,
    v2plan.locator,()=>{},store,locks);
  await assert.rejects(v2submit(adapter(journal)),/synthetic acknowledgement lost/);
  assert.equal(v2posts,1);
  const reopened=adapter(new Map(journal));
  const saved=savedCharterReceipt(v2gid,v2.charterHash,reopened);
  assert(saved);
  const readsBefore=v2reads;
  const reconstruct=(artifact=v2,voters=[...v2voters].reverse())=>
    authenticateCharterOpening(saved,v2url,v2target.groupUri,v2target.issueUri,
      artifact,voters,v2wallet,projectFixture);
  assert.equal(reconstruct(),"signature-and-exact-term");
  assert.throws(()=>reconstruct(v2artifact(changedRule)),/destination|locator|term/i);
  assert.throws(()=>reconstruct(v2,[v2wallet]),/destination|locator|term/i);
  await assert.rejects(v2submit(reopened),/receipt exists/);
  assert.equal(v2posts,1);
  assert.equal(v2reads,readsBefore);
  console.log("PASS exact V2 signed opening term after synthetic lost ACK; one mock POST, no resend or network");
} finally {globalThis.fetch=originalFetch;}
