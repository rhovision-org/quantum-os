// Browser acceptance: actual app /qos + /fs UI, real OPFS, fresh page heap.
// The room is an isolated fixed test capability, not a user's room.
import assert from "node:assert/strict";
import {pathToFileURL} from "node:url";
import {writeFile} from "node:fs/promises";
assert.equal(process.env.GITHUB_ACTIONS,"true","CI-only browser witness");
assert.ok(process.env.QOS_PLAYWRIGHT_MODULE);
const {chromium}=await import(pathToFileURL(process.env.QOS_PLAYWRIGHT_MODULE).href);
const origin="https://127.0.0.1:5173",room="cap:room:03010563656127610341634101250325";
const url=origin+"/quantum-os/?signal="+encodeURIComponent("wss://127.0.0.1:5173/signal")+"#room="+room;


const browser=await chromium.launch({headless:true,args:["--no-sandbox","--disable-dev-shm-usage"]});
const context=await browser.newContext({ignoreHTTPSErrors:true});
const readerContext=await browser.newContext({ignoreHTTPSErrors:true});
const offlineContext=await browser.newContext({ignoreHTTPSErrors:true});
let rpc=0,stage="initialize";
const checks=[];
const check=(label,c)=>{assert.ok(c,label);checks.push(label);console.log("PASS: "+label);};
// All HTTP requests outside the disposable browser origin are refused. Count
// attempted RPCs during the actual local command/reload acceptance interval.
let countRpc=false;
const routeRequest=async route=>{
 const u=new URL(route.request().url());
 if(countRpc&&(u.pathname.includes("/api/")||u.pathname.startsWith("/rnode")))rpc++;
 if(u.protocol==="http:"||u.protocol==="https:"){
   if(u.origin!==origin){await route.abort();return;}
 }
 await route.continue();
};
await context.route("**/*",routeRequest);
await readerContext.route("**/*",routeRequest);
await offlineContext.route("**/*",routeRequest);
async function open(profile=context,connect=true){
 const page=await profile.newPage();
 await page.goto(url,{waitUntil:"domcontentloaded",timeout:45000});
 await page.waitForFunction(()=>document.querySelector("#my-id")?.textContent?.startsWith("cap:peer:")??false,null,{timeout:60000});
 if(!connect)return page;
 await joinRoom(page);
 return page;
}
async function joinRoom(page){
 if(!await page.locator("#status-dot").evaluate(n=>n.classList.contains("connected"))){
   await page.locator("#connect-btn").click();
 }
 await page.waitForFunction(()=>document.querySelector("#status-dot")?.classList.contains("connected")??false,null,{timeout:30000});
}
async function command(page,text,needle){
 const prior=await page.locator("#messages .msg").allTextContents();
 await page.locator("#msg-input").fill(text);
 await page.locator("#send-btn").click();
 await page.waitForFunction(({needle,previous})=>[...document.querySelectorAll("#messages .msg")].filter(n=>n.textContent?.includes(needle)).length>previous,
 {needle,previous:prior.filter(x=>x.includes(needle)).length},{timeout:30000});
 const lines=await page.locator("#messages .msg").allTextContents();
 return lines.filter(x=>x.includes(needle)).at(-1);
}

const journal=page=>page.evaluate(()=>{
 const key=Object.keys(localStorage).find(k=>k.startsWith("qos-journal-v1:")&&!k.includes(":snapshot:"));
 if(!key)throw Error("kernel journal not persisted");
 return {key,raw:localStorage.getItem(key)};
});
function receipt(line){const m=/\{.*\}(?=\s*·\s*position)/.exec(line);assert.ok(m,"missing receipt");return JSON.parse(m[0]);}
async function stat(page){
 const line=await command(page,"/stat","stat {");
 const index=line.indexOf("stat {");return JSON.parse(line.slice(index+5));
}
async function peerId(page,name){
 const peer=page.locator("#peer-list li:not(.you)").filter({hasText:name});
 await peer.waitFor({state:"attached"});
 const id=await peer.getAttribute("title");
 assert.match(id,/^cap:peer:[0-7]+$/);
 return id;
}
try{
 let page=await open();countRpc=true;
 await command(page,"/qos start recover","started");
 const ns=receipt(await command(page,"/fs init recover","syscall fs_init OK")).value.handle.id;
 stage="inspection";
 const before=await journal(page),base=await stat(page);
 await command(page,"/top","top {");
 await command(page,"/trace recover","trace digest ");
 await command(page,"/dmesg","dmesg digest ");
 check("actual inspection leaves persisted journal unchanged",(await journal(page)).raw===before.raw);
 stage="snapshot";
 const shot=await command(page,"/snapshot checkpoint","snapshot checkpoint ·");
 check("snapshot reports exact current digest",shot.includes(base.digest));
 await command(page,"/fs mkdir recover "+ns+" /new","syscall fs_mkdir OK");
 const live=await stat(page),after=await journal(page);
 check("live room advances after snapshot",live.digest!==base.digest&&after.raw!==before.raw);
 stage="restore";
 await command(page,"/restore checkpoint","restored branch checkpoint ·");
 await command(page,"/branch checkpoint | stat","[branch checkpoint] stat {");
 const branchLine=(await page.locator("#messages .msg").allTextContents()).filter(x=>x.includes("[branch checkpoint] stat {")).at(-1);
 check("actual restored branch starts at original digest",branchLine.includes(base.digest));
 await command(page,"/branch checkpoint | syscall recover | fs_mkdir | "+JSON.stringify({handle:ns,path:"/branch"}),"[branch checkpoint] syscall fs_mkdir OK");
 check("branch makes a separate canonical continuation",(await journal(page)).raw===after.raw);
 check("branch does not change live room digest",(await stat(page)).digest===live.digest);
 await command(page,"/branch checkpoint | dev bind recover unknown","recovery refused:");
 stage="reload";
 await page.close();page=await open();
 check("fresh page reloads original room not branch",(await stat(page)).digest===live.digest);
 const restored=await command(page,"/restore checkpoint","restored branch checkpoint ·");
 check("snapshot persists and verifies across page destruction",restored.includes(base.digest));
 check("restore never replaces original persisted history",(await journal(page)).raw===after.raw);
 stage="empty peer journal";
 const reader=await open(readerContext,false);
 check("independent peer starts without a local checkpoint",await reader.evaluate(()=>
   !Object.keys(localStorage).some(key=>key.startsWith("qos-journal-v1:"))));
 await joinRoom(reader);
 await reader.getByText(/^Recovered \d+ QOS events from a peer$/).waitFor({timeout:30000});
 const authorHashes=JSON.parse(after.raw).map(event=>event.hash).sort();
 const readerHashes=JSON.parse((await journal(reader)).raw).map(event=>event.hash).sort();
 check("independent peer received the same admitted event set",JSON.stringify(readerHashes)===JSON.stringify(authorHashes));
 check("independent peer reconstructed the author's state digest",(await stat(reader)).digest===live.digest);
 check("serving peer history leaves the author's journal unchanged",(await journal(page)).raw===after.raw);
 await reader.close();
 const reopened=await open(readerContext);
 check("peer-recovered journal survives a fresh page",(await stat(reopened)).digest===live.digest);
 stage="checkpoint custody";
 const trustedId=shot.match(/snapshot checkpoint · ([0-9a-f]{64}) ·/)?.[1];
 assert.ok(trustedId);
 await command(page,"/name checkpoint-author","checkpoint-author");
 await command(reopened,"/name checkpoint-custodian","checkpoint-custodian");
 const authorId=await peerId(reopened,"checkpoint-author");
 const custodianId=await peerId(page,"checkpoint-custodian");
 await command(reopened,`/qos checkpoint expect held ${trustedId} ${authorId}`,"Waiting for checkpoint held");
 await command(page,`/qos checkpoint send checkpoint ${custodianId}`,"Checkpoint queued");
 await reopened.getByText("Checkpoint received as held",{exact:false}).waitFor();
 await page.locator("#connect-btn").evaluate(button=>button.click());
 await page.waitForFunction(()=>!document.querySelector("#status-dot")?.classList.contains("connected"));
 await reopened.waitForFunction(()=>document.querySelector("#peer-count")?.textContent==="0");

 stage="offline author checkpoint";
 const fresh=await open(offlineContext);
 await command(fresh,"/name checkpoint-reader","checkpoint-reader");
 const freshId=await peerId(reopened,"checkpoint-reader");
 assert.equal(await peerId(fresh,"checkpoint-custodian"),custodianId);
 const empty=await stat(fresh);
 check("offline author's journal is absent in the fresh profile",empty.digest!==base.digest);
 await command(fresh,`/qos checkpoint expect held ${"0".repeat(64)} ${custodianId}`,"Waiting for checkpoint held");
 await command(reopened,`/qos checkpoint send held ${freshId}`,"Checkpoint queued");
 await fresh.getByText("Checkpoint refused: snapshot does not match the expected ID",{exact:false}).waitFor();
 check("a valid checkpoint with the wrong expected ID is not saved",await fresh.evaluate(()=>
   !Object.keys(localStorage).some(key=>key.endsWith(":snapshot:held"))));

 await command(fresh,`/qos checkpoint expect held ${trustedId} ${custodianId}`,"Waiting for checkpoint held");
 await command(reopened,`/qos checkpoint send held ${freshId}`,"Checkpoint queued");
 await fresh.getByText("Checkpoint received as held",{exact:false}).waitFor();
 const recovered=await command(fresh,"/restore held","restored branch held ·");
 check("custodian checkpoint restores the offline author's digest",recovered.includes(base.digest));
 const recoveredStat=await command(fresh,"/branch held | stat","[branch held] stat {");
 check("the recovered branch can be inspected with the original digest",recoveredStat.includes(base.digest));
 check("checkpoint recovery leaves the reader's live room unchanged",(await stat(fresh)).digest===empty.digest);
 stage="corrupted local journal";
 // The original author is disconnected. Damage its actual localStorage journal
 // after saving the verified checkpoint, then destroy the page heap.
 const damage=await page.evaluate(({key})=>{
   const original=localStorage.getItem(key);if(!original)throw Error("missing journal");
   const corrupt=original.slice(0,-1);
   localStorage.setItem(key,corrupt);
   const saved=localStorage.getItem(key+":snapshot:checkpoint");
   if(!saved)throw Error("missing checkpoint");
   const tampered=JSON.parse(saved);tampered.digest="0".repeat(64);
   localStorage.setItem(key+":snapshot:tampered",JSON.stringify(tampered));
   return {key,corrupt,saved};
 },{key:after.key});
 await page.close();
 // Existing room peers cannot replace the corrupted live journal on reload.
 page=await open();
 await command(page,"/qos start forbidden","live operations refused");
 check("truncated localStorage journal refuses live mutation",await page.evaluate(({key,corrupt})=>localStorage.getItem(key)===corrupt,damage));
 await command(page,"/restore tampered","recovery refused:");
 check("tampered checkpoint is refused",!(await page.locator("#messages .msg").allTextContents()).some(t=>t.includes("restored branch tampered")));
 const repaired=await command(page,"/restore checkpoint","restored branch checkpoint ·");
 check("verified snapshot restores despite corrupted live journal",repaired.includes(base.digest));
 check("isolated inspection reproduces the saved digest",(await command(page,"/branch checkpoint | stat","[branch checkpoint] stat {")).includes(base.digest));
 const continuation=await command(page,"/branch checkpoint | start local-only","started local-only");
 check("isolated continuation starts a process in the recovered branch",continuation.includes("[branch checkpoint]"));
 const branchStatus=await command(page,"/branch checkpoint | status local-only","local-only — kernel: running");
 assert.ok(branchStatus.includes("[branch checkpoint]"));
 check("branch continuation preserves corrupt journal and checkpoint bytes",await page.evaluate(({key,corrupt,saved})=>
   localStorage.getItem(key)===corrupt&&localStorage.getItem(key+":snapshot:checkpoint")===saved,damage));
 await command(page,"/stat","live operations refused");
 check("live inspection remains refused rather than returning an empty state",true);
 check("inspection and isolated recovery issue zero chain RPC",rpc===0);
 await writeFile("qos285-opfs-evidence.json",JSON.stringify({schema:"qos.recovery.browser-witness/1",commit:process.env.GITHUB_SHA,run_id:process.env.GITHUB_RUN_ID,
 base_digest:base.digest,live_digest:live.digest,chain_rpc_attempts:rpc,checks,verdict:"PASS",scope:"Browser snapshot, author journal sync, custodian recovery, and isolated recovery with corrupted localStorage; original bytes preserved"},null,2)+"\n");
}catch(e){console.error("browser recovery failed at "+stage+": "+e.name);throw e;}
finally{await offlineContext.close();await readerContext.close();await context.close();await browser.close();}
