#!/usr/bin/env node
// ballot-flow-check.mjs — run one secret ballot through ballot-flow.js, with
// ML-KEM share delivery (DRAFT, #504), on a live chain.
//
// Same keys and chains as secret-ballot-check.mjs. Each identity gets its own
// ballot flow and private store; envelopes pass between them in memory, as
// they would over the room. Runs in the Council native workflow; one fixture,
// not governance assurance.
//
//   node scripts/localnet/ballot-flow-check.mjs [--node <url>]
import { readFileSync } from "node:fs";
import { join } from "node:path";
import * as C from "../../packages/browser/src/rgov-core.js";
import { createBallotFlow, describe, validVoters, agreedWeights } from "../../packages/browser/src/ballot-flow.js";
import * as S from "../../packages/browser/src/secret-ballot.js";
import { DEFAULT_CONFIG, deployTerm, revAddressOf } from "../qos-cli/rholang-client.mjs";

const arg = (flag, dflt) => {
  const i = process.argv.indexOf(flag);
  return i >= 0 && process.argv[i + 1] ? process.argv[i + 1] : dflt;
};
const NODE = arg("--node", "http://127.0.0.1:40403");
const pk = readFileSync(join(import.meta.dirname, "pk.txt"), "utf8");
const keyOf = (n) => pk.split("\n").find((l) => l.startsWith(`${n}=`))?.split("=")[1].trim();
const names = ["alice", "bob", "carol", "dave"];
const key = Object.fromEntries(names.map((n) => [n, keyOf(n)]));
const addr = Object.fromEntries(names.map((n) => [n, revAddressOf(key[n])]));
// The shipped bin/rnode reports no shard genesis; only the loopback fixture may sign without it.
const cfg = (k) => ({ ...DEFAULT_CONFIG, url: NODE, key: k, phloLimit: 8_000_000, legacyLoopbackFixture: NODE === "http://127.0.0.1:40403" });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let pass = 0, fail = 0;

const unwrap = (n) => {
  if (n === null || typeof n !== "object") return n;
  const [tag, payload] = Object.entries(n)[0];
  const body = payload && typeof payload === "object" && "data" in payload && Object.keys(payload).length === 1 ? payload.data : payload;
  switch (tag) {
    case "ExprPar": case "ExprTuple": case "ExprList": case "ExprSet": return body.map(unwrap);
    case "ExprMap": return Object.fromEntries((Array.isArray(body) ? body : Object.entries(body)).map(([k, v]) => [k, unwrap(v)]));
    case "ExprUnforg": return "<unforgeable>";
    default: return body;
  }
};

async function write(label, k, program, check) {
  const r = await deployTerm(cfg(k), program, { waitAttempts: 0 });
  if (!r.ok) { fail++; console.log(`FAIL ${label}: submit — ${String(r.message).slice(0, 180)}`); return null; }
  for (let i = 0; i < 45; i++) {
    await sleep(4000);
    let j; try { j = await (await fetch(`${NODE}/api/v1/deploy-status/${r.sig}`)).json(); } catch { continue; }
    if (j?.ProcessedWithError) { fail++; console.log(`FAIL ${label}: ${JSON.stringify(j.ProcessedWithError.deployError ?? j.ProcessedWithError).slice(0, 220)}`); return null; }
    if (j?.ProcessedWithSuccess) {
      const v = (j.ProcessedWithSuccess.deployResult ?? []).map(unwrap);
      const okc = check ? check(v) : v.length > 0;
      if (okc) pass++; else fail++;
      console.log(`${okc ? "ok  " : "FAIL"} ${label}: ${JSON.stringify(v).slice(0, 160)}`);
      return v;
    }
  }
  fail++; console.log(`FAIL ${label}: not processed`); return null;
}

async function read(program) {
  const blocks = await (await fetch(`${NODE}/api/blocks/1`)).json().catch(() => []);
  const blockHash = blocks?.[0]?.blockHash;
  const res = blockHash
    ? await fetch(`${NODE}/api/explore-deploy-by-block-hash`, { method: "POST", headers: { "content-type": "application/json" },
        body: JSON.stringify({ term: program, blockHash, usePreStateHash: false }) })
    : await fetch(`${NODE}/api/explore-deploy`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(program) });
  const j = JSON.parse(await res.text());
  return (j.expr ?? []).map(unwrap);
}

function check(label, okc, detail = "") {
  if (okc) pass++; else fail++;
  console.log(`${okc ? "ok  " : "FAIL"} ${label}${detail ? ": " + detail : ""}`);
}
const has = (tag) => (values) => values?.some?.((v) => Array.isArray(v) && v[0] === tag);

console.log(`ballot-flow check — ${NODE}\n`);
const sv = await write("install Issue/7", key.alice, C.installSecretIssueProgram());
const ISSUE = JSON.stringify(sv ?? "").match(/rho:id:[a-z0-9]+/)?.[0];
if (!ISSUE) { console.log("install failed — stopping"); process.exit(1); }

const mem = () => { const m = new Map(); return { get: (k) => m.get(k), set: (k, v) => m.set(k, v) }; };
const flow = Object.fromEntries(names.map((n) => [n, createBallotFlow({
  deploy: (program) => write(`${n} deploys`, key[n], program, () => true),
  read, store: mem(), me: addr[n], issueUri: ISSUE,
})]));

const iid = "flow-" + Date.now().toString(36);
const options = ["Pizza", "Salad", "Soup"];
const talliers = ["alice", "bob", "carol"];
await write("open issue", key.alice, C.openIssueProgram(ISSUE, iid, "g", "Lunch", "approval", options, names.map((n) => addr[n])), has("opened"));
check("start secret", has("secret-started")(await flow.alice.start(iid, talliers.map((n) => addr[n]), 2)));

// Talliers make keys; announcing them in the room is the app's job, the chain says which is theirs.
const keys = Object.fromEntries(talliers.map((n) => [addr[n], flow[n].tallierKey(iid).publicKey]));
let early;
try { await flow.dave.vote(iid, ["Pizza"], keys); } catch (e) { early = e.message; }
check("vote refused until every tallier records its key on chain", /not recorded a key on chain/.test(early ?? ""), early);
for (const n of talliers) await flow[n].recordKey(iid);
const twice = await write("a tallier cannot record a second key", key.alice, C.secretKeyProgram(ISSUE, iid, "e".repeat(64)), (v) => JSON.stringify(v).includes("gov-error"));
const notTallier = await write("a non-tallier cannot record a key", key.dave, C.secretKeyProgram(ISSUE, iid, "e".repeat(64)), (v) => JSON.stringify(v).includes("gov-error"));
// Someone announces a substitute key for alice; the vote uses only the one alice recorded.
const { publicKey: impostor } = flow.dave.tallierKey("impostor-" + iid);
let swapped;
try { await flow.dave.vote(iid, ["Pizza"], { ...keys, [addr.alice]: impostor }); } catch (e) { swapped = e.message; }
check("a key that does not match the chain is not used", /no key matching the chain/.test(swapped ?? ""), swapped);
const withBoth = { ...keys, [addr.alice]: [impostor, keys[addr.alice]] };

const choices = { alice: ["Pizza", "Salad"], bob: ["Salad"], carol: ["Salad", "Soup"], dave: [] };
for (const n of names) {
  const envs = await flow[n].vote(iid, choices[n], n === "bob" ? withBoth : keys);
  for (const [j, t] of talliers.entries()) await flow[t].receive(envs[j]);
}
// dave changes his vote: a new commitment replaces the old one on chain.
const revote = await flow.dave.vote(iid, ["Soup"], keys);
choices.dave = ["Soup"];
let wrong;
try { await flow.dave.receive(revote[0]); } catch (e) { wrong = e.message; }
check("a non-tallier cannot open an envelope", /not a tallier|no tallier key/.test(wrong ?? ""), wrong);
for (const [j, t] of talliers.entries()) await flow[t].receive(revote[j]);

check("tallying waits for close", /still open/.test((await flow.alice.step(iid)).waiting ?? ""));
await write("close", key.alice, C.closeIssueProgram(ISSUE, iid), has("closed"));
// Each step publishes one post per tallier, or waits; run rounds until all are done.
for (let round = 0; round < 8; round++) {
  const out = [];
  for (const t of talliers) out.push(await flow[t].step(iid));
  console.log(`  round ${round}: ${out.map((o) => o.did ?? o.waiting).join(" · ")}`);
  if (out.every((o) => /done/.test(o.waiting ?? ""))) break;
}
const res = await flow.dave.result(iid);
const expected = options.map((o) => names.filter((n) => choices[n].includes(o)).length);
check("result from the chain", res.ok && JSON.stringify(res.totals) === JSON.stringify(expected), JSON.stringify(res.totals ?? res.reason) + " expected " + JSON.stringify(expected));
check("counted matches committed", res.counted === res.committed && res.committed === 4, `${res.counted}/${res.committed}`);
console.log(`  warnings: ${JSON.stringify(res.warnings)}`);
check("equal rule: weights frozen on chain are 1 each", res.rule === "equal" && Object.values(res.weights ?? {}).every((w) => w === 1), JSON.stringify(res.weights));

// A tallier who leaves a valid voter out is caught by the voter-set check.
{
  const d = describe(await flow.alice.issueOf(iid));
  const valid = Object.keys(validVoters(d)).filter((v) => validVoters(d)[v].valid);
  const sums = d.talliers.map((a) => C.secretPostOf(d.record.posts[a].sums));
  const dropped = { ...sums[0], weights: Object.fromEntries(Object.entries(sums[0].weights).filter(([v]) => v !== addr.dave)) };
  const off = S.checkSummedVoters(dropped, valid, agreedWeights(d).agreed.weights);
  check("voter-set check names a left-out voter", off?.missing?.[0] === addr.dave, JSON.stringify(off));
}

// --- The same ballot in a group that counts by trust ---------------------
console.log("\n-- weighted by trust --");
const gv = await write("install Group", key.alice, C.installGroupProgram());
const GROUP = JSON.stringify(gv ?? "").match(/rho:id:[a-z0-9]+/)?.[0];
const gid = "tg-" + Date.now().toString(36);
await write("alice creates the group", key.alice, C.createGroupProgram(GROUP, gid, "Trusty", "open"), has("created"));
for (const n of ["bob", "carol", "dave"]) await write(`${n} joins`, key[n], C.joinGroupProgram(GROUP, gid, n), has("joined"));
await write("alice rates bob 3", key.alice, C.rateProgram(GROUP, gid, addr.bob, 3), (v) => !JSON.stringify(v).includes("gov-error"));
const weightsOf = async (g, i, voters) => ({ rule: "trust", weights: C.secretWeightsOf((await read(C.secretWeightsProgram(GROUP, g, i, voters)))[0]) });
const tflow = Object.fromEntries(names.map((n) => [n, createBallotFlow({
  deploy: (program) => write(`${n} deploys`, key[n], program, () => true),
  read, store: mem(), me: addr[n], issueUri: ISSUE, weightsOf,
})]));
const tiid = "trust-" + Date.now().toString(36);
await write("open issue", key.alice, C.openIssueProgram(ISSUE, tiid, gid, "Lunch", "approval", options, names.map((n) => addr[n])), has("opened"));
check("start secret", has("secret-started")(await tflow.alice.start(tiid, talliers.map((n) => addr[n]), 2)));
const pv = await tflow.carol.preview(tiid);
console.log(`  preview: ${JSON.stringify(pv.weights)} ${JSON.stringify(pv.warnings)}`);
check("before voting: trust weights and a warning are shown", pv.rule === "trust" && pv.weights[addr.bob] > pv.weights[addr.carol] && pv.warnings.length > 0, JSON.stringify(pv.warnings));
check("before voting: the collusion numbers are stated", /Any 2 talliers working together could read every vote\. Any 2 talliers/.test(pv.collusion.text), pv.collusion.text);
for (const n of talliers) await tflow[n].recordKey(tiid);
const tkeys = Object.fromEntries(talliers.map((n) => [addr[n], tflow[n].tallierKey(tiid).publicKey]));
const tchoices = { alice: ["Pizza"], bob: ["Salad"], carol: ["Salad", "Soup"], dave: ["Pizza"] };
for (const n of names) {
  const envs = await tflow[n].vote(tiid, tchoices[n], tkeys);
  for (const [j, t] of talliers.entries()) await tflow[t].receive(envs[j]);
}
await write("close", key.alice, C.closeIssueProgram(ISSUE, tiid), has("closed"));
// alice records the weights, then a rating changes before bob and carol read theirs.
check("alice records weights first", (await tflow.alice.step(tiid)).did === "weights");
await write("a rating changes mid-recording (alice rates carol 2)", key.alice, C.rateProgram(GROUP, gid, addr.carol, 2), (v) => !JSON.stringify(v).includes("gov-error"));
let sawDiffer = false;
for (let round = 0; round < 10; round++) {
  const out = [];
  for (const t of talliers) out.push(await tflow[t].step(tiid));
  if (!sawDiffer && agreedWeights(describe(await tflow.alice.issueOf(tiid))).differ) sawDiffer = true;
  console.log(`  round ${round}: ${out.map((o) => o.did ?? o.waiting).join(" · ")}`);
  if (out.every((o) => /done/.test(o.waiting ?? ""))) break;
}
const tres = await tflow.dave.result(tiid);
const tw = tres.weights ?? {};
const texpected = options.map((o) => names.filter((n) => tchoices[n].includes(o)).reduce((a, n) => a + (tw[addr[n]] ?? 0), 0));
check("talliers saw different weights after the change", sawDiffer);
check("trust rule: talliers re-read and agreed on the new weights (carol counts more)", tres.rule === "trust" && tw[addr.carol] > pv.weights[addr.carol], JSON.stringify(tw));
const late = await write("weights cannot be re-read once a nonce is posted", key.bob, C.secretPublishProgram(ISSUE, tiid, "weights", { rule: "trust", weights: {} }), (v) => JSON.stringify(v).includes("gov-error"));
check("trust rule: weighted totals from the chain", tres.ok && JSON.stringify(tres.totals) === JSON.stringify(texpected), JSON.stringify(tres.totals ?? tres.reason) + " expected " + JSON.stringify(texpected));
check("trust rule: bob's trust counts", texpected[1] > 2, JSON.stringify(texpected));

// --- A group that counts one each still counts delegations ---------------
console.log("\n-- equal rule, with a delegation --");
await write("dave delegates to carol", key.dave, C.delegateProgram(GROUP, gid, addr.carol), (v) => !JSON.stringify(v).includes("gov-error"));
const eqOf = async (g, i, voters) => ({ rule: "equal", weights: C.secretWeightsOf((await read(C.secretWeightsProgram(GROUP, g, i, voters, "equal")))[0]) });
const eflow = Object.fromEntries(names.map((n) => [n, createBallotFlow({
  deploy: (program) => write(`${n} deploys`, key[n], program, () => true),
  read, store: mem(), me: addr[n], issueUri: ISSUE, weightsOf: eqOf,
})]));
const eiid = "eq-" + Date.now().toString(36);
await write("open issue", key.alice, C.openIssueProgram(ISSUE, eiid, gid, "Lunch", "approval", options, names.map((n) => addr[n])), has("opened"));
check("start secret", has("secret-started")(await eflow.alice.start(eiid, talliers.map((n) => addr[n]), 2)));
for (const n of talliers) await eflow[n].recordKey(eiid);
const ekeys = Object.fromEntries(talliers.map((n) => [addr[n], eflow[n].tallierKey(eiid).publicKey]));
const evoters = { alice: ["Pizza"], bob: ["Pizza"], carol: ["Soup"] }; // dave does not vote: his vote flows to carol
for (const [n, c] of Object.entries(evoters)) {
  const envs = await eflow[n].vote(eiid, c, ekeys);
  for (const [j, t] of talliers.entries()) await eflow[t].receive(envs[j]);
}
await write("close", key.alice, C.closeIssueProgram(ISSUE, eiid), has("closed"));
for (let round = 0; round < 8; round++) {
  const out = [];
  for (const t of talliers) out.push(await eflow[t].step(eiid));
  console.log(`  round ${round}: ${out.map((o) => o.did ?? o.waiting).join(" · ")}`);
  if (out.every((o) => /done/.test(o.waiting ?? ""))) break;
}
const eres = await eflow.alice.result(eiid);
check("equal rule: dave's delegation gives carol 2, trust ignored", eres.ok && eres.weights?.[addr.carol] === 2 && eres.weights?.[addr.alice] === 1, JSON.stringify(eres.weights));
check("equal rule with delegation: totals", JSON.stringify(eres.totals) === JSON.stringify([2, 0, 2]), JSON.stringify(eres.totals ?? eres.reason));
const nopv = await flow.alice.preview(iid);
check("no group contract: the warning says delegations won't count", nopv.warnings.some((w) => /Delegations will not count/.test(w)), JSON.stringify(nopv.warnings));

console.log(`\nballot-flow check: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
