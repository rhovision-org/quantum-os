// Single-validator fixture only. Walk the exact parent chain, never a height-selected sibling.
import assert from "node:assert/strict";
import {verifyRawBlockHeader,verifyRawDeploy} from "../../packages/browser/src/charter-block-evidence.js";
import {installGroupProgram,installIssueProgram} from "../../packages/browser/src/rgov-core.js";

export async function replayInput(w,load,expected,term) {
  const blocks=[];
  let hash=w.opening.blockHash, height, expectedPost, size=0;
  for (;;) {
    assert(blocks.length<128,"fixture history limit");
    const raw=w.rawBlocks[hash]??await load(hash);
    size+=raw.encoded.length;
    assert(size<=64*1024*1024,"fixture bytes limit");
    const h=verifyRawBlockHeader(raw,hash,w.shard);
    expectedPost??=h.postStateHash;
    if(height!==undefined)assert.equal(h.blockNumber,height-1,"non-contiguous history");
    blocks.push(raw);
    height=h.blockNumber;
    if(height===0){
      assert.equal(hash,w.genesis,"wrong genesis");
      assert.equal(h.parents.length,0);
      break;
    }
    assert.equal(h.parents.length,1,"expected linear fixture");
    hash=h.parents[0];
  }
  const target=({blockHash,deployId},program)=>{
    const raw=blocks.find(b=>b.blockHash===blockHash);
    assert(raw,"target outside fixture");
    const d=verifyRawDeploy(raw,blockHash,w.genesis,deployId,w.shard);
    assert.equal(d.data.term,program,"unexpected target term");
    assert.equal(d.wallet,expected[3],"fixture wallet");
    return {blockHash,deployId,term:program};
  };
  assert.equal(w.installations.length,2);
  const installs=w.installations.map((item,i)=>{
    const {kind,uri,owner}=item;
    assert.equal(kind,i?"Issue":"Group");
    assert.equal(owner,expected[3]);
    const program=i?installIssueProgram():installGroupProgram();
    return {kind,uri,owner,target:target(item,"new return in {\n"+program+"\n}")};
  });
  assert.notEqual(installs[0].uri,installs[1].uri);
  const signed=w.opening.data.term;
  assert.match(signed,/^\/\/ qos-charter-receipt\/2 [a-f0-9]{64}\n/);
  assert.equal(signed.slice(signed.indexOf("\n")+1),"new return in {\n"+term+"\n}");
  return {genesis:w.genesis,expectedPost,blocks:blocks.reverse(),installs,opening:target(w.opening,signed),expected};
}
