import { test, expect } from "@playwright/test";
import {
  openTier, openUser, clipboardText, connectPair, waitForApp, appUrl, trackErrors, ORIGIN,
} from "./helpers.mjs";

test("PART-JOIN simple: Simple user copies an invite link and another Simple user joins and chats", async ({ browser }) => {
  const a = await openTier(browser, "simple");
  const contexts = [a.context];
  try {
    await a.page.click('.welcome-action[data-welcome-action="new"]');
    await a.page.fill("#room-name-input", "Huddle");
    await a.page.click(".room-name-ok");
    await expect(a.page.locator("#tab-list .tab.active")).toContainText("Huddle");

    await expect(a.page.locator("#invite-btn")).toBeVisible();
    await a.page.click("#invite-btn");
    await expect(a.page.locator("#invite-btn")).toContainText("Link copied");
    const link = await clipboardText(a.page);
    expect(link).toContain("room=cap:room:");
    expect(link).toContain("name=Huddle");

    const b = await openUser(browser, { hash: new URL(link).hash });
    contexts.push(b.context);
    await expect(b.page.locator("#tab-list .tab.active")).toContainText("Huddle");
    expect(b.page.url()).not.toContain("cap:room:");
    const hints = await b.page.evaluate(() => JSON.parse(localStorage.getItem("qos-room-tiers") || "{}"));
    expect(Object.values(hints)).toContain("simple");

    await connectPair(a.page, b.page);
    await a.page.fill("#msg-input", "welcome to the huddle");
    await a.page.press("#msg-input", "Enter");
    await expect(b.page.locator("#messages")).toContainText("welcome to the huddle");

    // Simple shows the reveal/hide toggle too: 👁 puts the cap in the address
    // bar, a second press takes it out, and a reload hides it again.
    await expect(b.page.locator("#hide-btn")).toBeVisible();
    await b.page.click("#hide-btn");
    expect(b.page.url()).toContain("room=cap:room:");
    await b.page.click("#hide-btn");
    expect(b.page.url()).not.toContain("cap:room:");
    await b.page.click("#hide-btn");
    expect(b.page.url()).toContain("room=cap:room:");
    await b.page.reload();
    await waitForApp(b.page);
    expect(b.page.url()).not.toContain("cap:room:");

    // Join room is a styled dialog (no native prompt), validates, and enters the same room.
    const c = await openTier(browser, "simple");
    contexts.push(c.context);
    await c.page.click('.welcome-action[data-welcome-action="join"]');
    const dialog = c.page.locator(".room-name-card");
    await expect(dialog).toBeVisible();
    await expect(dialog).toHaveAttribute("aria-label", "Join a room");
    await c.page.fill("#join-room-input", "not a room link");
    await c.page.press("#join-room-input", "Enter");
    await expect(c.page.locator(".room-name-error")).toContainText("Paste an invite link");
    await c.page.fill("#join-room-input", link);
    await c.page.click(".room-name-ok");
    await expect(dialog).toBeHidden();
    await expect(c.page.locator("#tab-list .tab.active")).toContainText("Huddle");

    expect(a.errors).toEqual([]);
    expect(b.errors).toEqual([]);
    expect(c.errors).toEqual([]);
  } finally {
    for (const context of contexts) await context.close();
  }
});

test("PART-JOIN advanced: Advanced user opens a pasted invite and dismisses the styled join dialog with Escape", async ({ browser }) => {
  const a = await openTier(browser, "advanced");
  const contexts = [a.context];
  try {
    await a.page.click('.welcome-action[data-welcome-action="new"]');
    await a.page.fill("#room-name-input", "Review");
    await a.page.click(".room-name-ok");
    await a.page.click("#invite-btn");
    const link = await clipboardText(a.page);
    expect(link).toContain("room=cap:room:");

    const b = await openUser(browser, { hash: new URL(link).hash, storage: { "qos-tier": "advanced" } });
    contexts.push(b.context);
    await expect(b.page.locator("#tab-list .tab.active")).toContainText("Review");

    await b.page.click("#tab-add");
    await expect(b.page.locator("#tab-menu")).toBeVisible();
    await b.page.click("#tab-join");
    const dialog = b.page.locator(".room-name-card");
    await expect(dialog).toBeVisible();
    await b.page.press("#join-room-input", "Escape");
    await expect(dialog).toBeHidden();

    expect(a.errors).toEqual([]);
    expect(b.errors).toEqual([]);
  } finally {
    for (const context of contexts) await context.close();
  }
});

test("PART-JOIN expert: Expert can reveal/copy the capability link and join a pasted raw cap", async ({ browser }) => {
  const a = await openTier(browser, "expert");
  const contexts = [a.context];
  try {
    await expect(a.page.locator("#share-link")).toBeVisible();
    await a.page.click("#hide-btn");
    await expect(a.page.locator("#share-link")).toHaveAttribute("href", /room=cap:room:/);
    await a.page.click("#copy-btn");
    const link = await clipboardText(a.page);
    expect(link).toContain("room=cap:room:");
    const cap = /room=(cap:room:[0-7]+)/.exec(link)?.[1];
    expect(cap).toBeTruthy();

    const b = await openTier(browser, "expert");
    contexts.push(b.context);
    await b.page.click("#tab-add");
    await b.page.click("#tab-join");
    await expect(b.page.locator(".room-name-card")).toBeVisible();
    await b.page.fill("#join-room-input", cap);
    await b.page.click(".room-name-ok");
    await expect(b.page.locator("#tab-list")).toContainText("My room");
    await expect(b.page.locator("#tab-list .tab")).toHaveCount(2);

    expect(a.errors).toEqual([]);
    expect(b.errors).toEqual([]);
  } finally {
    for (const context of contexts) await context.close();
  }
});

test("INVITE fallback: clipboard refusal opens a selectable link dialog instead of failing silently", async ({ browser }) => {
  const context = await browser.newContext({ baseURL: ORIGIN });
  await context.addInitScript(() => {
    Object.defineProperty(navigator, "clipboard", {
      configurable: true,
      value: { writeText: () => Promise.reject(new Error("clipboard denied")), readText: () => Promise.resolve("") },
    });
    Document.prototype.execCommand = () => false;
  });
  const page = await context.newPage();
  const errors = trackErrors(page);
  try {
    await page.goto(appUrl());
    await waitForApp(page);
    await page.click("#invite-btn");
    const fallback = page.locator("#invite-fallback-link");
    await expect(fallback).toBeVisible();
    await expect(fallback).toHaveValue(/room=cap:room:/);
    await page.getByRole("button", { name: "Close" }).click();
    await expect(fallback).toBeHidden();
    expect(errors).toEqual([]);
  } finally {
    await context.close();
  }
});
