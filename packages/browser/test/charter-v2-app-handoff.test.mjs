import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { archiveCharter } from "../src/charter-policy.js";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { setImmediate } from "node:timers/promises";
import { transform } from "esbuild";
import { parseCharterV2PreviewRule, CHARTER_V2_PREVIEW_USAGE } from "../src/charter-v2-preview.js";

// Run the exact production slash-command branch with deterministic app ports.
// The separate backend suite owns protocol, signature and journal coverage.
const app = readFileSync(new URL("../src/app.ts", import.meta.url), "utf8");
const slice = (from, to) => {
  const start = app.indexOf(from), end = app.indexOf(to, start + 1);
  assert.ok(start >= 0 && end > start, "production charter branch available");
  return app.slice(start, end);
};
const declarations = slice("type SuccessCharterV2 = ", "// Macros are a per-BROWSER store");
const command = slice('        if (verb === "charter") {', '        if (verb === "install") {');
const {code} = await transform(declarations + "\nconst run = (parts: string[]) => { do {\n"
  + command + "\n} while (false); };", {loader:"ts", target:"es2022"});
const fixture = new Function("env", "with (env) {\n" + code + "\nreturn run;\n}");

const v2Hash = "2".repeat(64), wrongHash = "3".repeat(64), v1Hash = "1".repeat(64);
const anchor = "a".repeat(64), legacyAnchor = "b".repeat(64);
const wallet = "revLocal", nodeUrl = "https://example.invalid", locator = "urn:sha256:" + wrongHash;
const groupUri = "rho:id:group", issueUri = "rho:id:issue";
const chosenRule = {id:"majority-with-quorum", version:1, settings:{quorum:{numerator:1, denominator:4}}};
const prepare = ["charter","prepare-v2","issue","--rule","majority-with-quorum","--quorum","1/4"];
const send = ["charter","handoff-v2",v2Hash];
function setup() {
  const cfg={url:nodeUrl,key:"dev-only",phloPrice:1,phloLimit:321};
  const refs={group:groupUri,issue:issueUri};
  const group={id:"g",name:"Room charter",members:{
    local:{anchor,revAddr:wallet,role:"admin"},
    legacy:{anchor:legacyAnchor,role:"member"}, // No wallet: not a trusted signer.
  },chain:refs,issues:[{id:"issue",title:"Adopt charter",pollId:"poll"}]};
  const poll={id:"poll",status:"closed",method:"approval",options:[{id:"yes",text:"Approve"},{id:"no",text:"Reject"}]};
  const room={roomId:"origin"}, other={roomId:"other"};
  const log={outputs:[],prompts:[],archives:[],journal:[],metadata:[],submit:[],signature:[]};
  const rg={group:{members:{[wallet]:true},admins:{[wallet]:true}}};
  const identity={networkId:"n",shardId:"s",genesis:"f".repeat(64)};
  const env={
    g:group,verb:"charter",cfg,refs,meAnchor:anchor,meId:"local",activeRoom:room,
    dyncapState:{anchor,seqByRoom:{origin:7}},groupStore:new Map([[group.id,group]]),pollStore:new Map([[poll.id,poll]]),
    tally:{counts:{yes:2,no:0},totalBallots:2},confirm:true,
    sys:(v)=>log.outputs.push([env.activeRoom.roomId,v]),
    addMessage:(_who,v)=>log.outputs.push([env.activeRoom.roomId,v]),
    loadNodeConfig:()=>cfg, myPeerId:()=>"local", isAdmin:()=>group.members.local.role==="admin",
    memberKeyFor:()=>"local", revAddressOf:()=>wallet, govWeights:()=>({}), tallyApproval:()=>env.tally,
    charterPreviewTarget:(cfg,refs,w)=>({nodeUrl:cfg.url,groupUri:refs.group,issueUri:refs.issue,wallet:w,
      phloLimit:cfg.phloLimit,phloPrice:cfg.phloPrice}),
    assertCharterPreviewTarget:(old,now)=>assert.deepEqual(now,old,"target changed"),
    parseCharterV2PreviewRule, CHARTER_V2_PREVIEW_USAGE,
    projectLegacySuccessCharterBody:()=>({}),
    readCharterPublicationIdentity:async()=>identity, readRhoGovGroup:async()=>rg,
    projectCharterInput:(input)=>({...input,schema:"success-charter/1",version:1}),
    buildQosCharterV2:(body,rule)=>({content:{...body,schema:"success-charter/2",version:2,charterRule:rule},charterHash:v2Hash}),
    signCharterAuthorization:(h)=>{log.signature.push(h);return "fixture-signature";},
    verifyCharterAuthorizations:()=>({valid:true}),
    validateSuccessCharter:async()=>({ok:true}),
    charterProposalId:(h)=>"success-charter-"+h,
    encodeQosCharterReferenceV2:(charter)=>({reference:{rule:charter.charterRule,locator},title:"fixture-v2-title"}),
    opening:(_charter,voters)=>({voters,title:"fixture-v1-title",locator:"urn:sha256:"+v1Hash}),
    window:{confirm:(p)=>{log.prompts.push(p);return env.confirm;}},
    archiveCharter:(charter,target)=>{log.archives.push([charter,target]);},
    submitDurableCharter:async(_cfg,term,target,identity,g,h,l,current)=>{
      current(); log.journal.push({term,target,identity,g,h,l}); return {sig:"fixture",ok:true};
    },
    submitCharter:async(url,uri,charter,dispatch,opts)=>{
      log.submit.push({url,uri,charter,opts}); await dispatch("fixture-exact-term",identity.genesis);
      return {status:"pending",storedHash:charter.charterHash};
    },
    saveGroups:()=>{},refreshGroupCard:()=>{},signedBroadcast:(v)=>log.metadata.push(v),
  };
  return {env,run:fixture(env),log,group,poll,room,other};
}

test("plain prepare signs the V2 preset, supports overrides and refuses malformed replacements", async()=>{
  const {run,log}=setup();
  run(["charter","prepare","issue"]); await setImmediate();
  assert.match(log.outputs.at(-1)[1],/Signed rule: .*simple-majority/);
  run(send); await setImmediate();
  assert.deepEqual(log.submit[0].charter.charterRule,{id:"simple-majority",version:1,settings:{}});
  const next=setup();
  next.run(["charter","prepare",...prepare.slice(2)]); await setImmediate();
  assert.ok(next.log.outputs.at(-1)[1].includes(JSON.stringify(chosenRule)));
  next.run(["charter","prepare","issue","--rule","invalid"]);
  next.run(send); await setImmediate();
  assert.equal(next.log.submit.length,0);
  assert.deepEqual(next.log.signature,[v2Hash]);
});

test("explicit V2 preview then hash-confirmed handoff selects one unchanged rule and one journal", async()=>{
  const {env,run,log,group}=setup();
  run(["charter","prepare","issue"]); await setImmediate();
  run(prepare); await setImmediate();
  assert.deepEqual(log.signature,[v2Hash,v2Hash]);
  assert.equal(log.submit.length,0);
  assert.match(log.outputs.at(-1)[1],/V2 PREVIEW ONLY/);
  run(["charter","handoff"]); run(["charter","handoff-v2",wrongHash]); await setImmediate();
  assert.equal(log.prompts.length,0);
  assert.equal(log.submit.length,0);
  env.confirm=false;
  run(send); await setImmediate();
  assert.equal(log.submit.length,0);
  assert.match(log.prompts.at(-1),/Signed rule: /);
  assert.ok(log.prompts.at(-1).includes(JSON.stringify(chosenRule)));
  assert.ok(log.prompts.at(-1).includes(v2Hash));
  env.confirm=true;
  run(send); run(send); await setImmediate();
  assert.equal(log.submit.length,1);
  assert.deepEqual(log.submit[0].charter.charterRule,chosenRule);
  assert.deepEqual(log.submit[0].opts.trustedMembers,[{anchor,revAddr:wallet,role:"admin"}]);
  assert.deepEqual(log.submit[0].opts.voters,[wallet]);
  assert.equal(log.submit[0].opts.projectLegacy,env.projectLegacySuccessCharterBody);
  assert.equal(log.archives.length,1);
  assert.equal(log.archives[0][1],locator);
  assert.equal(log.journal.length,1);
  assert.equal(log.journal[0].l,locator);
  assert.equal(log.journal[0].h,v2Hash);
  assert.equal(group.chain.charterHash,v2Hash);
  assert.equal(log.metadata.length,1);
  run(["charter","handoff"]); await setImmediate();
  assert.equal(log.submit.length,1,"legacy handoff never submits");
});

test("a changed poll or room prevents V2 signing/submission after async preflight", async()=>{
  const {env,run,log,poll,other}=setup();
  run(prepare); await setImmediate();
  poll.status="open";
  run(send); await setImmediate();
  assert.equal(log.prompts.length,0);
  assert.equal(log.submit.length,0);
  poll.status="closed";
  env.submitCharter=async(_url,_uri,_charter,dispatch)=>{
    env.activeRoom=other;
    return dispatch("fixture", "f".repeat(64));
  };
  run(send); await setImmediate();
  assert.equal(log.prompts.length,1);
  assert.equal(log.archives.length,0);
  assert.equal(log.journal.length,0);
  assert.ok(log.outputs.every(([room])=>room==="origin"),"no result/error enters the new room");
});

test("unknown outcome never retries or mutates metadata", async()=>{
  const {env,run,log}=setup();
  run(prepare); await setImmediate();
  env.submitCharter=async(_url,_uri,_charter,dispatch)=>{
    await dispatch("exact", "f".repeat(64));
    return {status:"unknown",reason:"fixture has no confirmed read-back"};
  };
  run(send); await setImmediate();
  assert.equal(log.journal.length,1);
  assert.equal(log.metadata.length,0);
  assert.ok(log.outputs.at(-1)[1].includes("/gov chain charter status "+v2Hash));
  run(send); await setImmediate();
  assert.equal(log.journal.length,1);
});

test("exact-hash local export downloads canonical signed artifact only; it does not send or consume the draft", async()=>{
  const {env,run,log,room,other}=setup();
  const canonical=v=>Array.isArray(v) ? "["+v.map(canonical).join(",")+"]"
    : v && typeof v==="object" ? "{"+Object.keys(v).sort().map(k=>JSON.stringify(k)+":"+canonical(v[k])).join(",")+"}"
      : JSON.stringify(v);
  const digest=text=>createHash("sha256").update(text).digest("hex");
  let expected, actualLocator, blob, clicked=0, removed=0, revoked=0;
  env.encodeQosCharterReferenceV2=charter=>{
    expected=canonical(charter);
    actualLocator="urn:sha256:"+digest(expected);
    return {reference:{rule:charter.charterRule,locator:actualLocator},title:"fixture-v2-title"};
  };
  const legacyArchive=env.archiveCharter;
  env.archiveCharter=(charter,ref,storage)=>{
    if (storage) archiveCharter(charter,ref,storage);
    else legacyArchive(charter,ref);
  };
  env.URL={
    createObjectURL: b=>{blob=b;return "blob:fixture";},
    revokeObjectURL: href=>{assert.equal(href,"blob:fixture");revoked++;},
  };
  const link={href:"",download:"",click:()=>{clicked++;},remove:()=>{removed++;}};
  env.document={createElement:tag=>{assert.equal(tag,"a");return link;},
    body:{appendChild:node=>assert.equal(node,link)}};
  env.setTimeout=(fn,ms)=>{assert.equal(ms,10_000);fn();};
  run(prepare); await setImmediate();
  run(["charter","export-v2",wrongHash]);
  env.activeRoom=other;
  run(["charter","export-v2",v2Hash]);
  env.activeRoom=room;
  env.dyncapState.anchor=legacyAnchor;
  run(["charter","export-v2",v2Hash]);
  env.dyncapState.anchor=anchor;
  assert.equal(clicked,0);
  run(["charter","export-v2",v2Hash]);
  assert.equal(clicked,1);
  assert.equal(removed,1);
  assert.equal(revoked,1);
  assert.equal(link.download,"success-charter-v2-"+v2Hash+".json");
  assert.equal(blob.type,"application/json");
  const bytes=await blob.text();
  assert.equal(bytes,expected);
  assert.equal("urn:sha256:"+digest(bytes),actualLocator);
  const exported=JSON.parse(bytes);
  assert.equal(exported.schema,"success-charter/2");
  assert.deepEqual(exported.charterRule,chosenRule);
  assert.deepEqual(exported.signatures,["fixture-signature"]);
  assert.equal(exported.charterHash,v2Hash);
  assert.ok(!Object.hasOwn(exported,"data")&&!Object.hasOwn(exported,"key")&&!Object.hasOwn(exported,"locator"));
  assert.equal(log.prompts.length,0);
  assert.equal(log.archives.length,0,"no persistent archive");
  assert.equal(log.submit.length,0);
  assert.equal(log.journal.length,0);
  assert.equal(log.metadata.length,0);
  assert.ok(log.outputs.every(([,line])=>!line.includes("fixture-signature")));
  run(send); await setImmediate();
  assert.equal(log.submit.length,1,"local export retains the same usable draft");
  assert.equal(log.archives[0][1],actualLocator);
});
