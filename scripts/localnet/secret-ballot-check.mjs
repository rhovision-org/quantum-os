#!/usr/bin/env node
// secret-ballot-check.mjs — run one secret ballot end to end on a live chain.
//
// Installs Issue/5, opens an approval issue for four voters, makes it secret
// with a 2-of-3 tallier committee, and walks the whole ballot through the
// contract: each voter commits, the issue closes, each tallier publishes its
// challenge nonce, validity rounds and sums, and a reader who holds no share
// rebuilds the totals from what is on chain alone. It also checks the refusals
// that keep an issue from mixing open and secret ballots.
//
// What travels off chain here is the packets, passed in memory from voter to
// tallier. Delivering them privately is the next slice (docs/secret-ballots.md).
//
// Not in CI: it needs funded keys and a node. The same keys are funded on a
// fresh localnet (run-node.sh --fresh) and on the playground.
//
//   node scripts/localnet/secret-ballot-check.mjs [--node <url>]
//   node scripts/localnet/secret-ballot-check.mjs --node https://playground.rhobot.net
import { readFileSync } from "node:fs";
import { join } from "node:path";
import * as C from "../../packages/browser/src/rgov-core.js";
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

const has = (tag) => (values) => values.some((v) => Array.isArray(v) && v[0] === tag);
const refused = has("gov-error");
const hexed = (x) => JSON.parse(JSON.stringify(x, (_, v) => (typeof v === "bigint" ? v.toString(16) : v)));

console.log(`secret-ballot check — ${NODE}\n`);

const sv = await write("install Issue/5", key.alice, C.installCouncilIssueProgram());
const ISSUE = JSON.stringify(sv ?? "").match(/rho:id:[a-z0-9]+/)?.[0];
if (!ISSUE) { console.log("install failed — stopping"); process.exit(1); }
console.log(`  Issue ${ISSUE}\n`);
check("secret supported", (await read(C.readProgram(ISSUE, "secretSupported", [])))[0] === true);

const iid = "secret-" + Date.now().toString(36), gid = "g";
const options = ["A", "B", "C"];
const spec = { mode: "approval", options };
const voters = names.map((n) => addr[n]);
const committeeAddrs = [addr.alice, addr.bob, addr.carol];
const talliers = ["alice", "bob", "carol"];
const committee = { t: 2, n: 3 };

// The ordinary open ballot is unchanged on the same contract: no round, no refusals.
const plain = iid + "-open";
await write("open an ordinary issue", key.alice, C.openIssueProgram(ISSUE, plain, gid, "Open", "approval", options, voters), has("opened"));
await write("ordinary cast still works", key.bob, C.castProgram(ISSUE, plain, ["A"]), has("cast"));
await write("ordinary new option still works", key.bob, C.writeProgram(ISSUE, "self", "addOption", [JSON.stringify(plain), JSON.stringify("D")]), has("option"));
await write("secret start refused once a ballot exists", key.alice, C.secretStartProgram(ISSUE, plain, committeeAddrs, 2), refused);
check("ordinary issue has no secret round", JSON.stringify((await read(C.secretOfProgram(ISSUE, plain)))[0]) === "{}");

await write("open issue", key.alice, C.openIssueProgram(ISSUE, iid, gid, "Lunch", "approval", options, voters), has("opened"));
await write("non-opener cannot make it secret", key.bob, C.secretStartProgram(ISSUE, iid, committeeAddrs, 2), refused);
await write("start secret 2 of 3", key.alice, C.secretStartProgram(ISSUE, iid, committeeAddrs, 2), has("secret-started"));
await write("cannot start twice", key.alice, C.secretStartProgram(ISSUE, iid, committeeAddrs, 2), refused);
await write("open ballot refused", key.bob, C.castProgram(ISSUE, iid, ["A"]), refused);
await write("new option refused", key.bob, C.writeProgram(ISSUE, "self", "addOption", [JSON.stringify(iid), JSON.stringify("D")]), refused);

// Each voter's choice. The expected totals are what the chain must give back.
const choices = { alice: ["A", "B"], bob: ["B"], carol: ["B", "C"], dave: [] };
const expected = options.map((o) => names.filter((n) => choices[n].includes(o)).length);
const ballots = {};
for (const n of names) {
  ballots[n] = await S.makeBallot({ iid, voter: addr[n], spec, choice: choices[n], committee });
  await write(`${n} commits`, key[n], C.secretCommitProgram(ISSUE, iid, ballots[n].commitments), has("secret-committed"));
}
await write("short commitment refused", key.dave, C.writeProgram(ISSUE, "self", "secret",
  [JSON.stringify(iid), JSON.stringify("commit"), `[${JSON.stringify("ab".repeat(32))}]`]), refused);
await write("publish before close refused", key.alice, C.secretPublishProgram(ISSUE, iid, "nonce", "x"), refused);
await write("close", key.alice, C.closeIssueProgram(ISSUE, iid), has("closed"));
await write("commit after close refused", key.dave, C.secretCommitProgram(ISSUE, iid, ballots.dave.commitments), refused);

// ── talliers ─────────────────────────────────────────────────────────────────
// Each tallier receives its packets (in memory here), checks each against the
// commitment on chain, and refuses any that does not match.
const onChain = async () => (await read(C.secretOfProgram(ISSUE, iid)))[0];
let rec = await onChain();
const held = {};
for (const [j, tn] of talliers.entries()) {
  held[tn] = [];
  for (const n of names) {
    const packet = S.packetFromWire(hexed(ballots[n].packets[j]), spec);
    const committed = C.splitCommitments(rec.commits[addr[n]])[j];
    if (await S.verifyPacket(packet, committed)) held[tn].push(packet);
  }
}
check("every tallier's packets match the chain", talliers.every((tn) => held[tn].length === names.length));

for (const tn of talliers) {
  const nonce = Buffer.from(crypto.getRandomValues(new Uint8Array(16))).toString("hex");
  await write(`${tn} publishes nonce`, key[tn], C.secretPublishProgram(ISSUE, iid, "nonce", nonce), has("secret-published"));
}
await write("second nonce refused", key.alice, C.secretPublishProgram(ISSUE, iid, "nonce", "again"), refused);
await write("non-tallier refused", key.dave, C.secretPublishProgram(ISSUE, iid, "nonce", "x"), refused);

// The challenge comes from what is on chain after close: every commitment, then every nonce.
const challengeOf = (r) => S.challengeFrom([
  ...Object.keys(r.commits).sort().map((v) => v + ":" + r.commits[v]),
  ...committeeAddrs.map((a) => C.secretPostOf(r.posts[a]?.nonce) ?? ""),
]);
rec = await onChain();
const r = await challengeOf(rec);

for (const tn of talliers) {
  await write(`${tn} publishes round 1`, key[tn], C.secretPublishProgram(ISSUE, iid, "round1", held[tn].map((p) => S.validityRound1(p, r))), has("secret-published"));
}
rec = await onChain();
const tallierNo = (a) => committeeAddrs.indexOf(a) + 1;
const round1 = Object.fromEntries(committeeAddrs.map((a) => [a, C.secretPostOf(rec.posts[a].round1)]));
const opened = {};
for (const n of names) {
  const msgs = committeeAddrs.map((a) => round1[a].find((m) => m.voter === addr[n]));
  opened[n] = S.openRound1(msgs, spec, committee);
}
check("round 1 opens for every voter", names.every((n) => opened[n].valid), JSON.stringify(Object.values(opened).map((o) => o.reason ?? "ok")));
for (const tn of talliers) {
  const msgs = held[tn].map((p) => S.validityRound2(p, r, opened[names.find((n) => addr[n] === p.voter)].opened));
  await write(`${tn} publishes round 2`, key[tn], C.secretPublishProgram(ISSUE, iid, "round2", msgs), has("secret-published"));
}
const weights = Object.fromEntries(voters.map((v) => [v, 1]));
for (const tn of talliers) {
  await write(`${tn} publishes sums`, key[tn], C.secretPublishProgram(ISSUE, iid, "sums", S.tallierSums(held[tn], weights)), has("secret-published"));
}

// ── a reader with no share ──────────────────────────────────────────────────
rec = await onChain();
check("challenge is reproducible from the chain", (await challengeOf(rec)) === r);
const round2 = Object.fromEntries(committeeAddrs.map((a) => [a, C.secretPostOf(rec.posts[a].round2)]));
const valid = names.every((n) => {
  const one = S.openRound1(committeeAddrs.map((a) => C.secretPostOf(rec.posts[a].round1).find((m) => m.voter === addr[n])), spec, committee);
  return one.valid && S.checkRound2(committeeAddrs.map((a) => round2[a].find((m) => m.voter === addr[n])), spec, committee).valid;
});
check("every ballot is 0 or 1 in every cell, read from the chain", valid);
const sums = committeeAddrs.map((a) => C.secretPostOf(rec.posts[a].sums));
check("each tallier's sums are numbered as the committee says", sums.every((m, i) => m.tallier === tallierNo(committeeAddrs[i])));
const totals = S.openTotals(sums, committee);
check("totals open from the chain", totals.ok && JSON.stringify(totals.totals) === JSON.stringify(expected),
  JSON.stringify(totals.totals ?? totals.reason) + " expected " + JSON.stringify(expected));
const issue = (await read(C.readProgram(ISSUE, "issueOf", [JSON.stringify(iid)])))[0];
check("no open ballots were stored", JSON.stringify(issue.ballots) === "{}");

console.log(`\nsecret-ballot check: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
