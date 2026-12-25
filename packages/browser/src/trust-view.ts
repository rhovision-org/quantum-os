// trust-view.ts — your own ratings, and your own view (quantum-os#484 steps 3–4).
//
// Anyone can rate anything, freely: a person, a file, a group or a claim. A
// rating is always the rater's own opinion. It never lets anyone in, unlocks a
// command or changes a vote (step 1 keeps group votes at one member, one vote).
//
// Your ratings live in this browser, keyed by your dyncap anchor, and serve
// every room (one list). They leave it only when you publish one, and a
// published rating always goes out under your own name.
//
// Your VIEW is worked out from your ratings and the published ratings of the
// people you trust, with you as the root. It is the same rule as gov.ts
// `trustLevels`: a person you trust at level L lends at most L - 1 to what they
// rate. Nobody's view replaces yours, and nobody starts with trust: what you
// have not rated, and nobody you trust has, is "not rated yet" (zero means
// new, not bad).
//
// Pure: storage is injected, no DOM, no network. test/trust-view.test.mjs.

export const RATING_MAX = 5;

export type SubjectKind = "person" | "file" | "group" | "claim";
export const SUBJECT_KINDS: readonly SubjectKind[] = ["person", "file", "group", "claim"];

/** What is rated. A person is their dyncap anchor, never a name or a peer id. */
export interface Subject { kind: SubjectKind; id: string; label: string }

export interface MyRating extends Subject {
  value: number;               // 1..RATING_MAX (clearing deletes the row)
  note?: string;               // private, never published
  at: number;
  /** Where this came from, when not rated here directly (e.g. "/gov trust in Team"). */
  from?: string;
  /** Rooms this rating has been published to (room ids). */
  publishedTo?: string[];
}

/** A rating someone published, as this browser heard it. `rater` is their anchor. */
export interface HeardRating extends Subject {
  rater: string;
  /** Who gave it: a person (their anchor, the default) or a group (its id), whose
   *  closed rating vote counts like a person's published rating (#484). */
  raterKind?: "person" | "group";
  raterLabel: string;
  bot?: boolean;
  /** Why, in the rater's words (#484 step 11). A bot must give one; a person may. */
  reason?: string;
  value: number;
  at: number;
  room: string;
}

export interface RatingStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

export const subjectKey = (s: Pick<Subject, "kind" | "id">): string => `${s.kind}:${s.id}`;

const ANCHOR = /^[0-9a-f]{64}$/;
const clampValue = (v: unknown): number | null => {
  const n = Math.round(Number(v));
  return Number.isFinite(n) && n >= 1 && n <= RATING_MAX ? n : null;
};

/** A subject from the wire or storage, or null. A person must be an anchor. */
export function subjectFrom(raw: unknown): Subject | null {
  const o = raw as Partial<Subject> | null;
  if (!o || typeof o !== "object") return null;
  if (!SUBJECT_KINDS.includes(o.kind as SubjectKind)) return null;
  const id = typeof o.id === "string" ? o.id.trim() : "";
  if (!id || id.length > 200) return null;
  if (o.kind === "person" && !ANCHOR.test(id)) return null;
  const label = typeof o.label === "string" && o.label.trim() ? o.label.trim().slice(0, 120) : id.slice(0, 12);
  return { kind: o.kind as SubjectKind, id, label };
}

/** A published rating from a peer, checked. `rater` comes from the verified dyncap chain, never the body. */
export function heardFrom(body: Record<string, unknown>, rater: string, raterLabel: string, room: string, bot = false): HeardRating | null {
  if (!ANCHOR.test(rater)) return null;
  const s = subjectFrom(body.subject);
  const value = clampValue(body.value);
  if (!s || value === null) return null;
  if (s.kind === "person" && s.id === rater) return null;        // nobody rates themselves
  const reason = typeof body.reason === "string" ? body.reason.trim().slice(0, 300) : "";
  if (bot && !reason) return null;                               // a bot gives the reason for each rating
  const at = typeof body.at === "number" && Number.isFinite(body.at) ? body.at : Date.now();
  return { ...s, rater, raterLabel: raterLabel.slice(0, 120), bot, value, at, room, ...(reason ? { reason } : {}) };
}

/** Your own ratings, private to this browser and this identity. */
export class RatingStore {
  private readonly key: string;
  private rows = new Map<string, MyRating>();

  constructor(private readonly storage: RatingStorage, anchor: string) {
    this.key = `qos-ratings:${anchor}`;
    try {
      const raw = JSON.parse(storage.getItem(this.key) ?? "[]");
      for (const r of Array.isArray(raw) ? raw : []) {
        const s = subjectFrom(r); const value = clampValue(r?.value);
        if (!s || value === null) continue;
        this.rows.set(subjectKey(s), {
          ...s, value, at: typeof r.at === "number" ? r.at : 0,
          ...(typeof r.note === "string" && r.note ? { note: r.note.slice(0, 500) } : {}),
          ...(typeof r.from === "string" && r.from ? { from: r.from.slice(0, 120) } : {}),
          ...(Array.isArray(r.publishedTo) ? { publishedTo: r.publishedTo.filter((x: unknown) => typeof x === "string") } : {}),
        });
      }
    } catch { /* a corrupt store reads as empty rather than throwing */ }
  }

  private save(): void {
    try { this.storage.setItem(this.key, JSON.stringify([...this.rows.values()])); } catch { /* storage refused */ }
  }

  get(s: Pick<Subject, "kind" | "id">): MyRating | undefined { return this.rows.get(subjectKey(s)); }
  list(): MyRating[] { return [...this.rows.values()].sort((a, b) => b.at - a.at); }

  /** Rate (1..5) or clear (0). A note of "" removes the note; undefined keeps it. */
  set(s: Subject, value: number, note?: string, now = Date.now()): MyRating | null {
    const k = subjectKey(s);
    if (Math.round(value) === 0) { this.rows.delete(k); this.save(); return null; }
    const v = clampValue(value); if (v === null) return this.rows.get(k) ?? null;
    const cur = this.rows.get(k);
    const row: MyRating = { kind: s.kind, id: s.id, label: s.label || cur?.label || s.id.slice(0, 12), value: v, at: now };
    const n = note === undefined ? cur?.note : note.trim().slice(0, 500);
    if (n) row.note = n;
    if (cur?.publishedTo?.length) row.publishedTo = cur.publishedTo;
    this.rows.set(k, row); this.save();
    return row;
  }

  markPublished(s: Pick<Subject, "kind" | "id">, room: string, on: boolean): void {
    const r = this.rows.get(subjectKey(s)); if (!r) return;
    const set = new Set(r.publishedTo ?? []);
    if (on) set.add(room); else set.delete(room);
    if (set.size) r.publishedTo = [...set]; else delete r.publishedTo;
    this.save();
  }

  /**
   * Bring in ratings you already gave with `/gov trust`. Matched by anchor,
   * never by name; someone you already rated here keeps your rating (you never
   * rate the same person twice). Returns how many were added.
   */
  importExisting(entries: Array<{ anchor?: string; label: string; value: number; from: string }>, now = Date.now()): number {
    let added = 0;
    for (const e of entries) {
      if (!e.anchor || !ANCHOR.test(e.anchor)) continue;
      const v = clampValue(e.value); if (v === null) continue;
      const k = subjectKey({ kind: "person", id: e.anchor });
      if (this.rows.has(k)) continue;
      this.rows.set(k, { kind: "person", id: e.anchor, label: e.label.slice(0, 120), value: v, at: now, from: e.from.slice(0, 120) });
      added++;
    }
    if (added) this.save();
    return added;
  }
}

/** Published ratings this browser has heard, latest per (rater, subject). */
export class HeardStore {
  private readonly key = "qos-heard-ratings";
  private rows = new Map<string, HeardRating>();
  private static id = (r: Pick<HeardRating, "rater" | "kind" | "id">) => `${r.rater}|${r.kind}:${r.id}`;

  constructor(private readonly storage: RatingStorage, private readonly cap = 2000) {
    try {
      const raw = JSON.parse(storage.getItem(this.key) ?? "[]");
      for (const r of Array.isArray(raw) ? raw : []) {
        const h = heardFrom(r, String(r?.rater ?? ""), String(r?.raterLabel ?? ""), String(r?.room ?? ""), !!r?.bot);
        if (h) this.rows.set(HeardStore.id(h), { ...h, at: typeof r.at === "number" ? r.at : 0 });
      }
    } catch { /* empty */ }
  }
  private save(): void {
    const all = [...this.rows.values()].sort((a, b) => b.at - a.at).slice(0, this.cap);
    this.rows = new Map(all.map((r) => [HeardStore.id(r), r]));
    try { this.storage.setItem(this.key, JSON.stringify(all)); } catch { /* refused */ }
  }
  /** Keep a published rating if it is newer than the one held. Returns true if kept. */
  add(r: HeardRating): boolean {
    const id = HeardStore.id(r); const cur = this.rows.get(id);
    if (cur && cur.at >= r.at) return false;
    this.rows.set(id, r); this.save(); return true;
  }
  /** A rater withdrew their rating. Only the rater's own withdrawal reaches here. */
  withdraw(rater: string, s: Pick<Subject, "kind" | "id">, at: number): boolean {
    const id = HeardStore.id({ rater, ...s }); const cur = this.rows.get(id);
    if (!cur || cur.at > at) return false;
    this.rows.delete(id); this.save(); return true;
  }
  list(): HeardRating[] { return [...this.rows.values()]; }
  about(s: Pick<Subject, "kind" | "id">): HeardRating[] {
    return this.list().filter((r) => r.kind === s.kind && r.id === s.id).sort((a, b) => b.value - a.value || b.at - a.at);
  }
}

export interface ViewEntry {
  level: number;              // 0 = not rated yet
  reason: string;
  direct: boolean;
}

/**
 * Your view of every subject anyone you can see has rated. You are the root:
 * your own rating stands as given; a published rating from someone you trust
 * at level L counts at most L - 1. Increasing fixed point, so a chain of trust
 * reaches as far as it earns and no further. Bots are counted like anyone, and
 * named as bots in the reason.
 *
 * A group is rated like anyone (Jim, 2026-12-25): its decided ratings count
 * like a person's published ones, at most its own level − 1, and its level
 * comes only from people outside it — `membersOf(groupId)` names the anchors
 * whose ratings of that group are not counted, yours included.
 */
export function viewOf(
  mine: MyRating[], heard: HeardRating[], me: string,
  membersOf: (groupId: string) => ReadonlySet<string> = () => new Set(),
): Map<string, ViewEntry> {
  const level = new Map<string, number>();
  const why = new Map<string, ViewEntry>();
  const insider = (subject: Pick<Subject, "kind" | "id">, rater: string, raterKind?: string) =>
    subject.kind === "group" && ((raterKind ?? "person") === "group" ? rater === subject.id : membersOf(subject.id).has(rater));
  for (const r of mine) {
    if (insider(r, me)) {
      why.set(subjectKey(r), { level: 0, direct: false,
        reason: `your own rating, ${r.value}, isn't counted: you are in this group, and a group is rated from outside it` });
      continue;
    }
    level.set(subjectKey(r), r.value);
    why.set(subjectKey(r), { level: r.value, direct: true,
      reason: r.from ? `${r.value}, your own rating (${r.from})` : `${r.value}, your own rating` });
  }
  const raterKey = (h: HeardRating) => `${h.raterKind ?? "person"}:${h.rater}`;
  const raterLevel = (h: HeardRating) => (h.raterKind ?? "person") === "person" && h.rater === me ? RATING_MAX + 1 : (level.get(raterKey(h)) ?? 0);
  const labelOf = (h: HeardRating) => mine.find((r) => subjectKey(r) === raterKey(h))?.label ?? h.raterLabel;
  for (let round = 0; round <= RATING_MAX + 1; round++) {
    let changed = false;
    for (const h of heard) {
      const k = subjectKey(h);
      if (why.get(k)?.direct) continue;                 // your own rating is your view
      if (h.kind === "person" && h.id === me) continue; // your view of yourself is not computed
      if (insider(h, h.rater, h.raterKind)) continue;   // a group is rated from outside it
      const rl = raterLevel(h);
      const v = Math.min(h.value, rl - 1);
      if (v <= 0 || v <= (level.get(k) ?? 0)) continue;
      level.set(k, v);
      const who = labelOf(h) + (h.bot ? " (a bot)" : "") + (h.raterKind === "group" ? " (a group's decision)" : "");
      const via = why.get(raterKey(h))?.direct ? `you gave ${labelOf(h)} ${rl}` : `you trust ${labelOf(h)} at ${rl}`;
      why.set(k, { level: v, direct: false, reason: `${v}, because ${via} and ${who} gave this ${h.value}${h.reason ? `: “${h.reason}”` : ""}` });
      changed = true;
    }
    if (!changed) break;
  }
  return why;
}

/** The plain line for one subject. */
export function viewLine(view: Map<string, ViewEntry>, s: Pick<Subject, "kind" | "id">): string {
  const e = view.get(subjectKey(s));
  return e ? e.reason : "not rated yet";
}
