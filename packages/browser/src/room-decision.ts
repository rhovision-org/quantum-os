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

type Head = { v: 1; group: string; poll: string };
export type QuestionData = Head & { kind: "question"; question: string; method: PollMethod; admission: string; at: number };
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
};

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
export type DecisionReport =
  | { status: "invalid"; reason: string }
  | { status: "proved" | "partly" | "contested"; verified: string[] | null;
      reported: { winners: string[]; weights: Record<string, number> } | null;
      signed: number; signedCounts: Record<string, number>;
      stated: string[]; conflicts: string[]; uncounted: string[] };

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

function genuine(scope: string, record: unknown, kind: string, keys: number): boolean {
  const d = (record as RoomRecord<Record<string, unknown>> | null)?.data;
  return isMap(d) && d.kind === kind && d.v === DECISION_VERSION && Object.keys(d).length === keys
    && isText(d.group, 64) && isText(d.poll, 128) && verifyRoomRecord(scope, record);
}

export function isQuestion(scope: string, r: unknown): r is RoomRecord<QuestionData> {
  if (!genuine(scope, r, "question", 8)) return false;
  const d = (r as RoomRecord<QuestionData>).data;
  return isText(d.question, 2000) && (d.method === "approval" || d.method === "ranked")
    && isText(d.admission, 128) && Number.isSafeInteger(d.at);
}
export function isBallot(scope: string, r: unknown): r is RoomRecord<BallotData> {
  if (!genuine(scope, r, "ballot", 8)) return false;
  const d = (r as RoomRecord<BallotData>).data;
  return isText(d.question, 128) && isText(d.admission, 128) && isStrings(d.choices) && unique(d.choices)
    && Number.isSafeInteger(d.seq) && d.seq >= 0;
}
export function isClose(scope: string, r: unknown): r is RoomRecord<CloseData> {
  if (!genuine(scope, r, "close", 13)) return false;
  const d = (r as RoomRecord<CloseData>).data;
  return isText(d.question, 128) && isStrings(d.roster) && unique(d.roster)
    && Array.isArray(d.options) && d.options.every((o) => isMap(o) && isText(o.text, 2000) && o.id === optionId(o.text))
    && unique(d.options.map((o) => o.id)) && isStrings(d.ballots) && unique(d.ballots)
    && isMap(d.stated) && Object.values(d.stated).every((c) => isStrings(c) && unique(c))
    && isMap(d.weights) && Object.values(d.weights).every((w) => typeof w === "number" && Number.isFinite(w) && w >= 0)
    && isCountedBy(d.countedBy) && isStrings(d.winners) && Number.isSafeInteger(d.at);
}

/** Recount a decision from its records. `held` is what this browser already
 *  has for the same question; only records that check are used against it. */
export function verifyDecision(room: string, bundle: DecisionBundle,
  held: { closes?: unknown[]; ballots?: unknown[] } = {}): DecisionReport {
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
  if (!same(Object.keys(ballots), Object.keys(c.weights))) return invalid("the weights don't match the voters");
  if (c.countedBy === "democratic" && Object.keys(ballots).length > seats.size) return invalid("more votes were counted than the group has members");
  if (c.countedBy === "democratic" && Object.values(c.weights).some((w) => w !== 1)) return invalid("it says one vote each, but the weights differ");
  const pollOf = (votes: Record<string, string[]>) =>
    ({ method: q.method, options: c.options.map((o) => ({ ...o, by: "", at: 0 })), ballots: votes }) as unknown as Poll;
  const recount = tally(pollOf(ballots), c.weights);
  if (!same(recount.winners, c.winners)) return invalid("the votes don't add up to the stated result");

  const stated: string[] = [];
  const unsigned = Object.keys(c.stated).length;
  if (unsigned) stated.push(`${unsigned} vote${unsigned === 1 ? "" : "s"} not signed by the voter`);
  if (c.countedBy !== "democratic") stated.push("how much each vote weighed");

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
  const status = conflicts.length ? "contested" : stated.length ? "partly" : "proved";
  const signedBallots = Object.fromEntries([...counted].map(([k, d]) => [k, d.choices]));
  return { status, verified: status === "proved" ? [...c.winners] : null,
    reported: status === "proved" ? null : { winners: [...c.winners], weights: { ...c.weights } },
    signed: counted.size, signedCounts: liveCounts(pollOf(signedBallots)), stated, conflicts, uncounted: [...new Set(uncounted)].sort() };
}

/** This identity's seat in the group, if its key signs for it and the group's membership is signed. */
export function signingSeat(room: string, seed: Uint8Array, group: Group): { member: Member; sign: ReturnType<typeof decisionSigner>["sign"] } | null {
  const signer = decisionSigner(room, seed);
  const member = Object.values(group.members).find((m) => m.roomKey === signer.author);
  return group.membership?.root && member?.admission ? { member, sign: signer.sign } : null;
}

export function signQuestion(room: string, seed: Uint8Array, group: Group, poll: Poll): RoomRecord<QuestionData> | null {
  const seat = signingSeat(room, seed, group);
  return seat && seat.sign<QuestionData>({ v: 1, kind: "question", group: group.id, poll: poll.id,
    question: poll.question, method: poll.method, admission: seat.member.admission!, at: poll.createdAt });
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
  question: RoomRecord<QuestionData>, held: Iterable<RoomRecord<BallotData>>, at: number): RoomRecord<CloseData> | null {
  const seat = signingSeat(room, seed, group);
  if (!seat || !poll.result) return null;
  const options = poll.options.map((o) => ({ id: o.id, text: o.text }));
  const known = new Set(options.map((o) => o.id));
  const latest = latestBallots(held);
  const ballots: string[] = [], weights: Record<string, number> = {}, loose: { choices: string[]; weight: number }[] = [];
  for (const [voter, raw] of Object.entries(poll.ballots)) {
    const weight = poll.groupWeights?.[voter] ?? 0;
    const choices = [...new Set(raw.filter((c) => known.has(c)))];
    if (weight <= 0 || !choices.length) continue;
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
  return seat.sign<CloseData>({ v: 1, kind: "close", group: group.id, poll: poll.id, question: question.signature,
    roster: rosterOf(group), options, ballots: ballots.sort(), stated, weights,
    countedBy: poll.countedBy ?? "democratic", winners: [...poll.result.winners], at });
}
