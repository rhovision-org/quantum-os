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
import { createBallotFlow } from "../../packages/browser/src/ballot-flow.js";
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
const cfg = (k) => ({ ...DEFAULT_CONFIG, url: NODE, key: k, phloLimit: 8_000_000 });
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
const sv = await write("install Issue/5", key.alice, C.installCouncilIssueProgram());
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
for (let round = 0; round < 6; round++) {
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

console.log(`\nballot-flow check: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
