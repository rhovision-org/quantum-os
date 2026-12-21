#!/usr/bin/env node
// bot-review.mjs — one command for a person-bot review: the review list, and
// the room-log lines that read as suggestions for improving a RhoVision project.
// Works for Jimbot (--state ./.qos-jim) and for any --role person bot.
//
// A review has two parts:
//   1. the review list (<state>/visitor-memories.json) — what people told the
//      bot about the person it speaks for, or asked it to change, held for the
//      person to approve or reject;
//   2. a scan of the room transcript (<state>/rooms/<room>/transcript.jsonl)
//      for lines that read as suggestions — a "should", a "would be good", a
//      "could you", a "please" — with the sender and time.
//
// The scan finds a suggestion whether or not the bot queued it with a
// REMEMBER: line, so nothing said in the room is lost between reviews.
//
//   node bot-review.mjs --state ./.qos-jim [--since <iso|YYYY-MM-DD>] [--all] [--room <id>]
//   node bot-review.mjs --selftest
//
// Read-only: it never edits the review list or the log. Approve or reject with
// visitor-memory.mjs --state <state> approve|reject <id> …

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { VisitorMemory } from "./visitor-memory.mjs";

// Cues that make a line worth a second look at review time. Deliberately broad:
// a false positive costs a glance, a false negative loses the suggestion.
export const SUGGESTION_CUES = [
  ["should", /\bshould\b/i],
  ["would be good", /\bwould be (?:good|better|nice|great|useful|helpful)\b/i],
  ["could you", /\b(?:can|could) you\b/i],
  ["suggest", /\bsuggest(?:s|ed|ion|ions)?\b/i],
  ["idea", /\bidea\b/i],
  ["improve", /\bimprov(?:e|es|ed|ing|ement|ements)\b/i],
  ["feature", /\bfeature\b/i],
  ["wish", /\b(?:i|we) wish\b/i],
  ["please", /\bplease\b/i],
  ["why not", /\bwhy (?:don'?t|doesn'?t|can'?t|not)\b/i],
  ["broken", /\b(?:bug|broken|(?:doesn'?t|didn'?t|won'?t) work|not working)\b/i],
  ["fix", /\bfix(?:e|es|ed|ing)?\b/i],
  ["needs", /\bneeds? to\b/i],
];

/** The cue a chat line reads as a suggestion for, or null. */
export function suggestionCue(text) {
  const s = String(text ?? "");
  for (const [label, re] of SUGGESTION_CUES) if (re.test(s)) return label;
  return null;
}

/**
 * The chat lines in a room's transcript.jsonl (`{t, from, msg}` per line),
 * with each author's name taken from the `name` records in the same file.
 * The agent's own lines (selfId) and unreadable lines are skipped.
 */
export function readTranscript(file, selfId = null) {
  let text = "";
  try { text = fs.readFileSync(file, "utf8"); } catch { return []; }
  const names = new Map();
  const out = [];
  for (const raw of text.split("\n")) {
    if (!raw) continue;
    let rec;
    try { rec = JSON.parse(raw); } catch { continue; }
    const m = rec?.msg;
    if (!m || typeof m !== "object" || typeof rec.from !== "string") continue;
    if (m.kind === "name" && typeof m.name === "string" && m.name.trim()) { names.set(rec.from, m.name.trim()); continue; }
    if (m.kind !== "chat" || typeof m.text !== "string" || !m.text.trim()) continue;
    if (selfId && rec.from === selfId) continue;
    const at = Date.parse(rec.t);
    if (!Number.isFinite(at)) continue;
    out.push({ from: rec.from, text: m.text, at });
  }
  for (const l of out) l.name = names.get(l.from) ?? l.from;
  return out;
}

/** The lines that read as suggestions, at or after sinceMs (null = all). */
export function scanSuggestions(lines, sinceMs = null) {
  return lines
    .filter((l) => sinceMs == null || l.at >= sinceMs)
    .map((l) => ({ ...l, cue: suggestionCue(l.text) }))
    .filter((l) => l.cue);
}

/**
 * Everything one review needs: the list, the cutoff used, and the suggestions
 * in the room log since that cutoff. By default the cutoff is the last time
 * anything on the list was approved or rejected; with no decisions yet, the
 * last seven days. `all` scans the whole log; `since` sets the cutoff.
 */
export function reviewData(stateDir, { since = null, all = false, room = null } = {}) {
  const mem = new VisitorMemory(stateDir);
  const items = mem.list("all");
  let sinceMs = null;
  if (!all) {
    if (since != null) sinceMs = typeof since === "number" ? since : Date.parse(since);
    else {
      const decided = items.map((x) => Date.parse(x.decidedAt)).filter(Number.isFinite);
      sinceMs = decided.length ? Math.max(...decided) : Date.now() - 7 * 24 * 3600 * 1000;
    }
  }
  let selfId = null;
  try { selfId = JSON.parse(fs.readFileSync(path.join(stateDir, "identity.json"), "utf8"))?.peerId ?? null; } catch {}
  const roomsDir = path.join(stateDir, "rooms");
  let rooms = [];
  try {
    rooms = fs.readdirSync(roomsDir, { withFileTypes: true }).filter((d) => d.isDirectory()).map((d) => d.name);
  } catch {}
  if (room) {
    const want = String(room).replace(/^cap:room:/, "");
    rooms = rooms.filter((r) => r === room || r === want || String(room).includes(r));
  }
  const lines = [];
  for (const r of rooms) {
    for (const l of readTranscript(path.join(roomsDir, r, "transcript.jsonl"), selfId)) lines.push({ ...l, room: r });
  }
  lines.sort((a, b) => a.at - b.at);
  return { state: stateDir, items, sinceMs, suggestions: scanSuggestions(lines, sinceMs) };
}

const stamp = (t) => String(t).slice(0, 16).replace("T", " ") + (String(t).includes("T") ? "Z" : "");

export function formatReview({ state, items, sinceMs, suggestions }) {
  const count = (s) => items.filter((x) => x.status === s).length;
  const out = [];
  out.push(`Bot review — state ${state}`);
  out.push("");
  out.push(`Review list — ${items.length} item(s): ${count("pending")} pending, ${count("approved")} approved, ${count("rejected")} rejected`);
  const order = { pending: 0, approved: 1, rejected: 2 };
  for (const x of [...items].sort((a, b) => (order[a.status] ?? 9) - (order[b.status] ?? 9) || String(a.at).localeCompare(String(b.at)))) {
    out.push(`  [${x.status}] ${x.id}  ${stamp(x.at)}  ${x.from}: ${x.text}`);
  }
  out.push("");
  const scope = sinceMs == null ? "whole log" : `since ${stamp(new Date(sinceMs).toISOString())}`;
  out.push(`Room log suggestions — ${suggestions.length} ${scope}`);
  for (const l of suggestions) {
    out.push(`  ${stamp(new Date(l.at).toISOString())}  ${String(l.name).padEnd(16)} [${l.cue}]  ${l.text}`);
  }
  if (!suggestions.length && sinceMs != null) out.push("  (none after the last review; --all scans the whole log, --since <date> sets the cutoff)");
  out.push("");
  out.push(`Approve or reject: node visitor-memory.mjs --state ${state} approve|reject <id> …`);
  return out.join("\n");
}

const argOf = (argv, name) => { const i = argv.indexOf(name); return i >= 0 ? argv[i + 1] : undefined; };

function selftest() {
  let pass = 0, fail = 0;
  const ok = (cond, msg) => { console.log(`${cond ? "PASS" : "FAIL"}  ${msg}`); if (cond) pass++; else fail++; };

  ok(suggestionCue("it would be good is you cou;d hear me.") === "would be good", "a 'would be good' line is a suggestion");
  ok(suggestionCue("Jimbot starting a sentence without the @ or slash Jim should prompt you.") === "should", "a 'should' line is a suggestion");
  ok(suggestionCue("I am Jim and I would like to make suggestions here") === "suggest", "a 'suggestion' line is a suggestion");
  ok(suggestionCue("I would add that our relationship is terrific, company yes") === null, "a plain statement is not a suggestion");
  ok(suggestionCue("Nice weather today.") === null, "small talk is not a suggestion");

  const dir = fs.mkdtempSync(path.join(fs.mkdtempSync(path.join(process.env.TMPDIR || "/tmp", "jimrev-")), "state-"));
  const roomDir = path.join(dir, "rooms", "room1");
  fs.mkdirSync(roomDir, { recursive: true });
  const rec = (t, from, msg) => JSON.stringify({ t: new Date(t).toISOString(), from, msg });
  fs.writeFileSync(path.join(roomDir, "transcript.jsonl"), [
    rec("2026-12-20T11:00:00Z", "cap:peer:aa", { kind: "name", name: "Ann" }),
    rec("2026-12-20T11:01:00Z", "cap:peer:aa", { kind: "chat", text: "Nice weather today." }),
    rec("2026-12-20T11:02:00Z", "cap:peer:aa", { kind: "chat", text: "you should add a voice mode" }),
    rec("2026-12-20T11:03:00Z", "cap:peer:me", { kind: "chat", text: "I should stay quiet" }),
    rec("2026-12-20T11:04:00Z", "cap:peer:bb", { kind: "qlf", cmd: "zfa", lines: [] }),
    "not json",
    rec("2026-12-20T11:30:00Z", "cap:peer:bb", { kind: "chat", text: "please add a light mode" }),
    rec("2026-12-20T13:00:00Z", "cap:peer:bb", { kind: "chat", text: "could you add a dark theme?" }),
  ].join("\n") + "\n");
  fs.writeFileSync(path.join(dir, "identity.json"), JSON.stringify({ peerId: "cap:peer:me" }));
  fs.writeFileSync(path.join(dir, "visitor-memories.json"), JSON.stringify({ items: [
    { id: "aaaaaa", at: "2026-12-20T10:00:00.000Z", from: "Ann", text: "Ann says ...", status: "approved", decidedAt: "2026-12-20T12:00:00.000Z" },
  ] }));

  const lines = readTranscript(path.join(roomDir, "transcript.jsonl"), "cap:peer:me");
  ok(lines.length === 4, "chat lines only, the agent's own lines skipped");
  ok(lines[0].name === "Ann" && lines[3].name === "cap:peer:bb", "names come from the transcript's name records");
  const all = reviewData(dir, { all: true });
  ok(all.suggestions.length === 3 && all.suggestions.every((l) => !/stay quiet/.test(l.text)), "--all finds suggestions in the whole log");
  const after = reviewData(dir);
  ok(after.sinceMs === Date.parse("2026-12-20T12:00:00.000Z"), "the default cutoff is the last review decision");
  ok(after.suggestions.length === 1 && /dark theme/.test(after.suggestions[0].text), "lines said after the last review are shown");
  const late = reviewData(dir, { since: "2026-12-21T00:00:00Z" });
  ok(late.suggestions.length === 0, "--since hides lines before the cutoff");
  const text = formatReview(after);
  ok(/Review list — 1 item\(s\): 0 pending, 1 approved, 0 rejected/.test(text) && /could you add a dark theme\?/.test(text) && /Room log suggestions — 1 since 2026-12-20 12:00Z/.test(text), "the report shows the list and the suggestions");

  fs.rmSync(path.dirname(dir), { recursive: true, force: true });
  console.log(fail ? `\n${fail} failed` : `\n${pass} passed`);
  return fail ? 1 : 0;
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain && process.argv.includes("--selftest")) process.exit(selftest());
else if (isMain) {
  const argv = process.argv.slice(2);
  const state = argOf(argv, "--state") ?? "./.qos-jim";
  const sinceArg = argOf(argv, "--since");
  const since = sinceArg != null ? Date.parse(sinceArg) : null;
  if (sinceArg != null && !Number.isFinite(since)) { console.error(`--since: not a date: ${sinceArg}`); process.exit(2); }
  const data = reviewData(state, { since, all: argv.includes("--all"), room: argOf(argv, "--room") });
  console.log(formatReview(data));
}
