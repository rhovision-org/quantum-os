// vote-rule.spec.mjs — quantum-os#484: a group can let only a vote change how
// its votes count. Once it does, the admin's own /gov weights opens a vote
// instead, and the closed vote's winner becomes the rule.
import { test, expect } from "@playwright/test";
import { openUser, connectSolo } from "./helpers.mjs";

const run = async (page, line) => { await page.fill("#msg-input", line); await page.press("#msg-input", "Enter"); };
const group = (page) => page.evaluate(() => {
  const k = Object.keys(localStorage).find((x) => x.startsWith("qos-groups-"));
  const raw = JSON.parse(localStorage.getItem(k) ?? "{}");
  return Object.values(raw.data ?? raw)[0] ?? null;
});

test("vote rule: once a group says so, only a group vote changes how votes count", async ({ browser }) => {
  const a = await openUser(browser);
  try {
    await connectSolo(a.page, "Alice");
    await run(a.page, "/gov new Garden");
    await expect.poll(async () => (await group(a.page))?.voteWeights?.rule).toBe("equal");

    await run(a.page, "/gov weights by vote");
    await expect.poll(async () => (await group(a.page))?.ruleChange?.mode).toBe("vote");

    // The admin can no longer change it alone: this opens a vote instead.
    await run(a.page, "/gov weights trust");
    await expect.poll(async () => (await group(a.page))?.issues?.filter((i) => i.rule === "weights").length).toBe(1);
    expect((await group(a.page)).voteWeights.rule).toBe("equal");

    const pollId = (await group(a.page)).issues.find((i) => i.rule === "weights").pollId;
    await run(a.page, `/poll vote ${pollId} Weighted by trust`);
    await run(a.page, `/poll close ${pollId}`);
    await expect.poll(async () => (await group(a.page))?.voteWeights?.rule).toBe("trust");
    const g = await group(a.page);
    expect(g.voteWeights.byIssue).toBe(g.issues.find((i) => i.rule === "weights").id);
    expect(a.errors).toEqual([]);
  } finally {
    await a.context.close();
  }
});

test("group rating: ask the group to rate a claim; it is the group's only once the vote closes", async ({ browser }) => {
  const a = await openUser(browser);
  try {
    await connectSolo(a.page, "Alice");
    await run(a.page, "/gov new Garden");
    await run(a.page, "/lemma Water is @wet");
    await run(a.page, "/gov rate @wet");
    await expect.poll(async () => (await group(a.page))?.issues?.filter((i) => i.subject?.label === "@wet").length).toBe(1);
    const issue = (await group(a.page)).issues.find((i) => i.subject?.label === "@wet");
    expect(issue.ratingMethod).toBe("rms");
    await run(a.page, `/poll vote ${issue.pollId} 4 stars`);
    const card = a.page.locator(".gov-card").last();
    await expect(card).toContainText("not the group's until it closes");
    await run(a.page, `/poll close ${issue.pollId}`);
    await expect(a.page.locator(".gov-card").last()).toContainText("the group rated it 4 of 5 (root mean square of 1 vote, all 4");
    // the asker can pick another method; it is recorded on the question
    await run(a.page, "/lemma Fire is @hot");
    await run(a.page, "/gov rate @hot median");
    await expect.poll(async () => (await group(a.page))?.issues?.find((i) => i.subject?.label === "@hot")?.ratingMethod).toBe("median");
    expect(a.errors).toEqual([]);
  } finally {
    await a.context.close();
  }
});

test("blind poll: counts stay hidden until you vote", async ({ browser }) => {
  const a = await openUser(browser);
  try {
    await connectSolo(a.page, "Alice");
    await run(a.page, "/poll new Lunch? | Park, Beach blind");
    const card = a.page.locator(".poll-card").last();
    await expect(card).toContainText("counts hidden until you vote");
    await expect(card.locator(".poll-count").first()).toHaveText("?");
    await card.locator(".poll-opt button").first().click();
    await expect(card).toContainText("counts shown: you voted");
    await expect(card.locator(".poll-count")).toHaveText(["1", "0"]);
    expect(a.errors).toEqual([]);
  } finally {
    await a.context.close();
  }
});

test("openness: a closed group's question is asked under that setting, and says so on the card", async ({ browser }) => {
  const a = await openUser(browser);
  try {
    await connectSolo(a.page, "Alice");
    await run(a.page, "/gov new Garden");
    await run(a.page, "/gov openness closed partly");
    await expect.poll(async () => (await group(a.page))?.openness?.whileDeciding).toBe("closed");
    await run(a.page, "/gov vote Paint the shed? | yes, no");
    await expect.poll(async () => (await group(a.page))?.issues?.[0]?.openness?.onceDecided).toBe("partly");
    await expect(a.page.locator(".poll-card").last()).toContainText("non-members see nothing");
    // the member still sees the counts
    await a.page.locator(".poll-card").last().locator(".poll-opt button").first().click();
    await expect(a.page.locator(".poll-card").last().locator(".poll-count")).toHaveText(["1", "0"]);
    expect(a.errors).toEqual([]);
  } finally {
    await a.context.close();
  }
});

test("connect two groups and release a decision, with a preview first", async ({ browser }) => {
  const a = await openUser(browser);
  const groups = () => a.page.evaluate(() => {
    const k = Object.keys(localStorage).find((x) => x.startsWith("qos-groups-"));
    const raw = JSON.parse(localStorage.getItem(k) ?? "{}");
    return Object.values(raw.data ?? raw);
  });
  try {
    await connectSolo(a.page, "Alice");
    await run(a.page, "/gov new Elm");
    await run(a.page, "/gov new Oak");
    await run(a.page, "/gov connect Elm");                // Oak offers
    await run(a.page, "/gov show Elm");
    await run(a.page, "/gov connect Oak");                // Elm agrees
    await expect(a.page.locator("#messages")).toContainText("Elm and Oak are connected");
    await run(a.page, "/gov vote Plant a tree? | yes, no");
    const elm = (await groups()).find((g) => g.name === "Elm");
    const pollId = elm.issues[0].pollId;
    await run(a.page, `/poll vote ${pollId} yes`);
    await run(a.page, `/poll close ${pollId}`);
    await run(a.page, "/gov release Plant to Oak");
    await expect(a.page.locator("#messages")).toContainText("Preview — releasing");
    expect((await groups()).find((g) => g.name === "Oak").received ?? []).toEqual([]);
    await run(a.page, "/gov release Plant to Oak confirm");
    await expect.poll(async () => (await groups()).find((g) => g.name === "Oak").received?.[0]?.winners).toEqual(["yes"]);
    expect((await groups()).find((g) => g.name === "Oak").received[0].record).toBeTruthy();
    expect(a.errors).toEqual([]);
  } finally {
    await a.context.close();
  }
});

test("a vote delegated to a connected group comes back as one linked ballot", async ({ browser }) => {
  const a = await openUser(browser);
  const groups = () => a.page.evaluate(() => {
    const k = Object.keys(localStorage).find((x) => x.startsWith("qos-groups-"));
    const raw = JSON.parse(localStorage.getItem(k) ?? "{}");
    return Object.values(raw.data ?? raw);
  });
  const polls = () => a.page.evaluate(() => {
    const k = Object.keys(localStorage).find((x) => x.startsWith("qos-polls-"));
    const raw = JSON.parse(localStorage.getItem(k) ?? "{}");
    return Object.values(raw.data?.polls ?? raw.polls ?? raw.data ?? raw);
  });
  try {
    await connectSolo(a.page, "Alice");
    await run(a.page, "/gov new Elm");
    await run(a.page, "/gov new Oak");
    await run(a.page, "/gov connect Elm");
    await run(a.page, "/gov delegate Elm");                // off by default
    await expect(a.page.locator("#messages")).toContainText("doesn't count votes delegated outside");
    await run(a.page, "/gov outside on");
    await run(a.page, "/gov show Elm");
    await run(a.page, "/gov connect Oak");
    await run(a.page, "/gov show Oak");
    await run(a.page, "/gov delegate Elm for 7 days");
    await run(a.page, "/gov vote Paint the door? | red, blue");
    await run(a.page, "/gov ask Paint to Elm");
    await expect(a.page.locator("#messages")).toContainText("asked Elm to decide");
    await run(a.page, "/gov show Elm");
    await run(a.page, "/gov answer Paint");
    const elm = (await groups()).find((g) => g.name === "Elm");
    const elmPoll = elm.issues.find((i) => i.askedBy).pollId;
    await run(a.page, `/poll vote ${elmPoll} blue`);
    await run(a.page, `/poll close ${elmPoll}`);
    await run(a.page, "/gov release Paint to Oak confirm");
    const oak = (await groups()).find((g) => g.name === "Oak");
    expect(oak.received[0].forIssue).toBe(oak.issues[0].id);
    await run(a.page, `/poll close ${oak.issues[0].pollId}`);
    await expect.poll(async () => {
      const p = (await polls()).find((x) => x.id === oak.issues[0].pollId);
      return p && [p.status, p.countedBy, Object.keys(p.ballots), p.groupWeights[`group:${elm.id}`]];
    }).toEqual(["closed", "delegated", [`group:${elm.id}`], 2]);   // Elm's own 1 + Alice's delegated 1
    expect(a.errors).toEqual([]);
  } finally {
    await a.context.close();
  }
});
