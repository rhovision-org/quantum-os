import { test, expect } from "@playwright/test";
import { openTier, openPeerInRoom, connectPair, waitForApp } from "./helpers.mjs";

async function pair(browser, tier) {
  const a = await openTier(browser, tier);
  const b = await openPeerInRoom(browser, a.page, tier);
  await connectPair(a.page, b.page);
  return { a, b };
}

test("PART-CHAT simple: Simple user sends a message, the peer receives it, transcript survives reload", async ({ browser }) => {
  const { a, b } = await pair(browser, "simple");
  try {
    await a.page.fill("#msg-input", "hello from Simple");
    await a.page.press("#msg-input", "Enter");
    await expect(b.page.locator("#messages")).toContainText("hello from Simple");

    await b.page.reload();
    await waitForApp(b.page);
    await expect(b.page.locator("#messages")).toContainText("hello from Simple");
    const occurrences = (await b.page.locator("#messages").innerText()).split("hello from Simple").length - 1;
    expect(occurrences).toBe(1);
    expect(a.errors).toEqual([]);
    expect(b.errors).toEqual([]);
  } finally {
    await a.context.close();
    await b.context.close();
  }
});

test("PART-CHAT advanced: Advanced user chats and retains the transcript across reload", async ({ browser }) => {
  const { a, b } = await pair(browser, "advanced");
  try {
    await expect(a.page.locator("html")).toHaveAttribute("data-tier", "advanced");
    await a.page.fill("#msg-input", "advanced hello");
    await a.page.click("#send-btn");
    await expect(b.page.locator("#messages")).toContainText("advanced hello");

    await a.page.reload();
    await waitForApp(a.page);
    await expect(a.page.locator("#messages")).toContainText("advanced hello");
    const occurrences = (await a.page.locator("#messages").innerText()).split("advanced hello").length - 1;
    expect(occurrences).toBe(1);
    expect(a.errors).toEqual([]);
    expect(b.errors).toEqual([]);
  } finally {
    await a.context.close();
    await b.context.close();
  }
});

test("PART-CHAT expert: Expert uses the same composer and transcript alongside diagnostics", async ({ browser }) => {
  const { a, b } = await pair(browser, "expert");
  try {
    await expect(a.page.locator("#room-process")).toBeVisible();
    await a.page.fill("#msg-input", "expert hello");
    await a.page.press("#msg-input", "Enter");
    await expect(b.page.locator("#messages")).toContainText("expert hello");
    await expect(b.page.locator("#tab-list .tab.active")).toBeVisible();
    expect(a.errors).toEqual([]);
    expect(b.errors).toEqual([]);
  } finally {
    await a.context.close();
    await b.context.close();
  }
});
