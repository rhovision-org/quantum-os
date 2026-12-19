import { test, expect } from "@playwright/test";
import {
  openTier, openPeerInRoom, connectPair, connectSolo, createPollViaToolbar, clickAction, waitForApp,
} from "./helpers.mjs";

test("PART-DECIDE simple: Simple user creates, votes, closes and records a poll through visible controls", async ({ browser }) => {
  const a = await openTier(browser, "simple");
  const b = await openPeerInRoom(browser, a.page, "simple");
  try {
    await expect(a.page.locator("#actions-row")).toContainText("Poll");
    await expect(a.page.locator("#actions-row")).toContainText("Estimate");
    await expect(a.page.locator("#actions-row")).toContainText("Decision");
    await connectPair(a.page, b.page);

    await createPollViaToolbar(a.page, "Lunch?", "Pizza, Salad");
    await expect(b.page.locator(".poll-card")).toContainText("Lunch?");

    const aCard = a.page.locator(".poll-card").last();
    await aCard.locator(".poll-add-input").fill("Tacos");
    await aCard.locator("button", { hasText: "+ add" }).click();
    await expect(a.page.locator(".poll-card").last()).toContainText("Tacos");

    // Both peers vote; tallies sync and stay deterministic.
    const vote = async (page, option) => {
      await page.locator(".poll-card").last().locator(".poll-opt")
        .filter({ hasText: option }).locator("button").first().click();
    };
    await vote(a.page, "Pizza");
    await expect(a.page.locator(".poll-card").last()).toContainText("you voted: Pizza");
    await vote(b.page, "Pizza");
    await expect(b.page.locator(".poll-card").last()).toContainText("you voted: Pizza");
    await expect(a.page.locator(".poll-card").last().locator(".poll-opt")
      .filter({ hasText: "Pizza" }).locator(".poll-count")).toHaveText("2");

    // Creator closes; both see the result and the decision record.
    await a.page.locator(".poll-card").last().locator(".poll-close").click();
    await expect(a.page.locator(".poll-card").last()).toContainText("closed");
    await expect(b.page.locator(".poll-card").last()).toContainText("winner: Pizza");
    await a.page.locator(".poll-card").last().locator("button", { hasText: "Record this decision" }).click();
    await expect(a.page.locator("#lemma-list")).toContainText("Decision: Lunch?");
    await expect(b.page.locator("#lemma-list")).toContainText("Decision: Lunch?");

    await a.page.reload();
    await waitForApp(a.page);
    await expect(a.page.locator("#lemma-list")).toContainText("Decision: Lunch?");
    await expect(a.page.locator(".poll-card")).toContainText("Lunch?");
    expect(a.errors).toEqual([]);
    expect(b.errors).toEqual([]);
  } finally {
    await a.context.close();
    await b.context.close();
  }
});

test("PART-DECIDE advanced: Advanced user runs the poll/decision flow with extra surfaces present", async ({ browser }) => {
  const u = await openTier(browser, "advanced");
  try {
    await expect(u.page.locator("html")).toHaveAttribute("data-tier", "advanced");
    await connectSolo(u.page);
    await expect(u.page.locator("#actions-row button", { hasText: "Poll" })).toBeVisible();
    const card = await createPollViaToolbar(u.page, "Ship?", "Now, Later");
    await expect(card).toContainText("Ship?");
    await card.locator(".poll-opt").filter({ hasText: "Now" }).locator("button").first().click();
    await expect(u.page.locator(".poll-card").last()).toContainText("you voted: Now");
    await u.page.locator(".poll-card").last().locator(".poll-close").click();
    await u.page.locator(".poll-card").last().locator("button", { hasText: "Record this decision" }).click();
    await expect(u.page.locator("#lemma-list")).toContainText("Decision: Ship?");
    expect(u.errors).toEqual([]);
  } finally {
    await u.context.close();
  }
});

test("PART-DECIDE expert: Expert user keeps the same decision controls with substrate surfaces present", async ({ browser }) => {
  const u = await openTier(browser, "expert");
  try {
    await expect(u.page.locator("html")).toHaveAttribute("data-tier", "expert");
    await expect(u.page.locator("#room-process")).toBeVisible();
    await connectSolo(u.page);
    await expect(u.page.locator("#actions-row button", { hasText: "Decision" })).toBeVisible();
    await clickAction(u.page, "Decision");
    await u.page.fill("#msg-input", "We chose Tuesday");
    await u.page.press("#msg-input", "Enter");
    await expect(u.page.locator("#lemma-list")).toContainText("We chose Tuesday");
    expect(u.errors).toEqual([]);
  } finally {
    await u.context.close();
  }
});
