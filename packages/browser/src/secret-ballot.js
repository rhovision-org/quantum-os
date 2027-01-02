// secret-ballot.js — the core of a secret-shared tally (quantum-os#504).
//
// Design: ../../../docs/secret-ballots.md. The short version:
//
// A ballot is never encrypted. It is split into Shamir shares, one for each of
// n talliers, and any t of them (2 <= t <= n) can open the TOTALS. Fewer than t
// shares say nothing about a ballot, against an attacker of any power, given
// good randomness, fewer than t colluding talliers and private delivery. What
// goes on a public record is one salted SHA-256 commitment per tallier: the
// record that the voter voted and what a complaint is checked against. Those
// commitments hide only computationally. The exact guarantees and limits are
// in the design doc, "Guarantees and limits".
//
// What this file holds, each part pure and recomputable:
//
//   field          arithmetic mod P = 2^61 - 1 (BigInt)
//   shares         shamirShare / openPoints, with a cross-check that every
//                  share lies on one polynomial, so a lying tallier shows
//   encoding       approval, ranked (full rankings, up to 5 options), estimate
//                  (bins) and consent, each as cells of 0 or 1
//   ballots        makeBallot: shares + validity material + commitments
//   validity       a Prio-style check that each cell is 0 or 1 (and that a
//                  one-hot ballot has exactly one 1) without seeing any cell
//   tally          tallierSums (weighted), openTotals, toTallyInput for the
//                  existing tally (`rho:gov:tally`, `polls.ts` `tally`)
//   leaks          leakWarnings: what the totals alone may reveal
//
// What it does NOT do: deliver shares to talliers (that needs a confidential
// channel per tallier, the ML-KEM decision in the design), store commitments on
// chain, or draw a UI. A tallier who is offline at close holds up its shares;
// with n > t the others still open the totals.
//
// Validity, briefly. For each cell x the voter also shares random u, v, the
// coefficients of h = f·g where f(z) = u + (x-u)z and g(z) = v + (x-1-v)z, and a
// multiplication triple (a, b, c = ab). Talliers open h(1), which is x(x-1) and
// must be 0, and check h(r) = f(r)g(r) at a challenge r chosen after ballots are
// fixed, using the triple. With r uniform and independent of the ballot, a
// cheating voter passes with probability at most 2/P per cell (2m/P for m
// cells), if the talliers follow the protocol. Every value opened is 0 or uniformly random, so the check
// reveals nothing about an honest ballot. (Corrigan-Gibbs and Boneh, "Prio",
// NSDI 2017.) The challenge r must not be known to voters when they commit,
// for example the hash of the closed commitment set and of nonces each tallier
// publishes after close (`challengeFrom`).
//
// Plain JS, no imports, so the browser and the Node agents load the same file.
//   node packages/browser/src/secret-ballot.js --selftest

export const P = (1n << 61n) - 1n;
export const VERSION = "secret-ballot/1";
export const MAX_RANKED_OPTIONS = 5;
export const MAX_TALLIERS = 32;
/**
 * Weights are whole numbers and every total is at most this, so each total is
 * exact both as a field element (it is far below P) and as a JS number.
 */
export const MAX_TOTAL_WEIGHT = Number.MAX_SAFE_INTEGER;

// ---------------------------------------------------------------- field

export const mod = (a) => { const r = BigInt(a) % P; return r < 0n ? r + P : r; };
export const add = (a, b) => mod(a + b);
export const sub = (a, b) => mod(a - b);
export const mul = (a, b) => mod(a * b);
export function pow(a, e) {
  let r = 1n, b = mod(a), k = BigInt(e);
  while (k > 0n) { if (k & 1n) r = mul(r, b); b = mul(b, b); k >>= 1n; }
  return r;
}
export const inv = (a) => {
  if (mod(a) === 0n) throw new Error("no inverse of 0");
  return pow(a, P - 2n);
};

const hex = (x) => mod(x).toString(16);
const unhex = (s) => {
  if (typeof s !== "string" || !/^[0-9a-f]{1,16}$/.test(s)) throw new Error("bad field element");
  const v = BigInt("0x" + s);
  if (v >= P) throw new Error("field element out of range");
  return v;
};

function defaultRng(n) {
  const out = new Uint8Array(n);
  globalThis.crypto.getRandomValues(out);
  return out;
}

/** A uniform field element. `rng(n)` returns n random bytes. */
export function randField(rng = defaultRng) {
  for (;;) {
    const b = rng(8);
    let v = 0n;
    for (const x of b) v = (v << 8n) | BigInt(x);
    v &= P; // 61 bits
    if (v < P) return v;
  }
}

// ---------------------------------------------------------------- shares

export function checkCommittee({ t, n } = {}) {
  if (!Number.isInteger(t) || !Number.isInteger(n)) throw new Error("committee needs whole t and n");
  if (t < 2) throw new Error("t must be at least 2: with t = 1 every share is the ballot itself");
  if (n < t || n > MAX_TALLIERS) throw new Error(`need t <= n <= ${MAX_TALLIERS}`);
  return { t, n };
}

/** Shamir shares of `secret` at x = 1..n, any t of which recover it. */
export function shamirShare(secret, committee, rng = defaultRng) {
  const { t, n } = checkCommittee(committee);
  const coeffs = [mod(secret)];
  for (let i = 1; i < t; i++) coeffs.push(randField(rng));
  const shares = [];
  for (let x = 1; x <= n; x++) {
    let y = 0n;
    for (let i = coeffs.length - 1; i >= 0; i--) y = add(mul(y, BigInt(x)), coeffs[i]);
    shares.push(y);
  }
  return shares;
}

/** Lagrange interpolation of `points` ([{x, y}]) evaluated at `at`. */
export function interpolate(points, at = 0n) {
  let acc = 0n;
  const z = mod(at);
  for (let i = 0; i < points.length; i++) {
    let num = 1n, den = 1n;
    const xi = mod(points[i].x);
    for (let j = 0; j < points.length; j++) {
      if (i === j) continue;
      const xj = mod(points[j].x);
      num = mul(num, sub(z, xj));
      den = mul(den, sub(xi, xj));
    }
    acc = add(acc, mul(mod(points[i].y), mul(num, inv(den))));
  }
  return acc;
}

function subsets(arr, k) {
  const out = [];
  const pick = (start, acc) => {
    if (acc.length === k) { out.push(acc.slice()); return; }
    for (let i = start; i < arr.length; i++) { acc.push(arr[i]); pick(i + 1, acc); acc.pop(); }
  };
  pick(0, []);
  return out;
}

/**
 * Open a shared value from talliers' points ([{x, y}]). Every point must lie on
 * one polynomial of degree t-1, so a tallier who reports a wrong value is
 * caught. With n >= t + 2 points the odd one out is named in `suspects`.
 */
export function openPoints(points, t) {
  if (points.length < t) return { ok: false, reason: `need ${t} talliers, have ${points.length}` };
  const xs = new Set(points.map((p) => Number(p.x)));
  if (xs.size !== points.length) return { ok: false, reason: "two answers from one tallier" };
  const base = points.slice(0, t);
  const fits = (pts) => points.filter((p) => interpolate(pts, BigInt(p.x)) === mod(p.y));
  if (fits(base).length === points.length) return { ok: true, value: interpolate(base, 0n) };
  let best = null;
  for (const s of subsets(points, t)) {
    const agree = fits(s);
    if (!best || agree.length > best.agree.length) best = { s, agree };
  }
  const suspects = best.agree.length >= t + 1
    ? points.filter((p) => !best.agree.includes(p)).map((p) => Number(p.x))
    : [];
  return { ok: false, reason: "talliers disagree", suspects };
}

// ---------------------------------------------------------------- encoding

function permutations(items) {
  if (items.length <= 1) return [items.slice()];
  const out = [];
  items.forEach((it, i) => {
    for (const rest of permutations(items.slice(0, i).concat(items.slice(i + 1)))) out.push([it, ...rest]);
  });
  return out;
}

/**
 * The cells a ballot is made of, for a spec:
 *   { mode: "approval", options }        one cell per option
 *   { mode: "ranked", options }          one cell per full ranking (<= 5 options)
 *   { mode: "estimate", bins }           one cell per bin; bins are ascending lower edges
 *   { mode: "consent" }                  one cell: "I object"
 * `oneHot` says exactly one cell must be 1.
 */
export function cellsOf(spec) {
  const mode = spec?.mode;
  if (mode === "approval") {
    const options = uniqueOptions(spec.options);
    return { mode, oneHot: false, labels: options.map((o) => [o]) };
  }
  if (mode === "ranked") {
    const options = uniqueOptions(spec.options);
    if (options.length > MAX_RANKED_OPTIONS) {
      throw new Error(`a secret ranked ballot supports up to ${MAX_RANKED_OPTIONS} options`);
    }
    const sorted = options.slice().sort();
    return { mode, oneHot: true, labels: permutations(sorted) };
  }
  if (mode === "estimate") {
    const bins = spec.bins;
    if (!Array.isArray(bins) || bins.length < 2 || bins.some((b, i) => typeof b !== "number" || !Number.isFinite(b) || (i && b <= bins[i - 1]))) {
      throw new Error("estimate needs two or more ascending bin edges");
    }
    return { mode, oneHot: true, labels: bins.map((b) => [b]) };
  }
  if (mode === "consent") return { mode, oneHot: false, labels: [["object"]] };
  throw new Error(`unknown secret ballot mode: ${mode}`);
}

function uniqueOptions(options) {
  if (!Array.isArray(options) || options.length < 1) throw new Error("a ballot needs options");
  const out = options.map(String);
  if (new Set(out).size !== out.length) throw new Error("options must be distinct");
  return out;
}

/** A choice as cells of 0 and 1. approval: [ids]; ranked: full ordering; estimate: a number; consent: boolean. */
export function encodeChoice(spec, choice) {
  const { mode, labels } = cellsOf(spec);
  if (mode === "approval") {
    const set = new Set((choice ?? []).map(String));
    for (const c of set) if (!labels.some(([o]) => o === c)) throw new Error(`not an option: ${c}`);
    return labels.map(([o]) => (set.has(o) ? 1 : 0));
  }
  if (mode === "ranked") {
    const key = (choice ?? []).map(String).join("\u0000");
    const i = labels.findIndex((l) => l.join("\u0000") === key);
    if (i < 0) throw new Error("a secret ranked ballot must rank every option once");
    return labels.map((_, j) => (j === i ? 1 : 0));
  }
  if (mode === "estimate") {
    if (typeof choice !== "number" || !Number.isFinite(choice)) throw new Error("an estimate is a number");
    let i = 0;
    for (let j = 0; j < labels.length; j++) if (choice >= labels[j][0]) i = j;
    return labels.map((_, j) => (j === i ? 1 : 0));
  }
  return [choice ? 1 : 0];
}

// ---------------------------------------------------------------- ballots

const FIELDS = ["x", "u", "v", "h0", "h1", "h2", "a", "b", "c"];

async function sha256Hex(text) {
  const d = await globalThis.crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return Array.from(new Uint8Array(d), (b) => b.toString(16).padStart(2, "0")).join("");
}

function packetBody(p) {
  return JSON.stringify([VERSION, p.iid, p.voter, p.tallier, p.cells.map((c) => FIELDS.map((f) => c[f]))]);
}

/** The commitment a voter publishes for one tallier's packet. */
export async function commitPacket(packet) {
  if (typeof packet?.salt !== "string" || !/^[0-9a-f]{64}$/.test(packet.salt)) throw new Error("packet needs a 32-byte salt");
  return sha256Hex(packetBody(packet) + "|" + packet.salt);
}

/** True when a packet (from a tallier, or published in a complaint) matches its commitment. */
export async function verifyPacket(packet, commitment) {
  try { return (await commitPacket(packet)) === commitment; } catch { return false; }
}

/**
 * Make a secret ballot: one packet per tallier, kept private and delivered to
 * that tallier, and one public commitment per tallier.
 */
export async function makeBallot({ iid, voter, spec, choice, committee }, { rng = defaultRng } = {}) {
  if (typeof iid !== "string" || !iid || typeof voter !== "string" || !voter) throw new Error("a ballot needs an issue id and a voter");
  const { n } = checkCommittee(committee);
  const cells = encodeChoice(spec, choice);
  const perTallier = Array.from({ length: n }, () => []);
  for (const cell of cells) {
    const x = BigInt(cell), u = randField(rng), v = randField(rng);
    const fx = sub(x, u), gx = sub(sub(x, 1n), v); // f(z) = u + fx z, g(z) = v + gx z
    const h0 = mul(u, v), h1 = add(mul(u, gx), mul(v, fx)), h2 = mul(fx, gx);
    const a = randField(rng), b = randField(rng), c = mul(a, b);
    const values = { x, u, v, h0, h1, h2, a, b, c };
    const shared = Object.fromEntries(FIELDS.map((f) => [f, shamirShare(values[f], committee, rng)]));
    for (let j = 0; j < n; j++) perTallier[j].push(Object.fromEntries(FIELDS.map((f) => [f, hex(shared[f][j])])));
  }
  const packets = perTallier.map((cs, j) => ({
    v: VERSION, iid, voter, tallier: j + 1, cells: cs,
    salt: Array.from(rng(32), (b) => b.toString(16).padStart(2, "0")).join(""),
  }));
  const commitments = await Promise.all(packets.map(commitPacket));
  return { commitments, packets };
}

/** A packet read from the wire: every field checked, never trusted. */
export function packetFromWire(raw, spec) {
  const { labels } = cellsOf(spec);
  if (!raw || raw.v !== VERSION || typeof raw.iid !== "string" || typeof raw.voter !== "string") throw new Error("not a secret ballot packet");
  if (!Number.isInteger(raw.tallier) || raw.tallier < 1 || raw.tallier > MAX_TALLIERS) throw new Error("bad tallier number");
  if (!Array.isArray(raw.cells) || raw.cells.length !== labels.length) throw new Error("wrong number of cells for this issue");
  const cells = raw.cells.map((c) => Object.fromEntries(FIELDS.map((f) => [f, hex(unhex(c?.[f]))])));
  if (typeof raw.salt !== "string" || !/^[0-9a-f]{64}$/.test(raw.salt)) throw new Error("bad salt");
  return { v: VERSION, iid: raw.iid, voter: raw.voter, tallier: raw.tallier, cells, salt: raw.salt };
}

// ---------------------------------------------------------------- validity

/** The challenge r, from strings fixed only after ballots closed (commitment root, tallier nonces). */
export async function challengeFrom(parts) {
  const h = await sha256Hex(["secret-ballot-challenge/1", ...parts.map(String)].join("|"));
  return mod(BigInt("0x" + h.slice(0, 16)));
}

const cellVals = (c) => Object.fromEntries(FIELDS.map((f) => [f, unhex(c[f])]));

/** A tallier's first message: shares of h(1), d = f(r) - a, e = g(r) - b per cell, and of the cell sum. */
export function validityRound1(packet, r) {
  const rr = mod(r);
  let sum = 0n;
  const cells = packet.cells.map((c) => {
    const s = cellVals(c);
    sum = add(sum, s.x);
    const f = add(s.u, mul(sub(s.x, s.u), rr));
    const g = add(s.v, mul(sub(sub(s.x, 1n), s.v), rr));
    return { hOne: hex(add(add(s.h0, s.h1), s.h2)), d: hex(sub(f, s.a)), e: hex(sub(g, s.b)) };
  });
  return { tallier: packet.tallier, voter: packet.voter, cells, sum: hex(sum) };
}

/** A tallier's second message: its share of f(r)g(r) - h(r) per cell, given the opened d and e. */
export function validityRound2(packet, r, opened) {
  const rr = mod(r);
  const cells = packet.cells.map((c, i) => {
    const s = cellVals(c);
    const d = mod(opened[i].d), e = mod(opened[i].e);
    // [fg] = [c] + d[b] + e[a] + de; adding the constant de to every share keeps it a degree t-1 sharing.
    const fg = add(add(add(s.c, mul(d, s.b)), mul(e, s.a)), mul(d, e));
    const h = add(add(s.h0, mul(s.h1, rr)), mul(s.h2, mul(rr, rr)));
    return { sigma: hex(sub(fg, h)) };
  });
  return { tallier: packet.tallier, voter: packet.voter, cells };
}

function openField(msgs, t, pick) {
  return openPoints(msgs.map((m) => ({ x: BigInt(m.tallier), y: unhex(pick(m)) })), t);
}

/**
 * Open one voter's first-round messages (one per tallier, any t of them).
 * Anyone can run this on what talliers published. Returns
 * { valid: true, opened: [{d, e}, …] } for validityRound2, or { valid: false, reason, suspects? }.
 */
export function openRound1(r1, spec, committee) {
  const { t } = checkCommittee(committee);
  const { oneHot, labels } = cellsOf(spec);
  if (r1.length < t) return { valid: false, reason: "not enough talliers" };
  if (r1.some((m) => m.cells.length !== labels.length)) return { valid: false, reason: "wrong number of cells" };
  if (oneHot) {
    const s = openField(r1, t, (m) => m.sum);
    if (!s.ok) return { valid: false, reason: s.reason, suspects: s.suspects };
    if (s.value !== 1n) return { valid: false, reason: "a one-choice ballot does not have exactly one choice" };
  }
  const opened = [];
  for (let i = 0; i < labels.length; i++) {
    const h1 = openField(r1, t, (m) => m.cells[i].hOne);
    if (!h1.ok) return { valid: false, reason: h1.reason, suspects: h1.suspects };
    if (h1.value !== 0n) return { valid: false, reason: `cell ${i} is not 0 or 1` };
    const d = openField(r1, t, (m) => m.cells[i].d), e = openField(r1, t, (m) => m.cells[i].e);
    if (!d.ok || !e.ok) return { valid: false, reason: "talliers disagree", suspects: (d.suspects ?? e.suspects) };
    opened.push({ d: d.value, e: e.value });
  }
  return { valid: true, opened };
}

/** Check one voter's second-round messages: every cell's product check must open to 0. */
export function checkRound2(r2, spec, committee) {
  const { t } = checkCommittee(committee);
  const { labels } = cellsOf(spec);
  if (r2.length < t) return { valid: false, reason: "not enough talliers" };
  if (r2.some((m) => m.cells.length !== labels.length)) return { valid: false, reason: "wrong number of cells" };
  for (let i = 0; i < labels.length; i++) {
    const sg = openField(r2, t, (m) => m.cells[i].sigma);
    if (!sg.ok) return { valid: false, reason: sg.reason, suspects: sg.suspects };
    if (sg.value !== 0n) return { valid: false, reason: `cell ${i} failed the product check` };
  }
  return { valid: true };
}

/**
 * Run the whole check for one voter, from the packets the talliers hold (in one
 * process, for tests and a single coordinator; in a room each tallier computes
 * its own round messages, publishes them, and anyone runs openRound1 and checkRound2).
 * Returns { valid, reason?, suspects? }.
 */
export function checkValidity(packets, r, spec, committee) {
  const one = openRound1(packets.map((p) => validityRound1(p, r)), spec, committee);
  if (!one.valid) return one;
  return checkRound2(packets.map((p) => validityRound2(p, r, one.opened)), spec, committee);
}

// ---------------------------------------------------------------- tally

/**
 * A tallier's published sums: per cell, the weighted sum of its shares over the
 * valid ballots it holds. `weights` maps voter → whole-number weight (from
 * `resolveWeights`; 1 when equal). A voter with no weight counts 0.
 */
export function tallierSums(packets, weights = {}) {
  if (!packets.length) throw new Error("no ballots to sum");
  const tallier = packets[0].tallier, len = packets[0].cells.length;
  const sums = Array(len).fill(0n);
  const used = {};
  let total = 0;
  for (const p of packets) {
    if (p.tallier !== tallier || p.cells.length !== len) throw new Error("packets from different talliers or issues");
    if (Object.hasOwn(used, p.voter)) throw new Error(`two ballots from ${p.voter}`);
    const w = weights[p.voter] ?? 0;
    if (!Number.isSafeInteger(w) || w < 0) throw new Error(`weight for ${p.voter} must be a whole number`);
    total += w;
    if (total > MAX_TOTAL_WEIGHT) throw new Error("total weight is out of range");
    used[p.voter] = w;
    p.cells.forEach((c, i) => { sums[i] = add(sums[i], mul(unhex(c.x), BigInt(w))); });
  }
  const sorted = Object.fromEntries(Object.keys(used).sort().map((v) => [v, used[v]]));
  return { tallier, voters: Object.keys(sorted), weights: sorted, sums: sums.map(hex) };
}

/** Open the totals from at least t talliers' sums; every tallier must agree. */
export function openTotals(sumMessages, committee) {
  const { t } = checkCommittee(committee);
  if (sumMessages.length < t) return { ok: false, reason: `need sums from ${t} talliers` };
  // Talliers must say they summed the same ballots with the same weights. This
  // compares what they report; it does not prove the report is the authorized
  // roll and weights, which the caller checks against the issue's record.
  const roll = JSON.stringify(sumMessages[0].weights ?? sumMessages[0].voters);
  if (sumMessages.some((m) => JSON.stringify(m.weights ?? m.voters) !== roll)) {
    return { ok: false, reason: "talliers summed different ballots or weights", voters: sumMessages.map((m) => ({ tallier: m.tallier, weights: m.weights })) };
  }
  const totals = [];
  for (let i = 0; i < sumMessages[0].sums.length; i++) {
    const o = openField(sumMessages, t, (m) => m.sums[i]);
    if (!o.ok) return { ok: false, reason: o.reason, suspects: o.suspects };
    if (o.value > BigInt(MAX_TOTAL_WEIGHT)) return { ok: false, reason: "a total is out of range" };
    totals.push(Number(o.value));
  }
  return { ok: true, totals };
}

/**
 * Totals as input to the existing tally: one synthetic ballot per option or
 * ranking, weighted by its total. With `polls.ts` `tally` this gives the same
 * per-option counts, rounds and winners as the plain ballots would
 * (test/secret-ballot.test.mjs), with one difference: an approval result's
 * `totalBallots` is the sum of approvals, not the weight of non-empty ballots,
 * which the totals cannot show. Equivalence with `rho:gov:tally` on chain is
 * not yet tested. Estimate gives a histogram and the median bin; consent the
 * weight objecting.
 */
export function toTallyInput(spec, totals) {
  const { mode, labels } = cellsOf(spec);
  if (totals.length !== labels.length) throw new Error("totals do not match this issue");
  if (mode === "approval" || mode === "ranked") {
    const ballots = {}, weights = {};
    labels.forEach((l, i) => {
      if (!totals[i]) return;
      const key = (mode === "approval" ? "opt:" : "rank:") + l.join(">");
      ballots[key] = l.map(String);
      weights[key] = totals[i];
    });
    return { mode, ballots, weights };
  }
  if (mode === "estimate") {
    const histogram = labels.map((l, i) => ({ from: l[0], weight: totals[i] }));
    const all = totals.reduce((s, x) => s + x, 0);
    let run = 0, median = null;
    for (const b of histogram) { run += b.weight; if (all && run * 2 >= all) { median = b.from; break; } }
    return { mode, histogram, median };
  }
  return { mode, objecting: totals[0] };
}

// ---------------------------------------------------------------- leaks

/**
 * What the totals may reveal on their own. `weights` maps each voter who voted
 * to their weight. Returns plain sentences for the ballot screen.
 */
export function leakWarnings(spec, totals, weights, { minVoters = 5 } = {}) {
  const { mode, oneHot } = cellsOf(spec);
  const ws = Object.values(weights);
  const all = ws.reduce((s, w) => s + w, 0);
  const out = [];
  if (ws.length < minVoters) out.push(`Only ${ws.length} voted, so the totals may show how people voted.`);
  if (ws.length > 1) {
    if (oneHot ? totals.some((x) => x === all) : totals.some((x) => x === all || x === 0)) {
      out.push("Everyone chose the same way on at least one option, so each vote there is known.");
    }
    const counts = new Map();
    for (const w of ws) counts.set(w, (counts.get(w) ?? 0) + 1);
    if (new Set(ws).size > 1 && [...counts.values()].some((c) => c === 1)) {
      out.push("Someone's weight is unlike anyone else's, so a total may show their choice. Equal weights avoid this.");
    }
    if ((mode === "ranked" || mode === "estimate") && totals.some((x) => x > 0 && ws.includes(x) && x < all)) {
      out.push("A ranking or bin holds about one person's weight, which may point to that person.");
    }
  }
  return out;
}

/**
 * How many talliers it takes to break a t-of-n committee, in plain words.
 * Any t together hold enough shares to read every ballot. Any n - t + 1
 * together can publish sums that open to a total of their choosing, since the
 * honest t - 1 points do not fix a degree t - 1 polynomial; the same number
 * refusing to publish stops the result.
 */
export function collusion(committee) {
  const { t, n } = checkCommittee(committee);
  const change = n - t + 1;
  const who = (k) => (k === 1 ? "Any one tallier alone" : `Any ${k} talliers working together`);
  return {
    learnVotes: t, changeTotals: change, stopResult: change,
    text: `${who(t)} could read every vote. ${who(change)} could change the totals without it showing, and ${change === 1 ? "any one refusing" : "the same number refusing"} to publish would stop the result.`,
  };
}

/**
 * Warnings to show before anyone votes, from the roll and the weights that
 * would be used. The totals are not known yet, so this is the part of
 * leakWarnings that does not need them.
 */
export function beforeVoteWarnings(weights, { minVoters = 5 } = {}) {
  const ws = Object.values(weights);
  const out = [];
  if (ws.length < minVoters) out.push(`Only ${ws.length} can vote, so the totals may show how people voted.`);
  const counts = new Map();
  for (const w of ws) counts.set(w, (counts.get(w) ?? 0) + 1);
  if (new Set(ws).size > 1 && [...counts.values()].some((c) => c === 1)) {
    out.push("Votes are weighted by trust, and someone's weight is unlike anyone else's, so a total may show their choice.");
  }
  return out;
}

/**
 * The voter-set check: the talliers' sums must cover exactly the voters who
 * passed the public validity check, with the weights agreed on chain. Returns
 * null when they do, or what differs.
 */
export function checkSummedVoters(sumMessage, validVoters, weights) {
  const summed = sumMessage?.weights ?? {};
  const want = [...validVoters].sort();
  const got = Object.keys(summed).sort();
  const missing = want.filter((v) => !Object.hasOwn(summed, v));
  const extra = got.filter((v) => !want.includes(v));
  const wrong = want.filter((v) => Object.hasOwn(summed, v) && summed[v] !== (weights?.[v] ?? 1));
  return missing.length || extra.length || wrong.length ? { missing, extra, wrong } : null;
}

// ---------------------------------------------------------------- selftest

/** A deterministic rng for tests: SHA-256 is async, so use a small xorshift. */
export function testRng(seed = 1) {
  let s = BigInt(seed) | 1n;
  const M = (1n << 64n) - 1n;
  return (n) => {
    const out = new Uint8Array(n);
    for (let i = 0; i < n; i++) {
      s ^= (s << 13n) & M; s ^= s >> 7n; s ^= (s << 17n) & M;
      out[i] = Number(s & 255n);
    }
    return out;
  };
}

export async function selftest() {
  let fail = 0;
  const ok = (cond, msg) => { console.log(`${cond ? "ok  " : "FAIL"} ${msg}`); if (!cond) fail++; };
  const throws = (f) => { try { f(); return false; } catch { return true; } };
  const rng = testRng(7);
  const C = { t: 2, n: 3 };

  ok(mul(inv(12345n), 12345n) === 1n && sub(0n, 1n) === P - 1n, "field: inverse and wrap-around");
  const sh = shamirShare(42n, { t: 3, n: 5 }, rng);
  const pts = sh.map((y, i) => ({ x: BigInt(i + 1), y }));
  ok(subsets(pts, 3).every((s) => interpolate(s, 0n) === 42n), "shares: every 3 of 5 recover the secret");
  ok(throws(() => shamirShare(1n, { t: 1, n: 3 }, rng)), "shares: t = 1 is refused (a share would be the ballot)");
  const bad = pts.map((p, i) => (i === 4 ? { ...p, y: add(p.y, 1n) } : p));
  const ob = openPoints(bad, 3);
  ok(!ob.ok && ob.suspects?.join() === "5", "shares: a wrong share is caught and its tallier named");

  // approval: five voters, trust weights
  const spec = { mode: "approval", options: ["A", "B", "C"] };
  const votes = { v1: ["A"], v2: ["A", "B"], v3: ["C"], v4: ["A", "C"], v5: [] };
  const weights = { v1: 1, v2: 3, v3: 2, v4: 1, v5: 1 };
  const ballots = {};
  for (const [voter, choice] of Object.entries(votes)) ballots[voter] = await makeBallot({ iid: "i1", voter, spec, choice, committee: C }, { rng });
  ok(await verifyPacket(ballots.v1.packets[0], ballots.v1.commitments[0]), "commitment: a packet matches its commitment");
  const tampered = { ...ballots.v1.packets[0], cells: ballots.v1.packets[0].cells.map((c, i) => (i ? c : { ...c, x: hex(add(unhex(c.x), 1n)) })) };
  ok(!(await verifyPacket(tampered, ballots.v1.commitments[0])), "commitment: a changed share no longer matches");
  ok(packetFromWire(JSON.parse(JSON.stringify(ballots.v2.packets[1])), spec).tallier === 2, "wire: a packet survives a JSON round trip");
  ok(throws(() => packetFromWire({ ...ballots.v2.packets[1], cells: [] }, spec)), "wire: a packet with the wrong cell count is refused");

  const r = await challengeFrom(["root", "n1", "n2", "n3"]);
  ok(Object.values(ballots).every((b) => checkValidity(b.packets, r, spec, C).valid), "validity: honest ballots pass");

  // a voter who shares x = 5 honestly in every other respect
  const cheat = await makeBallot({ iid: "i1", voter: "c", spec, choice: ["A"], committee: C }, { rng });
  const five = shamirShare(5n, C, rng);
  const xs = cheat.packets.map((p, j) => ({ ...p, cells: p.cells.map((c, i) => (i ? c : { ...c, x: hex(five[j]) })) }));
  ok(!checkValidity(xs, r, spec, C).valid, "validity: a cell of 5 is refused");
  // a voter who also forges h so that h(1) = 0: the product check catches it
  const forged = forgeCell(cheat.packets, 0, 5n, C, rng);
  const fr = checkValidity(forged, r, spec, C);
  ok(!fr.valid && /product/.test(fr.reason), "validity: forging h to hide a 5 fails the product check");

  // ranked one-hot: two rankings at once is refused
  const rspec = { mode: "ranked", options: ["x", "y", "z"] };
  const rb = await makeBallot({ iid: "i2", voter: "w", spec: rspec, choice: ["y", "x", "z"], committee: C }, { rng });
  ok(checkValidity(rb.packets, r, rspec, C).valid, "validity: an honest ranking passes");
  // cell 0 is the ranking x>y>z, not the one chosen: setting it to a valid 1 makes two choices
  const two = forgeCell(rb.packets, 0, 1n, C, rng);
  const tr = checkValidity(two, r, rspec, C);
  ok(!tr.valid && /exactly one/.test(tr.reason), "validity: a ranked ballot with two rankings is refused");
  ok(throws(() => cellsOf({ mode: "ranked", options: ["a", "b", "c", "d", "e", "f"] })), "encoding: ranked is limited to 5 options");

  // tally
  const byTallier = (j) => Object.values(ballots).map((b) => b.packets[j]);
  const sums = [0, 1, 2].map((j) => tallierSums(byTallier(j), weights));
  const opened = openTotals(sums, C);
  ok(opened.ok && opened.totals.join() === "5,3,3", "tally: weighted approval totals are A 5, B 3, C 3");
  const any2 = openTotals([sums[0], sums[2]], C);
  ok(any2.ok && any2.totals.join() === "5,3,3", "tally: any 2 of 3 talliers open the same totals");
  const liar = { ...sums[1], sums: sums[1].sums.map((s, i) => (i ? s : hex(add(unhex(s), 1n)))) };
  ok(!openTotals([sums[0], liar, sums[2]], C).ok, "tally: a tallier who misreports a sum is caught");
  const shortRoll = tallierSums(byTallier(2).slice(1), weights);
  ok(!openTotals([sums[0], sums[1], shortRoll], C).ok, "tally: talliers who summed different ballots are caught");
  const reweighed = tallierSums(byTallier(2), { ...weights, v3: 1 });
  ok(!openTotals([sums[0], sums[1], reweighed], C).ok, "tally: talliers who used different weights are caught");
  ok(throws(() => tallierSums([...byTallier(0), byTallier(0)[0]], weights)), "tally: two ballots from one voter are refused");
  ok(throws(() => tallierSums(byTallier(0), { ...weights, v1: Number.MAX_SAFE_INTEGER })), "tally: a total weight past the exact range is refused");
  const ti = toTallyInput(spec, opened.totals);
  ok(ti.weights["opt:A"] === 5 && ti.ballots["opt:A"].join() === "A", "tally: totals become weighted synthetic ballots");

  const rv = { a: ["x", "y", "z"], b: ["y", "x", "z"], c: ["z", "y", "x"] };
  const rballots = {};
  for (const [voter, choice] of Object.entries(rv)) rballots[voter] = await makeBallot({ iid: "i3", voter, spec: rspec, choice, committee: C }, { rng });
  const rs = [0, 1].map((j) => tallierSums(Object.values(rballots).map((b) => b.packets[j]), { a: 1, b: 1, c: 1 }));
  const rt = toTallyInput(rspec, openTotals(rs, C).totals);
  ok(rt.weights["rank:x>y>z"] === 1 && rt.weights["rank:z>y>x"] === 1 && Object.keys(rt.ballots).length === 3, "tally: ranked totals carry one weighted ballot per ranking used");

  const espec = { mode: "estimate", bins: [0, 10, 20, 30] };
  const est = {};
  for (const [voter, v] of Object.entries({ p: 4, q: 15, s: 17, u: 33 })) est[voter] = await makeBallot({ iid: "i4", voter, spec: espec, choice: v, committee: C }, { rng });
  const et = toTallyInput(espec, openTotals([0, 1].map((j) => tallierSums(Object.values(est).map((b) => b.packets[j]), { p: 1, q: 1, s: 1, u: 1 })), C).totals);
  ok(et.median === 10 && et.histogram.map((h) => h.weight).join() === "1,2,0,1", "tally: estimate gives a histogram and the median bin");

  // leaks
  const w3 = leakWarnings(spec, [3, 0, 1], { a: 1, b: 1, c: 1 });
  ok(w3.some((s) => /Only 3/.test(s)) && w3.some((s) => /same way/.test(s)), "leaks: a small, unanimous vote is flagged");
  ok(leakWarnings(spec, opened.totals, weights).some((s) => /weight is unlike/.test(s)), "leaks: a unique weight is flagged");
  ok(leakWarnings(spec, [3, 2, 4], { a: 1, b: 1, c: 1, d: 1, e: 1 }).length === 0, "leaks: five equal voters and a split vote raise nothing");
  const c23 = collusion({ t: 2, n: 3 }), c35 = collusion({ t: 3, n: 5 });
  ok(c23.learnVotes === 2 && c23.changeTotals === 2 && /Any 2 talliers/.test(c23.text), "collusion: 2 of 3 — two read votes, two change totals");
  ok(c35.learnVotes === 3 && c35.changeTotals === 3, "collusion: 3 of 5 — three either way");
  ok(collusion({ t: 3, n: 3 }).changeTotals === 1 && /Any one tallier alone could change/.test(collusion({ t: 3, n: 3 }).text), "collusion: t = n — one tallier alone can change the totals");
  ok(beforeVoteWarnings({ a: 1, b: 1, c: 1 }).length === 1, "before voting: a small roll is flagged");
  ok(beforeVoteWarnings({ a: 1, b: 1, c: 1, d: 1, e: 2 }).some((s) => /weighted by trust/.test(s)), "before voting: a unique trust weight is flagged");
  ok(beforeVoteWarnings({ a: 2, b: 2, c: 1, d: 1, e: 3, f: 3 }).length === 0, "before voting: shared weights and six voters raise nothing");
  ok(checkSummedVoters({ weights: { a: 1, b: 2 } }, ["a", "b"], { a: 1, b: 2 }) === null, "voter set: exact match passes");
  const vs = checkSummedVoters({ weights: { a: 1, c: 1 } }, ["a", "b"], { a: 1, b: 1 });
  ok(vs && vs.missing[0] === "b" && vs.extra[0] === "c", "voter set: an omitted and an added voter are both named");
  ok(checkSummedVoters({ weights: { a: 1 } }, ["a"], { a: 3 })?.wrong[0] === "a", "voter set: a wrong weight is named");

  console.log(fail ? `\n${fail} failed` : "\nall passed");
  return fail;
}

/** Test helper: rewrite cell i of a ballot as value x with h forged so that h(1) = 0 but h != f·g. */
function forgeCell(packets, i, x, committee, rng) {
  const u = randField(rng), v = randField(rng);
  const fx = sub(x, u), gx = sub(sub(x, 1n), v);
  // the true h has h(1) = x(x-1); shift h0 so h(1) = 0
  const h0 = sub(mul(u, v), mul(x, sub(x, 1n))), h1 = add(mul(u, gx), mul(v, fx)), h2 = mul(fx, gx);
  const vals = { x, u, v, h0, h1, h2 };
  const sh = Object.fromEntries(Object.entries(vals).map(([k, val]) => [k, shamirShare(val, committee, rng)]));
  return packets.map((p, j) => ({
    ...p,
    cells: p.cells.map((c, k) => (k === i ? { ...c, ...Object.fromEntries(Object.keys(vals).map((f) => [f, hex(sh[f][j])])) } : c)),
  }));
}

if (typeof process !== "undefined" && process.argv?.[1]?.endsWith("secret-ballot.js") && process.argv.includes("--selftest")) {
  selftest().then((f) => process.exit(f ? 1 : 0));
}
