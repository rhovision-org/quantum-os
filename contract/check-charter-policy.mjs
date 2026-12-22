// Executed against both clients' production encoders with the same signed vector.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
export function checkPolicy(policy, charter) {
  const {opening, inspectReference, archiveCharter, resolveCharter, auditVote} = policy;
  const plan = opening(charter, ["b","a","c"]);
  assert.deepEqual(plan,opening(charter,["c","b","a"]));
  const checksum = createHash("sha256").update(plan.title).digest("hex");
  assert.equal(checksum,"c3529c0be886499cb19b5686948c30848d687180346a782e4f64f0beac94c44c");
  assert.ok(!decodeURIComponent(plan.title).includes("objectives"));
  assert.ok(!plan.title.includes(charter.signatures[0].split(":")[3]));
  for (const voters of [[], ["a","a"], [""]]) assert.throws(()=>opening(charter,voters));
  const issue = {...plan, gid:charter.group.id, mode:"approval",status:"closed", guests:[], rollLog:[]};
  const read = i => inspectReference(i, issue.gid, charter.charterHash);
  assert.equal(read(issue).locator,plan.locator);
  for (const change of [{voters:["a","b","d"]},{rollLog:[{ballotsBefore:0}]},{guests:["d"]},
      {title:plan.title.replace("2*cast","3*cast")},{options:["approve","reject"]}])
    assert.throws(()=>read({...issue,...change}));
  const db = new Map();
  const store = {setItem:(k,v)=>db.set(k,v),getItem:k=>db.get(k)};
  assert.equal(policy.checkLocalCopy(issue,read(issue),store),"unavailable");
  archiveCharter(charter,plan.locator,store);
  assert.equal(policy.checkLocalCopy(issue,read(issue),store),"hash-verified");
  assert.deepEqual(resolveCharter(plan.locator,store),charter);
  db.set(plan.locator,"{}");
  assert.throws(()=>resolveCharter(plan.locator,store));
  assert.throws(()=>archiveCharter(charter,plan.locator,{setItem(){},getItem(){return null;}}));
  const ballots = {a:["approve"],b:["abstain"]};
  const tally = {ballots,mode:"approval",weights:{a:2,b:1},winner:"approve"};
  const audit = native=>auditVote(plan.voters,ballots,native);
  assert.equal(audit(tally).finding,"majority");
  assert.equal(audit({...tally,weights:{a:1,b:1}}).finding,"no-majority");
  assert.equal(auditVote(["a","b","c","d"],ballots,null).finding,"no-quorum");
  assert.equal(auditVote(["a"],{},null).finding,"no-quorum");
  assert.throws(()=>audit({...tally,ballots:{}}));
  assert.throws(()=>audit({...tally,weights:{a:1}}));
  assert.throws(()=>audit({...tally,winner:"reject"}));
  assert.throws(()=>auditVote(plan.voters,{x:["approve"]},null));
  assert.throws(()=>auditVote(plan.voters,{a:["approve","reject"]},null));
}
