import { test } from 'node:test';
import vm from 'node:vm';
import { prepareRoundtrip, checkRoundtrip } from './roundtrip.mjs';
test('local bundle exercises both exact parser sources (not Chromium)', async () => {
  const { code, fixture } = await prepareRoundtrip();
  const ctx = vm.createContext({ TextEncoder, TextDecoder });
  vm.runInContext(code, ctx);
  checkRoundtrip(ctx.runFedWikiRoundtrip(JSON.stringify(fixture)), fixture);
});
