import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, existsSync, rmSync, appendFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { build } from "esbuild";
import {
  createRunner, assert, assertEqual, BROWSER_ROOT,
} from "./helpers/harness.mjs";

const ROOT = join(BROWSER_ROOT, "..", "..");
// qos-cli is outside the pnpm workspace, so CI has no scripts/qos-cli/node_modules;
// bundle room-memory (which reaches room-records → @noble) against the browser
// package's dependencies.
const roomMemoryBundle = await build({
  entryPoints: [join(ROOT, "scripts", "qos-cli", "room-memory.mjs")],
  nodePaths: [join(BROWSER_ROOT, "node_modules")],
  bundle: true, format: "esm", platform: "node", write: false,
});
const rm = await import(
  "data:text/javascript;base64," + Buffer.from(roomMemoryBundle.outputFiles[0].text).toString("base64")
);
const cl = await import(join(ROOT, "scripts", "qos-cli", "commit-log.mjs"));
const { openRoomMemory } = rm;
const { LOG_FILENAME, INDEX_FILENAME } = cl;

const runner = createRunner("room-memory-commit.test.mjs");
const ROOM = "cap:room:01010101";
const ROOM_HEX = "01010101";

function tempState() {
  return mkdtempSync(join(tmpdir(), "qos-room-memory-"));
}

function roomDir(stateDir) {
  return join(stateDir, "rooms", ROOM_HEX);
}

function open(stateDir, extras = {}) {
  return openRoomMemory({
    roomId: ROOM,
    stateDir,
    myName: "memory",
    signedSend: () => {},
    log: () => {},
    warn: () => {},
    ...extras,
  });
}

const lemmaMsg = (name, twists = "01") => ({ kind: "lemma", name, twists, who: "alice" });

await runner.test("envelopes commit through the log, project to JSON/transcript, and survive restart", async () => {
  const dir = tempState();
  try {
    const mem = open(dir);
    assertEqual(mem.counts().lemmas, 0);
    const res = await mem.ingest("peer-a", lemmaMsg("alpha"));
    assertEqual(res.committed, true);
    assertEqual(mem.counts().lemmas, 1);
    const logPath = join(roomDir(dir), LOG_FILENAME);
    assert(existsSync(logPath), "commit log written");
    const records = readFileSync(logPath, "utf8").trim().split("\n").map(JSON.parse);
    assertEqual(records.length, 1);
    assertEqual(records[0].msg.kind, "lemma");
    assert(existsSync(join(roomDir(dir), "lemmas.json")), "lemmas projection written");
    assert(existsSync(join(roomDir(dir), "transcript.jsonl")), "transcript projection written");
    const transcript = readFileSync(join(roomDir(dir), "transcript.jsonl"), "utf8").trim().split("\n").map(JSON.parse);
    assertEqual(transcript.length, 1);
    assertEqual(transcript[0].msg.kind, "lemma");
    const index = JSON.parse(readFileSync(join(roomDir(dir), INDEX_FILENAME), "utf8"));
    assertEqual(index.seq, 1);
    mem.flush();

    // Fresh process: replay rebuilds state from the log.
    const reopened = open(dir);
    assertEqual(reopened.counts().lemmas, 1);
    assertEqual(reopened.commitLog().head().seq, 1);
    // Duplicate delivery (identical envelope) is deduped across restart.
    const dup = await reopened.ingest("peer-a", lemmaMsg("alpha"));
    assertEqual(dup.committed, false);
    assertEqual(dup.duplicate, true);
    assertEqual(reopened.commitLog().records().length, 1);
    const transcript2 = readFileSync(join(roomDir(dir), "transcript.jsonl"), "utf8").trim().split("\n");
    assertEqual(transcript2.length, 1, "duplicate did not append transcript");
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

await runner.test("projections and transcript are rebuilt from the log when missing or stale", async () => {
  const dir = tempState();
  try {
    const mem = open(dir);
    await mem.ingest("peer-a", lemmaMsg("beta"));
    await mem.ingest("peer-a", { kind: "chat", text: "hello" });
    // Simulate crash-lost/materialized-index damage: delete projections and write
    // an index that claims to be ahead of the log.
    rmSync(join(roomDir(dir), "lemmas.json"), { force: true });
    rmSync(join(roomDir(dir), "transcript.jsonl"), { force: true });
    writeFileSync(join(roomDir(dir), INDEX_FILENAME), JSON.stringify({ seq: 999, hash: "0".repeat(64) }));

    const reopened = open(dir);
    assertEqual(reopened.counts().lemmas, 1);
    assert(existsSync(join(roomDir(dir), "lemmas.json")), "lemmas projection rebuilt");
    const transcript = readFileSync(join(roomDir(dir), "transcript.jsonl"), "utf8").trim().split("\n").map(JSON.parse);
    assertEqual(transcript.length, 2);
    assertEqual(transcript[1].msg.text, "hello");
    const index = JSON.parse(readFileSync(join(roomDir(dir), INDEX_FILENAME), "utf8"));
    assertEqual(index.seq, 2, "ahead index discarded and rewritten to log head");
    assertEqual(index.hash, reopened.commitLog().head().hash);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

await runner.test("legacy JSON room files import once as one recorded event with a source digest", async () => {
  const dir = tempState();
  try {
    const rd = roomDir(dir);
    mkdirSync(rd, { recursive: true });
    writeFileSync(join(rd, "lemmas.json"), JSON.stringify({
      old: { twists: "01", who: "alice", cap: "cap:old:01" },
    }));
    writeFileSync(join(rd, "groups.json"), JSON.stringify({}));
    writeFileSync(join(rd, "chains.json"), "{}");
    writeFileSync(join(rd, "transcript.jsonl"), JSON.stringify({ t: "2026-01-01T00:00:00.000Z", from: "old", msg: { kind: "chat", text: "from before" } }) + "\n");

    const mem = open(dir);
    assertEqual(mem.counts().lemmas, 1);
    const records = mem.commitLog().records();
    assertEqual(records.length, 1);
    assertEqual(records[0].msg.kind, "__legacy_import__");
    assert(records[0].opId.startsWith("legacy-import:"), "op id carries source digest");
    const transcript = readFileSync(join(rd, "transcript.jsonl"), "utf8").trim().split("\n").map(JSON.parse);
    assertEqual(transcript.length, 1);
    assertEqual(transcript[0].msg.text, "from before");
    mem.flush();

    // Reopening does not import again.
    const again = open(dir);
    assertEqual(again.commitLog().records().length, 1);
    assertEqual(again.counts().lemmas, 1);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

await runner.test("seeded lemmas are committed once through the log and survive restart", async () => {
  const dir = tempState();
  try {
    const mem = open(dir, { seedLemmas: ["seed-one", "seed-two"] });
    assertEqual(mem.counts().lemmas, 2);
    const records = mem.commitLog().records();
    assertEqual(records.length, 1);
    assertEqual(records[0].msg.kind, "__seed_lemmas__");
    mem.flush();
    const again = open(dir, { seedLemmas: ["seed-one", "seed-two"] });
    assertEqual(again.counts().lemmas, 2);
    assertEqual(again.commitLog().records().length, 1, "seeding is idempotent");
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

await runner.test("torn tail is ignored/truncated and the next commit continues cleanly", async () => {
  const dir = tempState();
  try {
    const mem = open(dir);
    await mem.ingest("peer-a", lemmaMsg("gamma"));
    mem.flush();
    const logPath = join(roomDir(dir), LOG_FILENAME);
    appendFileSync(logPath, '{"seq":2,"prev":"partial');
    const reopened = open(dir);
    assertEqual(reopened.counts().lemmas, 1);
    assertEqual(reopened.commitLog().head().seq, 1);
    const res = await reopened.ingest("peer-a", lemmaMsg("delta"));
    assertEqual(res.committed, true);
    assertEqual(res.record.seq, 2);
    assertEqual(reopened.counts().lemmas, 2);
    const lines = readFileSync(logPath, "utf8").trim().split("\n").map(JSON.parse);
    assertEqual(lines.length, 2);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

runner.summary();
