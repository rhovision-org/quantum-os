// library-fetch.ts — moving a file from whoever has it to whoever asked.
//
// Layer 4 of `Media_Libraries.md`, and it is `attachments.ts` with the request
// turned around. An attachment is pushed: you send a file and everyone present
// receives it whether they wanted it or not, which is why it is capped at 8 MB
// — that cap is a property of broadcasting, not of the channel.
//
// A library is fetched. One asker, one holder, one hash, and the transfer is
// paced against that one connection, so the size limit can be what a person
// will wait for rather than what a room will tolerate.
//
// THE HASH IS WHY THIS IS SAFE. The name of what was asked for is the digest of
// what should arrive, so a sender cannot substitute other bytes: the fetch is
// verified against the name it was fetched by, and a mismatch is deleted rather
// than stored. Nothing here has to trust the peer that answered.
//
// Arrival is written to disk as it comes, under a `.part` name the index
// refuses to count, so a fetch interrupted by a closed tab leaves nothing that
// looks like a file we hold.

import type { QOSPeer } from "./peer.js";
import { hashBlob, openPart, dropPart, fmtSize, type PartWriter } from "./library.js";

/** A resource-authorized private read, pinned to one caretaker revision. */
export type ProxySource =
  | {ok:true; file:File; contentHash:string; check:()=>Promise<string|null>}
  | {ok:false; why:string};

/** What a fetch needs from the app. */
export interface FetchHost {
  peer(): QOSPeer | null;
  say(text: string): void;
  label(peerId: string): string;
  /** The bytes we hold for a hash, for serving someone else's ask. */
  bytesFor(hash: string): Promise<File | null>;
  /** No private target is ever looked up by the raw public hash path. */
  proxyFor?(id:string,from:string):Promise<ProxySource>;
  /** A private download must not be announced or added to the room library. */
  receivedProxy?(file:File):Promise<void>|void;
  /** A verified arrival: keep it, and tell the room we are now a holder. */
  received(hash: string, file: File, name: string, mime: string): Promise<void>;
}

export interface LibraryFetch {
  /** Ask one holder for one hash. */
  want(hash: string, from: string, name: string): void;
  wantProxy(id:string,from:string):void;
  /** Give up on one fetch, or all of them. */
  cancel(hash?: string): void;
  /** Handle a `lib-*` envelope. True when it was ours. */
  inbound(from: string, d: Record<string, unknown>, direct?:boolean): boolean;
  /** How many fetches are in flight. */
  active(): number;
}

/**
 * What a fetch will carry.
 *
 * Far past the 8 MB an attachment allows, and not unbounded: verifying an
 * arrival hashes it in one pass, so the whole file is briefly in memory at the
 * end. Streaming that digest is what would raise this again, and until it is
 * written the number should be one a laptop can hold.
 */
export const FETCH_MAX = 64 * 1024 * 1024;

/**
 * Bytes per chunk. Base64 inflates by 4/3 and the channel's payload cap is
 * 64 KB, so 12 KB of file is a ~16 KB message — the same arithmetic
 * `attachments.ts` does, done in the other direction.
 */
const BIN_CHUNK = 12 * 1024;
/** How often to say something while a large file arrives. */
const PROGRESS_EVERY = 0.2;
/** How long an unanswered ask stays outstanding before it can be asked again. */
const ASK_TIMEOUT_MS = 60_000;

const HEX=/^[0-9a-f]{64}$/;
const MAX_PRIVATE_TRANSFERS=4;
const MAX_QUEUED_PARTS=256;
const randomRequest=()=>Array.from(crypto.getRandomValues(new Uint8Array(32)),x=>x.toString(16).padStart(2,"0")).join("");
interface PrivateAsk {
  id:string; request:string; from:string; peer:QOSPeer; session:object;
  timer?:ReturnType<typeof setTimeout>;
  queue:Promise<void>; pending:number;
  part?:PartWriter; contentHash?:string; name?:string; mime?:string;
  size:number; total:number; next:number;
}
interface Incoming {
  from: string;
  name: string;
  mime: string;
  size: number;
  total: number;
  next: number;
  part: PartWriter;
  started: number;
  toldAt: number;
}

export function createLibraryFetch(host: FetchHost): LibraryFetch {
  const incoming = new Map<string, Incoming>();
  const privateAsked=new Map<string,PrivateAsk>();
  const privateServing=new Set<string>();
  /**
   * What we asked for, and of whom.
   *
   * A fetch is something you started. Without this, any peer could open a
   * transfer at any moment and write 64 MB into your storage unasked — which is
   * the push model this exists to get away from.
   */
  const asked = new Map<string, { from: string; name: string }>();

  /** Wait for the channel's buffers to drain, as attachments.ts does. */
  const pace = (): Promise<void> => new Promise((resolve) => {
    const check = (): void => {
      const peer = host.peer();
      if (!peer || peer.maxBufferedAmount() < (1 << 20)) resolve();
      else setTimeout(check, 30);
    };
    check();
  });

  const toB64 = (buf: ArrayBuffer): string => {
    const bytes = new Uint8Array(buf);
    let s = "";
    for (let i = 0; i < bytes.length; i += 0x8000) {
      s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
    }
    return btoa(s);
  };

  const fromB64 = (s: string): ArrayBuffer => {
    const bin = atob(s);
    const out = new Uint8Array(new ArrayBuffer(bin.length));
    for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
    return out.buffer;
  };

  /**
   * Somebody asked us for a hash. Answer with the bytes, or say we cannot.
   *
   * Read a slice at a time rather than the whole file: the receiver writes as
   * it goes, and a sender that held 64 MB plus its base64 in memory to serve it
   * would be the one place in the transfer that could not survive its own size.
   */
  async function serve(to: string, hash: string): Promise<void> {
    const peer = host.peer();
    if (!peer) return;
    const file = await host.bytesFor(hash);
    if (!file) { peer.send(to, { kind: "lib-deny", hash, why: "not held" }); return; }
    const total = Math.max(1, Math.ceil(file.size / BIN_CHUNK));
    peer.send(to, {
      kind: "lib-head", hash, name: file.name, mime: file.type || "application/octet-stream",
      size: file.size, total,
    });
    for (let i = 0; i < total; i++) {
      // The asker may have gone; sending into a closed channel is wasted work.
      if (!peer.hasChannel(to)) return;
      const slice = file.slice(i * BIN_CHUNK, (i + 1) * BIN_CHUNK);
      // Bulk: over the direct channel only (see peer.ts SendOptions).
      peer.send(to, { kind: "lib-part", hash, seq: i, data: toB64(await slice.arrayBuffer()) }, { bulk: true });
      if ((i & 31) === 31) await pace();
    }
    host.say(`↑ sent ${file.name} to ${host.label(to)}  (${fmtSize(file.size)})`);
  }

  // Private proxy transfers use the existing bounded chunking, OPFS partial
  // writer and SHA-256 verification. The request names a stable proxy, not a
  // public content hash; all frames must stay on the selected direct channel.
  function directCurrent(peer:QOSPeer,from:string,session:object):boolean {
    return host.peer()===peer&&peer.directChannelIdentity(from)===session;
  }
  async function serveProxy(to:string,id:string,request:string):Promise<void>{
    const peer=host.peer(),session=peer?.directChannelIdentity(to);
    if(!peer||!session||!host.proxyFor)return;
    const key=to+":"+request;
    const send=(data:Record<string,unknown>)=>directCurrent(peer,to,session)&&
      peer.send(to,{...data,hash:id,request,proxy:true},{bulk:true});
    const deny=(why:string)=>send({kind:"lib-deny",why});
    if(privateServing.has(key))return;
    if(privateServing.size>=MAX_PRIVATE_TRANSFERS){deny("busy");return;}
    privateServing.add(key);
    const deadline=Date.now()+10*60_000;
    try{
      const source=await host.proxyFor(id,to);
      if(!source.ok){deny(source.why);return;}
      const {file,contentHash,check}=source;
      if(file.size<=0||file.size>FETCH_MAX||!HEX.test(contentHash)){deny("invalid");return;}
      const total=Math.ceil(file.size/BIN_CHUNK);
      const initial=await check();
      if(initial){deny(initial);return;}
      if(!send({kind:"lib-head",contentHash,name:file.name,mime:file.type||"application/octet-stream",size:file.size,total}))return;
      for(let i=0;i<total;i++){
        if(!directCurrent(peer,to,session))return;
        while(peer.maxBufferedAmount()>(1<<20)){
          if(Date.now()>deadline||!directCurrent(peer,to,session))return;
          await new Promise(resolve=>setTimeout(resolve,30));
        }
        if(Date.now()>deadline){deny("timeout");return;}
        const chunk=toB64(await file.slice(i*BIN_CHUNK,(i+1)*BIN_CHUNK).arrayBuffer());
        // Check after I/O, immediately before sending. Already delivered
        // bytes cannot be unshared; no promise of instantaneous global revoke.
        const refused=await check();
        if(refused){deny(refused);return;}
        if(!send({kind:"lib-part",seq:i,data:chunk}))return;
      }
    }catch{deny("unavailable");}
    finally{privateServing.delete(key);}
  }
  function forgetPrivate(w:PrivateAsk):boolean{
    if(privateAsked.get(w.id)!==w)return false;
    privateAsked.delete(w.id);
    clearTimeout(w.timer);
    return true;
  }
  async function discardPrivate(w:PrivateAsk):Promise<void>{
    try{await w.part?.abort();}finally{w.part=undefined;await dropPart(w.request);}
  }
  function abandonPrivate(w:PrivateAsk,why:string):void{
    if(!forgetPrivate(w))return;
    host.say("private fetch: "+why);
    // If a write/open is already in progress, cleanup follows that write.
    void w.queue.then(()=>discardPrivate(w),()=>discardPrivate(w)).catch(()=>{});
  }
  function refreshPrivate(w:PrivateAsk):void{
    clearTimeout(w.timer);
    w.timer=setTimeout(()=>abandonPrivate(w,"timed out"),ASK_TIMEOUT_MS);
  }
  async function privateFrame(w:PrivateAsk,d:Record<string,unknown>):Promise<void>{
    if(privateAsked.get(w.id)!==w)return;
    if(d.kind==="lib-deny"){
      const why=String(d.why??"");
      const allowed=["revoked","gone","forbidden","stale","invalid","busy","timeout","unavailable"];
      abandonPrivate(w,allowed.includes(why)?why:"refused");return;
    }
    if(d.kind==="lib-head"){
      if(w.part)throw Error("duplicate header");
      if(typeof d.contentHash!=="string"||!HEX.test(d.contentHash)||
         typeof d.size!=="number"||!Number.isSafeInteger(d.size)||d.size<=0||d.size>FETCH_MAX||
         d.total!==Math.ceil(d.size/BIN_CHUNK))throw Error("invalid header");
      w.size=d.size;w.total=d.total as number;w.contentHash=d.contentHash;
      w.name=String(d.name??"file").slice(0,200);w.mime=String(d.mime??"application/octet-stream").slice(0,100);
      w.part=(await openPart(w.request))??undefined;
      if(!w.part)throw Error("storage refused");
      if(privateAsked.get(w.id)===w)refreshPrivate(w);
      return;
    }
    if(d.kind!=="lib-part")return;
    if(!w.part||d.seq!==w.next||typeof d.data!=="string"||d.data.length>Math.ceil(BIN_CHUNK/3)*4)
      throw Error("invalid or out-of-order chunk");
    const chunk=fromB64(d.data);
    const size=Math.min(BIN_CHUNK,w.size-w.next*BIN_CHUNK);
    if(chunk.byteLength!==size)throw Error("chunk length mismatch");
    await w.part.write(chunk);
    if(privateAsked.get(w.id)!==w)return;
    w.next++;
    refreshPrivate(w);
    if(w.next!==w.total)return;
    const file=await w.part.close();w.part=undefined;
    if(!file||file.size!==w.size)throw Error("incomplete private file");
    // Detach bytes before deleting the OPFS part. Verify the detached
    // snapshot that will actually be downloaded, not a mutable file handle.
    const copy=new File([await file.arrayBuffer()],w.name??"file",{type:w.mime});
    if(await hashBlob(copy)!==w.contentHash)throw Error("content hash mismatch");
    if(!forgetPrivate(w))return;
    try{await host.receivedProxy?.(copy);host.say("private fetch verified (not published)");}
    catch{host.say("private fetch verified, but download failed");}
    finally{await dropPart(w.request);}
  }
  function inboundPrivate(from:string,d:Record<string,unknown>,direct:boolean):boolean{
    if(!direct||typeof d.hash!=="string"||!HEX.test(d.hash)||
       typeof d.request!=="string"||!HEX.test(d.request))return true;
    const id=d.hash;
    const base=["kind","hash","request","proxy"];
    const extra=d.kind==="lib-want"?[]:d.kind==="lib-head"?["contentHash","name","mime","size","total"]:
      d.kind==="lib-part"?["seq","data"]:d.kind==="lib-deny"?["why"]:null;
    if(!extra||Object.keys(d).length!==base.length+extra.length||
       ![...base,...extra].every(k=>Object.hasOwn(d,k)))return true;
    if(d.kind==="lib-head"&&(typeof d.name!=="string"||d.name.length>200||
       typeof d.mime!=="string"||d.mime.length>100))return true;
    if(d.kind==="lib-deny"&&(typeof d.why!=="string"||d.why.length>32))return true;
    if(d.kind==="lib-want"){void serveProxy(from,id,d.request);return true;}
    const w=privateAsked.get(id);
    if(!w||w.from!==from||w.request!==d.request||!directCurrent(w.peer,from,w.session))return true;
    if(!["lib-head","lib-part","lib-deny"].includes(String(d.kind)))return true;
    if(w.pending>=MAX_QUEUED_PARTS){abandonPrivate(w,"receive queue limit");return true;}
    // Queue headers and chunks together so OPFS writes cannot race a header,
    // a final digest, or another write. The copied frame has bounded size.
    if(d.kind==="lib-part"&&(typeof d.data!=="string"||d.data.length>Math.ceil(BIN_CHUNK/3)*4)){
      abandonPrivate(w,"oversized chunk");return true;
    }
    w.pending++;
    w.queue=w.queue.then(()=>privateFrame(w,d)).catch(()=>abandonPrivate(w,"invalid transfer or storage failure"))
      .finally(()=>{w.pending--;});
    return true;
  }

  /** Stop a fetch and leave nothing behind. */
  async function abandon(hash: string, why: string): Promise<void> {
    asked.delete(hash);
    const inc = incoming.get(hash);
    if (!inc) return;
    incoming.delete(hash);
    await inc.part.abort();
    host.say(`✗ ${inc.name}: ${why}`);
  }

  async function finish(hash: string, inc: Incoming): Promise<void> {
    incoming.delete(hash);
    asked.delete(hash);
    const file = await inc.part.close();
    if (!file) { await dropPart(hash); host.say(`✗ ${inc.name}: could not be written`); return; }
    // The name was the digest, so this is the whole of the trust model: bytes
    // that do not hash to what was asked for are not the file, whoever sent them.
    const got = await hashBlob(file);
    if (got !== hash) {
      await dropPart(hash);
      host.say(`✗ ${inc.name}: what arrived is not what was asked for — ${got.slice(0, 12)} ≠ ${hash.slice(0, 12)}. Discarded.`);
      return;
    }
    await host.received(hash, file, inc.name, inc.mime);
    await dropPart(hash);
    const secs = Math.max(1, Math.round((Date.now() - inc.started) / 1000));
    host.say(`✓ ${inc.name}  ${fmtSize(inc.size)} in ${secs}s — verified and held`);
  }

  return {
    want(hash, from, name) {
      const peer = host.peer();
      if (!peer) { host.say("connect to a room before fetching"); return; }
      if (incoming.has(hash) || asked.has(hash)) { host.say(`already fetching ${name}`); return; }
      asked.set(hash, { from, name });
      if (!peer.hasChannel(from)) {
        host.say(`no channel to ${host.label(from)} — they are in the room but not reachable from here`);
        return;
      }
      peer.send(from, { kind: "lib-want", hash });
      host.say(`↓ asked ${host.label(from)} for ${name}…`);
      // An ask that is never answered should not block asking again forever.
      setTimeout(() => { if (!incoming.has(hash)) asked.delete(hash); }, ASK_TIMEOUT_MS);
    },

    wantProxy(id,from){
      const peer=host.peer(),session=peer?.directChannelIdentity(from);
      if(!peer||!session||!host.receivedProxy||!HEX.test(id)){
        host.say("private fetch requires the selected direct peer and a proxy token");return;
      }
      if(privateAsked.has(id)||privateAsked.size>=MAX_PRIVATE_TRANSFERS){
        host.say("private fetch already active or at capacity");return;
      }
      const w:PrivateAsk={id,request:randomRequest(),from,peer,session,queue:Promise.resolve(),pending:0,size:0,total:0,next:0};
      privateAsked.set(id,w);
      if(!peer.send(from,{kind:"lib-want",hash:id,request:w.request,proxy:true},{bulk:true})){
        abandonPrivate(w,"peer unavailable");return;
      }
      refreshPrivate(w);
      host.say("private fetch requested");
    },

    cancel(hash) {
      for(const w of privateAsked.values())if(!hash||w.id===hash)abandonPrivate(w,"cancelled");
      const targets = hash ? [hash] : [...new Set([...incoming.keys(), ...asked.keys()])];
      for (const h of targets) { asked.delete(h); void abandon(h, "cancelled"); }
    },

    inbound(from, d, direct=false) {
      if(d.proxy===true)return inboundPrivate(from,d,direct);
      const kind = String(d.kind ?? "");
      const hash = String(d.hash ?? "").toLowerCase();
      if (!kind.startsWith("lib-")) return false;
      if (!/^[0-9a-f]{64}$/.test(hash)) return true;   // ours, and malformed

      if (kind === "lib-want") { void serve(from, hash); return true; }

      if (kind === "lib-deny") {
        if(asked.get(hash)?.from!==from)return true;
        void abandon(hash, `${host.label(from)} does not have it`);
        return true;
      }

      if (kind === "lib-head") {
        // Only what we asked for, and only from whom we asked. An unrequested
        // head is a peer pushing a file at us; broadcasting is where that
        // belongs, and it has its own much smaller cap.
        const want = asked.get(hash);
        if (!want || want.from !== from || incoming.has(hash)) return true;
        const size = Number(d.size ?? 0);
        const total = Number(d.total ?? 0);
        if (!(size > 0) || size > FETCH_MAX || !(total > 0) || total > Math.ceil(FETCH_MAX / BIN_CHUNK) + 2) {
          host.say(`✗ refused a transfer of ${fmtSize(size)} — over the ${fmtSize(FETCH_MAX)} fetch limit`);
          return true;
        }
        void (async () => {
          const part = await openPart(hash);
          if (!part) { host.say("✗ this browser's storage refused the file"); return; }
          incoming.set(hash, {
            from, name: String(d.name ?? "file").slice(0, 200),
            mime: String(d.mime ?? "application/octet-stream").slice(0, 100),
            size, total, next: 0, part, started: Date.now(), toldAt: 0,
          });
        })();
        return true;
      }

      if (kind === "lib-part") {
        const inc = incoming.get(hash);
        if (!inc || from !== inc.from) return true;
        const seq = Number(d.seq ?? -1);
        // Data channels are ordered, so a gap is a bug or a liar, not weather.
        if (seq !== inc.next) { void abandon(hash, `chunk ${seq} arrived where ${inc.next} was due`); return true; }
        inc.next++;
        void (async () => {
          try { await inc.part.write(fromB64(String(d.data ?? ""))); }
          catch { void abandon(hash, "could not be written"); return; }
          const done = inc.next / inc.total;
          if (done - inc.toldAt >= PROGRESS_EVERY && inc.next < inc.total) {
            inc.toldAt = done;
            host.say(`↓ ${inc.name}  ${Math.round(done * 100)}%`);
          }
          if (inc.next >= inc.total) await finish(hash, inc);
        })();
        return true;
      }

      return true;
    },

    active: () => incoming.size+privateAsked.size,
  };
}
