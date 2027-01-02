// `/ballot` is off until this browser runs `/ballot on` (SECURITY.md, "Experimental
// exception, off by default"). While off, nothing may load ML-KEM or read a ballot
// envelope. This checks the wiring in app.ts, and that no other module reaches the
// ballot code statically, which would put it back in the main bundle.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";

const src = new URL("../src/", import.meta.url);
const app = readFileSync(new URL("app.ts", src), "utf8");
const BALLOT = ["ballot-command", "ballot-flow", "share-delivery"];

test("only the ballot modules import the ballot code or ML-KEM statically", () => {
  const files = readdirSync(src, { recursive: true }).map(String).filter((f) => /\.(ts|js|mjs)$/.test(f));
  assert.ok(files.length > 20);
  for (const f of files) {
    if (BALLOT.some((b) => f.startsWith(b))) continue;
    const text = readFileSync(new URL(f, src), "utf8");
    for (const m of [...BALLOT.map((b) => `/${b}.js`), "@noble/post-quantum"]) {
      const statics = text.split("\n").filter((l) => l.includes(m) && /\bfrom\s*["']|^\s*import\s*["']/.test(l));
      assert.deepEqual(statics, [], `${f} statically imports ${m}`);
    }
  }
});

test("app.ts loads the command in one place, used only behind the switch", () => {
  assert.equal(app.match(/import\("\.\/ballot-command\.js"\)/g)?.length, 1);
  assert.equal(app.match(/\bballots\(ctx\)/g)?.length, 2, "one command path, one inbound path");
  const cmd = app.slice(app.indexOf('case "ballot": {'));
  assert.match(cmd.slice(0, cmd.indexOf("break;")), /else if \(!ballotOn\(\)\) \{[\s\S]*\} else \{[\s\S]*ballots\(ctx\)/);
});

test("an inbound ballot envelope is dropped first thing while off", () => {
  assert.match(app, /if \(d\.kind === "ballot-key" \|\| d\.kind === "ballot-share"\) \{\s*if \(!ballotOn\(\)\) return;/);
});

test("the switch is off unless this browser stored \"1\", and nothing else sets it", () => {
  assert.match(app, /return localStorage\.getItem\(BALLOT_ON\) === "1"; \} catch \{ return false; \}/);
  assert.equal(app.match(/setBallotOn\(/g)?.length, 2, "its definition and the typed command");
});
