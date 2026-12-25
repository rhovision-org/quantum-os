// chain-recount.test.mjs — #484 step 6: the recount query and its comparison.
// The query itself was run against a local node (scripts/localnet) when this
// was written; here we check its shape and the pure comparison.
import { createRunner, loadModule, assert, assertEqual } from "./helpers/harness.mjs";

const m = await loadModule("./src/chain-recount.ts");
const runner = createRunner("chain-recount.test.mjs");

await runner.test("the query hands the chain's facts to the natives and passes {} trust under one member, one vote", () => {
  const eq = m.recountProgram("rho:id:g", "rho:id:i", "g1", "i1", "equal");
  for (const n of ["rho:gov:trustLevels", "rho:gov:censure", "rho:gov:resolveWeights", "rho:gov:tally",
    '"ballotsOf"', '"resultsOf"', '"ratingsOf"', '"delegationsOf"']) assert(eq.includes(n), n);
  assert(/match true \{\s*true\s*=> \{ trustCh!\(\{\}\) \}/.test(eq));
  const tr = m.recountProgram("rho:id:g", "rho:id:i", "g1", "i1", "trust");
  assert(tr.includes("match ratings.length() == 0"));
  assert(!tr.includes("match true {"));
});

await runner.test("an answer is read back, claims by their winner", () => {
  const r = m.readRecount({ winner: "yes", weights: { a: 6, b: 4 }, ballots: { a: ["yes"], b: ["no"] }, mode: "approval",
    claims: { a: { winner: "yes" }, c: "no" } });
  assertEqual(r, { winner: "yes", weights: { a: 6, b: 4 }, ballots: { a: ["yes"], b: ["no"] }, mode: "approval", claims: { a: "yes", c: "no" } });
  assertEqual(m.readRecount(["gov-error", "no read facet"]), null);
  assertEqual(m.readRecount({ winner: null, weights: {}, ballots: {}, claims: {} }).winner, null);
});

await runner.test("the comparison: agrees, differs, a tie the natives break, or nothing to compare", () => {
  const r = (winner, claims = {}, n = 2) => ({ winner, weights: {}, ballots: Object.fromEntries([...Array(n)].map((_, k) => [`v${k}`, ["x"]])), mode: "approval", claims });
  assertEqual(m.compareRecount(r("yes"), null), { claim: "none", room: "none", chainBallots: 2, roomBallots: null });
  assertEqual(m.compareRecount(r("yes", { a: "yes" }), { winners: ["yes"], ballots: 2 }).claim, "agrees");
  assertEqual(m.compareRecount(r("yes", { a: "no" }), { winners: ["yes"], ballots: 2 }).claim, "differs");
  assertEqual(m.compareRecount(r("yes"), { winners: ["yes"], ballots: 2 }).room, "agrees");
  assertEqual(m.compareRecount(r("yes"), { winners: ["no"], ballots: 3 }), { claim: "none", room: "differs", chainBallots: 2, roomBallots: 3 });
  assertEqual(m.compareRecount(r("no"), { winners: ["no", "yes"], ballots: 2 }).room, "tie");
  assertEqual(m.compareRecount(r("maybe"), { winners: ["no", "yes"], ballots: 2 }).room, "differs");
  assertEqual(m.compareRecount(r(null, {}, 0), { winners: [], ballots: 0 }).room, "agrees");
});

runner.summary();
