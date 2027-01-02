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
export const MAX_PROXIES=256;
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

export type Recipient={peer:string;label:string;group?:string};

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
    return (await this.share(actor,[{peer,label}],files))[0];
  }

  /** One proxy per recipient over the same files: a share with a group is a
   * set of pair shares, each ended or changed alone. All commit together. */
  async share(actor:string,to:readonly Recipient[],files:readonly File[]):Promise<CaretakerRow[]>{
    if(!to.length||new Set(to.map(r=>r.peer)).size!==to.length)throw Error("nobody to share with");
    if(!HEX.test(actor)||to.some(r=>!r.peer||r.peer.length>256)||!files.length||files.length>MAX_TARGETS||
      files.some(f=>f.size<=0)||files.reduce((n,f)=>n+f.size,0)>FETCH_MAX)throw Error("choose 1–8 nonempty files, at most 64 MiB total");
    const blobs=new Map<string,Blob>(),names:NonNullable<CaretakerRow["files"]>={};
    for(const file of files){
      const hash=await hashBlob(file);
      blobs.set(hash,file);names[hash]={name:file.name.slice(0,200),mime:file.type.slice(0,100)};
    }
    const targets=[...blobs.keys()];
    const made=await Promise.all(to.map(r=>this.row(actor,r,{targets,files:names,target:targets[0],expires:null})));
    await this.insert(made,blobs);
    return made;
  }

  /** The same files for one more person, from bytes already stored here. */
  async add(actor:string,id:string,to:Recipient):Promise<CaretakerRow>{
    const from=(await this.list(actor)).find(r=>r.proxy.id===id);
    if(!from||!to.peer||to.peer.length>256)throw Error("no such proxy of yours");
    const {target,expires}=from.proxy;
    const made=await this.row(actor,to,{targets:from.targets,files:from.files,target,expires});
    await this.insert([made],new Map(),id);
    return made;
  }

  private async row(actor:string,to:Recipient,what:Pick<CaretakerRow,"targets"|"files">&{target:string;expires:number|null}):Promise<CaretakerRow>{
    return {revision:0,proxy:{id:token(),owner:{kind:"user",anchor:actor},holder:await holderFor(this.room,to.peer),
      target:what.target,rights:READ,ceiling:READ,enabled:true,expires:what.expires,version:0},
      targets:[...what.targets],admission:null,spent:[],files:what.files,
      recipient:{peer:to.peer,label:to.label.slice(0,100),sent:false,...(to.group?{group:to.group}:{})}};
  }

  /** `from`: the proxy whose bytes these rows reuse. It must still exist when
   * they commit, or a delete in between would leave them naming nothing. */
  private async insert(made:readonly CaretakerRow[],blobs:ReadonlyMap<string,Blob>,from?:string):Promise<void>{
    const db=await this.open(),tx=db.transaction(["proxy","bytes"],"readwrite");
    const done=complete(tx),rows=tx.objectStore("proxy"),bytes=tx.objectStore("bytes");
    // The quota check and all initial bytes/authority commit together.
    // Bytes are keyed by content hash, so one file shared with several people
    // is stored once; remove() drops it with the last proxy that names it.
    let why="";
    const count=rows.getAllKeys();
    count.onsuccess=()=>{
      const room=MAX_PROXIES-count.result.length;
      if(made.length>room){why="this needs "+made.length+" private proxies and the room has space for "+room+"; delete some first";tx.abort();return;}
      if(from!==undefined&&!count.result.includes(from)){why="no such proxy of yours";tx.abort();return;}
      for(const row of made)rows.add(row,row.proxy.id);
      for(const [hash,blob] of blobs)bytes.put(blob,hash);
    };
    try{await done;}
    catch(e){throw why?Error(why):e;}
  }

  /** Change the caller's own rows in one transaction. `edit` returns the new
   * row, or null to leave it. Returns the rows it changed. */
  private async edit(actor:string,edit:(row:CaretakerRow)=>CaretakerRow|null):Promise<CaretakerRow[]>{
    const db=await this.open(),tx=db.transaction("proxy","readwrite");
    const done=complete(tx),rows=tx.objectStore("proxy"),changed:CaretakerRow[]=[];
    const all=rows.getAll();
    all.onsuccess=()=>{
      for(const row of all.result as CaretakerRow[]){
        if(row?.proxy?.owner?.kind!=="user"||row.proxy.owner.anchor!==actor)continue;
        const next=edit(row);
        if(next){rows.put(next,next.proxy.id);changed.push(next);}
      }
    };
    await done;
    return changed;
  }

  /** End a group's shares with everyone not in `members` (everyone, for an
   * empty set). Each row then stops following the group, so turning one back
   * on by hand sticks. Only ever narrows: nobody is given access here. */
  async endGroup(actor:string,group:string,members:ReadonlySet<string>):Promise<CaretakerRow[]>{
    return this.edit(actor,row=>{
      const to=row.recipient;
      if(!to||to.group!==group||members.has(to.peer))return null;
      const {group:_left,...recipient}=to;
      return {...row,revision:row.revision+1,recipient,
        proxy:{...row.proxy,enabled:false,version:row.proxy.version+1}};
    });
  }

  /** The invitation reached them; not a change of access, so no revision. */
  async markSent(actor:string,id:string):Promise<void>{
    await this.edit(actor,row=>row.proxy.id===id&&row.recipient?{...row,recipient:{...row.recipient,sent:true}}:null);
  }

  /** Is there anything stored for this room? Asked before opening, so a
   * browser that never shared a file privately never makes a database. */
  static async exists(room:string):Promise<boolean>{
    if(!indexedDB.databases)return true;
    const name="qos-library-proxy-"+await sha256Hex(canonicalJson(["qos/library-proxy-db/1",room]));
    return (await indexedDB.databases()).some(d=>d.name===name);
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
