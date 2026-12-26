// Local Chromium component smoke. The success path supplies recorded fixture data,
// not a substitute for actual WASM qualification; the real unavailable path is checked.
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { spawn } from "node:child_process";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { createHash } from "node:crypto";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const esbuild = process.env.MRE_ESBUILD_MODULE
  ? await import(pathToFileURL(process.env.MRE_ESBUILD_MODULE).href)
  : await import("esbuild");
const compile = esbuild.build ?? esbuild.default.build;
const bundle = await compile({
  entryPoints: [fileURLToPath(new URL("../src/mre-profile-a-preview.ts", import.meta.url))],
  write: false, bundle: true, format: "esm", platform: "browser", target: "es2022",
});
const real = process.env.MRE_PROFILE_A_REAL_WASM === "1";
const assets = new Map();
if (real) {
  for (const [name,type] of [["mre_core.js","text/javascript"],["mre_core_bg.wasm","application/wasm"]]) {
    const bytes=await readFile(new URL("../public/mre-profile-a/"+name,import.meta.url));
    assets.set("/mre-profile-a/"+name,{bytes,type});
  }
  const vectors=await readFile(new URL("../../../crates/mre-core/tests/qlf_vectors.json",import.meta.url));
  assert.equal(createHash("sha256").update(vectors).digest("hex"),"99b85c395e792eed8b30708d493c03f87d778965634b6db449a04d77759d832f");
  assert.ok(WebAssembly.validate(assets.get("/mre-profile-a/mre_core_bg.wasm").bytes));
  assets.set("/vectors.json",{bytes:vectors,type:"application/json"});
}
const html = `<!doctype html><meta charset="utf-8"><body data-result="PENDING"><pre id="receipt"></pre>
<script type="module">
import { openMreProfileAPreview } from "./component.js";
const real = ${JSON.stringify(real)};
const ok = (check, label) => { if (!check) throw new Error(label); };
const until = async (f) => {
  for (let i=0;i<100 && !f();i++) await new Promise(r=>setTimeout(r,20));
  ok(f(),"Timed out waiting for component state");
};
const button = (dialog,text) => [...dialog.querySelectorAll("button")].find(e=>e.textContent===text);
const status = dialog => dialog.querySelector('[role="status"]').textContent;
const result = dialog => dialog.querySelector('[aria-label="Profile A result"]').textContent;
try {
  const storageBefore=JSON.stringify({...localStorage});
  let loaderCalls=0, calls=[];
  openMreProfileAPreview(async()=>{
    loaderCalls++;
    return (...args)=>{
      calls.push(args);
      // Recorded exact results for this one explicit synthetic fixture.
      return JSON.stringify({evidence:"1/2",posteriorGivenE:"3/4",posteriorGivenNotE:"1/4"});
    };
  });
  const dialog=document.querySelector("#mre-profile-a-preview");
  ok(dialog.open && loaderCalls===0,"Preview must not compute on open");
  const fields=[...dialog.querySelectorAll("input")];
  ok(fields.length===3,"Three independent probability fields");
  ok(fields.map(e=>e.value).join(",")==="1/2,3/4,1/4","Synthetic defaults");
  button(dialog,"Calculate example").click();
  await until(()=>status(dialog).startsWith("Exact rational"));
  ok(JSON.stringify(calls)==='[["1/2","3/4","1/4"]]',"Pass exact strings to injected fixture binding");
  ok(result(dialog)==="P(E) = 1/2\\nP(H | E) = 3/4\\nP(H | not E) = 1/4","Exact display text");
  fields[0].value="not numeric";
  button(dialog,"Calculate example").click();
  ok(status(dialog).startsWith("Enter three") && !result(dialog) && calls.length===1,"Invalid syntax does not calculate");
  button(dialog,"Close").click();
  await until(()=>!document.querySelector("#mre-profile-a-preview"));

  if (real) {
    // Genuine production loader against built web WASM and unchanged QLF vectors.
    const {vectors} = await (await fetch("/vectors.json")).json();
    ok(vectors.length===12,"Pinned vector count");
    openMreProfileAPreview();
    const live=document.querySelector("#mre-profile-a-preview");
    const inputs=[...live.querySelectorAll("input")];
    for (const v of vectors) {
      [inputs[0].value,inputs[1].value,inputs[2].value]=[v.prior,v.p_E_given_H,v.p_E_given_notH];
      button(live,"Calculate example").click();
      await until(()=>status(live).startsWith("Exact rational") || status(live).startsWith("Not calculated:"));
      ok(status(live).startsWith("Exact rational"),"Real WASM failed: "+v.name);
      const expected="P(E) = "+v.evidence+"\\nP(H | E) = "+v.posterior_given_E+
        "\\nP(H | not E) = "+(v.posterior_given_notE===null?"undefined":v.posterior_given_notE);
      ok(result(live)===expected,"Exact vector display mismatch: "+v.name);
    }
    button(live,"Close").click();
    await until(()=>!document.querySelector("#mre-profile-a-preview"));
  } else {
    // Exercise the actual loader when generated WASM is absent. No fallback.
    openMreProfileAPreview();
    const unavailable=document.querySelector("#mre-profile-a-preview");
    button(unavailable,"Calculate example").click();
    await until(()=>status(unavailable).startsWith("Not calculated:"));
    ok(status(unavailable).includes("not installed") && result(unavailable)==="","Unavailable WASM must fail visibly");
    button(unavailable,"Close").click();
    await until(()=>!document.querySelector("#mre-profile-a-preview"));
  }
  ok(JSON.stringify({...localStorage})===storageBefore,"No local storage mutation");
  document.body.dataset.result="PASS";
  document.querySelector("#receipt").textContent=real?"PASS: actual component web WASM 12/12 vectors":"PASS: component fixture path and actual missing-WASM path; no WASM computation";
} catch (error) {
  document.body.dataset.result="FAIL";
  document.querySelector("#receipt").textContent=String(error);
}
</script>`;
let missingWasm=0;
const served=new Set();
const server=createServer((req,res)=>{
  if (req.url==="/") {
    res.writeHead(200,{"Content-Type":"text/html"});res.end(html);
  } else if (req.url==="/component.js") {
    res.writeHead(200,{"Content-Type":"text/javascript"});res.end(bundle.outputFiles[0].contents);
  } else if (assets.has(req.url)) {
    const asset=assets.get(req.url);served.add(req.url);res.writeHead(200,{"Content-Type":asset.type});res.end(asset.bytes);
  } else {
    if(req.url==="/mre-profile-a/mre_core_bg.wasm")missingWasm++;
    res.writeHead(404);res.end();
  }
});
await new Promise((ok,bad)=>{server.once("error",bad);server.listen(0,"127.0.0.1",ok);});
const origin="http://127.0.0.1:"+server.address().port;
let profile, browser;
try {
  let dom;
  if (process.env.MRE_CHROMIUM_DRIVER === "playwright") {
    // Use the supported headless browser launcher instead of manually invoking
    // Playwright's headed browser binary. Keep the Chromium sandbox enabled.
    const { chromium }=await import("@playwright/test");
    browser=await chromium.launch({headless:true,chromiumSandbox:true,args:["--disable-background-networking"]});
    const context=await browser.newContext({serviceWorkers:"block"});
    let externalRequests=0;
    await context.route("**/*",route=>{
      if(new URL(route.request().url()).origin===origin) return route.continue();
      externalRequests++;
      return route.abort();
    });
    const page=await context.newPage();
    await page.goto(origin+"/");
    await page.waitForFunction(()=>["PASS","FAIL"].includes(document.body.dataset.result),undefined,{timeout:40000});
    dom=await page.content();
    assert.equal(externalRequests,0,"No non-loopback browser requests");
    await context.close();
  } else {
    profile=await mkdtemp(join(tmpdir(),"mre-profile-preview-test-"));
    const binary=process.env.MRE_CHROMIUM_BIN ?? "chromium-browser";
    const child=spawn(binary,["--headless","--disable-background-networking","--user-data-dir="+profile,
      "--virtual-time-budget=16000","--dump-dom",origin+"/"],{stdio:["ignore","pipe","pipe"]});
    let stdout="",err="";
    child.stdout.on("data",data=>{stdout+=String(data);});
    child.stderr.on("data",data=>{err+=String(data);});
    const timer=setTimeout(()=>child.kill(),40000);
    let outcome;
    try { outcome=await new Promise((ok,bad)=>{child.once("error",bad);child.once("close",(code,signal)=>ok({code,signal}));}); }
    finally {clearTimeout(timer);}
    assert.equal(outcome.code,0,"Browser exit "+JSON.stringify(outcome)+"\n"+err.slice(0,2500)+"\n...\n"+err.slice(-2500));
    dom=stdout;
  }
  assert.match(dom,/data-result="PASS"/,dom.slice(0,1800));
  if(real) {
    assert.match(dom,/PASS: actual component web WASM 12\/12 vectors/);
    assert.equal(missingWasm,0);
    for(const resource of assets.keys())assert.ok(served.has(resource),"Expected browser resource: "+resource);
    console.log("PASS Chromium: actual product component web WASM 12/12 exact vectors");
  } else {
    assert.match(dom,/PASS: component fixture path and actual missing-WASM path/);
    assert.equal(missingWasm,1);
    console.log("PASS Chromium: fixture UI, explicit input, reject malformed input, remove on close, no localStorage changes, actual missing-WASM visible failure. Not a WASM calculation test.");
  }
} finally {
  try {if(browser)await browser.close();}
  finally {
    await new Promise(ok=>server.close(ok));
    if(profile)await rm(profile,{recursive:true,force:true});
  }
}
