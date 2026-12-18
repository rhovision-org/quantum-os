// e2e: the Jim bot (the `jim` role) — a robot that speaks for a real person.
//
// In-process signaling relay + the real agent.mjs with --role jim, a story file
// as its --source, and a stub AI provider that answers from whatever system
// prompt it was given. Checks that the story reaches the model, that a question
// the canned FAQ knows still goes to the model in Jim's voice, that a missing
// source is said out loud rather than guessed around, and that the bot is quiet
// when nobody addresses it.
// Run: node jim.e2e.mjs
import { startRelay } from "./mini-relay.mjs";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { QOSPeer } from "./qospeer.mjs";
import { generateCapability } from "./zfa.mjs";
import { run } from "./agent.mjs";

const PORT = 4471;
const ROOM = generateCapability("room");
const { wss } = startRelay(PORT);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let fail = 0;
const ok = (cond, msg) => { console.log(`${cond ? "PASS" : "FAIL"}  ${msg}`); if (!cond) fail++; };

const dir = mkdtempSync(join(tmpdir(), "jim-e2e-"));
const story = join(dir, "MyStory.md");
writeFileSync(story, "# My Story\nI built a crystal radio with my brother when I was 7.\n");
// The stub model: reports whether the story and the honesty rule reached it.
const provider = join(dir, "stub-provider.mjs");
writeFileSync(provider, `export default {
  name: "stub", describe: "test", keyEnv: null, defaultModel: null,
  unavailable() { return null; },
  async complete({ system, prompt }) {
    const story = /<jims-story>[\\s\\S]*crystal radio[\\s\\S]*<\\/jims-story>/.test(system);
    const honest = /not Jim himself/.test(system);
    const missing = /could not be loaded/.test(system);
    return { text: "stub story=" + story + " honest=" + honest + " missing=" + missing };
  },
};`);

const start = (name, source) => {
  const state = mkdtempSync(join(dir, name + "-"));
  run({ signal: `ws://127.0.0.1:${PORT}`, room: ROOM, role: "jim", name, state, sources: [source], ai: true, aiBackend: provider, verbose: false })
    .catch((e) => { console.error("jim crashed:", e); process.exit(1); });
};
start("jimbot", story);
start("lostbot", join(dir, "no-such-story.md"));

const nameOf = new Map();
let heard = [];
const driver = new QOSPeer({
  signalingUrl: `ws://127.0.0.1:${PORT}`, roomId: ROOM, peerId: generateCapability("peer"),
  onMessage: (from, d) => {
    if (d?.kind === "name" && typeof d.agent === "string") nameOf.set(from, d.name);
    if (d?.kind === "chat") heard.push({ who: nameOf.get(from) ?? "?", text: String(d.text ?? "") });
  },
  onError: () => {},
});
driver.connect();
async function say(text, ms = 2_500) {
  heard = [];
  driver.broadcast({ kind: "chat", text });
  await sleep(ms);
  return heard;
}

try {
  for (let i = 0; i < 80 && nameOf.size < 2; i++) await sleep(250);
  ok(nameOf.size === 2, "both Jim bots announced themselves");
  driver.broadcast({ kind: "name", name: "Alice" });
  await sleep(3_500);   // let the self-introductions pass

  let r = await say("Nice weather today.");
  ok(!r.length, "an unaddressed remark gets no reply");

  r = await say("@jimbot what did you build when you were 7?");
  const mine = r.filter((h) => h.who === "jimbot");
  ok(mine.some((h) => /story=true/.test(h.text)), "the story reaches the model");
  ok(mine.some((h) => /honest=true/.test(h.text)), "the honesty rule rides with it");
  ok(!r.some((h) => h.who === "lostbot"), "the other bot stays out of it");

  await sleep(6_500);   // ask cooldown
  r = await say("@jimbot what is /poll?");
  ok(r.some((h) => h.who === "jimbot" && /^stub /.test(h.text)), "a question the FAQ knows still goes to the model, in Jim's voice");

  r = await say("@lostbot where did you go to college?");
  ok(r.some((h) => h.who === "lostbot" && /missing=true/.test(h.text) && /story=false/.test(h.text)),
    "a bot whose source can't be read is told so, rather than left to guess");
} finally {
  try { driver.disconnect(); } catch {}
  try { wss.close(); } catch {}
  rmSync(dir, { recursive: true, force: true });
  await sleep(200);
  console.log(fail ? `\n${fail} FAILED` : "\njim e2e: all passed");
  process.exit(fail ? 1 : 0);
}
