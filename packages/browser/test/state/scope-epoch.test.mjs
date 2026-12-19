import { readFileSync } from "node:fs";
import { join } from "node:path";
import { createRunner, assert, assertEqual, BROWSER_ROOT } from "./helpers/harness.mjs";

const runner = createRunner("scope-epoch.test.mjs");
const app = readFileSync(join(BROWSER_ROOT, "src", "app.ts"), "utf8");

await runner.test("every dyncap-verify await in onMessage checks room/identity epoch before applying", async () => {
  const awaits = app.match(/await verifyDyncapIfPresent\(from, d\);/g) ?? [];
  assertEqual(awaits.length, 36);
  const guarded = app.match(/await verifyDyncapIfPresent\(from, d\); if \(!scopeCurrent\(\)\) return; setActiveRoom\(ctx\);/g) ?? [];
  assertEqual(guarded.length, 36, "all verify results are epoch-checked");
  assert(app.includes("const scopeCurrent = (): boolean => rooms.get(ctx.roomId) === ctx && identityEpoch === scopeEpoch;"));
});

await runner.test("identity replacement increments the epoch", async () => {
  assert(app.includes("let identityEpoch = 0;"), "epoch declared");
  const idx = app.indexOf("dyncapState = restored;");
  assert(idx > 0);
  const nearby = app.slice(idx, idx + 200);
  assert(nearby.includes("identityEpoch++;"), "login restore bumps epoch");
});

runner.summary();
