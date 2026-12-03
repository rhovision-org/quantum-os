import assert from "node:assert/strict";
import {test} from "node:test";
import {build} from "esbuild";
import {fileURLToPath} from "node:url";
const bundle=await build({entryPoints:[fileURLToPath(new URL("../src/group-authority.ts",import.meta.url))],
  bundle:true,format:"esm",platform:"node",write:false});
const {membershipSnapshot,groupActionHash,proxySetPayloadHash,authorizeGroupAction}=await import(
  "data:text/javascript;base64,"+Buffer.from(bundle.outputFiles[0].text).toString("base64"));
const h=n=>n.repeat(64), [a,b,c,d,e]=["a","b","c","d","e"].map(h);
const group=h("1"),resource=h("2"),nonce="ab".repeat(16);
const members=[a,b,c,d],snapshot=await membershipSnapshot(group,1,members);
const change={enabled:false,owner:group};
const payloadHash=await proxySetPayloadHash(change);
const action={group,snapshot:snapshot.id,nonce,resource,version:4,payloadHash};
const digest=await groupActionHash(action);
const approve=(anchor,over={})=>({anchor,group,nonce,action:digest,...over});
const good=[a,b,c].map(x=>approve(x));
const evaluate=(over={})=>authorizeGroupAction({snapshot,action,currentVersion:4,actualPayloadHash:payloadHash,
  approvals:good,contested:new Set(),spent:new Set(),...over});
const reason=async(over,why)=>assert.deepEqual(await evaluate(over),{ok:false,reason:why});
test("membership has stable identity, explicit policy, strict two-thirds and floor",async()=>{
  assert.equal((await membershipSnapshot(group,1,[d,c,b,a])).id,snapshot.id);
  assert.equal(snapshot.threshold,3);
  assert.equal((await membershipSnapshot(group,1,[a,b,c])).threshold,2);
  assert.equal((await membershipSnapshot(group,1,[a])).threshold,2);
  await assert.rejects(membershipSnapshot(group,1,[a,a]));
  assert.notEqual((await membershipSnapshot(group,2,members)).id,snapshot.id);
  await reason({snapshot:{...snapshot,threshold:1}},"invalid");
});
test("creator alone, duplicate approvals and outsiders cannot act for group",async()=>{
  await reason({approvals:[approve(a)]},"quorum");
  await reason({approvals:[approve(a),approve(a),approve(b),approve(e)]},"quorum");
});
test("distinct quorum yields deterministic exact-action receipt regardless of arrival order",async()=>{
  const x=await evaluate(),y=await evaluate({approvals:[...good].reverse()});
  assert.ok(x.ok);assert.deepEqual(x,y);assert.deepEqual(x.anchors,[a,b,c]);
});
test("approval is scoped to group, snapshot, proxy, version and exact mutation",async()=>{
  await reason({actualPayloadHash:await proxySetPayloadHash({enabled:true,owner:group})},"invalid");
  await reason({action:{...action,resource:h("3")}},"quorum");
  await reason({action:{...action,group:h("3")}},"stale");
  await reason({currentVersion:5},"stale");
  await reason({snapshot:await membershipSnapshot(group,2,[a,b,d])},"stale");
  await reason({approvals:[approve(a),approve(b),approve(c,{group:h("3")})]},"quorum");
  await reason({approvals:[approve(a),approve(b),approve(c,{nonce:"cd".repeat(16)})]},"quorum");
});
test("contested and equivocating anchors contribute zero weight",async()=>{
  await reason({contested:new Set([c])},"quorum");
  await reason({approvals:[...good,approve(c,{action:h("0")})]},"quorum");
  assert.ok((await evaluate({approvals:[...good,approve(d),approve(c,{action:h("0")})]})).ok);
});
test("stable action receipt fences replay even after new membership/version",async()=>{
  const first=await evaluate();assert.ok(first.ok);
  await reason({spent:new Set([first.receipt])},"replayed");
  const next=await membershipSnapshot(group,2,[a,b,c]);
  const later={...action,snapshot:next.id,version:5};
  const nextHash=await groupActionHash(later);
  await reason({snapshot:next,action:later,currentVersion:5,
    approvals:[a,b].map(x=>approve(x,{action:nextHash})),spent:new Set([first.receipt])},"replayed");
});
test("bound, fail closed, and no authority inferred from roster alone",async()=>{
  await reason({approvals:[]},"quorum");
  await reason({approvals:Array(257).fill(approve(a))},"invalid");
  await reason({action:{...action,nonce:"invalid"}},"invalid");
  await reason({snapshot:{...snapshot,id:h("0")}},"invalid");
});
