import assert from "node:assert/strict";
import {build} from "esbuild";
import {fileURLToPath} from "node:url";
import {dirname,join} from "node:path";
const root=join(dirname(fileURLToPath(import.meta.url)),"..");
const bundle=await build({stdin:{contents:`
 export {QosCommand} from "./src/qos-command.ts";
 export {QosKernel,QOS_RIGHTS,replayQosKernel,previewCanonicalSyscall} from "./src/qos-kernel.ts";
 export {QosEventLog,canonicalJson,sha256Hex} from "./src/qos-process.ts";
 export {newDynCapState} from "./src/dyncap.ts";
 export {createSnapshot,verifySnapshot,traceRows} from "./src/qos-observe.ts";
 export {generateCapability} from "./src/zfa.ts";
`,resolveDir:root,loader:"ts",sourcefile:"observe-test.ts"},bundle:true,format:"esm",platform:"node",write:false});
const {QosCommand,QosKernel,QOS_RIGHTS:R,replayQosKernel,previewCanonicalSyscall,QosEventLog,canonicalJson,sha256Hex,newDynCapState,createSnapshot,verifySnapshot,traceRows,generateCapability}=await import("data:text/javascript;base64,"+Buffer.from(bundle.outputFiles[0].text).toString("base64"));
let checks=0;const check=(name,c)=>{assert.ok(c,name);checks++;console.log("PASS: "+name);};
const roomId="cap:room:03010563656127610341634101250325",identity=await newDynCapState(new Uint8Array(32).fill(170));
let journal=null,broadcast=0,hostCalls=0;const saved=new Map(),lines=[];
const make=()=>new QosCommand({roomId,identity,transport:{broadcast:()=>{broadcast++;}},say:s=>lines.push(s),
 deviceDriver:async()=>{hostCalls++;throw Error("driver must not be invoked");},
 memory:async()=>{hostCalls++;throw Error("byte adapter must not be invoked");},
 loadJournal:()=>journal,saveJournal:e=>{journal=JSON.parse(JSON.stringify(e));},loadSnapshot:n=>saved.get(n),saveSnapshot:(n,s)=>saved.set(n,JSON.parse(JSON.stringify(s)))});
let q=make();
const replay=()=>replayQosKernel(q.room.log.events(),q.room.log.forkedSources),k=()=>replay().kernel;
const call=async(line,op)=>{
 const before=new Set(replay().syscalls.map(t=>t.resultHash));await q.handle(line);
 if(!op)return;const t=replay().syscalls.find(t=>t.op===op&&!before.has(t.resultHash));
 assert.ok(t,op+" missing "+lines.slice(-4).join("\n"));return t.outcome;
};
const val=r=>{assert.ok(r.ok,JSON.stringify(r));return r.value;};
await call("start lab");const pid=q.list()[0].id,handle=k().getProcess(pid).root;
const h=val(await call("syscall lab | cap_derive | "+JSON.stringify({handle,rights:R.READ}),"cap_derive")).id;
const refusal=await call("syscall lab | cap_derive | "+JSON.stringify({handle:h,rights:R.WRITE}),"cap_derive");
assert.equal(refusal.errno,"EACCES");
const before=await k().stateDigest(),eventsBefore=JSON.stringify(q.room.log.checkpointEvents()),b0=broadcast;
for(const c of ["top","dmesg","trace lab","stat lab"])await call(c);
check("inspection emits no journal events, host I/O or digest mutation",await k().stateDigest()===before&&JSON.stringify(q.room.log.checkpointEvents())===eventsBefore&&broadcast===b0&&hostCalls===0);
const rows=traceRows(q.room.log.events(),replay(),128);
check("canonical trace includes lifecycle, caller, handle, result and refusal errno",rows.some(x=>x.type==="process-start")&&rows.some(x=>x.op==="cap_derive"&&x.handle===h&&x.errno==="EACCES")&&rows.some(x=>x.op==="cap_derive"&&x.result?.id===h)&&rows.every((x,i)=>i===0||rows[i-1].position<x.position));
await call("snapshot cut");const snap=saved.get("cut");assert.ok(snap);
check("snapshot checksum and replay digest verify",(await verifySnapshot(snap,roomId)).digest===before);
const changed=JSON.parse(JSON.stringify(snap));changed.digest="0".repeat(64);
await assert.rejects(verifySnapshot(changed,roomId),/identity mismatch/);
const {id,...body}=changed;changed.id=await sha256Hex(canonicalJson(body));
await assert.rejects(verifySnapshot(changed,roomId),/state digest mismatch/);
check("tampered checksum and independently recomputed false digest refused",true);
await call("syscall lab | cap_close | "+JSON.stringify({handle:h}),"cap_close");
const original=JSON.stringify(q.room.log.checkpointEvents()),liveDigest=await k().stateDigest(),b1=broadcast,seq=identity.seqByRoom[roomId];
assert.notEqual(liveDigest,before);
await call("restore cut");
check("restored clean cut matches original snapshot digest",lines.some(x=>x.startsWith("restored branch cut")&&x.includes(before)));
await call("branch cut | syscall lab | cap_derive | "+JSON.stringify({handle,rights:R.READ}));
await call("branch cut | top");
check("isolated continuation executes new canonical syscall",lines.some(x=>x.startsWith("[branch cut] syscall cap_derive OK"))&&identity.seqByRoom[roomId]>seq);
await call("branch cut | dev bind lab unknown");
check("branch cannot dispatch external I/O",lines.at(-1).includes("not in isolated replay allowlist")&&hostCalls===0);
check("restore and continuation leave original journal and digest unchanged",JSON.stringify(q.room.log.checkpointEvents())===original&&await k().stateDigest()===liveDigest&&broadcast===b1);
q=make();await call("whoami");await call("restore cut");
check("saved snapshot restores after controller reload",lines.at(-1).startsWith("restored branch cut")&&lines.at(-1).includes(before));
const f=new QosEventLog(roomId);for(const e of [...snap.events].reverse())assert.ok((await f.ingest(e)).ok);
check("reverse trace replay reproduces same digest",await replayQosKernel(f.events(),f.forkedSources).kernel.stateDigest()===snap.digest);
const history = await q.ownJournalForPeer();
assert.ok(history?.length);
const readerIdentity = await newDynCapState(new Uint8Array(32).fill(171));
let recoveredCheckpoint, checkpointWrites = 0;
const reader = new QosCommand({
 roomId, identity: readerIdentity, transport:{broadcast:()=>assert.fail("recovery must not broadcast")}, say:()=>{},
 saveJournal: events => { recoveredCheckpoint = events; checkpointWrites++; },
});
assert.equal(await reader.recoverPeerJournal("peer",readerIdentity.anchor,history),null);
assert.equal(await reader.recoverPeerJournal("peer",identity.anchor,Array(65).fill(history[0])),null);
assert.equal(await reader.recoverPeerJournal("peer",identity.anchor,["é".repeat(32768)]),null);
check("journal sync rejects another author's history and oversized batches before writing",checkpointWrites===0);
assert.equal(await reader.recoverPeerJournal("peer",identity.anchor,[...history].reverse()),history.length);
assert.equal(await reader.recoverPeerJournal("peer",identity.anchor,history),0);
assert.deepEqual(await reader.ownJournalForPeer(),[]);
const recoveredReplay = replayQosKernel(reader.room.log.events(),reader.room.log.forkedSources);
check("historical events replay once and are never forwarded as the reader's history",
 checkpointWrites===1 && recoveredCheckpoint.length===history.length && await recoveredReplay.kernel.stateDigest()===liveDigest);

const custodian = generateCapability("peer");
const otherPeer = generateCapability("peer");
const receivedSnapshots = new Map();
const receiver = new QosCommand({
 roomId, identity: readerIdentity, transport:{broadcast:()=>assert.fail("checkpoint must not broadcast")}, say:()=>{},
 saveSnapshot:(name,snapshot)=>receivedSnapshots.set(name,snapshot),
});
receiver.receiveCheckpoint(custodian,snap);
await receiver.handle(`checkpoint expect received ${snap.id} ${custodian}`);
receiver.receiveCheckpoint(otherPeer,snap);
await receiver.handle("whoami");
assert.equal(receivedSnapshots.size,0,"only the designated peer may fulfill an expectation");
receiver.receiveCheckpoint(custodian,snap);
receiver.receiveCheckpoint(custodian,snap);
await receiver.handle("whoami");
check("checkpoint requires an expectation and accepts one copy from the chosen peer",
 receivedSnapshots.size===1 && receivedSnapshots.get("received").id===snap.id && receiver.room.log.events().length===0);
// Local corruption must fail closed even after a valid prefix, while a
// separately verified snapshot remains usable without overwriting evidence.
const brokenInputs=[()=>{throw new SyntaxError("truncated JSON");},
 ()=>({not:"an array"}),()=>[...snap.events,{broken:true}],
 ()=>[...snap.events,{...snap.events[0],hash:"0".repeat(64)}]];
for(const loadJournal of brokenInputs){
 const messages=[];let writes=0,external=0;
 const imported=new Map();
 const damaged=new QosCommand({roomId,identity,loadJournal,
  transport:{broadcast:()=>{external++;}},say:s=>messages.push(s),
  saveJournal:()=>{writes++;},loadSnapshot:n=>n==="clean"?snap:n==="tampered"?changed:imported.get(n),
  saveSnapshot:(n,value)=>imported.set(n,value),
  memory:async()=>{external++;throw Error("unexpected memory I/O");},
  deviceDriver:async()=>{external++;throw Error("unexpected driver I/O");}});
 await damaged.handle("start forbidden");
 assert.match(messages.at(-1),/live operations refused/);
 assert.equal(damaged.list().length,0);
 assert.equal(damaged.room.log.checkpointEvents().length,0);
 assert.equal(await damaged.view(pid),null);
 assert.equal(await damaged.ingest("peer",snap.events[0]),false);
 assert.equal(await damaged.recoverPeerJournal("peer",identity.anchor,snap.events),null);
 await assert.rejects(damaged.ownJournalForPeer());
 await damaged.handle("restore tampered");
 assert.match(messages.at(-1),/recovery refused/);
 await damaged.handle("restore clean");
 assert.ok(messages.at(-1).startsWith("restored branch clean")&&messages.at(-1).includes(snap.digest));
 await damaged.handle("branch clean | stat");
 assert.ok(messages.at(-1).includes(snap.digest));
 await damaged.handle("branch clean | start local-only");
 assert.match(messages.at(-1),/started/);
 await damaged.handle(`checkpoint expect rescue ${snap.id} ${custodian}`);
 damaged.receiveCheckpoint(otherPeer,snap);
 await damaged.handle("restore rescue");
 assert.match(messages.at(-1),/recovery refused/);
 damaged.receiveCheckpoint(custodian,snap);
 await damaged.handle("restore rescue");
 assert.ok(messages.at(-1).startsWith("restored branch rescue")&&messages.at(-1).includes(snap.digest));
 assert.equal(imported.size,1);
 assert.equal(damaged.room.log.checkpointEvents().length,0);
 assert.equal(writes,0);assert.equal(external,0);
}
check("four corrupt journal forms fail closed; local and designated peer snapshots fork without live writes or I/O",true);
// Focused atomic quota checks: generate real canonical journal receipts for
// a short bytes quota path, then exercise the exact kernel preview at the
// handle/call thresholds without producing hundreds of cryptographic events.
for(let i=1;i<=4;i++){
 const descriptor={id:i.toString(16).padStart(64,"0"),size:65536,locator:null};
 val(await call("syscall lab | mem_put | "+JSON.stringify({handle,descriptor}),"mem_put"));
}
const full=await k().stateDigest(),fullTable=JSON.stringify(k().list());
const overflow=await call("syscall lab | mem_put | "+JSON.stringify({handle,descriptor:{id:"5".padStart(64,"0"),size:1,locator:null}}),"mem_put");
check("byte quota ENOSPC is journaled without partial object or handle",overflow.errno==="ENOSPC"&&await k().stateDigest()===full&&JSON.stringify(k().list())===fullTable);
const direct=new QosKernel(),p=direct.createProcess({name:"quota",owner:"test",pid:"quota"}).value;
for(let i=1;i<QosKernel.QUOTA.handles;i++)assert.ok(direct.capDerive(p.pid,p.root,R.READ).ok);
const raw={schema:"qos.syscall/1",caller:p.pid,op:"cap_derive",args:{handle:p.root,rights:R.READ}};
const old=await direct.stateDigest(),result=previewCanonicalSyscall(direct,raw,p.pid,"a".repeat(64));
check("handle quota refuses allocation without changing source kernel",result.errno==="ENOSPC"&&await direct.stateDigest()===old);
const countKernel=new QosKernel();countKernel.createProcess({name:"budget",owner:"test",pid:"budget"});
for(let i=0;i<QosKernel.QUOTA.calls;i++)assert.ok(countKernel.quotaAfter(countKernel.quotaView(),"budget","cap_derive").ok);
check("committed mutation budget returns EAGAIN while cleanup remains allowed",countKernel.quotaBefore("budget","cap_derive").errno==="EAGAIN"&&countKernel.quotaBefore("budget","cap_close").ok);
console.log("PASS: qos-observe.test.mjs — "+checks+" checks");
