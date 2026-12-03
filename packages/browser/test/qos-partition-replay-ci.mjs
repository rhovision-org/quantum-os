import assert from "node:assert/strict";
import {pathToFileURL} from "node:url";
import {writeFile} from "node:fs/promises";
import {deriveRoomKey,open as openEnvelope} from "../src/room-crypto.js";
import {setTimeout as sleep} from "node:timers/promises";
assert.equal(process.env.GITHUB_ACTIONS,"true","disposable CI witness only");
const {chromium}=await import(pathToFileURL(process.env.QOS_PLAYWRIGHT_MODULE).href);
const current="https://127.0.0.1:5173";
const room="cap:room:03010563656127610341634101250325";
const browser=await chromium.launch({headless:true,args:["--no-sandbox","--disable-dev-shm-usage"]});
const checks=[];
function check(label,ok){assert.ok(ok,label);checks.push(label);console.log("PASS: "+label);}
async function open(origin,name,intercept=false){
  const profile=await browser.newContext({ignoreHTTPSErrors:true});
  await profile.route("**/*",route=>{
    const u=new URL(route.request().url());
    return u.origin===origin?route.continue():route.abort();
  });
  if(intercept) await profile.routeWebSocket("**/signal",interceptSocket);
  const page=await profile.newPage();
  await page.goto(origin+"/quantum-os/?signal="+encodeURIComponent(origin.replace("https:","wss:")+"/signal")+"#room="+room,
    {waitUntil:"domcontentloaded",timeout:45000});
  await page.waitForFunction(()=>document.querySelector("#my-id")?.textContent?.startsWith("cap:peer:"),null,{timeout:60000});
  if(!await page.locator("#status-dot").evaluate(n=>n.classList.contains("connected")))await page.locator("#connect-btn").click();
  await page.waitForFunction(()=>document.querySelector("#status-dot")?.classList.contains("connected"),null,{timeout:30000});
  await command(page,"/name "+name,"name set");
  return page;
}
const messages=page=>page.locator("#messages .msg").allTextContents();
async function send(page,text){
  await page.locator("#msg-input").fill(text);await page.locator("#send-btn").click();
}
async function waitLine(page,needle,previous=0){
  await page.waitForFunction(({needle,previous})=>[...document.querySelectorAll("#messages .msg")].filter(n=>n.textContent?.includes(needle)).length>previous,
    {needle,previous},{timeout:30000});
  return (await messages(page)).filter(x=>x.includes(needle)).at(-1);
}
async function command(page,text,needle){
  const previous=(await messages(page)).filter(x=>x.includes(needle)).length;
  await send(page,text);return waitLine(page,needle,previous);
}
async function peerId(page,name){
  const peer=page.locator("#peer-list li:not(.you)").filter({hasText:name});
  await peer.waitFor({state:"attached",timeout:30000});
  const id=await peer.getAttribute("title");
  assert.match(id,/^cap:peer:[0-7]+$/);return id;
}
async function stat(page){
  const line=await command(page,"/stat","stat {");return JSON.parse(line.slice(line.indexOf("stat {")+5));
}
const journal=page=>page.evaluate(()=>{
  const key=Object.keys(localStorage).find(k=>k.startsWith("qos-journal-v1:")&&!k.includes(":snapshot:"));
  return key?JSON.parse(localStorage.getItem(key)):[];});
// Test-only, disposable room: intercept actual encrypted signaling frames.
// No production hook or alternate event reducer. Decode only the test room
// to select the exact frames to drop/repeat, preserving all other traffic.
const key=await deriveRoomKey(room);
let partition=false, pair=null, resumed=0, droppedSuspend=0,droppedStart=0,duplicatedResume=0,duplicatedBatch=0;
let routeError=null, repairContainsMissing=false, partitionedHash=null;
const droppedHashes=new Set();
function interceptSocket(ws){
  if(partition){void ws.close({code:1001,reason:"test partition"});return;}
  const server=ws.connectToServer();
  pair={ws,server};
  ws.onMessage(message=>{if(!partition)server.send(message);});
  let queue=Promise.resolve();
  server.onMessage(message=>{
    queue=queue.then(async()=>{
      if(partition)return;
      const frame=JSON.parse(typeof message==="string"?message:message.toString());
      if(frame.type==="peers"&&frame.resumed===true)resumed++;
      const event=frame.type==="data"?await openEnvelope(key,frame.from,frame.payload):null;
      if(event?.kind==="qos-event"&&event.type==="process-suspend"){
        droppedSuspend++;droppedHashes.add(event.hash);return;
      }
      if(event?.kind==="qos-event"&&event.type==="process-start"&&event.payload?.name==="partitioned"){
        droppedStart++;droppedHashes.add(event.hash);return;
      }
      ws.send(message);
      if(event?.kind==="qos-event"&&event.type==="process-resume"){
        ws.send(message);duplicatedResume++;
      }
      if(event?.kind==="qos-journal-sync"&&Array.isArray(event.events)&&
        partitionedHash!==null&&event.events.some(e=>e.hash===partitionedHash)&&
        [...droppedHashes].every(hash=>event.events.some(e=>e.hash===hash))){
        repairContainsMissing=true;ws.send(message);duplicatedBatch++;
      }
    }).catch(e=>{routeError=e;});
  });
}
async function until(label,fn,ms=30000){
  const deadline=Date.now()+ms;
  while(Date.now()<deadline){
    if(routeError)throw routeError;
    if(await fn())return;
    await sleep(100);
  }
  throw Error("timeout: "+label);
}
const hashes=events=>events.map(e=>e.hash).sort();
const connected=page=>page.locator("#status-dot").evaluate(n=>n.classList.contains("connected"));
try{
  const author=await open(current,"partition-author");
  await command(author,"/qos start shared","started shared");
  const reader=await open(current,"partition-reader",true);
  await peerId(reader,"partition-author");await peerId(author,"partition-reader");
  await waitLine(reader,"QOS events from a peer");
  const initial=await stat(author);
  check("independent profiles begin at identical kernel digest",(await stat(reader)).digest===initial.digest);
  await command(author,"/qos suspend shared","shared suspended");
  await until("suspend frame dropped",()=>droppedSuspend===1);
  await command(author,"/qos resume shared","shared resumed");
  await until("resume duplicated and admitted",async()=>duplicatedResume===1&&(await journal(reader)).some(e=>e.type==="process-resume"));
  const incomplete=await journal(reader);
  check("missing predecessor remains absent and repeated successor is admitted once",
    !incomplete.some(e=>e.type==="process-suspend")&&incomplete.filter(e=>e.type==="process-resume").length===1);
  partition=true;
  assert.ok(pair);
  await Promise.allSettled([pair.ws.close({code:1001,reason:"test partition"}),pair.server.close({code:1001,reason:"test partition"})]);
  await until("reader disconnected",async()=>!await connected(reader));
  await command(author,"/qos start partitioned","started partitioned");
  const authorBefore=await journal(author);
  const missing=authorBefore.find(e=>e.payload?.name==="partitioned");assert.ok(missing);partitionedHash=missing.hash;
  check("author commits during actual reader socket partition",!await connected(reader)&&!(await journal(reader)).some(e=>e.hash===missing.hash));
  partition=false;
  await until("reader silently resumes held signaling seat",async()=>resumed>0&&await connected(reader),45000);
  // The held seat may replay zero or more live frames; all such copies are
  // suppressed by the shim. Recovery must carry the partitioned hash itself.
  await until("bounded author replay repairs all missing hashes",async()=>repairContainsMissing&&
    JSON.stringify(hashes(await journal(reader)))===JSON.stringify(hashes(authorBefore)),45000);
  check("author replay carries the missing predecessor and partitioned event, restoring the exact event set",repairContainsMissing);
  check("duplicate repair batch does not duplicate canonical journal entries",duplicatedBatch>=1&&
    new Set(hashes(await journal(reader))).size===authorBefore.length);
  const expected=await stat(author),actual=await stat(reader);
  check("healed peer converges to the same kernel digest",expected.digest===actual.digest);
  check("repair never rewrites author journal",JSON.stringify(await journal(author))===JSON.stringify(authorBefore));
  await command(author,"/qos start postheal","started postheal");
  await until("live delivery after recovery",async()=>JSON.stringify(hashes(await journal(reader)))===JSON.stringify(hashes(await journal(author))));
  check("live traffic and digest agreement continue after healing",(await stat(reader)).digest===(await stat(author)).digest);
  assert.ifError(routeError);
  await writeFile("qos387-partition-evidence.json",JSON.stringify({schema:"qos.partition-replay-witness/1",
    candidate:process.env.GITHUB_SHA,run:process.env.GITHUB_RUN_ID,checks,verdict:"PASS",
    injected:{droppedSuspend,droppedStart,duplicatedResume,duplicatedBatch,resumed},digest:actual.digest,
    scope:"Real Chromium profiles; test-only signaling socket partition within grace, deliberate loss of live frames and duplicate replay; author online, bounded journal, no Byzantine or arbitrary partition guarantee"},null,2)+"\n");
}finally{await browser.close();}
