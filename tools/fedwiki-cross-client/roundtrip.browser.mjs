import { test } from 'node:test';
import assert from 'node:assert/strict';
import { prepareRoundtrip, checkRoundtrip, sourcePins } from './roundtrip.mjs';
import { writeFile } from 'node:fs/promises';
import { join } from 'node:path';
test('actual sandboxed Chromium roundtrip, QOS -> RhoGov -> QOS', async () => {
  const { qosBlob, code, fixture, loadPlaywright } = await prepareRoundtrip();
  const browser = await loadPlaywright().chromium.launch({ chromiumSandbox: true });
  try {
    const context = await browser.newContext();
    const page = await context.newPage();
    const origin = 'http://fedwiki-roundtrip.invalid';
    const unexpected = [];
    await context.route('**/*', route => {
      const url = route.request().url();
      if (url === origin + '/') return route.fulfill({ contentType: 'text/html', body: '<!doctype html><title>Synthetic FedWiki document</title><link rel="icon" href="data:,"><script src="/roundtrip.js"></script>' });
      if (url === origin + '/roundtrip.js') return route.fulfill({ contentType: 'application/javascript', body: code });
      unexpected.push(url); return route.abort();
    });
    await page.goto(origin + '/');
    const result = await page.evaluate(text => globalThis.runFedWikiRoundtrip(text), JSON.stringify(fixture));
    checkRoundtrip(result, fixture);
    assert.deepEqual(unexpected, []);
    if (process.env.RUNNER_TEMP) await writeFile(join(process.env.RUNNER_TEMP, 'fedwiki-cross-client-receipt.json'), JSON.stringify({
      ...sourcePins, qosBlob, qosCandidate: process.env.QOS_CANDIDATE ?? process.env.GITHUB_SHA ?? null,
      rhogovLockBlob: process.env.RHOGOV_LOCK_BLOB ?? null,
      actualChromiumRoundtrip: 'pass', titleStoryIdsJournalReplay: 'pass',
      unicodeNestedDataUnknownFields: 'pass', externalRequests: 0,
      scope: 'Synthetic document-format layer only; no real data, live wiki, chain, or issue creation.'
    }, null, 2)+'\n');
    await context.close();
  } finally { await browser.close(); }
});
