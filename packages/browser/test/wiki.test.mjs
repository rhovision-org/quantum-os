// wiki.test.mjs — Federated Wiki pages as room state (quantum-os#358, Gate 1).
//
//   node packages/browser/test/wiki.test.mjs
//
// The fixtures in test/data/fedwiki/ are unmodified pages from fedWiki's own
// default data (github.com/fedwiki/wiki-server, default-data/pages, MIT), so
// the round-trip and replay checks run against what a real wiki serves.

import { build } from "esbuild";
import { readFileSync, readdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, "..");
const bundle = await build({
  stdin: { contents: `export * from "./src/wiki.ts";`, resolveDir: root, loader: "ts", sourcefile: "wiki-test-entry.ts" },
  bundle: true, format: "esm", platform: "node", write: false,
});
const m = await import("data:text/javascript;base64," + Buffer.from(bundle.outputFiles[0].text).toString("base64"));

let pass = 0, fail = 0;
const ok = (label, cond, detail = "") => {
  if (cond) { pass++; console.log(`  ok   ${label}`); }
  else { fail++; console.log(`  FAIL ${label}${detail ? `  (${detail})` : ""}`); }
};
const eq = (a, b) => JSON.stringify(a) === JSON.stringify(b);

// Deterministic ids for the edit tests.
let counter = 0;
const rand = (n) => { const b = new Uint8Array(n); b[n - 1] = ++counter; return b; };
const opts = (date) => ({ date, rand });

// --- Lossless round trip on real fedWiki pages -----------------------------
const dataDir = join(here, "data", "fedwiki");
for (const f of readdirSync(dataDir).filter((f) => f.endsWith(".json"))) {
  const text = readFileSync(join(dataDir, f), "utf8");
  const original = JSON.parse(text);
  const p = m.parsePage(text);
  ok(`${f}: parses`, p.ok, p.ok ? "" : p.error);
  if (!p.ok) continue;
  ok(`${f}: round-trips deep-equal`, eq(JSON.parse(m.serializePage(p.page)), original));
  ok(`${f}: every item id kept`, eq(p.page.story.map((i) => i.id), original.story.map((i) => i.id)));
  ok(`${f}: every journal entry kept`, p.page.journal.length === original.journal.length && eq(p.page.journal, original.journal));
  ok(`${f}: reserializes byte-identical after a second pass`,
     m.serializePage(m.parsePage(m.serializePage(p.page)).page) === m.serializePage(p.page));
  const replay = m.replayJournal(p.page.journal);
  ok(`${f}: journal replay rebuilds the story's ids (upstream semantics)`,
     eq(replay.story.map((i) => i.id), original.story.map((i) => i.id)),
     `${replay.story.map((i) => i.id).join(",")} vs ${original.story.map((i) => i.id).join(",")}`);
  // An edit appended in the room still replays, so the page stays a page.
  const last = p.page.story[p.page.story.length - 1];
  const edited = m.editItem(p.page, last.id, "changed in a room", opts(2e12));
  ok(`${f}: an edit appends one journal action`, edited.journal.length === p.page.journal.length + 1);
  ok(`${f}: journal still replays to the story after an edit`,
     eq(m.replayJournal(edited.journal).story.map((i) => i.id), edited.story.map((i) => i.id)));
  ok(`${f}: the source page is untouched`, eq(p.page, original));
}

const how = JSON.parse(readFileSync(join(dataDir, "how-to-wiki.json"), "utf8"));
ok("how-to-wiki covers create/add/edit/move/remove/fork",
   ["create", "add", "edit", "move", "remove", "fork"].every((t) => how.journal.some((a) => a.type === t)));

// --- parsePage refusals -----------------------------------------------------
ok("parse: not JSON", !m.parsePage("{").ok);
ok("parse: no title", !m.parsePage({ story: [] }).ok);
ok("parse: no story", !m.parsePage({ title: "x" }).ok);
ok("parse: item without id", !m.parsePage({ title: "x", story: [{ type: "paragraph" }] }).ok);
ok("parse: missing journal reads as []", eq(m.parsePage({ title: "x", story: [] }).page?.journal, []));
ok("parse: unknown fields kept", m.parsePage({ title: "x", story: [{ type: "map", id: "a", lat: 1 }], plugin: 7 }).page.story[0].lat === 1);

// --- asSlug / ids ----------------------------------------------------------
ok("asSlug matches upstream", m.asSlug("Welcome Visitors") === "welcome-visitors");
ok("asSlug drops punctuation", m.asSlug("How's it going?") === "hows-it-going");
ok("item id is 16 hex", /^[0-9a-f]{16}$/.test(m.newItemId()));

// --- Edits and the journal -------------------------------------------------
counter = 0;
let pg = m.createPage("Lunch Plan", ["Pizza", "Burgers"], opts(1000));
ok("create: two paragraphs", eq(pg.story.map((i) => i.text), ["Pizza", "Burgers"]));
ok("create: journal create + 2 adds", eq(pg.journal.map((a) => a.type), ["create", "add", "add"]));
ok("create: journal replays", m.journalConsistent(pg));
const [a, b] = pg.story.map((i) => i.id);
pg = m.addItem(pg, m.paragraph("Salad", rand), undefined, opts(1001));
ok("add: appended at the end", pg.story[2].text === "Salad");
ok("add: names its predecessor", pg.journal.at(-1).after === b);
pg = m.moveItem(pg, pg.story[2].id, 0, opts(1002));
ok("move: to front", pg.story[0].text === "Salad");
ok("move: journal replays", m.journalConsistent(pg));
pg = m.editItem(pg, a, "Thin-crust pizza", { ...opts(1003), author: { by: "Ann", anchor: "ab".repeat(32) } });
ok("edit: text replaced, id kept", pg.story.find((i) => i.id === a).text === "Thin-crust pizza");
ok("edit: author recorded on the action", pg.journal.at(-1).qos?.by === "Ann");
pg = m.removeItem(pg, b, opts(1004));
ok("remove: gone", !pg.story.some((i) => i.id === b));
ok("all edits replay", m.journalConsistent(pg));
const fk = m.forkPage(pg, { key: "canonical/lunch-plan" }, opts(1005));
ok("fork: journaled, story unchanged", fk.journal.at(-1).type === "fork" && eq(fk.story, pg.story));
ok("fork: records its source", fk.journal.at(-1).qos.from === "canonical/lunch-plan");
ok("fork from a site uses upstream's site field", m.forkPage(pg, { site: "fed.wiki.org" }).journal.at(-1).site === "fed.wiki.org");
let threw = false; try { m.editItem(pg, "nope", "x"); } catch { threw = true; }
ok("edit of an unknown id throws", threw);

// Upstream quirk kept: an add with no `after` goes first.
const q = { title: "q", story: [{ type: "paragraph", id: "x" }] };
m.applyAction(q, { type: "add", id: "y", item: { type: "paragraph", id: "y" } });
ok("replay: add without after goes to the front (as upstream)", eq(q.story.map((i) => i.id), ["y", "x"]));

// --- Diff ------------------------------------------------------------------
const P = (id, text) => ({ type: "paragraph", id, text });
const base = [P("1", "one"), P("2", "two"), P("3", "three")];
let d = m.diffStories(base, [P("1", "one"), P("3", "THREE"), P("4", "four")]);
ok("diff: added", eq(d.added, ["4"]));
ok("diff: removed", eq(d.removed, ["2"]));
ok("diff: edited", eq(d.edited, ["3"]));
ok("diff: nothing moved", eq(d.moved, []));
d = m.diffStories(base, [P("3", "three"), P("1", "one"), P("2", "two")]);
ok("diff: a move is reported", d.moved.length === 1 && d.moved[0] === "3");
ok("diff: identical is same", m.diffStories(base, base).same);

// --- Three-way merge -------------------------------------------------------
let r = m.mergeStories(base, [P("1", "ONE"), P("2", "two"), P("3", "three")], [P("1", "one"), P("2", "two"), P("3", "THREE")]);
ok("merge: independent edits both land", r.clean && eq(r.story.map((i) => i.text), ["ONE", "two", "THREE"]));
r = m.mergeStories(base, [P("1", "ours")].concat(base.slice(1)), [P("1", "theirs")].concat(base.slice(1)));
ok("merge: edit-edit is a conflict", !r.clean && r.conflicts[0].kind === "edit-edit" && r.conflicts[0].theirs.text === "theirs");
ok("merge: conflict keeps ours in the story", r.story[0].text === "ours");
r = m.mergeStories(base, [P("1", "one"), P("3", "three")], [P("1", "one"), P("2", "TWO"), P("3", "three")]);
ok("merge: remove vs edit is a conflict", r.conflicts.some((c) => c.kind === "remove-edit" && c.id === "2"));
r = m.mergeStories(base, [P("1", "one"), P("3", "three")], base);
ok("merge: a clean removal lands", r.clean && eq(r.story.map((i) => i.id), ["1", "3"]));
r = m.mergeStories(base, [...base, P("a", "ours new")], [P("1", "one"), P("t", "theirs new"), P("2", "two"), P("3", "three")]);
ok("merge: additions from both sides, each after its predecessor", r.clean && eq(r.story.map((i) => i.id), ["1", "t", "2", "3", "a"]), r.story.map((i) => i.id).join());
r = m.mergeStories(base, base, [P("3", "three"), P("1", "one"), P("2", "two")]);
ok("merge: their reorder lands when we kept the order", eq(r.story.map((i) => i.id), ["3", "1", "2"]));
r = m.mergeStories([], [P("z", "a")], [P("z", "b")]);
ok("merge: same new id with different content is add-add", r.conflicts[0]?.kind === "add-add");

// --- Scopes, keys, refs ----------------------------------------------------
const anchorA = "3f2a9c01" + "0".repeat(56), anchorB = "77aa00bb" + "1".repeat(56);
const sA = m.peerScope("Ann Lee", anchorA);
ok("peer scope = name.anchor8", sA === "ann-lee.3f2a9c01", sA);
ok("peer scope is kind peer", m.scopeKind(sA) === "peer");
ok("reserved scopes", m.scopeKind("canonical") === "canonical" && m.scopeKind("dissent") === "dissent");
ok("ext scope", m.scopeKind(m.extScope("fed.wiki.org")) === "ext");
ok("junk scope refused", m.scopeKind("Bad Scope") === null && m.splitKey("bad scope/x") === null);
ok("splitKey", eq(m.splitKey("canonical/lunch-plan"), { scope: "canonical", slug: "lunch-plan" }));
ok("splitKey refuses a non-slug", m.splitKey("canonical/Lunch Plan") === null);
ok("parseWikiRef @wiki:scope/slug", eq(m.parseWikiRef("@wiki:canonical/lunch-plan"), { scope: "canonical", slug: "lunch-plan" }));
ok("parseWikiRef bare title", eq(m.parseWikiRef("Lunch Plan"), { slug: "lunch-plan" }));

// --- URLs ------------------------------------------------------------------
ok("url: site/slug.json", m.parseFedwikiUrl("http://fed.wiki.org/welcome-visitors.json")?.jsonUrl === "http://fed.wiki.org/welcome-visitors.json");
ok("url: site/slug.html", m.parseFedwikiUrl("https://a.example/how-to-wiki.html")?.slug === "how-to-wiki");
const lu = m.parseFedwikiUrl("http://fed.wiki.org/view/welcome-visitors/ward.fed.wiki.org/smallest-federated-wiki");
ok("url: lineup → last page, its own site", lu?.site === "ward.fed.wiki.org" && lu?.slug === "smallest-federated-wiki");
ok("url: view/slug → the host", m.parseFedwikiUrl("http://fed.wiki.org/view/welcome-visitors")?.site === "fed.wiki.org");
ok("url: not a wiki address", m.parseFedwikiUrl("ftp://x/y") === null && m.parseFedwikiUrl("http://x/a/b/c") === null);
const pm = m.parseFedwikiUrl("https://jimscarver.com/fedwiki/welcome-visitors.json");
ok("url: path-mounted site keeps the prefix", pm?.site === "jimscarver.com/fedwiki" && pm?.slug === "welcome-visitors" && pm?.jsonUrl === "https://jimscarver.com/fedwiki/welcome-visitors.json");
const qm = m.parseFedwikiUrl("https://rhovision-org.github.io/quantum-logical-framework/fedwiki/welcome-visitors.json");
ok("url: three-segment path site", qm?.site === "rhovision-org.github.io/quantum-logical-framework/fedwiki" && qm?.jsonUrl === "https://rhovision-org.github.io/quantum-logical-framework/fedwiki/welcome-visitors.json");
ok("url: root page stays at the host", m.parseFedwikiUrl("https://jimscarver.com/welcome-visitors.json")?.site === "jimscarver.com");
ok("scope: path site is one ext scope", m.extScope("jimscarver.com/fedwiki") === "ext-jimscarver.com-fedwiki");
const sm = m.parseSitemap('[{"slug":"welcome-visitors","title":"Welcome Visitors"},{"title":"My Story"}]');
ok("sitemap: reads entries and derives a missing slug", sm.ok && sm.entries.length === 2 && sm.entries[1].slug === "my-story");
ok("sitemap: refuses a non-array", m.parseSitemap("{}").ok === false);
ok("sitemap URL: site root", m.sitemapUrl("https://jimscarver.com") === "https://jimscarver.com/system/sitemap.json");
ok("sitemap URL: path-mounted page", m.sitemapUrl("https://jimscarver.com/fedwiki/welcome-visitors.json") === "https://jimscarver.com/fedwiki/system/sitemap.json");
ok("sitemap URL: exact sitemap", m.sitemapUrl("https://jimscarver.com/system/sitemap.json") === "https://jimscarver.com/system/sitemap.json");

// --- Hash ------------------------------------------------------------------
const h1 = await m.contentHash({ title: "t", story: [], journal: [] });
const h2 = await m.contentHash(JSON.parse('{"journal":[],"story":[],"title":"t"}'));
ok("hash is key-order independent", h1 === h2 && /^[0-9a-f]{64}$/.test(h1));

// --- Who may write -----------------------------------------------------------
const page = m.createPage("Lunch Plan", ["Pizza"], opts(5000));
const E = (key, anchor, at, pg = page) => ({ key, page: pg, by: "p", byLabel: "Ann", anchor, at });
ok("wire: valid entry", !!m.entryFromWire(E("canonical/lunch-plan", anchorA, 1)));
ok("wire: bad key refused", m.entryFromWire(E("Canonical/x y", anchorA, 1)) === null);
ok("wire: no anchor refused", m.entryFromWire(E("canonical/lunch-plan", "", 1)) === null);
ok("wire: oversized page refused", m.entryFromWire(E("canonical/big", anchorA, 1, m.createPage("big", ["x".repeat(130000)]))) === null);
ok("accept: first canonical write", m.acceptEntry(undefined, E("canonical/lunch-plan", anchorA, 1), anchorA) === "added");
ok("accept: sender must be the claimed anchor", m.acceptEntry(undefined, E("canonical/lunch-plan", anchorA, 1), anchorB) === "refused");
ok("accept: unsigned refused", m.acceptEntry(undefined, E("canonical/lunch-plan", anchorA, 1), undefined) === "refused");
ok("accept: steward may update", m.acceptEntry(E("canonical/lunch-plan", anchorA, 1), E("canonical/lunch-plan", anchorA, 2, m.addItem(page, m.paragraph("x"))), anchorA) === "updated");
ok("accept: another anchor may not overwrite canonical", m.acceptEntry(E("canonical/lunch-plan", anchorA, 1), E("canonical/lunch-plan", anchorB, 2), anchorB) === "refused");
ok("accept: older version is stale", m.acceptEntry(E("canonical/lunch-plan", anchorA, 5), E("canonical/lunch-plan", anchorA, 2), anchorA) === "stale");
ok("accept: same content is same", m.acceptEntry(E("canonical/lunch-plan", anchorA, 1), E("canonical/lunch-plan", anchorA, 2), anchorA) === "same");
ok("accept: own peer scope", m.acceptEntry(undefined, E(`${sA}/lunch-plan`, anchorA, 1), anchorA) === "added");
ok("accept: someone else's peer scope refused even first", m.acceptEntry(undefined, E(`${sA}/lunch-plan`, anchorB, 1), anchorB) === "refused");

// --- Voices and resolution ---------------------------------------------------
const sB = m.peerScope("Bob", anchorB);
const store = new Map([
  ["canonical/lunch-plan", E("canonical/lunch-plan", anchorA, 1)],
  [`${sB}/lunch-plan`, { ...E(`${sB}/lunch-plan`, anchorB, 2), byLabel: "Bob" }],
  [`${sA}/lunch-plan`, E(`${sA}/lunch-plan`, anchorA, 3)],
  ["ext-fed.wiki.org/welcome-visitors", E("ext-fed.wiki.org/welcome-visitors", anchorA, 4)],
]);
ok("voices: canonical first, then peers", eq(m.voicesOf(store.values(), "lunch-plan").map((e) => e.key), ["canonical/lunch-plan", `${sA}/lunch-plan`, `${sB}/lunch-plan`]));
ok("voice label: a peer's name", m.voiceLabel(store.get(`${sB}/lunch-plan`)) === "Bob");
ok("voice label: the site", m.voiceLabel(store.get("ext-fed.wiki.org/welcome-visitors")) === "fed.wiki.org");
ok("resolve: bare slug → canonical", m.resolveRef(store, "lunch-plan").key === "canonical/lunch-plan");
ok("resolve: by name", m.resolveRef(store, "bob/lunch-plan").key === `${sB}/lunch-plan`);
ok("resolve: mine", m.resolveRef(store, "mine/lunch-plan", sA).key === `${sA}/lunch-plan`);
ok("resolve: the one voice there is", m.resolveRef(store, "welcome-visitors").key === "ext-fed.wiki.org/welcome-visitors");
ok("resolve: by site", m.resolveRef(store, "fed.wiki.org/welcome-visitors").key === "ext-fed.wiki.org/welcome-visitors");
ok("resolve: unknown is an error", "error" in m.resolveRef(store, "nothing-here"));
store.delete("canonical/lunch-plan");
ok("resolve: no canonical → my fork", m.resolveRef(store, "lunch-plan", sA).key === `${sA}/lunch-plan`);
ok("resolve: no canonical, not mine, two voices → error, not a guess", "error" in m.resolveRef(store, "lunch-plan"));


// --- applyStory: a target story as journaled edits ---------------------------
{
  const from = m.createPage("T", ["a", "b", "c"], opts(7000));
  const [ia, ib, ic] = from.story.map((i) => i.id);
  const target = [{ ...from.story[2], text: "C!" }, P("new1", "n"), from.story[0]];
  const out = m.applyStory(from, target, opts(7001));
  ok("applyStory: reaches the target story", eq(out.story, target), out.story.map((i) => i.id).join());
  ok("applyStory: journal still replays", m.journalConsistent(out));
  ok("applyStory: identical target appends nothing", m.applyStory(from, from.story).journal.length === from.journal.length);
  const front = m.applyStory(from, [P("z", "first"), ...from.story], opts(7002));
  ok("applyStory: an add at the front replays at the front", m.journalConsistent(front) && front.story[0].id === "z");
  void ia; void ib; void ic;
}

// --- Proposals: the approval rule -------------------------------------------
{
  const owner = "aa".repeat(32), prop = "77aa00bb" + "1".repeat(56), c = "cc".repeat(32), d = "dd".repeat(32), e = "ee".repeat(32);
  const forkKey = `${m.peerScope("Bob", prop)}/lunch-plan`;
  const mk = () => ({ id: m.proposalId(forkKey, 9000), slug: "lunch-plan", forkKey, page: m.createPage("Lunch Plan", ["x"]),
    by: "pb", byLabel: "Bob", anchor: prop, at: 9000, votes: {}, status: "open" });
  let p = mk();
  ok("tally: fresh proposal waits for the owner", m.tallyProposal(p, owner, 1).state === "open" && /owner/.test(m.tallyProposal(p, owner, 1).why));
  m.castVote(p, owner, "approve", 1, "Ann");
  ok("tally: owner alone approves at the default", m.tallyProposal(p, owner, 1).state === "accepted");
  ok("tally: owner waits for a second approval", m.tallyProposal(p, owner, 2).state === "open" && /1 more approval/.test(m.tallyProposal(p, owner, 2).why));
  m.castVote(p, c, "approve", 2, "Cy");
  ok("tally: second approval accepts at 2", m.tallyProposal(p, owner, 2).state === "accepted");
  ok("tally: at 3 still needs one", m.tallyProposal(p, owner, 3).state === "open");
  p = mk(); m.castVote(p, c, "approve", 1, "Cy");
  ok("tally: one other's approval does not accept", m.tallyProposal(p, owner, 1).state === "open" && /1 more from others/.test(m.tallyProposal(p, owner, 1).why));
  m.castVote(p, d, "approve", 1, "Di");
  ok("tally: two others approving accept without the owner", m.tallyProposal(p, owner, 1).state === "accepted" && /2 others/.test(m.tallyProposal(p, owner, 1).why));
  ok("tally: …at rule 2 too", m.tallyProposal(p, owner, 2).state === "accepted");
  ok("tally: at rule 3 it takes three others", m.tallyProposal(p, owner, 3).state === "open" && /1 more from others/.test(m.tallyProposal(p, owner, 3).why));
  ok("othersRequired: at least 2, else the rule", m.othersRequired(1) === 2 && m.othersRequired(2) === 2 && m.othersRequired(5) === 5);
  m.castVote(p, owner, "approve", 2, "Ann");
  ok("tally: …or the owner approving with them", m.tallyProposal(p, owner, 3).state === "accepted");
  p = mk(); m.castVote(p, c, "approve", 1, "Cy"); m.castVote(p, d, "approve", 1, "Di"); m.castVote(p, owner, "reject", 2, "Ann");
  ok("tally: the owner rejecting still drops it over two others", m.tallyProposal(p, owner, 1).state === "dropped");
  p = mk(); m.castVote(p, c, "approve", 1, "Cy"); m.castVote(p, d, "approve", 1, "Di");
  ok("tally: relayed approvals don't count where only first-hand ones do", m.tallyProposal(p, owner, 1, true).state === "open" && m.tallyProposal(p, owner, 1, true).others === 0);
  ok("vote: hearing a held vote first-hand marks it", m.castVote(p, c, "approve", 1, "Cy", true) && p.votes[c].direct === true && !m.castVote(p, c, "approve", 1, "Cy", true));
  ok("tally: one first-hand of two is not enough", m.tallyProposal(p, owner, 1, true).state === "open");
  const relay = { ...mk(), votes: { [d]: { vote: "approve", at: 1, label: "Di" } } };
  ok("mergeProposal: a sender's own vote is first-hand", m.mergeProposal(p, relay, d) && p.votes[d].direct === true);
  ok("tally: two first-hand others accept", m.tallyProposal(p, owner, 1, true).state === "accepted");
  const other = { ...mk(), votes: { [e]: { vote: "approve", at: 1, label: "Ed" } } };
  m.mergeProposal(p, other, c);
  ok("mergeProposal: a vote relayed by someone else is not first-hand", !p.votes[e].direct);
  ok("proposalFromWire: never takes direct from the wire", !m.proposalFromWire({ ...mk(), votes: { [c]: { vote: "approve", at: 1, label: "Cy", direct: true } } }).votes[c].direct);
  ok("proposalFromWire: keeps it from our own storage", m.proposalFromWire({ ...mk(), votes: { [c]: { vote: "approve", at: 1, label: "Cy", direct: true } } }, true).votes[c].direct === true);
  p = mk(); m.castVote(p, c, "approve", 1, "Cy"); m.castVote(p, owner, "reject", 1, "Ann");
  ok("tally: the owner rejecting drops it", m.tallyProposal(p, owner, 1).state === "dropped");
  p = mk(); m.castVote(p, c, "reject", 1, "Cy");
  ok("tally: one rejection does not drop", m.tallyProposal(p, owner, 1).state === "open");
  m.castVote(p, d, "reject", 1, "Di");
  ok("tally: two rejections over approvals drop it", m.tallyProposal(p, owner, 1).state === "dropped");
  m.castVote(p, e, "approve", 1, "Ed");
  ok("tally: an approval brings it back within the margin", m.tallyProposal(p, owner, 1).state === "open");
  m.castVote(p, owner, "approve", 2, "Ann");
  ok("tally: then the owner can accept it", m.tallyProposal(p, owner, 1).state === "accepted");
  p = mk(); m.castVote(p, prop, "approve", 1, "Bob"); m.castVote(p, owner, "approve", 1, "Ann");
  ok("tally: the proposer's own vote never counts", m.tallyProposal(p, owner, 2).approvals === 1 && m.tallyProposal(p, owner, 2).state === "open");
  p = mk(); m.castVote(p, owner, "reject", 5, "Ann");
  ok("vote: an older vote does not override a newer one", !m.castVote(p, owner, "approve", 3, "Ann") && p.votes[owner].vote === "reject");
  ok("vote: a newer vote changes it", m.castVote(p, owner, "approve", 6, "Ann") && m.tallyProposal(p, owner, 1).state === "accepted");
  p.status = "withdrawn";
  ok("tally: withdrawn is final", m.tallyProposal(p, owner, 1).state === "withdrawn");

  const w = m.proposalFromWire(mk());
  ok("wire: a valid proposal", !!w);
  ok("wire: id must match fork and time", m.proposalFromWire({ ...mk(), id: "x" }) === null);
  ok("wire: proposer must own the fork scope", m.proposalFromWire({ ...mk(), anchor: c }) === null);
  ok("wire: only a peer fork can be proposed", m.proposalFromWire({ ...mk(), forkKey: "canonical/lunch-plan", id: m.proposalId("canonical/lunch-plan", 9000) }) === null);
  const a1 = mk(), a2 = mk();
  m.castVote(a2, c, "approve", 4, "Cy"); a2.status = "merged";
  ok("mergeProposal: votes and a closed status carry over", m.mergeProposal(a1, a2) && a1.votes[c] && a1.status === "merged");

  ok("required: default 1", m.requiredApprovals(undefined) === 1 && m.requiredApprovals({ approvals: 3 }) === 3 && m.requiredApprovals({ approvals: 99 }) === 1);
}

// --- Merging an accepted proposal into canonical -------------------------------
{
  counter = 100;
  let canon = m.createPage("Lunch Plan", ["Pizza", "Burgers"], opts(8000));
  const [pz, bg] = canon.story.map((i) => i.id);
  let fork = m.forkPage(canon, { key: "canonical/lunch-plan" }, opts(8001));
  fork = m.editItem(fork, pz, "Thin-crust pizza", opts(8002));
  fork = m.addItem(fork, m.paragraph("Salad", rand), undefined, opts(8003));
  canon = m.editItem(canon, bg, "Veggie burgers", opts(8004));          // the owner kept editing meanwhile
  const prop = { id: "x", slug: "lunch-plan", forkKey: "bob.77aa00bb/lunch-plan", page: fork, by: "", byLabel: "Bob",
    anchor: "77aa00bb" + "1".repeat(56), at: 1, votes: {}, status: "open" };
  const r = m.mergeProposalInto(canon, "canonical/lunch-plan", prop, opts(8005));
  ok("merge in: both sides' changes land", eq(r.page.story.map((i) => i.text), ["Thin-crust pizza", "Veggie burgers", "Salad"]), r.page.story.map((i) => i.text).join("|"));
  ok("merge in: clean", r.conflicts.length === 0);
  ok("merge in: canonical journal replays", m.journalConsistent(r.page));
  ok("merge in: actions name the proposal", r.page.journal.slice(canon.journal.length).every((a) => a.qos?.merged === "x"));
  // conflict: both edited Pizza
  const canon2 = m.editItem(canon, pz, "Deep-dish pizza", opts(8006));
  const r2 = m.mergeProposalInto(canon2, "canonical/lunch-plan", prop, opts(8007));
  ok("merge in: an edit-edit conflict keeps the owner's text", r2.conflicts.length === 1 && r2.page.story[0].text === "Deep-dish pizza");
  ok("merge in: the proposed text is in the conflict", r2.conflicts[0].theirs.text === "Thin-crust pizza");
}

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
