import assert from "node:assert/strict";
import {pathToFileURL} from "node:url";
import {writeFile} from "node:fs/promises";
assert.equal(process.env.GITHUB_ACTIONS,"true","disposable CI witness only");
const {chromium}=await import(pathToFileURL(process.env.QOS_PLAYWRIGHT_MODULE).href);
const current="https://127.0.0.1:5173", legacy="https://127.0.0.1:5174";
const room="cap:room:03010563656127610341634101250325";
const browser=await chromium.launch({headless:true,args:["--no-sandbox","--disable-dev-shm-usage"]});
const checks=[];
function check(label,ok){assert.ok(ok,label);checks.push(label);console.log("PASS: "+label);}
async function open(origin,name){
  const profile=await browser.newContext({ignoreHTTPSErrors:true});
  await profile.route("**/*",route=>{
    const u=new URL(route.request().url());
    return u.origin===origin?route.continue():route.abort();
  });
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
try{
  const author=await open(current,"new-author");
  await command(author,"/qos start historical","started historical");
  const base=await stat(author);
  const shot=await command(author,"/snapshot historical","snapshot historical ·");
  const checkpointId=shot.match(/snapshot historical · ([0-9a-f]{64}) ·/)?.[1];assert.ok(checkpointId);
  const old=await open(legacy,"legacy-reader");
  const oldId=await peerId(author,"legacy-reader");
  await peerId(old,"new-author");
  await command(author,"/qos checkpoint send historical "+oldId,"Checkpoint refused:");
  await send(author,"current-to-legacy-chat");await waitLine(old,"current-to-legacy-chat");
  await send(old,"legacy-to-current-chat");await waitLine(author,"legacy-to-current-chat");
  check("bidirectional conversation across independently built versions",true);
  await command(author,"/qos start newlive","started newlive");
  await waitLine(old,"started newlive");
  const oldJournal=await journal(old);
  const currentJournal=await journal(author);
  check("legacy receives the new live QOS event",oldJournal.some(e=>currentJournal.some(a=>a.hash===e.hash)));
  check("legacy receives no pre-join author journal",!oldJournal.some(e=>e.payload?.name==="historical")&&
    !(await messages(old)).some(m=>/qos-journal-sync|qos-checkpoint|qos-recovery-ready/.test(m)));
  const reader=await open(current,"new-reader");
  const readerId=await peerId(author,"new-reader");
  const authorId=await peerId(reader,"new-author");
  await waitLine(reader,"QOS events from a peer");
  check("new reader recovers exact author event set",JSON.stringify((await journal(reader)).map(e=>e.hash).sort())===
    JSON.stringify((await journal(author)).map(e=>e.hash).sort()));
  const live=await stat(reader);
  check("new reader reconstructs the author digest",(await stat(author)).digest===live.digest);
  await command(reader,"/qos checkpoint expect held "+checkpointId+" "+authorId,"Waiting for checkpoint held");
  await command(author,"/qos checkpoint send historical "+readerId,"Checkpoint queued");
  await waitLine(reader,"Checkpoint received as held");
  check("negotiated checkpoint restores original digest",(await command(reader,"/restore held","restored branch held ·")).includes(base.digest));
  check("checkpoint restore preserves the live digest",(await stat(reader)).digest===live.digest);
  await command(old,"/qos start oldlive","started oldlive");
  await waitLine(author,"started oldlive");await waitLine(reader,"started oldlive");
  check("legacy-origin live event reaches both new peers",true);
  check("legacy chat remains free of unknown recovery envelopes",!(await messages(old)).some(m=>/qos-journal-sync|qos-checkpoint|qos-recovery-ready/.test(m)));
  await writeFile("qos387-mixed-evidence.json",JSON.stringify({schema:"qos.mixed-recovery-witness/1",
    candidate:process.env.GITHUB_SHA,legacy:process.env.QOS_LEGACY_SHA,run:process.env.GITHUB_RUN_ID,checks,verdict:"PASS",
    scope:"Unmodified pinned legacy browser with two candidate browsers, one disposable room and shared signaling; no production or hostile-peer claim"},null,2)+"\n");
}finally{await browser.close();}
