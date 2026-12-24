// The guided "Decide together" path (quantum-os#420 A2): one question carried
// through four steps — private ideas, a vote, an objection round, a saved
// record — by clicking. The engines already exist (sealed ideation, polls,
// room consent, /decide); this module only says where a round is on the path
// and which round a poll came from, so the cards can offer the next step.
//
// Pure: no DOM, no storage, no network. Every peer derives the same answer
// from the records it already holds, so no new wire kind is needed.

import { tally, type Poll } from "./polls.js";

export const DECIDE_STEPS = ["Ideas", "Vote", "Objections", "Record"] as const;
export type DecideStep = 1 | 2 | 3 | 4;

/** "Step 2 of 4 · Vote", plus what comes next, for the top of a card. */
export function stepLine(step: DecideStep, done = false): string {
  const name = DECIDE_STEPS[step - 1];
  const next = step < 4 ? DECIDE_STEPS[step as 1 | 2 | 3] : null;
  return `Step ${step} of 4 · ${name}` + (done ? " ✓" : next ? ` — next: ${next.toLowerCase()}` : "");
}

/** What a closed ideation round looks like to this module. */
export interface ClosedRound { id: string; question: string; phase: string; ideas: string[] }

export type PollSource =
  | { roundId: string; winner: string }        // one winner, an exact revealed idea
  | { roundId: string; winner: null; reason: string };

/**
 * The ideation round a poll was made from, if any: a closed round with the same
 * question whose revealed ideas include every option the poll started with
 * (people may add options later, so only the round's ideas need be present).
 * For a closed poll, also its winner — only when there is exactly one and it
 * is a revealed idea, because an objection round is opened on that exact text.
 */
export function pollSource(poll: Poll, rounds: Iterable<ClosedRound>): PollSource | null {
  const texts = new Set(poll.options.map(o => o.text));
  let round: ClosedRound | null = null;
  for (const r of rounds) {
    if (r.phase !== "closed" || r.question !== poll.question || !r.ideas.length) continue;
    if (r.ideas.some(i => texts.has(i))) { round = r; break; }
  }
  if (!round) return null;
  if (poll.status !== "closed") return { roundId: round.id, winner: null, reason: "voting is still open" };
  const winners = (poll.result ?? tally(poll)).winners;
  if (winners.length !== 1) {
    return { roundId: round.id, winner: null,
      reason: winners.length ? "the vote is tied — propose one of the tied ideas from the ideas card" : "nobody voted" };
  }
  const text = poll.options.find(o => o.id === winners[0])?.text;
  if (!text || !round.ideas.includes(text)) {
    return { roundId: round.id, winner: null, reason: "the winner was added during the vote, not sealed as an idea" };
  }
  return { roundId: round.id, winner: text };
}

/** An objection round already opened on this exact proposal (by anyone). */
export function proposalOpened(records: Iterable<{ data: { kind: string; proposal?: string } }>, proposal: string): boolean {
  for (const r of records) if (r.data.kind === "open" && r.data.proposal === proposal) return true;
  return false;
}
