// domains/polls.ts — pure poll-domain decisions (L-PURE, L-EVENT, L-CONVERGE).
//
// This module owns poll state transitions and has no storage, DOM, network,
// clock, or random dependencies. Timestamps and sequence numbers arrive in
// events; persistence and UI effects are declared intents applied by the
// owner/integration layer. Decisions clone the touched state and never mutate
// their inputs.

import type { CountedBy, Poll, PollMethod, PollOption, PollResult, } from "../../polls.js";
import { isCountedBy, optionId, sortedOptions, tally } from "../../polls.js";
import { MEMBERSHIP_RECEIPT } from "../../group-membership-core.mjs";
import type { Decision } from "../kernel.js";
import type { EffectIntent } from "../effects.js";
import type { RecordSpec } from "../persist/records.js";

export const POLL_RECORD_KIND = "qos.polls";
export const POLL_RECORD_VERSION = 1;
export const PENDING_LIMIT = 256;

export interface PendingBallot {
  peer: string;
  choices: string[];
  admission?: string;
  seq?: number;
}

export interface PollDomainState {
  polls: Record<string, Poll>;
  /** Options that arrived before their poll-open (causal reorder buffer). */
  pendingOptions: Record<string, PollOption[]>;
  /** Ballots that arrived before their poll-open (causal reorder buffer). */
  pendingBallots: Record<string, PendingBallot[]>;
}

export type PollEventSource = "local" | "remote" | "sync";

export interface PollOpenEvent {
  type: "open";
  source: PollEventSource;
  id: string;
  question: string;
  method: PollMethod;
  options: PollOption[];
  creator: string;
  creatorLabel: string;
  createdAt: number;
  hideUntilVoted?: boolean;
}

export interface PollOptionEvent {
  type: "option";
  source: PollEventSource;
  pollId: string;
  opt: PollOption;
}

export interface PollBallotEvent {
  type: "ballot";
  source: PollEventSource;
  pollId: string;
  peer: string;
  choices: string[];
  admission?: string;
  seq?: number;
}

export interface PollLockEvent {
  type: "lock";
  source: PollEventSource;
  pollId: string;
  actor: string;
}

export interface PollCloseEvent {
  type: "close";
  source: PollEventSource;
  pollId: string;
  actor: string;
  groupWeights?: Record<string, number>;
  countedBy?: CountedBy;
  /** Linked ballots frozen at closure (#484 step 10): voter `group:<id>` -> choices. */
  linkedBallots?: Record<string, string[]>;
  /** When the creator closed it, by their clock. */
  closedAt?: number;
}

export interface PollSyncEvent {
  type: "sync";
  source: "sync";
  raw: unknown;
  /** Group weights computed by the integration layer when a synced closure has none. */
  fallbackWeights?: Record<string, number>;
}

export interface PollRemoveEvent {
  type: "remove";
  source: PollEventSource;
  pollId: string;
}

export type PollEvent =
  | PollOpenEvent
  | PollOptionEvent
  | PollBallotEvent
  | PollLockEvent
  | PollCloseEvent
  | PollSyncEvent
  | PollRemoveEvent;

export type PollEffect =
  | EffectIntent<"broadcast", Record<string, unknown>>
  | EffectIntent<"card-added", { pollId: string }>
  | EffectIntent<"repaint", { pollId?: string }>
  | EffectIntent<"closed-message", { pollId: string }>;

export type PollDecision = Decision<PollDomainState, PollEffect>;

const PROTO_KEYS = new Set(["__proto__", "constructor", "prototype"]);

function isObject(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === "object" && !Array.isArray(value);
}

function compareStrings(a: string, b: string): number {
  return a < b ? -1 : a > b ? 0 : 1;
}

function sortedRecord<T>(record: Record<string, T>): Record<string, T> {
  const out: Record<string, T> = {};
  for (const key of Object.keys(record).sort(compareStrings)) out[key] = record[key];
  return out;
}

function clone<T>(value: T): T {
  return structuredClone(value);
}

export function emptyPollState(): PollDomainState {
  return { polls: {}, pendingOptions: {}, pendingBallots: {} };
}

export function cleanReceipt(value: unknown): string | undefined {
  return typeof value === "string" && MEMBERSHIP_RECEIPT.test(value) ? value : undefined;
}

export function normalizeChoices(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  return raw.map(String).filter((x) => x.length > 0);
}

export function coercePollOption(raw: unknown): PollOption | null {
  if (!isObject(raw)) return null;
  const text = String(raw.text ?? "").trim();
  if (!text) return null;
  const id = String(raw.id ?? optionId(text));
  if (!id) return null;
  const at = typeof raw.at === "number" && Number.isFinite(raw.at) ? raw.at : 0;
  return { id, text, by: String(raw.by ?? "?"), at };
}

export function sanitizeGroupWeights(value: unknown): Record<string, number> | undefined {
  if (!isObject(value)) return undefined;
  const out: Record<string, number> = {};
  for (const key of Object.keys(value).sort(compareStrings)) {
    const weight = value[key];
    if (typeof weight === "number" && Number.isFinite(weight) && weight >= 0) out[key] = weight;
  }
  return Object.keys(out).length > 0 ? out : {};
}

function normalizeMethod(value: unknown): PollMethod {
  return value === "ranked" ? "ranked" : "approval";
}

function clonePoll(poll: Poll): Poll {
  const copy = clone(poll);
  copy.ballots = sortedRecord(copy.ballots);
  if (copy.ballotAdmissions) copy.ballotAdmissions = sortedRecord(copy.ballotAdmissions);
  if (copy.ballotSeqs) copy.ballotSeqs = sortedRecord(copy.ballotSeqs);
  if (copy.groupWeights) copy.groupWeights = sortedRecord(copy.groupWeights);
  return copy;
}

function canonicalOption(a: PollOption, b: PollOption): PollOption {
  // Same content id: choose deterministic at/text/by independent of arrival order.
  const at = Math.min(a.at, b.at);
  const text = compareStrings(a.text, b.text) <= 0 ? a.text : b.text;
  const by = a.text === b.text
    ? (compareStrings(a.by, b.by) <= 0 ? a.by : b.by)
    : (text === a.text ? a.by : b.by);
  return { id: a.id, text, by, at };
}

function optionsEqual(a: PollOption, b: PollOption): boolean {
  return a.id === b.id && a.text === b.text && a.by === b.by && a.at === b.at;
}

function sortPollOptions(options: PollOption[]): PollOption[] {
  return [...options].sort((a, b) => (a.at - b.at) || compareStrings(a.id, b.id));
}

/** Deterministic option merge: dedupe by content id; canonical earliest add-time. */
export function mergeOption(poll: Poll, opt: PollOption): { poll: Poll; changed: boolean } {
  const existingIndex = poll.options.findIndex((o) => o.id === opt.id);
  if (existingIndex < 0) {
    const next = clonePoll(poll);
    next.options = sortPollOptions([...next.options, { ...opt }]);
    return { poll: next, changed: true };
  }
  const existing = poll.options[existingIndex];
  const merged = canonicalOption(existing, opt);
  if (optionsEqual(existing, merged)) return { poll, changed: false };
  const next = clonePoll(poll);
  const options = [...next.options];
  options[existingIndex] = merged;
  next.options = sortPollOptions(options);
  return { poll: next, changed: true };
}

function sameChoices(a: readonly string[], b: readonly string[]): boolean {
  return a.length === b.length && a.every((x, i) => x === b[i]);
}

function applyBallot(
  poll: Poll,
  peer: string,
  choicesIn: string[],
  admission?: string,
  seq?: number,
  allowClosed = false,
): { poll: Poll; changed: boolean; reason?: string } {
  if (PROTO_KEYS.has(peer)) return { poll, changed: false, reason: "invalid peer key" };
  if (poll.status !== "open" && !allowClosed) return { poll, changed: false, reason: "poll closed" };

  const existingSeq = poll.ballotSeqs?.[peer];
  if (seq !== undefined && existingSeq !== undefined) {
    if (seq < existingSeq) return { poll, changed: false, reason: "stale ballot" };
    if (seq === existingSeq) {
      const oldChoices = poll.ballots[peer] ?? [];
      const oldAdmission = poll.ballotAdmissions?.[peer];
      if (sameChoices(oldChoices, choicesIn) && oldAdmission === admission) {
        return { poll, changed: false, reason: "duplicate ballot" };
      }
      return { poll, changed: false, reason: "conflicting ballot at same sequence" };
    }
  }

  const choices = [...choicesIn];
  const oldChoices = poll.ballots[peer];
  const oldAdmission = poll.ballotAdmissions?.[peer];
  const seqChanges = seq !== undefined && existingSeq !== seq;
  if (oldChoices && sameChoices(oldChoices, choices) && oldAdmission === admission && !seqChanges) {
    return { poll, changed: false, reason: "duplicate ballot" };
  }

  const next = clonePoll(poll);
  next.ballots = sortedRecord({ ...next.ballots, [peer]: choices });
  const admissions = { ...(next.ballotAdmissions ?? {}) };
  if (admission) admissions[peer] = admission;
  else delete admissions[peer];
  if (Object.keys(admissions).length > 0) next.ballotAdmissions = sortedRecord(admissions);
  else delete next.ballotAdmissions;
  if (seq !== undefined) {
    next.ballotSeqs = sortedRecord({ ...(next.ballotSeqs ?? {}), [peer]: seq });
  }
  return { poll: next, changed: true };
}

function flushPendingForPoll(state: PollDomainState, poll: Poll): {
  poll: Poll;
  pendingOptions: Record<string, PollOption[]>;
  pendingBallots: Record<string, PendingBallot[]>;
} {
  let next = poll;
  const pendingOptions = { ...state.pendingOptions };
  const pendingBallots = { ...state.pendingBallots };

  const options = pendingOptions[poll.id];
  delete pendingOptions[poll.id];
  if (options) {
    const sorted = [...options].sort((a, b) => (a.at - b.at) || compareStrings(a.id, b.id));
    for (const opt of sorted) next = mergeOption(next, opt).poll;
  }

  const ballots = pendingBallots[poll.id];
  delete pendingBallots[poll.id];
  if (ballots) {
    // One best pending ballot per peer; order across peers cannot matter.
    const byPeer = new Map<string, PendingBallot>();
    for (const b of ballots) {
      const prev = byPeer.get(b.peer);
      if (!prev || comparePendingBallot(b, prev) > 0) byPeer.set(b.peer, b);
    }
    for (const peer of [...byPeer.keys()].sort(compareStrings)) {
      const b = byPeer.get(peer)!;
      const applied = applyBallot(next, peer, b.choices, b.admission, b.seq);
      if (applied.changed || applied.reason === undefined) next = applied.poll;
    }
  }
  return { poll: next, pendingOptions, pendingBallots };
}

function pendingBallotKey(b: PendingBallot): string {
  return JSON.stringify([b.choices, b.admission ?? ""]);
}

function comparePendingBallot(a: PendingBallot, b: PendingBallot): number {
  const as = a.seq ?? -1;
  const bs = b.seq ?? -1;
  if (as !== bs) return as - bs;
  return compareStrings(pendingBallotKey(a), pendingBallotKey(b));
}

function insertPendingBallot(
  pending: Record<string, PendingBallot[]>,
  pollId: string,
  incoming: PendingBallot,
): { pending: Record<string, PendingBallot[]>; changed: boolean } {
  const list = [...(pending[pollId] ?? [])];
  const samePeer = list.filter((b) => b.peer === incoming.peer);
  const bestExisting = samePeer.reduce<PendingBallot | undefined>(
    (best, b) => (!best || comparePendingBallot(b, best) > 0 ? b : best), undefined);
  if (bestExisting && comparePendingBallot(incoming, bestExisting) <= 0) {
    return { pending, changed: false };
  }
  const kept = list.filter((b) => b.peer !== incoming.peer);
  kept.push({ ...incoming, choices: [...incoming.choices] });
  // Declared overflow policy: keep the PENDING_LIMIT highest-ordered entries.
  kept.sort((a, b) => comparePendingBallot(a, b));
  const bounded = kept.length > PENDING_LIMIT ? kept.slice(kept.length - PENDING_LIMIT) : kept;
  return { pending: { ...pending, [pollId]: bounded }, changed: true };
}

function insertPendingOption(
  pending: Record<string, PollOption[]>,
  pollId: string,
  opt: PollOption,
): { pending: Record<string, PollOption[]>; changed: boolean } {
  const list = pending[pollId] ?? [];
  const existingIndex = list.findIndex((o) => o.id === opt.id);
  let nextList: PollOption[];
  let changed = false;
  if (existingIndex < 0) {
    nextList = [...list, { ...opt }];
    changed = true;
  } else {
    const merged = canonicalOption(list[existingIndex], opt);
    nextList = [...list];
    nextList[existingIndex] = merged;
    changed = !optionsEqual(list[existingIndex], merged);
  }
  if (!changed && list.length <= PENDING_LIMIT) return { pending, changed: false };
  nextList.sort((a, b) => (a.at - b.at) || compareStrings(a.id, b.id));
  // Declared overflow policy: keep the PENDING_LIMIT earliest entries.
  if (nextList.length > PENDING_LIMIT) nextList = nextList.slice(0, PENDING_LIMIT);
  return { pending: { ...pending, [pollId]: nextList }, changed };
}

function clampOptions(options: unknown): PollOption[] {
  if (!Array.isArray(options)) return [];
  let poll: Poll = {
    id: "", question: "", options: [], method: "approval",
    creator: "", creatorLabel: "", createdAt: 0, status: "open", ballots: {},
  };
  for (const raw of options) {
    const opt = coercePollOption(raw);
    if (opt) poll = mergeOption(poll, opt).poll;
  }
  return poll.options;
}

function openEvent(state: PollDomainState, event: PollOpenEvent): PollDecision {
  const id = typeof event.id === "string" ? event.id : "";
  if (!id) return { state, changed: false, reason: "poll id required" };
  if (Object.hasOwn(state.polls, id)) return { state, changed: false, reason: "duplicate poll" };

  const options = clampOptions(event.options);
  const poll: Poll = {
    id,
    question: String(event.question ?? ""),
    options,
    method: normalizeMethod(event.method),
    creator: String(event.creator ?? ""),
    creatorLabel: String(event.creatorLabel ?? "?"),
    createdAt: typeof event.createdAt === "number" && Number.isFinite(event.createdAt) ? event.createdAt : 0,
    status: "open",
    ...(event.hideUntilVoted === true ? { hideUntilVoted: true as const } : {}),
    ballots: {},
  };
  const flushed = flushPendingForPoll(state, poll);
  const nextState: PollDomainState = {
    polls: sortedRecord({ ...state.polls, [id]: flushed.poll }),
    pendingOptions: flushed.pendingOptions,
    pendingBallots: flushed.pendingBallots,
  };
  const effects: PollEffect[] = [];
  if (event.source === "local") {
    effects.push({
      kind: "broadcast",
      payload: {
        kind: "poll-open", id, question: flushed.poll.question, method: flushed.poll.method,
        options: flushed.poll.options,
        creator: flushed.poll.creator, creatorLabel: flushed.poll.creatorLabel,
        createdAt: flushed.poll.createdAt,
        ...(flushed.poll.hideUntilVoted ? { hideUntilVoted: true } : {}),
      },
    });
  }
  effects.push({ kind: "card-added", payload: { pollId: id } });
  effects.push({ kind: "repaint", payload: { pollId: id } });
  return { state: nextState, changed: true, effects, outcome: { status: "added", pollId: id } };
}

function optionEvent(state: PollDomainState, event: PollOptionEvent): PollDecision {
  const pollId = String(event.pollId ?? "");
  const opt = coercePollOption(event.opt);
  if (!pollId || !opt) return { state, changed: false, reason: "invalid poll option" };
  const poll = state.polls[pollId];
  if (!poll) {
    const buffered = insertPendingOption(state.pendingOptions, pollId, opt);
    if (!buffered.changed) return { state, changed: false, reason: "duplicate pending option" };
    return {
      state: { ...state, pendingOptions: buffered.pending },
      changed: true,
      effects: [],
      outcome: { buffered: true, pollId },
    };
  }
  if (poll.status !== "open" || poll.nominationsLocked) {
    return { state, changed: false, reason: "nominations closed" };
  }
  const merged = mergeOption(poll, opt);
  if (!merged.changed) return { state, changed: false, reason: "duplicate option" };
  const effects: PollEffect[] = [];
  if (event.source === "local") {
    effects.push({
      kind: "broadcast",
      payload: { kind: "poll-option", pollId, id: opt.id, text: opt.text, by: opt.by, at: opt.at },
    });
  }
  effects.push({ kind: "repaint", payload: { pollId } });
  return {
    state: { ...state, polls: sortedRecord({ ...state.polls, [pollId]: merged.poll }) },
    changed: true,
    effects,
  };
}

function ballotEvent(state: PollDomainState, event: PollBallotEvent): PollDecision {
  const pollId = String(event.pollId ?? "");
  const peer = String(event.peer ?? "");
  if (!pollId || !peer) return { state, changed: false, reason: "invalid ballot" };
  const choices = normalizeChoices(event.choices);
  const admission = cleanReceipt(event.admission);
  const seq = typeof event.seq === "number" && Number.isFinite(event.seq) ? event.seq : undefined;
  const poll = state.polls[pollId];
  if (!poll) {
    const pending = { peer, choices, ...(admission ? { admission } : {}), ...(seq === undefined ? {} : { seq }) };
    const buffered = insertPendingBallot(state.pendingBallots, pollId, pending);
    if (!buffered.changed) return { state, changed: false, reason: "duplicate pending ballot" };
    return {
      state: { ...state, pendingBallots: buffered.pending },
      changed: true,
      effects: [],
      outcome: { buffered: true, pollId },
    };
  }
  const applied = applyBallot(poll, peer, choices, admission, seq);
  if (!applied.changed) return { state, changed: false, reason: applied.reason };
  const effects: PollEffect[] = [];
  if (event.source === "local") {
    effects.push({
      kind: "broadcast",
      payload: {
        kind: "poll-ballot", pollId, choices,
        ...(admission ? { admission } : {}),
      },
    });
  }
  effects.push({ kind: "repaint", payload: { pollId } });
  return {
    state: { ...state, polls: sortedRecord({ ...state.polls, [pollId]: applied.poll }) },
    changed: true,
    effects,
  };
}

function lockEvent(state: PollDomainState, event: PollLockEvent): PollDecision {
  const pollId = String(event.pollId ?? "");
  const poll = state.polls[pollId];
  if (!poll) return { state, changed: false, reason: "poll not found" };
  if (event.actor !== poll.creator) return { state, changed: false, reason: "only creator can lock" };
  if (poll.nominationsLocked) return { state, changed: false, reason: "already locked" };
  const next = clonePoll(poll);
  next.nominationsLocked = true;
  const effects: PollEffect[] = [];
  if (event.source === "local") effects.push({ kind: "broadcast", payload: { kind: "poll-lock", pollId } });
  effects.push({ kind: "repaint", payload: { pollId } });
  return {
    state: { ...state, polls: sortedRecord({ ...state.polls, [pollId]: next }) },
    changed: true,
    effects,
  };
}

const cleanTime = (v: unknown): number | undefined => (Number.isSafeInteger(v) && (v as number) > 0 ? v as number : undefined);

/** Only `group:` voters a peer can't be, only this poll's options, never replacing a ballot. */
function cleanLinkedBallots(raw: unknown, poll: Poll): Record<string, string[]> {
  if (!isObject(raw)) return {};
  const ids = new Set(poll.options.map((o) => o.id));
  const out: Record<string, string[]> = {};
  for (const [voter, choices] of Object.entries(raw).slice(0, 20)) {
    if (!voter.startsWith("group:") || voter.length > 200 || poll.ballots[voter] || !Array.isArray(choices)) continue;
    const c = [...new Set(choices.filter((x): x is string => typeof x === "string" && ids.has(x)))];
    if (c.length) out[voter] = c;
  }
  return out;
}

function closeEvent(state: PollDomainState, event: PollCloseEvent): PollDecision {
  const pollId = String(event.pollId ?? "");
  const poll = state.polls[pollId];
  if (!poll) return { state, changed: false, reason: "poll not found" };
  if (poll.status === "closed") return { state, changed: false, reason: "already closed" };
  if (event.actor !== poll.creator) return { state, changed: false, reason: "only creator can close" };
  const weights = sanitizeGroupWeights(event.groupWeights);
  const next = clonePoll(poll);
  next.status = "closed";
  if (weights !== undefined) next.groupWeights = weights;
  if (weights !== undefined && isCountedBy(event.countedBy)) next.countedBy = event.countedBy;
  const linked = weights !== undefined ? cleanLinkedBallots(event.linkedBallots, next) : {};
  if (Object.keys(linked).length) next.ballots = sortedRecord({ ...next.ballots, ...linked });
  const closedAt = cleanTime(event.closedAt);
  if (closedAt) next.closedAt = closedAt;
  next.result = tally(next, next.groupWeights);
  const effects: PollEffect[] = [];
  if (event.source === "local") {
    effects.push({
      kind: "broadcast",
      payload: { kind: "poll-close", pollId, ...(weights !== undefined ? { groupWeights: weights } : {}),
        ...(Object.keys(linked).length ? { linkedBallots: linked } : {}),
        ...(next.countedBy ? { countedBy: next.countedBy } : {}), ...(closedAt ? { closedAt } : {}) },
    });
  }
  effects.push({ kind: "repaint", payload: { pollId } });
  effects.push({ kind: "closed-message", payload: { pollId } });
  return {
    state: { ...state, polls: sortedRecord({ ...state.polls, [pollId]: next }) },
    changed: true,
    effects,
  };
}

function removeEvent(state: PollDomainState, event: PollRemoveEvent): PollDecision {
  const pollId = String(event.pollId ?? "");
  if (!Object.hasOwn(state.polls, pollId)) return { state, changed: false, reason: "poll not found" };
  const polls = { ...state.polls };
  delete polls[pollId];
  const pendingOptions = { ...state.pendingOptions };
  delete pendingOptions[pollId];
  const pendingBallots = { ...state.pendingBallots };
  delete pendingBallots[pollId];
  return {
    state: { polls: sortedRecord(polls), pendingOptions, pendingBallots },
    changed: true,
    effects: [{ kind: "repaint", payload: {} }],
    outcome: { removed: true, pollId },
  };
}

function syncEvent(state: PollDomainState, event: PollSyncEvent): PollDecision {
  const raw = event.raw;
  if (!isObject(raw)) return { state, changed: false, reason: "invalid synced poll" };
  const id = String(raw.id ?? "");
  if (!id) return { state, changed: false, reason: "synced poll has no id" };

  const inOpts = Array.isArray(raw.options)
    ? (raw.options as unknown[]).map(coercePollOption).filter((o): o is PollOption => o !== null)
    : [];
  const inBallots: Record<string, string[]> = {};
  if (isObject(raw.ballots)) {
    for (const [peer, choices] of Object.entries(raw.ballots)) {
      if (PROTO_KEYS.has(peer)) continue;
      inBallots[peer] = normalizeChoices(choices);
    }
  }
  const admissions: Record<string, string> = {};
  if (isObject(raw.ballotAdmissions)) {
    for (const [peer, value] of Object.entries(raw.ballotAdmissions)) {
      if (PROTO_KEYS.has(peer)) continue;
      const receipt = cleanReceipt(value);
      if (receipt) admissions[peer] = receipt;
    }
  }
  const seqs: Record<string, number> = {};
  if (isObject(raw.ballotSeqs)) {
    for (const [peer, value] of Object.entries(raw.ballotSeqs)) {
      if (!PROTO_KEYS.has(peer) && typeof value === "number" && Number.isFinite(value)) seqs[peer] = value;
    }
  }
  const inClosed = raw.status === "closed";
  const weights = inClosed ? sanitizeGroupWeights(raw.groupWeights) : undefined;
  const closedAt = inClosed ? cleanTime(raw.closedAt) : undefined;
  const countedBy = inClosed && weights !== undefined && isCountedBy(raw.countedBy) ? raw.countedBy : undefined;

  const existing = state.polls[id];
  if (!existing) {
    let poll: Poll = {
      id,
      question: String(raw.question ?? ""),
      options: [],
      method: normalizeMethod(raw.method),
      creator: String(raw.creator ?? ""),
      creatorLabel: String(raw.creatorLabel ?? "?"),
      createdAt: typeof raw.createdAt === "number" && Number.isFinite(raw.createdAt) ? raw.createdAt : 0,
      status: "open",
      nominationsLocked: raw.nominationsLocked === true,
      ...(raw.hideUntilVoted === true ? { hideUntilVoted: true as const } : {}),
      // Each ballot brings its own admission and sequence below. Filling them in
      // here made every sequenced ballot look like a conflict, and dropped it.
      ballots: {},
      ...(inClosed && weights !== undefined ? { groupWeights: weights } : {}),
      ...(countedBy ? { countedBy } : {}),
      ...(closedAt ? { closedAt } : {}),
    };
    for (const opt of inOpts) poll = mergeOption(poll, opt).poll;
    for (const peer of Object.keys(inBallots).sort(compareStrings)) {
      const applied = applyBallot(poll, peer, inBallots[peer], admissions[peer], seqs[peer]);
      if (applied.changed) poll = applied.poll;
    }
    const flushed = flushPendingForPoll(state, poll);
    poll = flushed.poll;
    if (inClosed) {
      poll = clonePoll(poll);
      poll.status = "closed";
      const resolved = weights ?? event.fallbackWeights;
      if (resolved !== undefined) poll.groupWeights = sortedRecord(resolved);
      poll.result = tally(poll, poll.groupWeights);
    }
    const effects: PollEffect[] = [
      { kind: "card-added", payload: { pollId: id } },
      { kind: "repaint", payload: { pollId: id } },
    ];
    if (inClosed) effects.push({ kind: "closed-message", payload: { pollId: id } });
    return {
      state: {
        polls: sortedRecord({ ...state.polls, [id]: poll }),
        pendingOptions: flushed.pendingOptions,
        pendingBallots: flushed.pendingBallots,
      },
      changed: true,
      effects,
      outcome: { status: "added", pollId: id },
    };
  }

  let next = existing;
  let changed = false;
  for (const opt of inOpts) {
    const merged = mergeOption(next, opt);
    if (merged.changed) { next = merged.poll; changed = true; }
  }
  for (const peer of Object.keys(inBallots).sort(compareStrings)) {
    if (Object.hasOwn(next.ballots, peer)) continue;
    // Sync adopts a missing peer's ballot as a stored fact; a closed poll stays
    // closed (its frozen result is not recomputed here).
    const applied = applyBallot(next, peer, inBallots[peer], admissions[peer], seqs[peer], true);
    if (applied.changed) { next = applied.poll; changed = true; }
  }
  if (raw.nominationsLocked === true && !next.nominationsLocked) {
    next = clonePoll(next);
    next.nominationsLocked = true;
    changed = true;
  }
  if (inClosed && next.status !== "closed") {
    next = clonePoll(next);
    next.status = "closed";
    const resolved = weights ?? event.fallbackWeights;
    if (resolved !== undefined) next.groupWeights = sortedRecord(resolved);
    if (countedBy) next.countedBy = countedBy;
    if (closedAt) next.closedAt = closedAt;
    next.result = tally(next, next.groupWeights);
    changed = true;
  }
  if (!changed) return { state, changed: false, reason: "no change", outcome: { status: "none", pollId: id } };
  const effects: PollEffect[] = [{ kind: "repaint", payload: { pollId: id } }];
  if (inClosed && existing.status !== "closed") {
    effects.push({ kind: "closed-message", payload: { pollId: id } });
  }
  return {
    state: { ...state, polls: sortedRecord({ ...state.polls, [id]: next }) },
    changed: true,
    effects,
    outcome: { status: "updated", pollId: id },
  };
}

export function decidePoll(state: PollDomainState, event: PollEvent): PollDecision {
  switch (event.type) {
    case "open": return openEvent(state, event);
    case "option": return optionEvent(state, event);
    case "ballot": return ballotEvent(state, event);
    case "lock": return lockEvent(state, event);
    case "close": return closeEvent(state, event);
    case "sync": return syncEvent(state, event);
    case "remove": return removeEvent(state, event);
    default: return { state, changed: false, reason: "unknown poll event" };
  }
}

// ---------------------------------------------------------------------------
// Persistence schema and migration from the legacy plain map
// ---------------------------------------------------------------------------

function isPollOptionShape(raw: unknown): raw is PollOption {
  if (!isObject(raw)) return false;
  return typeof raw.id === "string"
    && typeof raw.text === "string"
    && typeof raw.by === "string"
    && typeof raw.at === "number" && Number.isFinite(raw.at);
}

function isPollShape(raw: unknown): raw is Poll {
  if (!isObject(raw)) return false;
  if (typeof raw.id !== "string" || typeof raw.question !== "string") return false;
  if (raw.method !== "approval" && raw.method !== "ranked") return false;
  if (typeof raw.creator !== "string" || typeof raw.creatorLabel !== "string") return false;
  if (typeof raw.createdAt !== "number" || !Number.isFinite(raw.createdAt)) return false;
  if (raw.status !== "open" && raw.status !== "closed") return false;
  if (!Array.isArray(raw.options) || !raw.options.every(isPollOptionShape)) return false;
  if (!isObject(raw.ballots)) return false;
  for (const value of Object.values(raw.ballots)) {
    if (!Array.isArray(value) || !value.every((x) => typeof x === "string")) return false;
  }
  if (raw.ballotAdmissions !== undefined) {
    if (!isObject(raw.ballotAdmissions)) return false;
    for (const value of Object.values(raw.ballotAdmissions)) if (typeof value !== "string") return false;
  }
  if (raw.ballotSeqs !== undefined) {
    if (!isObject(raw.ballotSeqs)) return false;
    for (const value of Object.values(raw.ballotSeqs)) if (typeof value !== "number" || !Number.isFinite(value)) return false;
  }
  if (raw.groupWeights !== undefined) {
    if (!isObject(raw.groupWeights)) return false;
    for (const value of Object.values(raw.groupWeights)) if (typeof value !== "number" || !Number.isFinite(value)) return false;
  }
  if (raw.closedAt !== undefined && cleanTime(raw.closedAt) === undefined) return false;
  if (raw.nominationsLocked !== undefined && typeof raw.nominationsLocked !== "boolean") return false;
  if (raw.hideUntilVoted !== undefined && raw.hideUntilVoted !== true) return false;
  if (raw.result !== undefined && typeof raw.result !== "object") return false;
  return true;
}

function isPendingBallotShape(raw: unknown): raw is PendingBallot {
  if (!isObject(raw)) return false;
  return typeof raw.peer === "string"
    && Array.isArray(raw.choices) && raw.choices.every((x) => typeof x === "string")
    && (raw.admission === undefined || typeof raw.admission === "string")
    && (raw.seq === undefined || (typeof raw.seq === "number" && Number.isFinite(raw.seq)));
}

export function isPollDomainState(raw: unknown): raw is PollDomainState {
  if (!isObject(raw)) return false;
  if (!isObject(raw.polls) || !isObject(raw.pendingOptions) || !isObject(raw.pendingBallots)) return false;
  for (const [id, poll] of Object.entries(raw.polls)) {
    if (!isPollShape(poll) || poll.id !== id) return false;
  }
  for (const value of Object.values(raw.pendingOptions)) {
    if (!Array.isArray(value) || !value.every(isPollOptionShape)) return false;
  }
  for (const value of Object.values(raw.pendingBallots)) {
    if (!Array.isArray(value) || !value.every(isPendingBallotShape)) return false;
  }
  return true;
}

function pollFromStored(key: string, raw: unknown): Poll | null {
  if (!isObject(raw)) return null;
  const id = String(raw.id ?? key);
  if (!id) return null;
  let poll: Poll = {
    id,
    question: String(raw.question ?? ""),
    options: [],
    method: normalizeMethod(raw.method),
    creator: String(raw.creator ?? ""),
    creatorLabel: String(raw.creatorLabel ?? "?"),
    createdAt: typeof raw.createdAt === "number" && Number.isFinite(raw.createdAt) ? raw.createdAt : 0,
    status: raw.status === "closed" ? "closed" : "open",
    nominationsLocked: raw.nominationsLocked === true,
    ...(raw.hideUntilVoted === true ? { hideUntilVoted: true as const } : {}),
    ballots: {},
  };
  if (Array.isArray(raw.options)) {
    for (const optRaw of raw.options) {
      const opt = coercePollOption(optRaw);
      if (opt) poll = mergeOption(poll, opt).poll;
    }
  }
  if (isObject(raw.ballots)) {
    const ballots: Record<string, string[]> = {};
    for (const peer of Object.keys(raw.ballots).sort(compareStrings)) {
      if (PROTO_KEYS.has(peer)) continue;
      ballots[peer] = normalizeChoices(raw.ballots[peer]);
    }
    poll.ballots = ballots;
  }
  if (isObject(raw.ballotAdmissions)) {
    const admissions: Record<string, string> = {};
    for (const peer of Object.keys(raw.ballotAdmissions).sort(compareStrings)) {
      if (PROTO_KEYS.has(peer)) continue;
      const receipt = cleanReceipt(raw.ballotAdmissions[peer]);
      if (receipt) admissions[peer] = receipt;
    }
    if (Object.keys(admissions).length > 0) poll.ballotAdmissions = admissions;
  }
  if (isObject(raw.ballotSeqs)) {
    const seqs: Record<string, number> = {};
    for (const peer of Object.keys(raw.ballotSeqs).sort(compareStrings)) {
      if (PROTO_KEYS.has(peer)) continue;
      const value = raw.ballotSeqs[peer];
      if (typeof value === "number" && Number.isFinite(value)) seqs[peer] = value;
    }
    if (Object.keys(seqs).length > 0) poll.ballotSeqs = seqs;
  }
  if (isObject(raw.groupWeights)) {
    poll.groupWeights = sanitizeGroupWeights(raw.groupWeights);
  }
  const closedAt = poll.status === "closed" ? cleanTime(raw.closedAt) : undefined;
  if (closedAt) poll.closedAt = closedAt;
  if (poll.status === "closed") poll.result = tally(poll, poll.groupWeights);
  return poll;
}

/** Version 0 (legacy plain `Record<id, Poll>`) -> current domain state. */
export function migrateLegacyPollState(raw: unknown): PollDomainState {
  if (!isObject(raw)) throw new Error("legacy poll record is not an object");
  if (isPollDomainState(raw)) return raw;
  const polls: Record<string, Poll> = {};
  for (const key of Object.keys(raw).sort(compareStrings)) {
    const poll = pollFromStored(key, raw[key]);
    if (!poll) throw new Error(`legacy poll ${key} is malformed`);
    polls[key] = poll;
  }
  return { polls, pendingOptions: {}, pendingBallots: {} };
}

export function pollRecordSpec(roomId: string, options: { key?: string; now?: () => number } = {}): RecordSpec<PollDomainState> {
  return {
    kind: POLL_RECORD_KIND,
    key: options.key ?? `qos-polls-${roomId}`,
    version: POLL_RECORD_VERSION,
    atomicUnit: "polls: poll definitions, options, ballots, results and reorder buffers for one room",
    migrations: { 0: migrateLegacyPollState },
    validate: isPollDomainState,
    now: options.now,
  };
}

/** Deterministic display order used by projections (newest first, id tie-break). */
export function pollListOrder(polls: Iterable<Poll>): Poll[] {
  return [...polls].sort((a, b) => (b.createdAt - a.createdAt) || compareStrings(a.id, b.id));
}

export function pollOptionsOrder(poll: Poll): PollOption[] {
  return sortedOptions(poll).slice();
}

export type { PollResult };
