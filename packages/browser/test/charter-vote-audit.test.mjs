import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";
const bundle = await build({
  stdin: { contents: [
    'export { auditCharterVoteV2 } from "./src/charter-vote-audit.js";',
    'export { buildQosCharterV2 } from "./src/charter-v2-consumer.ts";',
    'export { projectLegacySuccessCharterBody } from "./src/success-charter.js";',
    'export { charterOpeningPlan } from "./src/charter-opening-plan.js";',
    'export { verifyCharterAuthorizations, charterProposalId, signCharterAuthorization, revAddressFromPublicKey } from "./src/charter-chain.js";',
    'export { auditVote } from "./src/charter-policy.js";',
  ].join("\n"), resolveDir: fileURLToPath(new URL("../", import.meta.url)), loader:"ts" },
  bundle:true, write:false, format:"esm", platform:"node",
});
const m = await import("data:text/javascript;base64," + Buffer.from(bundle.outputFiles[0].text).toString("base64"));
const { content: legacy } = JSON.parse(readFileSync(new URL("../../../contract/success-charter-1-vector.json", import.meta.url), "utf8"));
const project = m.projectLegacySuccessCharterBody;
const key = "01".repeat(32);
const simple = {id:"simple-majority",version:1,settings:{}};
const quorum = (n,d) => ({id:"majority-with-quorum",version:1,settings:{quorum:{numerator:n,denominator:d}}});
const voters = ["a","b","c"];
const issueUri = "rho:id:issue", groupUri = "rho:id:group", nodeUrl = "https://fixture.invalid";
const observedBlockHash = "1".repeat(64);
function make(rule, ballots={a:["approve"]}, weights={a:1}, winner="approve") {
  const {content,charterHash}=m.buildQosCharterV2(legacy,rule);
  const signature=m.signCharterAuthorization(charterHash,legacy.proposer,key);
  const revAddr=m.revAddressFromPublicKey(signature.split(":")[2]);
  const trusted=[{anchor:legacy.proposer,revAddr,role:"admin"}];
  const verifyWallet = signed => m.verifyCharterAuthorizations(signed,trusted).valid === true;
  const charter={...content,charterHash,signatures:[signature]};
  const plan=m.charterOpeningPlan(charter,voters,project);
  const id=m.charterProposalId(charterHash);
  const issue={id, gid:charter.group.id, title:plan.title, voters, guests:[],
    status:"closed", mode:plan.mode,options:plan.options, observedBlockHash,issueUri,groupUri,nodeUrl,ballots};
  const native={observedBlockHash,issueUri,groupUri,nodeUrl,groupId:issue.gid,proposalId:id,
    mode:plan.mode,ballots,weights,winner};
  return {issue,charter,verifyWallet,native,
    audit:(i=issue,n=native,c=charter,w=verifyWallet)=>m.auditCharterVoteV2(i,c,project,w,n)};
}
const s=make(simple), q4=make(quorum(1,4)), q2=make(quorum(1,2)), q3=make(quorum(1,3));
for (const [x, finding] of [[s,"majority"],[q4,"majority"],[q2,"no-quorum"],[q3,"unverified"]]) {
  const result=x.audit();
  assert.equal(result.ruleVerified,true);
  assert.equal(result.status,"pending");
  assert.equal(result.rollHistory,"not-reported");
  assert.equal(result.voteAudit.finding,finding);
}
assert.equal(q3.audit().voteAudit.reason,"quorum-equality-policy-unselected");
assert.notEqual(q2.charter.charterHash,q4.charter.charterHash);
assert.throws(()=>q4.audit(q4.issue,q4.native,q2.charter),/signed content/);
assert.throws(()=>q4.audit(q4.issue,q4.native,q4.charter,()=>false),/wallets not verified/);
assert.equal(q4.audit(q4.issue,q4.native,null).voteAudit.reason,"signed-artifact-unverified");
assert.equal(q4.audit({...q4.issue,status:"open"}).voteAudit.reason,"issue-not-closed");
assert.equal(q4.audit(q4.issue,null).voteAudit.reason,"matched-native-tally-unavailable");
assert.equal(q2.audit(q2.issue,null).voteAudit.finding,"unverified");
assert.throws(()=>q4.audit(q4.issue,{...q4.native, observedBlockHash:"2".repeat(64)}),/snapshot mismatch/);
assert.throws(()=>q4.audit(q4.issue,{...q4.native, issueUri:"rho:id:another"}),/snapshot mismatch/);
assert.throws(()=>q4.audit(q4.issue,{...q4.native, nodeUrl:"https://unscoped.invalid"}),/snapshot mismatch/);
assert.throws(()=>q4.audit(q4.issue,{...q4.native, ballots:{a:["reject"]}}),/ballot snapshot mismatch/);
assert.throws(()=>q4.audit(q4.issue,{...q4.native, weights:{}}),/missing native ballot weight/);
assert.throws(()=>q4.audit(q4.issue,{...q4.native, winner:"reject"}),/inconsistent native tally winner/);
assert.throws(()=>make(simple,{d:["approve"]},{d:1}).audit(),/invalid charter ballot/);
assert.equal(make(simple,{}, {}, null).audit().voteAudit.finding,"no-ballots");
assert.equal(make(simple,{a:["approve"],b:["abstain"]},{a:1,b:1}).audit().voteAudit.reason,"abstention-policy-unselected");
assert.equal(make(simple,{a:["approve"],b:["reject"]},{a:1,b:1}).audit().voteAudit.reason,"no-unique-weighted-winner");
assert.equal(make(simple,{a:["approve"],b:["reject"]},{a:Number.MAX_SAFE_INTEGER,b:Number.MAX_SAFE_INTEGER-1}).audit().voteAudit.finding,"majority");
assert.deepEqual(m.auditVote(voters,{a:["approve"]},null),{cast:1,finding:"no-quorum"});
console.log("PASS committed V2 rule diagnostics: same evidence yields majority or no-quorum; no abstention/equality default; unsigned/unmatched/no-tally refused; legacy and pending unchanged");
