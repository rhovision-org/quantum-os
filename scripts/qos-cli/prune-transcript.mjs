#!/usr/bin/env node
// prune-transcript.mjs — enforce a trial retention window on room transcripts.
//
// A memory peer started with --persist appends every chat line to
// <state>/rooms/<roomHex>/transcript.jsonl as {t, from, msg} (room-memory.mjs).
// That is a durable, timestamped record of participant speech, so a trial that
// includes human subjects must define how long it is kept. This tool removes
// records older than the window; it never touches lemmas, currencies, groups or
// any other room state.
//
//   node prune-transcript.mjs --state .qos-memory [--days 90] [--apply]
//
// Dry run by default: it reports what would be removed and rewrites nothing.
// Lines that cannot be parsed, or have no usable timestamp, are KEPT and
// counted as "unparsed" — destroying data we cannot date is not retention.
//
// Example (monthly, from cron):
//   0 4 1 * * cd /srv/qos/scripts/qos-cli && node prune-transcript.mjs --state .qos-memory --days 90 --apply

import fs from "node:fs";
import path from "node:path";

export const DEFAULT_RETENTION_DAYS = 90;
const DAY_MS = 24 * 60 * 60 * 1000;

/** Cutoff instant for a retention window. Never returns a future cutoff for
 *  days >= 1, and floor is one day so "--days 0" cannot wipe a transcript. */
export function cutoffMsFor(days, now = Date.now()) {
  const d = Math.max(1, Math.floor(Number(days) || 0));
  return now - d * DAY_MS;
}

/** Split a transcript into kept lines. Pure; exported for the selftest. */
export function filterTranscript(text, cutoffMs) {
  const kept = [];
  let removed = 0;
  let unparsed = 0;
  for (const line of String(text ?? "").split("\n")) {
    if (!line.trim()) continue;
    let rec;
    try { rec = JSON.parse(line); }
    catch { unparsed++; kept.push(line); continue; }
    const t = Date.parse(rec?.t);
    if (!Number.isFinite(t)) { unparsed++; kept.push(line); continue; }
    if (t < cutoffMs) { removed++; continue; }
    kept.push(line);
  }
  return { text: kept.length ? `${kept.join("\n")}\n` : "", kept: kept.length, removed, unparsed };
}

/**
 * Prune every room transcript under <stateDir>/rooms/<roomHex>/.
 * @returns {{cutoff:number, results:Array<{room:string,kept:number,removed:number,unparsed:number,applied:boolean}>}}
 */
export function pruneState(stateDir, { days = DEFAULT_RETENTION_DAYS, apply = false, now = Date.now() } = {}) {
  const cutoff = cutoffMsFor(days, now);
  const roomsDir = path.join(stateDir, "rooms");
  if (!fs.existsSync(roomsDir)) throw new Error(`no rooms/ directory under ${stateDir}`);
  const results = [];
  for (const ent of fs.readdirSync(roomsDir, { withFileTypes: true })) {
    if (!ent.isDirectory()) continue;
    const file = path.join(roomsDir, ent.name, "transcript.jsonl");
    if (!fs.existsSync(file)) continue;
    const r = filterTranscript(fs.readFileSync(file, "utf8"), cutoff);
    const applied = Boolean(apply && r.removed > 0);
    if (applied) {
      const mode = fs.statSync(file).mode;
      const tmp = `${file}.tmp`;
      fs.writeFileSync(tmp, r.text, { mode });
      fs.renameSync(tmp, file);
    }
    results.push({ room: ent.name, kept: r.kept, removed: r.removed, unparsed: r.unparsed, applied });
  }
  return { cutoff, results };
}

function parseArgs(argv) {
  const a = { state: null, days: DEFAULT_RETENTION_DAYS, apply: false, help: false };
  for (let i = 0; i < argv.length; i++) {
    const v = argv[i];
    if (v === "--state") a.state = argv[++i];
    else if (v === "--days") a.days = parseInt(argv[++i], 10);
    else if (v === "--apply") a.apply = true;
    else if (v === "--help" || v === "-h") a.help = true;
  }
  return a;
}

function main() {
  const args = parseArgs(process.argv.slice(2));
  if (args.help) {
    console.log("node prune-transcript.mjs --state <dir> [--days 90] [--apply]");
    return;
  }
  if (!args.state) {
    console.error("[prune] --state <dir> is required (the directory holding rooms/)");
    process.exit(1);
  }
  if (!Number.isInteger(args.days) || args.days < 1) {
    console.error("[prune] --days must be an integer >= 1");
    process.exit(1);
  }

  let out;
  try { out = pruneState(args.state, { days: args.days, apply: args.apply }); }
  catch (e) { console.error(`[prune] ${e.message}`); process.exit(1); }

  let removed = 0;
  for (const r of out.results) {
    removed += r.removed;
    console.log(
      `[prune] ${r.room}: kept=${r.kept} removed=${r.removed} unparsed=${r.unparsed}` +
      `${r.applied ? " (rewritten)" : ""}`,
    );
  }
  if (!out.results.length) console.log("[prune] no transcript.jsonl files found");
  console.log(
    `[prune] window=${args.days}d cutoff=${new Date(out.cutoff).toISOString()} ` +
    `removed=${removed} ${args.apply ? "" : "(dry run; pass --apply to rewrite)"}`.trim(),
  );
}

if (import.meta.url === `file://${process.argv[1]}`) main();
