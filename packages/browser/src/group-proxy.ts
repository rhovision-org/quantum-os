// Resource-local candidate caretaker for #103/#107. The store is owned by
// the resource, not by a requester. Its compare-and-swap must commit the
// complete row (proxy + admission view + receipts) as one transaction.
// Never initialize/update admission views from unverified room gossip.
import { canonicalJson } from "./qos-process.js";
import { authorizeGroupAction, proxySetPayloadHash,
  type GroupAction, type LocalApproval, type MembershipSnapshot } from "./group-authority.js";

const HEX=/^[0-9a-f]{64}$/;
const NONCE=/^[0-9a-f]{32}$/;
const MAX_RECEIPTS=4096;
const MAX_RIGHTS=127;
export type Owner={kind:"user"|"group";anchor:string};
export interface Proxy {
  id:string; owner:Owner; holder:string; target:string;
  rights:number; ceiling:number; enabled:boolean; expires:number|null; version:number;
}
export interface AdmissionView {
  snapshot:MembershipSnapshot; approvals:LocalApproval[]; contested:string[];
}
export interface CaretakerRow {
  revision:number;
  proxy:Proxy;
  // A resource-local allowlist: approval does not grant capabilities the
  // resource itself cannot exercise. This is not a public target registry.
  targets:string[];
  admission:AdmissionView|null;
  spent:string[];
  // The owner's own record of whom this was made for. Shown in the owner's
  // list and nothing else: access is decided by proxy.holder alone.
  // `group`: made by sharing with that group, so it ends when they leave it.
  // `sent`: false while the invitation still has to reach them.
  recipient?:{peer:string;label:string;group?:string;sent?:boolean};
  // Name and type per allowed target. The bytes are stored once by hash.
  files?:Record<string,{name:string;mime:string}>;
}
export interface AtomicCaretakerStore {
  load(id:string):Promise<CaretakerRow|null>;
  compareAndSwap(id:string,revision:number,next:CaretakerRow):Promise<boolean>;
}
export type ProxyChange=Pick<Proxy,"owner"|"target"|"rights"|"enabled"|"expires">;
type Refusal="invalid"|"stale"|"replayed"|"quorum"|"owner"|"gone"|"revoked"|"forbidden"|"capacity";
type Result<T>={ok:true;value:T}|{ok:false;reason:Refusal};
const refuse=(reason:Refusal):Result<never>=>({ok:false,reason});
const validVersion=(v:number)=>Number.isSafeInteger(v)&&v>=0;
const validRights=(v:number)=>Number.isSafeInteger(v)&&v>=0&&v<=MAX_RIGHTS;
const validOwner=(o:Owner)=>!!o&&(o.kind==="user"||o.kind==="group")&&HEX.test(o.anchor);
const validExpiry=(v:number|null)=>v===null||validVersion(v);

function validRow(row:CaretakerRow|null,id:string):row is CaretakerRow {
  if(!row||!row.proxy||!Array.isArray(row.targets)||!Array.isArray(row.spent))return false;
  const p=row.proxy;
  return p.id===id&&HEX.test(id)&&validVersion(row.revision)&&validVersion(p.version)&&
    validOwner(p.owner)&&HEX.test(p.holder)&&HEX.test(p.target)&&row.targets.includes(p.target)&&
    row.targets.length<=128&&row.targets.every(x=>HEX.test(x))&&
    validRights(p.rights)&&validRights(p.ceiling)&&(p.rights&~p.ceiling)===0&&
    typeof p.enabled==="boolean"&&validExpiry(p.expires)&&row.spent.length<=MAX_RECEIPTS&&
    row.spent.every(x=>HEX.test(x))&&new Set(row.spent).size===row.spent.length;
}
function validChange(p:Proxy, row:CaretakerRow,c:ProxyChange):boolean {
  return !!c&&Object.keys(c).sort().join(",")==="enabled,expires,owner,rights,target"&&
    validOwner(c.owner)&&row.targets.includes(c.target)&&validRights(c.rights)&&
    (c.rights&~p.rights)===0&&typeof c.enabled==="boolean"&&validExpiry(c.expires)&&
    (p.expires===null||(c.expires!==null&&c.expires<=p.expires));
}
function available(p:Proxy,holder:string,right:number,now:number):Refusal|null {
  if(p.holder!==holder)return "forbidden";
  if(!p.enabled||(p.expires!==null&&p.expires<=now))return "revoked";
  if(!validRights(right)||!right||(p.rights&right)!==right)return "forbidden";
  return null;
}

export class GroupProxyCaretaker {
  constructor(private store:AtomicCaretakerStore,private now:()=>number=Date.now){}
  /** Local resource-owner action, never an identity asserted by a remote
   * requester. Group ownership cannot be changed through this path.
   */
  async applyUser(id:string,actor:string,version:number,change:ProxyChange):Promise<Result<Proxy>> {
    const c=structuredClone(change);
    const row=await this.store.load(id);
    if(!row)return refuse("gone");
    if(!validRow(row,id))return refuse("invalid");
    const p=row.proxy;
    if(p.owner.kind!=="user"||p.owner.anchor!==actor)return refuse("owner");
    if(p.version!==version)return refuse("stale");
    if(!validChange(p,row,c)||c.owner.kind!=="user")return refuse("forbidden");
    if(!validVersion(row.revision+1)||!validVersion(p.version+1))return refuse("capacity");
    const next:Proxy={...p,...c,version:p.version+1};
    if(!await this.store.compareAndSwap(id,row.revision,{...row,revision:row.revision+1,proxy:next,admission:null}))
      return refuse("stale");
    return {ok:true,value:structuredClone(next)};
  }

  /** Only the resource-local admitted view supplies approvals. The request
   * contains an action and exact change; never an authority snapshot.
   */
  async applyGroup(action:GroupAction,change:ProxyChange):Promise<Result<Proxy>> {
    // Freeze the caller's intent across all asynchronous checks.
    const a=structuredClone(action),c=structuredClone(change);
    const row=await this.store.load(a.resource);
    if(!row)return refuse("gone");
    if(!validRow(row,a.resource))return refuse("invalid");
    const p=row.proxy,view=row.admission;
    if(p.owner.kind!=="group"||p.owner.anchor!==a.group)return refuse("owner");
    if(!view||view.snapshot?.group!==p.owner.anchor||!Array.isArray(view.approvals)||
      !Array.isArray(view.contested))return refuse("invalid");
    if(!validChange(p,row,c))return refuse("forbidden");
    const payloadHash=await proxySetPayloadHash(c);
    const decision=await authorizeGroupAction({snapshot:view.snapshot,action:a,currentVersion:p.version,
      actualPayloadHash:payloadHash,approvals:view.approvals,contested:new Set(view.contested),spent:new Set(row.spent)});
    if(!decision.ok)return refuse(decision.reason);
    if(row.spent.length>=MAX_RECEIPTS||!validVersion(p.version+1)||!validVersion(row.revision+1))return refuse("capacity");
    const next:Proxy={...p,...c,version:p.version+1};
    const updated:CaretakerRow={...row,revision:row.revision+1,proxy:next,
      // Transferred authority must obtain its own independently admitted view.
      admission:canonicalJson(next.owner)===canonicalJson(p.owner)?view:null,
      spent:[...row.spent,decision.receipt]};
    // CAS includes membership/admission changes, not just proxy.version.
    // A competing transfer/revoke cannot leave a receipt without its effect.
    if(!await this.store.compareAndSwap(p.id,row.revision,updated))return refuse("stale");
    return {ok:true,value:structuredClone(next)};
  }

  /** Internal resource-side observation; never send the target as a capability.
   * The revision is also checked after asynchronous I/O and before each send.
   */
  async inspectUse(id:string,holder:string,right:number,revision?:number):Promise<Result<{target:string;revision:number}>> {
    const row=await this.store.load(id);
    if(!row)return refuse("gone");
    if(!validRow(row,id))return refuse("invalid");
    const error=available(row.proxy,holder,right,this.now());
    if(error)return refuse(error);
    if(revision!==undefined&&row.revision!==revision)return refuse("stale");
    return {ok:true,value:{target:row.proxy.target,revision:row.revision}};
  }

  /** Resource provider callback: target never becomes a holder capability.
   * Check before and after asynchronous I/O. A caller must not provide a
   * separate raw-target bypass.
   */
  async use<T>(id:string,holder:string,right:number,read:(target:string)=>Promise<T>):Promise<Result<T>> {
    const before=await this.inspectUse(id,holder,right);
    if(!before.ok)return before;
    const value=await read(before.value.target);
    const after=await this.inspectUse(id,holder,right,before.value.revision);
    if(!after.ok)return after;
    return {ok:true,value};
  }
}

/** Real browser resource storage: a single IndexedDB read/write transaction
 * compares the revision and commits the entire replacement row. The database
 * is resource-local and not synchronized automatically. An admission adapter
 * must increment revision whenever it changes the trusted local view.
 */
export function indexedDbCaretaker(db:IDBDatabase,table:string):AtomicCaretakerStore {
  return {
    load(id){return new Promise((resolve,reject)=>{
      const tx=db.transaction(table,"readonly"),request=tx.objectStore(table).get(id);
      tx.oncomplete=()=>resolve(request.result??null);
      tx.onabort=()=>reject(tx.error??Error("proxy read aborted"));
      tx.onerror=()=>reject(tx.error??Error("proxy read failed"));
    });},
    compareAndSwap(id,revision,next){return new Promise((resolve,reject)=>{
      const tx=db.transaction(table,"readwrite"),store=tx.objectStore(table),request=store.get(id);
      let committed=false;
      request.onsuccess=()=>{
        if(!validRow(request.result??null,id)||request.result.revision!==revision)return;
        if(!validRow(next,id)||next.revision!==revision+1){tx.abort();return;}
        store.put(next,id);committed=true;
      };
      tx.oncomplete=()=>resolve(committed);
      tx.onabort=()=>reject(tx.error??Error("proxy transaction aborted"));
      tx.onerror=()=>reject(tx.error??Error("proxy transaction failed"));
    });}
  };
}
