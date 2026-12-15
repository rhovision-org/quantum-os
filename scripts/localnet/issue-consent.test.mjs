import test from 'node:test';
import assert from 'node:assert/strict';
import { ISSUE_RHO, ISSUE_V5_CONSENT_RHO as candidate } from '../../packages/browser/src/rgov-core.js';

test('consent is opt-in and uses block height', () => {
  assert.doesNotMatch(ISSUE_RHO, /councilConsent|consentSupported/);
  assert.match(candidate, /sealBlock\(`rho:block:data`\)/);
  assert.match(candidate, /councilConsent!\(me, iid, op, args, i, \*answer\)/);
  assert.doesNotMatch(candidate, /HELPERS|VERBS/);
});

for (const verb of ['addOption', 'setRoll', 'enroll', 'cast', 'propose', 'lock', 'close']) {
  test(verb + ' refuses mutations before entering the writable branch', () => {
    const body = candidate.split('        ["' + verb + '",')[1].split('\n        }')[0];
    assert.match(body, /"consent": _, \.\.\._\} => \{ state!\(s\) \| ownerIdx!\(idx\) \| ret!.*consent round frozen.*\n +i =>/);
  });
}

test('both outcomes count distinct responders against the frozen roll', () => {
  const finish = candidate.split('["finish", []]')[1];
  for (const outcome of ['safe-enough-to-try', 'objection-outstanding']) {
    assert.ok(finish.includes('.set("responded", r.get("responses").keys().toList().length())\n                        .set("eligible", r.get("roll").keys().toList().length()).set("outcome", "' + outcome + '")'));
  }
});
