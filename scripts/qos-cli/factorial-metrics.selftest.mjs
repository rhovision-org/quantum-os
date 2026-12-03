// factorial-metrics.selftest.mjs — offline checks for outcome accounting.
//
//   node scripts/qos-cli/factorial-metrics.selftest.mjs

import { byArm, pairedDifference, scoreRow, summarize, wilsonInterval } from "./factorial-metrics.mjs";

let pass = 0;
let fail = 0;
const ok = (label, cond, detail = "") => {
  if (cond) {
    pass++;
    console.log(`  ok   ${label}`);
  } else {
    fail++;
    console.log(`  FAIL ${label}${detail ? `  (${detail})` : ""}`);
  }
};

const rows = [
  scoreRow({ arm: "rag-single", taskId: "t1", seed: 0, verified: true, tokens: 100, calls: 2 }),
  scoreRow({ arm: "rag-single", taskId: "t2", seed: 0, verified: false, tokens: 200, calls: 3 }),
  scoreRow({ arm: "listener-single", taskId: "t1", seed: 0, verified: true, tokens: 120, calls: 2 }),
  scoreRow({ arm: "listener-single", taskId: "t2", seed: 0, verified: true, tokens: 180, calls: 3 }),
];

const rag = summarize(rows.filter((row) => row.arm === "rag-single"));
ok("accuracy is verified / tasks", rag.accuracy === 0.5, String(rag.accuracy));
ok("accuracy is not tokens per verified", rag.tokensPerVerified === 300, String(rag.tokensPerVerified));
ok("calls per verified is separate", rag.callsPerVerified === 5, String(rag.callsPerVerified));
ok("verified count is retained", rag.verified === 1);
ok("accuracy interval contains the estimate", rag.accuracyCI95.low <= 0.5 && rag.accuracyCI95.high >= 0.5);

const all = byArm(rows);
ok("byArm separates conditions", Object.keys(all).length === 2);
ok("byArm listener accuracy", all["listener-single"].accuracy === 1);

const diff = pairedDifference(rows, "listener-single", "rag-single");
ok("paired comparison uses matching task/seed", diff.n === 2, String(diff.n));
ok("paired accuracy difference is +0.5", diff.accuracyDifference === 0.5, String(diff.accuracyDifference));
ok("paired token difference is signed", diff.tokenDifference === 0, String(diff.tokenDifference));
ok("paired calls difference is signed", diff.callDifference === 0, String(diff.callDifference));

const interval = wilsonInterval(8, 10);
ok("Wilson interval is bounded", interval.low >= 0 && interval.high <= 1 && interval.low < interval.high);
ok("empty summary is null rather than zero", summarize([]).accuracy === null);
ok("no verified results has null efficiency", summarize([{ arm: "x", verified: false, tokens: 10, calls: 1 }]).tokensPerVerified === null);

const unmatched = pairedDifference(rows.slice(0, 1), "rag-single", "missing");
ok("unmatched comparison is empty", unmatched.n === 0 && unmatched.accuracyDifference === null);

console.log(`\n${fail === 0 ? "PASS" : "FAIL"}: factorial-metrics.selftest.mjs — ${pass} passed, ${fail} failed`);
process.exit(fail === 0 ? 0 : 1);
