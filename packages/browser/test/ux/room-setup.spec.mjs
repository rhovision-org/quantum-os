import { test, expect } from "@playwright/test";
import { openTier, openUser, clipboardText } from "./helpers.mjs";

test("ROOM-SETUP: a decision room's setup is shared as a link and customized in a new room", async ({ browser }) => {
  const a = await openTier(browser, "simple");
  const contexts = [a.context];
  try {
    await a.page.click('.welcome-action[data-welcome-action="new"]');
    await a.page.fill("#room-name-input", "Weekly decisions");
    await a.page.click(".room-name-ok");

    // Set the room up with controls, not commands.
    await a.page.click("#tab-add");
    await a.page.click("#tab-setup");
    await expect(a.page.locator(".room-setup-card")).toBeVisible();
    await expect(a.page.locator("#room-setup-window")).toBeDisabled();
    await a.page.check("#room-setup-decide");
    await a.page.selectOption("#room-setup-tier", "simple");
    await a.page.selectOption("#room-setup-forecast", "ask");
    await a.page.selectOption("#room-setup-window", "3600");
    await a.page.click(".room-setup-copy");
    await expect(a.page.locator(".room-setup-copy")).toContainText("Copied");
    const link = await clipboardText(a.page);
    await a.page.click(".room-setup-card .room-name-ok");
    await expect(a.page.locator("#messages")).toContainText("room setup saved");
    const presets = await a.page.evaluate(() => JSON.parse(localStorage.getItem("qos-room-presets") || "{}"));
    expect(Object.values(presets)).toContainEqual({ preset: "decide", forecast: "ask", objectionSeconds: 3600 });

    // The link carries the choices and never the room.
    expect(link).toContain("#setup=qos-setup:");
    expect(decodeURIComponent(link)).not.toContain("cap:");

    // Someone else opens it: a new-room dialog, filled in and editable.
    const b = await openUser(browser, { hash: new URL(link).hash });
    contexts.push(b.context);
    const card = b.page.locator(".room-setup-card");
    await expect(card).toContainText("New room from a shared setup");
    await expect(b.page.locator("#room-setup-name")).toHaveValue("Weekly decisions");
    await expect(b.page.locator("#room-setup-decide")).toBeChecked();
    await expect(b.page.locator("#room-setup-window")).toHaveValue("3600");
    await b.page.selectOption("#room-setup-window", "900");
    await b.page.fill("#room-setup-name", "Team choices");
    await b.page.click(".room-setup-card .room-name-ok");
    await expect(b.page.locator("#tab-list .tab.active")).toContainText("Team choices");
    await expect(b.page.locator("#messages")).toContainText("from a shared setup");
    const bPresets = await b.page.evaluate(() => JSON.parse(localStorage.getItem("qos-room-presets") || "{}"));
    expect(Object.values(bPresets)).toContainEqual({ preset: "decide", forecast: "ask", objectionSeconds: 900 });
    const aCap = await a.page.evaluate(() => localStorage.getItem("qos-active-room"));
    const bRooms = await b.page.evaluate(() => JSON.parse(localStorage.getItem("qos-joined-rooms") || "[]"));
    expect(bRooms).not.toContain(aCap);
  } finally {
    for (const c of contexts) await c.close();
  }
});
