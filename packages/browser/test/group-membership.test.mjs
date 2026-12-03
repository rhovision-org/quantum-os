import assert from "node:assert/strict";
import { test } from "node:test";
import { build } from "esbuild";
import { fileURLToPath } from "node:url";

const bundle = await build({
  stdin: {
    contents: `export * from './src/group-membership.ts';
               export * from './src/gov.ts';
               export * from './src/group-membership-core.mjs';
               export { digest as nodeDigest, verifyRoomRecord as verifyNodeRecord }
               from '../../scripts/qos-cli/room-records.mjs';`,
    resolveDir: fileURLToPath(new URL("../", import.meta.url)), loader: "ts",
  },
  bundle: true, format: "esm", platform: "node", write: false,
  nodePaths: [fileURLToPath(new URL("../node_modules", import.meta.url))],
});
const { createMembershipProtocol, createSignedGroup, delegationApplies, groupFromRoot,
  isAdmin, membershipSigner, mergeMembership, mergeMembershipSnapshot, nextMembershipAction,
  nodeDigest, verifyNodeRecord } = await import(
  "data:text/javascript;base64," + Buffer.from(bundle.outputFiles[0].text).toString("base64")
);

const room = "test-membership";
const seed = n => new Uint8Array(32).fill(n);
const alice = membershipSigner(room, seed(1));
const bob = membershipSigner(room, seed(2));
const stranger = membershipSigner(room, seed(3));
const group = () => createSignedGroup(room, seed(1), "alice", "Alice", "A test group");

function action(g, signer, data) {
  return signer.sign({ group: g.id, seq: nextMembershipAction(g, signer.author).seq, ...data });
}
function apply(g, signer, data) {
  const record = action(g, signer, data);
  assert.equal(mergeMembership(g, room, [record]), true);
  return record;
}
function invite(g, issuer, role = "member") {
  return apply(g, issuer, { op: "invite", target: bob.author, peer: "bob", label: "Bob", role,
    after: nextMembershipAction(g, issuer.author).departed(bob.author) });
}

test("only the invitee can accept or decline, and a declined offer stays closed", () => {
  const g = group();
  const offer = invite(g, alice);
  assert.equal(g.members.bob, undefined);
  const imposter = action(g, stranger, { op: "accept", invite: offer.signature });
  assert.equal(mergeMembership(g, room, [imposter]), false);
  apply(g, bob, { op: "decline", invite: offer.signature });
  const denied = action(g, bob, { op: "accept", invite: offer.signature });
  assert.equal(mergeMembership(g, room, [denied]), false);
  const retry = invite(g, alice);
  const accept = apply(g, bob, { op: "accept", invite: retry.signature });
  assert.equal(g.members.bob.admission, accept.signature);
});

test("exit is issuer-independent, prunes both directions and survives reconnect and readmission", () => {
  const g = group();
  const offer = invite(g, alice);
  const accept = apply(g, bob, { op: "accept", invite: offer.signature });
  const bobToAlice = { delegate: "alice", at: 2, fromAdmission: accept.signature, toAdmission: g.members.alice.admission };
  const aliceToBob = { delegate: "bob", at: 2, fromAdmission: g.members.alice.admission, toAdmission: accept.signature };
  g.delegations = { bob: bobToAlice, alice: aliceToBob };
  g.topicDelegations = { issue: { alice: aliceToBob, bob: bobToAlice } };
  const stale = JSON.parse(JSON.stringify(g));
  const exit = apply(g, bob, { op: "exit" });
  assert.equal(g.members.bob, undefined);
  assert.deepEqual(g.delegations, {});
  assert.deepEqual(g.topicDelegations, {});
  assert.ok(g.membership.records.some(r => r.signature === exit.signature));
  assert.equal(mergeMembershipSnapshot(g, room, stale.membership.records), false);
  assert.equal(delegationApplies(g, "bob", bobToAlice), false);

  const memory = createMembershipProtocol({ digest: nodeDigest, verifyRoomRecord: verifyNodeRecord });
  const afterRestart = memory.groupFromRoot(room, g.id, g.membership.root);
  assert.ok(afterRestart);
  assert.ok(memory.mergeMembershipSnapshot(afterRestart, room, [...g.membership.records].reverse()));
  assert.deepEqual(Object.keys(afterRestart.members), ["alice"]);
  assert.equal(memory.mergeMembershipSnapshot(afterRestart, "different-room", stale.membership.records), false);
  assert.equal(groupFromRoot(room, g.id, { ...g.membership.root, data: { ...g.membership.root.data, label: "Imposter" } }), null);

  const next = invite(g, alice);
  assert.equal(next.data.after, exit.signature);
  const newAcceptance = apply(g, bob, { op: "accept", invite: next.signature });
  assert.equal(g.members.bob.admission, newAcceptance.signature);
  assert.equal(delegationApplies(g, "bob", bobToAlice), false);
  assert.equal(delegationApplies(g, "alice", aliceToBob), false);
});

test("a successor accepts admin first; the creator can leave without keeping authority", () => {
  const g = group();
  const seat = invite(g, alice);
  apply(g, bob, { op: "accept", invite: seat.signature });
  const promotion = invite(g, alice, "admin");
  assert.equal(isAdmin(g, "bob"), false);
  apply(g, bob, { op: "accept", invite: promotion.signature });
  assert.equal(isAdmin(g, "bob"), true);
  apply(g, alice, { op: "exit" });
  assert.equal(isAdmin(g, "alice"), false);
  const staleAdmin = action(g, alice, { op: "remove", target: bob.author });
  assert.equal(mergeMembership(g, room, [staleAdmin]), false);
  apply(g, bob, { op: "exit" });
  assert.equal(isAdmin(g, "bob"), false);
  assert.deepEqual(Object.keys(g.members), []);
});

test("out-of-order signed acceptance waits for its invitation instead of granting authority", () => {
  const g=group();
  const offer=invite(g,alice);
  const accepted=apply(g,bob,{op:"accept",invite:offer.signature});
  const fresh=groupFromRoot(room,g.id,g.membership.root);
  assert.ok(mergeMembership(fresh,room,[accepted]));
  assert.equal(fresh.members.bob,undefined);
  assert.equal(fresh.membership.records.length,0);
  assert.equal(fresh.membership.deferred.length,1);
  assert.ok(mergeMembership(fresh,room,[offer]));
  assert.equal(fresh.members.bob.admission,accepted.signature);
  assert.equal(fresh.membership.deferred.length,0);
});

test("admin-free succession requires current quorum and nominee consent, replayable without founder",()=>{
  const g=group();
  const offer=invite(g,alice);apply(g,bob,{op:"accept",invite:offer.signature});
  const third=apply(g,alice,{op:"invite",target:stranger.author,peer:"third",label:"Third",role:"member",after:""});
  apply(g,stranger,{op:"accept",invite:third.signature});
  apply(g,alice,{op:"exit"});
  const policy=nextMembershipAction(g,bob.author).succession;
  assert.equal(policy.threshold,2);
  assert.equal(isAdmin(g,"bob"),false);
  assert.equal(mergeMembership(g,room,[action(g,alice,{op:"succeed",target:bob.author,snapshot:policy.snapshot})]),false);
  const vote=apply(g,stranger,{op:"succeed",target:bob.author,snapshot:policy.snapshot});
  assert.equal(isAdmin(g,"bob"),false);
  assert.equal(mergeMembership(g,room,[vote]),false);
  const consent=apply(g,bob,{op:"succeed",target:bob.author,snapshot:policy.snapshot});
  assert.equal(isAdmin(g,"bob"),true);
  assert.equal(isAdmin(g,"alice"),false);
  const fresh=groupFromRoot(room,g.id,g.membership.root);
  assert.ok(mergeMembershipSnapshot(fresh,room,[...g.membership.records].reverse()));
  assert.equal(isAdmin(fresh,"bob"),true);
  assert.ok(fresh.membership.records.some(r=>r.signature===consent.signature));
  const memory=createMembershipProtocol({digest:nodeDigest,verifyRoomRecord:verifyNodeRecord});
  const carrier=memory.groupFromRoot(room,g.id,g.membership.root);
  assert.ok(memory.mergeMembershipSnapshot(carrier,room,[...g.membership.records].reverse()));
  assert.equal(isAdmin(carrier,"bob"),true);
  assert.deepEqual(Object.keys(carrier.members).sort(),Object.keys(fresh.members).sort());
});

test("self-exit survives missing acceptance, snapshot relay and a fresh carrier",()=>{
  const g=group();
  const offer=invite(g,alice);
  const accepted=apply(g,bob,{op:"accept",invite:offer.signature});
  const exit=apply(g,bob,{op:"exit"});
  const fresh=groupFromRoot(room,g.id,g.membership.root);
  assert.ok(mergeMembership(fresh,room,[exit]));
  assert.equal(fresh.members.bob,undefined);
  assert.equal(fresh.membership.records.length,0);
  assert.equal(fresh.membership.deferred[0].signature,exit.signature);
  const memory=createMembershipProtocol({digest:nodeDigest,verifyRoomRecord:verifyNodeRecord});
  const carrier=memory.groupFromRoot(room,g.id,g.membership.root);
  const saved=JSON.parse(JSON.stringify(fresh.membership));
  assert.ok(memory.mergeMembershipSnapshot(carrier,room,[...saved.records,...saved.deferred]));
  assert.ok(memory.mergeMembership(carrier,room,[accepted]));
  assert.equal(carrier.members.bob,undefined);
  assert.ok(memory.mergeMembership(carrier,room,[offer]));
  assert.equal(carrier.members.bob,undefined);
  assert.equal(carrier.membership.deferred.length,0);
  assert.deepEqual(carrier.membership.records.map(r=>r.signature),g.membership.records.map(r=>r.signature));
  assert.equal(memory.mergeMembership(carrier,room,[accepted]),false);
});

test("succession votes arriving before admin exit cannot promote early and converge after exit",()=>{
  const g=group();
  const offer=invite(g,alice);apply(g,bob,{op:"accept",invite:offer.signature});
  const third=apply(g,alice,{op:"invite",target:stranger.author,peer:"third",label:"Third",role:"member",after:""});
  apply(g,stranger,{op:"accept",invite:third.signature});
  const fresh=groupFromRoot(room,g.id,g.membership.root);
  assert.ok(mergeMembershipSnapshot(fresh,room,g.membership.records));
  const exit=apply(g,alice,{op:"exit"});
  const {snapshot}=nextMembershipAction(g,bob.author).succession;
  const vote=apply(g,stranger,{op:"succeed",target:bob.author,snapshot});
  const consent=apply(g,bob,{op:"succeed",target:bob.author,snapshot});
  assert.ok(mergeMembership(fresh,room,[consent,vote]));
  assert.equal(isAdmin(fresh,"bob"),false);
  assert.equal(fresh.membership.deferred.length,2);
  assert.ok(mergeMembership(fresh,room,[exit]));
  assert.equal(isAdmin(fresh,"alice"),false);
  assert.equal(isAdmin(fresh,"bob"),true);
  assert.equal(fresh.membership.deferred.length,0);
  assert.deepEqual(fresh.membership.records.map(r=>r.signature),g.membership.records.map(r=>r.signature));
});

// #388: reuse the actual shared reducer with a trusted local observation
// oracle. Hash receipts carry identity of exact bytes, not transferable
// authorship. This fixture does NOT expose the oracle as a wire verifier.
test("membership replay from independently observed receipts preserves exit; unobserved evidence stays unverified",()=>{
  const g=group();
  const offer=invite(g,alice);
  const accept=apply(g,bob,{op:"accept",invite:offer.signature});
  const exit=apply(g,bob,{op:"exit"});
  const root=g.membership.root;
  const scope="group-membership:"+room;
  const receipt=r=>nodeDigest(["qos/observed-membership/1",scope,r]);
  // Capture the exact records only at the trusted admission boundary, before
  // any relay or restart. The set is deliberately not imported from the
  // replay package and has no private keys.
  const observed=new Set([root,offer,accept,exit].map(receipt));
  const localProtocol=createMembershipProtocol({digest:nodeDigest,
    verifyRoomRecord:(s,r)=>s===scope&&!!r&&observed.has(receipt(r))});
  const restored=localProtocol.groupFromRoot(room,g.id,JSON.parse(JSON.stringify(root)));
  assert.ok(restored);
  assert.ok(localProtocol.mergeMembershipSnapshot(restored,room,JSON.parse(JSON.stringify([exit,accept,offer]))));
  assert.deepEqual(Object.keys(restored.members),["alice"]);
  assert.deepEqual(restored.membership.records.map(r=>r.signature),g.membership.records.map(r=>r.signature));
  const changed={...exit,data:{...exit.data,seq:exit.data.seq+1}};
  assert.equal(localProtocol.mergeMembership(restored,room,[changed]),false);
  assert.equal(localProtocol.mergeMembership(restored,"different-room",[exit]),false);

  // The missing premise is explicit: a receiver without an independent
  // observation set cannot authenticate even the legitimate root.
  const cold=createMembershipProtocol({digest:nodeDigest,verifyRoomRecord:()=>false});
  assert.equal(cold.groupFromRoot(room,g.id,root),null);
  const partial=new Set([root,offer,accept].map(receipt));
  const incomplete=createMembershipProtocol({digest:nodeDigest,
    verifyRoomRecord:(s,r)=>s===scope&&!!r&&partial.has(receipt(r))});
  const known=incomplete.groupFromRoot(room,g.id,root);
  assert.ok(known);
  assert.ok(incomplete.mergeMembershipSnapshot(known,room,[offer,accept,exit]));
  assert.ok(known.members.bob,"a missing independently observed exit cannot establish revocation");
  assert.equal(incomplete.mergeMembership(known,room,[exit]),false);
  // Production signed-record validation can transfer a genuine exit without
  // that local observation set. This comparison does not approve Ed25519.
  const signed=groupFromRoot(room,g.id,root);
  assert.ok(mergeMembershipSnapshot(signed,room,[exit,accept,offer]));
  assert.equal(signed.members.bob,undefined);
});
