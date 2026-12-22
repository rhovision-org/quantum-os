// Grounding text for a role that speaks for a real person (the `jim` role).
//
// A persona line says how to talk; a source says what is true. The source is a
// Markdown document the person wrote — for the Jim bot, MyStory.md in
// quantum-logical-framework — loaded once at startup from a path or an http(s)
// URL and appended to the persona, so a restart picks up new chapters.
//
// What it refuses to do is guess: if the source cannot be read and no cached copy
// exists, the caller gets null and the role says so instead of improvising a life.
// A successful read is cached beside the agent's state, so a network blip at
// startup still finds the last good copy.

import fs from "node:fs";
import path from "node:path";

export const SOURCE_MAX_CHARS = 60_000;   // ≈15k tokens; MyStory.md is ~25k chars

// A source in a PRIVATE GitHub repo (an unpublished story, say) is fetched with
// the token in QOS_SOURCE_TOKEN — sent only to GitHub's own hosts, never to any
// other URL, so a source list that names some other site cannot collect it.
const GITHUB_HOSTS = new Set(["raw.githubusercontent.com", "api.github.com", "github.com"]);
export function authHeaders(spec, token = process.env.QOS_SOURCE_TOKEN) {
  if (!token) return {};
  try { return GITHUB_HOSTS.has(new URL(spec).hostname) ? { Authorization: `token ${token}` } : {}; } catch { return {}; }
}

/**
 * Load a persona source. `spec` is a file path or an http(s) URL.
 * Returns { text, from: "file"|"url"|"cache", truncated } or null.
 */
export async function loadPersonaSource(spec, { cacheFile = null, fetchImpl = globalThis.fetch, maxChars = SOURCE_MAX_CHARS, timeoutMs = 15_000, log = () => {} } = {}) {
  if (!spec) return null;
  let text = null, from = null;
  try {
    if (/^https?:\/\//i.test(spec)) {
      const ctl = new AbortController();
      const t = setTimeout(() => ctl.abort(), timeoutMs);
      try {
        const r = await fetchImpl(spec, { signal: ctl.signal, headers: authHeaders(spec) });
        if (!r.ok) throw new Error(`HTTP ${r.status}`);
        text = await r.text(); from = "url";
      } finally { clearTimeout(t); }
    } else {
      const file = spec.startsWith("~/") ? path.join(process.env.HOME ?? "", spec.slice(2)) : spec;
      text = fs.readFileSync(file, "utf8"); from = "file";
    }
  } catch (e) {
    log(`[persona] could not read ${spec}: ${e?.message ?? e}`);
  }
  if (text != null && !text.trim()) { log(`[persona] ${spec} is empty`); text = null; }
  if (text != null && cacheFile) {
    try { fs.mkdirSync(path.dirname(cacheFile), { recursive: true }); fs.writeFileSync(cacheFile, text); } catch { /* cache is best-effort */ }
  }
  if (text == null && cacheFile) {
    try { text = fs.readFileSync(cacheFile, "utf8"); from = "cache"; log(`[persona] using the cached copy of ${spec}`); } catch { /* none */ }
  }
  if (text == null) return null;
  const truncated = text.length > maxChars;
  return { text: truncated ? text.slice(0, maxChars) : text, from, truncated };
}

/** The persona with its source appended, fenced so the model reads it as data. */
export function personaWithSource(persona, source, label = "source") {
  if (!source?.text) return persona;
  const cut = source.truncated ? "\n[…the rest was cut for length]" : "";
  return `${persona}\n\n<${label}>\n${source.text}${cut}\n</${label}>`;
}

// ── selftest ───────────────────────────────────────────────────────────────
if (import.meta.url === `file://${process.argv[1]}` && process.argv.includes("--selftest")) {
  const os = await import("node:os");
  const assert = (await import("node:assert/strict")).default;
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "persona-"));
  let n = 0;
  const ok = async (name, f) => { await f(); n++; console.log(`  ✓ ${name}`); };

  await ok("a file is read", async () => {
    const p = path.join(dir, "story.md"); fs.writeFileSync(p, "# My Story\nhello");
    const s = await loadPersonaSource(p);
    assert.equal(s.from, "file"); assert.equal(s.text, "# My Story\nhello");
  });
  await ok("a URL is fetched and cached", async () => {
    const cacheFile = path.join(dir, "cache.md");
    const fetchImpl = async () => ({ ok: true, text: async () => "from the net" });
    const s = await loadPersonaSource("https://example.org/s.md", { cacheFile, fetchImpl });
    assert.equal(s.from, "url"); assert.equal(fs.readFileSync(cacheFile, "utf8"), "from the net");
  });
  await ok("a failed fetch falls back to the cache", async () => {
    const cacheFile = path.join(dir, "cache.md");
    const fetchImpl = async () => ({ ok: false, status: 503 });
    const s = await loadPersonaSource("https://example.org/s.md", { cacheFile, fetchImpl });
    assert.equal(s.from, "cache"); assert.equal(s.text, "from the net");
  });
  await ok("nothing readable and no cache → null, never a guess", async () => {
    const fetchImpl = async () => { throw new Error("offline"); };
    assert.equal(await loadPersonaSource("https://example.org/s.md", { cacheFile: path.join(dir, "none.md"), fetchImpl }), null);
    assert.equal(await loadPersonaSource(path.join(dir, "missing.md")), null);
    assert.equal(await loadPersonaSource(null), null);
  });
  await ok("an empty source is not a source", async () => {
    const p = path.join(dir, "empty.md"); fs.writeFileSync(p, "  \n");
    assert.equal(await loadPersonaSource(p), null);
  });
  await ok("long sources are cut and say so", async () => {
    const p = path.join(dir, "long.md"); fs.writeFileSync(p, "x".repeat(50));
    const s = await loadPersonaSource(p, { maxChars: 10 });
    assert.equal(s.text.length, 10); assert.ok(s.truncated);
    assert.match(personaWithSource("P", s, "story"), /^P\n\n<story>\nx{10}\n\[…the rest was cut for length\]\n<\/story>$/);
  });
  await ok("no source leaves the persona alone", async () => {
    assert.equal(personaWithSource("P", null), "P");
  });
  await ok("a private-repo token goes to GitHub only", async () => {
    assert.deepEqual(authHeaders("https://raw.githubusercontent.com/a/b/main/s.md", "T"), { Authorization: "token T" });
    assert.deepEqual(authHeaders("https://example.org/s.md", "T"), {});
    assert.deepEqual(authHeaders("https://raw.githubusercontent.com.evil.org/s.md", "T"), {});
    assert.deepEqual(authHeaders("/a/file.md", "T"), {});
    assert.deepEqual(authHeaders("https://raw.githubusercontent.com/a/b/main/s.md", ""), {});
    let seen;
    await loadPersonaSource("https://example.org/s.md", { fetchImpl: async (_u, o) => { seen = o.headers; return { ok: true, text: async () => "x" }; } });
    assert.ok(!seen?.Authorization || !process.env.QOS_SOURCE_TOKEN);
  });
  await ok("~/ means the home directory", async () => {
    const home = process.env.HOME; process.env.HOME = dir;
    try { fs.writeFileSync(path.join(dir, "h.md"), "home story"); assert.equal((await loadPersonaSource("~/h.md")).text, "home story"); }
    finally { process.env.HOME = home; }
  });
  fs.rmSync(dir, { recursive: true, force: true });
  console.log(`persona-source: ${n} checks passed`);
}
