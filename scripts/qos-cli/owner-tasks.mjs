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
//   do      draft a task: the model proposes exact commands, which are shown
//           and stored as a numbered draft; NOTHING runs yet
//   drafts  list the drafts waiting
//   confirm <id>  run exactly that one draft's commands, once, then forget it
//   cancel  <id>  drop a draft
// Only `confirm` changes anything outside the state folder (Jim, 23 December
// 2026: "drafts, I confirm each"). A draft's commands are argv arrays run with
// no shell, each in a folder inside the owner's work folder, with a timeout;
// a draft expires after DRAFT_TTL_MS and is run at most once.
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
const DRAFTS_FILE = "owner-drafts.json";
export const DRAFT_TTL_MS = 30 * 60_000;
const MAX_STEPS = 8;
const STEP_TIMEOUT_MS = 120_000;

/**
 * The commands in a model's draft: a JSON block {"summary", "steps": [{"cwd"?,
 * "argv": [..]}]}. Anything else (prose, a shell string, too many steps) gives
 * a draft with no steps, which can be read but not run.
 */
export function parseDraft(text) {
  const m = /```(?:json)?\s*([\s\S]*?)```/.exec(String(text ?? "")) ?? /(\{[\s\S]*\})/.exec(String(text ?? ""));
  let j = null;
  try { j = JSON.parse(m?.[1] ?? ""); } catch { return { summary: String(text ?? "").trim().slice(0, 1500), steps: [] }; }
  const steps = Array.isArray(j?.steps) ? j.steps : [];
  const good = steps.length <= MAX_STEPS && steps.every((st) => Array.isArray(st?.argv) && st.argv.length > 0
    && st.argv.every((a) => typeof a === "string" && a.length <= 4000) && (st.cwd == null || typeof st.cwd === "string"));
  return { summary: String(j?.summary ?? "").trim().slice(0, 1500), steps: good ? steps.map((st) => ({ cwd: st.cwd ?? ".", argv: st.argv })) : [] };
}

/** A folder inside the work folder, or null if `rel` would leave it. */
export function insideWorkdir(workdir, rel) {
  const root = path.resolve(workdir);
  const p = path.resolve(root, rel ?? ".");
  return p === root || p.startsWith(root + path.sep) ? p : null;
}

const showStep = (st) => `  [${st.cwd}] ${st.argv.map((a) => (/^[\w@%+=:,./-]+$/.test(a) ? a : JSON.stringify(a))).join(" ")}`;

export function createOwnerTasks({ stateDir, roomId, agentId, owner, transcriptFile = null, ask = null, draft = null,
  workdir = null, run = null, now = () => Date.now() }) {
  const draftsPath = path.join(stateDir, DRAFTS_FILE);
  const loadDrafts = () => { try { return JSON.parse(fs.readFileSync(draftsPath, "utf8")) ?? { next: 1, items: {} }; } catch { return { next: 1, items: {} }; } };
  const saveDrafts = (x) => { fs.mkdirSync(stateDir, { recursive: true }); fs.writeFileSync(draftsPath, JSON.stringify(x, null, 2), { mode: 0o600 }); };
  const liveDrafts = () => { const x = loadDrafts(); for (const [id, d] of Object.entries(x.items)) if (d.expiresAt <= now()) delete x.items[id]; return x; };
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
    if (d.task === "drafts") {
      const x = liveDrafts();
      const rows = Object.entries(x.items).map(([id, it]) => `#${id} — ${it.task.slice(0, 80)} (${it.steps.length} step${it.steps.length === 1 ? "" : "s"})`);
      return reply(true, rows.length ? rows.join("\n") : "No drafts waiting. /agent do <task> makes one.");
    }
    if (d.task === "cancel" || d.task === "confirm") {
      const id = text.replace(/^#/, "");
      const x = liveDrafts();
      const it = x.items[id];
      if (!it) return reply(false, `No draft #${id || "?"} waiting (drafts expire after ${DRAFT_TTL_MS / 60_000} minutes). /agent drafts lists them.`);
      delete x.items[id];
      saveDrafts(x);   // forgotten before it runs, so it can never run twice
      if (d.task === "cancel") return reply(true, `Dropped draft #${id}.`);
      if (!it.steps.length) return reply(false, `Draft #${id} has no commands to run; it was only a description.`);
      if (!run || !workdir) return reply(false, "This agent has no work folder set, so it runs nothing.");
      const out = [];
      for (const st of it.steps) {
        const cwd = insideWorkdir(workdir, st.cwd);
        if (!cwd) { out.push(`✗ ${showStep(st).trim()} — that folder is outside the work folder; stopped.`); break; }
        const r = await run(st.argv, cwd, STEP_TIMEOUT_MS);
        out.push(`${r.code === 0 ? "✓" : "✗"} ${showStep(st).trim()}${r.output ? "\n" + String(r.output).trim().slice(-1200) : ""}`);
        if (r.code !== 0) { out.push("Stopped at the first failure."); break; }
      }
      return reply(out.every((l) => l.startsWith("✓")), `Ran draft #${id}:\n` + out.join("\n"));
    }
    if (d.task === "do") {
      if (!text) return reply(false, "Say what to do: /agent do <task>.");
      if (!draft) return reply(false, "This agent has no AI, so it can't draft tasks.");
      let parsed;
      try { parsed = parseDraft(await draft(text, workdir)); } catch (e) { return reply(false, `I couldn't draft that: ${e?.message ?? e}`); }
      const x = liveDrafts();
      const id = String(x.next ?? 1);
      x.next = (x.next ?? 1) + 1;
      x.items[id] = { task: text, summary: parsed.summary, steps: parsed.steps, at: now(), expiresAt: now() + DRAFT_TTL_MS };
      saveDrafts(x);
      const body = [`Draft #${id}: ${parsed.summary || text}`];
      if (parsed.steps.length) body.push(`It would run, in ${workdir ?? "(no work folder set)"}:`, ...parsed.steps.map(showStep),
        `Nothing has run. /agent confirm ${id} runs exactly these, once; /agent cancel ${id} drops it.`);
      else body.push("There is nothing to run in this draft; it's a description only.");
      return reply(true, body.join("\n"));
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
  // drafts: nothing runs until confirmed, and a confirmed draft runs once
  const work = fs.mkdtempSync(path.join(os.tmpdir(), "owner-work-"));
  const ran = [];
  const tasks2 = createOwnerTasks({ stateDir: dir, roomId: "cap:room:1", agentId: "agentA", owner: { id: () => sponsor },
    draft: async () => '```json\n{"summary":"make a file","steps":[{"argv":["touch","x"]},{"cwd":"../..","argv":["rm","-rf","y"]}]}\n```',
    workdir: work, run: async (argv, cwd) => { ran.push({ argv, cwd }); return { code: 0, output: "" }; }, now: () => t });
  t += 1;
  r = await tasks2.handle(sign({ op: "owner-task", task: "do", text: "make a file", at: t }));
  ok(r.ok && /Draft #1/.test(r.text) && /touch x/.test(r.text) && ran.length === 0, "a draft shows its exact commands and runs nothing");
  t += 1;
  r = await tasks2.handle(sign({ op: "owner-task", task: "confirm", text: "1", at: t }));
  ok(ran.length === 1 && ran[0].argv[0] === "touch" && /outside the work folder/.test(r.text), "confirm runs the steps, and refuses a folder outside the work folder");
  t += 1;
  r = await tasks2.handle(sign({ op: "owner-task", task: "confirm", text: "1", at: t }));
  ok(!r.ok && ran.length === 1, "a confirmed draft cannot run a second time");
  t += 1;
  await tasks2.handle(sign({ op: "owner-task", task: "do", text: "again", at: t }));
  t += DRAFT_TTL_MS + 1;
  r = await tasks2.handle(sign({ op: "owner-task", task: "confirm", text: "2", at: t }));
  ok(!r.ok && ran.length === 1, "an expired draft does not run");
  ok(parseDraft("rm -rf /").steps.length === 0 && parseDraft('{"steps":[{"argv":"rm -rf /"}]}').steps.length === 0, "prose or a shell string is never runnable");
  ok(insideWorkdir("/a/b", "../c") === null && insideWorkdir("/a/b", "c") === "/a/b/c", "steps stay inside the work folder");
  fs.rmSync(work, { recursive: true, force: true });
  const mode = fs.statSync(path.join(dir, NOTES_FILE)).mode & 0o777;
  ok(mode === 0o600, "notes are readable only by the agent's user");
  fs.rmSync(dir, { recursive: true, force: true });
  console.log(fails ? `${fails} failed` : "all ok");
  return fails ? 1 : 0;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  if (process.argv.includes("--selftest")) selftest().then((c) => process.exit(c));
}
