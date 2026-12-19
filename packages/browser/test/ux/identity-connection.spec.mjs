import { test, expect } from "@playwright/test";
import { openTier, openPeerInRoom, connectPair, waitForApp } from "./helpers.mjs";

async function pair(browser, tier) {
  const a = await openTier(browser, tier);
  const b = await openPeerInRoom(browser, a.page, tier);
  await connectPair(a.page, b.page);
  return { a, b };
}

test("PART-ID simple: Simple user names, connects, sees the peer, and reconnects after reload", async ({ browser }) => {
  const { a, b } = await pair(browser, "simple");
  try {
    await expect(a.page.locator("html")).toHaveAttribute("data-tier", "simple");
    await expect(a.page.locator("#signal-url")).toBeHidden();
    await expect(a.page.locator("#peer-list")).toContainText("Bob");
    await expect(b.page.locator("#peer-list")).toContainText("Alice");

    await b.page.reload();
    await waitForApp(b.page);
    await expect(b.page.locator("#my-name")).toHaveValue("Bob");
    await b.page.click("#connect-btn");
    await expect(b.page.locator("#msg-input")).toBeEnabled();
    await expect(b.page.locator("#peer-list")).toContainText("Alice");
    expect(a.errors).toEqual([]);
    expect(b.errors).toEqual([]);
  } finally {
    await a.context.close();
    await b.context.close();
  }
});

test("PART-ID advanced: Advanced user connects and sees peers/status with default configuration", async ({ browser }) => {
  const { a, b } = await pair(browser, "advanced");
  try {
    await expect(a.page.locator("html")).toHaveAttribute("data-tier", "advanced");
    await expect(a.page.locator("#status-text")).toContainText("connected");
    await expect(a.page.locator("#peer-list")).toContainText("Bob");
    await expect(b.page.locator("#peer-list")).toContainText("Alice");
    await expect(a.page.locator("#my-name")).toHaveValue("Alice");
    expect(a.errors).toEqual([]);
    expect(b.errors).toEqual([]);
  } finally {
    await a.context.close();
    await b.context.close();
  }
});

test("PART-ID expert: Expert sees peer id and signaling URL while default Connect flow works", async ({ browser }) => {
  const { a, b } = await pair(browser, "expert");
  try {
    await expect(a.page.locator("#my-id")).toBeVisible();
    await expect(a.page.locator("#my-id")).not.toHaveText("");
    await expect(a.page.locator("#signal-url")).toBeVisible();
    await expect(a.page.locator("#signal-url")).toHaveValue(/^ws:\/\/127\.0\.0\.1:/);
    await expect(a.page.locator("#connect-btn")).toContainText("Disconnect");
    await expect(a.page.locator("#peer-list")).toContainText("Bob");
    await expect(b.page.locator("#peer-list")).toContainText("Alice");
    expect(a.errors).toEqual([]);
    expect(b.errors).toEqual([]);
  } finally {
    await a.context.close();
    await b.context.close();
  }
});
