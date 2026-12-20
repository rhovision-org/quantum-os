// e2e: a bot for anyone (`--role person`), the bot MyBot.md walks a person through.
//
// In-process signaling relay + the real agent.mjs with --role person --person
// "Ann Smith", a story file as its --source, and a stub AI provider. Checks that
// it announces itself under its own command, that Ann's story (and not Jim's)
// reaches the model, that `/ann` and `@annbot` reach it, and that what a visitor
// tells it waits on Ann's review list.
// Run: node person.e2e.mjs
import { startRelay } from "./mini-relay.mjs";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { QOSPeer } from "./qospeer.mjs";
import { generateCapability } from "./zfa.mjs";
import { run } from "./agent.mjs";
import { VisitorMemory } from "./visitor-memory.mjs";

const PORT = 4472;
const ROOM = generateCapability("room");
const { wss } = startRelay(PORT);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let fail = 0;
const ok = (cond, msg) => { console.log(`${cond ? "PASS" : "FAIL"}  ${msg}`); if (!cond) fail++; };

const dir = mkdtempSync(join(tmpdir(), "person-e2e-"));
const story = join(dir, "story.md");
writeFileSync(story, "# Ann's story\nI grew up on a farm and kept bees.\n");
const provider = join(dir, "stub-provider.mjs");
writeFileSync(provider, `export default {
  name: "stub", describe: "test", keyEnv: null, defaultModel: null,
  unavailable() { return null; },
  async complete({ system, prompt }) {
    if (/I knew Ann/.test(prompt)) return { text: "Thanks for telling me.\\nREMEMBER: Bob says Ann taught him chess." };
    const story = /<person-story>[\\s\\S]*kept bees[\\s\\S]*<\\/person-story>/.test(system);
    const honest = /not Ann Smith themselves/.test(system);
    const jim = /Jim|jims-story/.test(system);
    return { text: "stub story=" + story + " honest=" + honest + " jim=" + jim };
  },
};`);

const state = mkdtempSync(join(dir, "ann-"));
run({ signal: `ws://127.0.0.1:${PORT}`, room: ROOM, role: "person", person: "Ann Smith", state, sources: [story], ai: true, aiBackend: provider, verbose: false })
  .catch((e) => { console.error("annbot crashed:", e); process.exit(1); });

const announced = new Map();
let heard = [];
const driver = new QOSPeer({
  signalingUrl: `ws://127.0.0.1:${PORT}`, roomId: ROOM, peerId: generateCapability("peer"),
  onMessage: (from, d) => {
    if (d?.kind === "name" && typeof d.agent === "string") announced.set(from, { name: d.name, agent: d.agent });
    if (d?.kind === "chat") heard.push({ who: announced.get(from)?.name ?? "?", text: String(d.text ?? "") });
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
  for (let i = 0; i < 80 && announced.size < 1; i++) await sleep(250);
  const me = [...announced.values()][0];
  ok(me?.name === "annbot" && me?.agent === "ann", "announces itself as annbot under its own command, ann");
  driver.broadcast({ kind: "name", name: "Bob" });
  await sleep(3_500);

  // One person alone in the room: an unaddressed message is for the bot.
  let r = await say("Nice weather today.");
  ok(r.some((h) => h.who === "annbot" && /^stub /.test(h.text)), "alone with one person, an unaddressed message is answered");
  await sleep(6_500);   // ask cooldown

  r = await say("@annbot what did you do as a child?");
  const mine = r.filter((h) => h.who === "annbot");
  ok(mine.some((h) => /story=true/.test(h.text)), "Ann's story reaches the model");
  ok(mine.some((h) => /honest=true/.test(h.text)), "the honesty rule names Ann");
  ok(mine.some((h) => /jim=false/.test(h.text)), "nothing of Jim's reaches Ann's bot");

  r = await say("/ann remember Ann once ran a marathon.");
  ok(r.some((h) => h.who === "annbot" && /Ann Smith's review list/.test(h.text) && /they approve/.test(h.text)),
    "/ann remember is queued for Ann's review, in neutral words");
  await sleep(6_500);
  r = await say("@annbot I knew Ann at school.");
  ok(r.some((h) => h.who === "annbot" && /Thanks for telling me/.test(h.text)) && !r.some((h) => /REMEMBER/.test(h.text)),
    "a REMEMBER: line is held back from the room");
  const pending = new VisitorMemory(state).list("pending");
  ok(pending.length === 2 && pending.every((x) => x.from === "Bob"), "both memories wait as pending, credited to Bob");
} finally {
  try { driver.disconnect(); } catch {}
  try { wss.close(); } catch {}
  rmSync(dir, { recursive: true, force: true });
  await sleep(200);
  console.log(fail ? `\n${fail} FAILED` : "\nperson e2e: all passed");
  process.exit(fail ? 1 : 0);
}
