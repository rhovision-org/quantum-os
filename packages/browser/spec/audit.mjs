#!/usr/bin/env node
// audit.mjs — traceability and honesty audit for docs/state-management.md.
//
//   node packages/browser/spec/audit.mjs
//   node packages/browser/spec/audit.mjs --write-baseline   (reviewed baseline update)
//
// Checks are deliberately finite (T-CHECK): doc↔registry, locator uniqueness,
// evidence-strength rules, gap links, check metadata, and four source scanners
// (purity, storage keys, mirrors, alias ban). No Babel, no control manifest.

import { build } from "esbuild";
import { existsSync, readFileSync, readdirSync, statSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const ROOT = join(here, "..", "..", "..");
const DOC = "docs/state-management.md";
const BASELINE_PATH = join(here, "baseline.json");

// --- load the typed registry through esbuild ------------------------------

const bundle = await build({
  entryPoints: [join(here, "index.ts")],
  bundle: true,
  format: "esm",
  platform: "node",
  write: false,
});
const spec = await import(
  "data:text/javascript;base64," + Buffer.from(bundle.outputFiles[0].text).toString("base64")
);
const { CLAUSES, CONFORMANCE, GAPS, SCOPE, CHECKS, MANIFEST, PARTICIPATION } = spec;

// --- small helpers ---------------------------------------------------------

const abs = (rel) => join(ROOT, rel);
const fileExists = (rel) => {
  try { return statSync(abs(rel)).isFile(); } catch { return false; }
};
const pathExists = (rel) => existsSync(abs(rel));
const readRel = (rel) => readFileSync(abs(rel), "utf8");

/**
 * Remove comments (and optionally mask string literals), preserving newlines so
 * line numbers stay aligned. A tiny lexer, not a full parser.
 */
export function sanitize(src, { stripStrings = false } = {}) {
  let out = "";
  let i = 0;
  const n = src.length;
  while (i < n) {
    const c = src[i];
    const next = src[i + 1];
    if (c === "/" && next === "/") {
      while (i < n && src[i] !== "\n") { out += " "; i++; }
      continue;
    }
    if (c === "/" && next === "*") {
      out += "  "; i += 2;
      while (i < n && !(src[i] === "*" && src[i + 1] === "/")) {
        out += src[i] === "\n" ? "\n" : " "; i++;
      }
      if (i < n) { out += "  "; i += 2; }
      continue;
    }
    if (c === '"' || c === "'" || c === "`") {
      const quote = c;
      out += stripStrings ? " " : c;
      i++;
      while (i < n) {
        const ch = src[i];
        if (ch === "\\" && i + 1 < n) {
          out += stripStrings ? (src[i + 1] === "\n" ? "\n " : "  ") : ch + src[i + 1];
          i += 2;
          continue;
        }
        if (ch === quote) {
          out += stripStrings ? " " : ch;
          i++;
          break;
        }
        out += stripStrings ? (ch === "\n" ? "\n" : " ") : ch;
        i++;
      }
      continue;
    }
    out += c;
    i++;
  }
  return out;
}

const lineAt = (src, index) => src.slice(0, index).split("\n").length;

function walk(relDir, exts) {
  const out = [];
  if (!pathExists(relDir)) return out;
  const st = statSync(abs(relDir));
  if (st.isFile()) {
    if (exts.some((e) => relDir.endsWith(e))) out.push(relDir);
    return out;
  }
  const entries = readdirSync(abs(relDir), { withFileTypes: true })
    .sort((a, b) => a.name.localeCompare(b.name));
  for (const ent of entries) {
    if (ent.name === "node_modules" || ent.name === "dist" || ent.name === ".git") continue;
    const rel = `${relDir}/${ent.name}`;
    if (ent.isDirectory()) out.push(...walk(rel, exts));
    else if (exts.some((e) => ent.name.endsWith(e))) out.push(rel);
  }
  return out;
}

function locatorStatus(locator, exists = fileExists, read = readRel) {
  if (!locator || typeof locator.file !== "string" || typeof locator.contains !== "string"
      || !locator.file || !locator.contains) {
    return { ok: false, reason: "malformed locator" };
  }
  if (!exists(locator.file)) return { ok: false, reason: `missing file ${locator.file}` };
  let text;
  try { text = read(locator.file); } catch { return { ok: false, reason: `unreadable ${locator.file}` }; }
  const count = text.split(locator.contains).length - 1;
  if (count !== 1) {
    return { ok: false, reason: `${locator.file} literal occurs ${count} times (must be 1): ${JSON.stringify(locator.contains)}` };
  }
  return { ok: true };
}

// --- source scanners (pure helpers; also self-tested) ----------------------

const AMBIENT_RULES = [
  ["storage", /\b(?:localStorage|sessionStorage|indexedDB)\b/g],
  ["network", /\b(?:fetch|XMLHttpRequest|WebSocket|RTCPeerConnection|EventSource)\b/g],
  ["clock-random", /\b(?:Date\.now|Math\.random|performance\.now)\b|\bnew\s+Date\s*\(\s*\)/g],
  ["crypto", /\bcrypto\.(?:getRandomValues|subtle)\b/g],
  ["dom", /\b(?:window|document)\b/g],
];

export function purityFindingsForSource(relFile, src, config) {
  const findings = [];
  const noComments = sanitize(src, { stripStrings: false });
  const masked = sanitize(src, { stripStrings: true });
  const rawLines = src.split("\n");

  const importRe = /\b(?:import|export)\s[^;]*?\bfrom\s*["']([^"']+)["']|\bimport\s*\(\s*["']([^"']+)["']\s*\)/g;
  for (const m of noComments.matchAll(importRe)) {
    const source = m[1] ?? m[2];
    if (config.forbiddenPureImports.includes(source)) {
      const line = lineAt(src, m.index ?? 0);
      findings.push({
        rule: "forbidden-import",
        detail: source,
        file: relFile,
        lineText: (rawLines[line - 1] ?? "").trim(),
      });
    }
  }

  for (const [rule, re] of AMBIENT_RULES) {
    re.lastIndex = 0;
    for (const m of masked.matchAll(re)) {
      const line = lineAt(src, m.index ?? 0);
      findings.push({
        rule,
        detail: m[0],
        file: relFile,
        lineText: (rawLines[line - 1] ?? "").trim(),
      });
    }
  }

  const lines = masked.split("\n");
  for (let i = 0; i < lines.length; i++) {
    if (/^(?:export\s+)?(?:let|var)\s+[A-Za-z_$]/.test(lines[i])) {
      findings.push({
        rule: "mutable-top-level",
        detail: lines[i].trim().split(/\s+/).slice(0, 2).join(" "),
        file: relFile,
        lineText: (rawLines[i] ?? "").trim(),
      });
    }
  }
  return findings;
}

function parseStorageArg(src, start, consts) {
  let i = start;
  while (i < src.length && /\s/.test(src[i])) i++;
  const ch = src[i];
  if (ch === '"' || ch === "'") {
    const quote = ch;
    let value = "";
    i++;
    while (i < src.length && src[i] !== quote) {
      if (src[i] === "\\" && i + 1 < src.length) { value += src[i + 1]; i += 2; }
      else { value += src[i]; i++; }
    }
    if (src[i] !== quote) return { ok: false, raw: src.slice(start, Math.min(start + 40, src.length)).trim() };
    return { ok: true, key: value };
  }
  if (ch === "`") {
    let value = "";
    i++;
    let dynamic = false;
    while (i < src.length && src[i] !== "`") {
      if (src[i] === "\\" && i + 1 < src.length) { value += src[i + 1]; i += 2; continue; }
      if (src[i] === "$" && src[i + 1] === "{") {
        dynamic = true;
        // skip to matching }
        let depth = 1;
        i += 2;
        while (i < src.length && depth > 0) {
          if (src[i] === "{") depth++;
          else if (src[i] === "}") depth--;
          i++;
        }
        continue;
      }
      value += src[i];
      i++;
    }
    if (src[i] !== "`") return { ok: false, raw: src.slice(start, Math.min(start + 40, src.length)).trim() };
    return { ok: true, key: dynamic ? `${value}*` : value };
  }
  // Expression until top-level , or )
  let depth = 0;
  let expr = "";
  while (i < src.length) {
    const c = src[i];
    if (c === "(" || c === "[" || c === "{") depth++;
    else if (c === ")" || c === "]" || c === "}") {
      if (depth === 0) break;
      depth--;
    } else if (c === "," && depth === 0) break;
    expr += c;
    i++;
  }
  expr = expr.trim();
  if (/^[A-Za-z_$][\w$]*$/.test(expr) && Object.hasOwn(consts, expr)) {
    return { ok: true, key: consts[expr] };
  }
  return { ok: false, raw: expr };
}

const keyMatches = (pattern, key) =>
  pattern.endsWith("*") ? key.startsWith(pattern.slice(0, -1)) : key === pattern;

export function storageFindingsForSource(relFile, src, scopeConfig) {
  const findings = [];
  const noComments = sanitize(src, { stripStrings: false });
  const rawLines = src.split("\n");
  const consts = {};
  const constRe = /\b(?:const|let)\s+([A-Za-z_$][\w$]*)\s*=\s*(?:"([^"]*)"|'([^']*)')/g;
  for (const m of noComments.matchAll(constRe)) consts[m[1]] = m[2] ?? m[3];

  const callRe = /(localStorage|sessionStorage)\.(getItem|setItem|removeItem)\(/g;
  for (const m of noComments.matchAll(callRe)) {
    const line = lineAt(src, m.index ?? 0);
    const arg = parseStorageArg(noComments, (m.index ?? 0) + m[0].length, consts);
    const lineText = (rawLines[line - 1] ?? "").trim();
    if (!arg.ok) {
      findings.push({
        rule: "unresolved-key", detail: arg.raw, file: relFile, lineText,
      });
      continue;
    }
    const matching = scopeConfig.storageKeys.filter((s) => keyMatches(s.pattern, arg.key));
    if (matching.length === 0) {
      findings.push({
        rule: "unregistered-key", detail: arg.key, file: relFile, lineText,
      });
      continue;
    }
    if (!matching.some((s) => s.owners.includes(relFile))) {
      findings.push({
        rule: "undeclared-owner",
        detail: `${arg.key} not owned by ${relFile}`,
        file: relFile,
        lineText,
      });
    }
  }
  return findings;
}

export function mirrorFindingsForScope(scopeConfig, exists = fileExists, read = readRel) {
  const findings = [];
  for (const pair of scopeConfig.mirrors) {
    const keyBase = `${pair.canonical}|${pair.port}`;
    if (!exists(pair.canonical)) {
      findings.push({ key: `mirrors|${keyBase}|missing canonical`, detail: `missing canonical ${pair.canonical}` });
    }
    if (!exists(pair.port)) {
      findings.push({ key: `mirrors|${keyBase}|missing port`, detail: `missing port ${pair.port}` });
    }
    if (!pair.parityTest) {
      findings.push({ key: `mirrors|${keyBase}|no parity test`, detail: `no parity test registered for ${keyBase}` });
    } else {
      const st = locatorStatus(pair.parityTest, exists, read);
      if (!st.ok) {
        findings.push({ key: `mirrors|${keyBase}|bad parity locator`, detail: st.reason });
      }
    }
  }
  return findings;
}

export function manifestFindingsFor(manifest, scopeConfig, exists = fileExists, read = readRel) {
  const findings = [];
  const push = (rule, detail) => findings.push({ key: `state-manifest|${rule}|${detail}`, detail });
  if (!manifest || typeof manifest !== "object") {
    push("malformed", "manifest missing");
    return findings;
  }
  const owners = Array.isArray(manifest.stateOwners) ? manifest.stateOwners : [];
  const records = Array.isArray(manifest.records) ? manifest.records : [];
  const surfaces = Array.isArray(manifest.surfaces) ? manifest.surfaces : [];
  const ownerIds = new Set();
  const recordKinds = new Set();
  const surfaceIds = new Set();
  const validClasses = ["authoritative-domain", "persisted-replica", "transport-session", "derived", "ephemeral-ui", "async-job"];
  const validScopes = ["per-room", "per-browser", "per-daemon", "signaling", "chain"];

  for (const rec of records) {
    if (!rec || typeof rec !== "object") { push("malformed-record", String(rec)); continue; }
    if (!rec.kind || recordKinds.has(rec.kind)) push("record-kind", `missing or duplicate kind ${rec.kind ?? "(empty)"}`);
    recordKinds.add(rec.kind);
    if (!Number.isSafeInteger(rec.version) || rec.version < 1) push("record-version", `${rec.kind}: bad version ${rec.version}`);
    if (typeof rec.atomicUnit !== "string" || !rec.atomicUnit.trim()) push("record-atomic-unit", `${rec.kind}: missing atomicUnit`);
    if (!rec.ownerFile || !exists(rec.ownerFile)) push("record-owner", `${rec.kind}: missing ownerFile ${rec.ownerFile ?? ""}`);
    const keySpec = (scopeConfig.storageKeys ?? []).find((k) => k.pattern === rec.keyPattern);
    if (!keySpec) push("record-key-pattern", `${rec.kind}: keyPattern ${rec.keyPattern ?? ""} is not registered`);
    else if (rec.ownerFile && !(keySpec.owners ?? []).includes(rec.ownerFile)) {
      push("record-key-owner", `${rec.kind}: owner ${rec.ownerFile} is not an owner of ${rec.keyPattern}`);
    }
    const loc = locatorStatus(rec.locator, exists, read);
    if (!loc.ok) push("record-locator", `${rec.kind}: ${loc.reason}`);
  }

  for (const surf of surfaces) {
    if (!surf || typeof surf !== "object") { push("malformed-surface", String(surf)); continue; }
    if (!surf.id || surfaceIds.has(surf.id)) push("surface-id", `missing or duplicate surface id ${surf.id ?? "(empty)"}`);
    surfaceIds.add(surf.id);
    if (!surf.ownerFile || !exists(surf.ownerFile)) push("surface-owner", `${surf.id}: missing ownerFile ${surf.ownerFile ?? ""}`);
    const proj = locatorStatus(surf.projection, exists, read);
    if (!proj.ok) push("surface-projection", `${surf.id}: ${proj.reason}`);
    const scenarios = Array.isArray(surf.scenarios) ? surf.scenarios : [];
    if (scenarios.length === 0) push("surface-scenarios", `${surf.id}: no scenarios`);
    for (const [i, loc] of scenarios.entries()) {
      const st = locatorStatus(loc, exists, read);
      if (!st.ok) push("surface-scenario-locator", `${surf.id}[${i}]: ${st.reason}`);
      else if (!loc.file.startsWith("packages/browser/test/")) {
        push("surface-scenario-scope", `${surf.id}[${i}]: ${loc.file} is not a test locator`);
      }
    }
  }

  for (const owner of owners) {
    if (!owner || typeof owner !== "object") { push("malformed-owner", String(owner)); continue; }
    if (!owner.id || ownerIds.has(owner.id)) push("owner-id", `missing or duplicate owner id ${owner.id ?? "(empty)"}`);
    ownerIds.add(owner.id);
    if (!owner.file || !exists(owner.file)) push("owner-file", `${owner.id}: missing file ${owner.file ?? ""}`);
    if (!owner.cell) push("owner-cell", `${owner.id}: missing cell`);
    if (!validScopes.includes(owner.scope)) push("owner-scope", `${owner.id}: bad scope ${owner.scope}`);
    if (!validClasses.includes(owner.stateClass)) push("owner-class", `${owner.id}: bad stateClass ${owner.stateClass}`);
    for (const k of owner.records ?? []) if (!recordKinds.has(k)) push("owner-record-ref", `${owner.id}: unknown record ${k}`);
    for (const s of owner.surfaces ?? []) if (!surfaceIds.has(s)) push("owner-surface-ref", `${owner.id}: unknown surface ${s}`);
  }
  return findings;
}

export function participationFindingsFor(participation, manifest, exists = fileExists, read = readRel) {
  const findings = [];
  const push = (rule, detail) => findings.push({ key: `participation|${rule}|${detail}`, detail });
  if (!Array.isArray(participation)) { push("malformed", "participation registry missing"); return findings; }
  const moduleIds = new Set();
  const requirementIds = new Set();
  const storyIds = new Set();
  const manifestSurfaces = new Set((manifest?.surfaces ?? []).map((s) => s.id));
  const coveredSurfaces = new Set();
  const levels = ["simple", "advanced", "expert"];

  for (const mod of participation) {
    if (!mod || typeof mod !== "object") { push("malformed-module", String(mod)); continue; }
    if (!mod.id || moduleIds.has(mod.id)) push("module-id", `missing or duplicate module id ${mod.id ?? "(empty)"}`);
    moduleIds.add(mod.id);
    if (!mod.title) push("module-title", `${mod.id}: missing title`);
    if (typeof mod.justification !== "string" || mod.justification.trim().length < 40) {
      push("module-justification", `${mod.id}: missing design justification`);
    }
    const requirements = Array.isArray(mod.requirements) ? mod.requirements : [];
    if (requirements.length === 0) push("module-requirements", `${mod.id}: no requirements`);
    const reqIds = new Set();
    for (const req of requirements) {
      if (!req || typeof req.id !== "string" || !req.id) { push("requirement-id", `${mod.id}: malformed requirement`); continue; }
      if (requirementIds.has(req.id)) push("requirement-duplicate", `duplicate requirement ${req.id}`);
      requirementIds.add(req.id);
      reqIds.add(req.id);
      if (typeof req.text !== "string" || !req.text.trim()) push("requirement-text", `${req.id}: missing text`);
    }
    const stories = Array.isArray(mod.stories) ? mod.stories : [];
    const seenLevels = new Set();
    for (const story of stories) {
      if (!story || typeof story !== "object") { push("malformed-story", `${mod.id}: ${String(story)}`); continue; }
      if (!story.id || storyIds.has(story.id)) push("story-id", `missing or duplicate story id ${story.id ?? "(empty)"}`);
      storyIds.add(story.id);
      if (!levels.includes(story.level)) push("story-level", `${story.id}: bad level ${story.level}`);
      if (seenLevels.has(story.level)) push("story-level-duplicate", `${mod.id}: duplicate ${story.level} story`);
      seenLevels.add(story.level);
      if (typeof story.statement !== "string" || story.statement.trim().length < 20) {
        push("story-statement", `${story.id}: missing user story statement`);
      }
      const ids = Array.isArray(story.requirementIds) ? story.requirementIds : [];
      if (ids.length === 0) push("story-requirements", `${story.id}: no requirementIds`);
      for (const rid of ids) {
        if (!reqIds.has(rid)) push("story-requirement-ref", `${story.id}: unknown requirement ${rid}`);
      }
      const loc = story.test;
      const st = locatorStatus(loc, exists, read);
      if (!st.ok) push("story-test-locator", `${story.id}: ${st.reason}`);
      else if (!loc.file.startsWith("packages/browser/test/ux/") || !loc.file.endsWith(".spec.mjs")) {
        push("story-test-scope", `${story.id}: ${loc.file} is not a real-browser UX spec`);
      }
    }
    for (const level of levels) {
      if (!seenLevels.has(level)) push("story-level-missing", `${mod.id}: missing ${level} story`);
    }
    const surfaces = Array.isArray(mod.surfaces) ? mod.surfaces : [];
    if (surfaces.length === 0) push("module-surfaces", `${mod.id}: no surfaces`);
    for (const sid of surfaces) {
      if (!manifestSurfaces.has(sid)) push("module-surface-ref", `${mod.id}: unknown manifest surface ${sid}`);
      coveredSurfaces.add(sid);
    }
  }
  for (const sid of manifestSurfaces) {
    if (!coveredSurfaces.has(sid)) push("surface-unmapped", `manifest surface ${sid} belongs to no participation module`);
  }
  return findings;
}

export function aliasFindingsForSource(relFile, src, config) {
  const findings = [];
  const masked = sanitize(src, { stripStrings: true });
  const rawLines = src.split("\n");
  const lines = masked.split("\n");
  const regexes = config.patterns.map((p) => new RegExp(p));
  for (let i = 0; i < lines.length; i++) {
    const matched = regexes.findIndex((re) => re.test(lines[i]));
    if (matched >= 0) {
      findings.push({
        key: `alias-ban|${relFile}|${config.patterns[matched]}|${(rawLines[i] ?? "").trim()}`,
        detail: `alias anchor matches ${config.patterns[matched]}`,
        file: relFile,
        lineText: (rawLines[i] ?? "").trim(),
      });
    }
  }
  return findings;
}

// --- self-tests (fixtures) -------------------------------------------------

function runSelfTests() {
  const failures = [];
  const check = (name, cond) => { if (!cond) failures.push(name); };

  // purity: comments/strings don't trigger; real calls/declarations do.
  const pureConfig = { forbiddenPureImports: ["./app.js"] };
  check("purity clean", purityFindingsForSource("a.ts",
    sanitize("// document.cookie and Date.now() in a comment\nexport const x = 1;\n"),
    pureConfig).length === 0);
  check("purity ambient", purityFindingsForSource("a.ts", "export const x = Date.now();", pureConfig).length === 1);
  check("purity mutable", purityFindingsForSource("a.ts", "let x = 1;", pureConfig).length === 1);
  check("purity import", purityFindingsForSource("a.ts", 'import { x } from "./app.js";', pureConfig).length === 1);
  check("purity comment stripped", purityFindingsForSource("a.ts", "// localStorage\nexport const x = 1;", pureConfig).length === 0);

  // storage keys
  const storageConfig = {
    storageKeys: [
      { pattern: "qos-name", owners: ["a.ts"] },
      { pattern: "qos-lemmas-*", owners: ["a.ts"] },
    ],
  };
  check("storage literal ok", storageFindingsForSource("a.ts", 'localStorage.setItem("qos-name", "x");', storageConfig).length === 0);
  check("storage template prefix ok", storageFindingsForSource("a.ts", "localStorage.setItem(`qos-lemmas-${id}`, x);", storageConfig).length === 0);
  check("storage const ok", storageFindingsForSource("a.ts", 'const K = "qos-name"; localStorage.getItem(K);', storageConfig).length === 0);
  check("storage unregistered", storageFindingsForSource("a.ts", 'localStorage.setItem("qos-other", "x");', storageConfig).length === 1);
  check("storage wrong owner", storageFindingsForSource("b.ts", 'localStorage.setItem("qos-name", "x");', storageConfig).length === 1);
  check("storage unresolved", storageFindingsForSource("a.ts", "localStorage.getItem(makeKey(id));", storageConfig).length === 1);

  // mirrors
  const mirrorCfg = { mirrors: [{ canonical: "c.ts", port: "p.mjs", parityTest: { file: "t.mjs", contains: "TOKEN" } }] };
  const files = { "c.ts": "x", "p.mjs": "y", "t.mjs": "TOKEN" };
  const fakeExists = (p) => Object.hasOwn(files, p);
  const fakeRead = (p) => files[p];
  check("mirror ok", mirrorFindingsForScope(mirrorCfg, fakeExists, fakeRead).length === 0);
  check("mirror missing port", mirrorFindingsForScope(
    { mirrors: [{ canonical: "c.ts", port: "missing.mjs", parityTest: null }] },
    fakeExists, fakeRead).length === 2);
  check("mirror ambiguous locator", mirrorFindingsForScope(
    { mirrors: [{ canonical: "c.ts", port: "p.mjs", parityTest: { file: "t.mjs", contains: "T" } }] },
    fakeExists, fakeRead).length === 0); // "T" occurs once in "TOKEN"
  check("mirror locator twice", mirrorFindingsForScope(
    { mirrors: [{ canonical: "c.ts", port: "p.mjs", parityTest: { file: "t.mjs", contains: "TOKEN" } }] },
    (p) => p === "c.ts" || p === "p.mjs" || p === "t.mjs",
    (p) => (p === "t.mjs" ? "TOKEN TOKEN" : "x")).length === 1);

  // state manifest
  const fakeManifest = {
    stateOwners: [{ id: "x", file: "o.ts", cell: "x", scope: "per-room",
      stateClass: "authoritative-domain", records: ["k"], surfaces: ["s"] }],
    records: [{ kind: "k", keyPattern: "qos-x-*", version: 1, atomicUnit: "unit", ownerFile: "o.ts",
      locator: { file: "d.ts", contains: "SPEC" } }],
    surfaces: [{ id: "s", ownerFile: "o.ts", projection: { file: "d.ts", contains: "PROJ" },
      scenarios: [{ file: "packages/browser/test/state/t.test.mjs", contains: "SCEN" }] }],
  };
  const manifestFiles = {
    "o.ts": "", "d.ts": "SPEC PROJ", "packages/browser/test/state/t.test.mjs": "SCEN",
  };
  const mExists = (p) => Object.hasOwn(manifestFiles, p);
  const mRead = (p) => manifestFiles[p];
  const mScope = { storageKeys: [{ pattern: "qos-x-*", owners: ["o.ts"] }] };
  check("manifest clean", manifestFindingsFor(fakeManifest, mScope, mExists, mRead).length === 0);
  check("manifest missing owner", manifestFindingsFor(
    { ...fakeManifest, stateOwners: [{ ...fakeManifest.stateOwners[0], file: "missing.ts" }] },
    mScope, mExists, mRead).length === 1);
  check("manifest unregistered record key", manifestFindingsFor(
    { ...fakeManifest, records: [{ ...fakeManifest.records[0], keyPattern: "qos-other-*" }] },
    mScope, mExists, mRead).length === 1);
  check("manifest missing scenario", manifestFindingsFor(
    { ...fakeManifest, surfaces: [{ ...fakeManifest.surfaces[0], scenarios: [] }] },
    mScope, mExists, mRead).length === 1);
  check("manifest duplicate owner", manifestFindingsFor(
    { ...fakeManifest, stateOwners: [fakeManifest.stateOwners[0], fakeManifest.stateOwners[0]] },
    mScope, mExists, mRead).length === 1);

  // alias ban
  const aliasCfg = { patterns: ["^\\s*let\\s+activeRoom\\b", "^\\s*function\\s+setActiveRoom\\b"] };
  check("alias clean", aliasFindingsForSource("a.ts", "const activeRoom = 1;", aliasCfg).length === 0);
  check("alias match", aliasFindingsForSource("a.ts", "let activeRoom!: RoomContext;", aliasCfg).length === 1);
  check("alias comment ignored", aliasFindingsForSource("a.ts", "// let activeRoom!: RoomContext;", aliasCfg).length === 0);

  // participation
  const pSpecFile = "packages/browser/test/ux/p.spec.mjs";
  const pFiles = {
    [pSpecFile]: "SIMPLE_STORY\nADV_STORY\nEXP_STORY",
  };
  const pExists = (p) => Object.hasOwn(pFiles, p);
  const pRead = (p) => pFiles[p];
  const pStory = (id, level, marker) => ({
    id, level, requirementIds: ["R-1"], statement: `As a ${level} user I can take part in the room.`,
    test: { file: pSpecFile, contains: marker },
  });
  const pMod = {
    id: "m", title: "Module",
    justification: "This module exists because a person must be able to take part in a room.",
    requirements: [{ id: "R-1", text: "The action works." }],
    surfaces: ["s"],
    stories: [
      pStory("S", "simple", "SIMPLE_STORY"),
      pStory("A", "advanced", "ADV_STORY"),
      pStory("E", "expert", "EXP_STORY"),
    ],
  };
  const pManifest = { surfaces: [{ id: "s" }] };
  check("participation clean", participationFindingsFor([pMod], pManifest, pExists, pRead).length === 0);
  check("participation missing level", participationFindingsFor(
    [{ ...pMod, stories: pMod.stories.slice(0, 2) }], pManifest, pExists, pRead).some((f) => f.key.includes("story-level-missing")));
  check("participation bad test locator", participationFindingsFor(
    [{ ...pMod, stories: [{ ...pMod.stories[0], test: { file: pSpecFile, contains: "MISSING" } }, pMod.stories[1], pMod.stories[2]] }],
    pManifest, pExists, pRead).some((f) => f.key.includes("story-test-locator")));
  check("participation missing story file", participationFindingsFor(
    [{ ...pMod, stories: [{ ...pMod.stories[0], test: { file: "packages/browser/test/state/x.test.mjs", contains: "SIMPLE_STORY" } }, pMod.stories[1], pMod.stories[2]] }],
    pManifest,
    (p) => pExists(p) || p === "packages/browser/test/state/x.test.mjs",
    (p) => p === "packages/browser/test/state/x.test.mjs" ? "SIMPLE_STORY" : pRead(p),
  ).some((f) => f.key.includes("story-test-scope")));
  check("participation unmapped surface", participationFindingsFor(
    [pMod], { surfaces: [{ id: "s" }, { id: "other" }] }, pExists, pRead).some((f) => f.key.includes("surface-unmapped")));

  return failures;
}

// --- run the source checks -------------------------------------------------

function fileCheck(checkId, findings, scanned, unit) {
  const unique = [];
  const seen = new Set();
  for (const f of findings) {
    const key = f.key ?? `${checkId}|${f.file ?? ""}|${f.rule ?? ""}|${f.detail ?? ""}|${f.lineText ?? ""}`;
    if (seen.has(key)) continue;
    seen.add(key);
    unique.push({ ...f, key });
  }
  return { checkId, findings: unique, scanned, unit };
}

function runSourceChecks() {
  const results = new Map();

  // purity
  {
    const findings = [];
    for (const rel of SCOPE.pureModules) {
      findings.push(...purityFindingsForSource(rel, readRel(rel), SCOPE));
    }
    results.set("purity", fileCheck("purity", findings, SCOPE.pureModules.length, "module(s)"));
  }

  // storage-keys
  {
    const files = SCOPE.storageScanRoots.flatMap((r) => walk(r, [".ts", ".js", ".mjs"]));
    const findings = [];
    for (const rel of files) findings.push(...storageFindingsForSource(rel, readRel(rel), SCOPE));
    results.set("storage-keys", fileCheck("storage-keys", findings, files.length, "file(s)"));
  }

  // mirrors
  {
    const findings = mirrorFindingsForScope(SCOPE);
    results.set("mirrors", fileCheck("mirrors", findings, SCOPE.mirrors.length, "pair(s)"));
  }

  // state-manifest
  {
    const findings = manifestFindingsFor(MANIFEST, SCOPE);
    const total = (MANIFEST.stateOwners?.length ?? 0) + (MANIFEST.records?.length ?? 0) + (MANIFEST.surfaces?.length ?? 0);
    results.set("state-manifest", fileCheck("state-manifest", findings, total, "manifest entry(ies)"));
  }

  // alias-ban
  {
    const files = SCOPE.aliasBan.paths.flatMap((r) => walk(r, [".ts", ".js"])).filter((f) => !f.endsWith(".d.ts"));
    const findings = [];
    for (const rel of files) findings.push(...aliasFindingsForSource(rel, readRel(rel), SCOPE.aliasBan));
    results.set("alias-ban", fileCheck("alias-ban", findings, files.length, "file(s)"));
  }

  // participation
  {
    const findings = participationFindingsFor(PARTICIPATION, MANIFEST);
    const stories = (PARTICIPATION ?? []).reduce((n, m) => n + (m.stories?.length ?? 0), 0);
    results.set("participation", fileCheck("participation", findings, stories, "story(ies)"));
  }

  return results;
}

// --- audit the document + registry ----------------------------------------

const errors = [];
const fail = (msg) => errors.push(msg);

const selfTestFailures = runSelfTests();
for (const f of selfTestFailures) fail(`self-test failed: ${f}`);

const checkResults = runSourceChecks();
for (const [id, r] of checkResults) {
  if (r.scanned === 0) fail(`check ${id}: scanned 0 ${r.unit} (a scanner matching nothing is a failure)`);
}

// 1. Document headings ↔ registry clauses (T-BIDIR, T-ID)
let docText = "";
try { docText = readRel(DOC); } catch { fail(`missing document ${DOC}`); }
const headings = [];
const headingRe = /^###\s+([A-Z]{1,2}-[A-Z0-9-]+)\s+·\s+(.+?)\s*$/gm;
for (const m of docText.matchAll(headingRe)) headings.push({ id: m[1], title: m[2] });

const clauseById = new Map();
for (const c of CLAUSES) {
  if (clauseById.has(c.id)) fail(`duplicate registry clause ${c.id}`);
  clauseById.set(c.id, c);
  if (!c.id.startsWith(`${c.group}-`)) fail(`clause ${c.id}: group ${c.group} does not match id prefix`);
  if (!["L", "P", "U", "C", "T"].includes(c.group)) fail(`clause ${c.id}: bad group ${c.group}`);
}
for (const r of SCOPE.retiredClauseIds ?? []) {
  if (clauseById.has(r)) fail(`retired clause id ${r} is still in CLAUSES`);
  if (headings.some((h) => h.id === r)) fail(`retired clause id ${r} still has a document heading`);
}
if (new Set(SCOPE.retiredClauseIds ?? []).size !== (SCOPE.retiredClauseIds ?? []).length) {
  fail("duplicate retired clause id");
}

const headingById = new Map();
for (const h of headings) {
  if (headingById.has(h.id)) fail(`duplicate document heading ${h.id}`);
  headingById.set(h.id, h);
  if (!clauseById.has(h.id)) fail(`document heading ${h.id} is not in the registry`);
  else if (clauseById.get(h.id).title !== h.title) {
    fail(`title mismatch for ${h.id}: doc ${JSON.stringify(h.title)} vs registry ${JSON.stringify(clauseById.get(h.id).title)}`);
  }
}
for (const c of CLAUSES) {
  if (!headingById.has(c.id)) fail(`registry clause ${c.id} has no document heading`);
}

// 2. Locator resolution (T-LOCATE)
const seenLocators = [];
const addLocator = (loc, label) => {
  const st = locatorStatus(loc);
  if (!st.ok) fail(`${label}: ${st.reason}`);
  seenLocators.push(label);
};
for (const rec of CONFORMANCE) {
  for (const [i, loc] of (rec.locators ?? []).entries()) addLocator(loc, `conformance ${rec.clauseId} locator[${i}]`);
}
for (const g of GAPS) {
  addLocator(g.locator, `gap ${g.id} locator`);
}
for (const pair of SCOPE.mirrors) {
  if (pair.parityTest) addLocator(pair.parityTest, `mirror ${pair.canonical}↔${pair.port} parityTest`);
}

// 3. Checks + scopes metadata (T-CHECK)
const checkById = new Map();
for (const chk of CHECKS) {
  if (checkById.has(chk.id)) fail(`duplicate check id ${chk.id}`);
  checkById.set(chk.id, chk);
  if (!["whole-clause", "partial"].includes(chk.coverage)) fail(`check ${chk.id}: bad coverage ${chk.coverage}`);
  if (!Array.isArray(chk.covers)) fail(`check ${chk.id}: covers must be an array`);
  for (const cid of chk.covers ?? []) {
    if (!clauseById.has(cid)) fail(`check ${chk.id}: covers unknown clause ${cid}`);
  }
  for (const p of chk.scope ?? []) {
    if (!pathExists(p)) fail(`check ${chk.id}: scope path missing ${p}`);
  }
  for (const ex of chk.exemptions ?? []) {
    if (!ex.reason || !ex.owner || !Array.isArray(ex.paths) || ex.paths.length === 0) {
      fail(`check ${chk.id}: exemption must name reason, owner and paths`);
    } else {
      for (const p of ex.paths) if (!pathExists(p)) fail(`check ${chk.id}: exemption path missing ${p}`);
    }
  }
}
for (const id of checkResults.keys()) {
  if (!checkById.has(id)) fail(`source check ${id} has no CheckSpec`);
}
for (const id of checkById.keys()) {
  if (!checkResults.has(id)) fail(`CheckSpec ${id} has no scanner`);
}

for (const rel of SCOPE.pureModules) if (!fileExists(rel)) fail(`pure module missing: ${rel}`);
for (const rel of SCOPE.forbiddenPureImports) {
  if (!rel.endsWith(".js") && !rel.endsWith(".ts")) fail(`forbidden import specifier suspicious: ${rel}`);
}
for (const rel of SCOPE.storageScanRoots) if (!pathExists(rel)) fail(`storage scan root missing: ${rel}`);
const keyPatterns = new Set();
for (const k of SCOPE.storageKeys) {
  if (!k.pattern || !k.role || !Array.isArray(k.owners) || k.owners.length === 0) {
    fail(`storage key spec malformed for ${k.pattern ?? "(empty)"}`);
  }
  if (keyPatterns.has(k.pattern)) fail(`duplicate storage key pattern ${k.pattern}`);
  keyPatterns.add(k.pattern);
  if (!["per-room", "per-browser", "session"].includes(k.scope)) fail(`storage key ${k.pattern}: bad scope`);
  for (const o of k.owners ?? []) if (!fileExists(o)) fail(`storage key ${k.pattern}: owner missing ${o}`);
}
for (const pair of SCOPE.mirrors) {
  if (!pair.canonical || !pair.port || !pair.note) fail(`mirror spec malformed for ${pair.canonical ?? "?"}`);
}
for (const p of SCOPE.aliasBan.paths) if (!pathExists(p)) fail(`alias ban path missing: ${p}`);
if (!SCOPE.aliasBan.patterns?.length) fail("alias ban has no patterns");
for (const p of SCOPE.aliasBan.patterns ?? []) {
  try { new RegExp(p); } catch { fail(`alias ban bad pattern ${p}`); }
}

// 4. Gaps (T-GAP)
const gapById = new Map();
for (const g of GAPS) {
  if (gapById.has(g.id)) fail(`duplicate gap id ${g.id}`);
  gapById.set(g.id, g);
  if (!g.summary || !g.consequence) fail(`gap ${g.id}: missing summary/consequence`);
  if (!Array.isArray(g.clauses) || g.clauses.length === 0) fail(`gap ${g.id}: no clauses`);
  for (const cid of g.clauses ?? []) {
    if (!clauseById.has(cid)) fail(`gap ${g.id}: unknown clause ${cid}`);
  }
}

// 5. Conformance records (T-EVIDENCE)
const conformanceByClause = new Map();
for (const rec of CONFORMANCE) {
  if (conformanceByClause.has(rec.clauseId)) fail(`duplicate conformance record for ${rec.clauseId}`);
  conformanceByClause.set(rec.clauseId, rec);
  if (!clauseById.has(rec.clauseId)) fail(`conformance references unknown clause ${rec.clauseId}`);
  if (!["met", "partial", "violated", "unverified"].includes(rec.verdict)) {
    fail(`conformance ${rec.clauseId}: unknown verdict ${rec.verdict}`);
  }
  if (!["check", "test", "inspection", "proof"].includes(rec.kind)) {
    fail(`conformance ${rec.clauseId}: unknown evidence kind ${rec.kind}`);
  }
}
for (const c of CLAUSES) {
  if (!conformanceByClause.has(c.id)) fail(`clause ${c.id} has no conformance record`);
}
for (const rec of CONFORMANCE) {
  const linkedGaps = GAPS.filter((g) => g.clauses.includes(rec.clauseId));
  if (rec.verdict === "violated") {
    if (linkedGaps.length === 0) fail(`conformance ${rec.clauseId}: violated requires an open gap record`);
  } else if (rec.verdict === "partial") {
    if (!rec.note) fail(`conformance ${rec.clauseId}: partial requires a note`);
    if ((rec.locators ?? []).length === 0 && linkedGaps.length === 0) {
      fail(`conformance ${rec.clauseId}: partial requires locators or a linked gap`);
    }
  } else if (rec.verdict === "met") {
    if (linkedGaps.length > 0) fail(`conformance ${rec.clauseId}: met with open gap ${linkedGaps.map((g) => g.id).join(", ")}`);
    const ids = rec.checkIds ?? [];
    if (ids.length === 0) fail(`conformance ${rec.clauseId}: met requires checkIds`);
    let okCheck = false;
    for (const id of ids) {
      const chk = checkById.get(id);
      if (!chk) { fail(`conformance ${rec.clauseId}: unknown check ${id}`); continue; }
      const result = checkResults.get(id);
      const passed = result && result.findings.length === 0;
      if (chk.coverage === "whole-clause" && chk.covers.includes(rec.clauseId) && passed) okCheck = true;
    }
    if (!okCheck) {
      fail(`conformance ${rec.clauseId}: met requires a passing whole-clause check covering it`);
    }
  }
}
for (const g of GAPS) {
  for (const cid of g.clauses) {
    const rec = conformanceByClause.get(cid);
    if (rec && rec.verdict !== "violated" && rec.verdict !== "partial") {
      fail(`gap ${g.id} cites ${cid} whose conformance is ${rec.verdict} (must be violated or partial)`);
    }
  }
}

// 6. Baseline comparison (T-BASELINE)
const writeBaseline = process.argv.includes("--write-baseline");
let baseline = {};
if (existsSync(BASELINE_PATH)) {
  try {
    baseline = JSON.parse(readFileSync(BASELINE_PATH, "utf8"));
  } catch (e) {
    fail(`baseline.json unreadable: ${e.message}`);
  }
} else if (!writeBaseline) {
  fail(`missing ${BASELINE_PATH}`);
}

const nextBaseline = {};
let suppressedTotal = 0;
for (const [id, r] of checkResults) {
  const actual = [...new Set(r.findings.map((f) => f.key))].sort();
  nextBaseline[id] = actual;
  if (writeBaseline) continue;
  const known = [...new Set(baseline[id] ?? [])].sort();
  const actualSet = new Set(actual);
  const knownSet = new Set(known);
  const fresh = actual.filter((k) => !knownSet.has(k));
  const stale = known.filter((k) => !actualSet.has(k));
  if (fresh.length > 0) {
    fail(`check ${id}: ${fresh.length} new finding(s):\n  - ${fresh.join("\n  - ")}`);
  }
  if (stale.length > 0) {
    fail(`check ${id}: ${stale.length} stale baseline entr${stale.length === 1 ? "y" : "ies"} (fix baseline):\n  - ${stale.join("\n  - ")}`);
  }
  suppressedTotal += actual.filter((k) => knownSet.has(k)).length;
}

for (const id of Object.keys(baseline)) {
  if (!checkResults.has(id)) fail(`baseline names unknown check ${id}`);
}

if (writeBaseline) {
  if (errors.length > 0) {
    console.error("spec audit FAILED (cannot write baseline):");
    for (const e of errors) console.error(`  ✗ ${e}`);
    process.exit(1);
  }
  writeFileSync(BASELINE_PATH, JSON.stringify(nextBaseline, null, 2) + "\n");
  console.log(`Wrote baseline for ${Object.keys(nextBaseline).length} checks to ${BASELINE_PATH}`);
  process.exit(0);
}

// --- report ----------------------------------------------------------------

if (errors.length > 0) {
  console.error("spec audit FAILED:");
  for (const e of errors) console.error(`  ✗ ${e}`);
  process.exit(1);
}

for (const [id, r] of checkResults) {
  const known = new Set(baseline[id] ?? []);
  const suppressed = r.findings.filter((f) => known.has(f.key)).length;
  console.log(
    `  ok  ${id}: scanned ${r.scanned} ${r.unit}, findings ${r.findings.length}, baseline suppressed ${suppressed}`,
  );
}
console.log(
  `Known findings suppressed: ${suppressedTotal} (not conformance; see docs/state-management.md T-BASELINE).`,
);
console.log(
  `spec audit OK: ${CLAUSES.length} clauses, ${CONFORMANCE.length} conformance records, ${GAPS.length} gaps, ${CHECKS.length} checks.`,
);
