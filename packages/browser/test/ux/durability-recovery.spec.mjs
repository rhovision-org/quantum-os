import { test, expect } from "@playwright/test";
import {
  openTier, openUser, createPollViaToolbar, waitForApp, trackErrors, appUrl, ORIGIN,
} from "./helpers.mjs";

test("PART-DUR simple: reload restores the room, name, chat, poll and settings", async ({ browser }) => {
  const { context, page, errors } = await openTier(browser, "simple");
  try {
    await page.click('.welcome-action[data-welcome-action="new"]');
    await page.fill("#room-name-input", "Durable");
    await page.click(".room-name-ok");
    await expect(page.locator("#tab-list .tab.active")).toContainText("Durable");

    await page.click("#connect-btn");
    await expect(page.locator("#msg-input")).toBeEnabled();
    await page.fill("#msg-input", "durable hello");
    await page.press("#msg-input", "Enter");
    await expect(page.locator("#messages")).toContainText("durable hello");

    await createPollViaToolbar(page, "Keep it?", "Yes, No");
    await expect(page.locator(".poll-card").last()).toContainText("Keep it?");

    await page.click("#settings-btn");
    await page.locator('input[name="qos-appearance-scheme"][value="dark"]').check();
    await page.click(".settings-save");
    await expect(page.locator(".settings-overlay")).toBeHidden();

    await page.reload();
    await waitForApp(page);
    await expect(page.locator("#tab-list .tab.active")).toContainText("Durable");
    await expect(page.locator("#messages")).toContainText("durable hello");
    await expect(page.locator(".poll-card").last()).toContainText("Keep it?");
    await expect(page.locator("html")).toHaveAttribute("data-scheme", "dark");
    expect(errors).toEqual([]);
  } finally {
    await context.close();
  }
});

test("PART-DUR advanced: corrupt storage is quarantined and surfaced rather than silently empty", async ({ browser }) => {
  const { context, page, errors } = await openUser(browser, {
    storage: { "qos-tier": "advanced", "qos-appearance": "{this is not json" },
  });
  try {
    await expect(page.locator("html")).toHaveAttribute("data-tier", "advanced");
    const state = await page.evaluate(() => ({
      original: localStorage.getItem("qos-appearance"),
      quarantine: localStorage.getItem("qos-appearance:quarantine"),
    }));
    expect(state.original).toBeNull();
    expect(state.quarantine).toContain("invalid JSON");
    await page.click("#settings-btn");
    await expect(page.locator(".settings-error")).toBeVisible();
    await expect(page.locator(".settings-error")).toContainText("quarantined");
    await page.keyboard.press("Escape");
    await expect(page.locator(".settings-overlay")).toBeHidden();
    expect(errors).toEqual([]);
  } finally {
    await context.close();
  }
});

test("PART-DUR expert: preference revisions survive two tabs and newer records stay read-only", async ({ browser }) => {
  // A: two tabs sharing one browser profile advance preference revisions under the cross-tab rule.
  const contextA = await browser.newContext({
    baseURL: ORIGIN,
    permissions: ["clipboard-read", "clipboard-write"],
  });
  await contextA.addInitScript(() => {
    if (!localStorage.getItem("qos-tier")) localStorage.setItem("qos-tier", "expert");
  });
  const page1 = await contextA.newPage();
  const page2 = await contextA.newPage();
  const errors = trackErrors(page1);
  try {
    await page1.goto(appUrl());
    await waitForApp(page1);
    await page2.goto(appUrl());
    await waitForApp(page2);

    await page1.click("#settings-btn");
    await page1.locator('input[name="qos-appearance-scheme"][value="dark"]').check();
    await expect(page1.locator(".settings-save")).toBeEnabled();
    await page1.click(".settings-save");
    await expect(page1.locator(".settings-overlay")).toBeHidden();
    const first = await page1.evaluate(() => JSON.parse(localStorage.getItem("qos-experience") || "null"));
    expect(first?.v).toBe(1);
    expect(first?.data?.revision).toBeGreaterThanOrEqual(1);
    expect(typeof first?.data?.tabId).toBe("string");
    expect(first?.data?.value?.tier).toBe("expert");

    await page2.click("#settings-btn");
    await page2.locator('input[name="qos-appearance-scheme"][value="light"]').check();
    await expect(page2.locator(".settings-save")).toBeEnabled();
    await page2.click(".settings-save");
    await expect(page2.locator(".settings-overlay")).toBeHidden();
    const second = await page2.evaluate(() => JSON.parse(localStorage.getItem("qos-experience") || "null"));
    expect(second?.data?.revision).toBeGreaterThan(first?.data?.revision);

    await page1.reload();
    await waitForApp(page1);
    await expect(page1.locator("html")).toHaveAttribute("data-scheme", "light");
  } finally {
    await contextA.close();
  }

  // B: an unknown-newer record is preserved untouched, surfaced, and not overwritten.
  const newer = JSON.stringify({ v: 99, kind: "qos.appearance", data: { future: true } });
  const contextB = await browser.newContext({
    baseURL: ORIGIN,
    permissions: ["clipboard-read", "clipboard-write"],
  });
  await contextB.addInitScript((seed) => {
    if (!localStorage.getItem("qos-tier")) localStorage.setItem("qos-tier", "expert");
    if (!localStorage.getItem("qos-appearance")) localStorage.setItem("qos-appearance", seed);
  }, newer);
  const page3 = await contextB.newPage();
  const errors3 = trackErrors(page3);
  try {
    await page3.goto(appUrl());
    await waitForApp(page3);
    const before = await page3.evaluate(() => localStorage.getItem("qos-appearance"));
    expect(JSON.parse(before).v).toBe(99);
    await page3.click("#settings-btn");
    await expect(page3.locator(".settings-error")).toContainText("newer");
    await page3.locator('input[name="qos-appearance-scheme"][value="dark"]').check();
    await expect(page3.locator(".settings-error")).toBeVisible();
    expect(await page3.evaluate(() => localStorage.getItem("qos-appearance"))).toBe(before);
    await page3.keyboard.press("Escape");
    expect(errors).toEqual([]);
    expect(errors3).toEqual([]);
  } finally {
    await contextB.close();
  }
});
