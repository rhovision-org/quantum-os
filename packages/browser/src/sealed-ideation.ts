import { digest, KEY_HEX, verifyRoomRecord, type RoomRecord } from "./room-signatures.js";

/** `anonymous` is present only when true. Such a round's ideas are signed with
 * a key made for that round alone and are sent only to the opener, so the room
 * cannot tell who wrote which idea. The opener's browser can. */
type Open = { kind: "open"; id: string; nonce: string; question: string; commitBy: number; revealBy: number; anonymous?: true };
type Commit = { kind: "commit"; id: string; hash: string };
type Withdraw = { kind: "withdraw"; id: string };
type Lock = { kind: "lock"; id: string; commits: RoomRecord<Commit>[] };
type Reveal = { kind: "reveal"; id: string; text: string; nonce: string };
type Close = { kind: "close"; id: string; reveals: RoomRecord<Reveal>[] };
export type IdeationEvent = Open | Commit | Withdraw | Lock | Reveal | Close;
type RecordOf<T> = RoomRecord<T>;

const ROUND_HEX = /^[0-9a-f]{24}$/;
const NONCE_HEX = /^[0-9a-f]{32}$/;
const MAX_ENTRIES = 64;
const MAX_ROUNDS = 16;
const MAX_ROUND_MS = 60 * 60 * 1000;
const MAX_TEXT_BYTES = 512;
const encoder = new TextEncoder();
const FIELD_COUNT = { open: 6, commit: 3, withdraw: 2, lock: 3, reveal: 4, close: 3 };
function fieldCountValid(data: IdeationEvent): boolean {
  const n = Object.keys(data).length;
  if (n === FIELD_COUNT[data.kind]) return !("anonymous" in data);
  return data.kind === "open" && n === FIELD_COUNT.open + 1 && data.anonymous === true;
}

export function isAnonymous(round: Round): boolean { return round.open.data.anonymous === true; }

export function validIdea(text: unknown): text is string {
  return typeof text === "string" && text.trim().length > 0 && encoder.encode(text).length <= MAX_TEXT_BYTES;
}

export function ideationScope(roomId: string): string {
  return digest(["quantum-os/sealed-ideation/1", roomId]);
}

export function roundId(scope: string, author: string, nonce: string): string {
  return digest(["quantum-os/ideation-round/1", scope, author, nonce]).slice(0, 24);
}

export function ideaCommitment(scope: string, id: string, author: string, nonce: string, text: string): string {
  return digest(["quantum-os/idea-commitment/1", scope, id, author, nonce, text]);
}

export interface Round {
  open: RecordOf<Open>;
  commits: Map<string, RecordOf<Commit>>;
  withdrawals: Map<string, RecordOf<Withdraw>>;
  reveals: Map<string, RecordOf<Reveal>>;
  lock?: RecordOf<Lock>;
  close?: RecordOf<Close>;
  conflict?: RecordOf<Lock | Close>;
}

export function roundPhase(round: Round, now: number): "commit" | "waiting" | "reveal" | "closed" | "expired" | "contested" {
  if (round.conflict) return "contested";
  if (round.close) return "closed";
  if (now >= round.open.data.revealBy) return "expired";
  if (round.lock) return "reveal";
  return now < round.open.data.commitBy ? "commit" : "waiting";
}

export function lockedCommit(round: Round, author: string): RecordOf<Commit> | undefined {
  return round.lock?.data.commits.find(c => c.author === author);
}

/** Snapshot membership is pinned by the opener. Each individual proof remains independently verifiable. */
export class SealedIdeation {
  readonly rounds = new Map<string, Round>();

  constructor(readonly scope: string) {}

  ingest(raw: unknown): boolean {
    if (!verifyRoomRecord<IdeationEvent>(this.scope, raw)) return false;
    const data = raw.data;
    if (!data || typeof data.id !== "string" || !ROUND_HEX.test(data.id)
      || !Object.hasOwn(FIELD_COUNT, data.kind) || !fieldCountValid(data)) return false;
    if (data.kind === "open") return this.open(raw as RecordOf<Open>);
    const round = this.rounds.get(data.id);
    if (!round || round.conflict) return false;

    switch (data.kind) {
      case "commit": {
        if (round.lock || round.withdrawals.has(raw.author) || round.commits.has(raw.author)
          || round.commits.size >= MAX_ENTRIES || !KEY_HEX.test(data.hash)) return false;
        round.commits.set(raw.author, raw as RecordOf<Commit>);
        return true;
      }
      case "withdraw": {
        if (round.close || (!round.commits.has(raw.author) && !lockedCommit(round, raw.author))
          || round.withdrawals.has(raw.author) || round.reveals.has(raw.author)
          || round.withdrawals.size >= MAX_ENTRIES) return false;
        round.withdrawals.set(raw.author, raw as RecordOf<Withdraw>);
        return true;
      }
      case "lock": {
        if (raw.author !== round.open.author || !this.commitsValid(data.id, data.commits)) return false;
        if (round.lock) return this.contest(round, round.lock, raw as RecordOf<Lock>);
        round.lock = raw as RecordOf<Lock>;
        return true;
      }
      case "reveal": {
        if (!round.lock || round.close || round.withdrawals.has(raw.author) || round.reveals.has(raw.author)
          || !this.revealValid(round, raw as RecordOf<Reveal>)) return false;
        round.reveals.set(raw.author, raw as RecordOf<Reveal>);
        return true;
      }
      case "close": {
        if (raw.author !== round.open.author || !round.lock || !Array.isArray(data.reveals)
          || data.reveals.length > MAX_ENTRIES || !data.reveals.every(r => this.revealValid(round, r))
          || new Set(data.reveals.map(r => r.author)).size !== data.reveals.length) return false;
        if (round.close) return this.contest(round, round.close, raw as RecordOf<Close>);
        round.close = raw as RecordOf<Close>;
        round.reveals = new Map(data.reveals.map(r => [r.author, r]));
        return true;
      }
    }
    return false;
  }

  private open(record: RecordOf<Open>): boolean {
    const { id, nonce, question, commitBy, revealBy } = record.data;
    if (!NONCE_HEX.test(nonce) || id !== roundId(this.scope, record.author, nonce) || !validIdea(question)
      || !Number.isSafeInteger(commitBy) || !Number.isSafeInteger(revealBy)
      || revealBy <= commitBy || revealBy - commitBy > MAX_ROUND_MS
      || revealBy > Date.now() + 2 * MAX_ROUND_MS + 60_000 || this.rounds.has(id)) return false;
    if (this.rounds.size >= MAX_ROUNDS) {
      const old = [...this.rounds].find(([, r]) => r.close || r.conflict || r.open.data.revealBy <= Date.now());
      if (!old) return false;
      this.rounds.delete(old[0]);
    }
    this.rounds.set(id, { open: record, commits: new Map(), withdrawals: new Map(), reveals: new Map() });
    return true;
  }

  private commitsValid(id: string, commits: RecordOf<Commit>[]): boolean {
    return Array.isArray(commits) && commits.length <= MAX_ENTRIES && commits.every(c =>
      verifyRoomRecord<Commit>(this.scope, c) && c.data?.kind === "commit" && Object.keys(c.data).length === 3
      && c.data.id === id && typeof c.data.hash === "string" && KEY_HEX.test(c.data.hash))
      && new Set(commits.map(c => c.author)).size === commits.length;
  }

  private revealValid(round: Round, reveal: RecordOf<Reveal>): boolean {
    if (!verifyRoomRecord<Reveal>(this.scope, reveal)) return false;
    const r = reveal.data;
    if (r?.kind !== "reveal" || Object.keys(r).length !== 4 || r.id !== round.open.data.id
      || typeof r.nonce !== "string" || !NONCE_HEX.test(r.nonce) || !validIdea(r.text)) return false;
    const commit = lockedCommit(round, reveal.author);
    return !!commit && commit.data.hash === ideaCommitment(this.scope, r.id, reveal.author, r.nonce, r.text);
  }

  private contest(round: Round, existing: RecordOf<Lock | Close>, record: RecordOf<Lock | Close>): boolean {
    if (record.signature === existing.signature) return false;
    round.conflict = record;
    return true;
  }

  /** Local persistence preserves the admitted evidence, including a commit
   * excluded from a lock after withdrawal. It is not a late wire admission. */
  *localRecords(): Iterable<RoomRecord<IdeationEvent>> {
    for (const r of this.rounds.values()) {
      yield r.open;
      yield* r.commits.values();
      if (r.lock) yield r.lock;
      yield* r.withdrawals.values();
      if (r.close) yield r.close;
      else yield* r.reveals.values();
      if (r.conflict) yield r.conflict;
    }
  }

  /** Emit public transferable proofs in dependency order for a join. An
   * anonymous round forwards only the opener's records: a peer handing over
   * a single commit or reveal would show the joiner whose it is. */
  *records(): Iterable<RoomRecord<IdeationEvent>> {
    for (const r of this.rounds.values()) {
      yield r.open;
      if (isAnonymous(r)) {
        if (r.lock) yield r.lock;
        if (r.close) yield r.close;
        if (r.conflict) yield r.conflict;
        continue;
      }
      if (r.lock) yield r.lock;
      else yield* r.commits.values();
      if (r.close) yield r.close;
      else {
        yield* r.withdrawals.values();
        yield* r.reveals.values();
      }
      if (r.conflict) yield r.conflict;
    }
  }
}
