// Hosted browser witness using the runner's installed Chrome, not a second
// Chromium download or a simulated IndexedDB.
import assert from "node:assert/strict";
import {build} from "esbuild";
import {fileURLToPath,pathToFileURL} from "node:url";
assert.equal(process.env.GITHUB_ACTIONS,"true");
const {chromium}=await import(pathToFileURL(process.env.QOS_PLAYWRIGHT_CORE).href);
const bundle=await build({stdin:{contents:"export * from './src/group-authority.ts'; export * from './src/group-proxy.ts'; export * from './src/library-proxy.ts'; export * from './src/library-fetch.ts'; export * from './src/library.ts'; export * from './src/peer.ts';",
  resolveDir:fileURLToPath(new URL("../",import.meta.url)),loader:"ts"},
  bundle:true,format:"esm",platform:"browser",target:"esnext",write:false});
const moduleUrl="data:text/javascript;base64,"+Buffer.from(bundle.outputFiles[0].text).toString("base64");
const load=page=>page.evaluate(async url=>{globalThis.ProxyWitness=await import(url);},moduleUrl);
const browser=await chromium.launch({executablePath:process.env.QOS_CHROME,headless:true,args:["--no-sandbox","--disable-dev-shm-usage"]});
try{
  const context=await browser.newContext();
  await context.route("http://127.0.0.1:19731/",r=>r.fulfill({contentType:"text/html",body:"<!doctype html><title>Proxy witness</title>"}));
  const page=await context.newPage();
  const boot=async()=>{await page.goto("http://127.0.0.1:19731/");await load(page);};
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

  // The actual resource adapter and production QOSPeer direct-channel
  // dispatch, with two independent Chromium storage contexts. SDP is
  // exchanged by the test only; no public signaling service or chain.
  const receiverContext=await browser.newContext();
  await receiverContext.route("http://127.0.0.1:19731/",r=>r.fulfill({contentType:"text/html",body:"<!doctype html><title>Proxy receiver</title>"}));
  const receiver=await receiverContext.newPage();
  await receiver.goto("http://127.0.0.1:19731/");
  await load(receiver);
  await boot();
  async function setup(p,me,other,initiator){
    await p.evaluate(({me,other,initiator})=>{
      const m=globalThis.ProxyWitness, room="cap:room:03010563656127610341634101250325";
      const pc=new RTCPeerConnection({iceServers:[]});
      const store=new m.LibraryProxyStore(room);
      const state={pc,store,received:[],publicFrames:[],rawLookups:[],said:[],served:0,stopAfterFirst:false};
      const peer=new m.QOSPeer({roomId:room,signalingUrl:"ws://127.0.0.1:1",peerId:me,
        onMessage:(from,d,direct)=>{
          if(d.proxy===true)state.fetch.inbound(from,d,direct);
          else if(d.kind==="lib-want")state.publicFetch.inbound(from,d,direct);
          else state.publicFrames.push(d);
        }});
      state.peer=peer;
      state.fetch=m.createLibraryFetch({peer:()=>peer,say:t=>state.said.push(t),label:x=>x,
        bytesFor:async()=>null,received:async()=>{throw Error("private transfer published");},
        receivedProxy:async f=>state.received.push({name:f.name,text:await f.text()}),
        proxyFor:async(id,from)=>{
          state.served++;
          const source=await store.source(id,from);
          if(!source.ok||!state.stopAfterFirst)return source;
          let n=0;
          return {...source,check:async()=>{
            if(++n===3){
              const revoked=await store.mutate("a".repeat(64),id,{enabled:false});
              if(!revoked.ok)throw Error("fixture revoke refused");
              state.stopAfterFirst=false;
            }
            return source.check();
          }};
        }});
      state.publicFetch=m.createLibraryFetch({peer:()=>peer,say:t=>state.said.push(t),label:x=>x,
        bytesFor:async hash=>{const file=await m.getBytes(hash);state.rawLookups.push({hash,held:!!file});return file;},
        received:async()=>{throw Error("unexpected public arrival");}});
      globalThis.privateWitness=state;
      const bind=ch=>peer.setupDataChannel(other,ch);
      if(initiator)bind(pc.createDataChannel("qos"));else pc.ondatachannel=e=>bind(e.channel);
      state.gather=async()=>{
        if(pc.iceGatheringState!=="complete")await new Promise((ok,fail)=>{
          const timer=setTimeout(()=>fail(Error("ICE gathering timeout")),10000);
          const changed=()=>{if(pc.iceGatheringState==="complete"){clearTimeout(timer);pc.removeEventListener("icegatheringstatechange",changed);ok();}};
          pc.addEventListener("icegatheringstatechange",changed);changed();
        });
        return pc.localDescription.toJSON();
      };
    },{me,other,initiator});
  }
  await setup(page,"owner-peer","holder-peer",true);
  await setup(receiver,"holder-peer","owner-peer",false);
  const offer=await page.evaluate(async()=>{const s=globalThis.privateWitness;await s.pc.setLocalDescription(await s.pc.createOffer());return s.gather();});
  const answer=await receiver.evaluate(async offer=>{const s=globalThis.privateWitness;await s.pc.setRemoteDescription(offer);await s.pc.setLocalDescription(await s.pc.createAnswer());return s.gather();},offer);
  await page.evaluate(answer=>globalThis.privateWitness.pc.setRemoteDescription(answer),answer);
  await Promise.all([page.waitForFunction(()=>globalThis.privateWitness.peer.hasChannel("holder-peer")),
    receiver.waitForFunction(()=>globalThis.privateWitness.peer.hasChannel("owner-peer"))]);
  const privateRow=await page.evaluate(async()=>{
    const s=globalThis.privateWitness,m=globalThis.ProxyWitness;
    const row=await s.store.create("a".repeat(64),"holder-peer",[
      new File(["first private"],"first.txt"),new File(["replacement"],"second.txt"),new File(["x".repeat(32000)],"large.txt")]);
    if(await m.getBytes(row.proxy.target)!==null)throw Error("private bytes in public OPFS");
    if((await m.heldHashes()).includes(row.proxy.target))throw Error("private target announced by public recovery");
    const wrong=await s.store.source(row.proxy.id,"other-peer");
    if(wrong.ok||wrong.why!=="forbidden")throw Error("wrong holder admitted");
    const count=s.served;
    s.peer.handleRelay("neighbor",{kind:"lib-want",hash:row.proxy.id,request:"b".repeat(64),proxy:true,
      _relayId:"synthetic-flood",_from:"holder-peer",_hops:0});
    if(s.served!==count)throw Error("relayed frame reached private resource");
    return row;
  });
  const id=privateRow.proxy.id;
  await receiver.evaluate(({id,hash})=>{
    const s=globalThis.privateWitness;
    s.peer.send("owner-peer",{kind:"lib-want",hash},{bulk:true});
    s.fetch.wantProxy(id,"owner-peer");
  },{id,hash:privateRow.proxy.target});
  await receiver.waitForFunction(()=>globalThis.privateWitness.received.length===1);
  await page.waitForFunction(()=>globalThis.privateWitness.rawLookups.length===1);
  assert.deepEqual(await page.evaluate(()=>globalThis.privateWitness.rawLookups),[{hash:privateRow.proxy.target,held:false}]);
  assert.ok(!(await receiver.evaluate(()=>globalThis.privateWitness.publicFrames)).some(d=>d.kind==="lib-part"));
  assert.deepEqual(await receiver.evaluate(()=>globalThis.privateWitness.received),[{name:"first.txt",text:"first private"}]);
  assert.deepEqual(await receiver.evaluate(()=>globalThis.ProxyWitness.heldHashes()),[]);
  console.log("PASS: direct private fetch across independent profiles; raw hash, wrong holder and relay refused");
  assert.ok((await page.evaluate(({id,target})=>globalThis.privateWitness.store.mutate("a".repeat(64),id,{target}),{id,target:privateRow.targets[1]})).ok);
  await receiver.evaluate(id=>globalThis.privateWitness.fetch.wantProxy(id,"owner-peer"),id);
  await receiver.waitForFunction(()=>globalThis.privateWitness.received.length===2);
  assert.deepEqual(await receiver.evaluate(()=>globalThis.privateWitness.received.at(-1)),{name:"second.txt",text:"replacement"});
  console.log("PASS: unchanged holder token reaches the repointed private resource");
  assert.ok((await page.evaluate(async({id,target})=>{
    const s=globalThis.privateWitness;
    const r=await s.store.mutate("a".repeat(64),id,{target});
    s.stopAfterFirst=true;return r;
  },{id,target:privateRow.targets[2]})).ok);
  await receiver.evaluate(id=>globalThis.privateWitness.fetch.wantProxy(id,"owner-peer"),id);
  await receiver.waitForFunction(()=>globalThis.privateWitness.said.includes("private fetch: revoked"));
  await receiver.waitForFunction(async()=>{
    const root=await navigator.storage.getDirectory();
    try{const dir=await root.getDirectoryHandle("library");for await(const k of dir.keys())if(k.endsWith(".part"))return false;}catch{}
    return true;
  });
  assert.equal(await receiver.evaluate(()=>globalThis.privateWitness.received.length),2);
  console.log("PASS: known revoke after first chunk stops transfer, removes partial bytes and prevents download");

  // Test-only independently admitted group view: exercise the same private
  // resource adapter with an actual group-owned row, without enabling unsafe
  // group genesis or network admission in the application.
  const groupResult=await page.evaluate(async()=>{
    const m=globalThis.ProxyWitness,s=globalThis.privateWitness,h=c=>c.repeat(64),group=h("1");
    const row=await s.store.create(h("a"),"holder-peer",[new File(["group bytes"],"group.txt")]);
    const snapshot=await m.membershipSnapshot(group,1,[h("a"),h("b"),h("c")]);
    const owner={kind:"group",anchor:group};
    const change={owner,target:row.proxy.target,rights:0,enabled:false,expires:null};
    const action={group,snapshot:snapshot.id,nonce:"cd".repeat(16),resource:row.proxy.id,version:0,payloadHash:await m.proxySetPayloadHash(change)};
    const digest=await m.groupActionHash(action),approvals=["a","b"].map(x=>({anchor:h(x),group,nonce:action.nonce,action:digest}));
    const db=await s.store.open(),store=m.indexedDbCaretaker(db,"proxy");
    const groupRow={...row,revision:1,proxy:{...row.proxy,owner},admission:{snapshot,approvals:approvals.slice(0,1),contested:[]}};
    if(!await store.compareAndSwap(row.proxy.id,0,groupRow))throw Error("fixture setup failed");
    const creator=await s.store.mutate(h("a"),row.proxy.id,{enabled:false});
    const insufficient=await s.store.applyGroup(action,change);
    const before=await s.store.source(row.proxy.id,"holder-peer");
    if(!before.ok)throw Error("initial group resource unavailable");
    const current=await store.load(row.proxy.id);
    if(!await store.compareAndSwap(row.proxy.id,current.revision,{...current,revision:current.revision+1,admission:{snapshot,approvals,contested:[]}}))throw Error("fixture approval failed");
    const committed=await s.store.applyGroup(action,change);
    const after=await s.store.source(row.proxy.id,"holder-peer");
    return {creator:creator.ok?"accepted":creator.reason,insufficient:insufficient.ok?"accepted":insufficient.reason,
      before:await before.file.text(),committed:committed.ok,after:after.ok?"accepted":after.why};
  });
  assert.deepEqual(groupResult,{creator:"owner",insufficient:"quorum",before:"group bytes",committed:true,after:"revoked"});
  console.log("PASS: independently admitted group quorum controls the actual private file resource; creator alone cannot revoke");
  await Promise.all([page.evaluate(async()=>{const s=globalThis.privateWitness;s.fetch.cancel();s.pc.close();await s.store.close();}),
    receiver.evaluate(async()=>{const s=globalThis.privateWitness;s.fetch.cancel();s.pc.close();await s.store.close();})]);
  await boot();
  const afterReload=await page.evaluate(async id=>{
    const m=globalThis.ProxyWitness,store=new m.LibraryProxyStore("cap:room:03010563656127610341634101250325");
    const result=await store.source(id,"holder-peer"),unknown=await store.source("0".repeat(64),"holder-peer");
    const rows=await store.list("a".repeat(64));await store.close();
    return {result:result.ok?"accepted":result.why,unknown:unknown.ok?"accepted":unknown.why,version:rows.find(r=>r.proxy.id===id)?.proxy.version};
  },id);
  assert.deepEqual(afterReload,{result:"revoked",unknown:"gone",version:3});
  console.log("PASS: private resource reload retains stable-token revocation and distinguishes gone");

  // Delete: shared bytes outlive one proxy and go with the last one.
  const deleted=await page.evaluate(async()=>{
    const m=globalThis.ProxyWitness,me="a".repeat(64),s=new m.LibraryProxyStore("cap:room:delete-witness");
    const file=name=>new File(["shared bytes"],name);
    const b=await s.create(me,"peer-b",[file("for-b.txt")],"Bea"),c=await s.create(me,"peer-c",[file("for-c.txt")],"Cy");
    const db=await s.open(),stored=()=>new Promise((ok,fail)=>{const r=db.transaction("bytes").objectStore("bytes").getAllKeys();r.onsuccess=()=>ok(r.result.length);r.onerror=()=>fail(r.error);});
    const out={same:b.proxy.target===c.proxy.target,copies:await stored(),to:(await s.list(me)).map(r=>r.recipient.label).sort()};
    out.stranger=(await s.remove("b".repeat(64),b.proxy.id)).reason;
    const open=await s.source(b.proxy.id,"peer-b");out.nameB=open.file.name;
    out.first=await s.remove(me,b.proxy.id);
    out.inFlight=await open.check();
    out.bAfter=(await s.source(b.proxy.id,"peer-b")).why;
    const cs=await s.source(c.proxy.id,"peer-c");out.cAfter=[cs.file.name,await cs.file.text()];out.kept=await stored();
    await s.remove(me,c.proxy.id);out.left=await stored();
    out.again=(await s.remove(me,c.proxy.id)).reason;
    await s.share(me,Array.from({length:m.MAX_PROXIES-1},(_,i)=>({peer:"p"+i,label:""})),[file("x")]);
    out.full=await s.share(me,[{peer:"b",label:""},{peer:"c",label:""}],[file("x")]).catch(e=>e.message);
    out.rows=(await s.list(me)).length;
    await s.close();return out;
  });
  assert.deepEqual(deleted,{same:true,copies:1,to:["Bea","Cy"],stranger:"owner",nameB:"for-b.txt",first:{ok:true},inFlight:"gone",
    bAfter:"gone",cAfter:["for-c.txt","shared bytes"],kept:1,left:0,again:"gone",full:"this needs 2 private proxies and the room has space for 1; delete some first",rows:255});
  console.log("PASS: delete ends access, keeps bytes another proxy uses, and frees them with the last one");

  // A group share is a set of pair shares: leaving ends one, the rest stand.
  const group=await page.evaluate(async()=>{
    const m=globalThis.ProxyWitness,me="a".repeat(64),s=new m.LibraryProxyStore("cap:room:group-witness");
    const out={before:await m.LibraryProxyStore.exists(s.room)};
    const who=(peer,group)=>({peer,label:peer,...(group?{group}:{})});
    const [b,c]=await s.share(me,[who("bea","g1"),who("cy","g1")],[new File(["plan"],"plan.txt")]);
    const solo=await s.create(me,"bea",[new File(["plan"],"solo.txt")]);
    out.after=await m.LibraryProxyStore.exists(s.room);
    const can=async(row,peer)=>{const r=await s.source(row.proxy.id,peer);return r.ok?r.file.text():r.why;};
    out.start=[await can(b,"bea"),await can(c,"cy"),await can(c,"bea")];
    out.stranger=(await s.endGroup("b".repeat(64),"g1",new Set())).length;
    out.same=(await s.endGroup(me,"g1",new Set(["bea","cy"]))).length;
    const open=await s.source(b.proxy.id,"bea");
    out.ended=(await s.endGroup(me,"g1",new Set(["cy"]))).map(r=>r.recipient.label);
    out.inFlight=await open.check();
    out.left=[await can(b,"bea"),await can(c,"cy"),await can(solo,"bea")];
    await s.mutate(me,b.proxy.id,{enabled:true});
    out.byHand=[(await s.endGroup(me,"g1",new Set(["cy"]))).length,await can(b,"bea")];
    const d=await s.add(me,c.proxy.id,who("dee","g1"));
    out.joined=[await can(d,"dee"),d.proxy.id!==c.proxy.id];
    await s.markSent(me,d.proxy.id);
    out.sent=(await s.list(me)).filter(r=>r.recipient.sent).map(r=>r.recipient.label);
    await s.remove(me,c.proxy.id);
    out.gone=await s.add(me,c.proxy.id,who("eve")).catch(e=>e.message);
    out.unshared=(await s.endGroup(me,"g1",new Set())).map(r=>r.recipient.label);
    await s.close();return out;
  });
  assert.deepEqual(group,{before:false,after:true,start:["plan","plan","forbidden"],stranger:0,same:0,ended:["bea"],inFlight:"revoked",
    left:["revoked","plan","plan"],byHand:[0,"plan"],joined:["plan",true],sent:["dee"],gone:"no such proxy of yours",unshared:["dee"]});
  console.log("PASS: sharing with a group is one proxy per member; leaving ends only theirs, joining reuses the stored bytes");
  await receiverContext.close();
}finally{await browser.close();}
