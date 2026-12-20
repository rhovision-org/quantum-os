import { signPlan, signResult, validReview, type Review } from "./decision-review.js";
import { digest, randomHex, roomSigner, verifyRoomRecord, type RoomRecord } from "./room-signatures.js";

type Opening = { kind: "open"; id: string; nonce: string; proposal: string; at: number; deadline: number };
type Response =
  | { kind: "object"; id: string; at: number; reason: string }
  | { kind: "withdraw"; id: string; at: number; objection: string }
  | { kind: "abstain"; id: string; at: number };
type Closing = { kind: "close"; id: string; at: number; responses: RoomRecord<Response>[] };
export type ConsentEvent = Opening | Response | Closing;
export type ConsentStatus = "open" | "awaiting close" | "safe enough to try" | "objection outstanding" | "contested";

interface Round {
  opening: RoomRecord<Opening>;
  responses: Map<string, RoomRecord<Response>>;
  close?: RoomRecord<Closing>;
  conflictingClose?: RoomRecord<Closing>;
}

const MAX_PEERS = 32;
const MAX_ROUNDS = 24;
const MAX_WINDOW = 24 * 60 * 60_000;
const MIN_WINDOW = 10_000;
const CLOCK_SKEW = 60_000;
const ID = /^[0-9a-f]{24}$/;
const NONCE = /^[0-9a-f]{32}$/;
const SIG = /^[0-9a-f]{128}$/;
const fields = { open: 6, object: 4, withdraw: 4, abstain: 3, close: 4 };
const bytes = new TextEncoder();
const text = (raw: unknown, limit: number): raw is string =>
  typeof raw === "string" && raw.trim().length > 0 && !/[\x00-\x1f]/.test(raw) && bytes.encode(raw).length <= limit;
const compare = (a: RoomRecord<ConsentEvent>, b: RoomRecord<ConsentEvent>) =>
  a.data.at - b.data.at || (a.signature < b.signature ? -1 : a.signature !== b.signature ? 1 : 0);

export const consentScope = (roomId: string) => digest(["quantum-os/room-consent/1", roomId]);
export const consentId = (scope: string, author: string, nonce: string) => digest([scope, author, nonce]).slice(0, 24);

export interface ConsentView {
  id: string;
  proposal: string;
  status: ConsentStatus;
  deadline: number;
  opener: boolean;
  /** Objections still standing, with their reasons. Withdrawn ones are listed separately. */
  objections: { author: string; reason: string }[];
  withdrawn: { author: string; reason: string }[];
  abstentions: number;
  /** This identity has already responded (object or abstain) in this round. */
  responded: boolean;
  canRespond: boolean;
  canWithdraw: boolean;
  canClose: boolean;
}

/** A closed local view, not a membership, unanimity or ratification proof.
 * Question and forecast linkage are deliberately not inferred from room history.
 * The scope is already a domain-separated digest; never export a room cap.
 */
export interface ConsentPublicationEvidence {
  schema: "qos-consent-publication-evidence/1";
  scope: string;
  roundId: string;
  opening: RoomRecord<Opening>;
  closing: RoomRecord<Closing>;
  outcome: "safe enough to try" | "objection outstanding";
  recordHash: string;
}

export const CONSENT_HELP = [
  "/consent open <proposal> [| seconds, default 300]",
  "/consent object <id> <reason> · withdraw <id> · abstain <id>",
  "/consent status [id] · close <id> (opener, after the objection window)",
];

export class RoomConsent {
  readonly scope: string;
  private readonly rounds = new Map<string, Round>();
  private readonly reviews = new Map<string, Review>();
  private readonly storageKey: string;

  constructor(roomId: string, private readonly storage: Pick<Storage, "getItem" | "setItem">,
    /** Only for replaying a public evidence scope without the original room capability. */
    evidenceScope?: string) {
    if (evidenceScope !== undefined && !/^[a-f0-9]{64}$/.test(evidenceScope))
      throw new Error("Invalid consent evidence scope");
    this.scope = evidenceScope ?? consentScope(roomId);
    this.storageKey = "qos-room-consent-" + this.scope;
    try {
      const records: unknown = JSON.parse(storage.getItem(this.storageKey) ?? "[]");
      if (Array.isArray(records)) for (const record of records) this.ingest(record, Date.now(), true);
    } catch { /* Continue with whichever verifiable receipts were loaded. */ }
    for (const id of this.rounds.keys()) {
      try {
        const raw = storage.getItem(this.storageKey + "-review-" + id);
        if (raw) this.acceptReview(id, JSON.parse(raw), Date.now(), true);
      } catch { /* A broken review must not hide other decisions. */ }
    }
  }

  review(id: string) { return this.reviews.get(id); }
  reviewEntries() { return this.reviews.entries(); }

  acceptReview(id: string, value: unknown, now = Date.now(), restore = false): boolean {
    const round = this.rounds.get(id);
    if (!round?.close || (!restore && this.status(round, now) !== "safe enough to try")) return false;
    const old = this.reviews.get(id);
    if (old?.result || !validReview(this.scope, value, round.opening.author,
      round.close.signature, round.close.data.at, now)) return false;
    if (old && (old.plan.signature !== value.plan.signature || !value.result)) return false;
    const review = { plan: value.plan, result: value.result };
    if (!restore) {
      try {
        this.storage.setItem(this.storageKey, JSON.stringify([...this.records()]));
        this.storage.setItem(this.storageKey + "-review-" + id, JSON.stringify(review));
      } catch { return false; }
    }
    this.reviews.set(id, review);
    return true;
  }

  predict(id: string, seed: Uint8Array, prediction: string, date: string, now = Date.now()): boolean {
    const close = this.rounds.get(id)?.close;
    return !!close && this.acceptReview(id, signPlan(this.scope, seed, close.signature, prediction, date, now), now);
  }

  report(id: string, seed: Uint8Array, outcome: string, now = Date.now()): boolean {
    const plan = this.review(id)?.plan;
    return !!plan && this.acceptReview(id, signResult(this.scope, seed, plan, outcome, now), now);
  }

  *records(): Iterable<RoomRecord<ConsentEvent>> {
    for (const round of this.rounds.values()) {
      yield round.opening;
      if (round.close) yield round.close;
      if (round.conflictingClose) yield round.conflictingClose;
      const included = new Set([...(round.close?.data.responses ?? []), ...(round.conflictingClose?.data.responses ?? [])]
        .map(r => r.signature));
      const responses = [...round.responses.values()].filter(r => !included.has(r.signature)).sort(compare);
      for (const r of responses) if (r.data.kind !== "withdraw") yield r;
      for (const r of responses) if (r.data.kind === "withdraw") yield r;
    }
  }

  private verified(value: unknown): value is RoomRecord<ConsentEvent> {
    if (!verifyRoomRecord<ConsentEvent>(this.scope, value)) return false;
    const d = value.data;
    return !!d && Object.hasOwn(fields, d.kind) && Object.keys(d).length === fields[d.kind] &&
      typeof d.id === "string" && ID.test(d.id) && Number.isSafeInteger(d.at) && d.at >= 0;
  }

  private response(round: Round, record: RoomRecord<ConsentEvent>): record is RoomRecord<Response> {
    const d = record.data;
    const { id, at, deadline } = round.opening.data;
    if (d.id !== id || d.at < at || d.at >= deadline) return false;
    if (d.kind === "object") return text(d.reason, 512);
    if (d.kind === "withdraw") return typeof d.objection === "string" && SIG.test(d.objection);
    return d.kind === "abstain";
  }

  private canAdd(responses: Map<string, RoomRecord<Response>>, record: RoomRecord<Response>): boolean {
    const mine = [...responses.values()].filter(r => r.author === record.author);
    if (record.data.kind === "withdraw") {
      const target = responses.get(record.data.objection);
      return !!target && target.author === record.author && target.data.kind === "object" &&
        target.data.at <= record.data.at && !mine.some(r => r.data.kind === "withdraw");
    }
    const authors = new Set([...responses.values()].map(r => r.author));
    return mine.length === 0 && authors.size < MAX_PEERS;
  }

  private ingest(value: unknown, now: number, replay: boolean): boolean {
    if (!this.verified(value)) return false;
    const record = value;
    const d = record.data;
    if (d.at > now + CLOCK_SKEW) return false;
    if (d.kind === "open") {
      if (this.rounds.has(d.id) || !NONCE.test(d.nonce) || d.id !== consentId(this.scope, record.author, d.nonce) ||
          !text(d.proposal, 768) || !Number.isSafeInteger(d.deadline) ||
          d.deadline - d.at < MIN_WINDOW || d.deadline - d.at > MAX_WINDOW) return false;
      const openRounds = [...this.rounds.values()].filter(r => !r.close && r.opening.data.deadline > now);
      if (d.deadline > now && openRounds.length >= MAX_ROUNDS) return false;
      this.rounds.set(d.id, { opening: record as RoomRecord<Opening>, responses: new Map() });
      return true;
    }
    const round = this.rounds.get(d.id);
    if (!round) return false;
    const deadline = round.opening.data.deadline;
    if (d.kind === "close") {
      if (record.author !== round.opening.author || d.at < deadline || now < deadline ||
          !Array.isArray(d.responses) || d.responses.length > MAX_PEERS * 2) return false;
      if (record.signature === round.close?.signature || round.conflictingClose) return false;
      const snapshot = new Map<string, RoomRecord<Response>>();
      for (const response of d.responses) {
        if (!this.verified(response) || !this.response(round, response) ||
            !this.canAdd(snapshot, response)) return false;
        snapshot.set(response.signature, response);
      }
      for (const [id, response] of snapshot) round.responses.set(id, response);
      if (round.close) round.conflictingClose = record as RoomRecord<Closing>;
      else round.close = record as RoomRecord<Closing>;
      return true;
    }
    if (!replay && (now >= deadline || round.close)) return false;
    if (round.responses.has(record.signature) || !this.response(round, record)) return false;
    if (round.close && replay) {
      // Preserve a second valid signed view without expanding the signed close or
      // letting remote duplicates grow this local evidence set.
      if (round.responses.size >= 4 * MAX_PEERS) return false;
      if (record.data.kind === "withdraw") {
        const original = round.responses.get(record.data.objection);
        if (!original || original.author !== record.author || original.data.kind !== "object" ||
            original.data.at > record.data.at) return false;
      }
    } else if (!this.canAdd(round.responses, record)) return false;
    round.responses.set(record.signature, record);
    return true;
  }

  receive(value: unknown, replay = false, now = Date.now()): boolean {
    if (!this.ingest(value, now, replay)) return false;
    try { this.storage.setItem(this.storageKey, JSON.stringify([...this.records()])); }
    catch { /* The in-memory receipts remain available for peers. */ }
    return true;
  }

  private status(round: Round, now: number): ConsentStatus {
    if (!round.close) return now < round.opening.data.deadline ? "open" : "awaiting close";
    const snapshot = new Set(round.close.data.responses.map(r => r.signature));
    if (round.conflictingClose || [...round.responses.keys()].some(sig => !snapshot.has(sig))) return "contested";
    const withdrawn = new Set([...round.responses.values()].flatMap(r => r.data.kind === "withdraw" ? [r.data.objection] : []));
    return [...round.responses.values()].some(r => r.data.kind === "object" && !withdrawn.has(r.signature))
      ? "objection outstanding" : "safe enough to try";
  }

  /** Export only a non-contested signed closure, with every objection in its
   * snapshot (including withdrawn ones). A later conflicting view must block a
   * new export, not be silently discarded. An old export cannot prove absence
   * of evidence that was not known at the time.
   */
  publicationEvidence(id: string, now = Date.now()): ConsentPublicationEvidence | null {
    const round = this.rounds.get(id);
    if (!round?.close) return null;
    const outcome = this.status(round, now);
    if (outcome !== "safe enough to try" && outcome !== "objection outstanding") return null;
    const evidence = { schema:"qos-consent-publication-evidence/1" as const,
      scope:this.scope, roundId:id, opening:round.opening, closing:round.close, outcome };
    return structuredClone({...evidence, recordHash:digest(evidence)});
  }

  /** Replay the same acceptance rules without trusting projected outcome,
   * publisher wallet, room capability, or a separately supplied timestamp.
   * Verifies the presented closure only, not all peers' historical views.
   */
  static verifyPublicationEvidence(value: unknown, now = Date.now()): value is ConsentPublicationEvidence {
    try {
      if (!value || typeof value !== "object" || Array.isArray(value)) return false;
      const e = value as ConsentPublicationEvidence;
      if (Object.keys(e).length !== 7 || e.schema !== "qos-consent-publication-evidence/1" ||
          typeof e.scope !== "string" || !/^[a-f0-9]{64}$/.test(e.scope) ||
          typeof e.roundId !== "string" || !ID.test(e.roundId) ||
          typeof e.recordHash !== "string" || !/^[a-f0-9]{64}$/.test(e.recordHash) ||
          e.opening?.data?.kind !== "open" || e.closing?.data?.kind !== "close" ||
          e.opening.data.id !== e.roundId || e.closing.data.id !== e.roundId) return false;
      // Bound the presented bytes before replay; the signed-room record limit
      // remains authoritative for each individual record.
      if (bytes.encode(JSON.stringify(e)).length > 250_000) return false;
      const replay = new RoomConsent("", {getItem:()=>null,setItem:()=>{}}, e.scope);
      if (!replay.receive(e.opening,true,now) || !replay.receive(e.closing,true,now)) return false;
      const actual = replay.publicationEvidence(e.roundId,now);
      if (!actual || actual.recordHash !== e.recordHash || actual.outcome !== e.outcome) return false;
      const {recordHash,...content} = e;
      return digest(content) === recordHash;
    } catch { return false; }
  }

  /** What the click-through card shows for one round, from this identity's view. */
  view(id: string, seed: Uint8Array, now = Date.now()): ConsentView | null {
    const round = this.rounds.get(id);
    if (!round) return null;
    const me = roomSigner(seed, this.scope).author;
    const { proposal, deadline } = round.opening.data;
    const responses = [...round.responses.values()].sort(compare);
    const withdrawnSigs = new Set(responses.flatMap(r => r.data.kind === "withdraw" ? [r.data.objection] : []));
    const objections: ConsentView["objections"] = [], withdrawn: ConsentView["withdrawn"] = [];
    let abstentions = 0;
    for (const r of responses) {
      if (r.data.kind === "object") (withdrawnSigs.has(r.signature) ? withdrawn : objections).push({ author: r.author, reason: r.data.reason });
      else if (r.data.kind === "abstain") abstentions++;
    }
    const mine = responses.filter(r => r.author === me);
    const open = !round.close && now < deadline;
    const myObjection = mine.find(r => r.data.kind === "object");
    return {
      id, proposal, deadline,
      status: this.status(round, now),
      opener: round.opening.author === me,
      objections, withdrawn, abstentions,
      responded: mine.length > 0,
      canRespond: open && mine.length === 0,
      canWithdraw: open && !!myObjection && !withdrawnSigs.has(myObjection.signature),
      canClose: !round.close && round.opening.author === me && now >= deadline,
    };
  }

  /**
   * Open a round with exactly this proposal text: nothing in it is parsed, so a
   * `|` stays part of the proposal. `/consent open` splits its line and calls
   * this; the idea card's propose button calls it with the revealed idea.
   */
  open(proposal: string, seconds: number, seed: Uint8Array, publish: (r: RoomRecord<ConsentEvent>) => void,
    now = Date.now(), linkedNonce?: string): { id: string | null; message: string } {
    if (!text(proposal, 768) || !Number.isInteger(seconds) || seconds < 10 || seconds > 86_400) {
      return { id: null, message: "Enter a proposal and a window from 10 to 86,400 seconds." };
    }
    const signer = roomSigner(seed, this.scope);
    if (linkedNonce !== undefined && !NONCE.test(linkedNonce))
      return { id: null, message: "Invalid decision-link commitment." };
    const nonce = linkedNonce ?? randomHex(16);
    const id = consentId(this.scope, signer.author, nonce);
    const record = signer.sign({ kind: "open", id, nonce, proposal, at: now, deadline: now + seconds * 1000 } as ConsentEvent);
    if (!this.receive(record, false, now)) return { id: null, message: "This room has reached its active consent round limit." };
    publish(record);
    return { id, message: "Consent round " + id + " is open. Use /consent status " + id + "." };
  }

  handle(arg: string, seed: Uint8Array, publish: (r: RoomRecord<ConsentEvent>) => void,
    say: (line: string) => void, now = Date.now()): void {
    const [op, ...words] = arg.trim().split(/\s+/);
    const signer = roomSigner(seed, this.scope);
    const emit = (data: ConsentEvent) => {
      const record = signer.sign(data);
      if (!this.receive(record, false, now)) return false;
      publish(record);
      return true;
    };
    if (!op || op === "help") { CONSENT_HELP.forEach(say); return; }
    if (op === "open") {
      const [proposal = "", duration = "300"] = words.join(" ").split("|", 2).map(s => s.trim());
      say(this.open(proposal, Number(duration), seed, publish, now).message);
      return;
    }
    const round = words[0] ? this.rounds.get(words[0]) : [...this.rounds.values()].at(-1);
    if (!round) { say("No matching consent round. Use /consent open <proposal>."); return; }
    const { id, proposal, deadline } = round.opening.data;
    const status = () => say(id + " · " + this.status(round, now) + " · " + proposal);
    if (op === "status") {
      status();
      say("Objection window closes " + new Date(deadline).toISOString() + ".");
      for (const r of round.responses.values()) {
        const author = r.author.slice(0, 12);
        if (r.data.kind === "object") say(author + " objected: " + r.data.reason);
        else if (r.data.kind === "withdraw") say(author + " withdrew objection " + r.data.objection.slice(0, 12) + ".");
        else say(author + " abstained.");
      }
      return;
    }
    if (op === "close") {
      if (round.close || signer.author !== round.opening.author || now < deadline) {
        say("The opener can sign the closing record once the window ends.");
        return;
      }
      const responses = [...round.responses.values()].sort(compare);
      const snapshot = responses.filter(r => r.data.kind !== "withdraw")
        .concat(responses.filter(r => r.data.kind === "withdraw"));
      if (emit({ kind: "close", id, at: now, responses: snapshot })) status();
      else say("The closing record could not be accepted.");
      return;
    }
    let event: Response | undefined;
    if (op === "object") {
      const reason = words.slice(1).join(" ").trim();
      if (!words[0] || !text(reason, 512)) { say("Use /consent object <id> <reason of up to 512 UTF-8 bytes>."); return; }
      event = { kind: "object", id, at: now, reason };
    } else if (op === "abstain") event = { kind: "abstain", id, at: now };
    else if (op === "withdraw") {
      const objection = [...round.responses.values()].find(r => r.author === signer.author && r.data.kind === "object");
      if (objection) event = { kind: "withdraw", id, at: now, objection: objection.signature };
    }
    if (event && emit(event)) say("Recorded your " + (event.kind === "object" ? "objection" : event.kind === "withdraw" ? "withdrawal" : "abstention") + ".");
    else say("This response is unavailable for your identity in the current window.");
  }
}
