// Which "Decide together" cards a room's transcript should hold (quantum-os#420 A2).
//
// Pure, so the rule that decides whether a person can take part without typing
// is testable without a DOM: every round still taking input gets exactly one
// card, however its opening arrived — live, or replayed to a late joiner with
// `sync: true`.

import type { IdeationView } from "./ideation-command.js";
import type { ConsentView } from "./room-consent.js";

export interface DecideSources {
  ideation: {
    records(): Iterable<{ data: { kind: string; id: string } }>;
    view(id: string, seed: Uint8Array, now?: number): IdeationView | null;
  };
  consent: {
    records(): Iterable<{ data: { kind: string; id: string } }>;
    view(id: string, seed: Uint8Array, now?: number): ConsentView | null;
  };
}

/** A round people can still act on: sealing or revealing ideas, or objecting. */
export function liveRoundKeys(src: DecideSources, seed: Uint8Array, now = Date.now()): string[] {
  const keys: string[] = [];
  for (const r of src.ideation.records()) {
    if (r.data.kind !== "open") continue;
    const phase = src.ideation.view(r.data.id, seed, now)?.phase;
    if (phase === "commit" || phase === "waiting" || phase === "reveal") keys.push(`ideation:${r.data.id}`);
  }
  for (const r of src.consent.records()) {
    if (r.data.kind !== "open") continue;
    const status = src.consent.view(r.data.id, seed, now)?.status;
    if (status === "open" || status === "awaiting close") keys.push(`consent:${r.data.id}`);
  }
  return [...new Set(keys)];
}

/** Live rounds the transcript has no card for yet. */
export function missingCards(src: DecideSources, seed: Uint8Array, existing: Iterable<string>, now = Date.now()): string[] {
  const have = new Set(existing);
  return liveRoundKeys(src, seed, now).filter(k => !have.has(k));
}

/**
 * Submit a card's typed text. The draft is dropped only when `submit` reports
 * the action was taken: a refusal (an idea over 512 UTF-8 bytes, say, which is
 * well under the box's character limit in Persian or Chinese) leaves what the
 * person wrote in place to shorten, rather than clearing it.
 */
export function submitDraft(drafts: Map<string, string>, key: string, raw: string,
  submit: (text: string) => boolean): boolean {
  const text = raw.trim();
  if (!text) return false;
  drafts.set(key, raw);
  if (!submit(text)) return false;
  drafts.delete(key);
  return true;
}
