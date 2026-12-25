import { prepareTrial, trialFile, verifyTrial } from "./trial-registration.js";
import { randomHex, roomSigner, roundSigner, verifyRoomRecord, type RoomRecord } from "./room-signatures.js";
import { ideationScope, ideaCommitment, isAnonymous, lockedCommit, roundId, roundPhase, SealedIdeation,
         validIdea, type IdeationEvent, type Round } from "./sealed-ideation.js";

type Publish = (record: RoomRecord<IdeationEvent>) => void;
type Poll = (question: string, ideas: string[]) => void;
type Secret = { text: string; nonce: string };
type Signer = ReturnType<typeof roomSigner>;
/** Signed by an anonymous round's opener: "send this round's ideas to `peer`". */
export type IdeationRoute = { kind: "route"; id: string; peer: string };
const ROUTE_FIELDS = 3;
const NONCE = /^[0-9a-f]{32}$/;

export interface IdeationView {
  id: string;
  question: string;
  phase: ReturnType<typeof roundPhase>;
  /** This identity opened the round, so it can move it on. */
  opener: boolean;
  /** Sealed entries still in the round (withdrawals excluded). */
  commits: number;
  /** Revealed ideas, de-duplicated, in arrival order. */
  ideas: string[];
  canCommit: boolean;
  /** This browser holds a sealed, unrevealed idea for the round. */
  sealed: boolean;
  canReveal: boolean;
  canWithdraw: boolean;
  revealed: boolean;
  /** When the current phase ends (commit phase: commitBy, else revealBy). */
  deadline: number;
  /** The room is not told who wrote which idea; the opener's browser is. */
  anonymous: boolean;
}

/** What an anonymous round does and does not hide, in the words the card and
 * the command both use, so the claim is made once. */
export const ANONYMOUS_NOTICE =
  "Anonymous round: ideas appear without names, each is signed with a key made for this round only, "
  + "and it goes only to the opener's browser. The room cannot tell who wrote which idea. "
  + "The opener's browser could, though the app does not show it, and in a small group the ideas themselves may give people away.";

export const IDEATION_HELP = [
  "/ideate open <question> [| seconds per phase] [| anonymous] · /ideate status [round]",
  "/ideate commit [round] <idea> · reveal [round] · withdraw [round]",
  "/ideate lock [round] · close [round] · poll [round] (opener)",
];

export class IdeationCommand {
  private engine: SealedIdeation;
  private readonly key: string;
  /** Where each anonymous round's opener can be reached, from its signed route. */
  private readonly routes = new Map<string, string>();
  /** Sends one record to one peer; false when that peer cannot be reached. Set by the app. */
  direct: ((peer: string, record: RoomRecord<IdeationEvent>) => boolean) | null = null;

  constructor(roomId: string, private readonly storage: Pick<Storage, "getItem" | "setItem" | "removeItem">) {
    this.engine = new SealedIdeation(ideationScope(roomId));
    this.key = `qos-ideation-${this.engine.scope}`;
    try {
      const data: unknown = JSON.parse(storage.getItem(this.key) ?? "[]");
      if (Array.isArray(data)) for (const record of data) this.engine.ingest(record);
    } catch { /* unreadable room storage starts empty */ }
  }

  records(): Iterable<RoomRecord<IdeationEvent>> { return this.engine.records(); }

  // Closed snapshots remain transferable; late standalone live commits
  // are not admissible. Historical records are restored through signed
  // snapshots, not a sender-controlled timestamp or a sync flag.
  receive(value: unknown, now = Date.now()): boolean {
    const record = value as RoomRecord<IdeationEvent> | undefined;
    const data = record?.data;
    const round = data && this.engine.rounds.get(data.id);
    if (round && ((data.kind === "commit" && now >= round.open.data.commitBy)
      || (data.kind === "reveal" && now >= round.open.data.revealBy))) return false;
    return this.record(value);
  }

  private record(value: unknown): boolean {
    if (!this.engine.ingest(value)) return false;
    try { this.storage.setItem(this.key, JSON.stringify([...this.engine.localRecords()])); }
    catch { /* keep signed public records in memory until storage is available */ }
    return true;
  }

  private emit(signer: Signer, data: IdeationEvent, publish: Publish): void {
    const record = signer.sign(data);
    if (!this.record(record)) throw new Error("This round no longer accepts that action.");
    publish(record);
  }

  /** The key a participant signs a round's commit, reveal and withdrawal with. */
  private participant(round: Round, seed: Uint8Array): Signer {
    return isAnonymous(round) ? roundSigner(seed, this.engine.scope, round.open.data.id) : roomSigner(seed, this.engine.scope);
  }

  /** A participant's own record. In an anonymous round it goes to the opener
   * alone (and nowhere, from the opener), and is delivered before it is kept,
   * so an idea the opener never got is not shown as sealed. */
  private participate(round: Round, signer: Signer, data: IdeationEvent, seed: Uint8Array, publish: Publish): void {
    if (!isAnonymous(round)) { this.emit(signer, data, publish); return; }
    const record = signer.sign(data);
    if (round.open.author !== roomSigner(seed, this.engine.scope).author) {
      const peer = this.routes.get(round.open.data.id);
      if (!peer || !this.direct?.(peer, record)) {
        throw new Error("The opener's browser can't be reached right now, so nothing was sent. Try again when they are back.");
      }
    }
    if (!this.record(record)) throw new Error("This round no longer accepts that action.");
  }

  /** Signed routes for the anonymous rounds this identity opened and still runs. */
  routesFor(seed: Uint8Array, peer: string): RoomRecord<IdeationRoute>[] {
    const signer = roomSigner(seed, this.engine.scope);
    return [...this.engine.rounds.values()]
      .filter(r => isAnonymous(r) && r.open.author === signer.author && !r.close && !r.conflict)
      .map(r => signer.sign<IdeationRoute>({ kind: "route", id: r.open.data.id, peer }));
  }

  /** Accept a route only from the peer it names, signed by the round's opener:
   * a relayed copy cannot point the round's ideas at someone else. */
  acceptRoute(value: unknown, from: string): boolean {
    if (!verifyRoomRecord<IdeationRoute>(this.engine.scope, value)) return false;
    const d = value.data;
    if (!d || d.kind !== "route" || Object.keys(d).length !== ROUTE_FIELDS || d.peer !== from) return false;
    const round = this.engine.rounds.get(d.id);
    if (!round || !isAnonymous(round) || round.open.author !== value.author) return false;
    this.routes.set(d.id, from);
    return true;
  }

  private find(id?: string): Round | undefined {
    if (id) return this.engine.rounds.get(id);
    return [...this.engine.rounds.values()].sort((a, b) => b.open.data.commitBy - a.open.data.commitBy)[0];
  }

  private secretKey(id: string, author: string): string { return `${this.key}-private-${id}-${author}`; }

  private secret(key: string): Secret | null {
    try {
      const v = JSON.parse(this.storage.getItem(key) ?? "null") as Secret | null;
      return v && validIdea(v.text) && NONCE.test(v.nonce) ? v : null;
    } catch { return null; }
  }

  private lock(round: Round, signer: ReturnType<typeof roomSigner>, publish: Publish): void {
    const commits = [...round.commits.values()].filter(c => !round.withdrawals.has(c.author));
    this.emit(signer, { kind: "lock", id: round.open.data.id, commits }, publish);
  }

  private close(round: Round, signer: ReturnType<typeof roomSigner>, publish: Publish): void {
    this.emit(signer, { kind: "close", id: round.open.data.id, reveals: [...round.reveals.values()] }, publish);
  }

  nextDeadline(seed: Uint8Array, now = Date.now()): number | undefined {
    if (!this.engine.rounds.size) return undefined;
    const signer = roomSigner(seed, this.engine.scope);
    let next: number | undefined;
    for (const r of this.engine.rounds.values()) {
      if (r.open.author !== signer.author || r.close || r.conflict) continue;
      if (!r.lock && now >= r.open.data.revealBy) continue;
      const at = r.lock ? r.open.data.revealBy : r.open.data.commitBy;
      next = next === undefined ? at : Math.min(next, at);
    }
    return next;
  }

  advance(seed: Uint8Array, publish: Publish, now = Date.now()): void {
    if (!this.engine.rounds.size) return;
    const signer = roomSigner(seed, this.engine.scope);
    for (const round of this.engine.rounds.values()) {
      if (round.open.author !== signer.author || round.close || round.conflict) continue;
      if (round.lock && now >= round.open.data.revealBy) this.close(round, signer, publish);
      if (!round.lock && roundPhase(round, now) === "waiting") this.lock(round, signer, publish);
    }
  }

  /**
   * What the click-through card shows for one round, from this identity's point
   * of view. Read-only: every action still goes through `handle`, exactly as if
   * the matching /ideate line had been typed.
   */
  view(id: string, seed: Uint8Array, now = Date.now()): IdeationView | null {
    const round = this.engine.rounds.get(id);
    if (!round) return null;
    const opener = round.open.author === roomSigner(seed, this.engine.scope).author;
    const me = this.participant(round, seed).author;
    const phase = roundPhase(round, now);
    const local = this.secret(this.secretKey(id, me));
    const mine = !!local && !round.withdrawals.has(me);
    const commits = round.lock
      ? round.lock.data.commits.length
      : [...round.commits.keys()].filter(a => !round.withdrawals.has(a)).length;
    return {
      id,
      question: round.open.data.question,
      phase,
      opener,
      commits,
      ideas: [...new Set([...round.reveals.values()].map(r => r.data.text))],
      canCommit: phase === "commit" && !round.commits.has(me) && !round.withdrawals.has(me),
      sealed: mine && round.commits.has(me),
      canReveal: phase === "reveal" && mine && !!lockedCommit(round, me),
      canWithdraw: mine && ["commit", "waiting", "reveal"].includes(phase),
      revealed: round.reveals.has(me),
      deadline: phase === "commit" ? round.open.data.commitBy : round.open.data.revealBy,
      anonymous: isAnonymous(round),
    };
  }

  registration(id: string): string | null {
    const opening = this.engine.rounds.get(id)?.open;
    if (!opening) return null;
    try {
      const raw = this.storage.getItem(this.key + "-trial-" + id);
      if (!raw) return null;
      const file = JSON.parse(raw);
      if (!verifyTrial(file, this.engine.scope, opening.signature)) return null;
      return trialFile(this.engine.scope, opening, file.forecast);
    } catch { return null; }
  }

  handle(arg: string, seed: Uint8Array, publish: Publish, poll: Poll, say: (text: string) => void, now = Date.now(), prediction?: string): void {
    const [sub = "", ...rest] = arg.trim().split(/\s+/);
    const signer = roomSigner(seed, this.engine.scope);
    const input = rest.join(" ");
    try {
      this.advance(seed, publish, now);
      if (sub === "open") {
        const [question = "", ...options] = input.split("|").map(s => s.trim());
        const anonymous = options.some(o => /^anon(ymous)?$/i.test(o));
        const timing = options.filter(o => o && !/^anon(ymous)?$/i.test(o));
        const seconds = timing.length ? Number(timing[0]) : 120;
        if (!validIdea(question) || timing.length > 1 || !Number.isInteger(seconds) || seconds < 10 || seconds > 1800) {
          throw new Error("Enter a question and 10–1800 seconds per phase.");
        }
        const trial = prediction === undefined ? null : prepareTrial(this.engine.scope, question, prediction.trim(), now);
        const nonce = trial?.nonce ?? randomHex(16);
        const id = roundId(this.engine.scope, signer.author, nonce);
        const data: IdeationEvent = { kind: "open", id, nonce, question, commitBy: now + seconds * 1000, revealBy: now + seconds * 2000,
          ...(anonymous ? { anonymous: true as const } : {}) };
        if (trial) {
          const opening = signer.sign(data);
          const key = this.key + "-trial-" + id;
          const file = trialFile(this.engine.scope, opening, trial.forecast);
          // An open only inserts/evicts map entries. Stage those changes until
          // both writes succeed, so a failed start cannot leak via later sync.
          const staged = new SealedIdeation(this.engine.scope);
          for (const [k, round] of this.engine.rounds) staged.rounds.set(k, round);
          if (!staged.ingest(opening)) throw Error("Unable to open this round.");
          const records = JSON.stringify([...staged.localRecords()]);
          try {
            this.storage.setItem(key, file);
            if (this.storage.getItem(key) !== file) throw Error();
            this.storage.setItem(this.key, records);
          } catch {
            try { this.storage.removeItem(key); } catch { /* storage denied */ }
            throw Error("Could not save the pre-registration. Round not opened.");
          }
          this.engine = staged;
          publish(opening);
        } else this.emit(signer, data, publish);
        say(`Sealed ideation ${id} is open. Use /ideate commit ${id} <idea> to take part.`);
        if (anonymous) say(ANONYMOUS_NOTICE);
        return;
      }
      if (!sub || sub === "help") { IDEATION_HELP.forEach(say); return; }

      const explicit = sub === "commit" ? /^[0-9a-f]{24}$/.test(rest[0] ?? "") : !!rest[0];
      const round = this.find(explicit ? rest[0] : undefined);
      if (!round) throw new Error("No matching sealed round. Use /ideate open <question>.");
      const { id, question } = round.open.data;
      const phase = roundPhase(round, now);
      const who = this.participant(round, seed);
      const key = this.secretKey(id, who.author);
      switch (sub) {
        case "status":
          say(`${id} · ${phase} · ${question} · ${round.lock?.data.commits.length ?? round.commits.size} commits · ${round.reveals.size} reveals`);
          for (const reveal of round.reveals.values()) say(reveal.data.text);
          return;
        case "commit": {
          if (phase !== "commit" || round.commits.has(who.author) || round.withdrawals.has(who.author)) throw new Error("You cannot commit to this round now.");
          const text = (explicit ? rest.slice(1).join(" ") : input).trim();
          if (!validIdea(text)) throw new Error("Enter an idea of 1–512 UTF-8 bytes.");
          const secret = { text, nonce: randomHex(16) };
          this.storage.setItem(key, JSON.stringify(secret));
          try {
            this.participate(round, who, { kind: "commit", id, hash: ideaCommitment(this.engine.scope, id, who.author, secret.nonce, text) }, seed, publish);
          } catch (e) { this.storage.removeItem(key); throw e; }
          say(`Idea sealed for ${id}. Keep this browser's storage to reveal it.`
            + (isAnonymous(round) ? " It will appear without your name." : ""));
          return;
        }
        case "reveal": {
          const secret = this.secret(key);
          if (phase !== "reveal" || !secret || !lockedCommit(round, who.author)) throw new Error("There is no accepted local idea to reveal in this phase.");
          this.participate(round, who, { kind: "reveal", id, ...secret }, seed, publish);
          this.storage.removeItem(key);
          say(`Your idea was revealed in ${id}.`);
          return;
        }
        case "withdraw":
          if (!this.secret(key) || !["commit", "waiting", "reveal"].includes(phase)) throw new Error("There is no unpublished local idea to withdraw.");
          this.participate(round, who, { kind: "withdraw", id }, seed, publish);
          this.storage.removeItem(key);
          say(`Your unpublished idea was withdrawn from ${id}.`);
          return;
        case "lock":
          if (round.open.author !== signer.author || !["commit", "waiting"].includes(phase)) throw new Error("Only the opener can lock the commit phase.");
          this.lock(round, signer, publish);
          say(`Reveal phase opened for ${id}.`);
          return;
        case "close":
          if (round.open.author !== signer.author || phase !== "reveal") throw new Error("Only the opener can close the reveal phase.");
          this.close(round, signer, publish);
          say(`Round ${id} is closed with ${round.reveals.size} revealed ideas.`);
          return;
        case "poll": {
          if (round.open.author !== signer.author || phase !== "closed") throw new Error("The opener can make a poll once the round closes.");
          const ideas = [...new Set([...round.reveals.values()].map(r => r.data.text))];
          if (!ideas.length) throw new Error("Nobody revealed an idea in this round.");
          poll(question, ideas);
          return;
        }
        default: IDEATION_HELP.forEach(say);
      }
    } catch (e) { say(e instanceof Error ? e.message : "Unable to process the sealed round."); }
  }
}
