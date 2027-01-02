#!/usr/bin/env node
// recount-check.mjs — does `/gov chain check` (#484 step 6) recount right on a chain?
// Installs Group + Issue, casts two ballots, and has the natives recount them
// under one member, one vote and under trust, then with an opener's claim that
// disagrees. Needs a funded key and a node, so not in CI:
//   node --experimental-strip-types scripts/localnet/recount-check.mjs --node http://127.0.0.1:40403
import { recountProgram, readRecount, compareRecount } from "../../packages/browser/src/chain-recount.ts";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import * as C from "../../packages/browser/src/rgov-core.js";
import { DEFAULT_CONFIG, deployTerm, revAddressOf } from "../qos-cli/rholang-client.mjs";

const arg = (flag, dflt) => {
  const i = process.argv.indexOf(flag);
  return i >= 0 && process.argv[i + 1] ? process.argv[i + 1] : dflt;
};
const council = process.argv.includes("--council") || process.argv.includes("--council-only");
const NODE = arg("--node", council ? "http://127.0.0.1:40403" : "https://rnodeapi.rhobot.net");
if (council && !["127.0.0.1", "localhost", "[::1]"].includes(new URL(NODE).hostname)) {
  throw new Error("Council checks require a disposable loopback node");
}
const pk = readFileSync(join(import.meta.dirname, "pk.txt"), "utf8");
const keyOf = (n) => pk.split("\n").find((l) => l.startsWith(`${n}=`))?.split("=")[1].trim();
const alice = keyOf("alice"), bob = keyOf("bob");
const A = revAddressOf(alice), B = revAddressOf(bob);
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

async function write(label, key, program, check) {
  const r = await deployTerm(cfg(key), program, { waitAttempts: 0 });
  if (!r.ok) { fail++; console.log(`FAIL ${label}: submit — ${String(r.message).slice(0, 180)}`); return null; }
  for (let i = 0; i < 16; i++) {
    await sleep(4000);
    let j; try { j = await (await fetch(`${NODE}/api/v1/deploy-status/${r.sig}`)).json(); } catch { continue; }
    if (j?.ProcessedWithError) { fail++; console.log(`FAIL ${label}: ${JSON.stringify(j.ProcessedWithError.deployError ?? j.ProcessedWithError).slice(0, 220)}`); return null; }
    if (j?.ProcessedWithSuccess) {
      const v = (j.ProcessedWithSuccess.deployResult ?? []).map(unwrap);
      const okc = check ? check(v) : v.length > 0;
      if (okc) pass++; else fail++;
      console.log(`${okc ? "ok  " : "FAIL"} ${label}: ${JSON.stringify(v).slice(0, 200)}`);
      return v;
    }
  }
  fail++; console.log(`FAIL ${label}: not processed`); return null;
}

// Read at the NEWEST block. Plain /api/explore-deploy evaluates against the last
// FINALIZED block, which trails a write by a block or more, so a read right after
// a write saw the state from before it — 16 of rgov-core-check's and 5 of
// dictionary-check's failures on rholo bc80abb were exactly that.
async function exploreLatest(program) {
  const blocks = await (await fetch(`${NODE}/api/blocks/1`)).json().catch(() => []);
  const blockHash = blocks?.[0]?.blockHash;
  if (!blockHash) return fetch(`${NODE}/api/explore-deploy`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(program) });
  return fetch(`${NODE}/api/explore-deploy-by-block-hash`, { method: "POST", headers: { "content-type": "application/json" },
    body: JSON.stringify({ term: program, blockHash, usePreStateHash: false }) });
}

async function read(label, program, check) {
  const res = await exploreLatest(program);
  const text = await res.text();
  let j; try { j = JSON.parse(text); } catch { fail++; console.log(`FAIL ${label}: ${text.slice(0, 160)}`); return null; }
  if (typeof j === "string") { fail++; console.log(`FAIL ${label}: ${j.slice(0, 200)}`); return null; }
  const v = (j.expr ?? []).map(unwrap);
  const okc = check ? check(v) : v.length > 0;
  if (okc) pass++; else fail++;
  console.log(`${okc ? "ok  " : "FAIL"} ${label}: ${JSON.stringify(v).slice(0, 220)}`);
  return v;
}

const uriOf = (v) => JSON.stringify(v ?? "").match(/rho:id:[a-z0-9]+/)?.[0];

const gv = await write("install Group", alice, C.installGroupProgram());
const sv = await write("install Issue", alice, C.installIssueProgram());
const GROUP = uriOf(gv), ISSUE = uriOf(sv);
await write("create", alice, C.createGroupProgram(GROUP, "g1", "G", "open"));
await write("join", bob, C.joinGroupProgram(GROUP, "g1", "Bob"));
await write("open", alice, C.openIssueProgram(ISSUE, "i1", "g1", "Ship?", "approval", ["yes", "no"], [A, B]));
await write("alice no", alice, C.castProgram(ISSUE, "i1", ["no"]));
await write("bob yes", bob, C.castProgram(ISSUE, "i1", ["yes"]));
await write("bob yes2", bob, C.castProgram(ISSUE, "i1", ["yes"]));
const eq = await read("recount equal", recountProgram(GROUP, ISSUE, "g1", "i1", "equal"));
await write("alice rates bob 3", alice, C.rateProgram(GROUP, "g1", B, 3));
const tr = await read("recount trust", recountProgram(GROUP, ISSUE, "g1", "i1", "trust"));
await write("propose", alice, C.writeProgram(ISSUE, "self", "propose", [JSON.stringify("i1"), '{"winner": "yes"}']));
const tr2 = await read("recount trust+claim", recountProgram(GROUP, ISSUE, "g1", "i1", "trust"));
const verdict = (v, room) => compareRecount(readRecount(v?.[0]), room);
const check = (label, okc) => { if (okc) pass++; else fail++; console.log(`${okc ? "ok  " : "FAIL"} ${label}`); };
// one each, equal: a tie the natives break; the room's tie agrees as "tie"
check("equal: 1 vs 1 is a tie the natives break", verdict(eq, { winners: ["no", "yes"], ballots: 2 }).room === "tie");
// alice (admin, level 5 → 6) outweighs bob (rated 3 → 4) under trust
check("trust: alice's 6 beats bob's 4", readRecount(tr?.[0])?.winner === "no" && readRecount(tr?.[0])?.weights[A] === 6);
check("a claim that disagrees is caught", verdict(tr2, null).claim === "differs");
console.log({ pass, fail });
process.exit(fail ? 1 : 0);
