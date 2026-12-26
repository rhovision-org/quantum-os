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
/** go: assigned at once. second: when another person agrees. vote: when the group votes for it. */
export type DelegationMode = "go" | "second" | "vote";
const STRICT: Record<DelegationMode, number> = { go: 0, second: 1, vote: 2 };
/** Is `mode` easier to start than `than`? A group's setting is the loosest its items may be. */
export const looser = (mode: DelegationMode, than: DelegationMode): boolean => STRICT[mode] < STRICT[than];

/** What the group's votes on an item have said: whether one is running, and the latest answer. */
export interface GroupVote { open: boolean; decided?: { yes: boolean; at: number } }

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

export type Status = "proposed" | "assigned" | "stopped" | "open" | "refused" | "done" | "replaced";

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
  const body = [d.kind, d.who.anchor, d.who.label, d.what, d.options ?? null, d.mode, d.by.anchor, d.by.label, d.at, d.group ?? null, d.from ?? null];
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
  if (d.from !== undefined && !(typeof d.from === "string" && ID.test(d.from))) return null;
  const options = d.kind === "decision" && Array.isArray(d.options)
    ? [...new Set(d.options.map((o) => clean(o, 120)).filter(Boolean))].slice(0, MAX_OPTIONS) : [];
  const body: Omit<Delegation, "id"> = {
    kind: d.kind, who, what, mode: d.mode, by, at,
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
  private readonly said = new Map<string, Map<string, Statement>>();

  /** True when it was new. */
  add(item: Delegation): boolean {
    if (this.items.has(item.id) || this.items.size >= MAX_ITEMS) return false;
    this.items.set(item.id, item);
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

  remove(id: string): void { this.items.delete(id); this.said.delete(id); }

  view(id: string): View | null {
    const item = this.items.get(id);
    if (!item) return null;
    const byTime = (a: Statement, b: Statement) => a.at - b.at || (a.by.anchor < b.by.anchor ? -1 : 1);
    const all = this.statements(id).sort(byTime);
    const seconds = all.filter((s) => s.verb === "second");
    const objections = all.filter((s) => s.verb === "objection" && s.on);
    const mine = all.find((s) => RANK[s.verb]);
    const decline = mine?.verb === "decline" ? mine : undefined;
    const vote = this.votes(item), decided = vote?.decided;
    const agreed = decided?.yes || item.mode === "go" || (item.mode === "second" && seconds.length > 0);
    // Finished work stands; an objection or a "no" counts against it only if it came first.
    // A "yes" from the group settles any objection.
    const done = mine?.verb === "done" && agreed
      && (decided ? decided.yes || mine.at < decided.at : !objections.some((o) => o.at <= mine.at)) ? mine : undefined;
    const next = [...this.items.values()]
      .filter((n) => n.from === id && n.group === item.group
        && (decline || n.by.anchor === item.by.anchor || n.by.anchor === item.who.anchor))
      .sort((a, b) => a.at - b.at || (a.id < b.id ? -1 : 1));
    // A change takes over only once it is itself agreed.
    const taken = next.some((n) => { const s = this.view(n.id)?.status; return s === "assigned" || s === "done" || s === "replaced"; });
    const status: Status = done ? "done" : taken ? "replaced" : decline ? "open"
      : decided && !decided.yes ? "refused" : objections.length && !decided ? "stopped" : agreed ? "assigned" : "proposed";
    const accepted = !decline && (item.by.anchor === item.who.anchor || !!mine
      || seconds.some((s) => s.by.anchor === item.who.anchor));
    return { item, status, accepted, seconds, objections, ...(decline ? { decline } : {}), ...(done ? { done } : {}), ...(vote ? { vote } : {}), next };
  }

  /** Unfinished items: yours, then waiting for a second, then stopped, then the rest. */
  openList(me: string): View[] {
    const rank = (v: View): number => {
      if (v.item.who.anchor === me && (v.status === "assigned" || v.status === "proposed")) return 0;
      return { proposed: 1, open: 1, stopped: 2, assigned: 3, refused: 4, done: 4, replaced: 4 }[v.status];
    };
    return [...this.items.keys()].map((id) => this.view(id)!)
      .filter((v) => v.status !== "done" && v.status !== "replaced" && v.status !== "refused")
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

export type Action = Verb | "withdraw" | "take" | "change" | "vote";

/** What `me` can do now. The buttons and the commands both ask here. */
export function actionsFor(v: View, me: string): Action[] {
  const out: Action[] = [];
  const mine = v.item.who.anchor === me, objected = v.objections.some((o) => o.by.anchor === me);
  if (v.status === "done" || v.status === "replaced") return out;
  if (v.status === "open") return mine ? out : ["take"];
  const settled = !!v.vote?.decided;
  const byVote = v.item.mode === "vote" || settled;
  if (v.status === "refused") return v.vote?.open ? out : ["vote"];
  if (v.status === "proposed" && !byVote && v.item.by.anchor !== me) out.push("second");
  if (mine && v.status === "assigned") out.push("done");
  if (mine && !v.accepted && v.status === "assigned") out.push("accept");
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
  group?: string; go?: boolean; vote?: boolean;
}

/**
 * "Ana to book the hall" · "Ana decides the hall | Oak Room, Library" ·
 * "in Garden: me to bring chairs" · --go starts it at once, --vote asks the group.
 */
export function parseRequest(text: string): Request | null {
  let rest = text.trim(), go = false, vote = false, group: string | undefined;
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
  return { who: m[1].trim(), kind, what, ...(options?.length ? { options } : {}), ...(group ? { group } : {}), ...(go ? { go } : {}), ...(vote ? { vote } : {}) };
}

export const headline = (d: Delegation): string =>
  `${d.who.label} ${d.kind === "decision" ? "decides" : "to"} ${d.what}`;

/** A finished decision, as the sentence that goes in the group's decisions. */
export const decisionText = (v: View): string =>
  v.done && v.item.kind === "decision"
    ? `${v.item.what}: ${v.done.text}, decided by ${v.item.who.label} for the ${v.item.group ? "group" : "room"}` : "";
