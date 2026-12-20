// Executable contract proposal, not a production encoder or tally API.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";

const fixture = JSON.parse(readFileSync(new URL("./charter-rule-v1-proposal.json", import.meta.url), "utf8"));
const PREFIX = "qos/charter-ref/2:";
const OPTIONS = ["approve", "reject", "abstain"];

function canonical(value) {
  if (Array.isArray(value)) return "[" + value.map(canonical).join(",") + "]";
  if (!value || typeof value !== "object") return JSON.stringify(value);
  return "{" + Object.keys(value).sort().map(key => JSON.stringify(key) + ":" + canonical(value[key])).join(",") + "}";
}

const hashText = text => createHash("sha256").update(text, "utf8").digest("hex");
const digest = value => hashText(canonical(value));

function hasKeys(value, keys) {
  return value !== null && typeof value === "object" && !Array.isArray(value)
    && Object.keys(value).sort().join(",") === keys;
}

function selected(rule) {
  const reject = () => { throw new Error("unsupported or missing selected charter rule or settings"); };
  if (!hasKeys(rule, "id,settings,version") || rule.version !== 1) reject();
  if (rule.id === "simple-majority") {
    if (!hasKeys(rule.settings, "")) reject();
  } else if (rule.id === "majority-with-quorum") {
    if (!hasKeys(rule.settings, "quorum")) reject();
    const q = rule.settings.quorum;
    if (!hasKeys(q, "denominator,numerator") || !Number.isSafeInteger(q.numerator)
        || !Number.isSafeInteger(q.denominator) || q.numerator < 1
        || q.denominator < 1 || q.numerator > q.denominator) reject();
  } else {
    reject();
  }
  return rule;
}

function seal(body, sign) {
  selected(body.charterRule);
  const charterHash = digest(body);
  return { ...body, charterHash, signatures: [sign(charterHash)] };
}

function reference(artifact, roll) {
  if (!Array.isArray(roll) || roll.length === 0 || new Set(roll).size !== roll.length ||
      roll.some(voter => typeof voter !== "string" || !/^[A-Za-z0-9_-]{1,128}$/.test(voter)))
    throw new Error("invalid electorate");
  const { charterHash, signatures, ...body } = artifact;
  const rule = selected(body.charterRule);
  assert.equal(digest(body), charterHash, "signed charter content hash mismatch");
  return {
    hash: charterHash,
    locator: "urn:sha256:" + digest(artifact),
    roll: digest([...roll].sort()),
    rule,
    signers: signatures.map(signature => signature.split(":")[2]).sort(),
  };
}

const title = ref => PREFIX + encodeURIComponent(canonical(ref));

function read(artifact, issue, verify) {
  if (!artifact) throw new Error("verified artifact required for a rule-bearing diagnostic");
  assert.deepEqual(issue.options, OPTIONS);
  assert.deepEqual(issue.guests, []);
  assert.deepEqual(issue.rollLog, []);
  assert.equal(issue.gid, artifact.group.id);
  assert.equal(issue.mode, "approval");
  const ref = reference(artifact, issue.voters);
  verify(artifact);
  assert.equal(issue.title, title(ref), "recorded reference differs from the signed artifact");
  return { status: "pending", rule: ref.rule };
}

function diagnostic(rule, roll, ballots, native) {
  assert.equal(native?.mode, "approval", "missing or incompatible native tally");
  assert.equal(canonical(native.ballots), canonical(ballots), "native ballots differ");
  const entries = Object.entries(ballots);
  let yes = 0n;
  let total = 0n;
  for (const [voter, choices] of entries) {
    assert.ok(roll.includes(voter), "ballot outside the electorate");
    // This proposal deliberately does not settle abstention. The positive
    // fixture needs only an affirmative ballot to distinguish participation.
    assert.ok(Array.isArray(choices) && choices.length === 1 &&
      ["approve", "reject"].includes(choices[0]), "unsupported fixture ballot");
    const weight = native.weights?.[voter];
    assert.ok(Number.isSafeInteger(weight) && weight >= 0, "missing or invalid native weight");
    total += BigInt(weight);
    if (choices[0] === "approve") yes += BigInt(weight);
  }
  assert.ok(total > 0n, "no positive evidenced weight");
  const cast = entries.length;
  const majority = 2n * yes > total;
  if (majority) assert.equal(native.winner, "approve", "native winner contradicts the majority");
  // Strict turnout comparison for this fixture, not a product-policy decision.
  const q = rule.id === "majority-with-quorum" ? rule.settings.quorum : null;
  const meetsQuorum = !q || BigInt(cast) * BigInt(q.denominator)
    > BigInt(roll.length) * BigInt(q.numerator);
  const finding = !meetsQuorum ? "no-quorum" : majority ? "majority" : "no-majority";
  return { eligible: roll.length, cast, finding };
}

export function checkCharterRuleProposal(body, sign, verify) {
  let signingCalls = 0;
  const signer = hash => { signingCalls++; return sign(hash); };
  const quorum = (numerator, denominator) =>
    ({ id: "majority-with-quorum", version: 1, settings: { quorum: { numerator, denominator } } });
  for (const bad of [undefined, { id: "unsupported", version: 1, settings: {} },
    { id: "simple-majority", version: 2, settings: {} }, { id: "simple-majority", version: 1 },
    { id: "simple-majority", version: 1, settings: [] },
    { id: "simple-majority", version: 1, settings: { quorum: 0 } },
    { id: "majority-with-quorum", version: 1, settings: {} },
    quorum(0, 3), quorum(1, 0), quorum(4, 3), quorum(1.5, 3), quorum("1", 3),
    quorum(1, Number.MAX_SAFE_INTEGER + 1)]) {
    assert.throws(() => seal({ ...body, charterRule: bad }, signer), /unsupported or missing/);
  }
  assert.equal(signingCalls, 0);
  const vectorResults = [];
  const outcomes = fixture.cases.map(({ rule, charterHash, expected }) => {
    const artifact = seal({ ...body, charterRule: rule }, signer);
    assert.equal(artifact.charterHash, charterHash);
    const ref = reference(artifact, fixture.voters);
    assert.equal(ref.roll, fixture.rollDigest);
    assert.deepEqual(reference(artifact, [...fixture.voters].reverse()), ref);
    const issue = { gid: body.group.id, voters: fixture.voters, title: title(ref),
      options: OPTIONS, guests: [], rollLog: [], mode: "approval" };
    const opened = read(artifact, issue, verify);
    assert.deepEqual(opened.rule, rule);
    assert.equal(opened.status, "pending");
    const tally = diagnostic(opened.rule, issue.voters, fixture.ballots, fixture.native);
    assert.deepEqual(tally, expected);
    assert.throws(() => read(null, issue, verify), /verified artifact required/);
    assert.throws(() => read(artifact, { ...issue, voters: ["a", "b", "d"] }, verify), /recorded reference differs/);
    assert.throws(() => diagnostic(rule, issue.voters, fixture.ballots, null), /native tally/);
    assert.throws(() => diagnostic(rule, issue.voters, fixture.ballots, { ...fixture.native, ballots: {} }), /ballots differ/);
    assert.throws(() => diagnostic(rule, issue.voters, fixture.ballots, { ...fixture.native, weights: {} }), /native weight/);
    assert.throws(() => diagnostic(rule, issue.voters, fixture.ballots, { ...fixture.native, winner: "reject" }), /native winner/);
    vectorResults.push([rule.id, rule.settings, charterHash, hashText(issue.title), tally.finding]);
    return { artifact, ref, issue, tally };
  });
  const [, first, second] = outcomes;
  assert.equal(first.ref.rule.id, second.ref.rule.id);
  assert.equal(first.ref.rule.version, second.ref.rule.version);
  const { charterHash: _h1, signatures: _s1, charterRule: _r1, ...unchangedFirst } = first.artifact;
  const { charterHash: _h2, signatures: _s2, charterRule: _r2, ...unchangedSecond } = second.artifact;
  assert.deepEqual(unchangedFirst, unchangedSecond);
  assert.notDeepEqual(first.ref.rule.settings, second.ref.rule.settings);
  assert.notEqual(first.tally.finding, second.tally.finding);
  assert.notEqual(first.artifact.charterHash, second.artifact.charterHash);
  assert.notEqual(first.issue.title, second.issue.title);
  assert.equal(signingCalls, fixture.cases.length);
  const switched = { ...first.artifact, charterRule: second.artifact.charterRule };
  assert.throws(() => reference(switched, fixture.voters), /content hash mismatch/);
  const resignedHashOnly = { ...switched, charterHash: second.artifact.charterHash };
  assert.throws(() => verify(resignedHashOnly));
  const swappedTitle = title({ ...first.ref, rule: second.artifact.charterRule });
  assert.throws(() => read(first.artifact, { ...first.issue, title: swappedTitle }, verify), /recorded reference differs/);
  console.log("PASS selected charter policy proposal: " + JSON.stringify(vectorResults));
}
