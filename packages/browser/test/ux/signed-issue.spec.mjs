// signed-issue.spec.mjs — quantum-os#484 step 7: an asker can open a formal
// issue as signed (off by default), and someone who joins after the asker has
// left can recount the decision from its records.
import { test, expect } from "@playwright/test";
import { openUser, openPeerInRoom, connectPair, connectSolo } from "./helpers.mjs";

const run = async (page, line) => { await page.fill("#msg-input", line); await page.press("#msg-input", "Enter"); };
const group = (page) => page.evaluate(() => {
  const k = Object.keys(localStorage).find((x) => x.startsWith("qos-groups-"));
  const raw = JSON.parse(localStorage.getItem(k) ?? "{}");
  return Object.values(raw.data ?? raw)[0] ?? null;
});
const records = (page) => page.evaluate(() => {
  const k = Object.keys(localStorage).find((x) => x.startsWith("qos-room-decisions-"));
  return JSON.parse(localStorage.getItem(k) ?? "[]").map((r) => r.data.kind);
});
const pollCard = (page, text) => page.locator(".poll-card", { hasText: text }).last();

test("a vote isn't signed unless the asker opens the issue as signed", async ({ browser }) => {
  const a = await openUser(browser);
  try {
    await connectSolo(a.page, "Alice");
    await run(a.page, "/gov new Garden");
    await run(a.page, "/gov vote Paint the shed? | yes, no");
    await pollCard(a.page, "Paint the shed").locator(".poll-opt button").first().click();
    await run(a.page, `/poll close ${(await group(a.page)).issues[0].pollId}`);
    await expect(pollCard(a.page, "Paint the shed")).not.toContainText("signed");
    expect(await records(a.page)).toEqual([]);
    await run(a.page, "/gov check Paint");
    await expect(a.page.locator("#messages")).toContainText("wasn't a signed issue");
    // An option called "signed" is an option, not the setting.
    await run(a.page, "/gov vote Lease? | open, signed");
    await expect(pollCard(a.page, "Lease")).toBeVisible();
    expect(await records(a.page)).toEqual([]);
    expect(a.errors).toEqual([]);
  } finally { await a.context.close(); }
});

test("a signed issue: the card says so first, and a later joiner recounts it without the asker", async ({ browser }) => {
  const a = await openUser(browser);
  let b, c;
  try {
    b = await openPeerInRoom(browser, a.page);
    await connectPair(a.page, b.page);
    await run(a.page, "/gov new Garden");
    await run(a.page, "/gov member invite Bob");
    await expect.poll(async () => !!(await group(b.page))).toBe(true);
    await run(b.page, "/gov show Garden");
    await run(b.page, "/gov member accept");
    await expect.poll(async () => Object.keys((await group(a.page)).members).length).toBe(2);

    await run(a.page, "/gov vote Sell the land? | yes, no signed");
    for (const u of [a, b]) {
      const card = pollCard(u.page, "Sell the land");
      await expect(card).toContainText("if you vote here your vote is signed");
      await card.locator(".poll-opt button").first().click();
    }
    await expect.poll(() => records(a.page)).toEqual(["question", "ballot", "ballot"]);
    await expect(pollCard(a.page, "Sell the land").locator(".poll-count").first()).toHaveText("2");
    await run(a.page, `/poll close ${(await group(a.page)).issues[0].pollId}`);
    await expect.poll(async () => (await records(b.page)).includes("close")).toBe(true);
    await a.context.close();

    c = await openPeerInRoom(browser, b.page);
    await connectSolo(c.page, "Carol");
    await expect.poll(async () => (await records(c.page)).length).toBe(4);
    await run(c.page, "/gov show Garden");
    await run(c.page, "/gov check Sell");
    await expect(c.page.locator("#messages")).toContainText("checks: 2 signed votes recounted to “yes”");
    await pollCard(b.page, "Sell the land").getByRole("button", { name: "Check this decision" }).click();
    await expect(b.page.locator("#messages")).toContainText("checks: 2 signed votes recounted to “yes”");
    expect([...b.errors, ...c.errors]).toEqual([]);
  } finally { for (const u of [a, b, c]) await u?.context.close().catch(() => {}); }
});

test("an association: one group's signed answer is counted by another, and a later joiner sees both proved", async ({ browser }) => {
  const a = await openUser(browser);
  let b, c;
  const named = (page, name) => page.evaluate((n) => {
    const k = Object.keys(localStorage).find((x) => x.startsWith("qos-groups-"));
    const raw = JSON.parse(localStorage.getItem(k) ?? "{}");
    return Object.values(raw.data ?? raw).find((g) => g.name === n) ?? null;
  }, name);
  try {
    b = await openPeerInRoom(browser, a.page);
    await connectPair(a.page, b.page);
    await run(a.page, "/gov new Garden");
    await run(b.page, "/gov new Pond");
    await expect.poll(async () => !!(await named(a.page, "Pond")) && !!(await named(b.page, "Garden"))).toBe(true);
    await run(a.page, "/gov outside on");
    await run(a.page, "/gov connect Pond");
    await run(b.page, "/gov connect Garden");
    await expect.poll(async () => (await records(a.page)).filter((k) => k === "link").length).toBe(2);

    await run(a.page, "/gov vote Share the well? | yes, no signed");
    await run(a.page, "/gov ask Share to Pond");
    await expect.poll(async () => (await named(b.page, "Pond")).asked?.length).toBe(1);
    await run(b.page, "/gov answer Share signed");
    const answer = pollCard(b.page, "[Pond] Share the well");
    await expect(answer).toContainText("if you vote here your vote is signed");
    await answer.locator(".poll-opt button").first().click();
    await run(b.page, `/poll close ${(await named(b.page, "Pond")).issues[0].pollId}`);
    await run(b.page, "/gov release Share to Garden confirm");
    await expect.poll(async () => (await named(a.page, "Garden")).received?.length).toBe(1);

    await pollCard(a.page, "[Garden] Share the well").locator(".poll-opt button").first().click();
    await run(a.page, `/poll close ${(await named(a.page, "Garden")).issues[0].pollId}`);
    await expect.poll(async () => (await records(b.page)).filter((k) => k === "close").length).toBe(2);
    await a.context.close();

    c = await openPeerInRoom(browser, b.page);
    await connectSolo(c.page, "Carol");
    await expect.poll(async () => (await records(c.page)).length).toBe(8);   // two questions, votes, closings and connections
    await run(c.page, "/gov show Garden");
    await run(c.page, "/gov check Share");
    const log = c.page.locator("#messages");
    await expect(log).toContainText("checks: 1 signed vote and 1 group answer recounted to “yes”");
    await expect(log).toContainText("✓ Pond answered “yes”, proved by its own signed decision");
    // Disconnecting afterwards doesn't rewrite it.
    await run(b.page, "/gov show Pond");
    await run(b.page, "/gov disconnect Garden");
    await expect.poll(async () => (await records(c.page)).length).toBe(9);
    await run(c.page, "/gov check Share");
    await expect(log).toContainText("The groups have since disconnected");
    await expect(log).not.toContainText("only part of it is proved");
    expect([...b.errors, ...c.errors]).toEqual([]);
  } finally { for (const u of [a, b, c]) await u?.context.close().catch(() => {}); }
});
