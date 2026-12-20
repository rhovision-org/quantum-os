import assert from "node:assert/strict";
import { test } from "node:test";
import { build } from "esbuild";
import { fileURLToPath } from "node:url";

const bundle = await build({
  stdin: { contents: "export * from './src/room-consent.ts'; export * from './src/room-signatures.ts';",
    resolveDir: fileURLToPath(new URL("../", import.meta.url)), loader: "ts" },
  bundle: true, format: "esm", platform: "node", write: false,
});
const { RoomConsent, roomSigner, digest } = await import(
  "data:text/javascript;base64," + Buffer.from(bundle.outputFiles[0].text).toString("base64")
);
const room = "consent fixtures";
const clock = Date.now() - 60_000;
const key = n => new Uint8Array(32).fill(n);
const alice = key(1), bob = key(2), carol = key(3);

function storage() {
  const values = new Map();
  return { getItem: k => values.get(k) ?? null, setItem: (k, v) => values.set(k, v) };
}
function run(node, actor, verb, at) {
  const records = [];
  const messages = [];
  node.handle(verb, actor, r => records.push(r), line => messages.push(line), at);
  return { records, messages };
}
const send = (target, record, at, replay = false) => target.receive(record, replay, at);

test("only the opener can close after the window, with the reason and abstention preserved", () => {
  const host = new RoomConsent(room, storage());
  const invitee = new RoomConsent(room, storage());
  const open = run(host, alice, "open Trial of design B | 10", clock).records[0];
  const id = open.data.id;
  assert.ok(send(invitee, open, clock));
  const object = run(invitee, bob, "object " + id + " The proposal lacks a rollback", clock + 1).records[0];
  assert.ok(send(host, object, clock + 2));
  assert.equal(run(host, carol, "withdraw " + id, clock + 3).records.length, 0);
  assert.equal(run(host, alice, "close " + id, clock + 9999).records.length, 0);
  assert.equal(run(host, bob, "close " + id, clock + 10_000).records.length, 0);
  assert.equal(run(host, alice, "object " + id + " Late objection", clock + 10_000).records.length, 0);
  assert.equal(run(host, carol, "abstain " + id, clock + 4).records.length, 1);
  const closed = run(host, alice, "close " + id, clock + 10_000);
  assert.match(closed.messages[0], /objection outstanding/);
  const newStore = storage();
  const joiner = new RoomConsent(room, newStore);
  assert.ok(send(joiner, open, clock + 10_000, true));
  assert.ok(send(joiner, closed.records[0], clock + 10_000, true));
  const view = run(new RoomConsent(room, newStore), alice, "status " + id, clock + 10_000).messages.join("\n");
  assert.match(view, /rollback/);
  assert.match(view, /abstained/);
  assert.match(view, /objection outstanding/);
});

test("withdrawal makes a proposal eligible and preserves the historical reason", () => {
  const host = new RoomConsent(room, storage());
  const open = run(host, alice, "open Test the pilot | 10", clock).records[0];
  const id = open.data.id;
  run(host, bob, "object " + id + " Risk forecast pending", clock + 1);
  const withdrawal = run(host, bob, "withdraw " + id, clock + 2).records[0];
  assert.equal(withdrawal.data.kind, "withdraw");
  const closed = run(host, alice, "close " + id, clock + 10_000);
  assert.match(closed.messages[0], /safe enough to try/);
  assert.deepEqual(closed.records[0].data.responses.map(r => r.data.kind), ["object", "withdraw"]);
  const messages = run(host, alice, "status " + id, clock + 10_000).messages.join("\n");
  assert.match(messages, /Risk forecast pending/);
  assert.match(messages, /withdrew objection/);
  assert.doesNotMatch(messages, /agreed|committed/);
});

test("a missing pre-close signed objection contests the closing view across reload", () => {
  const host = new RoomConsent(room, storage());
  const s = storage();
  let witness = new RoomConsent(room, s);
  const open = run(host, alice, "open Ship this proposal | 10", clock).records[0];
  const id = open.data.id;
  assert.ok(send(witness, open, clock));
  const objection = run(witness, bob, "object " + id + " Maintainers have not reviewed it", clock + 3).records[0];
  const signedByWrongOpener = roomSigner(bob, host.scope).sign({ kind: "close", id, at: clock + 10000, responses: [] });
  assert.equal(send(host, signedByWrongOpener, clock + 10000), false);
  const otherRoom = new RoomConsent("elsewhere", storage());
  assert.equal(send(otherRoom, open, clock), false);
  const close = run(host, alice, "close " + id, clock + 10_000).records[0];
  assert.ok(send(witness, close, clock + 10_000));
  assert.equal(send(host, objection, clock + 10_000), false);
  assert.ok(send(host, objection, clock + 10_000, true));
  witness = new RoomConsent(room, s);
  assert.match(run(witness, alice, "status " + id, clock + 10_000).messages[0], /contested/);
  assert.match(run(host, alice, "status " + id, clock + 10_000).messages[0], /contested/);
});

test("the card view keeps reasons, withdrawn ones too, and offers only what this identity may do", () => {
  const host = new RoomConsent(room, storage());
  const guest = new RoomConsent(room, storage());
  const open = run(host, alice, "open Try the lake house | 10", clock).records[0];
  const id = open.data.id;
  assert.ok(send(guest, open, clock));
  let v = guest.view(id, bob, clock + 1);
  assert.equal(v.status, "open");
  assert.equal(v.opener, false);
  assert.ok(v.canRespond && !v.canWithdraw && !v.canClose);
  const objection = run(guest, bob, "object " + id + " Too far for two of us", clock + 1).records[0];
  assert.ok(send(host, objection, clock + 2));
  v = guest.view(id, bob, clock + 2);
  assert.ok(!v.canRespond && v.canWithdraw && v.responded);
  assert.deepEqual(v.objections.map(o => o.reason), ["Too far for two of us"]);
  const withdraw = run(guest, bob, "withdraw " + id, clock + 3).records[0];
  assert.ok(send(host, withdraw, clock + 4));
  const abstain = run(host, carol, "abstain " + id, clock + 5).records[0];
  assert.ok(abstain);
  v = host.view(id, alice, clock + 6);
  assert.equal(v.opener, true);
  assert.equal(v.canClose, false, "the window is still open");
  assert.deepEqual(v.objections, []);
  assert.deepEqual(v.withdrawn.map(o => o.reason), ["Too far for two of us"]);
  assert.equal(v.abstentions, 1);
  assert.equal(host.view(id, alice, clock + 10_000).canClose, true);
  run(host, alice, "close " + id, clock + 10_000);
  v = host.view(id, alice, clock + 10_001);
  assert.equal(v.status, "safe enough to try");
  assert.equal(v.canClose, false);
  assert.deepEqual(v.withdrawn.map(o => o.reason), ["Too far for two of us"], "the reason outlives the decision");
  assert.equal(host.view("0".repeat(24), alice, clock), null);
});

test("publication evidence is a portable signed closure, including withdrawn objections",()=>{
  const host=new RoomConsent(room,storage());
  const open=run(host,alice,"open Preserve the record | 10",clock).records[0];
  const id=open.data.id;
  assert.equal(host.publicationEvidence(id,clock),null);
  run(host,bob,"object "+id+" Need recovery evidence",clock+1);
  run(host,bob,"withdraw "+id,clock+2);
  run(host,carol,"abstain "+id,clock+3);
  run(host,alice,"close "+id,clock+10000);
  const e=host.publicationEvidence(id,clock+10000);
  assert.equal(e.outcome,"safe enough to try");
  assert.deepEqual(e.closing.data.responses.map(r=>r.data.kind),["object","abstain","withdraw"]);
  assert.ok(RoomConsent.verifyPublicationEvidence(JSON.parse(JSON.stringify(e)),clock+10000));
  assert.equal(JSON.stringify(e).includes(room),false);
  assert.equal("question" in e,false);
  assert.equal("prediction" in e,false);
  const copy=structuredClone(e);copy.closing.data.responses[0].data.reason="changed";
  assert.equal(RoomConsent.verifyPublicationEvidence(copy),false);
  const rehash=x=>{const {recordHash,...rest}=x;return {...rest,recordHash:digest(rest)}};
  assert.equal(RoomConsent.verifyPublicationEvidence(rehash({...e,outcome:"objection outstanding"})),false);
  assert.equal(RoomConsent.verifyPublicationEvidence(rehash({...e,scope:"ab".repeat(32)})),false);
  const fake=structuredClone(e);fake.closing.data.responses=[];
  assert.equal(RoomConsent.verifyPublicationEvidence(rehash(fake)),false);
  assert.equal(RoomConsent.verifyPublicationEvidence(rehash({...e,extra:"unbound"})),false);
  const swapped=structuredClone(e);swapped.closing=roomSigner(bob,e.scope).sign(e.closing.data);
  assert.equal(RoomConsent.verifyPublicationEvidence(rehash(swapped)),false);
  assert.equal(RoomConsent.verifyPublicationEvidence(e,clock+9999),false);
  assert.equal(host.publicationEvidence(id).recordHash,e.recordHash);
});
test("outstanding objections export truthfully; contradictory local views refuse new export",()=>{
  const host=new RoomConsent(room,storage());
  const witness=new RoomConsent(room,storage());
  const open=run(host,alice,"open Trial decision | 10",clock).records[0];
  const id=open.data.id;
  assert.ok(send(witness,open,clock));
  run(host,bob,"object "+id+" Not ready",clock+1);
  const late=run(witness,carol,"object "+id+" Other concern",clock+2).records[0];
  run(host,alice,"close "+id,clock+10000);
  const e=host.publicationEvidence(id);
  assert.equal(e.outcome,"objection outstanding");
  assert.ok(RoomConsent.verifyPublicationEvidence(e));
  assert.ok(send(host,late,clock+10000,true));
  assert.equal(host.publicationEvidence(id),null);
  // Historical evidence remains a valid signed view, not a universal claim.
  assert.ok(RoomConsent.verifyPublicationEvidence(e));
});

test("prediction and outcome bind to the signed close and survive replay and reload", () => {
  const due = Date.parse("2025-04-01T00:00:00Z");
  const at = due - 86400000;
  const db = storage();
  const host = new RoomConsent(room, db);
  const { id } = run(host, alice, "open Finish the review | 10", at).records[0].data;
  const predict = (actor, date) => host.predict(id, actor, "Three reviews", date, at + 11000);
  assert.equal(predict(alice, "2025-04-01"), false);
  run(host, alice, "close " + id, at + 10000);
  assert.equal(predict(bob, "2025-04-01"), false);
  for (const bad of ["2025-03-31", "2025-04-31", "bad"]) assert.equal(predict(alice, bad), false);
  assert.ok(predict(alice, "2025-04-01"));
  assert.equal(predict(alice, "2025-04-02"), false);
  const initial = host.review(id);
  assert.equal(host.report(id, alice, "Too early", due - 1), false);
  assert.equal(host.report(id, bob, "Wrong person", due), false);
  assert.ok(host.report(id, alice, "Two reviews", due));
  assert.equal(host.report(id, alice, "Revised", due + 1), false);
  const guest = new RoomConsent(room, storage());
  for (const rec of host.records()) assert.ok(guest.receive(rec, true, due));
  const changed = structuredClone(host.review(id));
  changed.plan.data.prediction = "Two reviews";
  assert.equal(guest.acceptReview(id, changed, due), false);
  assert.ok(guest.acceptReview(id, host.review(id), due));
  assert.equal(guest.acceptReview(id, initial, due), false);
  assert.deepEqual(new RoomConsent(room, db).review(id), guest.review(id));
  assert.equal(guest.review(id).result.data.outcome, "Two reviews");
});

test("outstanding dissent or refused storage prevents recording a prediction", () => {
  for (const dissent of [true, false]) {
    const db = storage();
    const host = new RoomConsent(room, db);
    const { id } = run(host, alice, "open Ship | 10", clock).records[0].data;
    if (dissent) run(host, bob, "object " + id + " rollback missing", clock + 1);
    run(host, alice, "close " + id, clock + 10000);
    if (!dissent) db.setItem = () => { throw Error("full"); };
    assert.equal(host.predict(id, alice, "Ready", "2099-01-01", clock + 11000), false);
    assert.equal(host.review(id), undefined);
  }
});
