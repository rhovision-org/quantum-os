// Shared helpers for the real-browser UX stories.

import { expect } from "@playwright/test";

export const PORT = Number(process.env.QOS_UX_PORT ?? 4273);
export const SIGNAL_PORT = Number(process.env.QOS_UX_SIGNAL_PORT ?? 4577);
export const ORIGIN = `http://127.0.0.1:${PORT}`;
export const BASE = `${ORIGIN}/quantum-os/`;
export const SIGNAL = `ws://127.0.0.1:${SIGNAL_PORT}`;

/** URL that points the app at the test signaling relay via its boot hook. */
export function appUrl(hash = "") {
  const search = `?signal=${encodeURIComponent(SIGNAL)}`;
  return `${BASE}${search}${hash}`;
}

/** Collect real page/console failures; ignore expected WASM-fallback warnings. */
export function trackErrors(page) {
  const errors = [];
  page.on("pageerror", (err) => errors.push(`pageerror: ${err.message}`));
  page.on("console", (msg) => {
    if (msg.type() !== "error") return;
    const text = msg.text();
    if (text.includes("Failed to load resource") && text.includes("favicon")) return;
    errors.push(`console.error: ${text}`);
  });
  return errors;
}

/** Wait until app startup has completed and the room UI is rendered. */
export async function waitForApp(page) {
  await page.waitForFunction(() => {
    const el = document.querySelector("#messages");
    return !!el && (el.children.length > 0 || document.querySelector(".welcome"))
      && !!document.querySelector("#connect-btn");
  }, { timeout: 30_000 });
}

/** Open the built app in a fresh isolated context (a fresh user). */
export async function openUser(browser, { hash = "", storage = null } = {}) {
  const context = await browser.newContext({
    baseURL: `${ORIGIN}`,
    permissions: ["clipboard-read", "clipboard-write"],
  });
  if (storage) {
    await context.addInitScript((entries) => {
      for (const [key, value] of Object.entries(entries)) localStorage.setItem(key, value);
    }, storage);
  }
  const page = await context.newPage();
  const errors = trackErrors(page);
  await page.goto(appUrl(hash));
  await waitForApp(page);
  return { context, page, errors };
}

/** Set the Experience through Settings the way a user would. */
export async function setTier(page, tier) {
  await page.click("#settings-btn");
  await page.waitForSelector("#settings-panel", { state: "visible" });
  const label = tier[0].toUpperCase() + tier.slice(1);
  await page.getByRole("radio", { name: new RegExp(label, "i") }).check();
  await page.click(".settings-save");
  await page.waitForSelector(".settings-overlay", { state: "hidden" });
}

/** Read the copied invite text from the clipboard. */
export async function clipboardText(page) {
  return page.evaluate(() => navigator.clipboard.readText());
}

/** The active room's capability from this browser's persisted joined rooms. */
export async function roomCap(page) {
  return page.evaluate(() => {
    const ids = JSON.parse(localStorage.getItem("qos-joined-rooms") || "[]");
    const active = localStorage.getItem("qos-active-room");
    return (Array.isArray(ids) && (ids.includes(active) ? active : ids[0])) || "";
  });
}

/** Open a user at a specific Experience tier (storage seed for non-Simple). */
export async function openTier(browser, tier, opts = {}) {
  const storage = tier === "simple" ? (opts.storage ?? null) : { "qos-tier": tier, ...(opts.storage ?? {}) };
  return openUser(browser, { ...opts, storage });
}

/** Open a second user in the same room as `first` (via its capability). */
export async function openPeerInRoom(browser, firstPage, tier = "simple") {
  const cap = await roomCap(firstPage);
  const storage = tier === "simple" ? null : { "qos-tier": tier };
  return openUser(browser, { hash: `#room=${cap}`, storage });
}

/** Connect one page to the signaling relay (room may have no other peer yet). */
export async function connectSolo(page, name = "Solo") {
  await page.fill("#my-name", name);
  await page.click("#connect-btn");
  await expectEnabled(page, "#msg-input");
  await page.waitForFunction(() => (document.querySelector("#status-text")?.textContent ?? "").includes("connected"));
}

/** Fill names, connect both peers, and wait until each sees the other in the roster. */
export async function connectPair(a, b, nameA = "Alice", nameB = "Bob") {
  await a.fill("#my-name", nameA);
  await b.fill("#my-name", nameB);
  await a.click("#connect-btn");
  await b.click("#connect-btn");
  await expectEnabled(a, "#msg-input");
  await expectEnabled(b, "#msg-input");
  await expectText(a, "#peer-list", nameB);
  await expectText(b, "#peer-list", nameA);
}

async function expectEnabled(page, selector) {
  await page.waitForFunction((sel) => {
    const el = document.querySelector(sel);
    return !!el && !el.disabled;
  }, selector, { timeout: 20_000 });
}

async function expectText(page, selector, text) {
  await page.waitForFunction(({ sel, want }) => {
    const el = document.querySelector(sel);
    return !!el && (el.textContent || "").includes(want);
  }, { sel: selector, want: text }, { timeout: 20_000 });
}

/** Click a quick-action toolbar button by its visible label. */
export async function clickAction(page, label) {
  const btn = page.locator("#actions-row button").filter({ hasText: label }).first();
  await btn.click();
}

/** Create a poll through the visible Simple toolbar and return its card id. */
export async function createPollViaToolbar(page, question, options = "Pizza, Salad") {
  await clickAction(page, "Poll");
  await page.fill("#msg-input", question);
  await page.press("#msg-input", "Enter");
  await page.fill("#msg-input", options);
  await page.press("#msg-input", "Enter");
  const card = page.locator(".poll-card").last();
  await card.waitFor({ state: "visible", timeout: 15_000 });
  return card;
}
