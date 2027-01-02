import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { resolve, join } from 'node:path';
import { createRequire } from 'node:module';

// The peer and the fixture are fixed. The QOS parser is what is under test, so its
// blob is recorded in the receipt, never asserted.
export const sourcePins = {
  rhogovSource: '02a09df8a962c5abf68eebf32a384c0a863b2feb',
  rhogovBlob: 'e904f790688e27a2ac752eac3626f3f4737a9040',
  fixtureSha256: '5b38bb4908a9a88516e5cd074527410766d8e4c422ace583f52c28034736c7bc',
};
const sha = (a, b) => createHash(a).update(b).digest('hex');
const blob = b => sha('sha1', Buffer.concat([Buffer.from('blob '+b.length+'\0'), b]));
export async function prepareRoundtrip() {
  const q = resolve(process.env.QOS_SOURCE_DIR ?? '.');
  const r = resolve(process.env.RHOGOV_SOURCE_DIR ?? './rhogov-source');
  const qos = join(q,'packages/browser/src/wiki.ts');
  const gov = join(r,'src/fedwiki.ts');
  const qosBlob = blob(await readFile(qos));
  assert.equal(blob(await readFile(gov)), sourcePins.rhogovBlob);
  const fixtureBytes = await readFile(new URL('./ordinary-wiki-fixture.json', import.meta.url));
  assert.equal(sha('sha256', fixtureBytes), sourcePins.fixtureSha256);
  const require = createRequire(join(r, 'package.json'));
  const esbuild = require('esbuild');
  assert.equal(esbuild.version, '0.25.12');
  assert.equal(require('@playwright/test/package.json').version, '1.64.0');
  const noblePackage = JSON.parse(await readFile(join(r,'node_modules/@noble/hashes/package.json'),'utf8'));
  assert.equal(noblePackage.version, '2.4.0');
  const source = `
    import { parsePage, serializePage, replayJournal } from ${JSON.stringify(qos)};
    import { importWikiDocument, exportWikiDocument } from ${JSON.stringify(gov)};
    globalThis.runFedWikiRoundtrip = text => {
      const start = parsePage(text);
      if (!start.ok) throw Error('QOS could not parse fixture');
      const imported = importWikiDocument(serializePage(start.page));
      const returned = parsePage(exportWikiDocument(imported.page));
      if (!returned.ok) throw Error('QOS could not parse RhoGov export');
      return { initial: start.page, imported: imported.page, returned: returned.page,
        replay: replayJournal(returned.page.journal) };
    };
  `;
  const bundled = await esbuild.build({ stdin: { contents: source, resolveDir: q, loader: 'ts' },
    bundle: true, platform: 'browser', format: 'iife', target: 'es2022', write: false });
  return { qosBlob, code: bundled.outputFiles[0].text, fixture: JSON.parse(fixtureBytes), loadPlaywright: () => require('@playwright/test') };
}
export function checkRoundtrip(result, expected) {
  // Clone browser/VM values to this realm before strict comparison.
  const actual = JSON.parse(JSON.stringify(result));
  assert.deepEqual(actual.initial, expected);
  assert.deepEqual(actual.imported, expected);
  assert.deepEqual(actual.returned, expected);
  assert.deepEqual(actual.replay, { title: expected.title, story: expected.story });
  assert.deepEqual(actual.returned.story.map(x => x.id), expected.story.map(x => x.id));
  assert.deepEqual(actual.returned.journal.map(x => x.type), ['create','add','add','edit','add','move','fork']);
}
