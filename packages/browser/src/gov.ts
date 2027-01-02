// Pure governance module — groups, members, issues, and the liquid-democracy
// delegation resolver. No DOM, no storage, no app imports (mirrors polls.ts).
//
// Liquid democracy, governing rule (per issue): if a member casts a ballot their
// own vote counts (it overrides delegation); if they do NOT vote, their vote is
// cast by their standing delegate — transitively, flowing along delegation edges
// to whoever ultimately voted. A chain that reaches no direct voter, or loops,
// abstains. resolveWeights() turns (members, delegations, directVoters) into the
// per-direct-voter weight that feeds the (weighted) poll tally — a deterministic,
// joiner-local computation every peer reproduces from the signed graph it holds.

export type Role = "admin" | "member";
export type IssueStatus = "open" | "closed";

// `anchor` is the member's durable dyncap anchor (SHA-256(seed)), the identity
// that survives across browsers — recorded so membership follows the *identity*,
// not the ephemeral per-tab peerId. Optional for backward compatibility with
// groups created before identity recovery; self-asserted when the member signs.
// `revAddr` is the member's REV address, which is the id the ON-CHAIN
// governance contracts key every row by (rgov-core.js derives it from the
// caller's deployer id and never accepts it as an argument). A room knows
// peerIds and dyncap anchors, not chain addresses, so a member who wants their
// delegations and ratings mirrored on chain publishes theirs here — self-signed
// and self-asserted, like `anchor`. Without it a delegation cannot be pushed,
// because the delegate would have no on-chain name to point at.
import type { DelegationMode, Start } from "./delegation.js";
import type { MembershipLog } from "./group-membership.js";

export interface Member {
  peerId: string; role: Role; label: string; at: number; anchor?: string; revAddr?: string;
  roomKey?: string; admission?: string;
}

/**
 * Where a group's on-chain governance lives: one registry uri per contract.
 *
 * Recorded rather than derived, exactly as `Group.uri` and `Group.locker` are —
 * the deploy happened in someone's browser with someone's key, and only they
 * can say where it landed. Three uris rather than one because the three
 * contracts upgrade separately; a directory registration replaces this later
 * with a single constant and three names.
 */
export interface ChainRefs {
  inbox?: string; group?: string; issue?: string;
  /** Last independently read-back success-charter/1 handoff, not approval. */
  charterHash?: string;
  charterProposalId?: string;
  charterIssueUri?: string;
}

// A member's password-encrypted identity, replicated in the group so they can
// recover it (with the password) by rejoining the group's room in a new browser.
// `blob` is a `qos-vault:v1:…` string (vault.ts); keyed in Group.vaults by a
// public, user-chosen `handle` (what the recovering user types). `anchor` binds
// the vault to the identity inside it (first-write-wins by handle, overwrite
// only by the same anchor — the lemma squatting rule).
export interface VaultRecord { handle: string; anchor: string; blob: string; at: number }
export interface Delegation { delegate: string; at: number; fromAdmission?: string; toAdmission?: string }
export interface Issue {
  id: string; title: string; by: string; at: number; status: IssueStatus; pollId?: string;
  /** A vote on one of the group's own rules (#484): its winner, once closed, is the rule. */
  rule?: RuleIssueKind;
  /** A question asking the group to rate something (#484 step 5). Once its vote
   *  closes, the weighted median of the ballots is the group's rating. */
  subject?: RatedSubject;
  /** How its rating is worked out; absent = the weighted median (questions from before the choice). */
  ratingMethod?: RatingMethod;
  /** How open the group was when this was asked, fixed at open (#484 step 8). Absent = open. */
  openness?: GroupOpenness;
  /** The vote is on whether this delegated task or decision goes ahead (delegation.ts id). */
  delegation?: string;
  /** Kept for the group's members (#484 step 10): no vote delegated outside counts on it. */
  membersOnly?: true;
  /** Another group asked this one to decide it, and its answer goes back there (#484 step 10). */
  askedBy?: { group: string; groupName: string; issueId: string };
}

/**
 * How open a group is to people who aren't its members (#484 step 8). Members
 * always see how their own group decides. Open is the default (Jim: a
 * transparent group shows its running votes; maximum autonomy and choice), and
 * a group may choose to be more closed, before and after a decision:
 * - `open`: each answer as it comes in, then the whole record;
 * - `partly`: the question and how many have answered, then the result and the count;
 * - `closed`: nothing, until released.
 * A setting is fixed on each question when it opens, so it applies only to
 * decisions started after it and is shown before anyone votes.
 *
 * What enforces it: in a room, every browser present still receives the votes,
 * so this decides what non-members are SHOWN and what the group sends beyond
 * the room (a chain push publishes ballots only for fully open questions). It
 * is not secrecy; docs/secret-ballots.md is the sealed mode for that.
 */
export type Openness = "open" | "partly" | "closed";
export interface GroupOpenness { whileDeciding: Openness; onceDecided: Openness; at: number }
export const OPEN: GroupOpenness = { whileDeciding: "open", onceDecided: "open", at: 0 };
const isOpenness = (v: unknown): v is Openness => v === "open" || v === "partly" || v === "closed";
export function isGroupOpenness(v: unknown): v is GroupOpenness {
  const o = v as GroupOpenness | null;
  return !!o && typeof o === "object" && isOpenness(o.whileDeciding) && isOpenness(o.onceDecided) &&
    typeof o.at === "number" && Number.isFinite(o.at);
}
export function opennessOf(g: Group): GroupOpenness { return isGroupOpenness(g.openness) ? g.openness : OPEN; }
/** Take a newer setting; true if it changed anything. */
export function mergeOpenness(g: Group, o: GroupOpenness): boolean {
  const cur = g.openness;
  if (cur && cur.at >= o.at) return false;
  g.openness = { whileDeciding: o.whileDeciding, onceDecided: o.onceDecided, at: o.at };
  return true;
}
/** What a viewer is shown of one question: everything, only the count (and once decided, the result), or nothing. */
export type Shown = "all" | "count" | "nothing";
export function shownTo(o: GroupOpenness | undefined, decided: boolean, member: boolean): Shown {
  if (member) return "all";
  const level = (o ?? OPEN)[decided ? "onceDecided" : "whileDeciding"];
  return level === "open" ? "all" : level === "partly" ? "count" : "nothing";
}
/**
 * Connecting groups (#484 step 9). Each side records its own word, by the other
 * group's id; two groups are connected only while both say so. An admin of
 * each side records it (a vote on it is not built), latest `at` wins.
 */
export interface GroupLink { name: string; on: boolean; at: number }
export function isGroupLink(v: unknown): v is GroupLink {
  const o = v as GroupLink | null;
  return !!o && typeof o === "object" && typeof o.name === "string" && o.name.length <= 128 &&
    typeof o.on === "boolean" && typeof o.at === "number" && Number.isFinite(o.at);
}
export function mergeLink(g: Group, otherId: string, link: GroupLink): boolean {
  const cur = g.links?.[otherId];
  if (cur && cur.at >= link.at) return false;
  (g.links ??= {})[otherId] = { name: link.name, on: link.on, at: link.at };
  return true;
}
export function connected(a: Group, b: Group): boolean {
  return a.id !== b.id && a.links?.[b.id]?.on === true && b.links?.[a.id]?.on === true;
}

/**
 * A decision one group released to a connected group. What it carries is the
 * sending group's choice, by its openness once decided: `open` sends the whole
 * record (the ballots and the weights they were counted with); `partly` and
 * `closed` ("nothing, until released") send the result and the count. A release
 * cannot be taken back from those who already have it.
 */
export interface Release {
  from: string; fromName: string; to: string;
  issueId: string; title: string;
  winners: string[]; count: number;
  record?: { ballots: Record<string, string[]>; weights: Record<string, number> };
  by: string; at: number;
  /** The question in the receiving group this answers, when that group asked (#484 step 10). */
  forIssue?: string;
}
export function isRelease(v: unknown): v is Release {
  const r = v as Release | null;
  return !!r && typeof r === "object" && typeof r.from === "string" && typeof r.to === "string" &&
    typeof r.fromName === "string" && typeof r.issueId === "string" && typeof r.title === "string" &&
    r.title.length <= 300 && Array.isArray(r.winners) && r.winners.every((w) => typeof w === "string") &&
    typeof r.count === "number" && Number.isFinite(r.count) && typeof r.by === "string" &&
    typeof r.at === "number" && Number.isFinite(r.at) &&
    (r.record === undefined || (!!r.record && typeof r.record === "object" &&
      typeof r.record.ballots === "object" && typeof r.record.weights === "object")) &&
    (r.forIssue === undefined || typeof r.forIssue === "string");
}
/** What releasing a closed question sends, by the group's openness once decided. */
export function releasePayload(
  g: Group, issue: Issue, closed: { winners: string[]; count: number; ballots: Record<string, string[]>; weights: Record<string, number> },
  to: Group, by: string, at: number,
): Release {
  const whole = (issue.openness ?? OPEN).onceDecided === "open";
  return {
    from: g.id, fromName: g.name, to: to.id, issueId: issue.id, title: issue.title,
    winners: [...closed.winners], count: closed.count,
    ...(whole ? { record: { ballots: closed.ballots, weights: closed.weights } } : {}),
    ...(issue.askedBy && issue.askedBy.group === to.id ? { forIssue: issue.askedBy.issueId } : {}),
    by, at,
  };
}
const RECEIVED_MAX = 50;
/** Keep one release per (sending group, question), the latest; at most RECEIVED_MAX. */
export function mergeRelease(g: Group, r: Release): boolean {
  const list = g.received ?? [];
  const i = list.findIndex((x) => x.from === r.from && x.issueId === r.issueId);
  if (i >= 0 && list[i].at >= r.at) return false;
  const next = i >= 0 ? list.filter((_, k) => k !== i) : [...list];
  next.push(r);
  g.received = next.sort((a, b) => a.at - b.at).slice(-RECEIVED_MAX);
  return true;
}

// ---------------------------------------------------------------------------
// Delegating a decision outside the group (#484 step 10)
//
// A member of group A may delegate their vote to a connected group B, for every
// question or one, until an end date, and take it back at any time. A asks B
// the question; B decides it its own way and releases the answer; in A it is
// one linked ballot, voter `group:<B>`, carrying exactly the weight of the A
// members whose votes landed on it. Off unless A turns it on.
//
// Counted once, by construction:
//   1. a member who votes in A directly is counted by that ballot, never also
//      through B (the override every delegation already has);
//   2. one linked ballot per sending group per question, its latest release;
//   3. the group counts once in its own right, like a member holding
//      delegations: its own weight (1 + its level here when the group counts by
//      trust, 1 when equal) plus the delegators' weights. Its level is worked out
//      the way a member's is, from this group's members' ratings of it, leaving
//      out anyone who belongs to it (a group is rated from outside, Jim
//      2026-12-25), and frozen with the weights at closure — never a viewer's
//      own rating, which would differ from browser to browser;
//   4. a question asked by another group can't be asked onward, so no answer
//      returns through a chain or a cycle.
// ---------------------------------------------------------------------------
export interface OutsideDelegation { group: string; groupName: string; at: number; until?: number; fromAdmission?: string }
export function isOutsideDelegation(v: unknown): v is OutsideDelegation {
  const o = v as OutsideDelegation | null;
  return !!o && typeof o === "object" && typeof o.group === "string" && typeof o.groupName === "string" &&
    o.groupName.length <= 128 && typeof o.at === "number" && Number.isFinite(o.at) &&
    (o.until === undefined || (typeof o.until === "number" && Number.isFinite(o.until)));
}
export interface Ask {
  from: string; fromName: string; to: string; issueId: string; title: string;
  options: string[]; method: "approval" | "ranked"; by: string; at: number;
}
export function isAsk(v: unknown): v is Ask {
  const a = v as Ask | null;
  return !!a && typeof a === "object" && typeof a.from === "string" && typeof a.fromName === "string" &&
    typeof a.to === "string" && typeof a.issueId === "string" && typeof a.title === "string" && a.title.length <= 300 &&
    Array.isArray(a.options) && a.options.length <= 50 && a.options.every((o) => typeof o === "string" && o.length <= 300) &&
    (a.method === "approval" || a.method === "ranked") && typeof a.by === "string" &&
    typeof a.at === "number" && Number.isFinite(a.at);
}
/** One ask per (asking group, question), the latest; at most RECEIVED_MAX. */
export function mergeAsk(g: Group, a: Ask): boolean {
  const list = g.asked ?? [];
  const i = list.findIndex((x) => x.from === a.from && x.issueId === a.issueId);
  if (i >= 0 && list[i].at >= a.at) return false;
  const next = i >= 0 ? list.filter((_, k) => k !== i) : [...list];
  next.push(a);
  g.asked = next.sort((x, y) => x.at - y.at).slice(-RECEIVED_MAX);
  return true;
}
export const linkedVoter = (groupId: string): string => `group:${groupId}`;
export const outsideOn = (g: Group): boolean => g.outside?.on === true;
/** Set or clear (null) a member's outside delegation in one scope; latest `at` wins. */
export function mergeOutsideDelegation(g: Group, member: string, scope: string, d: OutsideDelegation | null, at: number): boolean {
  const rows = g.outsideDelegations?.[member] ?? {};
  const cur = rows[scope];
  if (cur && cur.at >= at) return false;
  if (!d && !cur) return false;
  const next = { ...rows };
  if (d) next[scope] = d; else delete next[scope];
  g.outsideDelegations ??= {};
  if (Object.keys(next).length) g.outsideDelegations[member] = next; else delete g.outsideDelegations[member];
  return true;
}
/** The connected group a member's vote on this question goes to, if any is in force at `now`. */
export function outsideDelegateFor(g: Group, member: string, issueIdStr: string, now: number): OutsideDelegation | undefined {
  const rows = g.outsideDelegations?.[member];
  if (!rows) return undefined;
  const live = (d: OutsideDelegation | undefined) => d && (d.until === undefined || d.until > now) ? d : undefined;
  return live(rows[issueIdStr]) ?? live(rows["*"]);
}
/**
 * The delegation map with outside delegations folded in (#484 step 10). The more
 * specific wins (a question over standing); at the same scope, the later one.
 */
export function delegationMapWithOutside(g: Group, issueIdStr: string, now: number): Record<string, string> {
  const out = delegationMapFor(g, issueIdStr);
  if (!outsideOn(g)) return out;
  for (const m of Object.keys(g.members)) {
    const d = outsideDelegateFor(g, m, issueIdStr, now);
    if (!d) continue;
    const scopeOut = g.outsideDelegations?.[m]?.[issueIdStr] === d ? 1 : 0;
    const inTopic = g.topicDelegations?.[issueIdStr]?.[m];
    const inside = inTopic ?? g.delegations[m];
    const scopeIn = inTopic ? 1 : 0;
    if (!inside || scopeOut > scopeIn || (scopeOut === scopeIn && d.at >= inside.at)) out[m] = linkedVoter(d.group);
  }
  return out;
}
/** Set or clear (0) a member's rating of another group; latest `at` wins. */
export function mergeGroupRating(g: Group, rater: string, groupId: string, value: number, at: number): boolean {
  const cur = g.groupRatings?.[rater]?.[groupId];
  if (cur && cur.at >= at) return false;
  const v = Math.max(0, Math.min(TRUST_MAX, Math.round(value)));
  if (!v && !cur) return false;
  g.groupRatings ??= {};
  const row = { ...(g.groupRatings[rater] ?? {}) };
  if (v) row[groupId] = { value: v, at }; else delete row[groupId];
  if (Object.keys(row).length) g.groupRatings[rater] = row; else delete g.groupRatings[rater];
  return true;
}
/**
 * Another group's level in this one, the way a member's level is worked out:
 * a rating v from member r confers min(v, level(r) − 1), and the highest counts.
 * Members of the rated group are left out — a group is rated from outside it.
 */
export function groupLevelIn(g: Group, other: Group): number {
  const level = trustLevels(g);
  let best = 0;
  for (const [rater, row] of Object.entries(g.groupRatings ?? {})) {
    if (!g.members[rater] || isMember(other, rater, g.members[rater].anchor)) continue;
    const v = row[other.id]?.value;
    if (typeof v !== "number" || !(v > 0)) continue;
    best = Math.max(best, Math.min(v, (level[rater] ?? 0) - 1));
  }
  return Math.max(0, best);
}
/** A linked ballot's own weight here: 1 + the group's level when this group counts by trust, else 1. */
export function linkedOwnWeight(g: Group, other: Group | undefined): number {
  return voteWeightRule(g).rule === "trust" && other ? 1 + groupLevelIn(g, other) : 1;
}
/** Why a release would not count as a linked ballot here, or null if it would. */
export function linkRefusal(g: Group, issue: Issue | undefined, r: Release, src: Group | undefined): string | null {
  if (!r.forIssue) return "not an answer to a question this group asked";
  if (!issue) return "the question it answers isn't here";
  if (!outsideOn(g)) return `${g.name} doesn't count votes delegated outside`;
  if (issue.membersOnly) return "the question is kept for members";
  if (!src || !connected(g, src)) return "the groups aren't connected";
  return null;
}
/**
 * The linked ballots for a question: one per connected group that answered it,
 * its winners mapped onto this poll's options by their text (an answer naming
 * no option here is not a ballot).
 */
export function linkedBallots(
  g: Group, issue: Issue, options: { id: string; text: string }[], groups: (id: string) => Group | undefined,
): Record<string, string[]> {
  const norm = (t: string) => t.trim().toLowerCase();
  const out: Record<string, string[]> = {};
  for (const r of g.received ?? []) {
    if (r.forIssue !== issue.id || r.to !== g.id || linkRefusal(g, issue, r, groups(r.from))) continue;
    const ids = r.winners.map((w) => options.find((o) => norm(o.text) === norm(w))?.id).filter((x): x is string => !!x);
    if (ids.length) out[linkedVoter(r.from)] = [...new Set(ids)];
  }
  return out;
}

/** Whether a question's ballots may be published on a public chain: only when it is open both ways. */
export function chainPublishable(o: GroupOpenness | undefined): boolean {
  const x = o ?? OPEN;
  return x.whileDeciding === "open" && x.onceDecided === "open";
}

/** What a group is asked to rate — the same shape as trust-view.ts's Subject. */
export interface RatedSubject { kind: "person" | "file" | "group" | "claim"; id: string; label: string }

export function isRatedSubject(v: unknown): v is RatedSubject {
  const o = v as RatedSubject | null;
  return !!o && typeof o === "object" && ["person", "file", "group", "claim"].includes(o.kind) &&
    typeof o.id === "string" && o.id.length > 0 && o.id.length <= 200 &&
    typeof o.label === "string" && o.label.length <= 200;
}

/** The fixed options of a group rating, so every peer reads a ballot the same way. */
export const RATING_OPTIONS = ["1 star", "2 stars", "3 stars", "4 stars", "5 stars"] as const;

export function ratingOptionValue(text: string): number | null {
  const i = RATING_OPTIONS.findIndex((o) => o === text.trim().toLowerCase());
  return i < 0 ? null : i + 1;
}

/**
 * How a group's rating is worked out (#484). Chosen by whoever asks, recorded
 * on the question, so each closed rating keeps the method it closed with and
 * trials can compare them.
 * - `rms` (default, Jim 2026-12-25): the weighted root mean square,
 *   sqrt(Σ w·r² / Σ w). It leans toward the higher ratings, so a few strong
 *   ratings are not drowned out by many low ones, without letting one rater
 *   set the result the way the maximum does. For an rms question the app
 *   freezes w = Σ (1 + trust)² over the members a voter carries, so the count
 *   of low-trust raters matters little while a zero-trust rater still counts.
 * - `median`: the weighted median, robust to extremes (what #505 shipped).
 * - `max`: the highest rating anyone with weight gave.
 */
export type RatingMethod = "rms" | "median" | "max";
export const RATING_METHODS: readonly RatingMethod[] = ["rms", "median", "max"];
export function isRatingMethod(v: unknown): v is RatingMethod {
  return v === "rms" || v === "median" || v === "max";
}

export interface GroupRating { value: number; voters: number; weight: number; method: RatingMethod; min: number; max: number }

/**
 * The group's rating from a closed vote. A ballot's value is the median of the
 * stars it chose; its weight w is the voter's frozen group weight, which already
 * carries the votes assigned to them and, where the group counts by trust,
 * 1 + their trust level (so a zero-trust member still counts, as Jim chose).
 * Rows are summed in voter order and the result rounded to one decimal, so
 * every browser recounts the same number. Null when nobody with weight voted.
 */
export function groupRating(
  poll: { options: Array<{ id: string; text: string }>; ballots: Record<string, string[]> },
  weights: Record<string, number>,
  method: RatingMethod = "rms",
): GroupRating | null {
  const byId = new Map(poll.options.map((o) => [o.id, ratingOptionValue(o.text)]));
  const rows: Array<{ v: number; w: number }> = [];
  for (const voter of Object.keys(poll.ballots).sort()) {
    const w = weights[voter] ?? 0;
    const vals = poll.ballots[voter].map((id) => byId.get(id)).filter((v): v is number => typeof v === "number").sort((a, b) => a - b);
    if (!(w > 0) || !vals.length) continue;
    rows.push({ v: vals[Math.floor((vals.length - 1) / 2)], w });
  }
  if (!rows.length) return null;
  const total = rows.reduce((t, r) => t + r.w, 0);
  const lo = Math.min(...rows.map((r) => r.v)), hi = Math.max(...rows.map((r) => r.v));
  let value: number;
  if (method === "max") value = hi;
  else if (method === "median") {
    const sorted = [...rows].sort((a, b) => a.v - b.v);
    let run = 0; value = sorted[sorted.length - 1].v;
    for (const r of sorted) { run += r.w; if (run * 2 >= total) { value = r.v; break; } }
  } else value = Math.sqrt(rows.reduce((t, r) => t + r.w * r.v * r.v, 0) / total);
  return { value: Math.round(value * 10) / 10, voters: rows.length, weight: total, method, min: lo, max: hi };
}

/**
 * How a group's votes count. `equal` is one member, one vote; `trust` is
 * `1 + trust level`. `at` orders changes (latest wins on sync); `at === 0`
 * marks a default this browser filled in for a group that recorded none —
 * the group has not decided, and an admin is asked to confirm it.
 */
export type VoteWeightRule = "equal" | "trust";
export interface VoteWeights { rule: VoteWeightRule; at: number; byIssue?: string }

export function isVoteWeights(v: unknown): v is VoteWeights {
  const o = v as VoteWeights | null;
  return !!o && typeof o === "object" && (o.rule === "equal" || o.rule === "trust") &&
    typeof o.at === "number" && Number.isFinite(o.at) && o.at >= 0 &&
    (o.byIssue === undefined || typeof o.byIssue === "string");
}

/**
 * Who may change how a group's votes count (#484, Jim 2026-12-24: "the group
 * chooses which"). `admin` (the default): an admin records it, or a group vote
 * does. `vote`: only a closed group vote on the rule changes it — no single
 * person can. An admin may move a group to `vote`; only a vote moves it back.
 */
export type RuleChangeMode = "admin" | "vote";
export interface RuleChange { mode: RuleChangeMode; at: number; byIssue?: string }
export type RuleIssueKind = "weights" | "change" | "delegating";

/** How long a "wait" delegation waits when nobody says. Here, not in delegation.ts, so this file imports nothing at run time. */
export const DAY = 86_400_000;
/** A minute to 30 days. */
export const isWait = (v: unknown): v is number => Number.isSafeInteger(v) && (v as number) >= 60_000 && (v as number) <= 30 * DAY;

/** How tasks and decisions handed to someone start in this group (#484, docs/delegation.md). */
export interface Delegating { mode: DelegationMode; at: number; byIssue?: string;
  /** With mode "wait": how long, in milliseconds. A vote always means a day; an admin may record another time. */
  wait?: number }
export function isDelegating(v: unknown): v is Delegating {
  const o = v as Delegating | null;
  return !!o && typeof o === "object" && Object.hasOwn(RULE_ISSUES.delegating.options, String(o.mode)) &&
    typeof o.at === "number" && Number.isFinite(o.at) && o.at > 0 &&
    (o.mode === "wait" ? isWait(o.wait) && (o.byIssue === undefined || o.wait === DAY) : o.wait === undefined) &&
    (o.byIssue === undefined || typeof o.byIssue === "string");
}
export function delegatingStart(g: Group): Start {
  return isDelegating(g.delegating) ? { mode: g.delegating.mode, ...(g.delegating.wait ? { wait: g.delegating.wait } : {}) } : { mode: "second" };
}
/** Take an incoming setting if it is newer. Returns true if changed. */
export function mergeDelegating(g: Group, incoming: unknown): boolean {
  if (!isDelegating(incoming) || (isDelegating(g.delegating) && incoming.at <= g.delegating.at)) return false;
  g.delegating = { mode: incoming.mode, at: incoming.at, ...(incoming.wait ? { wait: incoming.wait } : {}), ...(incoming.byIssue ? { byIssue: incoming.byIssue } : {}) };
  return true;
}
export const isRuleIssueKind = (v: unknown): v is RuleIssueKind => typeof v === "string" && Object.hasOwn(RULE_ISSUES, v);

export function isRuleChange(v: unknown): v is RuleChange {
  const o = v as RuleChange | null;
  return !!o && typeof o === "object" && (o.mode === "admin" || o.mode === "vote") &&
    typeof o.at === "number" && Number.isFinite(o.at) && o.at > 0 &&
    (o.byIssue === undefined || typeof o.byIssue === "string");
}

export function ruleChangeMode(g: Group): RuleChangeMode {
  return isRuleChange(g.ruleChange) ? g.ruleChange.mode : "admin";
}

/** The fixed question and options of a vote on a rule, so every peer reads its winner the same way. */
export const RULE_ISSUES: Record<RuleIssueKind, { title: string; options: Record<string, string> }> = {
  weights: { title: "How should this group's votes count?", options: { equal: "One member, one vote", trust: "Weighted by trust" } },
  change: { title: "Who may change how this group's votes count?", options: { admin: "An admin records it", vote: "Only a group vote changes it" } },
  delegating: { title: "How should this group hand over tasks and decisions?",
    options: { go: "They start at once", second: "One other member agrees",
      wait: "One other member agrees, then a day passes with no objection", vote: "The group votes for each one" } },
};

/** The rule value an option's text stands for, or null. */
export function ruleValueOf(kind: RuleIssueKind, optionText: string): string | null {
  const t = optionText.trim().toLowerCase();
  for (const [value, label] of Object.entries(RULE_ISSUES[kind].options)) if (label.toLowerCase() === t) return value;
  return null;
}

/**
 * May a change to one of the group's rules be taken? `decidedBy` is what the
 * vote named by `byIssue` decided (its single winner's value), or null when
 * there is no such closed vote of that kind. A vote always counts; an admin's
 * word counts only while the group lets an admin record the rule, and never
 * to take the group back from `vote` to `admin`.
 */
export function mayChangeRule(
  g: Group, kind: RuleIssueKind, value: string,
  by: { admin: boolean; decidedBy: string | null },
): boolean {
  if (by.decidedBy !== null) return by.decidedBy === value;
  if (!by.admin) return false;
  if (ruleChangeMode(g) === "vote") return false;
  return Object.hasOwn(RULE_ISSUES[kind].options, value);
}

/** Take an incoming change of who may set the rule if it is newer. Returns true if changed. */
export function mergeRuleChange(g: Group, incoming: unknown): boolean {
  if (!isRuleChange(incoming)) return false;
  const cur = g.ruleChange;
  if (isRuleChange(cur) && incoming.at <= cur.at) return false;
  g.ruleChange = { mode: incoming.mode, at: incoming.at, ...(incoming.byIssue ? { byIssue: incoming.byIssue } : {}) };
  return true;
}

export function groupHasRatings(g: Group): boolean {
  return !!g.trustRatings &&
    Object.values(g.trustRatings).some((row) => row && Object.keys(row).length > 0);
}

/**
 * The rule in force, and whether the group recorded it. A group with no rule
 * counts one member, one vote — except a group from before #484 that already
 * holds ratings, which keeps counting by trust (the rule it had) until an
 * admin confirms one, so no running group's count changes under it.
 */
export function voteWeightRule(g: Group): { rule: VoteWeightRule; decided: boolean } {
  if (isVoteWeights(g.voteWeights)) return { rule: g.voteWeights.rule, decided: g.voteWeights.at > 0 };
  return { rule: groupHasRatings(g) ? "trust" : "equal", decided: false };
}

/**
 * Pin the rule a group with none is counting by, as an undecided default
 * (`at: 0`). Run when a group is first seen, so a rating that arrives later
 * cannot switch it from one vote each to trust-weighted. Returns true if set.
 */
export function pinVoteWeights(g: Group): boolean {
  if (isVoteWeights(g.voteWeights)) return false;
  g.voteWeights = { rule: voteWeightRule(g).rule, at: 0 };
  return true;
}

/** Take an incoming rule if it is newer than the one held. Returns true if changed. */
export function mergeVoteWeights(g: Group, incoming: unknown): boolean {
  if (!isVoteWeights(incoming)) return false;
  const cur = g.voteWeights;
  if (isVoteWeights(cur) && incoming.at <= cur.at) return false;
  g.voteWeights = { rule: incoming.rule, at: incoming.at, ...(incoming.byIssue ? { byIssue: incoming.byIssue } : {}) };
  return true;
}

export interface Group {
  id: string;
  name: string;
  creator: string;                          // creator peerId — admin by construction
  creatorLabel: string;
  createdAt: number;
  members: Record<string, Member>;          // peerId -> Member
  membership?: MembershipLog;
  delegations: Record<string, Delegation>;  // delegator peerId -> { delegate, at } — standing/global
  // Optional per-issue delegate that overrides the global one for that issue:
  // issueId -> (delegator peerId -> { delegate, at }).
  topicDelegations?: Record<string, Record<string, Delegation>>;
  // Optional affirmative-trust ratings (the RGOV liquid-*trust* extension): each
  // member rates the trustworthiness of others, rater peerId -> ratee peerId ->
  // non-negative integer (0–TRUST_MAX). Self-signed (you set only your own row).
  // A member's base voting weight grows with the trust others place in them, so
  // delegation flow is weighted by earned trust — not one-person-one-vote.
  trustRatings?: Record<string, Record<string, number>>;
  // Optional accountability censures: censurer peerId -> target peerId -> 1. A
  // member of equal-or-higher standing flags a target as holding *undeserved*
  // trust; when credible censure outweighs the target's level they are
  // discredited (level→0) AND everyone who vouched for them is slashed by the
  // level they staked. Self-signed. This makes conferring trust a stake, not a
  // free action — accountability for assigning undeserved trust.
  censures?: Record<string, Record<string, number>>;
  // How the group's votes count (quantum-os#484 step 1). Ratings are opinions
  // and never change the count by themselves: a vote is weighted by trust only
  // when the group has recorded the "trust" rule. See VoteWeights.
  voteWeights?: VoteWeights;
  /** Who may change `voteWeights`; absent = an admin may. See RuleChange. */
  ruleChange?: RuleChange;
  /** How handing over a task or decision starts here; absent = one other member agrees. */
  delegating?: Delegating;
  /** How open the group is to non-members; absent = open. See GroupOpenness. */
  openness?: GroupOpenness;
  /** What this group says about connecting to other groups (#484 step 9), by their id. */
  links?: Record<string, GroupLink>;
  /** Decisions other groups have released to this one, newest last. See Release. */
  received?: Release[];
  /** Whether members may delegate a vote to a connected group (#484 step 10); absent = off. */
  outside?: { on: boolean; at: number };
  /** Members' votes delegated to connected groups: member -> scope ("*" or an issue id) -> delegation. */
  outsideDelegations?: Record<string, Record<string, OutsideDelegation>>;
  /** Questions connected groups asked this one to decide (#484 step 10), newest last. */
  asked?: Ask[];
  /** Members' ratings of other groups, 1..TRUST_MAX: rater -> group id -> rating (#484 step 10). */
  groupRatings?: Record<string, Record<string, { value: number; at: number }>>;
  // Optional `/note` currencies the group uses: a treasury (group funds) and a
  // kudos (reputation) currency. The admin declares them; balances are bearer
  // notes held privately by each member.
  treasury?: string;
  /** The group's on-chain governance contracts, if it has any. See ChainRefs. */
  chain?: ChainRefs;
  // The group's on-chain record, if it has one: a registry URI written by
  // /rholang. A room is ephemeral and a registry entry is not, so this is the
  // group's durable name — the thing to look it up by after every browser here
  // has closed. Recorded, not derived: whoever deployed it says what it is.
  uri?: string;
  // The locker the group uses — a directory contract someone installed and the
  // group agreed to share. Recorded here so that being in a group is enough to
  // reach it: a member should not have to be told a uri out of band that the
  // group already knows.
  locker?: string;
  kudos?: string;
  // Members' password-encrypted identities, handle -> VaultRecord, replicated so
  // a member can recover their identity in a new browser (see VaultRecord). The
  // ciphertext is safe to hold/serve; the password is the only decryption gate.
  vaults?: Record<string, VaultRecord>;
  issues: Issue[];
}

/** A valid `/note` currency derived from the group (treasury / kudos), unique per group. */
export function govCurrency(g: Group, suffix: string): string {
  const base = (g.name.replace(/[^A-Za-z0-9]/g, "") || "GRP").slice(0, 16);
  return `${base}_${g.id.slice(-4)}${suffix}`;
}

const normalize = (t: string): string => t.trim().toLowerCase().replace(/\s+/g, " ");

/** Stable content-hash id for an issue title (djb2 over normalized text). */
export function issueId(title: string): string {
  const s = normalize(title);
  let h = 5381;
  for (let i = 0; i < s.length; i++) h = ((h << 5) + h + s.charCodeAt(i)) >>> 0;
  return h.toString(36);
}

// Resolve an identity (a live peerId, and optionally its verified dyncap anchor)
// to the member's map key. Prefers a direct peerId hit; falls back to matching a
// member by durable `anchor` — so a member who recovered their identity in a new
// browser (new peerId, same anchor) is still recognized until `rekeyMember` moves
// their record onto the new peerId.
export function memberKeyFor(g: Group, peerId: string, anchor?: string): string | undefined {
  if (g.members[peerId]) return peerId;
  if (anchor) return Object.keys(g.members).find((k) => g.members[k].anchor === anchor);
  return undefined;
}
export function isMember(g: Group, peerId: string, anchor?: string): boolean {
  return memberKeyFor(g, peerId, anchor) !== undefined;
}
export function isAdmin(g: Group, peerId: string, anchor?: string): boolean {
  const k = memberKeyFor(g, peerId, anchor);
  return !!k && (g.members[k]?.role === "admin" || (!g.membership && k === g.creator));
}
export function memberLabel(g: Group, peerId: string, anchor?: string): string {
  const k = memberKeyFor(g, peerId, anchor);
  return (k && g.members[k]?.label) || peerId.slice(0, 8);
}

// Move a member's record (and every peerId-keyed reference to them) onto a new
// peerId — used when a member returns on a new browser with the same durable
// anchor but a fresh ephemeral peerId. Deterministic; keeps delegations, trust,
// censures, and the creator pointer consistent so vote resolution stays correct.
export function rekeyMember(g: Group, oldId: string, newId: string): void {
  if (oldId === newId || !g.members[oldId]) return;
  const remap = (id: string): string => (id === oldId ? newId : id);

  const m = g.members[oldId];
  delete g.members[oldId];
  m.peerId = newId;
  g.members[newId] = m;

  const nd: Record<string, Delegation> = {};
  for (const [k, v] of Object.entries(g.delegations)) nd[remap(k)] = { ...v, delegate: remap(v.delegate) };
  g.delegations = nd;

  if (g.topicDelegations) {
    for (const iss of Object.keys(g.topicDelegations)) {
      const nt: Record<string, Delegation> = {};
      for (const [k, v] of Object.entries(g.topicDelegations[iss])) nt[remap(k)] = { ...v, delegate: remap(v.delegate) };
      g.topicDelegations[iss] = nt;
    }
  }

  const remapRows = (rm?: Record<string, Record<string, number>>): Record<string, Record<string, number>> | undefined => {
    if (!rm) return rm;
    const out: Record<string, Record<string, number>> = {};
    for (const [rater, row] of Object.entries(rm)) {
      const nrow: Record<string, number> = {};
      for (const [ratee, v] of Object.entries(row)) nrow[remap(ratee)] = v;
      out[remap(rater)] = nrow;
    }
    return out;
  };
  g.trustRatings = remapRows(g.trustRatings);
  g.censures = remapRows(g.censures);

  if (g.creator === oldId) g.creator = newId;
}
export function findIssue(g: Group, id: string): Issue | undefined {
  return g.issues.find((i) => i.id === id || issueId(i.title) === id);
}

export interface WeightResolution {
  weightByVoter: Record<string, number>;   // direct voter -> effective weight (1 + delegated subtree)
  flow: Record<string, string>;            // member -> the direct voter their vote flows to
  abstained: string[];                     // members whose chain dead-ends or loops with no direct voter
}

// Resolve effective voting weights for one issue.
//  - `members`: the electorate (peerIds). Only members carry weight.
//  - `delegations`: delegator -> delegate (delegate must be a member to count).
//  - `directVoters`: members who cast a ballot on this issue (override delegation).
//  - `trustWeights` (optional): member -> base weight. Default 1 per member, which
//    reproduces one-person-one-vote liquid democracy exactly. With trust ratings
//    (trustWeightsFor) a member carries the trust others place in them, so the
//    delegation flow is trust-weighted (the RGOV liquid-*trust* extension).
// Each member's vote flows along delegation edges to the first direct voter
// reached; weight(d) = Σ baseWeight(m) over members m flowing to d. Cycles /
// dead-ends with no direct voter abstain.
/**
 * resolveWeights with linked ballots (#484 step 10): each cast linked ballot is
 * counted once in its own right (`own`) plus whatever members' votes land on it.
 */
export function resolveWithLinked(
  members: string[], delegations: Record<string, string>, directVoters: Set<string>,
  trustWeights: Record<string, number>, own: Record<string, number>,
): WeightResolution {
  const outside = new Set(Object.keys(own));
  const res = resolveWeights(members, delegations, directVoters, trustWeights, outside);
  for (const [v, w] of Object.entries(own)) if (directVoters.has(v)) res.weightByVoter[v] = (res.weightByVoter[v] ?? 0) + w;
  return res;
}
export function resolveWeights(
  members: string[],
  delegations: Record<string, string>,
  directVoters: Set<string>,
  trustWeights: Record<string, number> = {},
  outside: Set<string> = new Set(),   // linked ballots (#484 step 10): a landing, never a hop
): WeightResolution {
  const memberSet = new Set(members);
  const weightByVoter: Record<string, number> = {};
  const flow: Record<string, string> = {};
  const abstained: string[] = [];

  const baseWeight = (m: string): number => {
    const w = trustWeights[m];
    return typeof w === "number" && w >= 0 ? w : 1;   // default / guard
  };

  for (const m of members) {
    const seen = new Set<string>();
    let node: string | undefined = m;
    let landed: string | null = null;
    while (node !== undefined) {
      if (directVoters.has(node)) { landed = node; break; }  // reached someone who voted
      if (seen.has(node)) break;                             // cycle, no direct voter
      seen.add(node);
      const next: string | undefined = delegations[node];
      if (next !== undefined && outside.has(next)) {           // a linked ballot, if it was cast
        if (directVoters.has(next)) landed = next;
        break;
      }
      if (next === undefined || !memberSet.has(next)) break; // dead-end (no / non-member delegate)
      node = next;
    }
    if (landed) {
      flow[m] = landed;
      weightByVoter[landed] = (weightByVoter[landed] ?? 0) + baseWeight(m);
    } else {
      abstained.push(m);
    }
  }
  return { weightByVoter, flow, abstained };
}

/** Trust levels: admins are the root (TRUST_MAX); each rating confers a level
 *  strictly below the rater's own. So 0..TRUST_MAX is the full rank ladder. */
export const TRUST_MAX = 5;

// Affirmative trust as a HIERARCHICAL web of trust rooted at the group's admins:
// a member may only confer a trust level **strictly below their own**. Admins are
// the trust root (level TRUST_MAX); a rating `v` from rater `r` confers
// `min(v, level(r) − 1)` on the ratee; a member's level is the highest level
// conferred on them. This is a monotone relaxation toward the least fixed point
// ≥ the admin seed, so it is deterministic (order-independent) and two untrusted
// members CANNOT bootstrap each other — trust must descend from an admin, and it
// strictly decreases at each hop. Returns peerId -> level (0..TRUST_MAX).
export function trustLevels(g: Group): Record<string, number> {
  const ids = Object.keys(g.members);
  const memberSet = new Set(ids);
  const ratings = g.trustRatings;

  // Phase 1 — positive trust: admin-rooted increasing least fixed point. A rating
  // v from r confers min(v, level(r)−1) — strictly below the rater's own level.
  const pos: Record<string, number> = {};
  for (const m of ids) pos[m] = isAdmin(g, m) ? TRUST_MAX : 0;     // admins seed the root
  if (ratings) {
    const maxRounds = ids.length * (TRUST_MAX + 1) + 1;            // LFP converges well within this
    for (let round = 0; round < maxRounds; round++) {
      let changed = false;
      for (const rater of ids) {
        const cap = pos[rater] - 1;                                // strictly below the rater's own level
        if (cap < 0) continue;                                     // level-0 members can confer nothing
        const row = ratings[rater];
        if (!row) continue;
        for (const ratee of Object.keys(row)) {
          if (ratee === rater || !memberSet.has(ratee)) continue;  // no self / non-member
          const v = row[ratee];
          if (typeof v !== "number" || !(v > 0)) continue;
          const conferred = Math.min(v, cap);
          if (conferred > pos[ratee]) { pos[ratee] = conferred; changed = true; }
        }
      }
      if (!changed) break;
    }
  }

  const censures = g.censures;
  if (!censures) return pos;

  // Phase 2 — accountability: a decreasing fixed point. The *eligible censurers*
  // of a target t are the members whose current standing ≥ t's (you can call out
  // a peer or subordinate, not someone above you). t is discredited when a QUORUM
  // of that eligible body has censured t — a ⅔ supermajority, floored at 2 — so
  // **no single member, admin included, acts alone, and a disagreeing admin
  // (counted in the eligible body but not the censuring set) cannot block a real
  // quorum.** On discredit, t→0 and every member who conferred trust on t is
  // slashed by the level they staked. Slashing a voucher can in turn discredit
  // them; the loop converges because levels only fall (bounded by phase 1).
  const eff: Record<string, number> = { ...pos };
  const maxRounds = ids.length + 2;
  for (let round = 0; round < maxRounds; round++) {
    // Decide all discredits from a consistent snapshot of `eff` BEFORE mutating,
    // so the round is order-independent (deterministic).
    const toDiscredit: string[] = [];
    for (const t of ids) {
      if (eff[t] <= 0) continue;
      let eligible = 0, censured = 0;
      for (const c of ids) {
        if (c === t || eff[c] < eff[t]) continue;                  // eligible: standing ≥ target
        eligible++;
        if (censures[c]?.[t] && memberSet.has(t)) censured++;       // … and actually censured t
      }
      const quorum = Math.max(2, Math.ceil((2 * eligible) / 3));    // ⅔ supermajority, min 2
      if (censured >= quorum) toDiscredit.push(t);
    }
    if (toDiscredit.length === 0) break;
    for (const t of toDiscredit) {
      eff[t] = 0;
      for (const v of ids) {                                       // slash everyone who vouched for t
        const stake = ratings?.[v]?.[t];
        if (typeof stake === "number" && stake > 0 && eff[v] > 0) {
          eff[v] = Math.max(0, eff[v] - Math.min(stake, pos[v]));
        }
      }
    }
  }
  return eff;
}

/** Members discredited by accountability censure (level driven to 0 despite a
 *  positive phase-1 standing). Useful for status readouts. */
export function discreditedMembers(g: Group): string[] {
  if (!g.censures) return [];
  const eff = trustLevels(g);
  return Object.keys(g.members).filter(
    (m) => !isAdmin(g, m) && eff[m] === 0 &&
      Object.values(g.trustRatings ?? {}).some((row) => row && (row[m] ?? 0) > 0),
  );
}

// Per-member base voting weight for resolveWeights. One member, one vote
// (weight 1 each) unless the group's rule is "trust" (voteWeightRule), and then
// `1 + trustLevel(m)`: the admin-rooted hierarchy (trustLevels) applies and
// admins carry the root weight `1 + TRUST_MAX`. A rating alone never changes
// the count (#484): the group's rule does.
export function trustWeightsFor(g: Group): Record<string, number> {
  const ids = Object.keys(g.members);
  const out: Record<string, number> = {};
  if (voteWeightRule(g).rule !== "trust" || !groupHasRatings(g)) { for (const m of ids) out[m] = 1; return out; }
  const level = trustLevels(g);
  for (const m of ids) out[m] = 1 + (level[m] ?? 0);
  return out;
}

/**
 * How a closed vote's weights were counted (#484), for its record: "trust" when
 * the group counts by trust ratings, else "assigned" when any member's vote
 * flowed to someone else, else "democratic" (one member, one vote, cast
 * directly). Trust wins the label when both apply: it is the rule.
 */
export function countedByFor(g: Group, res: WeightResolution): "democratic" | "trust" | "assigned" {
  if (Object.values(trustWeightsFor(g)).some((w) => w !== 1)) return "trust";
  if (Object.entries(res.flow).some(([m, d]) => m !== d)) return "assigned";
  return "democratic";
}

/** Members (excluding self) whose vote flowed to `voter`, for a "self + A + B" readout. */
export function delegatorsOf(res: WeightResolution, voter: string): string[] {
  return Object.entries(res.flow).filter(([m, d]) => d === voter && m !== voter).map(([m]) => m);
}

// The effective delegation map for one issue: each member's per-issue delegate
// (topicDelegations[issueId]) overrides their standing/global delegate. Feed the
// result straight into resolveWeights — the resolver itself is unchanged.
export function delegationMapFor(g: Group, issueIdStr: string): Record<string, string> {
  const topic = g.topicDelegations?.[issueIdStr] ?? {};
  const out: Record<string, string> = {};
  for (const peerId of Object.keys(g.members)) {
    const d = topic[peerId]?.delegate ?? g.delegations[peerId]?.delegate;
    if (d) out[peerId] = d;
  }
  return out;
}
