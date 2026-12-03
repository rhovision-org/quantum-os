import assert from "node:assert/strict";
import {test} from "node:test";
import {build} from "esbuild";
import {fileURLToPath} from "node:url";
const bundle=await build({stdin:{contents:"export * from './src/group-authority.ts'; export * from './src/group-proxy.ts';",
  resolveDir:fileURLToPath(new URL("../",import.meta.url)),loader:"ts"},
  bundle:true,format:"esm",platform:"node",write:false});
const {membershipSnapshot,groupActionHash,proxySetPayloadHash,authorizeGroupAction,GroupProxyCaretaker}=await import(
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

// Real durable SQLite transaction witness, exercising the same CAS contract
// required of browser IndexedDB. No external service or dependencies.
import {DatabaseSync} from "node:sqlite";
import {mkdtempSync,rmSync} from "node:fs";
import {tmpdir} from "node:os";
import {join} from "node:path";
const owner={kind:"group",anchor:group};
const holder=h("9"),target=h("7"),replacement=h("8");
const init=()=>({revision:0,proxy:{id:resource,owner,holder,target,rights:3,ceiling:3,enabled:true,expires:null,version:0},
  targets:[target,replacement],admission:{snapshot,approvals:[],contested:[]},spent:[]});
function durable(t,row=init()){
  const dir=mkdtempSync(join(tmpdir(),"qos-proxy-"));
  const file=join(dir,"authority.db");
  let db;
  function open(){db=new DatabaseSync(file);db.exec("CREATE TABLE IF NOT EXISTS proxy(id TEXT PRIMARY KEY, rev INTEGER NOT NULL, row TEXT NOT NULL)");}
  open();
  db.prepare("INSERT INTO proxy VALUES(?,?,?)").run(resource,row.revision,JSON.stringify(row));
  t.after(()=>{db.close();rmSync(dir,{recursive:true,force:true});});
  return {
    reopen(){db.close();open();},
    async load(id){const v=db.prepare("SELECT row FROM proxy WHERE id=?").get(id);return v?JSON.parse(v.row):null;},
    async compareAndSwap(id,revision,next){
      return db.prepare("UPDATE proxy SET rev=?,row=? WHERE id=? AND rev=?")
        .run(next.revision,JSON.stringify(next),id,revision).changes===1;
    }
  };
}
async function prepare(store,change,nonceValue=nonce,who=[a,b,c]){
  const row=await store.load(resource);
  const a1={group:row.proxy.owner.anchor,snapshot:row.admission.snapshot.id,nonce:nonceValue,resource,
    version:row.proxy.version,payloadHash:await proxySetPayloadHash(change)};
  const hash=await groupActionHash(a1);
  const view={...row.admission,approvals:who.map(anchor=>({anchor,group:a1.group,nonce:a1.nonce,action:hash}))};
  assert.ok(await store.compareAndSwap(resource,row.revision,{...row,revision:row.revision+1,admission:view}));
  return a1;
}
const mutation=(over={})=>({owner,target,rights:3,enabled:true,expires:null,...over});
test("durable group proxy mutation, receipt and stable holder token commit atomically",async t=>{
  const store=durable(t);
  const caretaker=new GroupProxyCaretaker(store);
  const next=mutation({target:replacement,rights:1});
  const a1=await prepare(store,next);
  const result=await caretaker.applyGroup(a1,next);
  assert.ok(result.ok);assert.equal(result.value.id,resource);assert.equal(result.value.holder,holder);
  assert.equal(result.value.target,replacement);
  store.reopen();
  const saved=await store.load(resource);
  assert.equal(saved.proxy.version,1);assert.equal(saved.spent.length,1);
  assert.deepEqual(await caretaker.use(resource,holder,1,async id=>id===replacement?"new resource":"wrong"),{ok:true,value:"new resource"});
  assert.deepEqual(await caretaker.use(resource,holder,2,async()=>assert.fail("narrowed right reached resource")),{ok:false,reason:"forbidden"});
  assert.deepEqual(await caretaker.use(resource,h("0"),1,async()=>assert.fail("wrong holder reached resource")),{ok:false,reason:"forbidden"});
  const replay=await prepare(store,mutation({target:replacement,rights:1}),nonce);
  assert.deepEqual(await caretaker.applyGroup(replay,mutation({target:replacement,rights:1})),{ok:false,reason:"replayed"});
});
test("resource-side revocation fences a read already in flight; missing differs from revoked",async t=>{
  const store=durable(t),caretaker=new GroupProxyCaretaker(store);
  const revoked=mutation({enabled:false});
  const a1=await prepare(store,revoked);
  let release,started;
  const gate=new Promise(r=>release=r),entered=new Promise(r=>started=r);
  const reading=caretaker.use(resource,holder,1,async()=>{started();await gate;return "bytes";});
  await entered;
  assert.ok((await caretaker.applyGroup(a1,revoked)).ok);
  release();
  assert.deepEqual(await reading,{ok:false,reason:"revoked"});
  assert.deepEqual(await caretaker.use(resource,holder,1,async()=>assert.fail("revoked read")),{ok:false,reason:"revoked"});
  assert.deepEqual(await caretaker.use(h("0"),holder,1,async()=>assert.fail("missing read")),{ok:false,reason:"gone"});
});
test("concurrent updates consume only one receipt; resource policy cannot be widened",async t=>{
  const store=durable(t),caretaker=new GroupProxyCaretaker(store);
  const change=mutation({rights:1}),a1=await prepare(store,change);
  const results=await Promise.all([caretaker.applyGroup(a1,change),caretaker.applyGroup(a1,change)]);
  assert.equal(results.filter(x=>x.ok).length,1);
  assert.equal((await store.load(resource)).spent.length,1);
  const widen=mutation({rights:3}),a2=await prepare(store,widen,"cd".repeat(16));
  assert.deepEqual(await caretaker.applyGroup(a2,widen),{ok:false,reason:"forbidden"});
});
test("owner transfer preserves holder token and removes old owner's admission view",async t=>{
  const store=durable(t),caretaker=new GroupProxyCaretaker(store);
  const change=mutation({owner:{kind:"group",anchor:h("6")}});
  const a1=await prepare(store,change);
  assert.ok((await caretaker.applyGroup(a1,change)).ok);
  store.reopen();
  const row=await store.load(resource);
  assert.equal(row.proxy.owner.anchor,h("6"));assert.equal(row.proxy.holder,holder);
  assert.equal(row.admission,null);assert.equal(row.spent.length,1);
  assert.deepEqual(await caretaker.applyGroup(a1,change),{ok:false,reason:"owner"});
});
test("admission change during validation invalidates the resource transaction",async t=>{
  const store=durable(t),change=mutation({enabled:false});
  const a1=await prepare(store,change);
  const wrapped={load:id=>store.load(id),compareAndSwap:async(id,revision,next)=>{
    const current=await store.load(id);
    assert.ok(await store.compareAndSwap(id,revision,{...current,revision:revision+1,
      admission:{...current.admission,contested:[c]}}));
    return store.compareAndSwap(id,revision,next);
  }};
  const result=await new GroupProxyCaretaker(wrapped).applyGroup(a1,change);
  assert.deepEqual(result,{ok:false,reason:"stale"});
  const row=await store.load(resource);assert.equal(row.proxy.enabled,true);assert.equal(row.spent.length,0);
});

test("group-to-user transfer enables only the new local owner and expiry cannot widen",async t=>{
  const store=durable(t),caretaker=new GroupProxyCaretaker(store);
  const moved=mutation({owner:{kind:"user",anchor:d},expires:1000});
  const a1=await prepare(store,moved);
  assert.ok((await caretaker.applyGroup(a1,moved)).ok);
  const changed={...moved,enabled:false};
  assert.deepEqual(await caretaker.applyUser(resource,a,1,changed),{ok:false,reason:"owner"});
  assert.deepEqual(await caretaker.applyUser(resource,d,0,changed),{ok:false,reason:"stale"});
  assert.deepEqual(await caretaker.applyUser(resource,d,1,{...moved,expires:null}),{ok:false,reason:"forbidden"});
  assert.deepEqual(await caretaker.applyUser(resource,d,1,{...moved,expires:1001}),{ok:false,reason:"forbidden"});
  assert.deepEqual(await caretaker.applyUser(resource,d,1,{...moved,owner}),{ok:false,reason:"forbidden"});
  assert.ok((await caretaker.applyUser(resource,d,1,changed)).ok);
  store.reopen();
  assert.equal((await store.load(resource)).proxy.holder,holder);
  assert.equal((await store.load(resource)).proxy.enabled,false);
});
