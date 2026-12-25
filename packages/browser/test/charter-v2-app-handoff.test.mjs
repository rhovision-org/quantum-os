import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { archiveCharter } from "../src/charter-policy.js";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { setImmediate } from "node:timers/promises";
import { transform } from "esbuild";
import { parseCharterV2PreviewRule, CHARTER_V2_PREVIEW_USAGE } from "../src/charter-v2-preview.js";
import { evaluateCharterPollGate } from "../src/charter-poll-gate.js";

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
  const poll={id:"poll",status:"closed",method:"approval",
    options:[{id:"yes",text:"Approve"},{id:"no",text:"Reject"},{id:"abstain",text:"Abstain"}],
    ballots:{local:["yes"]}};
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
    memberKeyFor:()=>"local", revAddressOf:()=>wallet, govWeights:()=>({local:2}), tallyApproval:()=>env.tally,
    evaluateCharterPollGate,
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
  assert.deepEqual(log.submit[0].charter.decisions[0].quorum,
    {yes:2,no:0,abstain:0,total:2,cast:1,eligible:2,quorumMet:true,
      ballotHash:log.submit[0].charter.decisions[0].quorum.ballotHash,
      electorateHash:log.submit[0].charter.decisions[0].quorum.electorateHash,
      weightHash:log.submit[0].charter.decisions[0].quorum.weightHash,method:"approval"});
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

test("abstention counts for quorum but is excluded from the approve/reject majority", async()=>{
  const {env,run,log,poll,group}=setup();
  group.members.third={anchor:"c".repeat(64),role:"member"};
  poll.ballots={local:["yes"],legacy:["no"],third:["abstain"]};
  env.govWeights=()=>({local:4,legacy:2,third:2});
  run(["charter","prepare-v2","issue","--rule","majority-with-quorum","--quorum","1/2"]);
  await setImmediate();
  assert.match(log.outputs.at(-1)[1],/approve=4, reject=2, abstain=2, cast=3\/3/);
  run(send); await setImmediate();
  assert.equal(log.submit.length,1);
  const evidence=log.submit[0].charter.decisions[0].quorum;
  assert.deepEqual({yes:evidence.yes,no:evidence.no,abstain:evidence.abstain,total:evidence.total,
    cast:evidence.cast,eligible:evidence.eligible,quorumMet:evidence.quorumMet,method:evidence.method},
    {yes:4,no:2,abstain:2,total:8,cast:3,eligible:3,quorumMet:true,method:"approval"});
  assert.match(evidence.ballotHash,/^[a-f0-9]{64}$/);
  assert.match(evidence.electorateHash,/^[a-f0-9]{64}$/);
  assert.match(evidence.weightHash,/^[a-f0-9]{64}$/);
});

const pollFixture = {
  id:"p",status:"closed",method:"approval",
  options:[{id:"y",text:"Approve"},{id:"n",text:"Reject"},{id:"a",text:"Abstain"}],
};
const simple = {id:"simple-majority",version:1,settings:{}};
const unitWeights = direct => Object.fromEntries([...direct].map(peer => [peer,1]));

test("missing ballots do not count as abstentions", ()=>{
  const rule={id:"majority-with-quorum",version:1,settings:{quorum:{numerator:3,denominator:4}}};
  const poll={...pollFixture,ballots:{one:["y"]}};
  const members={one:{},two:{}};
  const below=evaluateCharterPollGate(rule,poll,members,unitWeights);
  assert.equal(below.passed,false);
  assert.equal(below.reason,"quorum-not-met");
  const abstained=evaluateCharterPollGate(rule,{...poll,ballots:{one:["y"],two:["a"]}},
    members,unitWeights);
  assert.equal(abstained.passed,true);
  assert.equal(abstained.cast,2);
});

test("non-participating ballot records are omitted from the accepted snapshot", ()=>{
  const members={one:{},two:{}};
  for (const [ballots,reason] of [
    [{one:["y"],two:[]},"empty"],
    [{one:["y"],two:["y","n"]},"invalid"],
    [{one:["y"],two:["unknown"]},"invalid"],
    [{one:["y"],departed:["n"]},"ineligible"],
  ]) {
    const baseline=evaluateCharterPollGate(simple,{...pollFixture,ballots:{one:["y"]}},members,unitWeights);
    const result=evaluateCharterPollGate(simple,{...pollFixture,ballots},members,direct=>{
      assert.deepEqual([...direct],["one"]);
      return unitWeights(direct);
    });
    assert.equal(result.cast,baseline.cast);
    assert.equal(result.approve,baseline.approve);
    assert.equal(result.reject,baseline.reject);
    assert.equal(result.passed,baseline.passed);
    assert.equal(result.ballotHash,baseline.ballotHash);
    assert.equal(result.weightHash,baseline.weightHash);
    assert.equal(result.omitted[reason],1);
  }
});

test("current admissions govern accepted seat participation", ()=>{
  const members={one:{admission:"seat-one"},two:{admission:"seat-two"}};
  const ballots={one:["y"],two:["a"]};
  const verified=evaluateCharterPollGate(simple,{...pollFixture,ballots,
    ballotAdmissions:{one:"seat-one",two:"seat-two"}},members,unitWeights);
  assert.equal(verified.cast,2);
  assert.equal(verified.abstain,1);
  const stale=evaluateCharterPollGate(simple,{...pollFixture,ballots,
    ballotAdmissions:{one:"seat-one",two:"retired-seat"}},members,direct=>{
      assert.deepEqual([...direct],["one"]);
      return unitWeights(direct);
    });
  assert.equal(stale.cast,1);
  assert.equal(stale.abstain,0);
  assert.equal(stale.omitted.ineligible,1);
});

test("the resolver receives only accepted direct voters; delegated weight is not turnout", async()=>{
  const members={one:{admission:"seat-one"},two:{admission:"seat-two"},three:{admission:"seat-three"}};
  const source=readFileSync(new URL("../src/gov.ts",import.meta.url),"utf8");
  const {code}=await transform(source,{loader:"ts",target:"es2022",format:"esm"});
  const {resolveWeights,delegationMapFor,trustWeightsFor}=await import(
    "data:text/javascript;base64,"+Buffer.from(code).toString("base64"));
  const port=await transform(slice("function govWeights(", "function createGroup("),
    {loader:"ts",target:"es2022"});
  const productionWeights=new Function("resolveWeights","delegationMapFor","trustWeightsFor",
    port.code+"\nreturn govWeights;")(resolveWeights,delegationMapFor,trustWeightsFor);
  const group={members,delegations:{two:{delegate:"one"},three:{delegate:"one"}}};
  const issue={id:"issue"};
  const poll={...pollFixture,ballots:{one:["y"]},ballotAdmissions:{one:"seat-one"}};
  const result=evaluateCharterPollGate(simple,poll,members,direct=>{
    assert.deepEqual([...direct],["one"]);
    return productionWeights(group,issue,poll,direct);
  });
  assert.equal(result.cast,1);
  assert.equal(result.eligible,3);
  assert.equal(result.approve,3);
  assert.equal(result.totalWeight,3);
});

test("invalid rule, electorate, option mapping or weights still fail closed", ()=>{
  const poll={...pollFixture,ballots:{one:["y"]}};
  const members={one:{}};
  assert.throws(()=>evaluateCharterPollGate({...simple,id:"unknown"},poll,members,unitWeights));
  assert.throws(()=>evaluateCharterPollGate(simple,poll,{},unitWeights),/invalid charter poll electorate/);
  assert.throws(()=>evaluateCharterPollGate(simple,{...poll,options:[]},members,unitWeights),/ratification poll/);
  assert.throws(()=>evaluateCharterPollGate(simple,poll,members,()=>({one:-1})),/invalid vote weight/);
  assert.throws(()=>evaluateCharterPollGate(simple,poll,members,()=>({})),/invalid vote weight/);
});

test("preview displays omitted ballots without changing the accepted evidence", async()=>{
  const {env,run,log,poll}=setup();
  poll.ballots.legacy=[];
  env.govWeights=(_group,_issue,_poll,direct)=>{
    assert.deepEqual([...direct],["local"]);
    return {local:2};
  };
  run(prepare); await setImmediate();
  assert.match(log.outputs.at(-1)[1],/Omitted ballot records: empty=1, invalid=0, ineligible=0/);
  run(send); await setImmediate();
  assert.equal(log.submit.length,1);
  assert.equal(log.submit[0].charter.decisions[0].quorum.cast,1);
});

test("non-admin members remain refused under the admin default", async()=>{
  const {run,log,group}=setup();
  group.members.local.role="member";
  run(prepare); await setImmediate();
  assert.match(log.outputs.at(-1)[1],/charter handoff requires a group admin/);
  assert.equal(log.signature.length,0);
  assert.equal(log.submit.length,0);
});

test("signed quorum blocks a poll below threshold and accepts exact threshold", async()=>{
  const below=setup();
  below.run(["charter","prepare-v2","issue","--rule","majority-with-quorum","--quorum","3/4"]);
  await setImmediate();
  assert.match(below.log.outputs.at(-1)[1],/quorum-not-met/);
  assert.equal(below.log.signature.length,0);
  const exact=setup();
  exact.run(["charter","prepare-v2","issue","--rule","majority-with-quorum","--quorum","1/2"]);
  await setImmediate();
  assert.match(exact.log.outputs.at(-1)[1],/V2 PREVIEW ONLY/);
  assert.equal(exact.log.signature.length,1);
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

test("poll ballots changing after preview invalidate the handoff", async()=>{
  const {run,log,poll}=setup();
  run(prepare); await setImmediate();
  poll.ballots={local:["no"]};
  run(send); await setImmediate();
  assert.equal(log.submit.length,0);
  assert.equal(log.prompts.length,0);
  assert.match(log.outputs.at(-1)[1],/ratification changed since preview/);
});

test("same aggregate tally with different voter ballots is rejected", async()=>{
  const {env,run,log,poll,group}=setup();
  group.members.third={anchor:"c".repeat(64),role:"member"};
  group.members.fourth={anchor:"d".repeat(64),role:"member"};
  poll.ballots={local:["yes"],legacy:["yes"],third:["no"],fourth:["abstain"]};
  env.govWeights=()=>({local:1,legacy:1,third:1,fourth:1});
  run(["charter","prepare-v2","issue","--rule","majority-with-quorum","--quorum","1/2"]);
  await setImmediate();
  poll.ballots={local:["no"],legacy:["yes"],third:["yes"],fourth:["abstain"]};
  run(send); await setImmediate();
  assert.equal(log.submit.length,0);
  assert.match(log.outputs.at(-1)[1],/ratification changed since preview/);
});

test("weight changes invalidate the prepared charter even when aggregate tallies stay equal", async()=>{
  const {env,run,log,poll,group}=setup();
  group.members.third={anchor:"c".repeat(64),role:"member"};
  group.members.fourth={anchor:"d".repeat(64),role:"member"};
  poll.ballots={local:["yes"],legacy:["yes"],third:["no"],fourth:["abstain"]};
  env.govWeights=()=>({local:2,legacy:1,third:1,fourth:1});
  run(["charter","prepare-v2","issue","--rule","majority-with-quorum","--quorum","1/2"]);
  await setImmediate();
  env.govWeights=()=>({local:1,legacy:2,third:1,fourth:1});
  run(send); await setImmediate();
  assert.equal(log.submit.length,0);
  assert.match(log.outputs.at(-1)[1],/ratification changed since preview/);
});

test("membership identity changes invalidate the prepared charter", async()=>{
  const {run,log,group}=setup();
  run(prepare); await setImmediate();
  group.members.legacy.anchor="e".repeat(64);
  run(send); await setImmediate();
  assert.equal(log.submit.length,0);
  assert.equal(log.prompts.length,0);
  assert.match(log.outputs.at(-1)[1],/group membership changed since preview/);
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
