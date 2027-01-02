// delegate.spec.mjs — quantum-os#484: someone proposes a task or a decision for
// a person, somebody else agrees and it is theirs, and an objection stops it.
import { test, expect } from "@playwright/test";
import { openUser, openPeerInRoom, connectPair, connectSolo, clickAction } from "./helpers.mjs";

const run = async (page, line) => { await page.fill("#msg-input", line); await page.press("#msg-input", "Enter"); };
const card = (page, text) => page.locator(".delegation-card", { hasText: text }).last();
const press = (c, label) => c.getByRole("button", { name: label, exact: true }).click();

test("a task: proposed from the toolbar, agreed, objected to, resumed and finished", async ({ browser }) => {
  const a = await openUser(browser);
  let b, c;
  try {
    b = await openPeerInRoom(browser, a.page);
    await connectPair(a.page, b.page);
    await clickAction(a.page, "Delegate");
    for (const text of ["Bob", "book the hall"]) { await a.page.fill("#msg-input", text); await a.page.press("#msg-input", "Enter"); }
    const mine = card(a.page, "book the hall"), theirs = card(b.page, "book the hall");
    await expect(mine).toContainText("waiting for someone to agree");
    await expect(mine.getByRole("button", { name: "Agree" })).toHaveCount(0);
    await press(theirs, "I'll do it");
    await expect(mine).toContainText("under way");
    await expect(mine).not.toContainText("said yes yet");

    await mine.locator("input").fill("too dear");
    await press(mine, "Object");
    await expect(theirs).toContainText("stopped by an objection");
    await expect(theirs).toContainText("Alice objected: too dear");
    await expect(theirs.getByRole("button", { name: "Done" })).toHaveCount(0);
    await press(mine, "Withdraw my objection");
    await expect(theirs).toContainText("under way");
    await expect(b.page.locator("#handoff-list")).toContainText("Bob to book the hall");
    await theirs.locator("input").fill("paid, 2 May");
    await press(theirs, "Done");
    await expect(mine).toContainText("✓ paid, 2 May");
    await expect(a.page.locator("#handoff-count")).toHaveText("0");

    // Someone who joins after Bob has left still learns what happened.
    await run(a.page, "/delegate Alice to bring chairs");
    await press(card(b.page, "bring chairs"), "Agree");
    await expect(card(a.page, "bring chairs")).toContainText("under way");
    // Leave outright: a closed socket alone keeps its seat for a minute.
    await b.page.click("#connect-btn");
    await expect(b.page.locator("#status-text")).toHaveText(/not connected/i);
    await b.context.close(); b = null;
    await expect(a.page.locator("#peer-list")).not.toContainText("Bob", { timeout: 30_000 });
    c = await openPeerInRoom(browser, a.page);
    await connectSolo(c.page, "Cy");
    await expect(c.page.locator("#handoff-list")).toContainText("Alice to bring chairs");
    await c.page.locator("#handoff-list span").first().click();
    await expect(card(c.page, "bring chairs")).toContainText("agreed by Bob (passed on by others)");
    expect([...a.errors, ...c.errors]).toEqual([]);
  } finally { for (const u of [a, b, c]) await u?.context.close(); }
});

test("a decision: one person picks from the choices, and it can be recorded", async ({ browser }) => {
  const a = await openUser(browser);
  let b;
  try {
    b = await openPeerInRoom(browser, a.page);
    await connectPair(a.page, b.page);
    await run(a.page, "/delegate Bob decides the hall | Oak Room, Library");
    await press(card(b.page, "the hall"), "I'll do it");
    await press(card(b.page, "the hall"), "Library");
    const done = card(a.page, "the hall");
    await expect(done).toContainText("the hall: Library, decided by Bob for the room");
    await press(done, "✓ Record this decision");
    await expect(done).toContainText("✓ recorded as a decision");
    await expect(b.page.locator("#lemma-list")).toContainText("Library");

    // Handing back leaves it open; someone else offers, and a second makes it theirs.
    await run(a.page, "/delegate Bob to sweep up");
    await press(card(b.page, "sweep up"), "No thanks");
    await expect(card(a.page, "Bob to sweep up")).toContainText("open for someone else");
    await press(card(a.page, "Bob to sweep up"), "I'll do it");
    await press(card(b.page, "Alice to sweep up"), "Agree");
    await expect(card(a.page, "Alice to sweep up")).toContainText("under way");
    await expect(card(a.page, "Bob to sweep up")).toContainText("replaced by a newer one");
    await a.page.reload();
    await expect(a.page.locator("#handoff-list")).toContainText("Alice to sweep up");
    expect([...a.errors, ...b.errors]).toEqual([]);
  } finally { for (const u of [a, b]) await u?.context.close(); }
});

test("in a group, only members take part, and no one starts it alone", async ({ browser }) => {
  const a = await openUser(browser);
  let b;
  try {
    b = await openPeerInRoom(browser, a.page);
    await connectPair(a.page, b.page);
    await run(a.page, "/gov new Garden");
    await run(a.page, "/delegate in Garden: Bob to plant beans");
    await expect(a.page.locator("#messages")).toContainText("no one called “Bob” is in Garden");
    await run(a.page, "/delegate in Garden: me to plant beans --go");
    await expect(a.page.locator("#messages")).toContainText("someone else has to agree first");
    await run(a.page, "/delegate in Garden: me to plant beans");
    await expect(card(b.page, "plant beans")).toContainText("Garden");
    await expect(card(b.page, "plant beans").getByRole("button")).toHaveCount(0);
    await run(a.page, "/delegate me to bring tea --go");
    await expect(card(b.page, "bring tea")).toContainText("under way");
    expect([...a.errors, ...b.errors]).toEqual([]);
  } finally { for (const u of [a, b]) await u?.context.close(); }
});

test("a group that votes on each one: its yes assigns, and a vote settles an objection", async ({ browser }) => {
  const a = await openUser(browser);
  let b, c;
  const poll = (page, text) => page.locator(".poll-card", { hasText: `Go ahead: ${text}` }).last();
  const vote = async (page, text, answer) => poll(page, text).locator(".poll-opt", { hasText: answer }).getByRole("button").first().click();
  try {
    b = await openPeerInRoom(browser, a.page);
    await connectPair(a.page, b.page);
    await run(a.page, "/gov new Garden");
    await run(a.page, "/gov member invite Bob");
    await expect(b.page.locator("#messages")).toContainText("Garden");
    await run(b.page, "/gov show Garden");
    await run(b.page, "/gov member accept");
    await expect(a.page.locator(".gov-card").last()).toContainText("Bob");

    // An objection in a group that only needs a second, settled by a vote.
    await run(a.page, "/delegate in Garden: Bob to dig the pond");
    await press(card(b.page, "dig the pond"), "I'll do it");
    await press(card(a.page, "dig the pond"), "Object");
    await press(card(b.page, "dig the pond"), "Put it to a vote");
    await expect(card(a.page, "dig the pond")).toContainText("stopped by an objection; the group is voting on it");
    await vote(a.page, "Bob to dig the pond", "No");
    await expect(poll(b.page, "Bob to dig the pond").locator(".poll-opt", { hasText: "No" }).locator(".poll-count")).toHaveText("1");
    await poll(b.page, "Bob to dig the pond").getByRole("button", { name: /^close/ }).click();
    await expect(card(a.page, "dig the pond")).toContainText("the group voted no");

    await run(a.page, "/gov delegating vote");
    await expect(b.page.locator("#messages")).toContainText("the group votes before a task or decision is handed over");
    await run(a.page, "/delegate in Garden: Bob to plant beans --go");
    await expect(a.page.locator("#messages")).toContainText("this group votes on each one");
    await run(a.page, "/delegate in Garden: Bob to plant beans");
    const theirs = card(b.page, "plant beans");
    await expect(theirs).toContainText("waiting for the group's vote");
    await expect(theirs.getByRole("button", { name: "I'll do it" })).toHaveCount(0);
    await vote(b.page, "Bob to plant beans", "Yes");
    await expect(poll(a.page, "Bob to plant beans").locator(".poll-opt", { hasText: "Yes" }).locator(".poll-count")).toHaveText("1");
    await poll(a.page, "Bob to plant beans").getByRole("button", { name: /^close/ }).click();
    await expect(theirs).toContainText("under way");
    await expect(theirs).toContainText("the group voted yes");

    c = await openPeerInRoom(browser, a.page);
    await connectSolo(c.page, "Cy");
    await expect(c.page.locator("#handoff-list")).toContainText("● Bob to plant beans");
    // Bob finishes while a second vote runs; its no comes too late to undo that.
    await press(card(a.page, "plant beans"), "Vote again");
    await expect(theirs).toContainText("under way");
    await press(theirs, "Done");
    await expect(card(a.page, "plant beans")).toContainText("✓ done");
    await vote(b.page, "Bob to plant beans", "No");
    await expect(poll(a.page, "Bob to plant beans").locator(".poll-opt", { hasText: "No" }).locator(".poll-count")).toHaveText("1");
    await poll(a.page, "Bob to plant beans").getByRole("button", { name: /^close/ }).click();
    await expect(poll(b.page, "Bob to plant beans")).toContainText("Record this decision");
    for (const u of [a, b]) await expect(card(u.page, "plant beans")).toContainText("✓ done");
    await poll(a.page, "Bob to plant beans").getByRole("button", { name: "remove" }).click();
    await expect(a.page.locator("#messages")).toContainText("it stays as long as that does");
    expect([...a.errors, ...b.errors, ...c.errors]).toEqual([]);
  } finally { for (const u of [a, b, c]) await u?.context.close(); }
});

test("whoever was asked can pass it on, back to the person who asked or to someone else", async ({ browser }) => {
  const a = await openUser(browser);
  let b, c;
  try {
    b = await openPeerInRoom(browser, a.page);
    await connectPair(a.page, b.page);
    c = await openPeerInRoom(browser, a.page);
    await connectSolo(c.page, "Cy");
    await expect(b.page.locator("#peer-list")).toContainText("Cy");
    await expect(c.page.locator("#peer-list")).toContainText("Bob");

    await run(a.page, "/delegate Bob to book the hall");
    await press(card(b.page, "Bob to book the hall"), "Pass it on");
    await press(card(b.page, "Bob to book the hall"), "Cy");
    await expect(card(a.page, "Bob to book the hall")).toContainText("Bob asked Cy to take it on");
    await press(card(c.page, "Cy to book the hall"), "Pass it on");
    await press(card(c.page, "Cy to book the hall"), "Bob (asked you)");
    await press(card(b.page, "Bob to book the hall"), "I'll do it");
    // Three versions were proposed; one is left.
    for (const u of [a, b, c]) await expect(u.page.locator("#handoff-list li")).toHaveCount(1);
    await expect(a.page.locator("#handoff-list")).toContainText("● Bob to book the hall");
    await expect(card(a.page, "Cy to book the hall")).toContainText("replaced by a newer one");

    // Two versions of one item, both agreed: the first stands, and every card says so.
    await run(a.page, "/delegate Bob to bring tea");
    await press(card(b.page, "Bob to bring tea"), "Pass it on");
    await press(card(b.page, "Bob to bring tea"), "Cy");
    await press(card(b.page, "Bob to bring tea"), "Pass it on");
    await press(card(b.page, "Bob to bring tea"), "Alice (asked you)");
    await expect(card(c.page, "Alice to bring tea")).toBeVisible();
    await press(card(c.page, "Cy to bring tea"), "I'll do it");
    for (const u of [a, b, c]) await expect(card(u.page, "Alice to bring tea")).toContainText("another version of this stands");
    expect([...a.errors, ...b.errors, ...c.errors]).toEqual([]);
  } finally { for (const u of [a, b, c]) await u?.context.close(); }
});

test("a closed vote, a recorded decision and an open issue each offer to name someone", async ({ browser }) => {
  const a = await openUser(browser);
  let b;
  const box = a.page.locator("#msg-input");
  const name = async (who) => { await a.page.keyboard.type(who); await box.press("Enter"); };
  const poll = (text) => a.page.locator(".poll-card", { hasText: text }).last();
  const close = async (text, answer) => {
    await poll(text).locator(".poll-opt", { hasText: answer }).getByRole("button").first().click();
    await expect(poll(text)).toContainText(`you voted: ${answer}`);
    await poll(text).getByRole("button", { name: /^close/ }).click();
  };
  try {
    b = await openPeerInRoom(browser, a.page);
    await connectPair(a.page, b.page);
    await run(a.page, "/poll new Where do we meet? | Oak Room, Library");
    await expect(poll("Where do we meet?").getByRole("button", { name: "Who will do this?" })).toHaveCount(0);
    await close("Where do we meet?", "Library");
    await press(poll("Where do we meet?"), "Who will do this?");
    await expect(box).toHaveValue("/delegate  to carry out: Where do we meet? — Library");
    await name("Bob");
    await expect(card(b.page, "Bob to carry out: Where do we meet? — Library")).toBeVisible();

    await run(a.page, "/poll new Paint it? | Yes, No");
    await close("Paint it?", "No");
    await expect(poll("Paint it?")).toContainText("Record this decision");
    await expect(poll("Paint it?").getByRole("button", { name: "Who will do this?" })).toHaveCount(0);

    await run(a.page, "/decide We buy a kettle");
    await a.page.getByRole("button", { name: "Who will do this? We buy a kettle" }).click();
    await name("Alice");
    await expect(card(b.page, "Alice to carry out: We buy a kettle")).toBeVisible();

    await run(a.page, "/gov new Garden");
    await run(a.page, "/gov issue Which beans");
    await a.page.locator(".gov-card", { hasText: "Which beans" }).getByRole("button", { name: "Let someone decide" }).last().click();
    await expect(box).toHaveValue("/delegate in Garden:  decides Which beans");
    await name("me");
    await expect(card(a.page, "Alice decides Which beans")).toContainText("Garden");
    expect([...a.errors, ...b.errors]).toEqual([]);
  } finally { for (const u of [a, b]) await u?.context.close(); }
});

test("an item that waits says when it starts, stops on an objection, and starts by itself", async ({ browser }) => {
  test.setTimeout(120_000);   // the shortest wait there is, in real time
  const a = await openUser(browser);
  let b;
  try {
    b = await openPeerInRoom(browser, a.page);
    await connectPair(a.page, b.page);
    await run(a.page, "/delegate Bob to sell the van --wait 2h");
    const mine = card(a.page, "Bob to sell the van"), theirs = card(b.page, "Bob to sell the van");
    await expect(theirs).toContainText("once agreed, it waits 2 hours for objections");
    await press(theirs, "I'll do it");
    await expect(mine).toContainText(/agreed — starts .* unless someone objects/);
    await expect(theirs.getByRole("button", { name: "Done" })).toHaveCount(0);
    await press(mine, "Object");
    await expect(theirs).toContainText("stopped by an objection");
    await press(mine, "Withdraw my objection");
    await expect(theirs).toContainText("agreed — starts");
    // Passing it on keeps the wait.
    await press(theirs, "Pass it on");
    await press(theirs, "Alice (asked you)");
    await expect(card(a.page, "Alice to sell the van")).toContainText("waits 2 hours");

    await run(a.page, "/gov new Garden");
    await run(a.page, "/gov delegating wait 2h");
    await expect(a.page.locator("#messages")).toContainText("then 2 hours without an objection");
    await run(a.page, "/delegate in Garden: me to dig --wait 1h");
    await expect(a.page.locator("#messages")).toContainText("give at least that long");

    // The time passes while nobody touches anything.
    await run(a.page, "/delegate Bob to wash up --wait 1m");
    await press(card(b.page, "wash up"), "I'll do it");
    await expect(card(a.page, "wash up")).toContainText("agreed — starts");
    await expect(card(a.page, "wash up")).toContainText("under way", { timeout: 75_000 });
    await press(card(b.page, "wash up"), "Done");
    await expect(card(a.page, "wash up")).toContainText("✓ done");
    expect([...a.errors, ...b.errors]).toEqual([]);
  } finally { for (const u of [a, b]) await u?.context.close(); }
});
