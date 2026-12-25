#!/usr/bin/env node
// bot-ratings.mjs — what a room agent rates, and why (quantum-os#484 step 11).
//
// A bot rates only when its owner turns it on (`--rate`, or `/agent rate on`
// from the owner's browser), and every rating it publishes carries the reason
// it gave. The browser drops a bot's rating that has no reason. A rating is
// the bot's own opinion, under its own name, counted in a person's view only as
// far as that person trusts the bot — never a vote, never a permission.
//
// What it rates is what it can check from the record alone: a lemma's twists,
// against QLF's closure. Nothing here guesses.
//
//   import { lemmaRating, RatingSwitch } from "./bot-ratings.mjs"
//   node bot-ratings.mjs --selftest

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { achievesZfa, achievesZfaPairwise, isPauliClosed, signedAction, parseTwists } from "./zfa.mjs";

/** The subject id the browser uses for a lemma (app.ts: `lemma:<name>:<twists>`). */
export function lemmaSubject(name, twists) {
  const n = String(name ?? "").slice(0, 80);
  return { kind: "claim", id: `lemma:${n}:${twists}`.slice(0, 200), label: `@${n}` };
}

/**
 * A rating of a lemma, 1..5, with its reason, or null if there is nothing to
 * check (no twists). 5: a QLF closure (pairwise balance and Pauli closure).
 * 2: passes the room's aggregate check but not QLF's pairwise one. 1: not a
 * closure at all.
 */
export function lemmaRating(name, twistText) {
  const tw = parseTwists(String(twistText ?? ""));
  if (!tw || tw.length < 2) return null;
  const subject = lemmaSubject(name, String(twistText));
  const action = signedAction(tw);
  if (achievesZfaPairwise(tw)) {
    return { subject, value: 5, reason: "closes under QLF: every conjugate pair balances and the Pauli product is a scalar" };
  }
  if (achievesZfa(tw)) {
    return { subject, value: 2, reason: `passes the room's aggregate ZFA check but not QLF's pairwise balance: signed action (${action.join(", ")})` };
  }
  const why = isPauliClosed(tw) ? `count imbalance, signed action (${action.join(", ")})` : "the Pauli product is not a scalar";
  return { subject, value: 1, reason: `not a closure: ${why}` };
}

/** The owner's on/off switch, kept in the agent's state directory. Off unless turned on. */
export class RatingSwitch {
  constructor(stateDir, initial = false) {
    this.file = stateDir ? path.join(stateDir, "rating.json") : null;
    this.on = initial;
    if (!initial && this.file) {
      try { this.on = JSON.parse(fs.readFileSync(this.file, "utf8")).on === true; } catch { /* absent = off */ }
    }
  }
  set(on) {
    this.on = !!on;
    if (this.file) { try { fs.mkdirSync(path.dirname(this.file), { recursive: true }); fs.writeFileSync(this.file, JSON.stringify({ on: this.on, at: Date.now() })); } catch { /* best effort */ } }
    return this.on;
  }
}

/** The published envelope: the browser's `rating-publish`, plus the reason. */
export function ratingEnvelope(r, at = Date.now()) {
  return { kind: "rating-publish", subject: r.subject, value: r.value, reason: r.reason.slice(0, 300), at };
}

if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1]) && process.argv.includes("--selftest")) {
  let fail = 0;
  const ok = (c, m) => { if (!c) { fail++; console.error("FAIL", m); } };
  ok(lemmaRating("a", "^v")?.value === 5, "^v is a QLF closure");
  ok(lemmaRating("b", "^^<<")?.value === 2, "^^<< passes the aggregate check only");
  const agg = lemmaRating("c", "^>v<");
  ok(agg && agg.value === 5, "^>v< closes pairwise");
  ok(lemmaRating("d", "^")?.value === undefined, "a single twist has nothing to check");
  const r = lemmaRating("e", "^<");
  ok(r && r.value <= 2 && /signed action|Pauli/.test(r.reason), "^< is refused with a reason");
  ok(lemmaSubject("x", "^v").id === "lemma:x:^v" && lemmaSubject("x", "^v").label === "@x", "subject matches the browser");
  const env = ratingEnvelope(lemmaRating("a", "^v"), 7);
  ok(env.kind === "rating-publish" && env.reason && env.at === 7, "envelope carries the reason");
  const dir = fs.mkdtempSync(path.join((process.env.TMPDIR || "/tmp"), "botrate-"));
  ok(new RatingSwitch(dir).on === false, "off by default");
  new RatingSwitch(dir).set(true);
  ok(new RatingSwitch(dir).on === true, "the owner's switch persists");
  console.log(fail ? `bot-ratings: ${fail} failed` : "bot-ratings: all passed");
  process.exit(fail ? 1 : 0);
}
