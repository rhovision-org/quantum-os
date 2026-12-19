import { readFileSync } from "node:fs";
import { join } from "node:path";
import { createRunner, assert, BROWSER_ROOT } from "./helpers/harness.mjs";

const runner = createRunner("poll-wiring.test.mjs");
const app = readFileSync(join(BROWSER_ROOT, "src", "app.ts"), "utf8");

await runner.test("app.ts constructs one PollStore owner per room and routes handlers through it", async () => {
  assert(app.includes("ctx.pollStore = new PollStore({"), "room constructs PollStore");
  assert(app.includes('onEffects: (effects, commit, event) => applyPollEffects(ctx, effects, commit, event)'), "effects are bound to the room context");
  assert(app.includes("ctx.pollStore.dispatch(event, opts)"), "dispatch helper submits to the room's owner");
  assert(app.includes("dispatchPoll({"), "handlers/actions submit events");
});

await runner.test("no second writable poll copy or direct poll persistence remains in app.ts", async () => {
  assert(!app.includes("savePolls"), "savePolls removed");
  assert(!app.includes("loadPolls"), "loadPolls removed");
  assert(!app.includes("pollStore.set("), "no direct poll map set");
  assert(!app.includes("pollStore.delete("), "no direct poll map delete");
  assert(!/localStorage\.(?:setItem|getItem)\(`qos-polls-/.test(app), "no direct qos-polls-* localStorage access");
  assert(!app.includes("mergePollFromSync"), "sync merge moved into the domain");
  assert(!app.includes("pollBallotBuffer") && !app.includes("pollOptionBuffer"), "in-memory reorder buffers moved into domain state");
  // Poll handlers read/write the captured room's store explicitly (no ambient alias writes).
  assert(app.includes('if (!id || ctx.pollStore.has(id)) return;'), "poll-open uses explicit ctx scope");
  assert(app.includes("const existing = ctx.pollStore.get(rawId);"), "sync-polls uses explicit ctx scope");
});

runner.summary();
