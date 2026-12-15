import assert from "node:assert/strict";
import {test} from "node:test";
import {build} from "esbuild";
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
  buildLinkedDecisionEvidence,verifyLinkedDecisionEvidence,readDecisionLink,digest,prepareTrialPublication,submitTrialPublication,savedTrialPublication}=await import(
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
