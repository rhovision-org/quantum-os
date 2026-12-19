import { mkdtempSync, readFileSync, rmSync, readdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createRunner, assert, assertEqual, assertThrows, BROWSER_ROOT } from "./helpers/harness.mjs";

const mod = await import(join(BROWSER_ROOT, "..", "..", "scripts", "qos-cli", "outbox.mjs"));
const { createFileOutbox, OutboxFullError } = mod;
const runner = createRunner("node-outbox.test.mjs");

function tempFile() {
  return join(mkdtempSync(join(tmpdir(), "qos-node-outbox-")), "outbox.json");
}

await runner.test("file outbox persists accepted frames, survives restart, and removes only explicitly", async () => {
  const file = tempFile();
  try {
    const box = createFileOutbox(file);
    const a = box.accept({ roomHash: "r", target: "p", frame: "frame-a" });
    const b = box.accept({ roomHash: "r", frame: "frame-b" });
    assertEqual(a.id.startsWith("out-"), true);
    const persisted = JSON.parse(readFileSync(file, "utf8"));
    assertEqual(persisted.version, 1);
    assertEqual(persisted.entries.length, 2);
    const reopened = createFileOutbox(file);
    assertEqual(reopened.pending("r").map((e) => e.frame), ["frame-a", "frame-b"]);
    assertEqual(reopened.remove(a.id), true);
    assertEqual(reopened.pending("r").map((e) => e.frame), ["frame-b"]);
    assertEqual(reopened.markAttempt(b.id), true);
    assertEqual(createFileOutbox(file).pending("r")[0].attempts, 1);
    assertEqual(readdirSync(join(file, "..")).filter((f) => f.endsWith(".tmp")).length, 0, "atomic write leaves no temp file");
  } finally { rmSync(join(file, ".."), { recursive: true, force: true }); }
});

await runner.test("file outbox refuses at capacity without dropping existing entries", async () => {
  const file = tempFile();
  try {
    const box = createFileOutbox(file, { capacity: 2 });
    box.accept({ roomHash: "r", frame: "a" });
    box.accept({ roomHash: "r", frame: "b" });
    let error = null;
    try { box.accept({ roomHash: "r", frame: "c" }); } catch (e) { error = e; }
    assert(error instanceof OutboxFullError, "full refuses");
    assertEqual(box.pending("r").map((e) => e.frame), ["a", "b"]);
  } finally { rmSync(join(file, ".."), { recursive: true, force: true }); }
});

await runner.test("qospeer uses the durable outbox when configured and does not clear it on disconnect", async () => {
  const src = readFileSync(join(BROWSER_ROOT, "..", "..", "scripts", "qos-cli", "qospeer.mjs"), "utf8");
  assert(src.includes("this._durableOutbox = config.outbox"), "durable outbox wired");
  assert(src.includes("this._durableOutbox.accept({ roomHash: this.wireRoomId, target: to, frame: text })"), "accept persisted frames");
  const disc = src.slice(src.indexOf("disconnect() {"), src.indexOf("/// Send to one peer"));
  assert(!disc.includes("this._outbox = []"), "disconnect does not clear accepted entries");
  assert(src.includes("this._durableOutbox.pending(this.wireRoomId)"), "flush reads durable pending");
  assert(src.includes("this._durableOutbox.remove(entry.id)"), "flush removes after send");
});

runner.summary();
