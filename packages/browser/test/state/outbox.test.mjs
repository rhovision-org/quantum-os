import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
  createRunner, loadModule, assert, assertEqual, assertThrows, FaultyStorage, BROWSER_ROOT,
} from "./helpers/harness.mjs";

const mod = await loadModule("./src/transport/outbox.ts");
const { DurableOutbox, OutboxFullError, OUTBOX_RECORD_KIND } = mod;
const runner = createRunner("outbox.test.mjs");

function make(storage = new FaultyStorage(), extra = {}) {
  let n = 0;
  return new DurableOutbox({
    storage,
    recordKey: "qos-transport-outbox-peer-a",
    idSource: { next: () => `entry-${++n}` },
    now: () => 1000 + n,
    ...extra,
  });
}

await runner.test("acceptance persists the sealed frame before returning and survives restart", async () => {
  const storage = new FaultyStorage();
  const box = make(storage);
  const e1 = box.accept({ roomHash: "room-a", target: "peer-b", frame: "frame-1" });
  const e2 = box.accept({ roomHash: "room-a", frame: "frame-2" });
  assertEqual(e1.id, "entry-1");
  assertEqual(e1.attempts, 0);
  assertEqual(e1.target, "peer-b");
  const record = JSON.parse(storage.getItem("qos-transport-outbox-peer-a"));
  assertEqual(record.v, 1);
  assertEqual(record.kind, OUTBOX_RECORD_KIND);
  assertEqual(record.data.entries.length, 2);

  const reopened = make(storage);
  assertEqual(reopened.pending("room-a").map((e) => e.frame), ["frame-1", "frame-2"]);
  assertEqual(reopened.pending("room-other"), []);
});

await runner.test("capacity refusal happens before acceptance and never drops existing entries", async () => {
  const storage = new FaultyStorage();
  const box = make(storage, { capacity: 2 });
  box.accept({ roomHash: "r", frame: "a" });
  box.accept({ roomHash: "r", frame: "b" });
  let err = null;
  try { box.accept({ roomHash: "r", frame: "c" }); } catch (e) { err = e; }
  assert(err instanceof OutboxFullError, "full throws OutboxFullError");
  assertEqual(box.pending("r").map((e) => e.frame), ["a", "b"], "existing intents preserved");
  box.remove("entry-1");
  const accepted = box.accept({ roomHash: "r", frame: "c" });
  assertEqual(accepted.frame, "c");
  assertEqual(box.pending("r").map((e) => e.frame), ["b", "c"]);
});

await runner.test("persistence failure refuses acceptance before the frame is accepted", async () => {
  const storage = new FaultyStorage();
  const box = make(storage);
  storage.failSet = true;
  assertThrows(() => box.accept({ roomHash: "r", frame: "x" }), /quota/, "storage failure surfaces");
  assertEqual(box.count(), 0);
  storage.failSet = false;
  box.accept({ roomHash: "r", frame: "x" });
  assertEqual(box.count(), 1);
});

await runner.test("remove only after delivery; attempts and per-room cleanup are durable", async () => {
  const storage = new FaultyStorage();
  const box = make(storage);
  const a = box.accept({ roomHash: "room-a", frame: "fa" });
  const b = box.accept({ roomHash: "room-b", frame: "fb" });
  assertEqual(box.markAttempt(a.id), true);
  assertEqual(make(storage).pending("room-a")[0].attempts, 1);
  assertEqual(box.remove(a.id), true);
  assertEqual(box.remove(a.id), false);
  assertEqual(box.pending("room-a").length, 0);
  assertEqual(box.removeForRoom("room-b"), 1);
  assertEqual(box.count(), 0);
});

await runner.test("newer/corrupt outbox records follow declared read-only/quarantine handling", async () => {
  const newer = new FaultyStorage({
    "qos-transport-outbox-peer-a": JSON.stringify({ v: 9, kind: OUTBOX_RECORD_KIND, data: { entries: [] } }),
  });
  const box = make(newer);
  assertThrows(() => box.accept({ roomHash: "r", frame: "x" }), /newer/, "newer refused");

  const corrupt = new FaultyStorage({ "qos-transport-outbox-peer-a": "{bad" });
  const q = make(corrupt);
  q.accept({ roomHash: "r", frame: "x" });
  assert(corrupt.getItem("qos-transport-outbox-peer-a:quarantine") !== null, "corrupt value quarantined");
});

await runner.test("peer.ts persists accepted control frames and no longer clears the outbox on disconnect", async () => {
  const src = readFileSync(join(BROWSER_ROOT, "src", "peer.ts"), "utf8");
  assert(src.includes("DurableOutbox"), "peer imports/uses DurableOutbox");
  assert(src.includes("qos-transport-outbox-${this.peerId}"), "outbox record keyed per browser identity");
  const disconnectBlock = src.slice(src.indexOf("disconnect(): void {"), src.indexOf("/// Tell the server we are leaving"));
  assert(!disconnectBlock.includes("this.outbox = []"), "disconnect does not clear queued intent");
  assert(src.includes("durable.pending(this.wireRoomId)"), "flush sends durable pending entries");
  assert(src.includes("durable.remove(entry.id)"), "flush removes after socket send");
});

runner.summary();
