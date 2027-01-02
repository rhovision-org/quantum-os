// ballot-off.spec.mjs — secret ballots (#504) are experimental: off until this browser
// runs /ballot on, and their code is not fetched before that.
import { test, expect } from "@playwright/test";
import { openUser, connectSolo } from "./helpers.mjs";
test("/ballot loads nothing until it is switched on", async ({ browser }) => {
  const a = await openUser(browser);
  const loaded = []; a.page.on("request", (r) => { if (/ballot/.test(r.url())) loaded.push(r.url()); });
  const run = async (l) => { await a.page.fill("#msg-input", l); await a.page.press("#msg-input", "Enter"); };
  const m = a.page.locator("#messages");
  await connectSolo(a.page);
  await run("/ballot status x"); await expect(m).toContainText("off in this browser");
  expect(loaded).toEqual([]);
  await run("/ballot on"); await expect(m).toContainText("Secret ballots are on");
  await run("/ballot"); await expect(m).toContainText("anyone: the totals");
  expect(loaded.length).toBe(1);
  await run("/ballot off"); await expect(m).toContainText("Secret ballots are off in this browser.");
  expect(a.errors).toEqual([]);
  await a.context.close();
});
