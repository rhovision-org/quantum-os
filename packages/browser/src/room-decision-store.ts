// room-decision-store.ts — the signed decision records one room holds (#484
// step 7). Records are self-checking, so it takes them from any peer; which
// question belongs to a poll is decided when it is read, by the asker's key.
import type { Group } from "./gov.js";
import type { Poll } from "./polls.js";
import type { RoomRecord } from "./room-signatures.js";
import { byAdmin, decisionScope, isBallot, isClose, isLink, isQuestion, latestBallots, signBallot, signClose, signLink, signQuestion,
  verifyDecision, type BallotData, type CloseData, type DecisionBundle, type DecisionReport, type LinkData, type LinkedEvidence, type QuestionData } from "./room-decision.js";

type AnyRecord = RoomRecord<QuestionData | BallotData | CloseData | LinkData>;
export interface DecisionEntry {
  question: RoomRecord<QuestionData>;
  ballots: Map<string, RoomRecord<BallotData>>;
  closes: Map<string, RoomRecord<CloseData>>;
}
const MAX_QUESTIONS = 200, MAX_BALLOTS = 1000, MAX_PER_VOTER = 4, MAX_CLOSES = 4, MAX_LINKS = 500, MAX_PER_SIDE = 2;
/** Room for about 60 ballots, well under the relay's 256 KB frame cap. */
const BATCH_CHARS = 60_000;
/** The other groups in the room, and whether one shows this reader the votes on a poll of its own. */
export interface OtherGroups { get(id: string): Group | undefined; shows(id: string, poll: string): boolean }
const NO_GROUPS: OtherGroups = { get: () => undefined, shows: () => true };

export class RoomDecisions {
  private readonly scope: string;
  private readonly key: string;
  private readonly entries = new Map<string, DecisionEntry>();
  private readonly links = new Map<string, RoomRecord<LinkData>>();
  /** False when this browser refused to store the records: they last until the page closes. */
  saved = true;

  constructor(private readonly room: string, private readonly storage: Pick<Storage, "getItem" | "setItem">) {
    this.scope = decisionScope(room);
    this.key = "qos-room-decisions-" + this.scope.split(":")[1];
    try {
      const raw: unknown = JSON.parse(storage.getItem(this.key) ?? "[]");
      if (Array.isArray(raw)) for (const r of raw) this.ingest(r);
    } catch { /* keep whichever records checked */ }
  }

  /** The poll a record is about, before it is checked. */
  static pollOf(record: unknown): string {
    const poll = (record as RoomRecord<{ poll?: unknown }> | null)?.data?.poll;
    return typeof poll === "string" ? poll : "";
  }

  receive(records: unknown[]): Set<string> {
    const changed = new Set<string>();
    for (const r of records) if (this.ingest(r)) changed.add(RoomDecisions.pollOf(r));
    if (changed.size) this.save();
    return changed;
  }

  /** The signed question behind a poll: the asker's when their key is known, else the only one there is. */
  entryFor(poll: Poll, group: Group): DecisionEntry | undefined {
    const all = [...this.entries.values()].filter((e) => e.question.data.poll === poll.id && e.question.data.group === group.id);
    const asker = group.members[poll.creator]?.roomKey;
    return asker ? all.find((e) => e.question.author === asker) : all.length === 1 ? all[0] : undefined;
  }

  /** `answers` is the signed question another group asked, when this vote answers it. */
  ask(seed: Uint8Array, group: Group, poll: Poll, answers?: string): AnyRecord | null {
    return this.keep(signQuestion(this.room, seed, group, poll, answers));
  }

  /** This group's side of a connection, or its end, when an admin's seat can sign it. */
  link(seed: Uint8Array, group: Group, to: string, on: boolean, at: number): AnyRecord | null {
    return this.keep(signLink(this.room, seed, group, to, on, at));
  }

  /** Groups that hold a signed decision answering this question. */
  answeredBy(question: string): string[] {
    return [...new Set([...this.entries.values()].filter((e) => e.question.data.answers === question && e.closes.size).map((e) => e.question.data.group))];
  }

  vote(seed: Uint8Array, group: Group, poll: Poll, choices: string[], now = Date.now()): AnyRecord | null {
    const e = this.entryFor(poll, group);
    if (!e) return null;
    // A clock set back must not make a changed vote look older than the one it replaces.
    const last = Math.max(0, ...[...e.ballots.values()].map((b) => b.data.seq).filter((s) => s < now + 86_400_000));
    return this.keep(signBallot(this.room, seed, group, e.question, choices, Math.max(now, last + 1)));
  }

  /** Signs the closing only if it checks: a record that doesn't add up is never sent. */
  close(seed: Uint8Array, group: Group, poll: Poll, groups = NO_GROUPS, now = Date.now()): { record: AnyRecord | null; reason?: string } {
    const e = this.entryFor(poll, group);
    if (!e) return { record: null };
    const record = signClose(this.room, seed, group, poll, e.question, e.ballots.values(), now, (id) => this.answerOf(group, groups.get(id), e.question.signature));
    if (!record) return { record: null, reason: "this identity can't sign for the group" };
    // The asker's own check looks at every answer: it only refuses to sign one that doesn't match.
    const report = this.report(group, e, record, { get: groups.get, shows: () => true });
    return report.status === "invalid" ? { record: null, reason: report.reason } : { record: this.keep(record) };
  }

  /** Recount a closed poll from its records, or null when no closing is held. */
  check(poll: Poll, group: Group, groups = NO_GROUPS): { report: DecisionReport; question: string } | null {
    const e = this.entryFor(poll, group);
    const close = e && firstClose(e);
    return close ? { report: this.report(group, e, close, groups), question: e.question.data.question } : null;
  }

  private report(group: Group, e: DecisionEntry, close: RoomRecord<CloseData>, groups: OtherGroups): DecisionReport {
    const bundle = this.bundle(group, e, close);
    if (!bundle) return { status: "invalid", reason: "the group's membership isn't signed" };
    const answers: Record<string, LinkedEvidence> = {};
    for (const [id, vote] of Object.entries(close.data.linked ?? {})) {
      const other = groups.get(id), found = vote.close ? this.closedBy(vote.close) : undefined;
      answers[id] = { links: [...this.links.values()].filter((l) => between(l, group.id, id)),
        ...(other && found ? { bundle: this.bundle(other, found.entry, found.close), held: heldOf(found.entry),
          private: !groups.shows(id, found.close.data.poll) } : {}) };
    }
    return verifyDecision(this.room, bundle, heldOf(e), answers);
  }

  private bundle(group: Group, e: DecisionEntry, close: RoomRecord<CloseData>): DecisionBundle | undefined {
    const root = group.membership?.root, roster = new Set(close.data.roster);
    return root && { root, question: e.question, close, ballots: [...e.ballots.values()],
      membership: group.membership!.records.filter((r) => roster.has(r.signature)) };
  }

  private closedBy(signature: string): { entry: DecisionEntry; close: RoomRecord<CloseData> } | undefined {
    for (const entry of this.entries.values()) {
      const close = entry.closes.get(signature);
      if (close) return { entry, close };
    }
  }

  /** What the closing pins for one group's answer: its own signed closing, and the newest word of each side. */
  private answerOf(group: Group, other: Group | undefined, question: string): { close: string | null; links: string[] } {
    if (!other) return { close: null, links: [] };
    const entry = [...this.entries.values()].find((e) => e.question.data.group === other.id && e.question.data.answers === question
      && e.closes.size && Object.values(other.members).some((m) => m.roomKey === e.question.author));
    const side = (from: Group, to: Group) => [...this.links.values()]
      .filter((l) => l.data.group === from.id && l.data.to === to.id && byAdmin(from, l)).sort((a, b) => b.data.at - a.data.at)[0];
    const links = [side(group, other), side(other, group)].filter((l) => l?.data.on).map((l) => l.signature).sort();
    return { close: entry ? firstClose(entry).signature : null, links };
  }

  /** Every record, in envelopes that fit the relay's frame, each question before its ballots. */
  batches(): AnyRecord[][] {
    const out: AnyRecord[][] = [];
    let size = Infinity;
    for (const r of this.records()) {
      const n = JSON.stringify(r).length;
      if (size + n > BATCH_CHARS) { out.push([]); size = 0; }
      out[out.length - 1].push(r); size += n;
    }
    return out;
  }

  forget(poll: string): void {
    let gone = false;
    for (const [k, e] of this.entries) if (e.question.data.poll === poll) { this.entries.delete(k); gone = true; }
    if (gone) this.save();
  }

  private records(): AnyRecord[] {
    // Connections last: which old ones to keep depends on the closings.
    return [...[...this.entries.values()].flatMap((e) => [e.question, ...e.ballots.values(), ...e.closes.values()]), ...this.links.values()];
  }

  private keep<T extends AnyRecord>(record: T | null): T | null {
    if (record && this.ingest(record)) this.save();
    return record;
  }

  private ingest(r: unknown): boolean {
    const d = (r as AnyRecord | null)?.data, signature = (r as AnyRecord | null)?.signature;
    if (!d || typeof d !== "object" || typeof signature !== "string") return false;
    if (d.kind === "link") return this.ingestLink(r, signature);
    if (d.kind === "question") {
      if (this.entries.has(signature) || this.entries.size >= MAX_QUESTIONS || !isQuestion(this.scope, r)) return false;
      this.entries.set(signature, { question: r, ballots: new Map(), closes: new Map() });
      return true;
    }
    const e = this.entries.get(d.question);
    if (!e || d.poll !== e.question.data.poll || d.group !== e.question.data.group) return false;
    if (d.kind === "close") {
      if (e.closes.has(signature) || e.closes.size >= MAX_CLOSES || !isClose(this.scope, r) || r.author !== e.question.author) return false;
      e.closes.set(signature, r);
      return true;
    }
    if (d.kind !== "ballot" || e.ballots.has(signature) || !isBallot(this.scope, r)) return false;
    // Keep a voter's newest few, and any a closing counted.
    const pinned = new Set([...e.closes.values()].flatMap((c) => c.data.ballots));
    const older = [...e.ballots.values()].filter((b) => b.author === r.author && !pinned.has(b.signature)).sort((a, b) => a.data.seq - b.data.seq);
    if (older.length >= MAX_PER_VOTER && !pinned.has(signature)) {
      if (older[0].data.seq >= r.data.seq) return false;
      e.ballots.delete(older[0].signature);
    } else if (e.ballots.size >= MAX_BALLOTS) return false;
    e.ballots.set(signature, r);
    return true;
  }

  /** Keep each signer's newest two words per side, and any a closing relied on. */
  private ingestLink(r: unknown, signature: string): boolean {
    if (this.links.has(signature) || !isLink(this.scope, r)) return false;
    const pinned = new Set([...this.entries.values()].flatMap((e) => [...e.closes.values()])
      .flatMap((c) => Object.values(c.data.linked ?? {})).flatMap((v) => v.links));
    const older = [...this.links.values()].filter((l) => l.author === r.author && l.data.group === r.data.group && l.data.to === r.data.to
      && !pinned.has(l.signature)).sort((a, b) => a.data.at - b.data.at);
    if (older.length >= MAX_PER_SIDE && !pinned.has(signature)) {
      if (older[0].data.at >= r.data.at) return false;
      this.links.delete(older[0].signature);
    } else if (this.links.size >= MAX_LINKS) return false;
    this.links.set(signature, r);
    return true;
  }

  private save(): void {
    try { this.storage.setItem(this.key, JSON.stringify(this.records())); this.saved = true; } catch { this.saved = false; }
  }
}

const firstClose = (e: DecisionEntry): RoomRecord<CloseData> =>
  [...e.closes.values()].sort((a, b) => a.data.at - b.data.at || (a.signature < b.signature ? -1 : 1))[0];
const heldOf = (e: DecisionEntry) => ({ closes: [...e.closes.values()], ballots: [...latestBallots(e.ballots.values()).values()] });
const between = (l: RoomRecord<LinkData>, a: string, b: string): boolean =>
  (l.data.group === a && l.data.to === b) || (l.data.group === b && l.data.to === a);
