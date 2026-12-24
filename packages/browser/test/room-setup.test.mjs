// room-setup.test.mjs — a decision room's setup as a shareable link.
//
//   node packages/browser/test/room-setup.test.mjs

import { build } from "esbuild";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, "..");
const bundle = await build({
  stdin: {
    contents: `export * from "./src/room-setup.ts"; export { readRoomPreset } from "./src/room-names.ts";`,
    resolveDir: root, loader: "ts", sourcefile: "room-setup-test-entry.ts",
  },
  bundle: true, format: "esm", platform: "node", write: false,
});
const m = await import("data:text/javascript;base64," + Buffer.from(bundle.outputFiles[0].text).toString("base64"));

let pass = 0, fail = 0;
const ok = (label, cond, detail = "") => {
  if (cond) { pass++; console.log(`  ok   ${label}`); }
  else { fail++; console.log(`  FAIL ${label}${detail ? `  (${detail})` : ""}`); }
};
const b64 = (obj) => m.SETUP_PREFIX + Buffer.from(JSON.stringify(obj)).toString("base64url");

const full = { name: "Design review", tier: "simple", decide: true, forecast: "ask", objectionSeconds: 900 };

// Round trips: code, link, and a link pasted with a #/slug in front.
const code = m.encodeSetup(full);
ok("code starts with the prefix", code.startsWith(m.SETUP_PREFIX));
const back = m.decodeSetup(code);
ok("code round-trips", back.ok && JSON.stringify(back.setup) === JSON.stringify(full), JSON.stringify(back));
const link = m.setupLink("https://example.org/quantum-os/", full);
ok("link has the setup param", link.startsWith("https://example.org/quantum-os/#setup="));
const fromLink = m.decodeSetup(link);
ok("link round-trips", fromLink.ok && fromLink.setup.objectionSeconds === 900 && fromLink.setup.name === "Design review");
ok("slug-shaped link is read too", m.decodeSetup("https://x/#/some-room?setup=" + encodeURIComponent(code)).ok);
ok("encoding is stable (fixed key order)", m.encodeSetup({ objectionSeconds: 900, forecast: "ask", decide: true, tier: "simple", name: "Design review" }) === code);
ok("empty setup encodes", m.decodeSetup(m.encodeSetup({})).ok);

// A setup never carries a room key.
ok("link holds no cap", !decodeURIComponent(link).includes("cap:"));
const capped = m.decodeSetup(b64({ v: 1, name: "cap:room:0246" }));
ok("a cap anywhere is refused", !capped.ok && /room key/.test(capped.error), JSON.stringify(capped));
const capElsewhere = m.decodeSetup(b64({ v: 1, decide: true, extra: "see cap:room:0123:" }));
ok("a cap in an unknown key is refused too", !capElsewhere.ok);
ok("encode drops a cap-bearing name", m.decodeSetup(m.encodeSetup({ name: "cap:room:1357", decide: true })).setup?.name === undefined);
ok("looksLikeSetup sees a setup link", m.looksLikeSetup(link) && !m.looksLikeSetup("https://x/#room=cap:room:0246"));

// Validation: bad values are dropped and named; unknown keys are named.
const mixed = m.decodeSetup(b64({ v: 1, tier: "wizard", decide: "yes", forecast: "maybe", objectionSeconds: 5, quorum: 0.5, name: "ok" }));
ok("bad values dropped", mixed.ok && mixed.setup.tier === undefined && mixed.setup.decide === undefined && mixed.setup.objectionSeconds === undefined);
ok("dropped keys are reported", mixed.ok && ["tier", "decide", "forecast", "objectionSeconds", "quorum"].every((k) => mixed.dropped.includes(k)), JSON.stringify(mixed));
ok("good values kept alongside", mixed.ok && mixed.setup.name === "ok");
ok("window bounds", m.validWindow(10) && m.validWindow(86400) && !m.validWindow(9) && !m.validWindow(86401) && !m.validWindow(60.5));

// Errors say what to do.
const other = m.decodeSetup(b64({ v: 2, decide: true }));
ok("other version: reload advice", !other.ok && /Reload/.test(other.error));
const cut = m.decodeSetup(code.slice(0, code.length - 7) + "!!");
ok("damaged link: copy again", !cut.ok && /Copy the whole link/.test(cut.error), JSON.stringify(cut));
ok("not a setup at all", !m.decodeSetup("hello").ok);
ok("too long refused", !m.decodeSetup(m.SETUP_PREFIX + "A".repeat(2000)).ok);

// Plain description.
const lines = m.describeSetup(full);
ok("describe names the window", lines.some((l) => l.includes("15 minutes")));
ok("describe defaults", m.describeSetup({}).some((l) => l.includes("5 minutes")) && m.describeSetup({}).some((l) => l.includes("their own choice")));
ok("sameSetup ignores names and defaults", m.sameSetup({ name: "a", objectionSeconds: 300 }, { forecast: "off" }) && !m.sameSetup({ decide: true }, {}));

// The stored room preset carries the window.
ok("preset keeps a valid window", m.readRoomPreset({ preset: "decide", objectionSeconds: 900 })?.objectionSeconds === 900);
ok("preset drops a bad window", m.readRoomPreset({ preset: "decide", objectionSeconds: 3 })?.objectionSeconds === undefined);
ok("legacy preset still reads", m.readRoomPreset("decide")?.preset === "decide");

console.log(`\n${pass} passed, ${fail} failed`);
if (fail) process.exit(1);
