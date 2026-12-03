// Hosted browser witness using the runner's installed Chrome, not a second
// Chromium download or a simulated IndexedDB.
import assert from "node:assert/strict";
import {build} from "esbuild";
import {fileURLToPath,pathToFileURL} from "node:url";
assert.equal(process.env.GITHUB_ACTIONS,"true");
const {chromium}=await import(pathToFileURL(process.env.QOS_PLAYWRIGHT_CORE).href);
const bundle=await build({stdin:{contents:"export * from './src/group-authority.ts'; export * from './src/group-proxy.ts';",
  resolveDir:fileURLToPath(new URL("../",import.meta.url)),loader:"ts"},
  bundle:true,format:"iife",globalName:"ProxyWitness",platform:"browser",write:false});
const browser=await chromium.launch({executablePath:process.env.QOS_CHROME,headless:true,args:["--no-sandbox","--disable-dev-shm-usage"]});
try{
  const context=await browser.newContext();
  await context.route("http://127.0.0.1:19731/",r=>r.fulfill({contentType:"text/html",body:"<!doctype html><title>Proxy witness</title>"}));
  const page=await context.newPage();
  const boot=async()=>{await page.goto("http://127.0.0.1:19731/");await page.addScriptTag({content:bundle.outputFiles[0].text});};
  await boot();
  const initial=await page.evaluate(async()=>{
    const m=globalThis.ProxyWitness,h=c=>c.repeat(64),group=h("1"),id=h("2"),target=h("3"),holder=h("4");
    const db=await new Promise((ok,fail)=>{const req=indexedDB.open("qos-proxy-witness",1);
      req.onupgradeneeded=()=>req.result.createObjectStore("proxy");
      req.onsuccess=()=>ok(req.result);req.onerror=()=>fail(req.error);});
    const snapshot=await m.membershipSnapshot(group,1,[h("a"),h("b"),h("c")]);
    const owner={kind:"group",anchor:group};
    const change={owner,target,rights:0,enabled:false,expires:null};
    const action={group,snapshot:snapshot.id,nonce:"ab".repeat(16),resource:id,version:0,payloadHash:await m.proxySetPayloadHash(change)};
    const digest=await m.groupActionHash(action);
    const row={revision:0,proxy:{id,owner,holder,target,rights:1,ceiling:1,enabled:true,expires:null,version:0},
      targets:[target],admission:{snapshot,approvals:["a","b"].map(x=>({anchor:h(x),group,nonce:action.nonce,action:digest})),contested:[]},spent:[]};
    await new Promise((ok,fail)=>{const tx=db.transaction("proxy","readwrite");tx.objectStore("proxy").put(row,id);tx.oncomplete=ok;tx.onabort=()=>fail(tx.error);});
    const second=await new Promise((ok,fail)=>{const req=indexedDB.open("qos-proxy-witness",1);req.onsuccess=()=>ok(req.result);req.onerror=()=>fail(req.error);});
    const a=new m.GroupProxyCaretaker(m.indexedDbCaretaker(db,"proxy"));
    const b=new m.GroupProxyCaretaker(m.indexedDbCaretaker(second,"proxy"));
    const results=await Promise.all([a.applyGroup(action,change),b.applyGroup(action,change)]);
    const count=results.filter(x=>x.ok).length;
    db.close();second.close();
    return {count,id,holder};
  });
  assert.equal(initial.count,1,"exactly one transaction commits across independent DB connections");
  console.log("PASS: concurrent IndexedDB resource transactions commit exactly once");
  await boot(); // destroy the page heap; same profile and actual stored row
  const restored=await page.evaluate(async({id,holder})=>{
    const db=await new Promise((ok,fail)=>{const r=indexedDB.open("qos-proxy-witness",1);r.onsuccess=()=>ok(r.result);r.onerror=()=>fail(r.error);});
    const m=globalThis.ProxyWitness,store=m.indexedDbCaretaker(db,"proxy");
    const row=await store.load(id);
    const read=await new m.GroupProxyCaretaker(store).use(id,holder,1,async()=>{throw Error("revoked resource was accessed");});
    db.close();
    return {version:row.proxy.version,receiptCount:row.spent.length,enabled:row.proxy.enabled,read};
  },initial);
  assert.deepEqual(restored,{version:1,receiptCount:1,enabled:false,read:{ok:false,reason:"revoked"}});
  console.log("PASS: reload retains mutation and receipt atomically, revoked resource is not read");
}finally{await browser.close();}
