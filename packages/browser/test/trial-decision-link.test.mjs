import assert from "node:assert/strict";
import {test} from "node:test";
import {build} from "esbuild";
import {blake2b} from "@noble/hashes/blake2.js";
import {canonicalJson} from "../src/canonical-json.mjs";
import {channelText} from "../src/rgov-core.js";
import {fileURLToPath} from "node:url";
const bundle=await build({stdin:{
  contents:`export * from "./src/trial-decision-link.ts";
    export * from "./src/trial-publication.ts";
    export * from "./src/room-consent.ts";
    export * from "./src/room-signatures.ts";
    export * from "./src/sealed-ideation.ts";
    export * from "./src/ideation-command.ts";`,
  resolveDir:fileURLToPath(new URL("../",import.meta.url)),loader:"ts"},
  bundle:true,format:"esm",platform:"node",write:false});
const {RoomConsent,IdeationCommand,ideationScope,roomSigner,openLinkedConsent,
  buildLinkedDecisionEvidence,verifyLinkedDecisionEvidence,readDecisionLink,digest,prepareTrialPublication,submitTrialPublication,savedTrialPublication,inspectTrialPublication}=await import(
  "data:text/javascript;base64,"+Buffer.from(bundle.outputFiles[0].text).toString("base64"));
const room="fixture-private-room-cap";
const seed=n=>new Uint8Array(32).fill(n);
const alice=seed(1),bob=seed(2);
const clock=Date.now()-120000;
function store(){const m=new Map();return {getItem:k=>m.get(k)??null,
  setItem:(k,v)=>m.set(k,v),removeItem:k=>m.delete(k)};}
function source(s,prediction){
  const node=new IdeationCommand(room,s), sent=[];
  const call=(arg,actor,at,forecast)=>node.handle(arg,actor,r=>sent.push(r),
    assert.fail,()=>{},at,forecast);
  call("open Which option? | 10",alice,clock,prediction);
  const id=sent[0].data.id;
  call("commit "+id+" Use B",alice,clock+1);
  call("lock "+id,alice,clock+10000);
  call("reveal "+id,alice,clock+10001);
  call("close "+id,alice,clock+20000);
  assert.equal(node.view(id,alice,clock+20000).phase,"closed");
  assert.deepEqual(node.view(id,alice,clock+20000).ideas,["Use B"]);
  return {node,id};
}
function closure(s,src){
  const c=new RoomConsent(room,s);
  const out=openLinkedConsent(c,ideationScope(room),src.node.records(),src.id,
    "Use B",10,alice,s,()=>{},clock+21000);
  assert.ok(out.id,out.message);
  const id=out.id;
  c.handle("object "+id+" Need a rollback",bob,()=>{},()=>{},clock+21001);
  c.handle("withdraw "+id,bob,()=>{},()=>{},clock+21002);
  c.handle("close "+id,alice,()=>{},()=>{},clock+31000);
  assert.equal(c.view(id,alice).status,"safe enough to try");
  return {c,id};
}
function rehash(e){const {recordHash,...v}=e;return {...v,recordHash:digest(v)};}
test("question and exact revealed proposal are bound without requiring forecast",()=>{
  const s=store(),src=source(s,undefined),{id}=closure(s,src);
  const restored=new RoomConsent(room,s);
  const e=buildLinkedDecisionEvidence(restored,id,s);
  assert.equal(e.forecast,null);
  assert.equal(e.link.records[0].data.question,"Which option?");
  assert.equal(e.consent.opening.data.proposal,"Use B");
  assert.equal(e.consent.closing.data.responses[0].data.reason,"Need a rollback");
  assert.ok(verifyLinkedDecisionEvidence(JSON.parse(JSON.stringify(e))));
  assert.ok(!JSON.stringify(e).includes(room));
  for(const alter of [
    x=>x.link.records[0].data.question="Another question",
    x=>x.link.proposal="Use C",
    x=>x.link.salt="a".repeat(64),
    x=>x.link.consentScope="b".repeat(64),
    x=>x.link.records[2].data.reveals=[],
  ]){
    const changed=structuredClone(e);alter(changed);
    assert.equal(verifyLinkedDecisionEvidence(rehash(changed)),false);
  }
});
test("optional forecast disclosure reuses A4 commitment and rejects substitution",()=>{
  const s=store(),src=source(s,"B will work"),{c,id}=closure(s,src);
  const f=JSON.parse(src.node.registration(src.id));
  assert.equal(f.forecast.prediction,"B will work");
  const hidden=buildLinkedDecisionEvidence(c,id,s);
  assert.equal(hidden.forecast,null);
  assert.ok(!JSON.stringify(hidden).includes("B will work"));
  const revealed=buildLinkedDecisionEvidence(c,id,s,f);
  assert.ok(verifyLinkedDecisionEvidence(revealed));
  assert.notEqual(revealed.recordHash,hidden.recordHash);
  const changed=structuredClone(revealed);changed.forecast.forecast.prediction="Changed";
  assert.equal(verifyLinkedDecisionEvidence(rehash(changed)),false);
  const extra=structuredClone(revealed);extra.forecast.roomCap=room;
  assert.equal(verifyLinkedDecisionEvidence(rehash(extra)),false);
  const other=source(store(),"A will work");
  assert.throws(()=>buildLinkedDecisionEvidence(c,id,s,JSON.parse(other.node.registration(other.id))),/Forecast/);
});
test("unknown idea, contradictory signed source and failed persistence emit no consent",()=>{
  const s=store(),src=source(s,undefined),c=new RoomConsent(room,s);
  const sent=[],run=(records,idea,storage)=>openLinkedConsent(c,ideationScope(room),
    records,src.id,idea,10,alice,storage,r=>sent.push(r),clock+21000);
  assert.throws(()=>run(src.node.records(),"Use C",s),/exact revealed/);
  const records=[...src.node.records()];
  records.push(roomSigner(alice,ideationScope(room)).sign({kind:"close",id:src.id,reveals:[]}));
  assert.throws(()=>run(records,"Use B",s),/Invalid linked/);
  assert.throws(()=>run(src.node.records(),"Use B",{getItem:()=>null,setItem:()=>{}}),/could not be saved/);
  assert.equal(sent.length,0);
  assert.equal([...c.records()].length,0);
});
test("a legacy consent or a substituted source cannot be exported as linked",()=>{
  const s=store(),src=source(s,undefined),{c,id}=closure(s,src);
  const e=buildLinkedDecisionEvidence(c,id,s);
  const changed=structuredClone(e);changed.link=readDecisionLink(c.scope,id,s);
  changed.link.salt="c".repeat(64);
  assert.equal(verifyLinkedDecisionEvidence(rehash(changed)),false);
  const old=c.open("Legacy",10,alice,()=>{},clock+40000);
  c.handle("close "+old.id,alice,()=>{},()=>{},clock+50000);
  assert.throws(()=>buildLinkedDecisionEvidence(c,old.id,s),/linked/);
});

const pubConfig={url:"https://example.invalid",shard:"",channels:"rho:id:fixture",
  key:"01".repeat(32),phloLimit:2000000,phloPrice:1};
function publicationFixture(e,store){
  const original=globalThis.fetch,genesis="ab".repeat(32);
  let mode="ok",posts=0,tail=Promise.resolve(),submitted=null;
  const locks={request:(_key,cb)=>{const next=tail.then(cb);tail=next.catch(()=>{});return next;}};
  globalThis.fetch=async(url,opts={})=>{
    const u=new URL(url);
    if(u.origin==="https://rhovision-org.github.io"){
      assert.equal(u.pathname,"/rhogov/playground-decisions.json");
      assert.equal(opts.redirect,"error");
      return Response.json({schema:"rhogov.decision-registry/v1",endpoint:"https://playground.rhobot.net",
        networkId:"playground",shardId:"/playground",genesisBlockHash:mode==="stale-pin"?"cd".repeat(32):genesis,
        channels:"rho:id:pinned"});
    }
    assert.equal(u.origin,"https://playground.rhobot.net");
    const current=mode==="reset"?"cd".repeat(32):genesis;
    switch(u.pathname){
      case "/api/status":return Response.json({networkId:"playground",shardId:"/playground",
        latestBlockNumber:10,acceptsDeploys:mode!=="closed",devMode:true});
      case "/api/v1/shards":return Response.json({primaryShard:"/playground",shards:[
        {shardId:"/playground",genesisHash:current}]});
      case "/api/blocks/0/0":return Response.json([{blockNumber:0,blockHash:current}]);
      case "/api/explore-deploy":{
        assert.equal(opts.method,"POST");
        assert.equal(opts.redirect,"error");
        const term=JSON.parse(opts.body);
        const id=term.match(/"(1111[1-9A-HJ-NP-Za-km-z]+\/qos-decision-[a-f0-9]{64})"/)?.[1];
        assert.ok(id);
        assert.match(term,/"info"/);
        return Response.json({expr:[mode==="exists"?["info",{id}]:["gov-error","no such channel",id]]});
      }
      case "/api/deploy":{
        posts++;
        assert.equal(opts.method,"POST");assert.equal(opts.redirect,"error");
        submitted=JSON.parse(opts.body);
        const saved=savedTrialPublication(e.consent.scope,e.consent.roundId,store);
        assert.equal(saved.sig,submitted.signature);
        assert.deepEqual(saved.data,submitted.data);
        assert.equal(submitted.sigAlgorithm,"secp256k1");
        assert.match(submitted.data.term,/"open"/);
        assert.match(submitted.data.term,/"post"/);
        assert.match(submitted.data.term,/"close"/);
        assert.match(submitted.data.term,/"decision-recorded"/);
        assert.match(submitted.data.term,/open refused/);
        assert.ok(!JSON.stringify(submitted).includes(pubConfig.key));
        if(mode==="lost")throw Error("lost response");
        return Response.json(mode==="bad-reply"?"accepted":"Success! DeployId is: "+submitted.signature);
      }
      default:throw Error(u.pathname);
    }
  };
  return {locks,mode:v=>{mode=v;},posts:()=>posts,submitted:()=>submitted,restore:()=>{globalThis.fetch=original;}};
}
test("signed publication persists exact evidence and signature before sole POST",async()=>{
  const s=store(),src=source(s,undefined),{c,id}=closure(s,src),e=buildLinkedDecisionEvidence(c,id,s);
  const f=publicationFixture(e,s);
  try{
    const t=await prepareTrialPublication(e,pubConfig);
    assert.equal(f.posts(),0);
    assert.equal(t.recordHash,e.recordHash);
    const r=await submitTrialPublication(t,e,pubConfig,()=>true,s,f.locks);
    assert.equal(f.posts(),1);
    assert.deepEqual(savedTrialPublication(c.scope,id,s),r);
    assert.equal(r.data.validAfterBlockNumber,9);
    assert.equal(r.data.phloLimit,pubConfig.phloLimit);
    assert.ok(!JSON.stringify(r).includes(pubConfig.key));
    await assert.rejects(submitTrialPublication(t,e,pubConfig,()=>true,s,f.locks),/do not resend/);
    assert.equal(f.posts(),1);
    const key="qos-trial-publication/1:"+c.scope+":"+id;
    const altered=structuredClone(r);altered.target.phloLimit++;
    s.setItem(key,JSON.stringify(altered));
    assert.throws(()=>savedTrialPublication(c.scope,id,s));
  }finally{f.restore();}
});
test("target changes, existing channel, absent lock and persistence failure refuse publication",async()=>{
  const s=store(),src=source(s,undefined),{c,id}=closure(s,src),e=buildLinkedDecisionEvidence(c,id,s);
  const f=publicationFixture(e,s);
  try{
    const t=await prepareTrialPublication(e,pubConfig);
    f.mode("exists");
    await assert.rejects(prepareTrialPublication(e,pubConfig),/absence not established/);
    f.mode("reset");
    await assert.rejects(submitTrialPublication(t,e,pubConfig,()=>true,s,f.locks),/target changed/);
    f.mode("closed");
    await assert.rejects(submitTrialPublication(t,e,pubConfig,()=>true,s,f.locks));
    f.mode("ok");
    await assert.rejects(submitTrialPublication(t,e,pubConfig,()=>false,s,f.locks),/changed/);
    await assert.rejects(submitTrialPublication(t,e,pubConfig,()=>true,s,{}),/Web Locks/);
    await assert.rejects(submitTrialPublication(t,e,pubConfig,()=>true,{getItem:()=>null,setItem:()=>{}},f.locks),/not persisted/);
    assert.equal(f.posts(),0);
  }finally{f.restore();}
});
test("no configured Channel/2 URI uses RhoGov's pin only for the live genesis",async()=>{
  const s=store(),src=source(s,undefined),{c,id}=closure(s,src),e=buildLinkedDecisionEvidence(c,id,s);
  const f=publicationFixture(e,s),unpinned={...pubConfig,channels:undefined};
  try{
    const t=await prepareTrialPublication(e,unpinned);
    assert.equal(t.channelUri,"rho:id:pinned");
    f.mode("stale-pin");
    await assert.rejects(prepareTrialPublication(e,unpinned),/reset after RhoGov/);
    f.mode("ok");
    assert.equal((await prepareTrialPublication(e,pubConfig)).channelUri,"rho:id:fixture");
    assert.equal(f.posts(),0);
  }finally{f.restore();}
});
test("lost publication response retains signed attempt; concurrent requests never resend",async()=>{
  for(const mode of ["lost","bad-reply","ok"]){
    const s=store(),src=source(s,undefined),{c,id}=closure(s,src),e=buildLinkedDecisionEvidence(c,id,s);
    const f=publicationFixture(e,s);
    try{
      const t=await prepareTrialPublication(e,pubConfig);
      f.mode(mode);
      const results=await Promise.allSettled([0,1].map(()=>submitTrialPublication(t,e,pubConfig,()=>true,s,f.locks)));
      assert.equal(results.filter(x=>x.status==="fulfilled").length,mode==="ok"?1:0);
      assert.equal(f.posts(),1);
      assert.ok(savedTrialPublication(c.scope,id,s));
      const altered={...pubConfig,key:"02".repeat(32)};
      await assert.rejects(submitTrialPublication(t,e,altered,()=>true,s,f.locks),/do not resend/);
      assert.equal(f.posts(),1);
    }finally{f.restore();}
  }
});

// Synthetic block envelope using the same pinned protobuf fields as the
// charter inclusion regression. This is not a native execution witness.
function publicationRaw(r){
  const vint=n=>{let v=BigInt(n),a=[];do{const b=Number(v&127n);v>>=7n;a.push(b|(v?128:0));}while(v);return Buffer.from(a);};
  const cat=(...a)=>Buffer.concat(a);
  const field=(n,v)=>{const b=Buffer.from(v);return cat(vint(n*8+2),vint(b.length),b);};
  const int=(n,v)=>cat(vint(n*8),vint(v));
  const d=r.data;
  const deploy=cat(field(1,Buffer.from(r.deployer,"hex")),field(2,d.term),int(3,d.timestamp),
    field(4,Buffer.from(r.sig,"hex")),field(5,"secp256k1"),int(7,d.phloPrice),
    int(8,d.phloLimit),int(10,d.validAfterBlockNumber),field(11,d.shardId));
  const bytes=cat(int(1,1),field(2,d.shardId),field(3,Buffer.alloc(32)),int(4,10),
    field(7,Buffer.alloc(32,1)),field(8,Buffer.alloc(32,2)),
    field(14,field(1,field(1,deploy))));
  return {blockHash:Buffer.from(blake2b(bytes,{dkLen:32})).toString("hex"),encoded:bytes.toString("hex")};
}
function readbackFixture(r){
  const original=globalThis.fetch,raw=publicationRaw(r),t=r.target;
  const id=t.wallet+"/"+t.channelName;
  let mode="ok",reads=0,pinned=0;
  globalThis.fetch=async(url,opts={})=>{
    const u=new URL(url);assert.equal(u.origin,t.nodeUrl);
    const genesis=mode==="reset"||(mode==="late-reset"&&reads>=1)?"cd".repeat(32):t.genesis;
    if(u.pathname==="/api/status"){
      reads++;
      return Response.json({networkId:t.networkId,shardId:t.shardId,latestBlockNumber:10,acceptsDeploys:false});
    }
    if(u.pathname==="/api/v1/shards")return Response.json({primaryShard:t.shardId,shards:[{shardId:t.shardId,genesisHash:genesis}]});
    if(u.pathname==="/api/blocks/0/0")return Response.json([{blockNumber:0,blockHash:genesis}]);
    if(u.pathname==="/api/v1/deploy-settlement/"+r.sig)return Response.json({deployId:r.sig,
      stage:mode==="pending"?"processedSuccess":"finalizedSuccess",finalized:mode!=="pending",
      settlementConfirmed:mode!=="pending",blockHash:raw.blockHash});
    if(u.pathname==="/api/v1/deploy-status/"+r.sig)return Response.json({ProcessedWithSuccess:{
      block:{blockHash:raw.blockHash},deployResult:[mode==="wrong-result"?["gov-error","open refused"]:["decision-recorded",id,1]]}});
    if(u.pathname==="/api/v1/block/"+raw.blockHash+"/raw")return Response.json(mode==="raw-tamper"?{...raw,encoded:raw.encoded+"00"}:raw);
    if(u.pathname==="/api/explore-deploy-by-block-hash"){
      pinned++;
      assert.equal(opts.method,"POST");
      const q=JSON.parse(opts.body);
      assert.equal(q.blockHash,raw.blockHash);assert.equal(q.usePreStateHash,false);
      const info=["info",{id,owner:t.wallet,name:t.channelName,policy:"open",
        closed:mode!=="open-channel",seq:1,kept:1}];
      const post={seq:1,by:mode==="wrong-author"?"other":t.wallet,
        text:channelText.encode(mode==="wrong-content"?"different":canonicalJson(r.evidence))};
      const posts=["posts",id,mode==="extra-post"?[post,post]:[post],1,true,1];
      assert.ok(q.term.includes('"info"')||q.term.includes('"postsOf"'));
      return Response.json({block:{blockHash:mode==="wrong-pin"?"ef".repeat(32):raw.blockHash},
        expr:[q.term.includes('"info"')?info:posts]});
    }
    assert.fail("Readback used forbidden endpoint: "+u.pathname);
  };
  return {set:v=>{mode=v;reads=0;pinned=0;},pins:()=>pinned,raw,restore:()=>{globalThis.fetch=original;}};
}
test("saved publication is recoverable without admission or another deploy; exact pinned content required",async()=>{
  const s=store(),src=source(s,undefined),{c,id}=closure(s,src),e=buildLinkedDecisionEvidence(c,id,s);
  const f=publicationFixture(e,s);let r;
  try{
    const t=await prepareTrialPublication(e,pubConfig);
    r=await submitTrialPublication(t,e,pubConfig,()=>true,s,f.locks);
    assert.equal(f.posts(),1);
  }finally{f.restore();}
  const read=readbackFixture(r);
  try{
    const result=await inspectTrialPublication(savedTrialPublication(c.scope,id,s));
    assert.equal(result.state,"node-reported-finalized-readback");
    assert.equal(result.blockHash,read.raw.blockHash);
    assert.equal(result.recordHash,e.recordHash);
    assert.equal(result.inclusion,"hash-bound-deploy-inclusion");
    assert.equal(result.independentFinalityVerified,false);
    assert.equal(result.registryBindingVerified,false);
    assert.equal(read.pins(),2);
    read.set("pending");
    assert.equal((await inspectTrialPublication(r)).state,"unverified");
    assert.equal(read.pins(),0);
    for(const mode of ["wrong-result","raw-tamper","wrong-pin","open-channel","wrong-author","wrong-content","extra-post","reset","late-reset"]){
      read.set(mode);
      await assert.rejects(inspectTrialPublication(r),undefined,mode);
    }
    read.set("ok");
    const altered=structuredClone(r);altered.target.wallet="1111"+"a".repeat(30);
    await assert.rejects(inspectTrialPublication(altered));
    assert.deepEqual(savedTrialPublication(c.scope,id,s),r);
  }finally{read.restore();}
});
