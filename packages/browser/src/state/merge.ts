// merge.ts — declared convergence rules and tie-breaks (L-CONVERGE, P-ORDER).
//
// Merge helpers are pure and deterministic. Rules that claim commutativity,
// associativity, or idempotence are tested against a model in the state suite.

export const TIE_LEXICOGRAPHIC = "lexicographic";

export function compareStrings(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

/** Deterministic choice between two conflicting values: earliest `at`, then canonical key. */
export function earlierWins<T>(
  a: { at: number; key: string; value: T },
  b: { at: number; key: string; value: T },
): { at: number; key: string; value: T } {
  if (a.at !== b.at) return a.at < b.at ? a : b;
  return compareStrings(a.key, b.key) <= 0 ? a : b;
}

/** First-write-wins by key: the first value for a key is kept; duplicates are no-ops. */
export function firstWriteWins<T>(
  existing: Readonly<Record<string, T>>,
  key: string,
  value: T,
): { state: Record<string, T>; changed: boolean } {
  if (Object.hasOwn(existing, key)) return { state: existing as Record<string, T>, changed: false };
  return { state: { ...existing, [key]: value }, changed: true };
}

/** Last-write-wins by declared timestamp; equal timestamps tie-break deterministically. */
export function lastWriteWins<T>(
  existing: { at: number; value: T } | undefined,
  incoming: { at: number; value: T; tieBreak: string },
  existingTieBreak = "",
): { value: { at: number; value: T }; changed: boolean } {
  if (!existing) return { value: { at: incoming.at, value: incoming.value }, changed: true };
  if (incoming.at > existing.at) return { value: { at: incoming.at, value: incoming.value }, changed: true };
  if (incoming.at < existing.at) return { value: existing, changed: false };
  // Equal timestamp: deterministic tie-break, stable on replay.
  if (incoming.tieBreak > existingTieBreak) return { value: { at: incoming.at, value: incoming.value }, changed: true };
  return { value: existing, changed: false };
}

/** Union sets in canonical sorted order. */
export function unionSorted(a: readonly string[], b: readonly string[]): string[] {
  return [...new Set([...a, ...b])].sort(compareStrings);
}

/**
 * Tombstone with an explicit GC safety condition. A tombstone may be dropped
 * only when the caller can state that no peer can replay the removed item.
 */
export interface Tombstone {
  id: string;
  removedAt: number;
  reason: string;
}

export function canGarbageCollectTombstone(
  tombstone: Tombstone,
  now: number,
  noReplayBefore: number,
): boolean {
  return now >= tombstone.removedAt && tombstone.removedAt < noReplayBefore;
}
