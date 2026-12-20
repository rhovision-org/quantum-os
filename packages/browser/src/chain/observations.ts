// chain/observations.ts — chain truth is an observation with provenance
// (C-CHAIN, L-TRUTH, C-CURSOR).
//
// External state (a node/shard/block/contract) is represented by immutable
// observations. Confirmed observations are never replaced by optimistic reads
// or lower-block data. Local annotations (recorded group URIs, locker names,
// preferred nodes) are a different type and cannot amend chain values. Read
// cursors declare their full chain identity and advance only contiguously.

export interface ChainId {
  node: string;
  shard: string;
}

export type Confirmation = "optimistic" | "confirmed";

export interface ChainObservation<T = unknown> {
  chain: ChainId;
  contract?: string;
  deployId?: string;
  blockNumber: number;
  blockHash?: string;
  confirmation: Confirmation;
  value: T;
}

export interface LocalAnnotation<T = unknown> {
  kind: "local-annotation";
  label: string;
  value: T;
  notedBy?: string;
}

export function normalizeNode(node: string): string {
  return node.trim().replace(/\/+$/, "");
}

export function chainIdKey(chain: ChainId): string {
  return JSON.stringify([normalizeNode(chain.node), chain.shard]);
}

export function sameChain(a: ChainId, b: ChainId): boolean {
  return normalizeNode(a.node) === normalizeNode(b.node) && a.shard === b.shard;
}

/** Observations are only comparable within one chain identity. */
export function assertSameChain(a: ChainId, b: ChainId): void {
  if (!sameChain(a, b)) throw new Error(`chain identity mismatch: ${chainIdKey(a)} vs ${chainIdKey(b)}`);
}

/**
 * Merge an incoming observation into the current one. Rules:
 *  - confirmed beats optimistic;
 *  - within a class, higher block wins;
 *  - same block: deterministic blockHash tie-break (lexicographically larger);
 *  - lower blocks / optimistic replacements are ignored.
 */
export function mergeObservation<T>(
  existing: ChainObservation<T> | undefined,
  incoming: ChainObservation<T>,
): { observation: ChainObservation<T>; changed: boolean } {
  if (!existing) return { observation: incoming, changed: true };
  assertSameChain(existing.chain, incoming.chain);
  if (existing.confirmation === "confirmed" && incoming.confirmation === "optimistic") {
    return { observation: existing, changed: false };
  }
  if (existing.confirmation === "optimistic" && incoming.confirmation === "confirmed") {
    return { observation: incoming, changed: true };
  }
  if (incoming.blockNumber < existing.blockNumber) return { observation: existing, changed: false };
  if (incoming.blockNumber > existing.blockNumber) return { observation: incoming, changed: true };
  // Same block number: identical hash/value is a replay; different hash uses a
  // deterministic tie-break so peers converge regardless of arrival order.
  if ((incoming.blockHash ?? "") === (existing.blockHash ?? "")) {
    const sameValue = JSON.stringify(existing.value) === JSON.stringify(incoming.value);
    if (sameValue) return { observation: existing, changed: false };
  }
  const incomingHash = incoming.blockHash ?? "";
  const existingHash = existing.blockHash ?? "";
  if (incomingHash > existingHash) return { observation: incoming, changed: true };
  return { observation: existing, changed: false };
}

/** Local metadata is labelled separately and is not a chain observation. */
export function localAnnotation<T>(label: string, value: T, notedBy?: string): LocalAnnotation<T> {
  return { kind: "local-annotation", label, value, ...(notedBy === undefined ? {} : { notedBy }) };
}

export function isLocalAnnotation(value: unknown): value is LocalAnnotation {
  return !!value && typeof value === "object" && (value as { kind?: unknown }).kind === "local-annotation";
}

/** A chain value can only come from a chain observation, never an annotation. */
export function chainValueOf<T>(observation: ChainObservation<T> | undefined): T | undefined {
  return observation?.value;
}

// ---------------------------------------------------------------------------
// Read cursors
// ---------------------------------------------------------------------------

export interface CursorScope {
  node: string;
  shard: string;
  contract: string;
}

export function cursorKeyFor(scope: CursorScope, channel: string): string {
  return JSON.stringify([normalizeNode(scope.node), scope.shard, scope.contract, channel]);
}

export interface ParsedCursorKey extends CursorScope {
  channel: string;
}

export function parseCursorKey(key: string): ParsedCursorKey | null {
  try {
    const ar = JSON.parse(key);
    if (!Array.isArray(ar) || ar.length !== 4 || !ar.every((x) => typeof x === "string")) return null;
    return { node: ar[0], shard: ar[1], contract: ar[2], channel: ar[3] };
  } catch {
    return null;
  }
}

export interface CursorEntry {
  scope: CursorScope;
  channel: string;
  /** Last contiguous block/sequence position already consumed. */
  position: number;
}

export function cursorIdentity(entry: CursorEntry): string {
  return cursorKeyFor(entry.scope, entry.channel);
}

/**
 * Advance a cursor to an observed block/sequence position.
 * Gaps are refused: a cursor may move only to the next contiguous position
 * (or stay / replay an earlier one idempotently).
 */
export function advanceCursor(
  entry: CursorEntry,
  observation: { chain: ChainId; contract: string; blockNumber: number },
): { entry: CursorEntry; status: "advanced" | "replay" | "gap-refused" | "chain-mismatch" } {
  if (!sameChain(entry.scope, observation.chain) || entry.scope.contract !== observation.contract) {
    return { entry, status: "chain-mismatch" };
  }
  if (observation.blockNumber <= entry.position) return { entry, status: "replay" };
  if (observation.blockNumber !== entry.position + 1) return { entry, status: "gap-refused" };
  return { entry: { ...entry, position: observation.blockNumber }, status: "advanced" };
}

/** A cursor from one chain identity/scope cannot be applied to another. */
export function cursorApplies(key: string, scope: CursorScope, channel: string): boolean {
  return key === cursorKeyFor(scope, channel);
}

export interface CursorBook {
  entries: Record<string, number>;
}

export function emptyCursorBook(): CursorBook {
  return { entries: {} };
}

export function cursorBookGet(book: CursorBook, scope: CursorScope, channel: string): number | null {
  const key = cursorKeyFor(scope, channel);
  return Object.hasOwn(book.entries, key) ? book.entries[key] : null;
}

export function cursorBookSet(book: CursorBook, scope: CursorScope, channel: string, position: number): CursorBook {
  if (!Number.isSafeInteger(position) || position < 0) throw new Error("cursor position must be a non-negative integer");
  return { entries: { ...book.entries, [cursorKeyFor(scope, channel)]: position } };
}
