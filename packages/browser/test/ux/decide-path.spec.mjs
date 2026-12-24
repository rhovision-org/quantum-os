import { test, expect } from "@playwright/test";
import { openTier, openPeerInRoom, connectPair, clickAction } from "./helpers.mjs";

// The guided Decide-together path (#420 A2), by clicking only: sealed ideas,
// a vote on them, the winner checked for objections, then recorded.
test("PART-DECIDE path: ideas → vote → objections, each card naming its step", async ({ browser }) => {
  const a = await openTier(browser, "simple");
  const b = await openPeerInRoom(browser, a.page, "simple");
  for (const p of [a.page, b.page]) p.on("dialog", d => d.dismiss());
  try {
    await connectPair(a.page, b.page);
    await clickAction(a.page, "Decide together");
    await a.page.fill("#msg-input", "Where is the retreat?");
    await a.page.press("#msg-input", "Enter");
    // Second prompt: hide who wrote each idea? Blank skips it (an ordinary round).
    await a.page.press("#msg-input", "Enter");

    const card = page => page.locator(".decide-card").filter({ hasText: "Where is the retreat?" }).last();
    await expect(card(a.page)).toContainText("Step 1 of 4 · Ideas");
    await expect(card(b.page)).toContainText("Step 1 of 4 · Ideas");

    const seal = async (page, idea) => {
      await card(page).locator(".decide-input").fill(idea);
      await card(page).locator("button", { hasText: "seal" }).click();
      await expect(card(page)).toContainText("Your idea is sealed");
    };
    await seal(a.page, "Lake");
    await seal(b.page, "Coast");
    await expect(card(a.page)).toContainText("2 sealed");

    await card(a.page).locator("button", { hasText: "start the reveal" }).click();
    await card(a.page).locator("button", { hasText: "reveal my idea" }).click();
    await card(b.page).locator("button", { hasText: "reveal my idea" }).click();
    await expect(card(a.page)).toContainText("2 revealed");
    await card(a.page).locator("button", { hasText: "finish the reveal" }).click();
    await expect(card(a.page)).toContainText("Step 1 of 4 · Ideas ✓");
    await card(a.page).locator("button", { hasText: "vote on these ideas" }).click();

    const poll = page => page.locator(".poll-card").filter({ hasText: "Where is the retreat?" }).last();
    await expect(poll(a.page)).toContainText("Step 2 of 4 · Vote — next: objections");
    await expect(poll(b.page)).toContainText("Step 2 of 4 · Vote");
    const vote = async (page, option) => poll(page).locator(".poll-opt").filter({ hasText: option }).locator("button").first().click();
    await vote(a.page, "Coast");
    await vote(b.page, "Coast");
    await expect(poll(a.page).locator(".poll-opt").filter({ hasText: "Coast" }).locator(".poll-count")).toHaveText("2");
    await poll(a.page).locator(".poll-close").click();
    await expect(poll(a.page)).toContainText("Step 2 of 4 · Vote ✓");

    await poll(a.page).locator("button", { hasText: "check the winner for objections" }).click();
    await expect(poll(a.page)).toContainText("objection round started");
    await expect(poll(b.page)).toContainText("objection round started");
    // The record now comes from the proposal card, not the vote.
    await expect(poll(a.page).locator("button", { hasText: "Record this decision" })).toHaveCount(0);

    const proposal = page => page.locator(".decide-card").filter({ hasText: "Proposal: Coast" }).last();
    await expect(proposal(a.page)).toContainText("Step 3 of 4 · Objections");
    await expect(proposal(b.page)).toContainText("Step 3 of 4 · Objections");
    await proposal(b.page).locator(".decide-input").fill("Too far for Dana");
    await proposal(b.page).locator("button", { hasText: "object" }).click();
    await expect(proposal(a.page)).toContainText("Objection: Too far for Dana");

    expect(a.errors).toEqual([]);
    expect(b.errors).toEqual([]);
  } finally {
    await a.context.close();
    await b.context.close();
  }
});
