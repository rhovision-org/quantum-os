import { mkdtempSync, readFileSync, appendFileSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  createRunner, assert, assertEqual, assertThrows, BROWSER_ROOT,
} from "./helpers/harness.mjs";

const cl = await import(join(BROWSER_ROOT, "..", "..", "scripts", "qos-cli", "commit-log.mjs"));
const {
  openCommitLog, opIdFor, canonicalJson, recordHash, GENESIS_HASH,
  readCommitIndex, writeCommitIndex, LOG_FILENAME, INDEX_FILENAME,
} = cl;

const runner = createRunner("commit-log.test.mjs");

function tempDir() {
  return mkdtempSync(join(tmpdir(), "qos-commit-log-"));
}

await runner.test("records form a hash chain and replay in order through apply", async () => {
  const dir = tempDir();
  try {
    const logPath = join(dir, LOG_FILENAME);
    const applied = [];
    const log = openCommitLog({ logPath, apply: (rec) => applied.push([rec.seq, rec.opId]) });
    const r1 = log.commit({ from: "alice", msg: { kind: "chat", text: "hi" }, opId: "op1" });
    const r2 = log.commit({ from: "bob", msg: { kind: "chat", text: "yo" }, opId: "op2" });
    assertEqual(r1.committed, true);
    assertEqual(r2.committed, true);
    assertEqual(r2.record.seq, 2);
    assertEqual(r2.record.prev, r1.record.hash);
    assertEqual(r2.record.hash, recordHash(r2.record));
    assertEqual(applied, [[1, "op1"], [2, "op2"]]);

    const replayed = [];
    const again = openCommitLog({ logPath, apply: (rec) => replayed.push([rec.seq, rec.opId, rec.msg.text]) });
    assertEqual(replayed, [[1, "op1", "hi"], [2, "op2", "yo"]]);
    assertEqual(again.head().seq, 2);
    assertEqual(again.head().hash, r2.record.hash);
    assertEqual(again.records().length, 2);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

await runner.test("duplicate operation ids are not committed or re-applied, including across restart", async () => {
  const dir = tempDir();
  try {
    const logPath = join(dir, LOG_FILENAME);
    let applied = 0;
    const log = openCommitLog({ logPath, apply: () => { applied++; } });
    const first = log.commit({ from: "alice", msg: { kind: "chat", text: "again" } });
    assertEqual(first.committed, true);
    const dup = log.commit({ from: "alice", msg: { kind: "chat", text: "again" } });
    assertEqual(dup.committed, false);
    assertEqual(dup.duplicate, true);
    assertEqual(dup.opId, first.opId);
    assertEqual(applied, 1);

    const again = openCommitLog({ logPath, apply: () => { applied++; } });
    assertEqual(applied, 2, "replay applies the committed record once");
    const afterRestart = again.commit({ from: "alice", msg: { kind: "chat", text: "again" } });
    assertEqual(afterRestart.committed, false);
    assertEqual(again.records().length, 1);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

await runner.test("dyncap witness supplies a stable operation id; explicit ids win", async () => {
  const msg = { kind: "chat", text: "x", dyncap: { anchor: "a".repeat(64), seq: 4, witness: "w".repeat(64) } };
  assertEqual(opIdFor("p", msg), `dyn:${"a".repeat(64)}:4`);
  assertEqual(opIdFor("p", msg, "explicit"), "explicit");
  assertEqual(opIdFor("p", { b: 2, a: 1 }), opIdFor("p", { a: 1, b: 2 }));
  assertEqual(canonicalJson({ b: 2, a: { d: 4, c: 3 } }), '{"a":{"c":3,"d":4},"b":2}');
});

await runner.test("a torn final record is ignored and truncated; new commits continue after the valid prefix", async () => {
  const dir = tempDir();
  try {
    const logPath = join(dir, LOG_FILENAME);
    const log = openCommitLog({ logPath });
    log.commit({ from: "a", msg: { kind: "chat", text: "one" }, opId: "1" });
    log.commit({ from: "a", msg: { kind: "chat", text: "two" }, opId: "2" });
    appendFileSync(logPath, '{"seq":3,"prev":"broken"');
    const replayed = [];
    const reopened = openCommitLog({ logPath, apply: (r) => replayed.push(r.seq) });
    assertEqual(reopened.tornTail, true);
    assertEqual(replayed, [1, 2]);
    assertEqual(reopened.head().seq, 2);
    const validBytes = readFileSync(logPath, "utf8");
    assert(!validBytes.includes('"seq":3,"prev":"broken"'), "torn tail truncated");
    const next = reopened.commit({ from: "a", msg: { kind: "chat", text: "three" }, opId: "3" });
    assertEqual(next.committed, true);
    assertEqual(next.record.seq, 3);
    assertEqual(next.record.prev, reopened.records()[1].hash);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

await runner.test("an invalid final complete record is treated as tail corruption, middle corruption refuses open", async () => {
  const dir = tempDir();
  try {
    const logPath = join(dir, LOG_FILENAME);
    const log = openCommitLog({ logPath });
    log.commit({ from: "a", msg: { kind: "chat", text: "one" }, opId: "1" });
    const badLine = JSON.stringify({ seq: 2, prev: log.head().hash, opId: "2", ts: 1, from: "a", msg: {}, hash: "0".repeat(64) });
    appendFileSync(logPath, badLine + "\n");
    const reopened = openCommitLog({ logPath });
    assertEqual(reopened.tornTail, true);
    assertEqual(reopened.head().seq, 1);

    // Now put a corrupt record in the middle (followed by another line).
    const log2 = join(dir, "middle.jsonl");
    const l = openCommitLog({ logPath: log2 });
    l.commit({ from: "a", msg: { kind: "chat", text: "one" }, opId: "1" });
    appendFileSync(log2, badLine + "\n");
    writeFileSync(log2, readFileSync(log2));
    appendFileSync(log2, JSON.stringify({ seq: 3, prev: "x", opId: "3", ts: 1, from: "a", msg: {}, hash: "y" }) + "\n");
    assertThrows(() => openCommitLog({ logPath: log2 }), /commit log corruption/, "middle corruption throws");
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

await runner.test("commit indexes detect ahead/behind/hash mismatch and rewrite atomically", async () => {
  const dir = tempDir();
  try {
    const logPath = join(dir, LOG_FILENAME);
    const indexPath = join(dir, INDEX_FILENAME);
    const log = openCommitLog({ logPath, indexPath });
    log.commit({ from: "a", msg: { kind: "chat", text: "one" }, opId: "1" });
    const head = log.head();
    assertEqual(readCommitIndex(indexPath, head).fresh, false, "missing index");
    writeCommitIndex(indexPath, head);
    assertEqual(readCommitIndex(indexPath, head).fresh, true);
    assertEqual(readCommitIndex(indexPath, { seq: 0, hash: GENESIS_HASH }).reason, "index ahead of log");
    assertEqual(readCommitIndex(indexPath, { seq: head.seq, hash: "z" }).reason, "index hash mismatch");
    assertEqual(readCommitIndex(indexPath, { seq: head.seq + 1, hash: head.hash }).reason, "index behind log");
    writeCommitIndex(indexPath, { seq: head.seq - 1, hash: head.hash });
    assertEqual(readCommitIndex(indexPath, head).reason, "index behind log");
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

runner.summary();
