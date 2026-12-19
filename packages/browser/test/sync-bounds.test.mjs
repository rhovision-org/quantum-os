import {test} from "node:test";
import assert from "node:assert/strict";
import {mkdtempSync,rmSync,readFileSync,existsSync} from "node:fs";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {fileURLToPath} from "node:url";
import {build} from "esbuild";
import {SYNC_LIMITS as L,SyncBudget,syncCost,syncBatches,syncStoreBudget} from "../src/sync-bounds.mjs";
import {generateCapability} from "../../../scripts/qos-cli/zfa.mjs";
// qos-cli is outside the pnpm workspace, so bundle room-memory (which reaches
// room-records -> @noble) against the browser package's dependencies.
const roomMemoryBundle=await build({
  entryPoints:[fileURLToPath(new URL("../../../scripts/qos-cli/room-memory.mjs",import.meta.url))],
  nodePaths:[fileURLToPath(new URL("../node_modules",import.meta.url))],
  bundle:true,format:"esm",platform:"node",write:false,
});
const {openRoomMemory}=await import("data:text/javascript;base64,"+Buffer.from(roomMemoryBundle.outputFiles[0].text).toString("base64"));

const lemma=(i=0)=>({name:"fixture "+i,twists:"^v",who:"fixture"});
const sync=(entries)=>({kind:"sync-lemmas",entries});
const cur=(entries)=>({kind:"sync-currencies",entries});
const field={anchor:"a".repeat(64),seq:1,witness:"b".repeat(64)};

test("bounded legacy snapshots and flat schema; reject whole oversized or malformed envelope",()=>{
  assert.ok(syncCost({...sync([lemma()]),dyncap:field}));
  assert.ok(syncCost(cur([{currency:"USD",token:"cap:token-USD:01",issuer:"fixture"}])));
  assert.ok(syncCost(sync(Array.from({length:L.entries},(_,i)=>lemma(i)))));
  assert.equal(syncCost(sync(Array.from({length:L.entries+1},(_,i)=>lemma(i)))),null);
  for(const entry of [null,[],{...lemma(),who:{}},{...lemma(),text:"x".repeat(4097)},
    {...lemma(),extra:{nested:1}},{...lemma(),dyncap:{...field,seq:-1}},
    {...lemma(),name:"  "},{...lemma(),text:"あ".repeat(4096)}]){
    assert.equal(syncCost(sync([lemma(),entry])),null);
  }
  assert.equal(syncCost(sync(Array.from({length:64},(_,i)=>({...lemma(i),text:"x".repeat(4096)})))),null);
  assert.equal(syncCost({...sync([lemma()]),_hops:Infinity}),null);
  assert.equal(syncCost({...sync([lemma()]),_from:"x".repeat(257)}),null);
});

test("per-sender and room budgets, rotation, reconnect, window and room isolation",()=>{
  const b=new SyncBudget(),frame=sync([lemma()]);
  for(let i=0;i<L.peerFrames;i++)assert.ok(b.admit("peer-a",frame,0));
  assert.equal(b.admit("peer-a",frame,1),false);
  for(let i=0;i<L.roomFrames-L.peerFrames;i++)assert.ok(b.admit("peer-"+i,frame,2));
  assert.equal(b.admit("fresh",frame,L.windowMs-1),false);
  assert.ok(new SyncBudget().admit("peer-a",frame,0));
  assert.ok(b.admit("peer-a",frame,L.windowMs));
  assert.ok(b.admit("peer-a",{kind:"chat",text:"unrelated"},L.windowMs));
});

test("malformed attempts exhaust the work budget before expensive validation",()=>{
  const b=new SyncBudget();
  for(let i=0;i<L.peerFrames;i++)assert.equal(b.admit("peer",sync([null]),0),false);
  assert.equal(b.admit("peer",sync([lemma()]),0),false);
  assert.ok(b.admit("other",sync([lemma()]),0));
  assert.ok(b.admit("peer",sync([lemma()]),L.windowMs));
  const rotated=new SyncBudget();
  for(let i=0;i<L.roomFrames;i++)assert.equal(rotated.admit("p"+i,sync([null]),0),false);
  assert.equal(rotated.admit("fresh",sync([lemma()]),0),false);
});

test("entry and byte budgets bound many individually legal frames",()=>{
  const b=new SyncBudget(),batch=sync(Array.from({length:L.entries},(_,i)=>lemma(i)));
  for(let i=0;i<L.peerEntries/L.entries;i++)assert.ok(b.admit("peer",batch,0));
  assert.equal(b.admit("peer",batch,1),false);
  const c=new SyncBudget(),large=sync(Array.from({length:25},(_,i)=>({...lemma(i),text:"x".repeat(4096)})));
  const cost=syncCost(large);
  assert.ok(cost);
  let n=0;
  while(c.admit("peer",large,0))n++;
  assert.equal(n,Math.floor(L.peerBytes/cost.bytes));
  assert.ok(n<L.peerFrames);
});

test("store ceiling is durable across windows; preserve existing, reject growth and oversized replacements",()=>{
  const store=new Map();
  let budget=syncStoreBudget(store);
  for(let i=0;i<L.storeEntries;i++){assert.ok(budget("k"+i,{twists:"^v"}));store.set("k"+i,{twists:"^v"});}
  assert.equal(syncStoreBudget(store)("overflow",{twists:"^v"}),false);
  assert.equal(syncStoreBudget(store)("k0",{twists:"^v"}),false);
  assert.equal(store.size,L.storeEntries);
  const big=new Map();budget=syncStoreBudget(big);
  for(let i=0;i<500;i++){const value={text:"a".repeat(4096)};if(!budget("b"+i,value))break;big.set("b"+i,value);}
  assert.ok(big.size>0&&big.size<500);
  assert.equal(syncStoreBudget(big)("more",{text:"b".repeat(8192)}),false);
  assert.equal(syncStoreBudget(big)("b0",{text:"b".repeat(12000)},true),false);
  assert.ok(syncStoreBudget(big)("b0",{text:"short"},true));
  const legacy=new Map(Array.from({length:300},(_,i)=>["old"+i,{text:"x".repeat(8192)}]));
  assert.equal(syncStoreBudget(legacy)("new",{text:"x"}),false);
  assert.equal(legacy.size,300);
});

test("outbound batching preserves order and complete records without changing legacy wire fields",()=>{
  const entries=Array.from({length:500},(_,i)=>({...lemma(i),text:"λ".repeat(500)}));
  let refusals=0;
  const batches=syncBatches("sync-lemmas",[...entries,{...lemma(),text:"x".repeat(5000)}],()=>refusals++);
  assert.equal(refusals,1);
  assert.ok(batches.length>1);
  assert.deepEqual(batches.flatMap(b=>b.entries),entries);
  for(const b of batches)assert.ok(syncCost({...b,dyncap:field}));
});

test("actual durable room carrier refuses malformed and oversized batches, quotas survive reopen, duplicates do not write transcript",async t=>{
  const dir=mkdtempSync(join(tmpdir(),"qos-sync-limit-"));
  t.after(()=>rmSync(dir,{recursive:true,force:true}));
  const roomId="cap:room:03010563656127610341634101250325";
  const sent=[];
  const open=()=>openRoomMemory({roomId,stateDir:dir,myName:"fixture",signedSend:(to,d)=>sent.push(d),log:()=>{},warn:()=>{},serveName:false});
  let mem=open();
  await mem.ingest("fixture",sync([lemma(),null]));
  await mem.ingest("fixture",sync(Array.from({length:L.entries+1},(_,i)=>lemma(i))));
  assert.equal(mem.counts().lemmas,0);
  const token=generateCapability("token-USD");
  const currency={currency:"USD",token,issuer:"fixture"};
  await mem.ingest("fixture",cur([currency]));
  assert.equal(mem.counts().currencies,1);
  for(let i=0;i<L.storeEntries/L.entries;i++){
    await mem.ingest("fixture",sync(Array.from({length:L.entries},(_,j)=>lemma(i*L.entries+j))));
  }
  assert.equal(mem.counts().lemmas,L.storeEntries);
  const file=join(dir,"rooms",roomId.slice(9),"lemmas.json");
  const before=readFileSync(file,"utf8");
  await mem.ingest("fixture",sync([lemma(),lemma(L.storeEntries)]));
  assert.equal(readFileSync(file,"utf8"),before);
  assert.equal(existsSync(join(dir,"rooms",roomId.slice(9),"transcript.jsonl")),false);
  mem=open();
  assert.equal(mem.counts().lemmas,L.storeEntries);
  await mem.ingest("fresh",sync([lemma(L.storeEntries+1)]));
  assert.equal(mem.counts().lemmas,L.storeEntries);
  mem.serveStateTo("new-peer");
  assert.equal(sent.filter(d=>d.kind==="sync-lemmas").flatMap(d=>d.entries).length,L.storeEntries);
  assert.ok(sent.every(d=>syncCost(d)));
});
