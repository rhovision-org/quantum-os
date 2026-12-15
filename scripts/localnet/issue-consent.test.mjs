import test from 'node:test';
import assert from 'node:assert/strict';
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

import { GROUP_RHO, GROUP_V5_RHO, installCouncilGroupProgram, installCouncilIssueProgram } from '../../packages/browser/src/rgov-core.js';

test('Council installers advertise only the supported version and verbs', () => {
  assert.doesNotMatch(GROUP_RHO, /exitSupported|adminReady/);
  assert.doesNotMatch(ISSUE_RHO, /sealedSupported|commitmentsSupported/);
  for (const [program, version, probes] of [
    [installCouncilGroupProgram(), 'Group/5', ['exit']],
    [installCouncilIssueProgram(), 'Issue/5', ['sealed', 'commitments', 'consent', 'consentPolicy', 'consentArgsPolicy', 'consentCombinedPolicy']],
  ]) {
    assert.ok(program.includes('("version", "' + version + '")'));
    assert.doesNotMatch(program, /HELPERS|VERBS|undefined/);
    for (const probe of probes) assert.ok(program.includes('["' + probe + 'Supported", []] => { ret!(true) }'));
  }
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
