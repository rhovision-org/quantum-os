// Pinned Rholo BlockMessageProto / RholangStateProto / ProcessedDeployProto
// decoder for the D-1 charter inclusion diagnostic. Source:
// rholo@2f762a949f612030a23e837ea4627927fe0e5173 models/proto/casper.proto.
// Hash binding does NOT establish a trusted block hash or consensus finality.
import { blake2b } from "@noble/hashes/blake2.js";
import { secp256k1 } from "@noble/curves/secp256k1.js";
import { charterDeployDigest } from "./charter-deploy.js";
import { revAddressFromPublicKey } from "./charter-chain.js";

const HASH = /^[a-f0-9]{64}$/i;
const hex = b => Array.from(b,x=>x.toString(16).padStart(2,"0")).join("");
const unhex = s => {
  const out=new Uint8Array(s.length/2);
  for(let i=0;i<out.length;i++)out[i]=parseInt(s.slice(2*i,2*i+2),16);
  return out;
};
const utf8 = new TextDecoder("utf-8",{fatal:true,ignoreBOM:true});
const fail = reason => { throw new Error("Raw block evidence: "+reason); };
const LIMIT = 16 * 1024 * 1024;

// Minimal strict protobuf reader; nested logs are skipped as length-delimited
// bytes. Reject truncation, overlong varints, groups, and duplicate singulars.
function fields(bytes) {
  let p=0; const out=new Map();
  function vint() {
    let n=0n;
    for(let i=0;i<10;i++) {
      if(p>=bytes.length)fail("truncated varint");
      const b=bytes[p++];
      if(i===9&&b>1)fail("varint overflow");
      n|=BigInt(b&127)<<BigInt(i*7);
      if(!(b&128)) {
        if(i>0&&(b&127)===0)fail("noncanonical varint");
        return n;
      }
    }
    fail("varint overflow");
  }
  while(p<bytes.length) {
    const key=vint(), id=Number(key>>3n), wire=Number(key&7n);
    if(id<1||id>536870911)fail("invalid field");
    let value;
    if(wire===0)value=vint();
    else if(wire===2) {
      const length=vint();
      if(length>BigInt(bytes.length-p))fail("truncated field");
      const end=p+Number(length);value=bytes.subarray(p,end);p=end;
    } else if(wire===1||wire===5) {
      const end=p+(wire===1?8:4);
      if(end>bytes.length)fail("truncated fixed field");
      value=bytes.subarray(p,end);p=end;
    } else fail("unsupported wire type");
    const list=out.get(id)||[];list.push({wire,value});out.set(id,list);
  }
  return out;
}
function one(m,id,wire,required=false) {
  const list=m.get(id)||[];
  if(list.length>1||list.some(x=>x.wire!==wire)||required&&list.length!==1)
    fail("missing, duplicate or wrong-wire field "+id);
  return list[0]?.value;
}
function many(m,id,wire) {
  const list=m.get(id)||[];
  if(list.some(x=>x.wire!==wire))fail("wrong-wire repeated field "+id);
  return list.map(x=>x.value);
}
const bytes=(m,id,required=false)=>one(m,id,2,required)||new Uint8Array();
const str=(m,id,required=false)=>utf8.decode(bytes(m,id,required));
function number(m,id) {
  const v=one(m,id,0)||0n;
  if(v>BigInt(Number.MAX_SAFE_INTEGER))fail("unsafe integer");
  return Number(v);
}
function decodeRawBlock(raw,blockHash,expectedShard) {
  if(!HASH.test(blockHash||"")||raw?.blockHash!==blockHash||typeof raw.encoded!=="string"||
     raw.encoded.length>LIMIT*2||!raw.encoded.length||raw.encoded.length%2!==0||/[^a-f0-9]/i.test(raw.encoded))
    fail("invalid block envelope");
  const encoded=unhex(raw.encoded);
  if(hex(blake2b(encoded,{dkLen:32}))!==blockHash)fail("block preimage hash mismatch");
  const b=fields(encoded);
  if(hex(bytes(b,3,true))!=="00".repeat(32)||bytes(b,16).length)
    fail("not a cleared block preimage");
  const shard=str(b,2,true);
  if(shard!==expectedShard)fail("block shard mismatch");
  const parents=many(b,9,2).map(hex);
  if(parents.some(h=>!HASH.test(h)||h===blockHash)||new Set(parents).size!==parents.length)
    fail("invalid justifications");
  const preStateHash=hex(bytes(b,7,true)),postStateHash=hex(bytes(b,8,true));
  if(!HASH.test(preStateHash)||!HASH.test(postStateHash))fail("invalid state roots");
  return {b,header:{blockHash,blockNumber:number(b,4),shard,parents,preStateHash,postStateHash}};
}
export function verifyRawBlockHeader(raw,blockHash,expectedShard) {
  return decodeRawBlock(raw,blockHash,expectedShard).header;
}

// Hash each EventProto in its original order and length framing. This commits
// the recorded log, not a re-execution or the semantics of its COMM events.
function traceCommitment(p) {
  const events=many(p,3,2), counts={produce:0,consume:0,comm:0};
  const hash=blake2b.create({dkLen:32});
  hash.update(new TextEncoder().encode("qos-rholo-deploy-log/1\n"));
  for(const event of events) {
    const e=fields(event), keys=[...e.keys()];
    if(keys.length!==1||![1,2,3].includes(keys[0]))fail("invalid event oneof");
    one(e,keys[0],2,true);
    counts[["produce","consume","comm"][keys[0]-1]]++;
    const length=new Uint8Array(4);new DataView(length.buffer).setUint32(0,event.length);
    hash.update(length);hash.update(event);
  }
  return {eventCount:events.length,...counts,digest:hex(hash.digest()),
    evidence:"hash-bound-recorded-deploy-log",replayVerified:false};
}
export function verifyRawDeploy(raw,blockHash,genesis,sig,expectedShard,expectedData,expectedDeployer) {
  if(!HASH.test(genesis||"")||typeof sig!=="string"||!/^(?:[a-f0-9]{2}){8,72}$/i.test(sig))
    fail("invalid signature envelope");
  const {b,header}=decodeRawBlock(raw,blockHash,expectedShard);
  const shard=header.shard;
  const state=fields(bytes(b,14,true));
  const matches=[];
  for(const row of many(state,1,2)) {
    const p=fields(row), d=fields(bytes(p,1,true));
    if(hex(bytes(d,4,true))!==sig)continue;
    if(number(p,4)!==0||str(p,5)!=="")fail("processed deploy errored");
    // D-1 journal signs these fields only. Any attachments or unknown fields
    // in the selected deploy are outside this version's supported preimage.
    const known=new Set([1,2,3,4,5,7,8,10,11]);
    if([...d.keys()].some(k=>!known.has(k)))fail("unsupported signed deploy field");
    const deployer=hex(bytes(d,1,true));
    const data={term:str(d,2,true),timestamp:number(d,3),phloPrice:number(d,7),
      phloLimit:number(d,8),validAfterBlockNumber:number(d,10),shardId:str(d,11,true)};
    if(str(d,5,true)!=="secp256k1"||data.shardId!==shard||
       !/^[a-f0-9]{130}$/.test(deployer)||
       !secp256k1.verify(unhex(sig),charterDeployDigest(data,genesis),unhex(deployer),
         {prehash:false,format:"der"}))
      fail("D-1 deploy signature or domain mismatch");
    if(expectedData&&Object.keys(data).some(k=>data[k]!==expectedData[k]))
      fail("signed data mismatch");
    if(expectedDeployer!==undefined&&deployer!==expectedDeployer)
      fail("deployer mismatch");
    matches.push({data,deployer,signature:sig,trace:traceCommitment(p),
      wallet:revAddressFromPublicKey(hex(secp256k1.Point.fromHex(deployer).toBytes(true)))});
  }
  if(matches.length!==1)fail("expected exactly one included deploy");
  return {...matches[0],...header,evidence:"hash-bound-deploy-inclusion"};
}

/** Prove a path of hash-committed justification references, not consensus,
 * state-transition validity, or a total ordering of concurrent DAG branches.
 * The caller supplies a read-only raw-block loader. Bounded, fail closed. */
export async function verifyInstallationAncestry(loadRaw,openingHash,installationHashes,shard,maxBlocks=128) {
  if(!HASH.test(openingHash||"")||!Array.isArray(installationHashes)||!installationHashes.length||
     installationHashes.some(h=>!HASH.test(h||""))||!Number.isSafeInteger(maxBlocks)||maxBlocks<1||maxBlocks>512)
    fail("invalid ancestry request");
  const remaining=new Set(installationHashes);
  // Same block is not evidence of installation-before-opening.
  if(remaining.has(openingHash))fail("same-block installation order unverified");
  const seen=new Map(), paths=new Map(), queue=[{hash:openingHash,childHeight:null,parent:null}];
  let cursor=0;
  while(cursor<queue.length&&remaining.size){
    const entry=queue[cursor++];
    let h=seen.get(entry.hash);
    if(!h){
      if(seen.size>=maxBlocks)fail("ancestry budget exhausted");
      h=verifyRawBlockHeader(await loadRaw(entry.hash),entry.hash,shard);
      seen.set(entry.hash,h);
    }
    if(entry.childHeight!==null&&h.blockNumber>=entry.childHeight)fail("nondecreasing justification height");
    if(paths.has(entry.hash))continue;
    paths.set(entry.hash,entry.parent);
    if(remaining.delete(entry.hash)&&!remaining.size)break;
    for(const parent of h.parents){
      if(queue.length>=maxBlocks*256)fail("ancestry edge budget exhausted");
      queue.push({hash:parent,childHeight:h.blockNumber,parent:entry.hash});
    }
  }
  if(remaining.size)fail("installation not in observed ancestry");
  const witnesses=installationHashes.map(hash=>{
    const path=[];
    for(let p=hash;p!==null;p=paths.get(p))path.push(p);
    return {installationBlock:hash,path:path.reverse()};
  });
  return {evidence:"hash-bound-justification-path",openingBlock:openingHash,witnesses,
    blocksRead:seen.size,finalityVerified:false,executionOrderVerified:false,registryBinding:"unverified"};
}
