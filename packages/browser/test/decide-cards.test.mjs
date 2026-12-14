// A late joiner gets a card for every round still taking input, whether the
// opening arrived live or replayed with sync:true, and never two (#425 review).
import assert from "node:assert/strict";
import { test } from "node:test";
import { build } from "esbuild";
import { fileURLToPath } from "node:url";

const bundle = await build({
  stdin: {
    contents: `export * from './src/decide-cards.ts';
               export * from './src/ideation-command.ts';
               export * from './src/room-consent.ts';`,
    resolveDir: fileURLToPath(new URL("../", import.meta.url)),
    loader: "ts",
  },
  bundle: true, format: "esm", platform: "node", write: false,
});
const mod = await import(
  "data:text/javascript;base64," + Buffer.from(bundle.outputFiles[0].text).toString("base64")
);
const { missingCards, liveRoundKeys, IdeationCommand, RoomConsent } = mod;

const room = "decide-cards-room";
const alice = new Uint8Array(32).fill(1);
const bob = new Uint8Array(32).fill(2);
const now = Date.now();
const storage = () => {
  const m = new Map();
  return { getItem: k => m.get(k) ?? null, setItem: (k, v) => m.set(k, v), removeItem: k => m.delete(k) };
};
const node = () => ({ ideation: new IdeationCommand(room, storage()), consent: new RoomConsent(room, storage()) });

/** What the app does on each accepted record: add the cards that are missing. */
function reconcile(peer, seed, log, at) {
  for (const key of missingCards(peer, seed, log, at)) log.push(key);
}

test("a joiner handed open rounds with sync:true gets one card per round", () => {
  const host = node();
  const sent = [];
  host.ideation.handle("open Where should we meet? | 60", alice, r => sent.push(r), () => {}, () => {}, now);
  const consentOpen = host.consent.open("Meet at the lake | or the library", 300, alice, r => sent.push(r), now);
  assert.ok(consentOpen.id);

  const joiner = node();
  const log = [];
  // The join handshake replays both openings, sync:true, as app.ts sends them.
  assert.ok(joiner.ideation.receive(sent[0], now + 5));
  reconcile(joiner, bob, log, now + 5);
  assert.ok(joiner.consent.receive(sent[1], true, now + 5));
  reconcile(joiner, bob, log, now + 5);
  assert.deepEqual(log.sort(), [`consent:${consentOpen.id}`, `ideation:${sent[0].data.id}`].sort());

  // Replaying the openings again (a second peer's handshake) adds nothing.
  assert.equal(joiner.ideation.receive(sent[0], now + 6), false);
  assert.equal(joiner.consent.receive(sent[1], true, now + 6), false);
  reconcile(joiner, bob, log, now + 6);
  assert.equal(log.length, 2);

  // And the joiner can take part from the card's own view, no command typed.
  const v = joiner.ideation.view(sent[0].data.id, bob, now + 6);
  assert.ok(v.canCommit);
  assert.ok(joiner.consent.view(consentOpen.id, bob, now + 6).canRespond);
});

test("finished rounds get no card", () => {
  const host = node();
  const sent = [];
  host.ideation.handle("open Old question | 10", alice, r => sent.push(r), () => {}, () => {}, now);
  assert.deepEqual(liveRoundKeys(host, alice, now + 30_000), [], "expired before anyone revealed");
});

test("a proposal is signed with exactly the revealed text, | and all", () => {
  const host = node();
  const sent = [];
  const idea = "A | B";
  const { id } = host.consent.open(idea, 300, alice, r => sent.push(r), now);
  assert.ok(id);
  assert.equal(sent[0].data.proposal, idea);
  assert.equal(host.consent.view(id, alice, now).proposal, idea);
  const guest = node();
  assert.ok(guest.consent.receive(sent[0], false, now));
  assert.equal(guest.consent.view(id, bob, now).proposal, idea);
});

test("text a proposal cannot carry is refused before anything is signed", () => {
  const host = node();
  const sent = [];
  const r = host.consent.open("line one\nline two", 300, alice, x => sent.push(x), now);
  assert.equal(r.id, null);
  assert.match(r.message, /Enter a proposal/);
  assert.equal(sent.length, 0);
});

test("a refused idea keeps its draft; an accepted one clears it", () => {
  const { submitDraft } = mod;
  const host = node();
  const sent = [];
  host.ideation.handle("open Multilingual? | 60", alice, r => sent.push(r), () => {}, () => {}, now);
  const id = sent[0].data.id;
  const drafts = new Map();
  const key = `room|ideation:${id}`;
  const seal = (text) => {
    host.ideation.handle(`commit ${id} ${text}`, alice, r => sent.push(r), () => {}, () => {}, now + 1);
    return !!host.ideation.view(id, alice, now + 1).sealed;
  };
  const persian = "ب".repeat(257);           // 257 letters, 514 UTF-8 bytes: over the 512 limit
  assert.equal(new TextEncoder().encode(persian).length, 514);
  assert.equal(submitDraft(drafts, key, persian, seal), false);
  assert.equal(drafts.get(key), persian, "the refused draft is still there to shorten");
  const shorter = "ب".repeat(256);            // exactly 512 bytes
  assert.equal(submitDraft(drafts, key, shorter, seal), true);
  assert.equal(drafts.has(key), false);
  assert.equal(submitDraft(drafts, key, "   ", () => true), false, "blank submits nothing");
});

test("a refused objection keeps its draft and signs nothing; an accepted one clears it", () => {
  const { submitDraft } = mod;
  const host = node();
  const sent = [];
  const { id } = host.consent.open("Meet on Friday", 300, alice, r => sent.push(r), now);
  const opened = sent.length;
  const drafts = new Map();
  const key = `room|consent:${id}`;
  // The card's success predicate: a response is recorded for this signer.
  const object = (reason) => {
    host.consent.handle(`object ${id} ${reason}`, bob, r => sent.push(r), () => {}, now + 1);
    return !!host.consent.view(id, bob, now + 1).responded;
  };
  const raw = "  " + "ب".repeat(257) + "  ";   // 514 bytes once trimmed, over the 512 limit
  assert.equal(submitDraft(drafts, key, raw, object), false);
  assert.equal(sent.length, opened, "no record emitted on refusal");
  assert.equal(drafts.get(key), raw, "the exact raw draft is kept");
  assert.equal(host.consent.view(id, bob, now + 1).responded, false);
  assert.equal(submitDraft(drafts, key, "ب".repeat(256), object), true);
  assert.equal(sent.length, opened + 1, "exactly one objection recorded");
  assert.equal(sent.at(-1).data.kind, "object");
  assert.equal(drafts.has(key), false);
});
