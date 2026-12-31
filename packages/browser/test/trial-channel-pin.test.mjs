import assert from "node:assert/strict";
import {test} from "node:test";
import {build} from "esbuild";
import {fileURLToPath} from "node:url";
const bundle=await build({stdin:{contents:`export * from "./src/trial-channel-pin.ts";`,
  resolveDir:fileURLToPath(new URL("../",import.meta.url)),loader:"ts"},
  bundle:true,format:"esm",platform:"node",write:false});
const {readDecisionPin,pinnedChannelFor,fetchDecisionPin,trialChannelUri,DECISION_PIN_URLS}=await import(
  "data:text/javascript;base64,"+Buffer.from(bundle.outputFiles[0].text).toString("base64"));

const genesis="ab".repeat(32);
const chain={nodeUrl:"https://playground.rhobot.net",networkId:"playground",shardId:"/playground",genesis};
const pin={schema:"rhogov.decision-registry/v1",network:"playground",endpoint:"https://playground.rhobot.net/",
  networkId:"playground",shardId:"/playground",genesisBlockHash:genesis,channels:"rho:id:abc123",
  installedBy:"1111x",installedAt:"2026-12-20T00:00:00Z"};

test("only a well-formed v1 pin is read",()=>{
  assert.equal(readDecisionPin(pin).endpoint,"https://playground.rhobot.net");
  for(const bad of [null,"x",{...pin,schema:"v2"},{...pin,genesisBlockHash:"<64 hex>"},
    {...pin,channels:"rho:id:…"},{...pin,channels:"rho:id:a) | evil"},{...pin,shardId:7}])
    assert.equal(readDecisionPin(bad),null);
});
test("a pin is used only for the chain it names",()=>{
  const p=readDecisionPin(pin);
  assert.equal(pinnedChannelFor(p,chain),"rho:id:abc123");
  assert.throws(()=>pinnedChannelFor(p,{...chain,genesis:"cd".repeat(32)}),/reset after RhoGov/);
  assert.throws(()=>pinnedChannelFor(p,{...chain,genesis:"cd".repeat(32)}),/not automatic/);
  assert.throws(()=>pinnedChannelFor(p,{...chain,shardId:"/root"}),/different chain/);
  assert.throws(()=>pinnedChannelFor(p,{...chain,nodeUrl:"https://example.invalid"}),/different chain/);
});
test("mirrors are tried in order; failures fall through",async()=>{
  const seen=[];
  const f=async(url,opts)=>{seen.push(url);assert.equal(opts.redirect,"error");assert.equal(opts.cache,"no-store");
    if(url===DECISION_PIN_URLS[0])return Response.json({},{status:404});
    return Response.json(pin);};
  assert.equal((await fetchDecisionPin(f)).channels,"rho:id:abc123");
  assert.deepEqual(seen,[...DECISION_PIN_URLS]);
  assert.equal(await fetchDecisionPin(async()=>{throw Error("offline");}),null);
  assert.equal(await fetchDecisionPin(async()=>Response.json({schema:"other"})),null);
});
test("configured URI wins; no pin or another node refuses",async()=>{
  const never=async()=>{throw Error("must not fetch");};
  assert.equal(await trialChannelUri("rho:id:mine",chain,never),"rho:id:mine");
  await assert.rejects(trialChannelUri(undefined,{...chain,nodeUrl:"https://example.invalid"},never),/No Channel\/2 URI/);
  await assert.rejects(trialChannelUri(undefined,chain,async()=>Response.json({},{status:404})),/not published yet/);
  assert.equal(await trialChannelUri(undefined,chain,async()=>Response.json(pin)),"rho:id:abc123");
});
