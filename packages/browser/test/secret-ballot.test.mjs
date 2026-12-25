// Secret ballots (#504, #508): totals opened from a secret-shared tally, fed to
// polls.ts `tally` through toTallyInput, give the same counts, rounds and
// winners as the plain ballots would. Approval and ranked, with weights, ties,
// abstentions and an empty vote. Equivalence with rho:gov:tally on chain is a
// separate, still-open check.
import assert from "node:assert/strict";
import { test } from "node:test";
import { build } from "esbuild";
import { fileURLToPath } from "node:url";
import { makeBallot, tallierSums, openTotals, toTallyInput, testRng, cellsOf } from "../src/secret-ballot.js";

const bundle = await build({
  stdin: { contents: "export * from './src/polls.ts';", resolveDir: fileURLToPath(new URL("../", import.meta.url)), loader: "ts" },
  bundle: true, format: "esm", platform: "node", write: false,
});
const { tally } = await import("data:text/javascript;base64," + Buffer.from(bundle.outputFiles[0].text).toString("base64"));

const C = { t: 2, n: 3 };
const poll = (method, options, ballots) => ({
  id: "p", question: "q", method, creator: "c", creatorLabel: "c", createdAt: 0, status: "closed",
  options: options.map((id) => ({ id, text: id, by: "c", at: 0 })), ballots,
});

async function secretTotals(spec, votes, weights, rng) {
  const ballots = [];
  for (const [voter, choice] of Object.entries(votes)) ballots.push(await makeBallot({ iid: "i", voter, spec, choice, committee: C }, { rng }));
  if (!ballots.length) return cellsOf(spec).labels.map(() => 0);
  const sums = [0, 2].map((j) => tallierSums(ballots.map((b) => b.packets[j]), weights));
  const opened = openTotals(sums, C);
  assert.ok(opened.ok, opened.reason);
  return opened.totals;
}

function viaSecret(method, options, totals) {
  const { ballots, weights } = toTallyInput({ mode: method, options }, totals);
  return tally(poll(method, options, ballots), weights);
}

const pick = (rng, n) => rng(1)[0] % n;
function shuffle(rng, arr) {
  const a = arr.slice();
  for (let i = a.length - 1; i > 0; i--) { const j = pick(rng, i + 1); [a[i], a[j]] = [a[j], a[i]]; }
  return a;
}

test("approval: same counts and winners as the plain tally, across random weighted votes", async () => {
  const rng = testRng(11);
  const options = ["A", "B", "C", "D"];
  for (let trial = 0; trial < 25; trial++) {
    const votes = {}, weights = {};
    const voters = 1 + pick(rng, 7);
    for (let v = 0; v < voters; v++) {
      votes["v" + v] = options.filter(() => pick(rng, 2) === 1); // may be empty
      weights["v" + v] = 1 + pick(rng, 6);
    }
    const plain = tally(poll("approval", options, votes), weights);
    const secret = viaSecret("approval", options, await secretTotals({ mode: "approval", options }, votes, weights, rng));
    assert.deepEqual(secret.counts, plain.counts, `trial ${trial} counts`);
    assert.deepEqual(secret.winners, plain.winners, `trial ${trial} winners`);
  }
});

test("approval: a tie and an all-empty vote match", async () => {
  const rng = testRng(3);
  const options = ["A", "B"];
  for (const votes of [{ a: ["A"], b: ["B"] }, { a: [], b: [] }]) {
    const w = { a: 1, b: 1 };
    const plain = tally(poll("approval", options, votes), w);
    const secret = viaSecret("approval", options, await secretTotals({ mode: "approval", options }, votes, w, rng));
    assert.deepEqual(secret.counts, plain.counts);
    assert.deepEqual(secret.winners, plain.winners);
  }
});

test("ranked: same rounds, eliminations and winners as the plain IRV, across random weighted votes", async () => {
  const rng = testRng(29);
  for (const options of [["A", "B", "C"], ["A", "B", "C", "D"]]) {
    for (let trial = 0; trial < 15; trial++) {
      const votes = {}, weights = {};
      const voters = 1 + pick(rng, 7);
      for (let v = 0; v < voters; v++) {
        votes["v" + v] = shuffle(rng, options);
        weights["v" + v] = 1 + pick(rng, 6);
      }
      const plain = tally(poll("ranked", options, votes), weights);
      const secret = viaSecret("ranked", options, await secretTotals({ mode: "ranked", options }, votes, weights, rng));
      assert.deepEqual(secret.rounds, plain.rounds, `${options.length} options, trial ${trial} rounds`);
      assert.deepEqual(secret.winners, plain.winners, `${options.length} options, trial ${trial} winners`);
      assert.equal(secret.totalBallots, plain.totalBallots);
    }
  }
});

test("ranked: an exact tie broken the same way, and no ballots at all", async () => {
  const rng = testRng(5);
  const options = ["A", "B", "C"];
  for (const votes of [{ a: ["A", "B", "C"], b: ["B", "A", "C"] }, {}]) {
    const w = { a: 2, b: 2 };
    const plain = tally(poll("ranked", options, votes), w);
    const secret = viaSecret("ranked", options, await secretTotals({ mode: "ranked", options }, votes, w, rng));
    assert.deepEqual(secret.rounds, plain.rounds);
    assert.deepEqual(secret.winners, plain.winners);
  }
});
