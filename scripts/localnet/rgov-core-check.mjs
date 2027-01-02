#!/usr/bin/env node
// rgov-core-check.mjs — install the three contracts on a live chain and walk a
// scenario through them, ending in the four `rho:gov:*` natives.
//
// The companion to `node packages/browser/src/rgov-core.js --selftest`, which
// checks the half that ships (every source well-formed, every call site
// correct) with no node. This checks the half that cannot be checked offline:
// that the rholang parses, that state lands where it should, that privilege is
// refused where it should be, and — the point of the whole design — that what a
// `read` verb answers is what the native it feeds actually takes.
//
// Not in CI: it needs a funded key and a chain. Run it after touching
// rgov-core.js.
//
//   node scripts/localnet/rgov-core-check.mjs [--node <url>] [--key-name alice]
//   … --council [--council-only]   the Council contracts, Group/5 and Issue/5
//   … --group6 [--council-only]    the same walk on Group/6, with its own rule
//   … --group6-only                just Group/6: leaving a group, and its own rule
//   … --issue6 [--council-only]    the Council walk on Issue/6, with its own rule
//   … --issue6-only                just Issue/6: a vote open to everyone
import { readFileSync } from "node:fs";
import { join } from "node:path";
import * as C from "../../packages/browser/src/rgov-core.js";
import { DEFAULT_CONFIG, deployTerm, revAddressOf } from "../qos-cli/rholang-client.mjs";

const arg = (flag, dflt) => {
  const i = process.argv.indexOf(flag);
  return i >= 0 && process.argv[i + 1] ? process.argv[i + 1] : dflt;
};
const group6 = process.argv.includes("--group6") || process.argv.includes("--group6-only");
const issue6 = process.argv.includes("--issue6") || process.argv.includes("--issue6-only");
const council = group6 || issue6 || process.argv.includes("--council") || process.argv.includes("--council-only");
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

/**
 * A hand-written program that reaches a contract's `self` facet, for the cases
 * the call-site builders cannot express.
 *
 * A GRANTED CAPABILITY CANNOT BE CARRIED ACROSS DEPLOYS BY A CLIENT. What
 * `grantRead`, `grantSend` and `enroll` hand back is an unforgeable name, and
 * there is no source syntax for one — it comes back in the deploy result as a
 * hex string that no later program can turn into a name again. So a capability
 * is either used in the same term that obtained it, or DELIVERED into the Inbox
 * and bound out of a message by whoever receives it. That is not a limitation
 * to route around: it is precisely why the inbox is a capability vault and why
 * its contents are privileged. Both paths are exercised below.
 *
 * `inner` may use `found` (the facet), `deployerId`, `ret` and `deployId`.
 */
const viaSelf = (uri, inner) => `new lookup(\`rho:registry:lookup\`),
    deployerId(\`rho:rchain:deployerId\`), deployId(\`rho:rchain:deployId\`),
    stored, ret, ret2, r2 in {
  lookup!(\`${uri}\`, *stored) |
  for (@record <- stored) {
    new capsCh in {
      match record { (_, c) => { capsCh!(c) } c => { capsCh!(c) } } |
      for (@caps <- capsCh) {
        match caps {
          {"self": found, ..._} => { ${inner} }
          _ => { deployId!(("gov-error", "no self facet")) }
        }
      }
    }
  }
}`;

console.log(`rgov-core check — ${NODE}\nalice ${A}\nbob   ${B}\n`);

// ── install ──────────────────────────────────────────────────────────────────
const iv = await write("install Inbox", alice, C.installInboxProgram());
const gv = await write("install Group", alice, group6 ? C.installParentGroupProgram() : council ? C.installCouncilGroupProgram() : C.installGroupProgram());
const sv = await write("install Issue", alice, issue6 ? C.installOpenIssueProgram() : council ? C.installCouncilIssueProgram() : C.installIssueProgram());
const INBOX = uriOf(iv), GROUP = uriOf(gv), ISSUE = uriOf(sv);
console.log(`  Inbox ${INBOX}\n  Group ${GROUP}\n  Issue ${ISSUE}\n`);
if (!INBOX || !GROUP || !ISSUE) { console.log("install failed — stopping"); process.exit(1); }

if (council) {
  const q = JSON.stringify;
  const has = tag => values => values.some(v => Array.isArray(v) && v[0] === tag);
  const self = (uri, verb, args) => C.writeProgram(uri, "self", verb, args.map(q));
  for (const [uri, probe] of [[GROUP, "exit"], [ISSUE, "sealed"], [ISSUE, "commitments"], [ISSUE, "consent"], [ISSUE, "consentArgsPolicy"], [ISSUE, "consentPolicy"], [ISSUE, "consentCombinedPolicy"]]) {
    await read(probe, C.readProgram(uri, probe + "Supported", []), v => v[0] === true);
  }
  // ── Issue/6: a vote open to everyone (#516) ───────────────────────────
  // Bob is on no roll here: what lets him vote is how the issue was opened.
  if (issue6) {
    const refused = why => vs => vs.some(v => Array.isArray(v) && v[0] === "gov-error" && String(v[1]).includes(why));
    const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
    const issueRead = (label, id, check) => read(label, C.readProgram(ISSUE, "issueOf", [q(id)]), ([i]) => check(i));
    const open = (label, id, voters, toAll) =>
      write(label, alice, C.openIssueProgram(ISSUE, id, "~polls", "Lunch?", "approval", ["Pizza", "Soup"], voters, { toAll }), has("opened"));
    await read("openToAllSupported", C.readProgram(ISSUE, "openToAllSupported", []), v => v[0] === true);
    await open("open a poll to everyone", "poll", [], true);
    await write("someone on no roll votes", bob, C.castProgram(ISSUE, "poll", ["Pizza"]), has("cast"));
    await write("and changes their mind", bob, C.castProgram(ISSUE, "poll", ["Soup"]), has("cast"));
    await write("the opener votes too", alice, C.castProgram(ISSUE, "poll", ["Soup"]), has("cast"));
    await issueRead("one ballot per key, and the roll is untouched", "poll",
      i => i?.anyone === true && same(i.voters, {}) && Object.keys(i.ballots).length === 2 && same(i.ballots[B], ["Soup"]));
    await read("the node counts one vote per key",
      `new return, weigh(\`rho:gov:resolveWeights\`), tally(\`rho:gov:tally\`), w, t in {
         weigh!([${q(A)}, ${q(B)}], {}, {}, *w) | for (@weights <- w) {
           tally!({${q(A)}: ["Soup"], ${q(B)}: ["Soup"]}, weights, "approval", *t) | for (@won <- t) { return!((weights, won)) } } }`,
      ([[weights, won]]) => weights[A] === 1 && weights[B] === 1 && JSON.stringify(won).includes("Soup"));
    await write("a poll can't be opened again as a closed one", alice,
      C.openIssueProgram(ISSUE, "poll", "~polls", "Lunch?", "approval", ["Pizza"], [A]), has("already"));
    await write("changing the opener's list", alice, C.setRollProgram(ISSUE, "poll", [A]), has("roll"));
    await write("doesn't shut anyone out", bob, C.castProgram(ISSUE, "poll", ["Pizza"]), has("cast"));
    await write("a stranger can't close it", bob, C.closeIssueProgram(ISSUE, "poll"), refused("not the opener"));
    await write("the opener closes it", alice, C.closeIssueProgram(ISSUE, "poll"), has("closed"));
    await write("nobody votes after that", bob, C.castProgram(ISSUE, "poll", ["Soup"]), refused("not open"));
    await issueRead("and the ballots stay as they were", "poll", i => i?.status === "closed" && same(i.ballots[B], ["Pizza"]));
    await open("an ordinary vote keeps its list", "listed", [A], false);
    await write("someone not on it is refused", bob, C.castProgram(ISSUE, "listed", ["Soup"]), refused("not on the roll"));
    await issueRead("and wrote nothing", "listed", i => i?.anyone === undefined && same(i?.ballots, {}));
    await write("until the opener adds them", alice, C.setRollProgram(ISSUE, "listed", [A, B]), has("roll"));
    await write("then they vote", bob, C.castProgram(ISSUE, "listed", ["Soup"]), has("cast"));
  }
  if (process.argv.includes("--issue6-only")) {
    console.log(`Issue/6 checks: ${pass} passed, ${fail} failed`);
    process.exit(fail ? 1 : 0);
  }
  const gid = "exit-test";
  await write("create exit group", alice, C.createGroupProgram(GROUP, gid, "Exit", "open"), has("created"));
  await write("join exit group", bob, C.joinGroupProgram(GROUP, gid, "Bob"), has("joined"));
  await write("delegate before exit", alice, C.delegateProgram(GROUP, gid, B, null), has("delegated"));
  await write("refuse unwilling successor", alice, self(GROUP, "leave", [gid, B]), has("gov-error"));
  await write("accept succession", bob, self(GROUP, "adminReady", [gid, true]), has("admin-ready"));
  await write("handoff", alice, self(GROUP, "leave", [gid, B]), has("left"));
  await read("clean exit", C.readProgram(GROUP, "groupOf", [q(gid)]),
    ([g]) => g?.admins?.[B] === true && !g.members[A] && !g.deleg[A]);
  // ── Group/6: who may add a group inside another ───────────────────────
  // Every refusal is paired with a read showing state did not move, and the
  // rule with the ordinary case it must still allow.
  if (group6) {
    const refused = why => vs => vs.some(v => Array.isArray(v) && v[0] === "gov-error" && String(v[1]).includes(why));
    const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
    const groupRead = (label, id, check) => read(label, C.readProgram(GROUP, "groupOf", [q(id)]), ([g]) => check(g));
    await read("parentAdminSupported", C.readProgram(GROUP, "parentAdminSupported", []), v => v[0] === true);
    const c = "council-rules";
    const make = (label, key, id, check) => write(label, key, C.createGroupProgram(GROUP, id, id, "open"), check);
    await make("a missing parent is refused", alice, c + ".users", refused("no such parent group"));
    await make("create the parent", alice, c, has("created"));
    await make("a stranger cannot add a group", bob, c + ".fake", refused("not an admin of the parent"));
    await write("bob joins the parent", bob, C.joinGroupProgram(GROUP, c, "Bob"), has("joined"));
    await make("nor can a plain member", bob, c + ".fake", refused("not an admin of the parent"));
    await groupRead("refused creation wrote nothing", c + ".fake", g => g === null || g === undefined);
    await make("an admin adds a group", alice, c + ".users", has("created"));
    await make("the nearest parent decides", bob, c + ".users.sub", refused("not an admin of the parent"));
    await make("a deeper group under one you run", alice, c + ".users.sub", has("created"));
    await write("promote bob in the parent", alice, self(GROUP, "setRole", [c, B, "admin"]), has("role"));
    await make("a second admin can add one too", bob, c + ".holders", has("created"));
    await groupRead("whose admin is its creator", c + ".holders", g => same(g?.admins, { [B]: true }));
    await write("alice hands the parent over", alice, self(GROUP, "leave", [c]), has("left"));
    await groupRead("groups she added keep their admin", c + ".users", g => g?.admins?.[A] === true);
    await make("but she can add no more", alice, c + ".late", refused("not an admin of the parent"));
    await make("anyone may still ask to join one", bob, "~asks:" + c + ".users", has("created"));
    await make("an ordinary group needs no parent", bob, "plain-group", has("created"));
    await make("a leading dot names an empty parent", bob, ".x", refused("no such parent group"));
    // Anyone can rate anything (#484): this version must not start refusing it.
    await write("a rating from outside is still accepted", bob, C.rateProgram(GROUP, c + ".users", A, 4), has("rated"));
    await make("an id already taken stays as it is", bob, c + ".users", has("already"));
  }
  if (process.argv.includes("--group6-only")) {
    console.log(`Group/6 checks: ${pass} passed, ${fail} failed`);
    process.exit(fail ? 1 : 0);
  }
  const board = "consent.args";
  await write("open arguments", alice, C.openIssueProgram(ISSUE, board, gid, "Arguments", "args", [], [A, B]), has("opened"));
  await write("early argument", bob, self(ISSUE, "addOption", [board, "early"]), has("option"));
  for (const [verb, mode, args] of [["sealed", "estimate", ["a".repeat(32), 20, 20]], ["consent", "approval", [0, 40, {freezeArgs:true}]]]) {
    await write("open " + verb, alice, C.openIssueProgram(ISSUE, verb, gid, verb, mode, ["yes"], [A, B]), has("opened"));
    await write("start " + verb, alice, self(ISSUE, verb, [verb, "start", args]), has(verb + "-started"));
    await write("refuse option during " + verb, bob, self(ISSUE, "addOption", [verb, "late"]), has("gov-error"));
    await read("unchanged options", C.readProgram(ISSUE, "optionsOf", [q(verb)]),
      ([options]) => JSON.stringify(options) === '["yes"]');
  }
  await write("second client cannot append to the paired board", bob, self(ISSUE, "addOption", [board, "late"]),
    v => v.some(row => row[0] === "gov-error" && row[1] === "arguments frozen by consent"));
  await read("paired board retains only the early argument", C.readProgram(ISSUE, "issueOf", [q(board)]),
    ([g]) => g?.status === "locked" && g.frozenByConsent === "consent" && JSON.stringify(g.options) === '["early"]');
  await write("open conflicting board", bob, C.openIssueProgram(ISSUE, "other.args", gid, "Other", "args", [], [B]), has("opened"));
  await write("open conflicting decision", alice, C.openIssueProgram(ISSUE, "other", gid, "Other", "approval", ["yes"], [A]), has("opened"));
  await write("refuse cross-owner freeze", alice, self(ISSUE, "consent", ["other", "start", [0, 40, {freezeArgs:true}]]), has("gov-error"));
  await read("failed start leaves no round", C.readProgram(ISSUE, "issueOf", [q("other")]),
    ([g]) => g?.status === "open" && !g.consent);
  await write("other board remains editable", bob, self(ISSUE, "addOption", ["other.args", "ok"]), has("option"));
  // Same group, different board opener: no lock authority is inferred,
  // but the public snapshot can still be taken without blocking consent.
  await write("cross-owner snapshot without lock", alice, self(ISSUE, "consent", ["other", "start", [0, 40, {freezeArgs:false}]]), has("consent-started"));
  let snapshot;
  await read("record public opening snapshot", C.readProgram(ISSUE, "issueOf", [q("other")]), ([g]) => {
    snapshot=g?.consent?.argsAt;
    return g?.consent?.freezeArgs === false && snapshot?.status === "recorded" &&
      snapshot.count === 1 && snapshot.opener === B && /^[a-f0-9]{64}$/.test(snapshot.hash);
  });
  await read("snapshot hash matches native ordered-value encoding",
    'new return, hash(`rho:crypto:sha256Hash`), h in { hash!(' +
      q(["rhogov-args-at/1", "other.args", gid, B, ["ok"]]) +
      '.toByteArray(), *h) | for (@digest <- h) { return!(digest.bytesToHex()) } }',
    ([digest]) => !!snapshot && digest === snapshot.hash);
  await write("later argument remains allowed", bob, self(ISSUE, "addOption", ["other.args", "later"]), has("option"));
  await read("snapshot immutable after append", C.readProgram(ISSUE, "issueOf", [q("other")]),
    ([g]) => !!snapshot && g?.consent?.argsAt?.hash === snapshot.hash && g.consent.argsAt.count === 1);
  await read("open board contains both arguments", C.readProgram(ISSUE, "issueOf", [q("other.args")]),
    ([g]) => g?.status === "open" && JSON.stringify(g.options) === '["ok","later"]');
  await write("refuse policy rewrite", alice, self(ISSUE, "consent", ["other", "start", [0, 40, {freezeArgs:true}]]), has("gov-error"));
  await read("selected policy unchanged", C.readProgram(ISSUE, "issueOf", [q("other")]),
    ([g]) => g?.consent?.freezeArgs === false);
  await write("open standalone", alice, C.openIssueProgram(ISSUE, "standalone", gid, "Standalone", "approval", ["yes"], [A]), has("opened"));
  await write("refuse explicit lock of absent board", alice, self(ISSUE, "consent", ["standalone", "start", [0, 2, {freezeArgs:true}]]), has("gov-error"));
  await write("refuse malformed policy", alice, self(ISSUE, "consent", ["standalone", "start", [0, 2, {freezeArgs:"false"}]]), has("gov-error"));
  await write("refuse non-opener policy", bob, self(ISSUE, "consent", ["standalone", "start", [0, 2, {freezeArgs:false}]]), has("gov-error"));
  await write("legacy arity standalone (proposed off)", alice, self(ISSUE, "consent", ["standalone", "start", [0, 2]]), has("consent-started"));
  await read("absence distinguished from empty snapshot", C.readProgram(ISSUE, "issueOf", [q("standalone")]),
    ([g]) => g?.consent?.freezeArgs === false && g.consent.argsAt?.status === "absent" && !("hash" in g.consent.argsAt));
  await write("open wrong group board", bob, C.openIssueProgram(ISSUE, "mismatch.args", "unrelated", "Unrelated", "args", ["unrelated"], [B]), has("opened"));
  await write("open mismatch decision", alice, C.openIssueProgram(ISSUE, "mismatch", gid, "Mismatch", "approval", ["yes"], [A]), has("opened"));
  await write("wrong group does not block snapshot-only consent", alice, self(ISSUE, "consent", ["mismatch", "start", [0, 2, {freezeArgs:false}]]), has("consent-started"));
  await read("unpaired board is not misattributed", C.readProgram(ISSUE, "issueOf", [q("mismatch")]),
    ([g]) => g?.consent?.argsAt?.status === "unpaired" && !("hash" in g.consent.argsAt));
  await write("open short lock board", alice, C.openIssueProgram(ISSUE, "short.args", gid, "Short", "args", [], [A, B]), has("opened"));
  await write("open short lock decision", alice, C.openIssueProgram(ISSUE, "short", gid, "Short", "approval", ["yes"], [A, B]), has("opened"));
  await write("start short lock", alice, self(ISSUE, "consent", ["short", "start", [0, 2, {freezeArgs:true}]]), has("consent-started"));
  await read("empty board has explicit hash/count", C.readProgram(ISSUE, "issueOf", [q("short")]),
    ([g]) => g?.consent?.argsAt?.status === "recorded" && g.consent.argsAt.count === 0 && /^[a-f0-9]{64}$/.test(g.consent.argsAt.hash));
  await write("no late argument during short lock", bob, self(ISSUE, "addOption", ["short.args", "late"]), has("gov-error"));
  await write("second block advance", bob, self(ISSUE, "addOption", ["other.args", "advance"]), has("option"));
  // Alice opened both instruments. Bob is a distinct signer and can
  // finalize after the deadline without Alice returning to release the lock.
  await write("non-opener finishes locked round with zero responses", bob, self(ISSUE, "consent", ["short", "finish", []]),
    v => v.some(row => row[0] === "consent-finished" && row[1] === "short" && row[2] === "safe-enough-to-try"));
  await read("zero turnout remains explicit", C.readProgram(ISSUE, "issueOf", [q("short")]),
    ([g]) => g?.consent?.responded === 0 && g.consent.eligible === 2 && g.consent.outcome === "safe-enough-to-try");
  await read("consent finish releases only its lock", C.readProgram(ISSUE, "issueOf", [q("short.args")]),
    ([g]) => g?.status === "open" && !("frozenByConsent" in g));
  await write("discussion resumes after finish", bob, self(ISSUE, "addOption", ["short.args", "after"]), has("option"));
  await read("finished round snapshot unchanged", C.readProgram(ISSUE, "issueOf", [q("short")]),
    ([g]) => g?.by === A && g?.consent?.closed === true && g.consent.argsAt?.count === 0);
  // Concurrent appends and start share the same contract state cell. Either
  // execution order is valid, but no recorded argument may disappear.
  await write("open concurrent board", alice, C.openIssueProgram(ISSUE, "race.args", gid, "Race", "args", [], [A, B]), has("opened"));
  await write("open concurrent decision", alice, C.openIssueProgram(ISSUE, "race", gid, "Race", "approval", ["yes"], [A, B]), has("opened"));
  await Promise.all([
    write("concurrent snapshot-only start", alice, self(ISSUE, "consent", ["race", "start", [0, 40, {freezeArgs:false}]]), has("consent-started")),
    write("concurrent argument append", bob, self(ISSUE, "addOption", ["race.args", "racing"]), has("option")),
  ]);
  let raceSnapshot;
  await read("concurrent snapshot is a valid pre/post prefix", C.readProgram(ISSUE, "issueOf", [q("race")]),
    ([g]) => {
      raceSnapshot=g?.consent?.argsAt;
      return raceSnapshot?.status === "recorded" && [0,1].includes(raceSnapshot.count);
    });
  await read("concurrent append is never lost", C.readProgram(ISSUE, "issueOf", [q("race.args")]),
    ([g]) => g?.status === "open" && JSON.stringify(g.options) === '["racing"]');
  if (raceSnapshot) {
    await read("concurrent snapshot matches exactly its prefix",
      'new return, hash(`rho:crypto:sha256Hash`), h in { hash!(' +
        q(["rhogov-args-at/1", "race.args", gid, A, ["racing"].slice(0,raceSnapshot.count)]) +
        '.toByteArray(), *h) | for (@digest <- h) { return!(digest.bytesToHex()) } }',
      ([digest]) => digest === raceSnapshot.hash);
  }
  // Candidate round policies. The legacy arity must preserve frozen/final
  // semantics; explicit opt-in never changes the ordinary ballot interface.
  await read("versioned consent policy capability", C.readProgram(ISSUE, "consentPolicySupported"), v => v[0] === true);
  const policyGid = "consent-policy-test";
  await write("create policy group", alice, C.createGroupProgram(GROUP, policyGid, "Policy", "open"), has("created"));
  await write("join policy group", bob, C.joinGroupProgram(GROUP, policyGid, "Bob"), has("joined"));
  const consent = (id, op, args) => self(ISSUE, "consent", [id, op, args]);
  const outcome = (tag, id, detail) => v => v.some(r => Array.isArray(r) && r[0] === tag && r[1] === id && (detail === undefined || r[2] === detail));
  const frozen = "policy.frozen";
  await write("open legacy policy issue", alice, C.openIssueProgram(ISSUE, frozen, policyGid, "Frozen", "approval", ["yes"], [A]), has("opened"));
  await write("legacy consent start", alice, consent(frozen, "start", [0, 40]), outcome("consent-started", frozen));
  await read("legacy policy remains frozen and final", C.readProgram(ISSUE, "issueOf", [q(frozen)]),
    ([i]) => i?.consent?.policy?.version === "consent-policy/1" &&
      i.consent.policy.rollPolicy === "frozen" && i.consent.policy.reobject === false &&
      JSON.stringify(i.consent.openingRoll) === JSON.stringify(i.consent.roll));
  await write("frozen enrollment refused", alice, consent(frozen, "enroll", [B]), has("gov-error"));
  await write("legacy first objection", alice, consent(frozen, "object", ["first"]), outcome("consent-response", frozen, A));
  await write("legacy resolution", alice, consent(frozen, "resolve", ["resolved"]), outcome("consent-response", frozen, A));
  await write("legacy reobjection refused", alice, consent(frozen, "object", ["again"]), has("gov-error"));
  await read("legacy history and roll unchanged by refusal", C.readProgram(ISSUE, "issueOf", [q(frozen)]),
    ([i]) => i?.consent?.history?.map(x => x.kind).join(",") === "object,resolve" &&
      Object.keys(i.consent.roll).length === 1 && i.consent.roll[A] === true &&
      i.consent.rollHistory.length === 0 && i.consent.responseReserve === 0);

  const policyOnly = "policy.only";
  await write("open policy-only compatibility issue", alice, C.openIssueProgram(ISSUE, policyOnly, policyGid, "Policy only", "approval", ["yes"], [A]), has("opened"));
  await write("policy-only compatibility start", alice, consent(policyOnly, "start", [0, 20, {version:"consent-policy/1", rollPolicy:"open", reobject:true}]), outcome("consent-started", policyOnly));
  await read("policy-only defaults to snapshot without lock", C.readProgram(ISSUE, "issueOf", [q(policyOnly)]),
    ([i]) => i?.consent?.policy?.rollPolicy === "open" && i.consent.policy.reobject === true &&
      i.consent.policy.freezeArgs === false && i.consent.freezeArgs === false && i.consent.argsAt?.status === "absent");

  const open = "policy.open";
  const policy = {version:"consent-policy/1", rollPolicy:"open", reobject:true};
  await write("open combined arguments board", alice, C.openIssueProgram(ISSUE, open + ".args", policyGid, "Combined arguments", "args", [], [A,B]), has("opened"));
  await write("combined early argument", bob, self(ISSUE, "addOption", [open + ".args", "early"]), has("option"));
  await write("open explicit policy issue", alice, C.openIssueProgram(ISSUE, open, policyGid, "Open", "approval", ["yes"], [A]), has("opened"));
  await write("unknown policy version refused", alice, consent(open, "start", [0, 60, {...policy, version:"unknown"}]), has("gov-error"));
  await write("unknown roll policy refused", alice, consent(open, "start", [0, 60, {...policy, rollPolicy:"other"}]), has("gov-error"));
  await write("nonboolean reobject refused", alice, consent(open, "start", [0, 60, {...policy, reobject:"true"}]), has("gov-error"));
  await write("unknown policy field refused", alice, consent(open, "start", [0, 60, {...policy, extra:true}]), has("gov-error"));
  await write("non-opener policy start refused", bob, consent(open, "start", [0, 60, policy]), has("gov-error"));
  await read("invalid starts leave no round", C.readProgram(ISSUE, "issueOf", [q(open)]),
    ([i]) => i?.status === "open" && !i.consent);
  const combinedPolicy = {...policy, freezeArgs:true};
  await write("combined unknown field refused", alice, consent(open, "start", [0, 60, {...combinedPolicy, extra:true}]), has("gov-error"));
  await write("combined nonboolean lock refused", alice, consent(open, "start", [0, 60, {...combinedPolicy, freezeArgs:"true"}]), has("gov-error"));
  await read("invalid combined starts leave board and round untouched", C.readProgram(ISSUE, "issueOf", [q(open + ".args")]),
    ([i]) => i?.status === "open" && !i.frozenByConsent && JSON.stringify(i.options) === '["early"]');
  await write("open roll explicit consent start", alice, consent(open, "start", [0, 60, combinedPolicy]), outcome("consent-started", open));
  let combinedAt;
  await read("combined policy and opening snapshot committed together", C.readProgram(ISSUE, "issueOf", [q(open)]), ([i]) => {
    const r = i?.consent;
    combinedAt = r?.argsAt;
    return r?.policy?.version === "consent-policy/1" && r.policy.rollPolicy === "open" &&
      r.policy.reobject === true && r.policy.freezeArgs === true && r.freezeArgs === true &&
      combinedAt?.status === "recorded" && combinedAt.count === 1 && combinedAt.opener === A && /^[a-f0-9]{64}$/.test(combinedAt.hash);
  });
  await read("combined board locked", C.readProgram(ISSUE, "issueOf", [q(open + ".args")]),
    ([i]) => i?.status === "locked" && i.frozenByConsent === open);
  await write("combined locked board refuses append", bob, self(ISSUE, "addOption", [open + ".args", "late"]), has("gov-error"));
  await write("policy rewrite refused", alice, consent(open, "start", [0, 60, {...policy, reobject:false}]), has("gov-error"));
  await write("self enrollment refused", bob, consent(open, "enroll", [B]), has("gov-error"));
  await write("unadmitted signer refused", bob, consent(open, "object", ["too early"]), has("gov-error"));
  await write("opener admits signer", alice, consent(open, "enroll", [B]), outcome("consent-enrolled", open, B));
  await write("duplicate admission refused", alice, consent(open, "enroll", [B]), has("gov-error"));
  await write("ordinary roll rewrite refused", alice, self(ISSUE, "setRoll", [open, {[B]:true}]), has("gov-error"));
  await read("opening provenance and admission evidence", C.readProgram(ISSUE, "issueOf", [q(open)]), ([i]) => {
    const r = i?.consent;
    return r?.policy?.rollPolicy === "open" && r.policy.reobject === true &&
      Object.keys(r.openingRoll).length === 1 && r.openingRoll[A] === true &&
      Object.keys(r.roll).length === 2 && r.roll[B] === true &&
      Object.keys(i.voters).length === 1 && i.voters[A] === true &&
      r.rollHistory.length === 1 && r.rollHistory[0].author === A &&
      r.rollHistory[0].member === B && r.rollHistory[0].kind === "enroll" &&
      r.rollHistory[0].seq === 1 && Number.isSafeInteger(r.rollHistory[0].height) &&
      r.responseReserve === 6 && r.history.length === 0;
  });
  await write("admitted signer abstains", bob, consent(open, "abstain", [""]), outcome("consent-response", open, B));
  await write("admitted signer objects after abstention", bob, consent(open, "object", ["first concern"]), outcome("consent-response", open, B));
  await write("admitted signer resolves", bob, consent(open, "resolve", ["first resolved"]), outcome("consent-response", open, B));
  await write("explicit reobjection accepted", bob, consent(open, "object", ["new concern"]), outcome("consent-response", open, B));
  await write("standing objection cannot be overwritten", bob, consent(open, "object", ["overwrite"]), has("gov-error"));
  await write("original signer retains right to object", alice, consent(open, "object", ["original concern"]), outcome("consent-response", open, A));
  await write("original signer withdraws", alice, consent(open, "withdraw", ["withdrawn"]), outcome("consent-response", open, A));
  const beforeFinish = await read("append-only response and roll histories with reserved closure capacity",
    C.readProgram(ISSUE, "issueOf", [q(open)]), ([i]) => {
      const r = i?.consent;
      return r?.history?.map(x => x.kind).join(",") === "abstain,object,resolve,object,object,withdraw" &&
        r.history[1].reason === "first concern" && r.history[3].reason === "new concern" &&
        r.history.slice(0,4).every(x => x.author === B) && r.history.slice(4).every(x => x.author === A) &&
        Object.keys(r.standing).length === 1 && r.standing[B] === "new concern" &&
        r.rollHistory.length === 1 && r.responseReserve === 1;
    });
  const target = beforeFinish?.[0]?.consent?.until;
  if (Number.isSafeInteger(target)) {
    const started = Date.now();
    let highest = -1, lastProgress = started;
    while (Date.now() - started < 180_000) {
      const status = await (await fetch(NODE + "/api/status")).json();
      const h = status.latestBlockNumber;
      if (Number.isSafeInteger(h) && h >= target) break;
      if (Number.isSafeInteger(h) && h > highest) { highest = h; lastProgress = Date.now(); }
      if (Date.now() - lastProgress > 20_000) break;
      await sleep(1000);
    }
    await write("finish open roll at actual deadline", bob, consent(open, "finish", []),
      outcome("consent-finished", open, "objection-outstanding"));
    await read("effective counts and preserved objection at close", C.readProgram(ISSUE, "issueOf", [q(open)]), ([i]) => {
      const r = i?.consent;
      return i?.status === "closed" && r?.closed === true && r.responded === 2 && r.eligible === 2 &&
        r.outcome === "objection-outstanding" && r.standing[B] === "new concern" &&
        JSON.stringify(r.openingRoll) === JSON.stringify(beforeFinish[0].consent.openingRoll) &&
        JSON.stringify(r.rollHistory) === JSON.stringify(beforeFinish[0].consent.rollHistory) &&
        JSON.stringify(r.history) === JSON.stringify(beforeFinish[0].consent.history);
    });
    await write("closed round refuses resolution", bob, consent(open, "resolve", ["late"]), has("gov-error"));
    await read("combined finish releases the board", C.readProgram(ISSUE, "issueOf", [q(open + ".args")]),
      ([i]) => i?.status === "open" && !i.frozenByConsent && JSON.stringify(i.options) === '["early"]');
    await write("combined board accepts argument after finish", bob, self(ISSUE, "addOption", [open + ".args", "after"]), has("option"));
    await read("combined snapshot and policy survive closure and append", C.readProgram(ISSUE, "issueOf", [q(open)]),
      ([i]) => !!combinedAt && i?.consent?.argsAt?.hash === combinedAt.hash &&
        i.consent.argsAt.count === combinedAt.count && i.consent.policy.freezeArgs === true &&
        i.consent.policy.rollPolicy === "open" && i.consent.policy.reobject === true);
  } else {
    fail++; console.log("FAIL missing valid consent deadline");
  }

  const token = "b".repeat(32);
  await write("open decision", alice, C.openIssueProgram(ISSUE, "grant", gid, "Decision", "approval", ["yes"], [A, B]), has("opened"));
  await write("record action", alice, self(ISSUE, "propose", ["grant", {phase:"decided", actions:["review"]}]), has("proposed"));
  await write("close decision", alice, C.closeIssueProgram(ISSUE, "grant"), has("closed"));
  const grant = (op, args) => self(ISSUE, "commitment", ["grant", op, args]);
  await write("offer", bob, grant("offer", [0, token, A]), has("commitment-offered"));
  await write("reject executor withdrawal", alice, grant("withdraw", [token]), has("gov-error"));
  await write("withdraw", bob, grant("withdraw", [token]), has("commitment-withdrawn"));
  await write("reject withdrawn grant", alice, grant("use", [token]), has("gov-error"));
  if (process.argv.includes("--council-only")) {
    console.log(`Council checks: ${pass} passed, ${fail} failed`);
    process.exit(fail ? 1 : 0);
  }
}

// ── Inbox ────────────────────────────────────────────────────────────────────
await write("inbox: alice creates a locker", alice, C.newLockerProgram(INBOX, "inbox", "open"),
  (v) => JSON.stringify(v).includes("created"));
await write("inbox: alice creates it again (idempotent)", alice, C.newLockerProgram(INBOX, "inbox", "open"),
  (v) => JSON.stringify(v).includes("already"));
await write("inbox: bob sends alice a message", bob,
  C.sendProgram(INBOX, A, "inbox", `{"type": "greeting", "body": "hello"}`),
  (v) => JSON.stringify(v).includes("sent"));
await read("inbox: read facet answers types, not bodies", C.readProgram(INBOX, "typesIn", [JSON.stringify(A), '"inbox"']),
  (v) => JSON.stringify(v).includes("greeting"));
await read("inbox: read facet answers a count", C.countInProgram(INBOX, A, "inbox", "greeting"),
  (v) => v[0] === 1);
await read("inbox: read facet has NO verb for a body", C.readProgram(INBOX, "peek", [JSON.stringify(A), '"inbox"']),
  (v) => JSON.stringify(v).includes("bad verb or arity"));
await write("inbox: alice receives, and 'from' is bob", alice, C.receiveProgram(INBOX, "inbox"),
  (v) => JSON.stringify(v).includes(B) && JSON.stringify(v).includes("hello"));
await read("inbox: the locker is now empty", C.countInProgram(INBOX, A, "inbox", "greeting"),
  (v) => v[0] === 0);

// ── Group ────────────────────────────────────────────────────────────────────
await write("group: alice creates g1", alice, C.createGroupProgram(GROUP, "g1", "Test Group", "open"),
  (v) => JSON.stringify(v).includes("created"));
await write("group: bob joins", bob, C.joinGroupProgram(GROUP, "g1", "Bob"),
  (v) => JSON.stringify(v).includes("joined"));
await write("group: bob CANNOT set a role (not an admin)", bob,
  C.writeProgram(GROUP, "self", "setRole", ['"g1"', JSON.stringify(B), '"admin"']),
  (v) => JSON.stringify(v).includes("not an admin"));
await write("group: alice rates bob 3", alice, C.rateProgram(GROUP, "g1", B, 3),
  (v) => JSON.stringify(v).includes("rated"));
await write("group: bob delegates to alice", bob, C.delegateProgram(GROUP, "g1", A, null),
  (v) => JSON.stringify(v).includes("delegated"));
await write("group: a wrong arity ANSWERS instead of falling silent", alice,
  C.writeProgram(GROUP, "self", "rate", ['"g1"']),
  (v) => JSON.stringify(v).includes("bad verb or arity"));

const ratings = await read("group: ratingsOf -> trustLevels arg 1", C.ratingsOfProgram(GROUP, "g1"),
  (v) => Array.isArray(v[0]) && v[0].length === 1 && v[0][0][2] === 3);
const admins = await read("group: adminsOf -> trustLevels arg 2", C.adminsOfProgram(GROUP, "g1"),
  (v) => Array.isArray(v[0]) && v[0][0] === A);
await read("group: delegationsOf -> resolveWeights arg 2", C.delegationsOfProgram(GROUP, "g1", null),
  (v) => v[0] && v[0][B] === A);
await read("group: vouchersOf == ratingsOf", C.vouchersOfProgram(GROUP, "g1"),
  (v) => JSON.stringify(v) === JSON.stringify(ratings));

// ── Issue ────────────────────────────────────────────────────────────────────
await write("issue: alice opens i1", alice,
  C.openIssueProgram(ISSUE, "i1", "g1", "Ship it?", "approval", ["yes", "no"], [A, B]),
  (v) => JSON.stringify(v).includes("opened"));
await write("issue: bob casts a ballot", bob, C.castProgram(ISSUE, "i1", ["yes"]),
  (v) => JSON.stringify(v).includes("cast"));
const ballots = await read("issue: ballotsOf -> tally arg 1", C.ballotsOfProgram(ISSUE, "i1"),
  (v) => v[0] && Array.isArray(v[0][B]));
await read("issue: issuesOf uses the index", C.issuesOfProgram(ISSUE, "g1"),
  (v) => JSON.stringify(v).includes("i1"));

// ── Inbox: the rest of the verbs, and the capabilities ──────────────────────
await write("inbox: alice opens an invite-only locker", alice, C.newLockerProgram(INBOX, "private", "invite"),
  (v) => JSON.stringify(v).includes("created"));
await write("inbox: bob CANNOT send to an invite-only locker", bob,
  C.sendProgram(INBOX, A, "private", `{"type": "spam", "body": "hi"}`),
  (v) => JSON.stringify(v).includes("invite-only"));

// A granted read cap, used in the term that obtained it.
await write("inbox: bob fills alice's inbox with two types", bob,
  C.sendProgram(INBOX, A, "inbox", `{"type": "note", "body": "one"}`),
  (v) => JSON.stringify(v).includes("sent"));
await write("inbox: bob adds a second type", bob,
  C.sendProgram(INBOX, A, "inbox", `{"type": "memo", "body": "two"}`),
  (v) => JSON.stringify(v).includes("sent"));
await write("inbox: a granted READ cap answers that locker's bodies", alice,
  viaSelf(INBOX, `@found!(*deployerId, "grantRead", ["inbox"], *ret) |
            for (@answer <- ret) {
              match answer {
                ("granted", "read", _, cap) => {
                  @cap!(Nil, *r2) | for (@msgs <- r2) { deployId!(["viaGrantedRead", msgs]) }
                }
                _ => { deployId!(["unexpected", answer]) }
              }
            }`),
  (v) => JSON.stringify(v).includes("viaGrantedRead") && JSON.stringify(v).includes("one"));

await write("inbox: take consumes one type and leaves the other", alice, C.takeProgram(INBOX, "inbox", "note"),
  (v) => JSON.stringify(v).includes("took") && JSON.stringify(v).includes("one"));
await read("inbox: the other type survived", C.countInProgram(INBOX, A, "inbox", "memo"), (v) => v[0] === 1);
await read("inbox: the taken type is gone", C.countInProgram(INBOX, A, "inbox", "note"), (v) => v[0] === 0);

// THE capability flow: alice grants a send cap for her invite-only locker and
// DELIVERS it into bob's inbox in the same term. Bob then receives it, binds it
// out of the message, and uses it — the thing rgov's inbox was for.
await write("inbox: bob opens his own locker", bob, C.newLockerProgram(INBOX, "inbox", "open"),
  (v) => JSON.stringify(v).includes("created"));
await write("inbox: alice grants a SEND cap and delivers it to bob", alice,
  viaSelf(INBOX, `@found!(*deployerId, "grantSend", ["private"], *ret) |
            for (@answer <- ret) {
              match answer {
                ("granted", "send", _, cap) => {
                  @found!(*deployerId, "send", [${JSON.stringify(B)}, "inbox",
                          {"type": "cap", "body": cap}], *ret2) |
                  for (@sent <- ret2) { deployId!(["delivered", sent]) }
                }
                _ => { deployId!(["unexpected", answer]) }
              }
            }`),
  (v) => JSON.stringify(v).includes("delivered"));
await write("inbox: bob receives the cap and USES it", bob,
  viaSelf(INBOX, `@found!(*deployerId, "receive", ["inbox"], *ret) |
            for (@answer <- ret) {
              match answer {
                ("received", msgs) => {
                  match msgs.getOrElse("cap", []) {
                    [m ..._] => {
                      match m {
                        {"body": cap, ..._} => {
                          @cap!({"type": "secret", "body": "from bob"}, *r2) |
                          for (@x <- r2) { deployId!(["usedCap", x]) }
                        }
                        _ => { deployId!(["no body", m]) }
                      }
                    }
                    _ => { deployId!(["no cap message", msgs]) }
                  }
                }
                _ => { deployId!(["unexpected", answer]) }
              }
            }`),
  (v) => JSON.stringify(v).includes("usedCap"));
await read("inbox: the cap wrote into the invite-only locker", C.countInProgram(INBOX, A, "private", "secret"),
  (v) => v[0] === 1);

// ── Inbox history (quantum-os#241) ───────────────────────────────────────────
// A Nil cursor comes back as a missing third element, so test `next == null`.
const hist = (v) => { const r = v?.find((x) => Array.isArray(x) && x[0] === "history"); return r ? { entries: r[1], next: r[2] } : null; };
await write("history: alice's receive and take were kept, newest first", alice, C.historyProgram(INBOX),
  (v) => { const h = hist(v); return h && h.entries.length === 2 && h.entries[0].msg.body === "one" && h.entries[1].msg.body === "hello" && h.next == null; });
await write("history: a capability is NOT kept (bob's cap message has no body)", bob, C.historyProgram(INBOX),
  (v) => { const h = hist(v); return h && h.entries.length === 1 && h.entries[0].type === "cap" && !("body" in h.entries[0].msg); });
await write("history: nobody else's history is answered (bob sees only his own)", bob, C.historyProgram(INBOX, { from: B }),
  (v) => { const h = hist(v); return h && h.entries.length === 0; });
for (const [i, subject] of ["Budget draft", "Agenda", "Budget final"].entries())
  await write(`history: bob sends alice "${subject}"`, bob,
    C.sendProgram(INBOX, A, "inbox", `{"type": "message", "subject": ${JSON.stringify(subject)}, "body": "n${i}"}`),
    (v) => JSON.stringify(v).includes("sent"));
await write("history: alice receives them", alice, C.receiveProgram(INBOX, "inbox"), (v) => JSON.stringify(v).includes("received"));
const p1 = hist(await write("history: page 1 of 2 (limit 3)", alice, C.historyProgram(INBOX, {}, null, 3),
  (v) => { const h = hist(v); return h && h.entries.length === 3 && h.next != null; }));
await write("history: page 2 continues below the cursor", alice, C.historyProgram(INBOX, {}, p1?.next, 3),
  (v) => { const h = hist(v); return h && h.entries.length === 3 && h.next == null && h.entries.every((e) => e.seq < p1.next); });
await write("history: by title (substring)", alice, C.historyProgram(INBOX, { title: "Budget" }),
  (v) => { const h = hist(v); return h && h.entries.map((e) => e.title).join("|") === "Budget final|Budget draft"; });
await write("history: by type", alice, C.historyProgram(INBOX, { type: "message" }),
  (v) => hist(v)?.entries.length === 3);
await write("history: by sender", alice, C.historyProgram(INBOX, { from: B }),
  (v) => hist(v)?.entries.length === 6);
await write("history: by sender AND title", alice, C.historyProgram(INBOX, { from: B, title: "Agenda" }),
  (v) => hist(v)?.entries.length === 1);
await write("history: forget removes an entry", alice, C.forgetHistoryProgram(INBOX, [1, 999]),
  (v) => JSON.stringify(v).includes('["forgot",1]') || JSON.stringify(v).includes("forgot"));
await write("history: …and it's gone from every index", alice, C.historyProgram(INBOX, { from: B }),
  (v) => { const h = hist(v); return h && h.entries.length === 5 && !h.entries.some((e) => e.seq === 1); });

// Requirement 5, the push half: a first message to somebody who has never acted
// must not bounce. Carol has done nothing at all on this contract.
const carolA = revAddressOf(keyOf("carol"));
await write("inbox: a first send to a stranger CREATES their locker", alice,
  C.sendProgram(INBOX, carolA, "inbox", `{"type": "hello", "body": "welcome"}`),
  (v) => JSON.stringify(v).includes("locker created"));
await read("inbox: the stranger now has a locker", C.countInProgram(INBOX, carolA, "inbox", "hello"),
  (v) => v[0] === 1);
await write("inbox: but only the DEFAULT tag is auto-created", alice,
  C.sendProgram(INBOX, carolA, "vault", `{"type": "x", "body": "y"}`),
  (v) => JSON.stringify(v).includes("no such locker"));

// ── Group: the rest ─────────────────────────────────────────────────────────
await write("group: alice (admin) promotes bob", alice,
  C.writeProgram(GROUP, "self", "setRole", ['"g1"', JSON.stringify(B), '"admin"']),
  (v) => JSON.stringify(v).includes("role"));
await read("group: adminsOf now has both", C.adminsOfProgram(GROUP, "g1"), (v) => v[0]?.length === 2);
await write("group: bob censures alice", bob, C.censureProgram(GROUP, "g1", A),
  (v) => JSON.stringify(v).includes("censured"));
const censures = await read("group: censuresOf -> censure arg 1", C.censuresOfProgram(GROUP, "g1"),
  (v) => Array.isArray(v[0]) && v[0][0]?.[0] === B && v[0][0]?.[1] === A);
await write("group: bob un-censures alice", bob,
  C.writeProgram(GROUP, "self", "uncensure", ['"g1"', JSON.stringify(A)]),
  (v) => JSON.stringify(v).includes("uncensured"));
await read("group: censuresOf is empty again", C.censuresOfProgram(GROUP, "g1"), (v) => v[0]?.length === 0);

await write("group: bob delegates on ONE issue only", bob, C.delegateProgram(GROUP, "g1", A, "i1"),
  (v) => JSON.stringify(v).includes("delegated"));
await write("group: bob drops his standing delegation", bob,
  C.writeProgram(GROUP, "self", "undelegate", ['"g1"', "Nil"]),
  (v) => JSON.stringify(v).includes("undelegated"));
await read("group: standing delegation is gone", C.delegationsOfProgram(GROUP, "g1", null),
  (v) => Object.keys(v[0] ?? {}).length === 0);
await read("group: the per-issue one overrides it", C.delegationsOfProgram(GROUP, "g1", "i1"),
  (v) => v[0]?.[B] === A);

await write("group: an invite-only group refuses an uninvited join", alice,
  C.createGroupProgram(GROUP, "g2", "Closed", "invite"),
  (v) => JSON.stringify(v).includes("created"));
await write("group: bob cannot join g2 uninvited", bob, C.joinGroupProgram(GROUP, "g2", "Bob"),
  (v) => JSON.stringify(v).includes("not invited"));
await write("group: alice invites bob to g2", alice, C.inviteProgram(GROUP, "g2", B),
  (v) => JSON.stringify(v).includes("invited"));
await write("group: now bob can join g2", bob, C.joinGroupProgram(GROUP, "g2", "Bob"),
  (v) => JSON.stringify(v).includes("joined"));
// The last admin guard (rhogov#75 item 4): g2 has one admin, alice, and a member, bob.
await write("group: the last admin cannot demote herself", alice,
  C.writeProgram(GROUP, "self", "setRole", ['"g2"', JSON.stringify(A), '"member"']),
  (v) => JSON.stringify(v).includes("last admin"));
await write("group: the last admin cannot leave while bob remains", alice,
  C.writeProgram(GROUP, "self", "leave", ['"g2"']),
  (v) => JSON.stringify(v).includes("last admin"));
await read("group: g2 still has its admin", C.adminsOfProgram(GROUP, "g2"),
  (v) => Array.isArray(v[0]) && v[0].includes(A));
await write("group: bob leaves g2", bob, C.writeProgram(GROUP, "self", "leave", ['"g2"']),
  (v) => JSON.stringify(v).includes("left"));

// An invitation can be withdrawn (quantum-os#246): a mistaken one must not stay
// published forever.
const carolKey = keyOf("carol"), C3 = revAddressOf(carolKey);
await write("group: alice invites carol to g2", alice, C.inviteProgram(GROUP, "g2", C3),
  (v) => JSON.stringify(v).includes("invited"));
await write("group: bob (not a g2 admin) CANNOT withdraw it", bob, C.uninviteProgram(GROUP, "g2", C3),
  (v) => JSON.stringify(v).includes("not an admin"));
await write("group: alice withdraws carol's invitation", alice, C.uninviteProgram(GROUP, "g2", C3),
  (v) => JSON.stringify(v).includes("uninvited"));
await read("group: carol is no longer published as invited", C.readProgram(GROUP, "invitedOf", ['"g2"']),
  (v) => Array.isArray(v[0]) && !v[0].includes(C3));
await write("group: carol cannot join on a withdrawn invitation", carolKey, C.joinGroupProgram(GROUP, "g2", "Carol"),
  (v) => JSON.stringify(v).includes("not invited"));
await write("group: withdrawing an invitation that is not there says so", alice, C.uninviteProgram(GROUP, "g2", C3),
  (v) => JSON.stringify(v).includes("not invited"));
await write("group: the last MEMBER may always leave", alice, C.writeProgram(GROUP, "self", "leave", ['"g2"']),
  (v) => JSON.stringify(v).includes("left"));

// ── Issue: the rest, including the bearer ballot ────────────────────────────
await write("issue: alice adds an option", alice,
  C.writeProgram(ISSUE, "self", "addOption", ['"i1"', '"maybe"']),
  (v) => JSON.stringify(v).includes("option"));
await write("issue: carol is NOT on the roll and cannot cast", keyOf("carol") ? keyOf("carol") : bob,
  C.castProgram(ISSUE, "i1", ["no"]),
  (v) => JSON.stringify(v).includes("not on the roll"));

// enroll mints a bearer ballot bound to (issue, addr) — used in the same term.
const carolAddr = revAddressOf(keyOf("carol"));
await write("issue: enroll mints a ballot cap that casts for a guest", alice,
  viaSelf(ISSUE, `@found!(*deployerId, "enroll", ["i1", ${JSON.stringify(carolAddr)}], *ret) |
            for (@answer <- ret) {
              match answer {
                ("enrolled", _, _, cap) => {
                  @cap!(["no"], *r2) | for (@x <- r2) { deployId!(["usedBallot", x]) }
                }
                _ => { deployId!(["unexpected", answer]) }
              }
            }`),
  (v) => JSON.stringify(v).includes("usedBallot"));
await read("issue: the guest's ballot landed under THEIR address", C.ballotsOfProgram(ISSUE, "i1"),
  (v) => Array.isArray(v[0]?.[carolAddr]));

// The electorate must be refreshable: `open` is idempotent, so a roll fixed at
// first push would lock out anyone who publishes a chain address later.
await write("issue: the opener refreshes the roll", alice,
  C.setRollProgram(ISSUE, "i1", [A, B, carolAddr]),
  (v) => JSON.stringify(v).includes("roll") && JSON.stringify(v).includes("3"));
await write("issue: a non-opener cannot refresh it", bob,
  C.setRollProgram(ISSUE, "i1", [B]),
  (v) => JSON.stringify(v).includes("not the opener"));
await read("issue: the new roll took", C.readProgram(ISSUE, "votersOf", ['"i1"']),
  (v) => v[0]?.length === 3);
// The roll stays editable after ballots, but never quietly (quantum-os#244):
// each change is logged with how many ballots had been cast before it.
await read("issue: the roll change is logged, with the ballots already cast",
  C.readProgram(ISSUE, "rollLogOf", ['"i1"']),
  (v) => Array.isArray(v[0]) && v[0].length === 1 && v[0][0].voters === 3 && v[0][0].ballotsBefore === 2);

await write("issue: bob CANNOT close someone else's issue", bob,
  C.closeIssueProgram(ISSUE, "i1"), (v) => JSON.stringify(v).includes("not the opener"));
await write("issue: bob CANNOT post a result on alice's issue", bob,
  C.writeProgram(ISSUE, "self", "propose", ['"i1"', '"no"']),
  (v) => JSON.stringify(v).includes("not the opener"));
await write("issue: alice records a proposed tally", alice,
  C.writeProgram(ISSUE, "self", "propose", ['"i1"', '"yes"']),
  (v) => JSON.stringify(v).includes("proposed"));
await read("issue: the result is keyed by who proposed it",
  C.readProgram(ISSUE, "resultsOf", ['"i1"']), (v) => v[0]?.[A] === "yes" && Object.keys(v[0]).length === 1);
await write("issue: alice closes it", alice, C.closeIssueProgram(ISSUE, "i1"),
  (v) => JSON.stringify(v).includes("closed"));
await write("issue: a closed issue refuses a ballot", bob, C.castProgram(ISSUE, "i1", ["yes"]),
  (v) => JSON.stringify(v).includes("not open"));
await write("issue: a closed issue refuses a roll change too", alice,
  C.setRollProgram(ISSUE, "i1", [A]), (v) => JSON.stringify(v).includes("closed"));

// ── migration: does a CAPABILITY survive it? ────────────────────────────────
// The whole reason the vault refuses admin dump/load. A client cannot serialise
// an unforgeable, so the only migration that preserves one happens in a single
// term, contract to contract.
const INBOX2 = uriOf(await write("install a SECOND Inbox to migrate into", alice, C.installInboxProgram()));
if (INBOX2) {
  // Put a live capability in alice's locker: bob grants a send cap for his own
  // locker and delivers it to her, in one term.
  await write("bob delivers a send-cap into alice's locker", bob,
    viaSelf(INBOX, `@found!(*deployerId, "grantSend", ["inbox"], *ret) |
            for (@answer <- ret) {
              match answer {
                ("granted", "send", _, cap) => {
                  @found!(*deployerId, "send", [${JSON.stringify(A)}, "inbox",
                          {"type": "cap", "body": cap}], *ret2) |
                  for (@sent <- ret2) { deployId!(["delivered", sent]) }
                }
                _ => { deployId!(["unexpected", answer]) }
              }
            }`),
    (v) => JSON.stringify(v).includes("delivered"));

  await write("alice migrates her lockers to the new Inbox", alice,
    C.migrateLockersProgram(INBOX, INBOX2), (v) => JSON.stringify(v).includes("imported"));
  await write("alice's history moved with her lockers", alice, C.historyProgram(INBOX2),
    (v) => hist(v)?.entries.length === 5);
  await read("the capability arrived at the new contract",
    C.countInProgram(INBOX2, A, "inbox", "cap"), (v) => v[0] === 1);
  await write("importing twice is refused", alice,
    C.migrateLockersProgram(INBOX, INBOX2), (v) => JSON.stringify(v).includes("already has lockers"));

  // THE point: take the migrated capability out of the NEW contract and use it.
  // If an unforgeable had been serialised anywhere in between, this is dead.
  await write("the MIGRATED capability still works", alice,
    viaSelf(INBOX2, `@found!(*deployerId, "receive", ["inbox"], *ret) |
            for (@answer <- ret) {
              match answer {
                ("received", msgs) => {
                  match msgs.getOrElse("cap", []) {
                    [m ..._] => {
                      match m {
                        {"body": cap, ..._} => {
                          @cap!({"type": "afterMigration", "body": "it lived"}, *r2) |
                          for (@x <- r2) { deployId!(["usedAfterMigration", x]) }
                        }
                        _ => { deployId!(["no body", m]) }
                      }
                    }
                    _ => { deployId!(["no cap message", msgs]) }
                  }
                }
                _ => { deployId!(["unexpected", answer]) }
              }
            }`),
    (v) => JSON.stringify(v).includes("usedAfterMigration"));
  await read("…and it wrote into bob's locker on the OLD contract",
    C.countInProgram(INBOX, B, "inbox", "afterMigration"), (v) => v[0] === 1);

  await write("a vault refuses whole-contract dump", alice, C.dumpProgram(INBOX2),
    (v) => JSON.stringify(v).includes("no whole-contract dump"));
}

// ── admin: migration, and who may do it ─────────────────────────────────────
await write("admin: bob is NOT the installer", bob, C.dumpProgram(GROUP),
  (v) => JSON.stringify(v).includes("not the installer"));
await write("admin: alice can dump", alice, C.dumpProgram(GROUP),
  (v) => JSON.stringify(v).includes("dump") && JSON.stringify(v).includes("g1"));
await write("admin: load refuses a non-empty cell", alice, C.loadProgram(GROUP, "{}"),
  (v) => JSON.stringify(v).includes("not empty"));
await write("admin: version", alice, C.writeProgram(GROUP, "admin", "version", [], { asAdmin: true }),
  (v) => JSON.stringify(v).includes(council ? "Group/5" : "Group/4"));

// ── the natives read what the contracts wrote ────────────────────────────────
const rl = (x) => JSON.stringify(x);
const trip = (t) => `[${t.map(([a, b, c]) => `(${rl(a)}, ${rl(b)}, ${c})`).join(", ")}]`;
const lst = (t) => `[${t.map(rl).join(", ")}]`;
const R = ratings?.[0] ?? [], AD = admins?.[0] ?? [], BA = ballots?.[0] ?? {};

const levels = await read("native: trustLevels(ratingsOf, adminsOf)",
  `new return, trustLevels(\`rho:gov:trustLevels\`), r in {
     trustLevels!(${trip(R)}, ${lst(AD)}, *r) | for (@lv <- r) { return!(lv) }
   }`, (v) => v[0] && typeof v[0] === "object");

const LV = levels?.[0] ?? {};
const weights = await read("native: resolveWeights(voters, delegationsOf, levels)",
  `new return, resolveWeights(\`rho:gov:resolveWeights\`), r in {
     resolveWeights!(${lst(Object.keys(BA))}, {${rl(B)}: ${rl(A)}}, ${JSON.stringify(LV)}, *r) |
     for (@w <- r) { return!(w) }
   }`, (v) => v[0] && typeof v[0] === "object");

await read("native: tally(ballotsOf, weights, approval)",
  `new return, tally(\`rho:gov:tally\`), r in {
     tally!(${JSON.stringify(BA)}, ${JSON.stringify(weights?.[0] ?? {})}, "approval", *r) |
     for (@w <- r) { return!(w) }
   }`, (v) => v.length > 0);

// censure takes the SAME ratings list as trustLevels — a rating is the stake a
// censure slashes, which is why ratingsOf and vouchersOf answer one list.
await read("native: censure(censuresOf, levels, vouchersOf)",
  `new return, censure(\`rho:gov:censure\`), r in {
     censure!([(${rl(B)}, ${rl(A)})], ${JSON.stringify(LV)}, ${trip(R)}, *r) |
     for (@out <- r) { return!(out) }
   }`, (v) => v.length > 0);

console.log(`\n${pass} ok, ${fail} failed`);
process.exit(fail ? 1 : 0);
