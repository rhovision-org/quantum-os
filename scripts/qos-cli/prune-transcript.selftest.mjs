// Offline self-test of the transcript retention tool (no network, no deps).
// Proves the window arithmetic, that undatable lines are preserved, that the
// default is a dry run, and that --apply rewrites only the transcript.
// Run: node prune-transcript.selftest.mjs

import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { filterTranscript, cutoffMsFor, pruneState, DEFAULT_RETENTION_DAYS } from "./prune-transcript.mjs";

let fail = 0;
const ok = (cond, msg) => { console.log(`${cond ? "PASS" : "FAIL"}  ${msg}`); if (!cond) fail++; };

const NOW = Date.parse("2026-12-05T12:00:00Z");
const DAY = 24 * 60 * 60 * 1000;
const iso = (ms) => new Date(ms).toISOString();

// ---- window arithmetic ----------------------------------------------------
ok(DEFAULT_RETENTION_DAYS === 90, "default window is 90 days");
ok(cutoffMsFor(90, NOW) === NOW - 90 * DAY, "cutoff is now minus the window");
ok(cutoffMsFor(0, NOW) === NOW - DAY, "window is floored at one day (cannot wipe everything)");

// ---- filtering ------------------------------------------------------------
{
  const old = JSON.stringify({ t: iso(NOW - 100 * DAY), from: "cap:peer:a", msg: "old" });
  const fresh = JSON.stringify({ t: iso(NOW - 1 * DAY), from: "cap:peer:a", msg: "fresh" });
  const boundary = JSON.stringify({ t: iso(NOW - 90 * DAY), from: "cap:peer:b", msg: "boundary" });
  const noTs = JSON.stringify({ from: "cap:peer:c", msg: "undated" });
  const junk = "not json at all";
  const input = [old, fresh, boundary, noTs, junk, ""].join("\n");

  const r = filterTranscript(input, cutoffMsFor(90, NOW));
  ok(r.removed === 1, "only the 100-day-old line is removed");
  ok(r.kept === 4, "fresh, boundary, undated and unparseable lines are kept");
  ok(r.unparsed === 2, "undated and unparseable lines are counted, not deleted");
  ok(r.text.includes("fresh") && r.text.includes("boundary"), "kept content survives");
  ok(!r.text.includes("\"old\""), "old content is gone");
}

{
  const r = filterTranscript("", cutoffMsFor(90, NOW));
  ok(r.kept === 0 && r.removed === 0 && r.text === "", "empty transcript is a no-op");
}

// ---- dry run vs apply -----------------------------------------------------
{
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "qos-prune-"));
  const roomDir = path.join(dir, "rooms", "0521abcd");
  fs.mkdirSync(roomDir, { recursive: true });
  const file = path.join(roomDir, "transcript.jsonl");
  const old = JSON.stringify({ t: iso(NOW - 200 * DAY), from: "cap:peer:a", msg: "old" });
  const fresh = JSON.stringify({ t: iso(NOW - 2 * DAY), from: "cap:peer:a", msg: "fresh" });
  fs.writeFileSync(file, `${old}\n${fresh}\n`);

  const dry = pruneState(dir, { days: 90, apply: false, now: NOW });
  ok(dry.results.length === 1 && dry.results[0].removed === 1, "dry run reports one removable line");
  ok(fs.readFileSync(file, "utf8").includes("\"old\""), "dry run rewrites nothing");

  const applied = pruneState(dir, { days: 90, apply: true, now: NOW });
  ok(applied.results[0].applied === true, "apply reports the rewrite");
  const after = fs.readFileSync(file, "utf8");
  ok(!after.includes("\"old\"") && after.includes("fresh"), "apply removes old and keeps fresh");

  let threw = false;
  try { pruneState(path.join(dir, "missing"), { now: NOW }); } catch { threw = true; }
  ok(threw, "missing rooms/ directory is an error, not a silent success");

  fs.rmSync(dir, { recursive: true, force: true });
}

console.log(fail ? `\n${fail} FAILED` : "\nall retention checks passed");
process.exit(fail ? 1 : 0);
