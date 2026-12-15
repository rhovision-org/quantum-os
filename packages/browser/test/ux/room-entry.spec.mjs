import { test, expect } from "@playwright/test";
import { openTier, waitForApp } from "./helpers.mjs";

async function createRoomFromWelcome(page, name) {
  await page.click('.welcome-action[data-welcome-action="new"]');
  await expect(page.locator(".room-name-card")).toBeVisible();
  await page.fill("#room-name-input", name);
  await expect(page.locator(".room-name-ok")).toBeEnabled();
  await page.click(".room-name-ok");
  await expect(page.locator("#tab-list")).toContainText(name);
}

test("PART-ROOM simple: fresh Simple user gets a named room and creates another from a visible control", async ({ browser }) => {
  const { context, page, errors } = await openTier(browser, "simple");
  try {
    await expect(page.locator("html")).toHaveAttribute("data-tier", "simple");
    await expect(page.locator(".welcome-action")).toHaveCount(3);
    await expect(page.locator('.welcome-action[data-welcome-action="new"]')).toBeVisible();
    await expect(page.locator('.welcome-action[data-welcome-action="join"]')).toBeVisible();
    await expect(page.locator("#tab-list .tab.active")).toContainText("My room");

    await createRoomFromWelcome(page, "Design review");
    await expect(page.locator("#tab-list .tab.active")).toContainText("Design review");

    // A duplicate name is refused in the styled dialog with a one-click suggestion.
    await page.click("#tab-add");
    await page.click("#tab-new");
    await page.fill("#room-name-input", "Design review");
    await expect(page.locator(".room-name-error")).toContainText("already exists");
    await expect(page.locator(".room-name-suggest")).toBeVisible();
    await page.click(".room-name-cancel");

    await page.locator("#tab-list .tab", { hasText: "My room" }).click();
    await expect(page.locator("#tab-list .tab.active")).toContainText("My room");

    await page.reload();
    await waitForApp(page);
    await expect(page.locator("#tab-list")).toContainText("My room");
    await expect(page.locator("#tab-list")).toContainText("Design review");
    await expect(page.locator("#tab-list .tab.active")).toContainText("My room");
    expect(errors).toEqual([]);
  } finally {
    await context.close();
  }
});

test("PART-ROOM advanced: Advanced user can create, switch and reload rooms through the same controls", async ({ browser }) => {
  const { context, page, errors } = await openTier(browser, "advanced");
  try {
    await expect(page.locator("html")).toHaveAttribute("data-tier", "advanced");
    await expect(page.locator('.welcome-action[data-welcome-action="new"]')).toBeVisible();
    await createRoomFromWelcome(page, "Tier room");
    await expect(page.locator("#tab-list .tab.active")).toContainText("Tier room");
    await page.locator("#tab-list .tab", { hasText: "My room" }).click();
    await page.reload();
    await waitForApp(page);
    await expect(page.locator("#tab-list")).toContainText("My room");
    await expect(page.locator("#tab-list")).toContainText("Tier room");
    expect(errors).toEqual([]);
  } finally {
    await context.close();
  }
});

test("PART-ROOM expert: Expert user keeps the same create/switch/reload room path", async ({ browser }) => {
  const { context, page, errors } = await openTier(browser, "expert");
  try {
    await expect(page.locator("html")).toHaveAttribute("data-tier", "expert");
    await expect(page.locator("#room-id")).toBeVisible();
    await expect(page.locator('.welcome-action[data-welcome-action="new"]')).toBeVisible();
    await createRoomFromWelcome(page, "Expert room");
    await page.reload();
    await waitForApp(page);
    await expect(page.locator("#tab-list")).toContainText("Expert room");
    await expect(page.locator("#tab-list")).toContainText("My room");
    await expect(page.locator("#tab-list .tab.active")).toContainText("Expert room");
    expect(errors).toEqual([]);
  } finally {
    await context.close();
  }
});
