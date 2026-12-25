// The guided Decide-together path (#420 A2): a poll made from a sealed-ideas
// round knows its round, and a single winner that was a sealed idea can go
// straight to an objection round signed on its exact text.
import assert from "node:assert/strict";
import { test } from "node:test";
import { build } from "esbuild";
import { fileURLToPath } from "node:url";

const bundle = await build({
  stdin: {
    contents: `export * from './src/decide-path.ts';
               export * from './src/polls.ts';
               export * from './src/ideation-command.ts';
               export * from './src/room-consent.ts';
               export * from './src/trial-decision-link.ts';
               export * from './src/sealed-ideation.ts';`,
    resolveDir: fileURLToPath(new URL("../", import.meta.url)),
    loader: "ts",
  },
  bundle: true, format: "esm", platform: "node", write: false,
});
const mod = await import("data:text/javascript;base64," + Buffer.from(bundle.outputFiles[0].text).toString("base64"));
const { pollSource, proposalOpened, stepLine, optionId, IdeationCommand, RoomConsent, openLinkedConsent, ideationScope } = mod;

const round = { id: "r1", question: "Where is the retreat?", phase: "closed", ideas: ["Lake", "Coast", "City"] };
const poll = (over = {}) => ({
  id: "p1", question: round.question, method: "approval", creator: "a", creatorLabel: "A", createdAt: 1,
  status: "closed", ballots: {},
  options: round.ideas.map((t, k) => ({ id: optionId(t), text: t, by: "A", at: k })),
  ...over,
});

test("step lines name the step and the next one", () => {
  assert.equal(stepLine(1), "Step 1 of 4 · Ideas — next: vote");
  assert.equal(stepLine(2, true), "Step 2 of 4 · Vote ✓");
  assert.equal(stepLine(4), "Step 4 of 4 · Record");
});

test("a closed poll from a round names its single winner", () => {
  const p = poll({ ballots: { a: [optionId("Lake")], b: [optionId("Lake"), optionId("City")] } });
  assert.deepEqual(pollSource(p, [round]), { roundId: "r1", winner: "Lake" });
});

test("no winner to propose: still open, tied, nobody voted, or an added option", () => {
  assert.equal(pollSource(poll({ status: "open" }), [round]).winner, null);
  assert.match(pollSource(poll({ ballots: { a: [optionId("Lake")], b: [optionId("City")] } }), [round]).reason, /tied/);
  assert.match(pollSource(poll(), [round]).reason, /nobody voted/);
  const added = poll();
  added.options.push({ id: optionId("Mountains"), text: "Mountains", by: "B", at: 9 });
  added.ballots = { a: [optionId("Mountains")] };
  assert.match(pollSource(added, [round]).reason, /added during the vote/);
});

test("an unrelated poll is not on the path", () => {
  assert.equal(pollSource(poll({ question: "Lunch?" }), [round]), null);
  assert.equal(pollSource(poll(), [{ ...round, phase: "reveal" }]), null);
  assert.equal(pollSource(poll({ options: [{ id: optionId("Pizza"), text: "Pizza", by: "A", at: 0 }] }), [round]), null);
});

test("the winner opens a linked objection round, seen by every peer", () => {
  const mem = () => { const m = new Map(); return { getItem: k => m.get(k) ?? null, setItem: (k, v) => m.set(k, v), removeItem: k => m.delete(k) }; };
  const room = "decide-path-room";
  const alice = new Uint8Array(32).fill(1), bob = new Uint8Array(32).fill(2);
  const ideation = new IdeationCommand(room, mem());
  const sent = [];
  const pub = r => sent.push(r);
  const say = () => {};
  ideation.handle("open Where is the retreat? | 60", alice, pub, () => {}, say);
  const id = sent[0].data.id;
  ideation.handle(`commit ${id} Lake`, alice, pub, () => {}, say);
  ideation.handle(`commit ${id} Coast`, bob, pub, () => {}, say);
  ideation.handle(`lock ${id}`, alice, pub, () => {}, say);
  ideation.handle(`reveal ${id}`, alice, pub, () => {}, say);
  ideation.handle(`reveal ${id}`, bob, pub, () => {}, say);
  ideation.handle(`close ${id}`, alice, pub, () => {}, say);
  let made = null;
  ideation.handle(`poll ${id}`, alice, pub, (q, ideas) => { made = { q, ideas }; }, say);
  assert.deepEqual(made.ideas.sort(), ["Coast", "Lake"]);
  const v = ideation.view(id, alice);
  const src = pollSource(poll({ question: made.q, options: made.ideas.map((t, k) => ({ id: optionId(t), text: t, by: "A", at: k })),
    ballots: { a: [optionId("Coast")] } }), [{ id, question: v.question, phase: v.phase, ideas: v.ideas }]);
  assert.deepEqual(src, { roundId: id, winner: "Coast" });

  const consent = new RoomConsent(room, mem()), other = new RoomConsent(room, mem());
  assert.equal(proposalOpened(other.records(), "Coast"), false);
  openLinkedConsent(consent, ideationScope(room), ideation.records(), src.roundId, src.winner, 300, alice, mem(),
    r => other.receive(r, false));
  assert.equal(proposalOpened(other.records(), "Coast"), true);
});
