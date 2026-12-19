// Run from packages/browser with CHROMIUM set to the browser executable.
// Two disposable profiles exchange signed records via the harness. This tests
// browser persistence and consent semantics, independently of signaling.
import { build } from "esbuild";
import { execFile } from "node:child_process";
import { mkdtemp, rm } from "node:fs/promises";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";
import assert from "node:assert/strict";

function exercise(RoomConsent, phase, packet) {
  const check = (ok, label) => { if (!ok) throw Error(phase + ": " + label); };
  const at = Date.parse("2026-01-01T10:00:00Z");
  const due = Date.parse("2026-01-02T00:00:00Z");
  let now = phase >= 5 ? due : at + phase * 4000;
  Date.now = () => now;
  const seed = new Uint8Array(32).fill(phase % 2 + 1);
  const room = new RoomConsent("trial-420", localStorage);
  const records = [];
  const emit = command => {
    const n = records.length;
    room.handle(command, seed, r => records.push(r), () => {}, now++);
    check(records.length === n + 1, command);
  };
  if (phase === 0) {
    emit("open Review the backlog | 10");
    return { id: records[0].data.id, records };
  }
  const { id, review } = packet;
  const view = () => room.view(id, seed, now);
  if (phase === 1) check(!view(), "profiles must be isolated");
  if (phase >= 2) check(view(), "missing persisted round");
  for (const r of packet.records) check(room.receive(r, true, now), "signed record");
  if (phase === 1) {
    emit("object " + id + " Missing owner");
    check(view().objections[0]?.reason === "Missing owner", "reason");
    emit("withdraw " + id);
    return { id, records };
  }
  check(view().withdrawn[0]?.reason === "Missing owner", "lost withdrawn objection");
  if (phase === 2) return { id, records };
  if (phase === 3) return { id, records };
  if (phase === 4) {
    emit("close " + id);
    check(room.predict(id, seed, "Three reviews", "2026-01-02", now), "prediction");
    check(!room.report(id, seed, "Early", due - 1), "early outcome");
    return { id, records, review: room.review(id) };
  }
  if (phase === 5) {
    const altered = structuredClone(review);
    altered.plan.data.prediction = "Four";
    check(!room.acceptReview(id, altered, now), "altered prediction");
    check(room.acceptReview(id, review, now), "guest prediction");
    check(!room.report(id, seed, "Unauthorized", now), "guest outcome");
  }
  check(room.review(id)?.plan.data.prediction === "Three reviews", "prediction recovery");
  if (phase === 6) check(room.report(id, seed, "Two reviews", now), "due outcome");
  if (phase === 7) check(room.acceptReview(id, review, now), "guest outcome sync");
  if (phase >= 6) {
    check(room.review(id)?.result?.data.outcome === "Two reviews", "outcome recovery");
    check(!room.report(id, seed, "Replacement", now), "replacement");
  }
  return { id, records, review: room.review(id) };
}

const bundle = await build({
  stdin: { resolveDir: process.cwd(), contents: `
    import { RoomConsent } from "./src/room-consent.ts";
    try {
      document.body.textContent = JSON.stringify((${exercise})(RoomConsent, window.phase, window.packet));
    } catch (e) { document.body.textContent = String(e); }
  ` },
  bundle: true, write: false,
});
let phase = 0, packet = null;
const server = createServer((req, res) => {
  res.setHeader("Cache-Control", "no-store");
  if (req.url === "/trial.js") {
    res.setHeader("Content-Type", "text/javascript");
    return res.end(bundle.outputFiles[0].text);
  }
  res.setHeader("Content-Type", "text/html");
  res.end(`<body><script>window.phase=${phase};window.packet=${JSON.stringify(packet).replaceAll("<", "\\u003c")}</script><script src="/trial.js"></script></body>`);
});
const profiles = await mkdtemp(join(tmpdir(), "consent-420-"));
try {
  await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
  for (; phase < 10; phase++) {
    const { stdout } = await promisify(execFile)(process.env.CHROMIUM || "chromium", [
      "--headless", "--disable-gpu", "--no-first-run", "--disable-background-networking",
      "--user-data-dir=" + join(profiles, String(phase % 2)), "--dump-dom",
      "http://127.0.0.1:" + server.address().port + "/",
    ], { timeout: 30000 });
    const body = stdout.match(/<body>(.*?)<\/body>/s)?.[1];
    assert.ok(body?.startsWith("{"), "phase " + phase + ": " + body?.slice(0, 150));
    packet = JSON.parse(body);
    console.log("PASS", phase, phase % 2 ? "guest" : "host");
  }
} finally {
  server.close();
  await rm(profiles, { recursive: true, force: true });
}
