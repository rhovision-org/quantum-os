import { createRunner, loadModule, assert, assertEqual } from "./helpers/harness.mjs";

const { decodeWireEnvelope } = await loadModule("./src/state/wire.ts");
const runner = createRunner("wire.test.mjs");

const specs = {
  hello: { kind: "hello", version: 2, fields: ["from", "text"], unknownFields: "ignore", unknownVersion: "refuse" },
  strict: { kind: "strict", version: 1, fields: ["a"], unknownFields: "reject", unknownVersion: "refuse" },
  keep: { kind: "keep", version: 1, fields: ["a"], unknownFields: "preserve", unknownVersion: "preserve" },
  ignoreNewer: { kind: "ignoreNewer", version: 1, unknownVersion: "ignore" },
  open: { kind: "open", version: 1 },
};

await runner.test("legacy envelopes without v are read as version 1", async () => {
  const out = decodeWireEnvelope({ kind: "hello", from: "peer", text: "hi" }, specs);
  assertEqual(out.ok, true);
  assertEqual(out.version, 1);
  assertEqual(out.fields, { from: "peer", text: "hi" });
});

await runner.test("known fields survive and unknown fields follow per-kind policy", async () => {
  const ignored = decodeWireEnvelope({ v: 2, kind: "hello", from: "p", text: "x", extra: 1 }, specs);
  assertEqual(ignored.ok, true);
  assertEqual(ignored.fields, { from: "p", text: "x" });
  assertEqual(ignored.unknownFields, ["extra"]);

  const preserved = decodeWireEnvelope({ v: 1, kind: "keep", a: 1, future: true }, specs);
  assertEqual(preserved.ok, true);
  assertEqual(preserved.fields, { a: 1, future: true });
  assertEqual(preserved.unknownFields, ["future"]);

  const rejected = decodeWireEnvelope({ v: 1, kind: "strict", a: 1, extra: 1 }, specs);
  assertEqual(rejected.ok, false);
  assert(/unknown fields: extra/.test(rejected.reason), "reason lists unknown fields");
});

await runner.test("unknown versions follow declared refuse/ignore/preserve policies", async () => {
  const refused = decodeWireEnvelope({ v: 3, kind: "hello", from: "p", text: "x" }, specs);
  assertEqual(refused.ok, false);
  assertEqual(refused.version, 3);
  assert(/unsupported hello version 3/.test(refused.reason));

  const ignored = decodeWireEnvelope({ v: 2, kind: "ignoreNewer", data: 1 }, specs);
  assertEqual(ignored.ok, false);
  assert(/ignored ignoreNewer version 2/.test(ignored.reason));

  const preserved = decodeWireEnvelope({ v: 2, kind: "keep", a: 1, future: true }, specs);
  assertEqual(preserved.ok, true);
  assertEqual(preserved.version, 2);
  assertEqual(preserved.preservedUnknownVersion, true);
  assertEqual(preserved.fields, { a: 1, future: true });
});

await runner.test("malformed envelopes are refused with reasons", async () => {
  assertEqual(decodeWireEnvelope(null, specs).ok, false);
  assertEqual(decodeWireEnvelope("str", specs).ok, false);
  assertEqual(decodeWireEnvelope([], specs).ok, false);
  assertEqual(decodeWireEnvelope({ kind: "nope" }, specs).ok, false);
  assertEqual(decodeWireEnvelope({ kind: "hello", v: 0, from: "p", text: "x" }, specs).ok, false);
  assertEqual(decodeWireEnvelope({ kind: "hello", v: "1" }, specs).ok, false);
  assertEqual(decodeWireEnvelope({ v: 1 }, specs).ok, false);
});

runner.summary();
