// surfaces.test.mjs — all UI surfaces/cards: projection + painter scenarios.
import {
  createRunner, loadModule, assert, assertEqual,
} from "./helpers/harness.mjs";

const S = await loadModule("./src/ui/surfaces.ts");
const { SurfaceHost } = await loadModule("./src/ui/surface.ts");
const runner = createRunner("surfaces.test.mjs");

function makeSnapshot(overrides = {}) {
  return {
    roomId: "room-a",
    peers: [
      { id: "p1", label: "Alice", reachable: true },
      { id: "p2", label: "Bob", reachable: false, agent: "facilitator", unread: true },
    ],
    lemmas: [
      { name: "mortal", text: "All men are mortal", twists: "01" },
      { name: "2", twists: "02", event: true },
      { name: "decision-p1", text: "Decision: lunch", twists: "03", decision: true },
    ],
    notes: [
      { token: "cap:note-USD:01", currency: "USD", denomination: 5, terms: { text: "pay on delivery", accepted: true } },
    ],
    currencies: [
      { currency: "USD", token: "cap:token-USD:01", mine: true, issuer: "Alice" },
      { currency: "EUR", token: "cap:token-EUR:02", mine: false, issuer: "Bob" },
    ],
    library: [
      { hash: "b".repeat(64), name: "clip.mp4", size: 1024, availability: "held", holders: 1, atRisk: true },
      { hash: "a".repeat(64), name: "doc.pdf", size: 200, availability: "gone", holders: 0, atRisk: false },
    ],
    polls: {
      p1: {
        id: "p1", question: "Lunch?", method: "approval", creator: "alice", creatorLabel: "Alice",
        createdAt: 10, status: "open", ballots: { bob: ["o1"] },
        options: [{ id: "o1", text: "Park", by: "Alice", at: 1 }, { id: "o2", text: "Beach", by: "Bob", at: 2 }],
      },
    },
    wiki: [{ key: "canonical/roadmap", slug: "roadmap", title: "Roadmap", voices: 2, proposals: 1 }],
    groups: [
      { id: "g1", name: "Builders", members: 3, issues: 1, focused: true },
      { id: "g2", name: "Garden", members: 1, issues: 0, focused: false },
    ],
    macros: [
      { name: "hello", kind: "command", doc: "greets" },
      { name: "calm", kind: "text" },
    ],
    tabs: [
      { id: "room-a", name: "Room A", active: true, unread: false, hidden: false },
      { id: "room-b", name: "Room B", active: false, unread: true, hidden: true },
    ],
    chat: [
      { from: "p1", label: "Alice", text: "hello @Bob", kind: "peer", at: 1000, chat: true },
      { from: "p2", label: "Bob", text: "relayed line", kind: "relayed", at: 1001, chat: true },
      { from: "p1", label: "Alice", text: "Lunch?", kind: "peer", at: 1002, card: { type: "poll", id: "p1" } },
    ],
    estimate: {
      id: "e1", question: "How many?", creator: "p1", open: true, tally: "median",
      values: { p1: 3, p2: 5, p3: 10 },
    },
    decide: {
      key: "room-a|d1", title: "Choose a date", phase: "ideas",
      ideas: [{ text: "Friday", by: "Alice" }], objections: [],
      revealed: false, draft: "Saturday", submitted: false,
    },
    wikiCard: { slug: "roadmap", title: "Roadmap", voices: 2, items: 5, proposals: 1 },
    groupCard: {
      id: "g1", name: "Builders", focused: true, uri: "rho:id:abc", locker: "rho:id:lock",
      members: [
        { label: "Alice", role: "admin", trust: 5 },
        { label: "Bob", role: "member", delegate: "Alice", trust: 2, discredited: true },
      ],
      issues: [{ id: "i1", title: "Ship it", result: "leading: Yes", canVote: true }],
      vaults: 1,
    },
    issueCard: { id: "i1", title: "Ship it", result: "leading: Yes", canVote: true },
    call: { inCall: true, left: false, participants: 3, pinned: "p1" },
    editor: { open: true, mode: "deploy", lintErrors: [], draftKey: "qos-rholang-draft", dirty: true },
    settings: {
      tier: "advanced", style: "standard", scheme: "dark", follows: true,
      packs: { value: true, governance: true, chain: false }, showAllCommands: false,
    },
    paletteCommands: ["help", "poll", "poll vote", "lemma", "wiki"],
    ...overrides,
  };
}

function makeView(overrides = {}) {
  return {
    viewerPeerId: "p1",
    legend: { tier: "advanced", style: "standard", scheme: "dark" },
    decisionRecorded: () => false,
    ...overrides,
  };
}

function allSurfaces(snapshot, view) {
  const pollId = Object.keys(snapshot.polls)[0] ?? "";
  return {
    peers: (s, v) => S.projectPeers(s, v),
    lemmas: (s, v) => S.projectLemmas(s, v),
    notes: (s, v) => S.projectNotes(s, v),
    library: (s, v) => S.projectLibrary(s, v),
    "polls-sidebar": (s, v) => S.projectPollsSidebar(s, v),
    "poll-card": (s, v) => S.projectPollCardSurface(s, v, pollId),
    groups: (s, v) => S.projectGroups(s, v),
    macros: (s, v) => S.projectMacros(s, v),
    wiki: (s, v) => S.projectWiki(s, v),
    tabs: (s, v) => S.projectTabs(s, v),
    chat: (s, v) => S.projectChat(s, v),
    composer: (s, v) => S.projectComposer(s, v),
    "estimate-card": (s, v) => S.projectEstimateCard(s, v),
    "decide-card": (s, v) => S.projectDecideCard(s, v),
    "wiki-card": (s, v) => S.projectWikiCard(s, v),
    "group-card": (s, v) => S.projectGroupCard(s, v),
    "issue-card": (s, v) => S.projectIssueCard(s, v),
    "call-bar": (s, v) => S.projectCallBar(s, v),
    editor: (s, v) => S.projectEditor(s, v),
    settings: (s, v) => S.projectSettings(s, v),
    palette: (s, v) => S.projectPalette(s, v),
  };
}

await runner.test("every registered surface projects empty, populated, loading, and failed snapshots", async () => {
  const populated = makeSnapshot();
  const view = makeView();
  const surfaces = allSurfaces(populated, view);
  const empty = makeSnapshot({
    peers: [], lemmas: [], notes: [], currencies: [], library: [], polls: {}, wiki: [], groups: [],
    macros: [], tabs: [], chat: [], estimate: undefined, decide: undefined, wikiCard: undefined,
    groupCard: undefined, issueCard: undefined, call: undefined, editor: undefined, settings: undefined,
    paletteCommands: [],
  });
  for (const [name, project] of Object.entries(surfaces)) {
    const model = project(populated, view);
    assert(model !== undefined && model !== null, `${name} populated model`);
    const emptyModel = project(empty, view);
    assert(emptyModel !== undefined, `${name} empty model`);
    const loading = project(makeSnapshot({ loading: true }), view);
    const failed = project(makeSnapshot({ failure: "storage refused" }), view);
    if (name === "palette") continue;
    if (loading?.frame) assertEqual(loading.frame.loading, true, `${name} loading flag`);
    if (failed?.frame) {
      assertEqual(failed.frame.visible, false, `${name} failure hides stale content`);
      assertEqual(failed.frame.error, "storage refused");
    }
  }
});

await runner.test("populated models carry the expected semantic content", async () => {
  const s = makeSnapshot();
  const v = makeView();
  assertEqual(S.projectPeers(s, v).rows.map((r) => r.label), ["Alice", "Bob"]);
  assertEqual(S.projectPeers(s, v).rows[1].badge, "🤖 facilitator");
  assertEqual(S.projectLemmas(s, v).rows.map((r) => [r.name, r.marker]), [["decision-p1", "✓"], ["mortal", ""], ["2", "⌁"]]);
  assertEqual(S.projectNotes(s, v).notes[0].accepted, true);
  assertEqual(S.projectNotes(s, v).currencies.map((c) => c.label), ["✦ USD", "EUR (by Bob)"]);
  assertEqual(S.projectLibrary(s, v).rows[0].mark, "● held");
  assertEqual(S.projectLibrary(s, v).rows[0].atRisk, true, "at-risk marked");
  assertEqual(S.projectLibrary(s, v).rows[1].mark, "⚠ gone");
  assertEqual(S.projectPollsSidebar(s, v).rows[0].label, "● Lunch? (2◦ 1✓)");
  assertEqual(S.projectGroups(s, v).rows[0].label, "▸ Builders");
  assertEqual(S.projectMacros(s, v).rows.map((r) => r.label), ["calm", "+hello"]);
  assertEqual(S.projectWiki(s, v).rows[0].label, "roadmap — Roadmap");
  assertEqual(S.projectTabs(s, v).rows[1].label, "● Room B *");
  const chat = S.projectChat(s, v);
  assertEqual(chat.lines[0].timeMark !== null, true, "first line gets a time mark");
  assertEqual(chat.lines[1].relayed, true);
  assertEqual(chat.lines[2].card.type, "poll");
  assertEqual(S.projectEstimateCard(s, v).summary, "median 5");
  assertEqual(S.projectDecideCard(s, v).draft, "Saturday");
  assertEqual(S.projectDecideCard(s, v).canSubmit, true);
  assertEqual(S.projectWikiCard(s, v).summary, "2 voice(s) · 5 item(s)");
  const group = S.projectGroupCard(s, v);
  assertEqual(group.annotations.provenance, "local-annotation", "group URI/locker labelled local metadata");
  assertEqual(group.members[1].discredited, true);
  assertEqual(S.projectCallBar(s, v).participants, 3);
  assertEqual(S.projectEditor(s, v).status, "✓ ok");
  const settings = S.projectSettings(s, v);
  assertEqual(settings.packs.map((p) => p.id), ["chain", "governance", "value"]);
  assertEqual(settings.effectiveStyle, "standard", "follows resolves the effective style from the tier");
  assertEqual(settings.open, false);
  assertEqual(settings.actions.save, true);
  assertEqual(settings.roomSuggestion, null);
  assertEqual(S.projectSettings(s, makeView({ settingsOpen: true, settingsSaving: true })).open, true);
  assertEqual(S.projectSettings(s, makeView({ settingsOpen: true, settingsSaving: true })).saving, true);
  assertEqual(S.projectSettings(s, makeView({ settingsOpen: true, settingsSaveError: "quota" })).error, "quota");
  assertEqual(S.projectSettings(s, makeView({ settingsOpen: true, settingsSaveError: "quota" })).frame.error, "quota");
  assertEqual(S.projectPalette(s, makeView({ paletteQuery: "pol" })).rows.map((r) => r.command), ["poll", "poll vote"]);
});

await runner.test("one render uses one snapshot: background-room changes never alter the foreground model", async () => {
  const view = makeView();
  const foreground = makeSnapshot();
  const background = makeSnapshot({
    roomId: "room-b",
    peers: [{ id: "z", label: "Zoe", reachable: true }],
    lemmas: [{ name: "other", twists: "07" }],
    polls: { ...foreground.polls, p2: { ...foreground.polls.p1, id: "p2", question: "Other?" } },
    chat: [{ from: "z", label: "Zoe", text: "background ping", kind: "peer", at: 2000, chat: true }],
  });
  const surfaces = allSurfaces(foreground, view);
  const before = Object.fromEntries(Object.entries(surfaces).map(([id, fn]) => [id, JSON.stringify(fn(foreground, view))]));
  const frozen = JSON.stringify(foreground);
  for (const fn of Object.values(surfaces)) fn(background, view);
  for (const [id, fn] of Object.entries(surfaces)) {
    assertEqual(JSON.stringify(fn(foreground, view)), before[id], `${id} foreground unchanged`);
  }
  assertEqual(JSON.stringify(foreground), frozen, "foreground snapshot untouched");
});

await runner.test("local composition, drafts, optimism, and errors are explicit projection inputs", async () => {
  const view = makeView({ draft: "half-typed", focus: "composer" });
  const s = makeSnapshot();
  const composer = S.projectComposer(s, view);
  assertEqual(composer.draft, "half-typed");
  const decide = S.projectDecideCard(s, makeView({ draft: "ignored-by-snapshot" }));
  assertEqual(decide.draft, "Saturday", "draft comes from the decide view cell");
  const submitted = S.projectDecideCard(makeSnapshot({ decide: { ...s.decide, submitted: true, draft: "" } }), view);
  assertEqual(submitted.canSubmit, false, "submitted draft cannot resubmit");
  const failed = S.projectDecideCard(makeSnapshot({ decide: { ...s.decide, error: "refused" } }), view);
  assertEqual(failed.error, "refused", "error is renderable state");
  const closedEstimate = S.projectEstimateCard(makeSnapshot({ estimate: { ...s.estimate, open: false } }), view);
  assertEqual(closedEstimate.controls.canSubmit, false);
  assertEqual(closedEstimate.controls.canClose, false);
  const lintBad = S.projectEditor(makeSnapshot({ editor: { ...s.editor, lintErrors: ["bad term"] } }), view);
  assertEqual(lintBad.status, "✗ 1 lint error(s)");
  const callBad = S.projectCallBar(makeSnapshot({ call: { ...s.call, mediaBlocked: true } }), view);
  assertEqual(callBad.warning, "media cannot reach a participant");
});

await runner.test("appearance styles/schemes affect only style hooks; tiers affect only declared visibility", async () => {
  const s = makeSnapshot();
  const surfaces = allSurfaces(s, makeView());
  const styles = ["consumer", "standard", "ide"];
  const schemes = ["light", "neutral", "dark"];
  const tiers = ["simple", "advanced", "expert"];
  for (const [id, project] of Object.entries(surfaces)) {
    if (id === "notes") continue; // notes has declared simple-tier content/pack visibility
    const baseline = JSON.stringify(project(s, makeView({ legend: { tier: "advanced", style: "standard", scheme: "dark" } })));
    for (const style of styles) for (const scheme of schemes) for (const tier of tiers) {
      const got = JSON.stringify(project(s, makeView({ legend: { tier, style, scheme } })));
      assertEqual(got, baseline, `${id} invariant for ${tier}/${style}/${scheme}`);
    }
  }
  // Notes surface: Simple hides the value pack only when there is no content.
  const emptyNotes = makeSnapshot({ notes: [], currencies: [] });
  assertEqual(S.projectNotes(emptyNotes, makeView({ legend: { tier: "simple", style: "consumer", scheme: "light" } })).showValue, false);
  assertEqual(S.projectNotes(s, makeView({ legend: { tier: "simple", style: "consumer", scheme: "light" } })).showValue, true, "content is never hidden");
});

await runner.test("surface host renders every surface from one captured snapshot and never repaints unrelated surfaces", async () => {
  const s = makeSnapshot();
  const view = makeView();
  const surfaces = allSurfaces(s, view);
  const painted = [];
  const host = new SurfaceHost();
  for (const [id, project] of Object.entries(surfaces)) {
    host.register({ id, target: `#${id}`, project, paint: (model) => painted.push(id) });
  }
  let reads = 0;
  host.renderFrom(Object.keys(surfaces), () => { reads++; return s; }, view);
  assertEqual(reads, 1);
  assertEqual(painted.length, Object.keys(surfaces).length);
  host.clearPaintLog();
  // A single-surface update paints only that surface.
  host.render(["poll-card"], s, view);
  assertEqual(painted.slice(-1), ["poll-card"]);
  assertEqual(host.painted().length, 1);
  assertEqual(host.painted()[0].snapshot, s);
});

runner.summary();
