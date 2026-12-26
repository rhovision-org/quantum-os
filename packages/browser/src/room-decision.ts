// room-decision.ts — a decision made in a room, as signed records someone who
// was not there can check (#484 step 7). Pure: no DOM, storage or network.
// Only an issue its asker opened as signed has these records.
// Design: docs/room-decision-records.md. The Ed25519 exception it relies on, and that exception's limits, are in
// SECURITY.md ("Architecture decision: transferable room records").

import { groupFromRoot, membershipScope, mergeMembershipSnapshot, type MembershipLog } from "./group-membership.js";
import type { Group, Member } from "./gov.js";
import { isCountedBy, liveCounts, optionId, tally, type CountedBy, type Poll, type PollMethod } from "./polls.js";
import { digest, roomSigner, verifyRoomRecord, type RoomRecord } from "./room-signatures.js";

export const DECISION_VERSION = 1;

type Head = { v: 1 | 2; group: string; poll: string };
/** `answers` (version 2 only) is the signature of the signed question another
 *  group asked, so a decision can't be passed off as the answer to a different one. */
export type QuestionData = Head & { kind: "question"; question: string; method: PollMethod; admission: string; at: number; answers?: string };
export type BallotData = Head & { kind: "ballot"; question: string; admission: string; choices: string[]; seq: number };
export type CloseData = Head & {
  kind: "close"; question: string;
  /** Signatures of the membership records it was counted over, founding record included, sorted. */
  roster: string[];
  options: { id: string; text: string }[];
  /** Signatures of the counted ballots, sorted: one per voter. */
  ballots: string[];
  /** Counted votes with no signed ballot, on the closer's word and without the
   *  voter's name: `unsigned-<n>` -> choices. */
  stated: Record<string, string[]>;
  /** Voter -> weight. A voter is a room key, or the id used in `stated`. */
  weights: Record<string, number>;
  countedBy: CountedBy; winners: string[]; at: number;
  /** Version 2 only: the groups whose answers were counted, by group id. Each
   *  is weighed as voter `group:<id>`. See docs/associations.md. */
  linked?: Record<string, LinkedVote>;
};
/** One group's counted answer: its choices, the signature of its own signed
 *  closing if it has one, and of the two sides' connection records. */
export interface LinkedVote { choices: string[]; close: string | null; links: string[] }
/** One side's word that it is connected to another group, signed by an admin. */
export type LinkData = { v: 1; kind: "link"; group: string; to: string; on: boolean; admission: string; at: number };

export interface DecisionBundle {
  root: NonNullable<MembershipLog["root"]>;
  membership: MembershipLog["records"];
  question: RoomRecord<QuestionData>;
  ballots: RoomRecord<BallotData>[];
  close: RoomRecord<CloseData>;
}

/** `proved`: every part was recomputed from signed records. `partly`: it
 *  recounts, but `stated` lists what rests on the closer's word. `contested`:
 *  signed records held here disagree with it. `invalid`: it does not check.
 *  `verified` is the outcome only when proved; otherwise the closer's outcome
 *  and weights are in `reported`, which is context and never evidence.
 *  `signedCounts` is each option's signed ballots, one each, always checked. */
/** How far one group's answer could be checked. `private`: the group keeps its
 *  votes private from this reader. `missing`: it was signed, but the records
 *  held here can't show it. `reported`: the group's word. */
export interface LinkedReport {
  status: "verified" | "partly" | "contested" | "reported" | "private" | "missing";
  choices: string[];
  why: string[];
  /** Both sides' admins signed the connection it was counted under. */
  connected: boolean;
  /** A disconnection held here that the closing doesn't mention. */
  disconnected: boolean;
}
/** What a reader holds about a group whose answer was counted. */
export interface LinkedEvidence { bundle?: DecisionBundle; held?: { closes?: unknown[]; ballots?: unknown[] }; links?: unknown[]; private?: boolean }

export type DecisionReport =
  | { status: "invalid"; reason: string }
  | { status: "proved" | "partly" | "contested"; verified: string[] | null;
      reported: { winners: string[]; weights: Record<string, number> } | null;
      signed: number; signedCounts: Record<string, number>;
      stated: string[]; conflicts: string[]; uncounted: string[]; linked: Record<string, LinkedReport> };

/** Binds records to one room without carrying the room's capability. */
export const decisionScope = (room: string): string => "room-decision:" + digest(["qos/decision-room/1", room]);
/** Signs with the group seat's own key, so a ballot is tied to the seat that cast it. */
export const decisionSigner = (room: string, seed: Uint8Array) => roomSigner(seed, decisionScope(room), membershipScope(room));

/** The membership records a group's present roster is replayed from. */
export function rosterOf(group: Group): string[] {
  const log = group.membership;
  return log?.root ? [log.root, ...log.records].map((r) => r.signature).sort() : [];
}

const isText = (v: unknown, max: number): v is string => typeof v === "string" && v.length > 0 && v.length <= max;
const isStrings = (v: unknown): v is string[] => Array.isArray(v) && v.every((x) => typeof x === "string");
const isMap = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);
const unique = (v: string[]): boolean => new Set(v).size === v.length;
const same = (a: string[], b: string[]): boolean => a.length === b.length && [...a].sort().join("\n") === [...b].sort().join("\n");

/** `keys` is how many fields each version has; a version not listed is refused. */
function genuine(scope: string, record: unknown, kind: string, keys: Record<number, number>): boolean {
  const d = (record as RoomRecord<Record<string, unknown>> | null)?.data;
  return isMap(d) && d.kind === kind && typeof d.v === "number" && Object.keys(d).length === keys[d.v]
    && isText(d.group, 64) && isText(d.poll, 128) && verifyRoomRecord(scope, record);
}

export function isQuestion(scope: string, r: unknown): r is RoomRecord<QuestionData> {
  if (!genuine(scope, r, "question", { 1: 8, 2: 9 })) return false;
  const d = (r as RoomRecord<QuestionData>).data;
  return isText(d.question, 2000) && (d.method === "approval" || d.method === "ranked")
    && isText(d.admission, 128) && Number.isSafeInteger(d.at) && (d.v === 1 || isText(d.answers, 128));
}
export function isLink(scope: string, r: unknown): r is RoomRecord<LinkData> {
  const d = (r as RoomRecord<LinkData> | null)?.data;
  return isMap(d) && d.kind === "link" && d.v === 1 && Object.keys(d).length === 7 && isText(d.group, 64) && isText(d.to, 64)
    && d.group !== d.to && typeof d.on === "boolean" && isText(d.admission, 128) && Number.isSafeInteger(d.at) && verifyRoomRecord(scope, r);
}
const isLinkedVote = (v: unknown): v is LinkedVote => isMap(v) && Object.keys(v).length === 3 && isStrings(v.choices) && unique(v.choices)
  && (v.close === null || isText(v.close, 128)) && isStrings(v.links) && v.links.length <= 2 && unique(v.links);
export function isBallot(scope: string, r: unknown): r is RoomRecord<BallotData> {
  if (!genuine(scope, r, "ballot", { 1: 8 })) return false;
  const d = (r as RoomRecord<BallotData>).data;
  return isText(d.question, 128) && isText(d.admission, 128) && isStrings(d.choices) && unique(d.choices)
    && Number.isSafeInteger(d.seq) && d.seq >= 0;
}
export function isClose(scope: string, r: unknown): r is RoomRecord<CloseData> {
  if (!genuine(scope, r, "close", { 1: 13, 2: 14 })) return false;
  const d = (r as RoomRecord<CloseData>).data;
  return isText(d.question, 128) && isStrings(d.roster) && unique(d.roster)
    && Array.isArray(d.options) && d.options.every((o) => isMap(o) && isText(o.text, 2000) && o.id === optionId(o.text))
    && unique(d.options.map((o) => o.id)) && isStrings(d.ballots) && unique(d.ballots)
    && isMap(d.stated) && Object.values(d.stated).every((c) => isStrings(c) && unique(c))
    && isMap(d.weights) && Object.values(d.weights).every((w) => typeof w === "number" && Number.isFinite(w) && w >= 0)
    && isCountedBy(d.countedBy) && isStrings(d.winners) && Number.isSafeInteger(d.at)
    && (d.v === 1 || (isMap(d.linked) && !Object.hasOwn(d.linked, d.group)
      && Object.entries(d.linked).every(([id, v]) => isText(id, 64) && isLinkedVote(v))));
}

/** Whether a record was signed by a seat that is an admin of `group`. */
export const byAdmin = (group: Group, r: RoomRecord<LinkData>): boolean =>
  Object.values(group.members).some((m) => m.roomKey === r.author && m.admission === r.data.admission && m.role === "admin");

/** Recount a decision from its records. `held` is what this browser already
 *  has for the same question; only records that check are used against it. */
export function verifyDecision(room: string, bundle: DecisionBundle,
  held: { closes?: unknown[]; ballots?: unknown[] } = {}, answers: Record<string, LinkedEvidence> = {}): DecisionReport {
  const invalid = (reason: string): DecisionReport => ({ status: "invalid", reason });
  const scope = decisionScope(room);
  const { question, close } = bundle;
  if (!isQuestion(scope, question)) return invalid("the question isn't a signed record this version can read");
  if (!isClose(scope, close)) return invalid("the closing isn't a signed record this version can read");
  const q = question.data, c = close.data;
  if (c.group !== q.group || c.poll !== q.poll || c.question !== question.signature) return invalid("the closing is for another question");
  if (close.author !== question.author) return invalid("only the person who asked can close it");

  // The roster is replayed from the group's own signed membership records.
  const group = groupFromRoot(room, q.group, bundle.root);
  if (!group) return invalid("the group's founding record doesn't match its id");
  mergeMembershipSnapshot(group, room, bundle.membership);
  const receipts = new Set([bundle.root, ...(group.membership?.records ?? [])]
    .filter((r) => r.author === question.author).map((r) => r.signature));
  if (!receipts.has(q.admission)) return invalid("the person who asked wasn't admitted to the group");
  if (!same(rosterOf(group), c.roster)) return invalid("the members don't match the ones it was counted over");
  const seats = new Map(Object.values(group.members).map((m) => [m.roomKey ?? "", m]));

  const options = new Set(c.options.map((o) => o.id));
  const known = (choices: string[]) => choices.every((x) => options.has(x));
  const bySignature = new Map(bundle.ballots.map((b) => [b.signature, b]));
  const counted = new Map<string, BallotData>();
  for (const signature of c.ballots) {
    const b = bySignature.get(signature);
    if (!b || !isBallot(scope, b)) return invalid("a counted vote is missing or its signature doesn't check");
    const d = b.data;
    if (d.group !== q.group || d.poll !== q.poll || d.question !== question.signature) return invalid("a counted vote is for another question");
    if (seats.get(b.author)?.admission !== d.admission) return invalid("a counted vote isn't from a current member");
    if (counted.has(b.author)) return invalid("someone was counted twice");
    if (!known(d.choices)) return invalid("a counted vote names an option that isn't on the question");
    counted.set(b.author, d);
  }
  const ballots: Record<string, string[]> = Object.fromEntries([...counted].map(([k, d]) => [k, d.choices]));
  for (const [voter, choices] of Object.entries(c.stated)) {
    if (counted.has(voter)) return invalid("someone was counted twice");
    if (!known(choices)) return invalid("a counted vote names an option that isn't on the question");
    ballots[voter] = choices;
  }
  const own = Object.keys(ballots).length;
  const linked: Record<string, LinkedReport> = {};
  for (const [id, vote] of Object.entries(c.linked ?? {})) {
    if (!known(vote.choices)) return invalid("a group's answer names an option that isn't on the question");
    if (Object.hasOwn(ballots, "group:" + id)) return invalid("a group was counted twice");
    ballots["group:" + id] = vote.choices;
    const found = checkLinked(room, group, id, vote, question.signature, options, Object.hasOwn(answers, id) ? answers[id] : {});
    if (typeof found === "string") return invalid(found);
    linked[id] = found;
  }
  if (!same(Object.keys(ballots), Object.keys(c.weights))) return invalid("the weights don't match the voters");
  if (c.countedBy === "democratic" && own > seats.size) return invalid("more votes were counted than the group has members");
  if (c.countedBy === "democratic" && Object.values(c.weights).some((w) => w !== 1)) return invalid("it says one vote each, but the weights differ");
  const pollOf = (votes: Record<string, string[]>) =>
    ({ method: q.method, options: c.options.map((o) => ({ ...o, by: "", at: 0 })), ballots: votes }) as unknown as Poll;
  const recount = tally(pollOf(ballots), c.weights);
  if (!same(recount.winners, c.winners)) return invalid("the votes don't add up to the stated result");

  const stated: string[] = [];
  const unsigned = Object.keys(c.stated).length;
  if (unsigned) stated.push(`${unsigned} vote${unsigned === 1 ? "" : "s"} not signed by the voter`);
  // Ratings and delegations aren't signed, so only "one each" can be recomputed.
  if (c.v === 1 ? c.countedBy !== "democratic" : Object.values(c.weights).some((w) => w !== 1)) stated.push("how much each vote weighed");

  const forThis = (d: Head & { question: string }) => d.group === q.group && d.poll === q.poll && d.question === question.signature;
  const conflicts: string[] = [], uncounted: string[] = [];
  for (const other of held.closes ?? []) {
    if (isClose(scope, other) && forThis(other.data) && other.author === close.author && other.signature !== close.signature
      && digest(other.data) !== digest(c)) conflicts.push("the person who asked signed a different closing too");
  }
  for (const b of held.ballots ?? []) {
    if (!isBallot(scope, b) || !forThis(b.data) || seats.get(b.author)?.admission !== b.data.admission) continue;
    const mine = counted.get(b.author);
    if (mine && b.data.seq === mine.seq && !same(b.data.choices, mine.choices)) conflicts.push(`${b.author} signed two different votes at once`);
    else if (!mine || b.data.seq > mine.seq) uncounted.push(b.author);
  }
  const groups = Object.values(linked);
  const status = conflicts.length || groups.some((l) => l.status === "contested") ? "contested"
    : stated.length || groups.some((l) => l.status !== "verified" || !l.connected) ? "partly" : "proved";
  const signedBallots = Object.fromEntries([...counted].map(([k, d]) => [k, d.choices]));
  return { status, verified: status === "proved" ? [...c.winners] : null,
    reported: status === "proved" ? null : { winners: [...c.winners], weights: { ...c.weights } },
    signed: counted.size, signedCounts: liveCounts(pollOf(signedBallots)), stated, conflicts, uncounted: [...new Set(uncounted)].sort(), linked };
}

/** Follow one counted answer to the group's own signed decision, one level
 *  down. A string is why the whole decision doesn't check. */
function checkLinked(room: string, asker: Group, id: string, vote: LinkedVote, question: string,
  options: Set<string>, evidence: LinkedEvidence): LinkedReport | string {
  const scope = decisionScope(room);
  const report = (status: LinkedReport["status"], why: string[] = [], connected = false, disconnected = false): LinkedReport =>
    ({ status, choices: [...vote.choices], why, connected, disconnected });
  const links = (evidence.links ?? []).filter((r): r is RoomRecord<LinkData> => isLink(scope, r));
  const pinned = links.filter((l) => vote.links.includes(l.signature));
  const { bundle } = evidence;
  const other = bundle && groupFromRoot(room, id, bundle.root);
  if (bundle && other) mergeMembershipSnapshot(other, room, bundle.membership);
  // Each side's word, signed by someone who was its admin when it decided.
  const side = (from: Group, to: string) => pinned.find((l) => l.data.on && l.data.group === from.id && l.data.to === to && byAdmin(from, l));
  const ours = side(asker, id), theirs = other ? side(other, asker.id) : undefined;
  const ended = (mine: RoomRecord<LinkData> | undefined, g: Group | null | undefined) => !!mine && !!g && links.some((l) => !l.data.on
    && l.data.group === mine.data.group && l.data.to === mine.data.to && l.data.at > mine.data.at && (l.author === mine.author || byAdmin(g, l)));
  const finish = (status: LinkedReport["status"], why: string[] = []) =>
    report(status, why, !!ours && !!theirs, ended(ours, asker) || ended(theirs, other));

  if (evidence.private) return report("private");
  if (vote.close === null) return finish("reported");
  if (!bundle || bundle.close?.signature !== vote.close) return finish("missing", ["its signed decision isn't in this browser"]);
  if (bundle.close.data.group !== id || bundle.question.data.answers !== question) return "a group's signed decision is for another question";
  const r = verifyDecision(room, bundle, evidence.held);
  if (r.status === "invalid") return finish("missing", [`its signed decision doesn't check from the records here: ${r.reason}`]);
  const winners = (r.verified ?? r.reported?.winners ?? []).filter((w) => options.has(w));
  if (!same(winners, vote.choices)) return "a group's signed decision isn't the answer that was counted for it";
  return finish(r.status === "proved" ? "verified" : r.status, [...r.conflicts, ...r.stated]);
}

/** This identity's seat in the group, if its key signs for it and the group's membership is signed. */
export function signingSeat(room: string, seed: Uint8Array, group: Group): { member: Member; sign: ReturnType<typeof decisionSigner>["sign"] } | null {
  const signer = decisionSigner(room, seed);
  const member = Object.values(group.members).find((m) => m.roomKey === signer.author);
  return group.membership?.root && member?.admission ? { member, sign: signer.sign } : null;
}

export function signQuestion(room: string, seed: Uint8Array, group: Group, poll: Poll, answers?: string): RoomRecord<QuestionData> | null {
  const seat = signingSeat(room, seed, group);
  return seat && seat.sign<QuestionData>({ ...(answers ? { v: 2, answers } : { v: 1 }), kind: "question", group: group.id, poll: poll.id,
    question: poll.question, method: poll.method, admission: seat.member.admission!, at: poll.createdAt });
}

/** One side of a connection, signed by an admin's seat. */
export function signLink(room: string, seed: Uint8Array, group: Group, to: string, on: boolean, at: number): RoomRecord<LinkData> | null {
  const seat = signingSeat(room, seed, group);
  return seat?.member.role === "admin" ? seat.sign<LinkData>({ v: 1, kind: "link", group: group.id, to, on, admission: seat.member.admission!, at }) : null;
}

export function signBallot(room: string, seed: Uint8Array, group: Group, question: RoomRecord<QuestionData>,
  choices: string[], seq: number): RoomRecord<BallotData> | null {
  const seat = signingSeat(room, seed, group);
  return seat && seat.sign<BallotData>({ v: 1, kind: "ballot", group: group.id, poll: question.data.poll,
    question: question.signature, admission: seat.member.admission!, choices, seq });
}

/** The newest signed ballot of each voter. */
export function latestBallots(ballots: Iterable<RoomRecord<BallotData>>): Map<string, RoomRecord<BallotData>> {
  const latest = new Map<string, RoomRecord<BallotData>>();
  for (const b of ballots) {
    const old = latest.get(b.author);
    if (!old || b.data.seq > old.data.seq || (b.data.seq === old.data.seq && b.signature < old.signature)) latest.set(b.author, b);
  }
  return latest;
}

/** Sign the closing of a poll this identity asked. A counted vote that has no
 *  matching signed ballot is listed without the voter's name. */
export function signClose(room: string, seed: Uint8Array, group: Group, poll: Poll,
  question: RoomRecord<QuestionData>, held: Iterable<RoomRecord<BallotData>>, at: number,
  answerOf: (group: string) => Pick<LinkedVote, "close" | "links"> = () => ({ close: null, links: [] })): RoomRecord<CloseData> | null {
  const seat = signingSeat(room, seed, group);
  if (!seat || !poll.result) return null;
  const options = poll.options.map((o) => ({ id: o.id, text: o.text }));
  const known = new Set(options.map((o) => o.id));
  const latest = latestBallots(held);
  const ballots: string[] = [], weights: Record<string, number> = {}, loose: { choices: string[]; weight: number }[] = [];
  const linked: Record<string, LinkedVote> = {};
  for (const [voter, raw] of Object.entries(poll.ballots)) {
    const weight = poll.groupWeights?.[voter] ?? 0;
    const choices = [...new Set(raw.filter((c) => known.has(c)))];
    if (weight <= 0 || !choices.length) continue;
    if (voter.startsWith("group:")) {
      const id = voter.slice("group:".length);
      linked[id] = { choices, ...answerOf(id) }; weights[voter] = weight;
      continue;
    }
    const member = group.members[voter];
    const signed = member?.roomKey ? latest.get(member.roomKey) : undefined;
    if (signed && signed.data.admission === member.admission && signed.data.choices.join() === choices.join()) {
      ballots.push(signed.signature); weights[signed.author] = weight;
    } else loose.push({ choices, weight });
  }
  // Sorted by what they say, so their order doesn't hint at who cast them.
  const text = (l: { choices: string[]; weight: number }) => l.choices.join() + " " + l.weight;
  loose.sort((a, b) => (text(a) < text(b) ? -1 : 1));
  const stated: Record<string, string[]> = {};
  loose.forEach((l, i) => { stated[`unsigned-${i + 1}`] = l.choices; weights[`unsigned-${i + 1}`] = l.weight; });
  return seat.sign<CloseData>({ ...(Object.keys(linked).length ? { v: 2, linked } : { v: 1 }), kind: "close", group: group.id, poll: poll.id, question: question.signature,
    roster: rosterOf(group), options, ballots: ballots.sort(), stated, weights,
    countedBy: poll.countedBy ?? "democratic", winners: [...poll.result.winners], at });
}
