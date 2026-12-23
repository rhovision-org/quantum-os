// owner-tasks.mjs — tasks an agent does for its owner, on request.
//
// The owner sends a direct `agent-ctl` envelope { op: "owner-task", task, text,
// at, proof } from a browser that holds the owner capability. The capability
// itself never travels: `proof` is an HMAC-SHA256 keyed by its SHA-256 (the
// hash the agent already keeps in owner.json) over ownerTaskBytes(), which
// names this room and this agent. A request is refused unless the proof
// matches, `at` is within OWNER_TASK_WINDOW_MS of the agent's clock, and `at`
// is newer than every owner task already accepted, so nobody else in the room
// can start a task and a captured request cannot be replayed.
//
// The tasks touch nothing outside the agent's own state folder:
//   ask     a question answered from the whole saved conversation of this room
//           plus the owner's notes, sent back to the owner alone
//   note    append a private note (owner-notes.jsonl, mode 0600)
//   notes   read the newest notes back
//   review  the bot-review report (review list + suggestions in the log)
// Owner notes and answers are never posted to the room, never written to the
// room's transcript, and never added to the persona visitors are answered with.

import fs from "node:fs";
import path from "node:path";
import { createHmac, timingSafeEqual } from "node:crypto";
import { OWNER_TASKS, OWNER_TASK_WINDOW_MS, OWNER_TASK_MAX_TEXT, ownerTaskBytes } from "../../packages/browser/src/agent-role-wire.mjs";
import { readTranscript, reviewData, formatReview } from "./bot-review.mjs";

export const NOTES_FILE = "owner-notes.jsonl";
const STATE_FILE = "owner-tasks.json";
const CONTEXT_LINES = 200;      // saved conversation lines given to the model
const NOTES_SHOWN = 20;

export function createOwnerTasks({ stateDir, roomId, agentId, owner, transcriptFile = null, ask = null, now = () => Date.now() }) {
  const notesPath = path.join(stateDir, NOTES_FILE);
  const statePath = path.join(stateDir, STATE_FILE);
  const loadState = () => { try { return JSON.parse(fs.readFileSync(statePath, "utf8")) ?? {}; } catch { return {}; } };
  const saveState = (s) => { fs.mkdirSync(stateDir, { recursive: true }); fs.writeFileSync(statePath, JSON.stringify(s), { mode: 0o600 }); };

  function readNotes() {
    let text = "";
    try { text = fs.readFileSync(notesPath, "utf8"); } catch { return []; }
    return text.split("\n").filter(Boolean).map((l) => { try { return JSON.parse(l); } catch { return null; } }).filter((n) => n && typeof n.text === "string");
  }
  function addNote(text) {
    fs.mkdirSync(stateDir, { recursive: true });
    fs.appendFileSync(notesPath, JSON.stringify({ at: new Date(now()).toISOString(), text }) + "\n", { mode: 0o600 });
  }

  /** Check a request's proof, freshness and order. Returns an error string or null. */
  function verify(d) {
    const sponsor = owner?.id?.();
    if (!sponsor) return "This agent was started without an owner, so it takes no owner tasks. Add it again with /agent add to be its owner.";
    if (!OWNER_TASKS.includes(d.task)) return "Owner tasks: " + OWNER_TASKS.join(", ") + ".";
    if (d.text != null && (typeof d.text !== "string" || d.text.length > OWNER_TASK_MAX_TEXT)) return `Keep it under ${OWNER_TASK_MAX_TEXT} characters.`;
    if (!Number.isSafeInteger(d.at) || Math.abs(d.at - now()) > OWNER_TASK_WINDOW_MS) return "A fresh request from this agent's owner is required. (Is this device's clock right?)";
    if (typeof d.proof !== "string" || !/^[0-9a-f]{64}$/.test(d.proof)) return "A fresh request from this agent's owner is required.";
    const want = createHmac("sha256", Buffer.from(sponsor, "hex")).update(ownerTaskBytes(roomId, agentId, d)).digest();
    if (!timingSafeEqual(want, Buffer.from(d.proof, "hex"))) return "Only this agent's owner can ask for that.";
    const st = loadState();
    if (st.sponsor === sponsor && d.at <= (st.lastAt ?? 0)) return "That request was already used.";
    saveState({ sponsor, lastAt: d.at });
    return null;
  }

  async function handle(d) {
    const reply = (ok, text) => ({ kind: "agent-ctl-reply", op: "owner-task", task: d?.task, ok, text });
    const problem = verify(d ?? {});
    if (problem) return reply(false, problem);
    const text = (d.text ?? "").trim();
    if (d.task === "note") {
      if (!text) return reply(false, "Say what to note: /agent note <text>.");
      addNote(text);
      return reply(true, "Noted, privately. /agent notes reads them back.");
    }
    if (d.task === "notes") {
      const notes = readNotes().slice(-NOTES_SHOWN);
      return reply(true, notes.length ? notes.map((n) => `${n.at.slice(0, 10)} — ${n.text}`).join("\n") : "No notes yet. /agent note <text> adds one.");
    }
    if (d.task === "review") {
      try { return reply(true, formatReview(reviewData(stateDir))); }
      catch (e) { return reply(false, `The review failed: ${e?.message ?? e}`); }
    }
    // ask
    if (!text) return reply(false, "Ask something: /agent ask <question>.");
    if (!ask) return reply(false, "This agent has no AI, so it can't answer questions. Notes and review still work.");
    const lines = transcriptFile ? readTranscript(transcriptFile, agentId).slice(-CONTEXT_LINES) : [];
    const notes = readNotes().slice(-NOTES_SHOWN);
    const context = [
      ...notes.map((n) => ({ name: `your owner's note (${n.at.slice(0, 10)})`, text: n.text })),
      ...lines.map((l) => ({ name: l.name, text: l.text })),
    ];
    try {
      const answer = await ask(text, context);
      return reply(!!answer, answer || "I couldn't answer that just now.");
    } catch (e) { return reply(false, `I couldn't answer: ${e?.message ?? e}`); }
  }

  return { handle, verify, readNotes };
}

// ---- selftest --------------------------------------------------------------

async function selftest() {
  const os = await import("node:os");
  const { createHash } = await import("node:crypto");
  let fails = 0;
  const ok = (c, m) => { if (!c) { fails++; console.log("✗ " + m); } else console.log("✓ " + m); };
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "owner-tasks-"));
  const cap = "cap:owner:0123";
  const sponsor = createHash("sha256").update(cap).digest("hex");
  let t = 1_000_000;
  const asked = [];
  const tr = path.join(dir, "transcript.jsonl");
  fs.writeFileSync(tr, [
    { t: new Date(1).toISOString(), from: "p1", msg: { kind: "name", name: "Ann" } },
    { t: new Date(2).toISOString(), from: "p1", msg: { kind: "chat", text: "hello jimbot" } },
  ].map((x) => JSON.stringify(x)).join("\n") + "\n");
  const tasks = createOwnerTasks({ stateDir: dir, roomId: "cap:room:1", agentId: "agentA", owner: { id: () => sponsor },
    transcriptFile: tr, ask: async (q, ctx) => { asked.push({ q, ctx }); return "answer"; }, now: () => t });
  const sign = (req, key = sponsor, room = "cap:room:1", agent = "agentA") =>
    ({ ...req, proof: createHmac("sha256", Buffer.from(key, "hex")).update(ownerTaskBytes(room, agent, req)).digest("hex") });

  let r = await tasks.handle(sign({ op: "owner-task", task: "note", text: "call Irene", at: t }));
  ok(r.ok, "the owner can add a note");
  r = await tasks.handle(sign({ op: "owner-task", task: "note", text: "call Irene", at: t }));
  ok(!r.ok && /already used/.test(r.text), "a replayed request is refused");
  t += 1;
  const wrong = createHash("sha256").update("cap:owner:7").digest("hex");
  r = await tasks.handle(sign({ op: "owner-task", task: "notes", at: t }, wrong));
  ok(!r.ok && /Only this agent's owner/.test(r.text), "someone without the owner capability is refused");
  r = await tasks.handle(sign({ op: "owner-task", task: "notes", at: t }, sponsor, "cap:room:2"));
  ok(!r.ok, "a request made for another room is refused");
  r = await tasks.handle(sign({ op: "owner-task", task: "notes", at: t }, sponsor, "cap:room:1", "agentB"));
  ok(!r.ok, "a request made for another agent is refused");
  r = await tasks.handle(sign({ op: "owner-task", task: "notes", at: t - 120_000 }));
  ok(!r.ok && /fresh/.test(r.text), "a stale request is refused");
  r = await tasks.handle({ op: "owner-task", task: "notes", at: t });
  ok(!r.ok, "a request with no proof is refused");
  r = await tasks.handle(sign({ op: "owner-task", task: "notes", at: t }));
  ok(r.ok && /call Irene/.test(r.text), "the owner reads notes back");
  t += 1;
  r = await tasks.handle(sign({ op: "owner-task", task: "ask", text: "what's open?", at: t }));
  ok(r.ok && r.text === "answer", "the owner gets an answer");
  ok(asked[0]?.ctx.some((c) => /call Irene/.test(c.text)) && asked[0]?.ctx.some((c) => c.name === "Ann" && /hello/.test(c.text)),
    "an answer draws on the owner's notes and the saved conversation");
  t += 1;
  r = await tasks.handle(sign({ op: "owner-task", task: "rm -rf", at: t }));
  ok(!r.ok, "only the listed tasks run");
  const mode = fs.statSync(path.join(dir, NOTES_FILE)).mode & 0o777;
  ok(mode === 0o600, "notes are readable only by the agent's user");
  fs.rmSync(dir, { recursive: true, force: true });
  console.log(fails ? `${fails} failed` : "all ok");
  return fails ? 1 : 0;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  if (process.argv.includes("--selftest")) selftest().then((c) => process.exit(c));
}
