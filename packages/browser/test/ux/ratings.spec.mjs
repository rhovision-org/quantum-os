// ratings.spec.mjs — quantum-os#484: rate a person from where you see them, at
// Simple, with no command typed. Private until published; there after reload.
import { test, expect } from "@playwright/test";
import { openUser, openPeerInRoom, connectPair } from "./helpers.mjs";

const heard = (page) => page.evaluate(() => JSON.parse(localStorage.getItem("qos-heard-ratings") ?? "[]"));

test("ratings: rate a person privately with the ☆, then publish it under your name", async ({ browser }) => {
  const a = await openUser(browser);
  const b = await openPeerInRoom(browser, a.page);
  try {
    await connectPair(a.page, b.page, "Alice", "Bob");
    const star = a.page.locator("#peer-list li", { hasText: "Bob" }).locator('[data-rate="true"]');
    await expect(star).toBeEnabled({ timeout: 20_000 });
    await expect(star).toHaveText("☆");
    await star.click();
    const dialog = a.page.locator('[data-rate-dialog="true"]');
    await expect(dialog).toContainText("not rated yet");
    await dialog.getByRole("button", { name: "★★★★", exact: true }).click();
    await expect(dialog).toContainText("4, your own rating");
    await dialog.getByRole("button", { name: "Done" }).click();
    await expect(star).toHaveText("★4");

    // Private: Bob's browser received nothing.
    await b.page.waitForTimeout(1500);
    expect(await heard(b.page)).toEqual([]);

    // Publish, from the same dialog: Bob now holds it, under Alice's identity.
    await star.click();
    await dialog.getByLabel("Publish to this room under my name").check();
    await expect.poll(async () => (await heard(b.page)).map((r) => [r.raterLabel, r.value, r.kind])).toEqual([["Alice", 4, "person"]]);
    await dialog.getByRole("button", { name: "Done" }).click();

    // Still there after a reload.
    await a.page.reload();
    const stored = await a.page.evaluate(() => Object.keys(localStorage).filter((k) => k.startsWith("qos-ratings:"))
      .map((k) => JSON.parse(localStorage.getItem(k))).flat().map((r) => [r.label, r.value]));
    expect(stored).toEqual([["Bob", 4]]);
    expect(a.errors).toEqual([]);
  } finally {
    await a.context.close(); await b.context.close();
  }
});
