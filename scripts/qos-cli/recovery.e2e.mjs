// Fault injection against the real agent and real signaling server. No AI,
// chain, or production room. The only persisted state is a disposable directory.
import assert from "node:assert/strict";
import {spawn} from "node:child_process";
import {once} from "node:events";
import {mkdtemp,readFile,rm,writeFile} from "node:fs/promises";
import {createServer} from "node:net";
import {tmpdir} from "node:os";
import {join,dirname,resolve} from "node:path";
import {fileURLToPath} from "node:url";
import {setTimeout as sleep} from "node:timers/promises";
import {QOSPeer} from "./qospeer.mjs";
import {generateCapability} from "./zfa.mjs";

const here=dirname(fileURLToPath(import.meta.url));
const root=resolve(here,"../..");
const state=await mkdtemp(join(tmpdir(),"qos387-agent-"));
const room=generateCapability("room");
const roomHex=room.slice("cap:room:".length);
const transcript=join(state,"rooms",roomHex,"transcript.jsonl");
const identityPath=join(state,"identity.json");
const checks=[];
const check=(label,ok)=>{assert.ok(ok,label);checks.push(label);console.log("PASS: "+label);};
const children=new Set(), peers=new Set();
let stage="setup";
const listener=createServer();
await new Promise((ok,fail)=>{listener.once("error",fail);listener.listen(0,"127.0.0.1",ok);});
const port=listener.address().port;
await new Promise(ok=>listener.close(ok));
const signal="ws://127.0.0.1:"+port;
// Do not expose application credentials to disposable children.
const env=Object.fromEntries(["PATH","HOME","TMPDIR","TEMP","TMP","SYSTEMROOT","LD_LIBRARY_PATH","PREFIX"].filter(k=>process.env[k]!==undefined).map(k=>[k,process.env[k]]));
function child(file,args=[],extra={}){
  const p=spawn(process.execPath,[file,...args],{cwd:root,env:{...env,...extra},stdio:["ignore","pipe","pipe"]});
  const result={p,output:"",exited:false,code:null,signal:null};
  children.add(result);
  p.on("error",e=>{result.exited=true;result.output+=e.message;});
  for(const s of [p.stdout,p.stderr])s.on("data",b=>{result.output=(result.output+b.toString()).slice(-30000);});
  p.on("exit",(code,sig)=>{result.exited=true;result.code=code;result.signal=sig;});
  return result;
}
async function until(label,fn,ms=40000){
  const end=Date.now()+ms;
  while(Date.now()<end){const v=await fn();if(v)return v;await sleep(100);}
  throw Error("timeout: "+label);
}
async function stop(c){
  if(!c||c.exited)return;
  const exited=once(c.p,"exit");c.p.kill("SIGKILL");await exited;
  assert.equal(c.signal,"SIGKILL");
}
async function startSignal(){
  const c=child(join(root,"packages/signaling/dist/index.js"),[],{PORT:String(port)});
  await until("owned signaling ready",async()=>{
    assert.ok(!c.exited,"signaling exited");
    try{return (await fetch("http://127.0.0.1:"+port+"/",{signal:AbortSignal.timeout(500)})).ok;}catch{return false;}
  });
  return c;
}
async function startAgent(){
  const c=child(join(here,"agent.mjs"),["--room",room,"--signal",signal,"--role","scribe","--name","fault-scribe","--state",state,"--persist",state,"--quiet"]);
  await until("agent joins",()=>{assert.ok(!c.exited,"agent exited");return c.output.includes("signaling connected; joined room");});
  return c;
}
function makePeer(){
  const seen=[], lifecycle={opens:0,closes:0};
  const peer=new QOSPeer({signalingUrl:signal,roomId:room,peerId:generateCapability("peer"),iceServers:[],noAutoTurn:true,
    onPeerReady:()=>{},onMessage:(from,data)=>seen.push({from,data}),
    onSignalingOpen:()=>lifecycle.opens++,onSignalingClose:()=>lifecycle.closes++,onError:()=>{}});
  peers.add(peer);return {peer,seen,lifecycle};
}
const readIdentity=async()=>JSON.parse(await readFile(identityPath,"utf8"));
async function records(){
  try{return (await readFile(transcript,"utf8")).split("\n").filter(Boolean).map(s=>JSON.parse(s));}
  catch(e){if(e.code==="ENOENT")return [];throw e;}
}
const nameFrom=(client,id)=>client.seen.find(x=>x.from===id&&x.data?.kind==="name"&&x.data.name==="fault-scribe")?.data;
const textFrom=(rows,from,text)=>rows.filter(r=>r.from===from&&r.msg?.kind==="chat"&&r.msg.text===text);
try{
  stage="pre-fault";
  let server=await startSignal();
  let agent=await startAgent();
  const writer=makePeer();await writer.peer.connect();
  const initial=await readIdentity();
  const agentId=initial.peerId,anchor=initial.dyncap.anchor;
  const firstName=await until("agent name",()=>nameFrom(writer,agentId));
  check("real scribe announces its persisted dyncap identity",firstName.dyncap?.anchor===anchor);
  writer.peer.broadcast({kind:"name",name:"fault-writer"});
  writer.peer.broadcast({kind:"chat",text:"before-agent-fault"});
  await until("pre-fault transcript committed",async()=>textFrom(await records(),writer.peer.peerId,"before-agent-fault").length===1);
  check("pre-fault chat is persisted exactly once before injecting faults",true);

  stage="signaling process loss";
  await stop(server);
  await until("writer observed socket loss",()=>writer.lifecycle.closes>=1);
  await until("agent observed socket loss",()=>agent.output.includes("signaling dropped"));
  check("abrupt signaling server loss is observed by both clients",server.signal==="SIGKILL"&&!agent.exited);
  server=await startSignal();
  await until("both clients rejoin after service restart",()=>writer.lifecycle.opens>=2&&writer.peer.roster.has(agentId)&&
    (agent.output.match(/signaling connected; joined room/g)||[]).length>=2,90000);
  check("live writer and agent rejoin a replacement signaling process",true);
  writer.peer.broadcast({kind:"chat",text:"after-signaling-restart"});
  await until("post-outage chat persisted",async()=>textFrom(await records(),writer.peer.peerId,"after-signaling-restart").length===1);
  check("post-outage delivery resumes and is persisted once",true);

  stage="agent process loss";
  const before=await readIdentity();
  const committed=await records();
  await stop(agent);
  check("agent terminated by SIGKILL without graceful flush",agent.signal==="SIGKILL");
  writer.peer.disconnect();peers.delete(writer.peer);
  const oldWriter=writer.peer.peerId;
  // No browser/other peer that heard the original messages will serve history.
  agent=await startAgent();
  const restored=await readIdentity();
  check("agent recovers its peer ID and anchor after process death",restored.peerId===agentId&&restored.dyncap.anchor===anchor);
  check("persisted sequence never rolls back",restored.dyncap.seqByRoom[room]>=before.dyncap.seqByRoom[room]);
  const reader=makePeer();await reader.peer.connect();
  const newName=await until("restarted agent name",()=>nameFrom(reader,agentId));
  check("restarted agent announces the same identity with a newer sequence",newName.dyncap?.anchor===anchor&&newName.dyncap.seq>before.dyncap.seqByRoom[room]);
  const history=await until("durable history delivered to fresh reader",()=>reader.seen.find(x=>x.from===agentId&&x.data?.kind==="sync-chat"&&
    x.data.lines?.some(l=>l.text==="after-signaling-restart"))?.data);
  const wanted=["before-agent-fault","after-signaling-restart"];
  const lines=history.lines.filter(l=>wanted.includes(l.text));
  check("fresh peer recovers both committed messages once, in order",JSON.stringify(lines.map(l=>l.text))===JSON.stringify(wanted));
  check("recovered messages retain original author and timestamps",lines.every(l=>l.from===oldWriter&&l.label==="fault-writer"&&
    Date.parse(committed.find(r=>r.from===oldWriter&&r.msg?.text===l.text)?.t)===l.at));
  check("history is re-served under the restored agent anchor",history.dyncap?.anchor===anchor&&history.dyncap.seq>=newName.dyncap.seq);
  reader.peer.broadcast({kind:"chat",text:"after-agent-restart"});
  await until("new chat persisted",async()=>textFrom(await records(),reader.peer.peerId,"after-agent-restart").length===1);
  const final=await records();
  check("recovery retains committed transcript and accepts new traffic",wanted.every(t=>textFrom(final,oldWriter,t).length===1)&&
    textFrom(final,reader.peer.peerId,"after-agent-restart").length===1);
  await writeFile(join(root,"qos387-agent-evidence.json"),JSON.stringify({schema:"qos.agent-signaling-fault-witness/1",
    commit:process.env.GITHUB_SHA??null,run:process.env.GITHUB_RUN_ID??null,checks,verdict:"PASS",
    scope:"Real agent and signaling process SIGKILL/restart; persisted observed chat and dyncap continuity, post-restart delivery; no delivery guarantee during complete outage, no host-power-loss or QOS kernel journal claim"},null,2)+"\n");
}catch(e){
  console.error("Fault witness failed at "+stage+": "+e.message);
  for(const c of children)console.error(c.output.replaceAll(room,"[test-room]").slice(-2000));
  process.exitCode=1;
}finally{
  for(const p of peers)try{p.disconnect();}catch{}
  for(const c of [...children].reverse())try{await stop(c);}catch{}
  await rm(state,{recursive:true,force:true});
  // werift's timers may outlive explicit disconnect; the test owns this process.
  process.exit(process.exitCode??0);
}
