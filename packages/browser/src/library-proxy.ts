// #107: a resource-local private library. Reuse the same caretaker and
// content hashes as the group-proxy and public library. Private bytes never
// enter the public OPFS library/index, holder announcements or sync gossip.
// A room peer ID is a transport lease, not independently verified authorship.
import { canonicalJson, sha256Hex } from "./qos-process.js";
import { hashBlob } from "./library.js";
import type { GroupAction } from "./group-authority.js";
import { GroupProxyCaretaker, indexedDbCaretaker, type CaretakerRow, type ProxyChange } from "./group-proxy.js";
import { FETCH_MAX, type ProxySource } from "./library-fetch.js";

const HEX=/^[0-9a-f]{64}$/;
export const MAX_PROXIES=64;
const MAX_TARGETS=8;
const READ=1;
const token=()=>Array.from(crypto.getRandomValues(new Uint8Array(32)),n=>n.toString(16).padStart(2,"0")).join("");
const holderFor=(room:string,peer:string)=>sha256Hex(canonicalJson(["qos/library-proxy/1",room,peer]));
const request=<T>(r:IDBRequest<T>)=>new Promise<T>((resolve,reject)=>{
  r.onsuccess=()=>resolve(r.result);
  r.onerror=()=>reject(r.error??Error("private library storage refused"));
});
const complete=(tx:IDBTransaction)=>new Promise<void>((resolve,reject)=>{
  tx.oncomplete=()=>resolve();
  tx.onabort=()=>reject(tx.error??Error("private library transaction aborted"));
  tx.onerror=()=>reject(tx.error??Error("private library transaction failed"));
});

export class LibraryProxyStore {
  private db?:Promise<IDBDatabase>;
  private closed=false;
  constructor(readonly room:string){}
  private async open():Promise<IDBDatabase>{
    if(this.closed)throw Error("private library closed");
    if(!this.db)this.db=(async()=>{
      const scope=await sha256Hex(canonicalJson(["qos/library-proxy-db/1",this.room]));
      const r=indexedDB.open("qos-library-proxy-"+scope,1);
      r.onupgradeneeded=()=>{
        r.result.createObjectStore("proxy");
        r.result.createObjectStore("bytes");
      };
      return request(r);
    })();
    return this.db;
  }
  async close():Promise<void>{this.closed=true;if(this.db)(await this.db).close();}

  /** Local user creates a READ-only proxy, bound to the selected peer lease.
   * Multiple chosen files are the only possible repoint targets.
   * No arbitrary group roster can provision a group-owned row here.
   */
  async create(actor:string,peer:string,files:readonly File[],label=""):Promise<CaretakerRow>{
    if(!HEX.test(actor)||!peer||peer.length>256||!files.length||files.length>MAX_TARGETS||
      files.some(f=>f.size<=0)||files.reduce((n,f)=>n+f.size,0)>FETCH_MAX)throw Error("choose 1–8 nonempty files, at most 64 MiB total");
    const holder=await holderFor(this.room,peer);
    const blobs=new Map<string,Blob>(),names:NonNullable<CaretakerRow["files"]>={};
    for(const file of files){
      const hash=await hashBlob(file);
      blobs.set(hash,file);names[hash]={name:file.name.slice(0,200),mime:file.type.slice(0,100)};
    }
    const targets=[...blobs.keys()];
    const id=token();
    const row:CaretakerRow={revision:0,proxy:{id,owner:{kind:"user",anchor:actor},holder,target:targets[0],
      rights:READ,ceiling:READ,enabled:true,expires:null,version:0},targets,admission:null,spent:[],
      recipient:{peer,label:label.slice(0,100)},files:names};
    const db=await this.open(),tx=db.transaction(["proxy","bytes"],"readwrite");
    const done=complete(tx),rows=tx.objectStore("proxy"),bytes=tx.objectStore("bytes");
    // The quota check and all initial bytes/authority commit together.
    // Bytes are keyed by content hash, so one file shared with several people
    // is stored once; remove() drops it with the last proxy that names it.
    let full=false;
    const count=rows.count();
    count.onsuccess=()=>{
      if(count.result>=MAX_PROXIES){full=true;tx.abort();return;}
      rows.add(row,id);
      for(const [hash,blob] of blobs)bytes.put(blob,hash);
    };
    try{await done;}
    catch(e){throw full?Error("this room already holds "+MAX_PROXIES+" private proxies; delete one first"):e;}
    return row;
  }

  /** Forget a proxy for good: its row, and any bytes no other proxy names, in
   * one transaction. The holder's token then answers "gone". Only the owning
   * individual; a group-owned row is not one member's to delete. */
  async remove(actor:string,id:string):Promise<{ok:true}|{ok:false;reason:"gone"|"owner"}>{
    const db=await this.open(),tx=db.transaction(["proxy","bytes"],"readwrite");
    const done=complete(tx),rows=tx.objectStore("proxy"),bytes=tx.objectStore("bytes");
    let result:{ok:true}|{ok:false;reason:"gone"|"owner"}={ok:false,reason:"gone"};
    const all=rows.getAll();
    all.onsuccess=()=>{
      const list=all.result as CaretakerRow[],row=list.find(r=>r?.proxy?.id===id);
      if(!row)return;
      if(row.proxy.owner.kind!=="user"||row.proxy.owner.anchor!==actor){result={ok:false,reason:"owner"};return;}
      const kept=new Set(list.filter(r=>r!==row).flatMap(r=>r?.targets??[]));
      rows.delete(id);
      for(const hash of row.targets)if(!kept.has(hash))bytes.delete(hash);
      result={ok:true};
    };
    await done;
    return result;
  }

  async list(actor:string):Promise<CaretakerRow[]>{
    const db=await this.open();
    const rows=await request(db.transaction("proxy","readonly").objectStore("proxy").getAll()) as CaretakerRow[];
    return rows.filter(r=>r?.proxy?.owner?.kind==="user"&&r.proxy.owner.anchor===actor);
  }

  async mutate(actor:string,id:string,change:Partial<Pick<ProxyChange,"target"|"enabled"|"expires">>){
    const db=await this.open(),store=indexedDbCaretaker(db,"proxy"),row=await store.load(id);
    if(!row)return {ok:false,reason:"gone"} as const;
    const p=row.proxy;
    return new GroupProxyCaretaker(store).applyUser(id,actor,p.version,{
      owner:p.owner,target:change.target??p.target,rights:p.rights,
      enabled:change.enabled??p.enabled,expires:change.expires===undefined?p.expires:change.expires,
    });
  }

  /** Local adapter for an independently admitted group-owned row. No wire
   * handler or UI is allowed to create such a row from room gossip. */
  async applyGroup(action:GroupAction,change:ProxyChange){
    const db=await this.open();
    return new GroupProxyCaretaker(indexedDbCaretaker(db,"proxy")).applyGroup(action,change);
  }

  /** The only network-facing resource reader: the private blob is read only
   * after the caretaker checks the holder. Its digest and revision must still
   * match; every subsequent chunk is fenced by the same revision.
   */
  async source(id:string,peer:string):Promise<ProxySource>{
    const db=await this.open(),store=indexedDbCaretaker(db,"proxy");
    const holder=await holderFor(this.room,peer),caretaker=new GroupProxyCaretaker(store);
    const view=await caretaker.inspectUse(id,holder,READ);
    if(!view.ok)return {ok:false,why:view.reason};
    const {target,revision}=view.value;
    const blob=await request(db.transaction("bytes","readonly").objectStore("bytes").get(target)) as Blob|undefined;
    if(!(blob instanceof Blob))return {ok:false,why:"gone"};
    if(blob.size>FETCH_MAX||await hashBlob(blob)!==target)return {ok:false,why:"invalid"};
    const named=(await store.load(id))?.files?.[target];
    const check=async()=>{
      const next=await caretaker.inspectUse(id,holder,READ,revision);
      return next.ok?null:next.reason;
    };
    const refusal=await check();
    if(refusal)return {ok:false,why:refusal};
    return {ok:true,file:new File([blob],named?.name??"file",{type:named?.mime??""}),contentHash:target,check};
  }
}
