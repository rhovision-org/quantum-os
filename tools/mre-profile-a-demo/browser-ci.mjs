import assert from "node:assert/strict";
import { createServer } from "node:http";
import { readFile, writeFile } from "node:fs/promises";
import { createHash } from "node:crypto";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";

const root = resolve(process.argv[2]);
const out = resolve(process.argv[3]);
const pwPath = process.env.MRE_PLAYWRIGHT_MODULE;
assert.ok(pwPath, "Pinned Playwright module path required");
const { chromium } = await import(pathToFileURL(pwPath).href);

const prefix = "/tools/mre-profile-a-demo/";
const routes = new Map([
  [prefix, ["tools/mre-profile-a-demo/index.html", "text/html"]],
  [prefix+"demo.mjs", ["tools/mre-profile-a-demo/demo.mjs", "text/javascript"]],
  [prefix+"conformance.mjs", ["tools/mre-profile-a-demo/conformance.mjs", "text/javascript"]],
  [prefix+"generated/mre_core.js", ["tools/mre-profile-a-demo/generated/mre_core.js", "text/javascript"]],
  [prefix+"generated/mre_core_bg.wasm", ["tools/mre-profile-a-demo/generated/mre_core_bg.wasm", "application/wasm"]],
  ["/crates/mre-core/tests/qlf_vectors.json", ["crates/mre-core/tests/qlf_vectors.json", "application/json"]],
]);
const digest = bytes => createHash("sha256").update(bytes).digest("hex");
const loaded = new Map();
for (const [url,[file,type]] of routes) loaded.set(url,{bytes:await readFile(resolve(root,file)),type});
const vectorBytes=loaded.get("/crates/mre-core/tests/qlf_vectors.json").bytes;
const vectorSha=digest(vectorBytes);
assert.equal(vectorSha,"99b85c395e792eed8b30708d493c03f87d778965634b6db449a04d77759d832f","Official fixture pin");
assert.equal(JSON.parse(vectorBytes).vectors.length,12);
const wasm=loaded.get(prefix+"generated/mre_core_bg.wasm").bytes;
assert.ok(WebAssembly.validate(wasm),"Actual generated WASM binary required");
const counts=new Map();
const server=createServer((req,res)=>{
  const match=req.method==="GET" && loaded.get(req.url);
  if (!match) {res.writeHead(404);res.end();return;}
  counts.set(req.url,(counts.get(req.url)||0)+1);
  res.writeHead(200,{"Content-Type":match.type,"Cache-Control":"no-store"});
  res.end(match.bytes);
});
await new Promise((ok,bad)=>{server.once("error",bad);server.listen(0,"127.0.0.1",ok);});
let browser;
try {
  const origin="http://127.0.0.1:"+server.address().port;
  browser=await chromium.launch({headless:true,args:["--disable-background-networking"]});
  const context=await browser.newContext({serviceWorkers:"block"});
  const external=[];
  await context.route("**/*",route=>{
    if(new URL(route.request().url()).origin===origin) return route.continue();
    external.push("non-loopback");
    return route.abort();
  });
  const page=await context.newPage();
  await page.goto(origin+prefix);
  await page.locator("#p").fill("1/2");
  await page.locator("#a").fill("3/4");
  await page.locator("#b").fill("1/4");
  await page.locator("#calculate").click();
  await page.waitForFunction(()=>document.querySelector("#status").textContent.startsWith("Exact rational result")||document.querySelector("#status").textContent.startsWith("Not qualified"),undefined,{timeout:30000});
  assert.equal(await page.locator("#status").textContent(),"Exact rational result from generated WASM");
  const single=JSON.parse(await page.locator("#output").textContent());
  assert.deepEqual(single,{evidence:"1/2",posteriorGivenE:"3/4",posteriorGivenNotE:"1/4"});
  await page.locator("#vectors").click();
  await page.waitForFunction(()=>["PASS:","FAIL:","Not qualified"].some(p=>document.querySelector("#status").textContent.startsWith(p)),undefined,{timeout:30000});
  assert.equal(await page.locator("#status").textContent(),"PASS: 12/12 exact rational vectors in web WASM");
  const results=JSON.parse(await page.locator("#output").textContent());
  assert.deepEqual(results,{total:12,passed:12,failures:[]});
  assert.ok(counts.get(prefix+"generated/mre_core_bg.wasm")>0,"Web WASM served to Chromium");
  assert.ok(counts.get(prefix+"generated/mre_core.js")>0,"Generated glue served to Chromium");
  assert.ok(counts.get("/crates/mre-core/tests/qlf_vectors.json")>0,"Pinned vectors served to Chromium");
  assert.equal(external.length,0,"No external demo requests");
  const receipt={source:"7dc78f0d569fd67fa92785871f2d44285080f043",vectorSha256:vectorSha,wasmSha256:digest(wasm),browser:browser.version(),synthetic:{prior:"1/2",likelihoodGivenH:"3/4",likelihoodGivenNotH:"1/4",...single},vectors:results,scope:"standalone browser display; no room, state or governance integration"};
  await writeFile(out,JSON.stringify(receipt,null,2)+"\n",{flag:"wx"});
  console.log("PASS: actual Chromium web WASM Profile A 12/12 exact vectors");
  await context.close();
} finally {
  try {if(browser)await browser.close();} finally {await new Promise(ok=>server.close(ok));}
}
