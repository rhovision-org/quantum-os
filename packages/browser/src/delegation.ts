// delegation.ts — hand a task or a decision to someone (quantum-os#484,
// docs/delegation.md). Pure: no DOM, storage or network, so the rules are
// testable and every browser works out the same status.
//
// An item never changes after it is proposed; its id is a hash of what it says.
// Everything after that is a statement one person makes about it. The status is
// worked out from the set of statements, never from the order they arrived in.

import { sha256 } from "@noble/hashes/sha2.js";
import { bytesToHex, utf8ToBytes } from "@noble/hashes/utils.js";

export type DelegationKind = "task" | "decision";
/** go: assigned at once. second: when another person agrees. wait: then a set time also passes with no objection. vote: when the group votes for it. */
export type DelegationMode = "go" | "second" | "wait" | "vote";
/** How an item starts. `wait` is the time in milliseconds, there exactly when the mode is "wait". */
export interface Start { mode: DelegationMode; wait?: number }
const STRICT: Record<DelegationMode, number> = { go: 0, second: 1, wait: 2, vote: 3 };
/** Is `a` easier to start than `than`? A group's setting is the loosest its items may be. */
export const looser = (a: Start, than: Start): boolean =>
  STRICT[a.mode] - STRICT[than.mode] < 0 || (a.mode === "wait" && than.mode === "wait" && (a.wait ?? 0) < (than.wait ?? 0));

const UNIT = { m: 60_000, h: 3_600_000, d: 86_400_000 };
/** How long "wait" is when nobody says. */
export const DAY = UNIT.d;
/** A minute to 30 days. */
export const isWait = (v: unknown): v is number => Number.isSafeInteger(v) && (v as number) >= UNIT.m && (v as number) <= 30 * DAY;
/** "30m", "2h", "3d"; nothing said is a day. Null when it isn't a time we take. */
export function parseWait(text: string): number | null {
  if (!text.trim()) return DAY;
  const m = /^(\d{1,5})\s*([mhd])$/i.exec(text.trim());
  const ms = m ? Number(m[1]) * UNIT[m[2].toLowerCase() as keyof typeof UNIT] : 0;
  return isWait(ms) ? ms : null;
}
export function waitText(ms: number): string {
  const [n, unit] = ms % DAY === 0 ? [ms / DAY, "day"] : ms % UNIT.h === 0 ? [ms / UNIT.h, "hour"] : [Math.round(ms / UNIT.m), "minute"];
  return `${n} ${unit}${n === 1 ? "" : "s"}`;
}

/** One answer the group's vote gave, dated by when that vote closed. */
export interface GroupAnswer { yes: boolean; at: number }

/** The group's votes on an item: whether one is running, and every answer so far, oldest first. The last one counts now. */
export interface GroupVote { open: boolean; answers: GroupAnswer[] }

/** A tie or a vote nobody answered gives no answer, so it changes nothing. */
export function groupVoteFrom(votes: Array<{ open: boolean; closedAt: number; winners: string[] }>): GroupVote | undefined {
  if (!votes.length) return undefined;
  const answers = votes
    .filter((v) => !v.open && v.winners.length === 1 && (v.winners[0] === "Yes" || v.winners[0] === "No"))
    .map((v) => ({ yes: v.winners[0] === "Yes", at: v.closedAt }))
    .sort((a, b) => a.at - b.at || Number(b.yes) - Number(a.yes));   // closed together: the "no" is the later word
  return { open: votes.some((v) => v.open), answers };
}

/** A person: the dyncap anchor is who they are; the label is what they were called. */
export interface Person { anchor: string; label: string }

export interface Delegation {
  id: string;
  kind: DelegationKind;
  who: Person;
  what: string;
  /** The only answers allowed, when the proposer listed some. */
  options?: string[];
  mode: DelegationMode;
  /** With mode "wait": how long after somebody agrees it starts, in milliseconds. */
  wait?: number;
  by: Person;
  at: number;
  /** The group it belongs to; absent for an item of the whole room. */
  group?: string;
  /** The item this one changes, hands on or takes over. */
  from?: string;
}

/**
 * second    — I agree (kept once given).
 * objection — I object, or `on: false`, I withdraw it.
 * accept / decline / done — the assignee's own answer.
 */
export type Verb = "second" | "objection" | "accept" | "decline" | "done";

export interface Statement {
  item: string;
  verb: Verb;
  by: Person;
  at: number;
  on?: boolean;
  /** An objection's reason, a finished task's note, or a decision's answer. */
  text?: string;
  /** Heard from someone else's browser rather than from the person. */
  relayed?: boolean;
}

/** replaced: a later version of it stands. lapsed: another version of the same item stands, not this one. */
export type Status = "proposed" | "assigned" | "stopped" | "open" | "refused" | "done" | "replaced" | "lapsed";

export interface View {
  item: Delegation;
  status: Status;
  /** The assignee has said yes, by accepting, seconding or proposing it themselves. */
  accepted: boolean;
  seconds: Statement[];
  /** Standing objections. */
  objections: Statement[];
  decline?: Statement;
  /** Present only when status is done. */
  done?: Statement;
  /** Agreed, and it starts at this time unless somebody objects first. */
  startsAt?: number;
  /** The group's votes on it, if there were any. */
  vote?: GroupVote;
  /** Items that change or take over this one, oldest first. */
  next: Delegation[];
}

export const MAX_ITEMS = 500;
const MAX_TEXT = 500;
const MAX_OPTIONS = 20;
const ANCHOR = /^[0-9a-f]{64}$/;
const ID = /^[0-9a-f]{32}$/;

const clean = (v: unknown, max = MAX_TEXT): string =>
  typeof v === "string" ? v.replace(/\s+/g, " ").trim().slice(0, max) : "";

const time = (v: unknown): number => (typeof v === "number" && Number.isSafeInteger(v) && v > 0 ? v : 0);

function personFrom(v: unknown): Person | null {
  const o = v as Partial<Person> | null;
  if (!o || typeof o.anchor !== "string" || !ANCHOR.test(o.anchor)) return null;
  return { anchor: o.anchor, label: clean(o.label, 80) || o.anchor.slice(0, 8) };
}

function idOf(d: Omit<Delegation, "id">): string {
  const body = [d.kind, d.who.anchor, d.who.label, d.what, d.options ?? null, d.mode, d.by.anchor, d.by.label, d.at, d.group ?? null, d.from ?? null, ...(d.wait ? [d.wait] : [])];
  return bytesToHex(sha256(utf8ToBytes(JSON.stringify(body)))).slice(0, 32);
}

/** Normalise and name an item. Null when it can't be one. */
export function makeDelegation(d: Omit<Delegation, "id">): Delegation | null {
  const who = personFrom(d.who), by = personFrom(d.by);
  const what = clean(d.what), at = time(d.at);
  if (!who || !by || !what || !at) return null;
  if (d.kind !== "task" && d.kind !== "decision") return null;
  if (!Object.hasOwn(STRICT, d.mode)) return null;
  if (d.group !== undefined && (typeof d.group !== "string" || !d.group)) return null;
  if (d.mode === "vote" && !d.group) return null;   // only a group can vote for it
  if (d.mode === "wait" ? !isWait(d.wait) : d.wait !== undefined) return null;
  if (d.from !== undefined && !(typeof d.from === "string" && ID.test(d.from))) return null;
  const options = d.kind === "decision" && Array.isArray(d.options)
    ? [...new Set(d.options.map((o) => clean(o, 120)).filter(Boolean))].slice(0, MAX_OPTIONS) : [];
  const body: Omit<Delegation, "id"> = {
    kind: d.kind, who, what, mode: d.mode, by, at,
    ...(d.wait ? { wait: d.wait } : {}),
    ...(options.length ? { options } : {}),
    ...(d.group ? { group: d.group } : {}),
    ...(d.from ? { from: d.from } : {}),
  };
  return { id: idOf(body), ...body };
}

/** An item from another browser: the id must match what it says. */
export function delegationFrom(raw: unknown): Delegation | null {
  if (!raw || typeof raw !== "object") return null;
  const made = makeDelegation(raw as Delegation);
  return made && made.id === (raw as Delegation).id ? made : null;
}

export function statementFrom(raw: unknown): Statement | null {
  const o = raw as Partial<Statement> | null;
  if (!o || typeof o !== "object") return null;
  const by = personFrom(o.by), at = time(o.at);
  if (!by || !at || typeof o.item !== "string" || !ID.test(o.item)) return null;
  if (!["second", "objection", "accept", "decline", "done"].includes(String(o.verb))) return null;
  const text = clean(o.text);
  return {
    item: o.item, verb: o.verb as Verb, by, at,
    ...(o.verb === "objection" ? { on: o.on !== false } : {}),
    ...(text ? { text } : {}),
    ...(o.relayed ? { relayed: true } : {}),
  };
}

/** Whether a statement can be made at all: right person, right answer. */
export function allowed(item: Delegation, s: Statement): boolean {
  if (s.verb === "second") return s.by.anchor !== item.by.anchor;
  if (s.verb === "objection") return true;
  if (s.by.anchor !== item.who.anchor) return false;
  if (s.verb !== "done" || item.kind === "task") return true;
  return !!s.text && (!item.options || item.options.includes(s.text));
}

// The assignee's three verbs share one slot: done beats decline beats accept,
// so two of them arriving in either order give the same answer.
const RANK: Partial<Record<Verb, number>> = { accept: 1, decline: 2, done: 3 };
const slotOf = (s: Statement): string => `${s.by.anchor}|${RANK[s.verb] ? "assignee" : s.verb}`;
const tie = (s: Statement): string => JSON.stringify([s.verb, s.on ?? null, s.text ?? "", s.by.label]);

/** Does `s` replace `held` in the slot they share? Never depends on arrival order. */
function supersedes(s: Statement, held: Statement): boolean {
  // What the person said themselves replaces somebody else's account of it.
  if (!!s.relayed !== !!held.relayed && s.verb === held.verb && s.at === held.at) return !s.relayed;
  if (s.verb === "objection") return s.at !== held.at ? s.at > held.at : tie(s) > tie(held);
  const r = (RANK[s.verb] ?? 0) - (RANK[held.verb] ?? 0);
  if (r) return r > 0;
  return s.at !== held.at ? s.at < held.at : tie(s) > tie(held);   // first word stands
}

export class DelegationBook {
  readonly items = new Map<string, Delegation>();
  /** Where the group's votes on an item are looked up; the room sets it. */
  votes: (item: Delegation) => GroupVote | undefined = () => undefined;
  /** The time now, for items that wait. */
  now: () => number = Date.now;
  /** Items that name another as the one they came from. */
  private readonly after = new Map<string, Set<Delegation>>();
  private readonly said = new Map<string, Map<string, Statement>>();

  /** True when it was new. */
  add(item: Delegation): boolean {
    if (this.items.has(item.id) || this.items.size >= MAX_ITEMS) return false;
    this.items.set(item.id, item);
    if (item.from) this.after.set(item.from, (this.after.get(item.from) ?? new Set()).add(item));
    return true;
  }

  /** True when it changed what is known. Statements for an unknown item are refused. */
  state(s: Statement): boolean {
    const item = this.items.get(s.item);
    if (!item || !allowed(item, s)) return false;
    let slots = this.said.get(s.item);
    if (!slots) { slots = new Map(); this.said.set(s.item, slots); }
    const key = slotOf(s), held = slots.get(key);
    if (held && !supersedes(s, held)) return false;
    slots.set(key, s);
    return true;
  }

  /** What `anchor` last said in this slot, so a new statement can be dated after it. */
  heldFrom(id: string, anchor: string, verb: Verb): Statement | undefined {
    return this.said.get(id)?.get(slotOf({ item: id, verb, by: { anchor, label: "" }, at: 1 }));
  }

  statements(id?: string): Statement[] {
    const maps = id ? [this.said.get(id)] : [...this.said.values()];
    return maps.flatMap((m) => (m ? [...m.values()] : []));
  }

  /** False when other versions need it to tell which of them stands; hide it instead. */
  remove(id: string): boolean {
    const item = this.items.get(id);
    if (item && ((item.from && this.items.has(item.from)) || this.after.get(id)?.size)) return false;
    this.items.delete(id);
    this.said.delete(id);
    if (item?.from) this.after.get(item.from)?.delete(item);
    return true;
  }

  view(id: string): View | null {
    const item = this.items.get(id);
    if (!item) return null;
    const byTime = (a: Statement, b: Statement) => a.at - b.at || (a.by.anchor < b.by.anchor ? -1 : 1);
    const all = this.statements(id).sort(byTime);
    const seconds = all.filter((s) => s.verb === "second");
    const objections = all.filter((s) => s.verb === "objection" && s.on);
    const mine = all.find((s) => RANK[s.verb]);
    const decline = mine?.verb === "decline" ? mine : undefined;
    const vote = this.votes(item), decided = vote?.answers.at(-1);
    const next = this.versionsOf(item);
    const stands = this.standing(id);
    const done = stands === id && this.doneAt(item) !== undefined ? mine : undefined;
    const status: Status = stands === undefined ? "lapsed" : done ? "done" : stands !== id ? "replaced" : decline ? "open"
      : decided && !decided.yes ? "refused" : objections.length && !decided ? "stopped" : this.agreedAt(item) !== undefined ? "assigned" : "proposed";
    const due = status === "proposed" && !decided ? this.dueAt(item) : undefined;
    const accepted = !decline && (item.by.anchor === item.who.anchor || !!mine
      || seconds.some((s) => s.by.anchor === item.who.anchor));
    return { item, status, accepted, seconds, objections, ...(decline ? { decline } : {}), ...(done ? { done } : {}), ...(due ? { startsAt: due } : {}), ...(vote ? { vote } : {}), next };
  }

  /**
   * Since when it has been agreed, as things stood at `asOf`; undefined while it
   * isn't. A "no" from the group ends what was agreed before it, so only a "yes"
   * after it counts again. What came later never changes the answer for an earlier time.
   */
  private agreedAt(item: Delegation, asOf = Infinity): number | undefined {
    const answers = (this.votes(item)?.answers ?? []).filter((v) => v.at <= asOf);
    const no = answers.map((v) => v.yes).lastIndexOf(false);
    const times = answers.slice(no + 1).map((v) => v.at);
    if (no < 0) times.push(...this.agreements(item).filter((t) => t <= asOf));
    return times.length ? Math.min(...times) : undefined;
  }

  /** The times it was agreed without a vote. */
  private agreements(item: Delegation): number[] {
    if (item.mode === "go") return [item.at];
    if (item.mode === "second") return this.seconds(item);
    // An objection made before the time was up, and still standing, means it never started.
    const due = this.dueAt(item);
    return due === undefined || due > this.now()
      || this.statements(item.id).some((s) => s.verb === "objection" && s.on && s.at <= due) ? [] : [due];
  }

  private seconds(item: Delegation): number[] {
    return this.statements(item.id).filter((s) => s.verb === "second").map((s) => s.at);
  }

  /** When an item that waits has waited long enough: counted from the first person to agree. */
  private dueAt(item: Delegation): number | undefined {
    const seconds = item.mode === "wait" ? this.seconds(item) : [];
    return seconds.length ? Math.min(...seconds) + item.wait! : undefined;
  }

  /**
   * When it was finished: when the person said so or, if it wasn't agreed yet,
   * when it then was. Finished work keeps standing whatever the group votes
   * later; a "no" or an objection counts against it only if it came first. A
   * "yes" settles any objection.
   */
  private doneAt(item: Delegation): number | undefined {
    const all = this.statements(item.id), done = all.find((s) => s.verb === "done");
    if (!done) return undefined;
    const answers = this.votes(item)?.answers ?? [];
    return [done.at, ...[...this.agreements(item), ...answers.map((v) => v.at)].filter((t) => t > done.at)]
      .sort((a, b) => a - b)
      .find((t) => this.agreedAt(item, t) !== undefined
        && (answers.some((v) => v.at <= t) || !all.some((s) => s.verb === "objection" && s.on && s.at <= t)));
  }

  /** Versions that may take over: from its proposer, the person named, or anyone once it was handed back. Oldest first. */
  private versionsOf(item: Delegation): Delegation[] {
    const back = this.statements(item.id).some((s) => s.verb === "decline");
    return [...(this.after.get(item.id) ?? [])]
      .filter((n) => n.group === item.group && (back || n.by.anchor === item.by.anchor || n.by.anchor === item.who.anchor))
      .sort((a, b) => a.at - b.at || (a.id < b.id ? -1 : 1));
  }

  /** When this version, or one that grew from it, was first agreed. */
  private takenAt(item: Delegation): number | undefined {
    const times = [this.agreedAt(item, this.doneAt(item)), ...this.versionsOf(item).map((n) => this.takenAt(n))].filter((t) => t !== undefined);
    return times.length ? Math.min(...times) : undefined;
  }

  /**
   * Which one stands when an item was finished, changed or passed on more than
   * once: whatever happened first, its own finish or a version being agreed.
   * Equal times go to the finish, then the lower id. Its own id while neither has happened.
   */
  private winner(item: Delegation): string {
    let best = { id: item.id, at: this.doneAt(item) ?? Infinity };
    for (const n of this.versionsOf(item)) {
      const at = this.takenAt(n);
      if (at !== undefined && (at < best.at || (at === best.at && best.id !== item.id && n.id < best.id))) best = { id: n.id, at };
    }
    return best.id;
  }

  /** Its own id when it is the one that stands, a version's id when that took over, undefined when another line did. */
  private standing(id: string): string | undefined {
    const item = this.items.get(id)!;
    for (let n = item, up = this.items.get(n.from ?? ""); up; n = up, up = this.items.get(n.from ?? "")) {
      if (!this.versionsOf(up).includes(n)) return undefined;
      const w = this.winner(up);
      // Until something is agreed, every version is still on offer.
      if (w !== n.id && (w !== up.id || this.doneAt(up) !== undefined)) return undefined;
    }
    return this.winner(item);
  }

  /** Unfinished items: yours, then waiting for a second, then stopped, then the rest. */
  openList(me: string): View[] {
    const rank = (v: View): number => {
      if (v.item.who.anchor === me && (v.status === "assigned" || v.status === "proposed")) return 0;
      return { proposed: 1, open: 1, stopped: 2, assigned: 3, done: 4, replaced: 4, lapsed: 4, refused: 4 }[v.status];
    };
    return [...this.items.keys()].map((id) => this.view(id)!)
      .filter((v) => !["done", "replaced", "lapsed", "refused"].includes(v.status))
      .sort((a, b) => rank(a) - rank(b) || b.item.at - a.item.at || (a.item.id < b.item.id ? -1 : 1));
  }

  toJSON(): { items: Delegation[]; statements: Statement[] } {
    return { items: [...this.items.values()], statements: this.statements() };
  }

  static from(raw: unknown): DelegationBook {
    const book = new DelegationBook();
    const o = (raw ?? {}) as { items?: unknown; statements?: unknown };
    for (const i of Array.isArray(o.items) ? o.items : []) { const d = delegationFrom(i); if (d) book.add(d); }
    for (const i of Array.isArray(o.statements) ? o.statements : []) { const s = statementFrom(i); if (s) book.state(s); }
    return book;
  }
}

export type Action = Verb | "withdraw" | "take" | "pass" | "change" | "vote";

/** What `me` can do now. The buttons and the commands both ask here. */
export function actionsFor(v: View, me: string): Action[] {
  const out: Action[] = [];
  const mine = v.item.who.anchor === me, objected = v.objections.some((o) => o.by.anchor === me);
  if (v.status === "done" || v.status === "replaced" || v.status === "lapsed") return out;
  if (v.status === "open") return [mine ? "pass" : "take"];
  const settled = !!v.vote?.answers.length;
  const byVote = v.item.mode === "vote" || settled;
  if (v.status === "refused") return v.vote?.open ? out : ["vote"];
  // Once one person has agreed to an item that waits, only the person named has more to say to it.
  if (v.status === "proposed" && !byVote && v.item.by.anchor !== me && (!v.startsAt || (mine && !v.accepted))) out.push("second");
  if (mine && v.status === "assigned") out.push("done");
  if (mine && !v.accepted && v.status === "assigned") out.push("accept");
  if (mine && v.status !== "stopped") out.push("pass");
  if (mine) out.push("decline");
  // Where the group votes, a "no" is a vote rather than an objection.
  if (objected && !settled) out.push("withdraw");
  else if (!byVote) out.push("objection");
  if (v.item.group && !v.vote?.open) out.push("vote");
  if (mine || v.item.by.anchor === me) out.push("change");
  return out;
}

export interface Request {
  who: string; kind: DelegationKind; what: string; options?: string[];
  group?: string; go?: boolean; vote?: boolean; wait?: number;
}

/**
 * "Ana to book the hall" · "Ana decides the hall | Oak Room, Library" ·
 * "in Garden: me to bring chairs" · --go starts it at once, --wait 2h leaves time to object, --vote asks the group.
 */
export function parseRequest(text: string): Request | null {
  let rest = text.trim(), go = false, vote = false, group: string | undefined, wait: number | null | undefined;
  rest = rest.replace(/(^|\s)--wait(?:[ =](\d+\s?[a-z]+))?(?=\s|$)/gi, (_m, _s, t) => { wait = parseWait(t ?? ""); return ""; }).trim();
  if (wait === null) return null;
  rest = rest.replace(/(^|\s)--(go|vote)(?=\s|$)/g, (_m, _s, f) => { if (f === "go") go = true; else vote = true; return ""; }).trim();
  const g = /^in\s+([^:]+):\s*(.+)$/is.exec(rest);
  if (g) { group = g[1].trim(); rest = g[2]; }
  const m = /^@?(.+?)\s+(to\s+decide|decides?|to)\s+(.+)$/is.exec(rest);
  if (!m) return null;
  const kind: DelegationKind = /decide/i.test(m[2]) ? "decision" : "task";
  let what = m[3].trim(), options: string[] | undefined;
  const bar = what.indexOf("|");
  if (kind === "decision" && bar >= 0) {
    options = what.slice(bar + 1).split(",").map((s) => s.trim()).filter(Boolean);
    what = what.slice(0, bar).trim();
  }
  if (!what) return null;
  return { who: m[1].trim(), kind, what, ...(options?.length ? { options } : {}), ...(group ? { group } : {}), ...(go ? { go } : {}), ...(vote ? { vote } : {}), ...(wait ? { wait } : {}) };
}

/** Wording from elsewhere, made safe to put in a one-line request: `|` starts the choices. */
export const plainWords = (text: string): string => text.replace(/[|\s]+/g, " ").trim();

/** A decision as something to do: "Decision: Where? — winner: Library" → "carry out: Where? — Library". */
export const taskFromDecision = (text: string): string =>
  `carry out: ${plainWords(text).replace(/^Decision:\s*/i, "").replace(/ — winner: (?!.* — winner: )/, " — ")}`;

export const headline = (d: Delegation): string =>
  `${d.who.label} ${d.kind === "decision" ? "decides" : "to"} ${d.what}`;

/** A finished decision, as the sentence that goes in the group's decisions. */
export const decisionText = (v: View): string =>
  v.done && v.item.kind === "decision"
    ? `${v.item.what}: ${v.done.text}, decided by ${v.item.who.label} for the ${v.item.group ? "group" : "room"}` : "";
