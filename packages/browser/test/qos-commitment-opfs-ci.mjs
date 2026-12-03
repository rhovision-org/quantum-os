import assert from "node:assert/strict";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";

assert.equal(process.env.GITHUB_ACTIONS, "true", "uses an isolated CI browser profile");
const { chromium } = await import(pathToFileURL(process.env.QOS_PLAYWRIGHT_MODULE).href);
const profile = await mkdtemp(join(tmpdir(), "qos-commitment-"));
const room = "cap:room:03010563656127610341634101250325";
const url = "https://127.0.0.1:5173/quantum-os/?signal=" +
  encodeURIComponent("wss://127.0.0.1:5173/signal") + "#room=" + room;
const proposal = "Drive a neighbor to their Thursday appointment";
const region = page => page.getByRole("region", { name: "My commitment on this device" });
const confirm = page => region(page).getByRole("button", { name: "Confirm my commitment", exact: true });
let context;

async function start() {
  context = await chromium.launchPersistentContext(profile, {
    headless: true, ignoreHTTPSErrors: true, args: ["--no-sandbox", "--disable-dev-shm-usage"],
  });
  const page = await context.newPage();
  await page.goto(url);
  await page.waitForFunction(() => document.querySelector("#my-id")?.textContent.startsWith("cap:peer:"));
  if (!await page.locator("#status-dot").evaluate(dot => dot.classList.contains("connected"))) {
    await page.locator("#connect-btn").click();
  }
  await page.waitForFunction(() => document.querySelector("#status-dot")?.classList.contains("connected"));
  return page;
}

async function command(page, value) {
  await page.locator("#msg-input").fill(value);
  await page.locator("#send-btn").click();
}

async function receipts(page) {
  return page.evaluate(async () => {
    const db = await new Promise((resolve, reject) => {
      const open = indexedDB.open("qos-personal-commitments", 1);
      open.onsuccess = () => resolve(open.result);
      open.onerror = () => reject(open.error);
    });
    try {
      return await new Promise((resolve, reject) => {
        const read = db.transaction("receipts").objectStore("receipts").getAll();
        read.onsuccess = () => resolve(read.result);
        read.onerror = () => reject(read.error);
      });
    } finally { db.close(); }
  });
}

try {
  let page = await start();
  await command(page, "/gov new Sweetwater recovery test");
  await page.getByText(/created group .*Sweetwater recovery test/).first().waitFor();
  await command(page, "/gov issue " + proposal);
  await confirm(page).waitFor();
  assert.deepEqual(await receipts(page), []);
  await context.close(); // Flush setup only. The commitment does not exist yet.

  page = await start();
  await confirm(page).waitFor();
  // Hold acknowledgment only after the actual durable transaction completes.
  // The storage engine, application click handler and writes all run normally.
  await page.evaluate(() => {
    const transaction = IDBDatabase.prototype.transaction;
    IDBDatabase.prototype.transaction = function (...args) {
      const tx = transaction.apply(this, args);
      if (this.name === "qos-personal-commitments" && tx.mode === "readwrite") {
        tx.addEventListener("complete", event => {
          event.stopImmediatePropagation();
          console.info("commitment persisted; receipt delivery held");
        }, { capture: true, once: true });
      }
      return tx;
    };
  });
  const durable = page.waitForEvent("console", {
    predicate: msg => msg.text() === "commitment persisted; receipt delivery held",
  });
  await confirm(page).click();
  await durable;
  const [before, ...others] = await receipts(page);
  assert.deepEqual(others, []);
  assert.equal(before.proposal, proposal);
  assert.equal(before.scope[0], room);
  assert.equal(before.status, "committed");
  assert.ok(before.id);
  assert.ok(!(await region(page).innerText()).includes(before.id), "receipt has not reached the UI");

  const cdp = await context.newCDPSession(page);
  const closed = context.waitForEvent("close", { timeout: 20000 });
  await Promise.all([closed, cdp.send("Browser.crash").catch(() => {})]);

  page = await start();
  await region(page).getByText("My commitment on this device: committed · receipt " + before.id).waitFor();
  // Observe the completion of the retry itself before reading storage.
  const retryDone = page.evaluate(() => new Promise(resolve => {
    const node = document.querySelector('[aria-label="My commitment on this device"] [role="status"]');
    const observer = new MutationObserver(() => { observer.disconnect(); resolve(node.textContent); });
    observer.observe(node, { childList: true });
  }));
  await confirm(page).click();
  assert.ok((await retryDone).endsWith(before.id));
  assert.deepEqual(await receipts(page), [before], "retry preserved the only row, owner, ID, state and timestamps");

  await region(page).getByRole("button", { name: "Mark my work fulfilled" }).click();
  await region(page).getByText("My commitment on this device: fulfilled · receipt " + before.id).waitFor();
  const [after] = await receipts(page);
  assert.equal(after.id, before.id);
  assert.equal(after.status, "fulfilled");
  assert.equal(after.committedAt, before.committedAt);
  assert.ok(after.resolvedAt >= before.committedAt);

  await writeFile("qos386-opfs-evidence.json", JSON.stringify({
    schema: "qos.commitment.browser-witness/1", commit: process.env.GITHUB_SHA,
    run_id: process.env.GITHUB_RUN_ID, verdict: "PASS", browser_fault: "Browser.crash",
    unchanged_receipt_on_retry: true, rows_after_retry: 1, status_after_retry: "committed",
    explicit_fulfillment: true, scope: "one browser profile and a personal receipt for a group proposal",
  }, null, 2) + "\n");
} finally {
  await context?.close().catch(() => {});
  await rm(profile, { recursive: true, force: true });
}
