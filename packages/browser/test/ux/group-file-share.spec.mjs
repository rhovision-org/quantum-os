// group-file-share.spec.mjs — quantum-os#103/#107: sharing files privately with
// a group is one private share per member. Leaving the group ends only that
// member's access; a later member is pointed out and added by the owner.
import { test, expect } from "@playwright/test";
import { openUser, openPeerInRoom, connectSolo } from "./helpers.mjs";

const run = async (page, line) => { await page.fill("#msg-input", line); await page.press("#msg-input", "Enter"); };
const said = (page, text) => expect(page.locator("#messages")).toContainText(text, { timeout: 20_000 });
const member = (page, n) => expect.poll(async () => page.evaluate(() => {
  const raw = JSON.parse(localStorage.getItem(Object.keys(localStorage).find((x) => x.startsWith("qos-groups-"))) ?? "{}");
  return Object.keys(Object.values(raw.data ?? raw)[0]?.members ?? {}).length;
}), { timeout: 20_000 }).toBe(n);
const invites = async (page) => [...new Set((await page.locator("#messages").innerText()).match(/\/file proxy get \S+ proxy:[0-9a-f]{64}/g) ?? [])];
const text = async (download) => {
  const chunks = [];
  for await (const c of await download.createReadStream()) chunks.push(c);
  return Buffer.concat(chunks).toString();
};

async function join(owner, page, name, count) {
  await run(owner, `/gov member invite ${name}`);
  await said(page, "Team");
  await expect(async () => {
    await run(page, "/gov member accept");
    await member(page, count);
  }).toPass({ timeout: 20_000 });
  await member(owner, count);
}

test("group file share: each member gets their own access, and leaving ends only theirs", async ({ browser }) => {
  test.setTimeout(120_000);
  const a = await openUser(browser);
  const b = await openPeerInRoom(browser, a.page), c = await openPeerInRoom(browser, a.page), d = await openPeerInRoom(browser, a.page);
  const asked = [];
  a.page.on("dialog", (dialog) => { asked.push(dialog.message()); void dialog.accept(); });
  try {
    await connectSolo(a.page, "Alice");
    await connectSolo(b.page, "Bob");
    await connectSolo(c.page, "Cara");
    await connectSolo(d.page, "Dee");
    for (const n of ["Bob", "Cara", "Dee"]) await expect(a.page.locator("#peer-list")).toContainText(n);
    await run(a.page, "/gov new Team");
    await join(a.page, b.page, "Bob", 2);
    await join(a.page, c.page, "Cara", 3);

    const chooser = a.page.waitForEvent("filechooser");
    await run(a.page, "/file proxy share Team");
    await (await chooser).setFiles({ name: "plan.txt", mimeType: "text/plain", buffer: Buffer.from("the plan") });
    await said(a.page, "Shared privately with 2 member(s)");
    expect(asked[0]).toContain("Bob");
    expect(asked[0]).toContain("Cara");
    for (const p of [b.page, c.page]) await expect.poll(async () => (await invites(p)).length, { timeout: 20_000 }).toBe(1);
    const [getB] = await invites(b.page), [getC] = await invites(c.page);
    expect(getB).not.toBe(getC);
    expect(await invites(d.page)).toEqual([]);

    for (const [p, line] of [[b.page, getB], [c.page, getC]]) {
      const got = p.waitForEvent("download");
      await run(p, line);
      expect(await text(await got)).toBe("the plan");
    }
    // Somebody else's invitation is no use to them.
    await run(c.page, getB);
    await said(c.page, "private fetch: forbidden");

    await run(b.page, "/gov member leave");
    await said(a.page, "Bob is no longer in “Team”");
    await run(b.page, getB);
    await said(b.page, "private fetch: revoked");
    const again = c.page.waitForEvent("download");
    await run(c.page, getC);
    expect(await text(await again)).toBe("the plan");

    // A newcomer gets nothing by joining; the owner is told how to add them.
    await join(a.page, d.page, "Dee", 3);
    await said(a.page, "now lists Dee");
    expect(await invites(d.page)).toEqual([]);
    const [add] = (await a.page.locator("#messages").innerText()).match(/\/file proxy add \S+ proxy:[0-9a-f]{64}/);
    await run(a.page, add);
    await expect.poll(async () => (await invites(d.page)).length, { timeout: 20_000 }).toBe(1);
    const late = d.page.waitForEvent("download");
    await run(d.page, (await invites(d.page))[0]);
    expect(await text(await late)).toBe("the plan");

    await run(a.page, "/file proxy unshare Team");
    await said(a.page, "Ended 2 private share(s)");
    for (const u of [a, b, c, d]) expect(u.errors).toEqual([]);
  } finally {
    for (const u of [a, b, c, d]) await u.context.close();
  }
});
