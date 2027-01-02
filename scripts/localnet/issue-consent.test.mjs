import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { ISSUE_RHO, ISSUE_V5_RHO as candidate } from '../../packages/browser/src/rgov-core.js';

test('consent is opt-in and uses block height', () => {
  assert.doesNotMatch(ISSUE_RHO, /councilConsent|consentSupported|consentPolicySupported|consentArgsPolicySupported|consentCombinedPolicySupported/);
  assert.match(candidate, /sealBlock\(`rho:block:data`\)/);
  assert.match(candidate, /councilConsent!\(me, iid, op, args, i, \*answer\)/);
  assert.doesNotMatch(candidate, /HELPERS|VERBS/);
});

for (const verb of ['addOption', 'setRoll', 'enroll', 'cast', 'propose', 'lock', 'close']) {
  test(verb + ' refuses mutations before entering the writable branch', () => {
    // Match the ordinary doSelf dispatch, not a nested consent subcommand.
    const dispatch = candidate.split('contract doSelf(')[1];
    const branch = '\n        ["' + verb + '",';
    assert.equal(dispatch.split(branch).length, 2, 'exactly one ordinary dispatch branch');
    const body = dispatch.split(branch)[1].split('\n        }')[0];
    assert.match(body, /"frozenByConsent": _, \.\.\._\} => \{ state!\(s\) \| ownerIdx!\(idx\) \| ret!.*arguments frozen by consent/);
    assert.match(body, /"consent": _, \.\.\._\} => \{ state!\(s\) \| ownerIdx!\(idx\) \| ret!.*consent round frozen.*\n(?: +\{"status": "closed".*\n)? +i =>/);
  });
}

test('both outcomes count distinct responders against the effective roll', () => {
  const finish = candidate.split("contract councilConsent(")[1].split('["finish", []]')[1];
  for (const outcome of ['safe-enough-to-try', 'objection-outstanding']) {
    assert.ok(finish.includes('.set("responded", r.get("responses").keys().toList().length())\n                        .set("eligible", r.get("roll").keys().toList().length()).set("outcome", "' + outcome + '")'));
  }
});

import { GROUP_RHO, GROUP_V5_RHO, GROUP_V6_RHO, installCouncilGroupProgram, installGroupProgram, installParentGroupProgram, installCouncilIssueProgram, installIssueProgram, installOpenIssueProgram, installSecretIssueProgram, ISSUE_V6_RHO, ISSUE_V7_RHO, openIssueProgram } from '../../packages/browser/src/rgov-core.js';

test('Council installers advertise only the supported version and verbs', () => {
  assert.doesNotMatch(GROUP_RHO, /exitSupported|adminReady/);
  assert.doesNotMatch(ISSUE_RHO, /sealedSupported|commitmentsSupported/);
  for (const [program, version, probes] of [
    [installCouncilGroupProgram(), 'Group/5', ['exit']],
    [installParentGroupProgram(), 'Group/6', ['exit', 'parentAdmin']],
    [installCouncilIssueProgram(), 'Issue/5', ['sealed', 'secret', 'commitments', 'consent', 'consentPolicy', 'consentArgsPolicy', 'consentCombinedPolicy']],
  ]) {
    assert.ok(program.includes('("version", "' + version + '")'));
    assert.doesNotMatch(program, /HELPERS|VERBS|undefined/);
    for (const probe of probes) assert.ok(program.includes('["' + probe + 'Supported", []] => { ret!(true) }'));
  }
});

test('the parent check is only in Group/6, and earlier versions keep their exact bytes', () => {
  // Installed communities are identified by these contracts, so an edit for a
  // new version must not reach the text an old one emits.
  const sha = s => createHash('sha256').update(s).digest('hex');
  assert.equal(sha(installGroupProgram()), '73aa103921d12dee145b01129c192258499319bc5cceb49426984b294efd7feb');
  assert.equal(sha(installCouncilGroupProgram()), 'e946a02b6a4d2b0afccd478dbcb8980ca896d831303b62d10b2f0b0178ac7123');
  for (const old of [GROUP_RHO, GROUP_V5_RHO]) assert.doesNotMatch(old, /parentOf|refuseCreate|parentAdminSupported/);
  assert.match(GROUP_V6_RHO, /refuseCreate!\(me, gid, s, \*refusal\)/);
});

test('a vote open to everyone is only in Issue/6, and earlier versions keep their exact bytes', () => {
  const sha = s => createHash('sha256').update(s).digest('hex');
  assert.equal(sha(installIssueProgram()), 'e9303632b315b0a2846d7716dac1555408cffb5ac1b9d19d841f07a96f392c1b');
  assert.equal(sha(installCouncilIssueProgram()), '01375c922056bd9907de94882efbeaebed50f888565e766d0b9555b27c1cef42');
  for (const old of [ISSUE_RHO, candidate]) assert.doesNotMatch(old, /anyone"|openToAll/);
  assert.ok(installOpenIssueProgram().includes('("version", "Issue/6")'));
  // Set when the issue is opened, read when a ballot arrives, changed by nothing.
  assert.equal(ISSUE_V6_RHO.match(/"anyone"/g).length, 2);
  assert.match(ISSUE_V6_RHO, /contains\(me\) or i\.getOrElse\("anyone", false\)\] \{/);
  const args = ['rho:id:x', 'p', '~polls', 'Lunch?', 'approval', ['Soup'], []];
  assert.match(openIssueProgram(...args), /"open"/);
  assert.match(openIssueProgram(...args, { toAll: true }), /"openToAll"/);
});

test('exit removes both delegation directions and requires a willing successor', () => {
  assert.match(GROUP_V5_RHO, /from == leaver or to == leaver/);
  assert.match(GROUP_V5_RHO, /dropTopicDelegate!\(g.getOrElse/);
  assert.match(GROUP_V5_RHO, /"adminReady", \{\}\).contains\(candidate\)/);
  assert.match(GROUP_V5_RHO, /"members"\).contains\(me\) and g.get\("members"\).contains\(to\)/);
});

test('seal binds the signer and issue and blocks ordinary writes', () => {
  assert.ok(candidate.includes('"rhogov-sealed/1|" ++ iid ++ "|" ++ r.get("nonce") ++ "|" ++ me'));
  assert.equal(candidate.split('"sealed round active"').length - 1, 7);
  assert.match(candidate, /i2.getOrElse\("sealed", \{\}\).getOrElse\("closed", true\)/);
});

test('only active grants accept withdrawal or execution', () => {
  assert.ok(candidate.includes('["withdraw", "active", true, _]'));
  assert.ok(candidate.includes('["use", "active", _, true]'));
});

import { secretStartProgram, secretCommitProgram, secretKeyProgram, secretPublishProgram, secretPostOf, splitCommitments } from '../../packages/browser/src/rgov-core.js';

test('secret ballots exist only in Issue/5 and refuse open ballots and new options', () => {
  assert.doesNotMatch(ISSUE_RHO, /councilSecret|secretSupported|secret ballot: commit instead/);
  const dispatch = candidate.split('contract doSelf(')[1];
  for (const verb of ['cast', 'addOption']) {
    const body = dispatch.split('\n        ["' + verb + '",')[1].split('\n        }')[0];
    assert.match(body, /\{"secret": _, \.\.\._\} => .*secret ballot: commit instead/);
  }
  assert.match(candidate, /i2.getOrElse\("secret", \{\}\) == \{\}/, 'an enrolled guest cannot cast an open ballot either');
  assert.ok(candidate.includes('["publish", [kind /\\ String, payload /\\ String]]'));
});

test('secret ballot call sites validate before they reach the chain', () => {
  const a = '1111' + 'a'.repeat(40), b = '1111' + 'b'.repeat(40);
  assert.throws(() => secretStartProgram('rho:id:x', 'i', [a, a], 2), /distinct/);
  assert.throws(() => secretStartProgram('rho:id:x', 'i', [a, b], 1), /t must/);
  assert.match(secretStartProgram('rho:id:x', 'i', [a, b], 2), /"start", \[\[/);
  assert.throws(() => secretCommitProgram('rho:id:x', 'i', ['zz']), /64-hex/);
  const d = ['0'.repeat(64), 'f'.repeat(64)];
  assert.deepEqual(splitCommitments(secretCommitProgram('rho:id:x', 'i', d).match(/"([0-9a-f]{128})"/)[1]), d);
  const post = { sums: ['1a', '2b'], note: 'a "quoted" \\ value' };
  const prog = secretPublishProgram('rho:id:x', 'i', 'sums', post);
  const b64 = prog.match(/"sums", "([A-Za-z0-9+/=]+)"/)[1];
  assert.deepEqual(secretPostOf(b64), post, 'a quote or backslash survives the trip');
  assert.throws(() => secretPublishProgram('rho:id:x', 'i', 'other', 'x'), /kind/);
  assert.match(secretPublishProgram('rho:id:x', 'i', 'weights', { rule: 'trust', weights: { a: 4 } }), /"weights", "/);
  assert.throws(() => secretKeyProgram('rho:id:x', 'i', 'abc'), /fingerprint/);
  assert.match(secretKeyProgram('rho:id:x', 'i', 'c'.repeat(64)), new RegExp('"key", \\["' + 'c'.repeat(64) + '"\\]'));
});

test('a tallier key fingerprint is recorded by the tallier itself, once, while open', () => {
  assert.doesNotMatch(candidate + ISSUE_V6_RHO, /tallierKeysSupported|"nonced"|\["key", \[fingerprint/, 'Issue/5 and Issue/6 do not have it');
  assert.ok(installSecretIssueProgram().includes('("version", "Issue/7")'));
  assert.ok(ISSUE_V7_RHO.includes('["tallierKeysSupported", []] => { ret!(true) }'));
  const body = ISSUE_V7_RHO.split('["key", [fingerprint /\\ String]] => {')[1].split('["commit",')[0];
  assert.match(body, /i.get\("status"\) == "open"/);
  assert.match(body, /getOrElse\("committee", \[\]\).toSet\(\).contains\(me\)/, 'only a tallier');
  assert.match(body, /fingerprint.length\(\) == 64 and r.getOrElse\("keys", \{\}\).contains\(me\) == false/, 'once');
});
