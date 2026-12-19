// appearance.test.mjs — style × colour scheme.
//
// The appearance layer is cosmetic, but its state, pre-paint script and token
// sheet must not drift: a missing tier→style mapping flashes the wrong look, a
// literal outside the token block ignores the scheme, and a palette that fails
// contrast is unreadable. This covers all of it without a browser.
//
//   node packages/browser/test/appearance.test.mjs

import { build } from "esbuild";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { readFileSync } from "node:fs";
import vm from "node:vm";

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, "..");

async function bundle(entry, extra = "") {
  const out = await build({
    absWorkingDir: root,
    stdin: { contents: `export * from "./src/${entry}";\n${extra}`, resolveDir: root, loader: "ts" },
    bundle: true, format: "esm", platform: "node", write: false,
  });
  return import("data:text/javascript;base64," + Buffer.from(out.outputFiles[0].text).toString("base64"));
}

const app = await bundle("appearance.ts");
const tiers = await bundle("tiers.ts");
const settingsOwner = await bundle("state/owners/settings-preferences.ts");

let failed = 0;
const check = (label, cond, detail = "") => {
  if (cond) console.log(`  ok   ${label}`);
  else { failed++; console.log(`  FAIL ${label}${detail ? `  (${detail})` : ""}`); }
};

const fake = (obj = {}) => ({
  getItem: (k) => (k in obj ? obj[k] : null),
  setItem: (k, v) => { obj[k] = String(v); },
  removeItem: (k) => { delete obj[k]; },
});
const state = (style, follows, scheme) => ({ style, follows, scheme });

// --- parsers and mapping -----------------------------------------------------
check("parseStyle accepts the three styles",
  app.parseStyle("consumer") === "consumer" && app.parseStyle("standard") === "standard" && app.parseStyle("ide") === "ide");
check("parseStyle rejects anything else", app.parseStyle("neon") === null && app.parseStyle(null) === null);
check("parseScheme accepts the three schemes",
  app.parseScheme("light") === "light" && app.parseScheme("neutral") === "neutral" && app.parseScheme("dark") === "dark");
check("parseScheme rejects anything else", app.parseScheme("sepia") === null);
check("styleForTier maps the three experiences",
  app.styleForTier("simple") === "consumer" && app.styleForTier("advanced") === "standard" && app.styleForTier("expert") === "ide");
check("effectiveStyle follows or overrides",
  app.effectiveStyle(state("consumer", true, "dark"), "expert") === "ide"
  && app.effectiveStyle(state("consumer", false, "dark"), "expert") === "consumer");

// --- resolve/save ------------------------------------------------------------
{
  const a = app.resolveAppearance(fake());
  check("fresh appearance follows the tier and starts Neutral",
    a.follows === true && a.style === "standard" && a.scheme === "neutral", JSON.stringify(a));
}
{
  const s = fake({ "qos-style": "ide", "qos-style-follows": "no", "qos-scheme": "light" });
  const a = app.resolveAppearance(s);
  check("stored appearance round-trips", a.style === "ide" && a.follows === false && a.scheme === "light", JSON.stringify(a));
}
{
  const a = app.resolveAppearance(fake({ "qos-style": "neon", "qos-style-follows": "maybe", "qos-scheme": "sepia" }));
  check("invalid values fall back safely", a.style === "standard" && a.follows === true && a.scheme === "neutral", JSON.stringify(a));
}
{
  const s = fake();
  app.saveAppearance(state("consumer", false, "dark"), s);
  check("saveAppearance writes the three flat keys",
    s.getItem("qos-style") === "consumer" && s.getItem("qos-style-follows") === "no" && s.getItem("qos-scheme") === "dark");
  const back = app.resolveAppearance(s);
  check("save/resolve round-trips", back.style === "consumer" && back.follows === false && back.scheme === "dark");
}

// --- state helpers -----------------------------------------------------------
{
  const a = state("ide", true, "neutral");
  check("withStyle is an explicit choice (turns Follow off)",
    app.withStyle(a, "consumer").style === "consumer" && app.withStyle(a, "consumer").follows === false);
  const off = app.withFollow(a, false, "expert");
  check("withFollow(false) captures the visible style", off.style === "ide" && off.follows === false, JSON.stringify(off));
  const on = app.withFollow(state("consumer", false, "light"), true, "expert");
  check("withFollow(true) snaps to the tier style", on.style === "ide" && on.follows === true, JSON.stringify(on));
  const sch = app.withScheme(a, "light");
  check("withScheme leaves style/follows alone", sch.style === "ide" && sch.follows === true && sch.scheme === "light");
}
{
  const root = { dataset: {}, style: {} };
  const doc = { documentElement: root, querySelectorAll: () => [] };
  app.applyAppearanceToDocument(state("ide", false, "light"), "expert", doc);
  check("applyAppearanceToDocument sets style/scheme and colorScheme",
    root.dataset.style === "ide" && root.dataset.scheme === "light" && root.style.colorScheme === "light");
  check("appearance never writes tier/packs", root.dataset.tier === undefined && root.dataset.packs === undefined);
}

// --- pre-paint parity --------------------------------------------------------
const html = readFileSync(join(root, "index.html"), "utf8");
const scriptMatch = html.match(/<script>([\s\S]*?)<\/script>/);
check("the pre-paint script exists before the stylesheet",
  !!scriptMatch && html.indexOf("<script>") < html.indexOf("<style>"));
const prePaint = scriptMatch?.[1] ?? "";

function prePaintFor(storage) {
  const de = { dataset: {}, style: {} };
  const context = { localStorage: storage, document: { documentElement: de } };
  vm.runInNewContext(prePaint, context);
  return { tier: de.dataset.tier, style: de.dataset.style, scheme: de.dataset.scheme, colorScheme: de.style.colorScheme };
}

const expRecord = (value) => JSON.stringify({
  v: 1, kind: "qos.experience",
  data: { revision: 1, value, updatedAt: 1, tabId: "tab-a" },
});
const appRecord = (value) => JSON.stringify({
  v: 1, kind: "qos.appearance",
  data: { revision: 1, value, updatedAt: 1, tabId: "tab-a" },
});
const fixtures = [
  ["empty", {}],
  ["simple", { "qos-tier": "simple" }],
  ["advanced", { "qos-tier": "advanced" }],
  ["expert", { "qos-tier": "expert" }],
  ["explicit consumer + light", { "qos-tier": "expert", "qos-style-follows": "no", "qos-style": "consumer", "qos-scheme": "light" }],
  ["follow ignores stored style", { "qos-tier": "expert", "qos-style-follows": "yes", "qos-style": "consumer", "qos-scheme": "dark" }],
  ["invalid values", { "qos-tier": "advanced", "qos-style-follows": "maybe", "qos-style": "neon", "qos-scheme": "sepia" }],
  ["legacy low", { "qos-geek-level": "low" }],
  ["legacy medium", { "qos-geek-level": "medium" }],
  ["legacy other state", { "qos-name": "Ann" }],
  ["versioned records beat legacy keys", {
    "qos-tier": "simple", "qos-style": "ide", "qos-scheme": "dark",
    "qos-experience": expRecord({ tier: "advanced", packs: ["value", "automation"], showAllCommands: true }),
    "qos-appearance": appRecord({ style: "consumer", follows: false, scheme: "light" }),
  }],
  ["versioned appearance follows expert", {
    "qos-tier": "simple",
    "qos-experience": expRecord({ tier: "expert", packs: [], showAllCommands: false }),
    "qos-appearance": appRecord({ style: "consumer", follows: true, scheme: "neutral" }),
  }],
  ["corrupt versioned record falls back to legacy", {
    "qos-tier": "advanced", "qos-style-follows": "no", "qos-style": "ide", "qos-scheme": "light",
    "qos-experience": "{bad", "qos-appearance": appRecord({ style: "consumer", follows: false, scheme: "dark" }),
  }],
];
for (const [label, obj] of fixtures) {
  const s = fake(obj);
  const owner = new settingsOwner.SettingsPreferences({ storage: s, locks: null, now: () => 1, tabId: "tab-a" });
  const exp = owner.loadExperience().experience;
  const look = owner.loadAppearance().appearance;
  const want = {
    tier: exp.tier,
    style: app.effectiveStyle(look, exp.tier),
    scheme: look.scheme,
    colorScheme: look.scheme === "light" ? "light" : "dark",
  };
  const got = prePaintFor(fake(obj));
  check(`pre-paint matches the modules: ${label}`,
    got.tier === want.tier && got.style === want.style && got.scheme === want.scheme && got.colorScheme === want.colorScheme,
    `got ${JSON.stringify(got)} want ${JSON.stringify(want)}`);
}
{
  const throwing = { getItem() { throw new Error("denied"); }, setItem() {}, removeItem() {} };
  const got = prePaintFor(throwing);
  check("pre-paint falls back to Simple/Consumer/Neutral when storage throws",
    got.tier === "simple" && got.style === "consumer" && got.scheme === "neutral", JSON.stringify(got));
}

// --- token sheet audit -------------------------------------------------------
const styleBlock = html.match(/<style>([\s\S]*?)<\/style>/)?.[1] ?? "";
const tokenStart = styleBlock.indexOf("/* qos-appearance-tokens:start */");
const tokenEnd = styleBlock.indexOf("/* qos-appearance-tokens:end */");
check("the token region is marked", tokenStart !== -1 && tokenEnd > tokenStart);
const tokenRegion = styleBlock.slice(tokenStart, tokenEnd);
const tokenRest = styleBlock.slice(0, tokenStart) + styleBlock.slice(tokenEnd + "/* qos-appearance-tokens:end */".length);

for (const sel of [':root', 'html[data-scheme="light"]', 'html[data-scheme="neutral"]', 'html[data-scheme="dark"]',
                   'html[data-style="consumer"]', 'html[data-style="standard"]', 'html[data-style="ide"]']) {
  check(`token region defines ${sel}`, tokenRegion.includes(sel));
}
for (const tok of ["--bg", "--surface", "--panel", "--text", "--muted", "--border", "--input-bg",
                   "--accent-consumer", "--accent-standard", "--accent-ide", "--on-accent-standard",
                   "--radius-md", "--font-ui", "--space-4", "--editor-bg", "--syn-comment", "color-scheme"]) {
  check(`token region defines ${tok}`, tokenRegion.includes(`${tok}:`));
}
const restNoComments = tokenRest.replace(/\/\*[\s\S]*?\*\//g, "");
const colourLiterals = [...restNoComments.matchAll(/#[0-9a-fA-F]{3,8}\b|rgba?\([^)]*\)/g)].map((m) => m[0]);
check("no colour literal survives outside the token region", colourLiterals.length === 0, colourLiterals.slice(0, 8).join(", "));
check("the Simple tier no longer owns background colour",
  !/html\[data-tier="simple"\][^{]*\{[^}]*(?:background|color)\s*:/.test(restNoComments));

const body = html.match(/<body>([\s\S]*?)<\/body>/)?.[1] ?? "";
const colourInline = [...body.matchAll(/style="([^"]*)"/g)].filter((m) => /(?:^|;)\s*(?:color|background|border-color)\s*:/.test(m[1]));
check("no colour inline styles in the body", colourInline.length === 0, colourInline.slice(0, 3).map((m) => m[1]).join(" | "));
check("no onmouseover/out colour swaps", !/onmouseover|onmouseout/.test(body));

const appSrc = readFileSync(join(root, "src", "app.ts"), "utf8");
check("no colour literals in app.ts inline styles",
  !/style\.(?:cssText|color|background|borderColor)\s*=\s*["'][^"']*(?:#[0-9a-fA-F]{3,8}|rgba?\()/.test(appSrc));

const editorSrc = readFileSync(join(root, "src", "rholang-editor.ts"), "utf8")
  .replace(/\/\*[\s\S]*?\*\//g, "")
  .replace(/\/\/.*$/gm, "")
  .replace(/var\([^)]*\)/g, "");
check("editor literals only inside var(--token, fallback)",
  !/#[0-9a-fA-F]{3,8}\b|rgba?\(/.test(editorSrc));

// --- palette + cascade -------------------------------------------------------
function block(sel) {
  const re = new RegExp(sel.replace(/[.*+?^${}()|[\]\\]/g, "\\$&") + "\\s*\\{([^}]*)\\}");
  return re.exec(tokenRegion)?.[1] ?? "";
}
function tokens(text) {
  const out = {};
  for (const m of text.matchAll(/(--[\w-]+)\s*:\s*([^;]+);/g)) out[m[1]] = m[2].trim();
  return out;
}
const rootTokens = tokens(block(":root"));
const schemes = {
  light: tokens(block('html[data-scheme="light"]')),
  neutral: tokens(block('html[data-scheme="neutral"]')),
  dark: tokens(block('html[data-scheme="dark"]')),
};
const styles = {
  consumer: tokens(block('html[data-style="consumer"]')),
  standard: tokens(block('html[data-style="standard"]')),
  ide: tokens(block('html[data-style="ide"]')),
};

function resolveVar(map, value) {
  let v = value;
  for (let i = 0; i < 8; i++) {
    const m = /^var\((--[\w-]+)\)$/.exec(v.trim());
    if (!m) break;
    v = map[m[1]] ?? v;
  }
  return v;
}
function merged(scheme, style) {
  const map = { ...rootTokens, ...schemes[scheme], ...styles[style] };
  for (const k of Object.keys(map)) map[k] = resolveVar(map, map[k]);
  return map;
}
function rgb(hex) {
  const h = hex.trim();
  if (!/^#[0-9a-fA-F]{6}$/.test(h)) return null;
  return [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16) / 255);
}
function lum(hex) {
  const c = rgb(hex);
  if (!c) return null;
  const [r, g, b] = c.map((x) => x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4);
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}
function contrast(a, b) {
  const la = lum(a), lb = lum(b);
  if (la === null || lb === null) return null;
  return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
}

for (const scheme of ["light", "neutral", "dark"]) {
  const map = merged(scheme, "standard");
  const pairs = [
    ["text/bg", map["--text"], map["--bg"]],
    ["text/surface", map["--text"], map["--surface"]],
    ["muted/bg", map["--muted"], map["--bg"]],
    ["muted/surface", map["--muted"], map["--surface"]],
    ["danger/bg", map["--danger"], map["--bg"]],
    ["warning/bg", map["--warning"], map["--bg"]],
    ["success/bg", map["--success"], map["--bg"]],
  ];
  for (const style of ["consumer", "standard", "ide"]) {
    const m = merged(scheme, style);
    pairs.push([`${style} accent/bg`, m["--accent"], m["--bg"]]);
    pairs.push([`${style} accent/surface`, m["--accent"], m["--surface"]]);
    pairs.push([`${style} on-accent/accent`, m["--on-accent"], m["--accent"]]);
  }
  for (const [label, a, b] of pairs) {
    const ratio = contrast(a, b);
    check(`${scheme} ${label} ≥ 4.5:1`, ratio !== null && ratio >= 4.5, `${a} on ${b} = ${ratio?.toFixed(2)}`);
  }
}

// --- the 3×3 cascade --------------------------------------------------------
for (const scheme of ["light", "neutral", "dark"]) {
  for (const style of ["consumer", "standard", "ide"]) {
    const m = merged(scheme, style);
    const wantAccent = schemes[scheme][`--accent-${style}`];
    check(`${style}/${scheme}: accent family`, m["--accent"] === wantAccent, `${m["--accent"]} vs ${wantAccent}`);
    check(`${style}/${scheme}: on-accent family`, m["--on-accent"] === schemes[scheme][`--on-accent-${style}`]);
    if (style === "consumer") {
      check(`${style}/${scheme}: sans UI`, /system-ui|Segoe UI/.test(m["--font-ui"]), m["--font-ui"]);
      check(`${style}/${scheme}: Consumer radius ≥ 10px`, parseFloat(m["--radius-md"]) >= 10, m["--radius-md"]);
    } else {
      check(`${style}/${scheme}: mono UI`, /SF Mono|Fira Code/.test(m["--font-ui"]), m["--font-ui"]);
    }
    if (style === "standard") check(`standard/${scheme}: radius is 6px`, m["--radius-md"] === "6px", m["--radius-md"]);
    if (style === "ide") check(`ide/${scheme}: radius ≤ 4px`, parseFloat(m["--radius-md"]) <= 4, m["--radius-md"]);
    const ratio = contrast(m["--on-accent"], m["--accent"]);
    check(`${style}/${scheme}: on-accent contrast`, ratio !== null && ratio >= 4.5, ratio?.toFixed(2));
  }
}
for (const scheme of ["light", "neutral", "dark"]) {
  const t = schemes[scheme];
  check(`${scheme}: scheme block owns no typography`,
    !/--(?:font|fs|lh|radius)-/.test(Object.keys(t).join(" ")), Object.keys(t).join(","));
}
for (const style of ["consumer", "standard", "ide"]) {
  const t = styles[style];
  const base = ["--bg", "--surface", "--panel", "--text", "--muted", "--border", "--danger", "--warning", "--success"];
  check(`${style}: style block owns no base colours`, base.every((k) => !(k in t)), Object.keys(t).join(","));
}

console.log(failed === 0 ? "\nappearance: all passed" : `\nappearance: ${failed} FAILED`);
process.exit(failed ? 1 : 0);
