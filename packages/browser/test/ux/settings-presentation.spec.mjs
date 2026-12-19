import { test, expect } from "@playwright/test";
import { openTier, openUser, appUrl, waitForApp, trackErrors, clipboardText, ORIGIN } from "./helpers.mjs";

test("PART-SET simple: X, Escape and backdrop hide the settings modal; Save closes and persists", async ({ browser }) => {
  const { context, page, errors } = await openTier(browser, "simple");
  try {
    await page.click("#settings-btn");
    const overlay = page.locator(".settings-overlay");
    await expect(overlay).toBeVisible();
    await expect(page.locator(".settings-save")).toHaveText("Save settings");

    // X close is real visibility, not just the hidden attribute.
    await page.click(".settings-close");
    await expect(overlay).toBeHidden();
    expect(await overlay.evaluate((el) => getComputedStyle(el).display)).toBe("none");
    await expect(page.locator("#settings-btn")).toBeFocused();

    await page.click("#settings-btn");
    await expect(overlay).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(overlay).toBeHidden();

    await page.click("#settings-btn");
    await expect(overlay).toBeVisible();
    await overlay.click({ position: { x: 8, y: 8 } });
    await expect(overlay).toBeHidden();

    // Clicking inside the card does not close.
    await page.click("#settings-btn");
    await page.click("#settings-panel h2");
    await expect(overlay).toBeVisible();

    // Change appearance (style and colour scheme), Save closes and persists across reload.
    await page.locator('input[name="qos-appearance-scheme"][value="dark"]').check();
    await expect(page.locator("html")).toHaveAttribute("data-scheme", "dark");
    await expect(page.locator('input[name="qos-appearance-scheme"][value="dark"]')).toBeFocused();
    await page.locator('input[name="qos-appearance-style"][value="standard"]').check();
    await expect(page.locator("html")).toHaveAttribute("data-style", "standard");
    await expect(page.locator(".settings-save")).toBeEnabled();
    await page.click(".settings-save");
    await expect(overlay).toBeHidden();

    const records = await page.evaluate(() => ({
      exp: JSON.parse(localStorage.getItem("qos-experience") || "null"),
      app: JSON.parse(localStorage.getItem("qos-appearance") || "null"),
    }));
    expect(records.exp?.v).toBe(1);
    expect(records.exp?.kind).toBe("qos.experience");
    expect(records.exp?.data?.value?.tier).toBe("simple");
    expect(records.app?.v).toBe(1);
    expect(records.app?.kind).toBe("qos.appearance");
    expect(records.app?.data?.value?.scheme).toBe("dark");

    await page.reload();
    await waitForApp(page);
    await expect(page.locator("html")).toHaveAttribute("data-scheme", "dark");
    await expect(page.locator("html")).toHaveAttribute("data-style", "standard");
    await page.click("#settings-btn");
    await expect(page.locator('input[name="qos-appearance-scheme"][value="dark"]')).toBeChecked();
    await page.click(".settings-close");
    await expect(overlay).toBeHidden();
    expect(errors).toEqual([]);
  } finally {
    await context.close();
  }
});

test("SETTINGS failure: Save keeps the modal open with an error and retries successfully", async ({ browser }) => {
  const context = await browser.newContext({
    baseURL: ORIGIN,
    permissions: ["clipboard-read", "clipboard-write"],
  });
  await context.addInitScript(() => {
    const orig = Storage.prototype.setItem;
    window.__qosFailStorage = true;
    Storage.prototype.setItem = function (key, value) {
      if (window.__qosFailStorage && (String(key) === "qos-experience" || String(key) === "qos-appearance")) {
        throw new DOMException("quota exceeded", "QuotaExceededError");
      }
      return orig.call(this, key, value);
    };
  });
  const page = await context.newPage();
  const errors = trackErrors(page);
  try {
    await page.goto(appUrl());
    await waitForApp(page);
    await page.click("#settings-btn");
    await page.locator('input[name="qos-appearance-scheme"][value="light"]').check();
    await expect(page.locator(".settings-error")).toContainText("Settings storage error");
    await expect(page.locator(".settings-overlay")).toBeVisible();
    await page.evaluate(() => { window.__qosFailStorage = false; });
    await page.click(".settings-save");
    await expect(page.locator(".settings-overlay")).toBeHidden();
    await expect(page.locator("html")).toHaveAttribute("data-scheme", "light");
    expect(errors).toEqual([]);
  } finally {
    await context.close();
  }
});

test("SETTINGS chooser: the one-time Experience chooser persists its answer", async ({ browser }) => {
  const { context, page, errors } = await openUser(browser, { storage: { "qos-geek-level": "medium" } });
  try {
    await expect(page.locator(".settings-overlay")).toBeVisible();
    await expect(page.locator(".settings-head h2")).toHaveText("Choose your experience");
    await page.getByRole("radio", { name: /Simple/ }).check();
    await expect(page.locator(".settings-overlay")).toBeHidden();
    await page.waitForFunction(() => localStorage.getItem("qos-experience") !== null);
    await page.reload();
    await waitForApp(page);
    await expect(page.locator(".settings-overlay")).toBeHidden();
    await expect(page.locator("html")).toHaveAttribute("data-tier", "simple");
    expect(errors).toEqual([]);
  } finally {
    await context.close();
  }
});

test("PART-SET advanced: packs and appearance persist with Save across reload", async ({ browser }) => {
  const { context, page, errors } = await openTier(browser, "advanced");
  try {
    await page.click("#settings-btn");
    await expect(page.locator(".settings-overlay")).toBeVisible();
    const automation = page.locator(".settings-pack", { hasText: "Automation" }).locator("input");
    await automation.check();
    await page.locator('input[name="qos-appearance-style"][value="ide"]').check();
    await expect(page.locator("html")).toHaveAttribute("data-style", "ide");
    await page.locator('input[name="qos-appearance-scheme"][value="light"]').check();
    await expect(page.locator(".settings-save")).toBeEnabled();
    await page.click(".settings-save");
    await expect(page.locator(".settings-overlay")).toBeHidden();

    await page.reload();
    await waitForApp(page);
    await expect(page.locator("html")).toHaveAttribute("data-tier", "advanced");
    await expect(page.locator("html")).toHaveAttribute("data-style", "ide");
    await expect(page.locator("html")).toHaveAttribute("data-scheme", "light");
    await page.click("#settings-btn");
    await expect(page.locator(".settings-pack", { hasText: "Automation" }).locator("input")).toBeChecked();
    await page.keyboard.press("Escape");
    await expect(page.locator(".settings-overlay")).toBeHidden();
    expect(errors).toEqual([]);
  } finally {
    await context.close();
  }
});

test("PART-SET expert: Expert modal controls keep identical close and Save persistence", async ({ browser }) => {
  const { context, page, errors } = await openTier(browser, "expert");
  try {
    await page.click("#settings-btn");
    await expect(page.locator(".settings-overlay")).toBeVisible();
    await expect(page.locator('[data-focus-key="pack-chain"]')).toBeDisabled();
    await page.locator('input[name="qos-appearance-scheme"][value="light"]').check();
    await page.click(".settings-save");
    await expect(page.locator(".settings-overlay")).toBeHidden();
    await page.reload();
    await waitForApp(page);
    await expect(page.locator("html")).toHaveAttribute("data-tier", "expert");
    await expect(page.locator("html")).toHaveAttribute("data-scheme", "light");
    await page.click("#settings-btn");
    await page.click(".settings-close");
    await expect(page.locator(".settings-overlay")).toBeHidden();
    expect(errors).toEqual([]);
  } finally {
    await context.close();
  }
});

test("SETTINGS room suggestion and account actions: Use it/Keep mine work at Simple and account buttons run commands", async ({ browser }) => {
  const a = await openTier(browser, "advanced");
  const b = await openTier(browser, "simple");
  try {
    await a.page.click(".welcome-action[data-welcome-action='new']");
    await a.page.fill("#room-name-input", "Suggested");
    await a.page.click(".room-name-ok");
    await a.page.click("#invite-btn");
    const link = await clipboardText(a.page);
    await b.context.close();
    const c = await browser.newContext({
      baseURL: ORIGIN,
      permissions: ["clipboard-read", "clipboard-write"],
    });
    // Open the Advanced user's invite (it carries tier=advanced) as a Simple browser.
    const page = await c.newPage();
    const errors = trackErrors(page);
    await page.goto(appUrl(new URL(link).hash));
    await waitForApp(page);
    await expect(page.locator("html")).toHaveAttribute("data-tier", "simple");
    await page.click("#settings-btn");
    await expect(page.locator(".settings-chip")).toContainText("suggests Advanced");
    await page.getByRole("button", { name: "Keep mine" }).click();
    await expect(page.locator(".settings-chip")).toHaveCount(0);
    await page.click(".settings-close");
    await page.click("#settings-btn");
    await page.getByRole("button", { name: "Use it" }).click();
    await expect(page.locator("html")).toHaveAttribute("data-tier", "advanced");
    await page.click(".settings-save");
    await expect(page.locator(".settings-overlay")).toBeHidden();
    await page.reload();
    await waitForApp(page);
    await expect(page.locator("html")).toHaveAttribute("data-tier", "advanced");
    await page.click("#settings-btn");
    await page.getByRole("button", { name: "What can I type?" }).click();
    await expect(page.locator(".settings-overlay")).toBeHidden();
    await expect(page.locator("#messages")).toContainText("/help");

    await page.click("#settings-btn");
    await page.getByRole("button", { name: "Save this identity" }).click();
    await expect(page.locator(".settings-overlay")).toBeHidden();
    await expect(page.locator(".qos-dialog-title")).toContainText("Set identity password");
    await page.getByRole("button", { name: "Cancel" }).click();
    await page.click("#settings-btn");
    await page.getByRole("button", { name: "Restore identity" }).click();
    await expect(page.locator(".settings-overlay")).toBeHidden();
    await expect(page.locator(".qos-dialog-title")).toContainText("Restore identity");
    await page.getByRole("button", { name: "Cancel" }).click();
    expect(errors).toEqual([]);
    await c.close();
  } finally {
    await a.context.close();
    await b.context.close().catch(() => {});
  }
});
