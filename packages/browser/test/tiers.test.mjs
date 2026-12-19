// tiers.test.mjs — Simple / Advanced / Expert.
//
// The tier engine is pure: storage in, a state out, and a visibility predicate.
// What matters is that no command can leak into Simple by being forgotten, that
// a legacy browser is never re-interpreted silently, and that an off feature
// pack still shows content that actually arrived.
//
//   node packages/browser/test/tiers.test.mjs

import { build } from "esbuild";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { readFileSync } from "node:fs";

const here = dirname(fileURLToPath(import.meta.url));

async function bundle(entry) {
  const out = await build({
    absWorkingDir: here,
    entryPoints: [join(here, "..", "src", entry)],
    bundle: true, format: "esm", platform: "node", write: false,
  });
  return import("data:text/javascript;base64," + Buffer.from(out.outputFiles[0].text).toString("base64"));
}

const tiers = await bundle("tiers.ts");
const palette = await bundle("palette.ts");

let failed = 0;
const check = (label, cond, detail) => {
  if (cond) console.log(`  ok   ${label}`);
  else { failed++; console.log(`  FAIL ${label}  (${detail})`); }
};

const fake = (obj = {}) => ({
  getItem: (k) => (k in obj ? obj[k] : null),
  setItem: (k, v) => { obj[k] = String(v); },
  removeItem: (k) => { delete obj[k]; },
});
const state = (tier, packs = [], showAll = false, pending = false) => ({
  tier, packs: new Set(packs), showAllCommands: showAll, legacyChoicePending: pending,
});
const D = tiers.DEFAULT_ADVANCED_PACKS;
const ALL = tiers.ALL_PACKS;

// --- parsing -----------------------------------------------------------------
check("parseTier accepts the three names",
  tiers.parseTier("simple") === "simple" && tiers.parseTier("advanced") === "advanced"
  && tiers.parseTier("expert") === "expert");
check("parseTier rejects anything else",
  tiers.parseTier("medium") === null && tiers.parseTier("") === null && tiers.parseTier(null) === null);

// --- a fresh browser ---------------------------------------------------------
{
  const e = tiers.resolveExperience(fake());
  check("fresh browser starts Simple", e.tier === "simple", e.tier);
  check("fresh browser has no packs", e.packs.size === 0, [...e.packs].join(","));
  check("fresh browser has no chooser pending", e.legacyChoicePending === false);
}

// --- a stored tier -----------------------------------------------------------
{
  const e = tiers.resolveExperience(fake({ "qos-tier": "advanced" }));
  check("stored Advanced is Advanced", e.tier === "advanced", e.tier);
  check("Advanced defaults to Value + Governance",
    e.packs.has("value") && e.packs.has("governance") && e.packs.size === 2, [...e.packs].join(","));
  check("Advanced has no chooser pending", e.legacyChoicePending === false);
}
{
  const e = tiers.resolveExperience(fake({
    "qos-tier": "advanced",
    "qos-packs": JSON.stringify({ automation: true, value: false }),
  }));
  check("pack overrides turn Automation on and Value off",
    e.packs.has("automation") && !e.packs.has("value") && e.packs.has("governance"),
    [...e.packs].join(","));
}
{
  const e = tiers.resolveExperience(fake({ "qos-tier": "expert" }));
  check("Expert has every pack", e.packs.size === ALL.length, [...e.packs].join(","));
}
{
  const e = tiers.resolveExperience(fake({ "qos-tier": "expert", "qos-show-all-commands": "yes" }));
  check("show-all-commands survives storage", e.showAllCommands === true);
}

// --- legacy migration: never silent -----------------------------------------
for (const [geek, want] of [["low", "simple"], ["medium", "expert"], ["high", "expert"]]) {
  const e = tiers.resolveExperience(fake({ "qos-geek-level": geek }));
  check(`legacy ${geek} preselects ${want} with the chooser`,
    e.tier === want && e.legacyChoicePending === true, `${e.tier}/${e.legacyChoicePending}`);
}
{
  const e = tiers.resolveExperience(fake({ "qos-name": "Ann" }));
  check("any other legacy state preselects Expert with the chooser",
    e.tier === "expert" && e.legacyChoicePending === true, `${e.tier}/${e.legacyChoicePending}`);
}
{
  const e = tiers.resolveExperience(fake({ "qos-tier": "nonsense" }));
  check("an invalid stored tier is ignored", e.tier === "simple" && !e.legacyChoicePending, e.tier);
}

// --- saveExperience ----------------------------------------------------------
{
  const s = fake();
  tiers.saveExperience(state("advanced", ["value", "governance", "automation"]), s);
  const over = JSON.parse(s.getItem("qos-packs"));
  check("only Advanced overrides are stored",
    over.automation === true && over.value === undefined && over.governance === undefined,
    JSON.stringify(over));
  check("the legacy key is mirrored", s.getItem("qos-geek-level") === "medium", s.getItem("qos-geek-level"));
  check("the tier key is written", s.getItem("qos-tier") === "advanced");
}
{
  const s = fake({ "qos-packs": "{}" });
  tiers.saveExperience(state("expert", ALL), s);
  check("Expert removes the pack overrides", s.getItem("qos-packs") === null, s.getItem("qos-packs"));
  check("Expert mirrors to high", s.getItem("qos-geek-level") === "high");
}
{
  const s = fake();
  tiers.saveExperience(state("simple", [], true), s);
  check("show-all-commands is persisted", s.getItem("qos-show-all-commands") === "yes");
  check("Simple mirrors to low", s.getItem("qos-geek-level") === "low");
}

// --- feature visibility ------------------------------------------------------
const simple = state("simple");
const adv = state("advanced", D);
const expert = tiers.EXPERT_EXPERIENCE;
check("Simple keeps polls / estimates / decisions / Ask",
  ["polls", "estimates", "decisions", "assistant"].every((f) => tiers.featureVisible(f, simple)));
check("Simple hides claims, notes, governance and the substrate",
  ["claims", "notes", "governance", "peer-id", "qlf", "chain"].every((f) => !tiers.featureVisible(f, simple)));
check("Advanced keeps the core super-user surfaces",
  ["record", "claims", "file-manage", "identity", "channel"].every((f) => tiers.featureVisible(f, adv)));
check("Advanced defaults Value + Governance on, automation/agents/chain off",
  tiers.featureVisible("notes", adv) && tiers.featureVisible("governance", adv)
  && !tiers.featureVisible("automation", adv) && !tiers.featureVisible("agents", adv)
  && !tiers.featureVisible("chain", adv));
check("Advanced hides Expert-only surfaces",
  ["peer-id", "room-id", "signaling", "qlf", "qos", "diagnostics"].every((f) => !tiers.featureVisible(f, adv)));
check("Expert shows everything", [...tiers.FEATURES.keys()].every((f) => tiers.featureVisible(f, expert)));
check("an unknown feature fails closed", !tiers.featureVisible("not-a-feature", simple)
  && !tiers.featureVisible("not-a-feature", adv) && tiers.featureVisible("not-a-feature", expert));

// --- command visibility ------------------------------------------------------
check("Simple sees the decision commands",
  ["help", "name", "poll", "estimate", "decide", "forget", "ask", "room"]
    .every((c) => tiers.commandVisible(c, simple)));
check("Simple does not see chain, value, governance or the kernel",
  ["rholang", "note", "gov", "macro", "agent", "id", "zfa"].every((c) => !tiers.commandVisible(c, simple)));
check("Advanced sees governance and notes but not chain or automation",
  tiers.commandVisible("gov", adv) && tiers.commandVisible("note", adv)
  && !tiers.commandVisible("rholang", adv) && !tiers.commandVisible("macro", adv));
check("an unknown command is Expert-only", !tiers.commandVisible("mystery", simple)
  && !tiers.commandVisible("mystery", adv) && tiers.commandVisible("mystery", expert));
check("--all and the Settings toggle bypass filtering",
  tiers.commandVisible("rholang", simple, true) && tiers.commandVisible("rholang", state("simple", [], true)));

// --- every command has a tier mapping (fail closed by omission) --------------
{
  const app = readFileSync(join(here, "..", "src", "app.ts"), "utf8");
  const start = app.indexOf("function handleCommand(");
  const end = app.indexOf("\nfunction ", start + 1);
  const body = app.slice(start, end);
  const cases = new Set();
  for (const m of body.matchAll(/^    case ([^:]+):/gm)) {
    for (const q of m[1].matchAll(/"([^"]+)"/g)) cases.add(q[1]);
  }
  const names = new Set([
    ...Object.keys(palette.CMD_HELP),
    ...palette.SLASH_COMMANDS.map((c) => c.name),
    ...cases,
  ]);
  const missing = [...names].filter((n) => !(n in tiers.COMMAND_FEATURE));
  check("every command has a tier mapping", missing.length === 0, missing.join(", "));
  check("every slash command carries its feature",
    palette.SLASH_COMMANDS.every((c) => typeof c.feature === "string" && c.feature.length > 0),
    palette.SLASH_COMMANDS.filter((c) => !c.feature).map((c) => c.name).join(", "));
}

// --- help groups -------------------------------------------------------------
const helpText = (e, all = false) => palette.helpLines(e, all).join("\n");
{
  const s = helpText(simple);
  check("Simple help lists polls, estimates, decisions, name and rooms",
    ["/poll", "/estimate", "/decide", "/name", "/room"].every((x) => s.includes(x)), s);
  check("Simple help omits chain, value, governance and the kernel",
    ["/rholang", "/gov", "/note", "/macro", "/id"].every((x) => !s.includes(x)), s);
  check("Simple help points at the escape hatch", s.includes("/help --all"), s);
}
{
  const a = helpText(adv);
  check("Advanced help adds governance, notes and rooms",
    ["/gov", "/note", "/lemma", "/file", "/room"].every((x) => a.includes(x)), a);
  check("Advanced help still omits chain, automation, agents and the kernel",
    ["/rholang", "/macro", "/agent", "/id"].every((x) => !a.includes(x)), a);
}
{
  const e = helpText(expert);
  check("Expert help lists the substrate",
    ["/rholang", "/macro", "/id", "/braket", "/gov"].every((x) => e.includes(x)), e);
  check("Expert help has no 'more commands' footer", !e.includes("More commands exist"), e);
}
{
  const all = helpText(simple, true);
  check("--all lists everything from Simple", all.includes("/rholang") && all.includes("/id"), all);
}

// --- the old geek-level CSS/classes are gone --------------------------------
{
  const html = readFileSync(join(here, "..", "index.html"), "utf8");
  check("index.html has no .geek- selectors or classes",
    !/\.geek-|class="[^"]*\bgeek-/.test(html), "geek- still present");
  check("index.html still learns the legacy key for migration",
    html.includes("qos-geek-level"), "legacy key missing");
}

// --- state helpers -----------------------------------------------------------
{
  const s = tiers.withTier(state("advanced", D), "simple");
  check("switching to Simple empties the packs", s.packs.size === 0 && s.tier === "simple");
  const back = tiers.withTier(s, "advanced");
  check("switching back to Advanced restores the defaults",
    back.packs.has("value") && back.packs.has("governance") && !back.packs.has("chain"));
  const p = tiers.withPack(back, "automation", true);
  check("withPack turns a pack on", p.packs.has("automation"));
  const off = tiers.withPack(p, "value", false);
  check("withPack turns a pack off", !off.packs.has("value"));
  check("withShowAllCommands sets the flag", tiers.withShowAllCommands(off, true).showAllCommands === true);
  check("withTier clears the legacy chooser",
    tiers.withTier(state("expert", ALL, false, true), "simple").legacyChoicePending === false);
}

// --- DOM application: an off pack never hides content that arrived ----------
{
  const el = (ids, hasContent = false) => {
    const e = { dataset: { feature: ids }, hidden: false };
    if (hasContent) e.dataset.hasContent = "true";
    e.classList = { toggle: (_n, on) => { e.hidden = !!on; } };
    return e;
  };
  const polls = el("polls");
  const notesEmpty = el("notes");
  const notesArrived = el("notes", true);
  const root = { dataset: {} };
  const doc = { documentElement: root, querySelectorAll: () => [polls, notesEmpty, notesArrived] };
  // Advanced with Value OFF: the notes block must hide unless content arrived.
  tiers.applyExperienceToDocument(state("advanced", ["governance"]), doc);
  check("applyExperienceToDocument sets data-tier", root.dataset.tier === "advanced", root.dataset.tier);
  check("an always-on surface is visible", polls.hidden === false);
  check("an off pack is hidden when empty", notesEmpty.hidden === true);
  check("an off pack is visible when content arrived", notesArrived.hidden === false);
}

console.log(failed === 0 ? "\ntiers: all passed" : `\ntiers: ${failed} FAILED`);
process.exit(failed ? 1 : 0);
