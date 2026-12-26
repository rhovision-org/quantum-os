import assert from "node:assert/strict";
import { chromium } from "@playwright/test";
import { previewHtml, previewData } from "../../../scripts/cooperative-closure-preview.mjs";

const expected = previewData();
const browser = await chromium.launch({ headless: true, chromiumSandbox: true });
try {
  const context = await browser.newContext({ offline: true, javaScriptEnabled: false, serviceWorkers: "block" });
  const requests = [];
  context.on("request", r => requests.push(r.url()));
  await context.route("**/*", route => route.abort());
  const page = await context.newPage();
  await page.setContent(previewHtml(), { waitUntil: "load" });
  assert.equal(await page.locator("article").count(), 12);
  assert.equal(await page.locator("article li").count(), 48);
  assert.equal(await page.locator("details pre").count(), 12);
  for (const [i, row] of expected.examples.entries()) {
    const article = page.locator("article").nth(i);
    assert.equal(await article.locator("h2").textContent(), row.label);
    assert.equal(await article.locator("strong").textContent(), "Lifecycle: " + row.state.state);
    assert.equal(await article.locator("li").count(), 4);
    for (const [j, badge] of row.badges.entries()) {
      const li = article.locator("li").nth(j);
      assert.equal(await li.locator("b").textContent(), badge.kind);
      assert.equal((await li.textContent()).includes("not established"), !badge.established);
    }
    await article.locator("summary").click();
    assert.equal(await article.locator("details").getAttribute("open"), "");
    assert.deepEqual(JSON.parse(await article.locator("pre").textContent()), { certificate: row.certificate, state: row.state });
    assert.ok((await article.textContent()).includes("QLF-derived: unavailable (CC4 open)"));
  }
  for (const marker of ["No real observations, actions", "No E-arm result", "not evaluated; mock harness only", "Undetermined within a budget does not mean impossible"]) {
    assert.ok((await page.locator("body").textContent()).includes(marker), marker);
  }
  assert.equal(await page.locator("script, iframe, form, input, button, a, [src], [href], [action]").count(), 0);
  assert.deepEqual(requests, []);
  await context.close();
  console.log("PASS actual sandboxed Chromium: 12 lifecycle examples, 48 independent indicators, 12 matching structured receipts; all offline, zero external requests");
} finally {
  await browser.close();
}
