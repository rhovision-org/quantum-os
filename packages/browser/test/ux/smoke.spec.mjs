import { test, expect } from "@playwright/test";
import { openUser } from "./helpers.mjs";

test("smoke: app boots in Simple mode with a room and visible invite button", async ({ browser }) => {
  const { context, page, errors } = await openUser(browser);
  try {
    await expect(page.locator("html")).toHaveAttribute("data-tier", "simple");
    await expect(page.locator("#invite-btn")).toBeVisible();
    await expect(page.locator("#settings-btn")).toBeVisible();
    await expect(page.locator(".welcome")).toBeVisible();
    expect(errors).toEqual([]);
  } finally {
    await context.close();
  }
});
