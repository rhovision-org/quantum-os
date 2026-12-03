#!/usr/bin/env node
// exec-worker.mjs — an opt-in stdio JSONL peer for external tools (issue #364).
//
// This is a generic CARRIER, not a task system. It joins a room as an ordinary
// peer, sends only `{kind:"name"}` and `{kind:"chat"}`, and relays a small
// JSONL protocol between room chat and an external command over stdin/stdout.
// There is no `qos.event/1` change, no new event type, no lemma, no anchor, no
// chain write and no special authority.
//
// The motivating producer is azoth (a verification packet whose chat lines
// carry a `qos-relay/1` application envelope), but the relay does not import or
// depend on it. Any command that speaks the documented contract can be used.
//
// ── Room side: qos-relay/1 ────────────────────────────────────────────────
//
//   [<packet> <msg> <kind>] <text> qos-relay/1 {"schema":"qos-relay/1", …}
//
// A chat line containing exactly one `qos-relay/1 ` marker is parsed (fail
// closed on an unknown schema, bad JSON, an ambiguous/missing marker, an
// over-size line, a capability token — including one that only appears after
// JSON decoding — or a malformed envelope). When it asks for a response
// (`requires_response: true`) the decoded, validated envelope is forwarded to
// the worker's stdin as one JSONL line. This is SEMANTIC JSON forwarding: the
// relay re-serializes the object it validated rather than passing the raw
// source bytes (duplicate keys cannot be smuggled past validation that way).
// Informational announce / claim / result lines are not forwarded, so two
// relays cannot echo each other.
//
// ── Optional taxonomy (`meta`) ────────────────────────────────────────────
//
// A tool SHOULD classify what it sends, so Q-OS can organise it instead of
// receiving indistinguishable text:
//
//   "meta": { "schema": "qos-relay-taxonomy/1", "category": "claim",
//             "about": "C01", "status": "supported" }
//
// Categories: announce, task, claim, challenge, sign-off, verify-request,
// verify-result, decision. The taxonomy is optional and advisory — untagged
// lines remain ordinary chat — but an opted-in `meta` is validated and a
// malformed one is dropped (fail closed; a present `null` is malformed).
// It is NOT a `qos.event/1` type.
//
// ── Worker side: qos.worker/1 ─────────────────────────────────────────────
//
//   stdin   {"schema":"qos.worker/1","id":"ctl:1","op":"hello","args":{}}
//           …plus the forwarded qos-relay/1 objects above (dispatch on schema)
//           forward {"schema":"qos-relay/1", …, "relay":{"id":"r:1","from":"cap:peer:…"}}
//   stdout  {"schema":"qos.worker/1","id":"ctl:1","ok":true,"result":{…}}
//           …and for the forwarded request: {"id":"r:1", …}
//   stderr  diagnostics, never posted to the room
//
// The relay drives hello at startup; with --packet it also drives render (posts
// the packet's announce/claims) and verify (posts one verify-result) once a
// peer is present; and shutdown on exit. A worker response to a room message is
// rendered back as qos-relay/1 chat using the request's packet, hash, msg and
// refs — a verify-request/challenge becomes a verify-result. A worker-supplied
// complete envelope is validated, bound to the request's packet/hash, and
// posted terminal (requires_response:false).
//
// Correlation: control requests use `ctl:<n>` ids. Each forwarded room request
// gets a relay-generated correlation id in a `relay` object (`relay.id`), which
// the worker echoes as the response `id`, plus the requester's peer id in
// `relay.from`. The room message id stays `msg`. Because the correlation id is
// unique per request, two peers (or the same peer) reusing a `msg` are
// independent — no peer can squat another's id. A completed or timed-out relay
// id is retired for a few minutes so a late response is recognised and dropped.
// A request not answered within --request-timeout gets an error reply and frees
// its slot.
//
// ── Safety ────────────────────────────────────────────────────────────────
//
// Chat is untrusted: JSON parse + validation + size/cap checks only, never
// eval, never a shell. --command is split into argv and spawned with
// shell:false.
//
// The child receives a MINIMAL environment from an allowlist. QOS_* variables
// (which can carry capabilities — QOS_ROOM is the room itself) are never
// inherited; --pass-env can opt other variables in, but refuses QOS_* and any
// value that contains `cap:`. This is capability hygiene, not a sandbox: the
// worker runs as the invoking user with the same filesystem and network access
// and can read the parent process. Run only trusted local commands. hello's
// `network:false` is self-reported; the carrier does not enforce issue #364's
// read-only / root / network rules.
//
// The forwarded request carries the requester's ephemeral peer id in
// `relay.from` so the worker can attribute it. That is an identity already
// visible to every room member, not the room capability; the room capability,
// dyncap secret and grants are never passed, and the envelope's own fields are
// cap-scrubbed in both directions.
//
// Input is bounded: at most 256 KiB / 256 queued lines, then drops; a worker
// that stops draining stdin for ~15 s ends the relay rather than growing
// without bound. Shutdown never waits for stdin drainage: it sends a
// best-effort shutdown line, ends stdin, and starts the kill deadline at once.
// The room capability is never logged.
//
// This directory is outside the pnpm workspace. --dry-run (and the selftest)
// need NO dependencies: qospeer.mjs is imported lazily only when joining a room.
//
// Usage:
//   node exec-worker.mjs --room <cap:room:… | room-URL> [--packet <dir>] \
//     [--rgen id=path]… [--command "python -m azoth.qos worker --stdio"] \
//     [--name <label>] [--signal <wss url>] [--max-bytes <n>] [--wait <ms>] \
//     [--pass-env NAME]…
//   node exec-worker.mjs --dry-run [--packet <dir>] --command "<worker>"  # stdin→worker→stdout
//
// Exit codes: 0 clean shutdown, 1 config/spawn/protocol error, 2 no peer reached.

import { spawn } from "node:child_process";
import { createInterface } from "node:readline";
import process from "node:process";

import { generateCapability, validateCapability } from "./zfa.mjs";
import {
  DEFAULT_MAX_BYTES,
  LIMITS,
  RELAY_SCHEMA,
  CONTROL_ID_PREFIX,
  parseRelayText,
  textFromDryLine,
  relayEnvelope,
  workerRequest,
  deriveResultKind,
  summaryText,
  taxonomySummary,
  formatTaxonomySummary,
  resultMetaFor,
  splitCommand,
  extractRoomCap,
  parsePairs,
  clampMaxBytes,
  utf8Length,
  validateRelayEnvelope,
  validateRelayMeta,
  validateWorkerResponse,
  fitTextToLine,
  isValidRelayRef,
  workerEnv,
} from "./exec-worker-protocol.mjs";

const DEFAULT_SIGNAL = "wss://quantum-os-signaling.onrender.com";
const DEFAULT_COMMAND = "python -m azoth.qos worker --stdio";
const RECENT_TTL_MS = 8000;
const RECENT_MAX = 500;
const ROOM_PENDING_MAX = 512;
const ROOM_TOMBSTONE_TTL_MS = 5 * 60 * 1000;
const ROOM_TOMBSTONE_MAX = 1024;
const CONTROL_TIMEOUT_MS = 60000;
const REQUEST_TIMEOUT_DEFAULT = 60000;
const REQUEST_TIMEOUT_MIN = 100;
const REQUEST_TIMEOUT_MAX = 60 * 60 * 1000;
const STDIN_QUEUE_MAX_BYTES = 256 * 1024;
const STDIN_QUEUE_MAX_LINES = 256;
const STDIN_STALL_MS = 15000;
const SHUTDOWN_GRACE_MS = 2000;
const SHUTDOWN_TERM_MS = 500;

const hasOwn = (object, key) => Object.prototype.hasOwnProperty.call(object, key);
const isHash = (value) => typeof value === "string" && /^[0-9a-fA-F]{64}$/.test(value);
const delay = (ms) => new Promise((resolve) => {
  const timer = setTimeout(resolve, ms);
  timer.unref?.();
});

const USAGE = `exec-worker.mjs — relay room chat to an external stdio worker (issue #364)

  node exec-worker.mjs --room <cap:room:… | room-URL> [options]
  node exec-worker.mjs --dry-run [options]        # no room: stdin → worker → stdout

Options:
  --room <cap|url>     Room capability, or a full app URL whose #room= fragment
                       carries it. Required unless --dry-run. Also QOS_ROOM.
  --name <label>       Display name announced to peers (default "exec-worker").
  --packet <dir>       Packet path for the worker. When a peer is present the
                       relay asks the worker to render (posts its messages) and
                       verify (posts one verify-result).
  --rgen <id=path>     An r-gen bundle for verify (repeatable).
  --command <string>   Worker command, run WITHOUT a shell
                       (default "${DEFAULT_COMMAND}").
  --pass-env <NAME>    Pass one parent variable to the worker (repeatable).
                       The worker otherwise gets only a minimal allowlist;
                       QOS_* variables are always refused, and a value that
                       contains "cap:" is refused. A virtualenv may need
                       --pass-env PYTHONPATH (or VIRTUAL_ENV).
  --signal <url>       Signaling server (default ${DEFAULT_SIGNAL}).
  --max-bytes <n>      Max chat-line bytes relayed each way (default ${DEFAULT_MAX_BYTES},
                       clamped ${LIMITS.MIN_MAX_BYTES}..${LIMITS.WORKER_LINE_MAX}).
  --wait <ms>          Exit 2 if no peer is reached in this long (default 15000).
  --request-timeout <ms>
                       Answer a room request with an error and free its slot if
                       the worker does not reply in this long (default 60000).
  --dry-run            Do not join a room; read chat lines from stdin, print the
                       worker's rendered lines to stdout. No dependencies needed.
  --help, -h           Show this help.

Taxonomy (optional, strongly recommended): add
  "meta":{"schema":"qos-relay-taxonomy/1","category":"task|claim|sign-off|…","about":"C01"}
to a qos-relay/1 envelope so Q-OS can organise tasks, claims and sign-offs.
Untagged lines remain plain chat; a malformed meta is dropped.

The worker contract is qos.worker/1; the chat carrier is qos-relay/1. Each
forwarded request carries relay.id (the id the worker echoes) and relay.from (the
requester's ephemeral peer id). The relay sends only name and chat envelopes,
publishes no lemma or anchor, writes no chain state, and never passes the room
capability, a dyncap secret or a grant. The worker is trusted local code: it
runs with this user's filesystem and network access, and hello's network:false
is self-reported, not enforced. Rooms are p2p: someone must be present.`;

function parseArgs(argv) {
  const args = {
    name: "exec-worker",
    signal: DEFAULT_SIGNAL,
    command: DEFAULT_COMMAND,
    maxBytes: DEFAULT_MAX_BYTES,
    waitMs: 15000,
    rgenValues: [],
    passEnv: [],
    dryRun: false,
    help: false,
  };
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === "--room") args.room = argv[++i];
    else if (arg === "--name") args.name = argv[++i];
    else if (arg === "--packet") args.packet = argv[++i];
    else if (arg === "--rgen") args.rgenValues.push(argv[++i]);
    else if (arg === "--command") args.command = argv[++i];
    else if (arg === "--pass-env") args.passEnv.push(argv[++i]);
    else if (arg === "--signal") args.signal = argv[++i];
    else if (arg === "--max-bytes") args.maxBytes = Number(argv[++i]);
    else if (arg === "--wait") args.waitMs = Number(argv[++i]);
    else if (arg === "--request-timeout") args.requestTimeout = argv[++i];
    else if (arg === "--dry-run") args.dryRun = true;
    else if (arg === "--help" || arg === "-h") args.help = true;
    else if (arg !== undefined) {
      // Never echo an unknown value: it might be a room capability.
      console.error("[exec-worker] unknown argument (run --help).");
      args.unknown = true;
      args.help = true;
    }
  }
  return args;
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  if (args.help) {
    console.log(USAGE);
    process.exit(args.unknown ? 1 : 0);
  }

  const maxBytes = clampMaxBytes(args.maxBytes);
  if (maxBytes !== args.maxBytes) {
    console.error(`[exec-worker] --max-bytes clamped to ${maxBytes}`);
  }

  let requestTimeoutMs = REQUEST_TIMEOUT_DEFAULT;
  if (args.requestTimeout !== undefined) {
    const value = Number(args.requestTimeout);
    if (!Number.isFinite(value) || value <= 0) {
      console.error("[exec-worker] --request-timeout expects a positive number of milliseconds.");
      process.exit(1);
    }
    requestTimeoutMs = Math.max(REQUEST_TIMEOUT_MIN, Math.min(REQUEST_TIMEOUT_MAX, Math.trunc(value)));
    if (requestTimeoutMs !== value) {
      console.error(`[exec-worker] --request-timeout clamped to ${requestTimeoutMs}`);
    }
  }

  let argv;
  try {
    argv = splitCommand(args.command);
  } catch (error) {
    console.error(`[exec-worker] ${error.message}`);
    process.exit(1);
  }

  let rgen;
  try {
    rgen = parsePairs(args.rgenValues);
  } catch (error) {
    console.error(`[exec-worker] ${error.message}`);
    process.exit(1);
  }

  let workerEnvironment;
  try {
    workerEnvironment = workerEnv(process.env, args.passEnv);
  } catch (error) {
    // workerEnv never echoes a capability value.
    console.error(`[exec-worker] ${error.message}`);
    process.exit(1);
  }

  let roomId = null;
  if (!args.dryRun) {
    const roomArg = args.room || process.env.QOS_ROOM;
    if (!roomArg) {
      console.error("[exec-worker] no room: pass --room or set QOS_ROOM (or use --dry-run).");
      process.exit(1);
    }
    roomId = extractRoomCap(roomArg);
    if (!roomId || !roomId.startsWith("cap:room:")) {
      // Never echo the argument: it may be (or contain) the room capability.
      console.error("[exec-worker] could not parse a cap:room: token from --room/QOS_ROOM.");
      process.exit(1);
    }
    if (!validateCapability(roomId)) {
      console.error("[exec-worker] warning: the room token failed ZFA validation (continuing).");
    }
  }

  // ── state ────────────────────────────────────────────────────────────────
  const controlPending = new Map();  // ctl:<n> → {op, resolve}
  const roomPending = new Map();     // relay id (r:<n>) → room request entry
  const roomTombstones = new Map();  // completed/timed-out relay id → retired-at
  const recent = new Map();          // chat line → emitted-at
  let roomEpoch = 0;
  let packetId = "";                 // render's identity; never overwritten by a reply
  let packetHash = "";
  let peer = null;
  let peerReady = false;
  let waitTimer = null;
  let child = null;
  let childExited = false;
  let writeChain = Promise.resolve();
  let queuedBytes = 0;
  let queuedLines = 0;
  let stallTimer = null;
  let controlSeq = 0;
  let finishing = false;
  let announced = false;
  let untaggedRequests = 0;
  let hintedUntagged = false;

  function isRecent(line) {
    const now = Date.now();
    for (const [key, at] of recent) if (now - at > RECENT_TTL_MS) recent.delete(key);
    return recent.has(line);
  }

  function remember(line) {
    if (recent.size > RECENT_MAX) recent.clear();
    recent.set(line, Date.now());
  }

  function sweepTombstones(now = Date.now()) {
    for (const [id, at] of roomTombstones) {
      if (now - at > ROOM_TOMBSTONE_TTL_MS) roomTombstones.delete(id);
    }
    while (roomTombstones.size > ROOM_TOMBSTONE_MAX) {
      roomTombstones.delete(roomTombstones.keys().next().value);
    }
  }

  // ── worker process ───────────────────────────────────────────────────────
  child = spawn(argv[0], argv.slice(1), {
    shell: false,
    stdio: ["pipe", "pipe", "pipe"],
    env: workerEnvironment,
  });
  child.stdin.on("error", (error) => console.error(`[exec-worker] worker stdin: ${error.message}`));
  child.stdout.setEncoding("utf8");
  child.stderr.setEncoding("utf8");
  child.stderr.on("data", (chunk) => {
    for (const line of chunk.split("\n")) if (line) console.error(`[worker] ${line}`);
  });

  const spawned = new Promise((resolve, reject) => {
    child.once("spawn", resolve);
    child.once("error", reject);
  });
  try {
    await spawned;
  } catch (error) {
    console.error(`[exec-worker] could not run ${JSON.stringify(argv[0])}: ${error.message}`);
    process.exit(1);
  }

  child.on("exit", (code, signal) => {
    childExited = true;
    if (finishing) return;
    console.error(`[exec-worker] worker exited (${code ?? signal ?? "unknown"}).`);
    finish(1);
  });

  // One JSON object per stdout line. Every completed line is size-checked
  // before it is parsed, including a line whose newline arrives in the same
  // chunk; a partial line that exceeds the cap is dropped until its newline.
  let outputBuffer = "";
  let discarding = false;
  child.stdout.on("data", (chunk) => {
    outputBuffer += chunk;
    let newline;
    while ((newline = outputBuffer.indexOf("\n")) >= 0) {
      const raw = outputBuffer.slice(0, newline);
      outputBuffer = outputBuffer.slice(newline + 1);
      if (discarding) {
        discarding = false;
        continue;
      }
      if (utf8Length(raw) > LIMITS.WORKER_RESPONSE_MAX) {
        console.error(`[exec-worker] discarded a worker line over ${LIMITS.WORKER_RESPONSE_MAX} bytes.`);
        continue;
      }
      handleWorkerLine(raw);
    }
    if (utf8Length(outputBuffer) > LIMITS.WORKER_RESPONSE_MAX) {
      outputBuffer = "";
      discarding = true;
      console.error(`[exec-worker] discarded an over-size worker response (limit ${LIMITS.WORKER_RESPONSE_MAX} bytes).`);
    }
  });

  function clearStall() {
    if (stallTimer) {
      clearTimeout(stallTimer);
      stallTimer = null;
    }
  }

  function armStall() {
    if (stallTimer || finishing || childExited) return;
    stallTimer = setTimeout(() => {
      stallTimer = null;
      if (finishing || childExited) return;
      if (queuedBytes > 0 || queuedLines > 0) {
        console.error(`[exec-worker] the worker stopped reading stdin (${queuedLines} lines, ${queuedBytes} bytes queued); giving up.`);
        queuedBytes = 0;
        queuedLines = 0;
        finish(1);
      }
    }, STDIN_STALL_MS);
    stallTimer.unref?.();
  }

  function encodeWorkerLine(obj) {
    let encoded;
    try {
      encoded = JSON.stringify(obj);
    } catch (error) {
      console.error(`[exec-worker] could not serialize a worker line: ${error.message}`);
      return null;
    }
    if (typeof encoded !== "string") {
      console.error("[exec-worker] could not serialize a worker line.");
      return null;
    }
    const line = `${encoded}\n`;
    const bytes = utf8Length(line);
    if (bytes > LIMITS.WORKER_LINE_MAX) {
      console.error(`[exec-worker] dropped a ${bytes}-byte worker line (limit ${LIMITS.WORKER_LINE_MAX}).`);
      return null;
    }
    return { line, bytes };
  }

  /**
   * Queue one JSONL line for the worker. Returns false when the line was
   * refused (queue full, worker gone, or too large). The queue is bounded in
   * both bytes and lines; a stalled reader ends the relay after a timeout.
   */
  function send(obj, { bypassQueue = false } = {}) {
    if (finishing || childExited) return false;
    const encoded = encodeWorkerLine(obj);
    if (!encoded) return false;
    const { line, bytes } = encoded;
    if (!bypassQueue &&
      (queuedBytes + bytes > STDIN_QUEUE_MAX_BYTES || queuedLines >= STDIN_QUEUE_MAX_LINES)) {
      console.error(`[exec-worker] worker input queue is full (${queuedLines} lines, ${queuedBytes} bytes); dropped a ${bytes}-byte line.`);
      return false;
    }
    queuedBytes += bytes;
    queuedLines++;
    armStall();
    writeChain = writeChain.then(() => new Promise((resolve) => {
      let settled = false;
      const settle = (ok) => {
        if (settled) return;
        settled = true;
        queuedBytes = Math.max(0, queuedBytes - bytes);
        queuedLines = Math.max(0, queuedLines - 1);
        if (queuedBytes === 0 && queuedLines === 0) clearStall();
        resolve(ok);
      };
      if (childExited || !child.stdin.writable) {
        settle(false);
        return;
      }
      try {
        child.stdin.write(line, () => settle(true));
      } catch {
        settle(false);
      }
    })).catch(() => {
      // settle() already adjusted the accounting in every normal path.
    });
    return true;
  }

  /**
   * A relay-initiated control request. The id is in the reserved `ctl:` space,
   * never colliding with a room message id, and the entry is removed on
   * timeout so a late reply cannot accumulate.
   */
  function request(op, requestArgs = {}, { timeoutMs = CONTROL_TIMEOUT_MS, label = op } = {}) {
    const id = `${CONTROL_ID_PREFIX}${++controlSeq}`;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        controlPending.delete(id);
        reject(new Error(`${label} timed out after ${timeoutMs}ms`));
      }, timeoutMs);
      timer.unref?.();
      controlPending.set(id, {
        op,
        resolve: (response) => {
          clearTimeout(timer);
          resolve(response);
        },
      });
      if (!send(workerRequest(id, op, requestArgs))) {
        controlPending.delete(id);
        clearTimeout(timer);
        reject(new Error(`${label} could not be sent (worker input queue full or worker gone)`));
      }
    });
  }

  function handleWorkerLine(line) {
    const trimmed = line.trim();
    if (!trimmed) return;
    let response;
    try {
      response = JSON.parse(trimmed);
    } catch {
      console.error("[exec-worker] worker wrote a non-JSON stdout line (ignored).");
      return;
    }
    const checked = validateWorkerResponse(response);
    if (!checked.ok) {
      console.error(`[exec-worker] ignored a worker line: ${checked.reason}`);
      return;
    }
    const id = response.id;
    const control = controlPending.get(id);
    if (control) {
      controlPending.delete(id);
      control.resolve(response);
      return;
    }
    let entry = roomPending.get(id);
    if (entry) {
      roomPending.delete(id);
    } else {
      // Compatibility with a worker that echoes the room `msg` instead of the
      // relay id. Unambiguous only while one request uses that msg; the
      // documented contract is to echo relay.id.
      const matches = [];
      for (const [relayId, candidate] of roomPending) {
        if (candidate.msg === id) matches.push([relayId, candidate]);
      }
      if (matches.length === 1) {
        entry = matches[0][1];
        roomPending.delete(matches[0][0]);
        console.error(`[exec-worker] worker answered with the room msg id ${JSON.stringify(id)}; echo relay.id instead.`);
      } else if (matches.length > 1) {
        console.error(`[exec-worker] worker response id ${JSON.stringify(id)} is ambiguous between ${matches.length} requests; echo relay.id.`);
        return;
      }
    }
    if (entry) {
      if (entry.timer) clearTimeout(entry.timer);
      retireRelayId(entry.relayId);
      handleRoomResponse(response, entry);
      return;
    }
    if (id.startsWith(CONTROL_ID_PREFIX)) {
      if (!finishing) console.error(`[exec-worker] worker response for an unknown control id ${JSON.stringify(id)} (ignored).`);
      return;
    }
    if (roomTombstones.has(id)) {
      console.error(`[exec-worker] late/duplicate response for a completed or timed-out id ${JSON.stringify(id)} (ignored).`);
      return;
    }
    console.error(`[exec-worker] worker response with unknown id ${JSON.stringify(id)} (not posted).`);
  }

  function retireRelayId(relayId) {
    roomTombstones.delete(relayId);
    roomTombstones.set(relayId, Date.now());
    sweepTombstones();
  }

  function logHello(response) {
    if (!response.ok) {
      console.error(`[exec-worker] worker hello failed: ${summaryText(response.result, 300)}`);
      return;
    }
    const result = response.result ?? {};
    const ops = Array.isArray(result.ops) ? result.ops.join(",") : "?";
    console.log(`[exec-worker] worker ${result.worker ?? "?"}  ops=${ops}  max_line_bytes=${result.max_line_bytes ?? "?"}`);
    if (result.network !== false) {
      console.error("[exec-worker] WARNING: the worker does not report network:false. This is self-reported; the relay cannot enforce the worker's sandbox.");
    }
  }

  const helloPromise = request("hello", {}, { timeoutMs: 10000 });
  helloPromise.then(logHello).catch((error) => console.error(`[exec-worker] ${error.message}`));

  // ── posting to the room (or stdout in --dry-run) ─────────────────────────
  function postEnvelope(envelope) {
    if (finishing || childExited) return false;
    let line = fitTextToLine(envelope, { maxBytes });
    if (!line.ok) {
      console.error(`[exec-worker] dropped an outbound line: ${line.reason}`);
      if (line.code !== "too-large") return false;
      // Explicit signal instead of silently losing a result: a minimal reply
      // with the same identity, no refs/meta, and a short reason.
      const fallback = relayEnvelope({
        packet: envelope.packet,
        packet_hash: envelope.packet_hash,
        msg: envelope.msg,
        kind: envelope.kind,
        refs: [],
        requires_response: false,
        text: "result too large to render",
      });
      const fallbackLine = fitTextToLine(fallback, { maxBytes });
      if (!fallbackLine.ok) {
        console.error(`[exec-worker] could not render a fallback line either: ${fallbackLine.reason}`);
        return false;
      }
      line = fallbackLine;
    }
    const text = line.text;
    if (isRecent(text)) return false;
    remember(text);
    if (args.dryRun) {
      process.stdout.write(`${text}\n`);
    } else if (peer) {
      peer.broadcast({ kind: "chat", text });
    }
    return true;
  }

  function postRenderMessages(result) {
    const messages = Array.isArray(result?.messages) ? result.messages : [];
    if (isHash(result?.packet_hash)) packetHash = result.packet_hash;
    const posted = [];
    const accept = (envelope) => {
      if (!packetId && typeof envelope.packet === "string" && envelope.packet) packetId = envelope.packet;
      if (!packetHash && isHash(envelope.packet_hash)) packetHash = envelope.packet_hash;
      if (postEnvelope(envelope)) posted.push(envelope);
    };
    let count = 0;
    for (const message of messages) {
      if (typeof message === "string") {
        const parsed = parseRelayText(message, { maxBytes });
        if (!parsed.ok) {
          console.error(`[exec-worker] render: skipped a message line (${parsed.reason}).`);
          continue;
        }
        accept(parsed.envelope);
        count++;
        continue;
      }
      if (message && typeof message === "object") {
        if (message.schema === RELAY_SCHEMA) {
          accept(message);
        } else {
          accept(relayEnvelope({
            packet: message.packet ?? packetId ?? "packet",
            packet_hash: message.packet_hash ?? packetHash ?? "",
            msg: message.msg ?? message.id ?? `M${count + 1}`,
            kind: message.kind ?? "announce",
            refs: Array.isArray(message.refs) ? message.refs : [],
            requires_response: message.requires_response === true,
            text: message.text ?? "",
            meta: message.meta,
          }));
        }
        count++;
      }
    }
    if (!messages.length) {
      console.error("[exec-worker] render returned no messages.");
    } else {
      console.error(`[exec-worker] taxonomy: ${formatTaxonomySummary(taxonomySummary(posted))}`);
    }
  }

  function verifyResultEnvelope(result) {
    const about = packetId || "packet";
    const resultHash = isHash(result?.packet_hash) ? result.packet_hash : "";
    if (packetHash && resultHash && resultHash.toLowerCase() !== packetHash.toLowerCase()) {
      console.error(`[exec-worker] verify reported packet_hash ${resultHash.slice(0, 16)}… but render reported ${packetHash.slice(0, 16)}…; the verify-result carries the verify hash.`);
    }
    return relayEnvelope({
      packet: about,
      packet_hash: resultHash || packetHash || "",
      msg: "verify",
      kind: "verify-result",
      refs: [],
      requires_response: false,
      text: summaryText(result, maxBytes),
      meta: resultMetaFor({ about }, result),
    });
  }

  async function announcePacket() {
    if (announced || !args.packet || finishing) return;
    announced = true;
    try {
      await helloPromise;
    } catch {
      // hello already reported; the worker may still answer render/verify.
    }
    if (finishing) return;
    try {
      const rendered = await request("render", { packet: args.packet }, { timeoutMs: 30000 });
      if (finishing) return;
      if (!rendered.ok) {
        console.error(`[exec-worker] render failed: ${summaryText(rendered.result, 300)}`);
      } else {
        postRenderMessages(rendered.result);
      }
    } catch (error) {
      console.error(`[exec-worker] render: ${error.message}`);
    }
    if (finishing) return;
    try {
      const verified = await request("verify", { packet: args.packet, rgen }, { timeoutMs: 30000 });
      if (finishing) return;
      if (!verified.ok) {
        console.error(`[exec-worker] verify failed: ${summaryText(verified.result, 300)}`);
        return;
      }
      postEnvelope(verifyResultEnvelope(verified.result));
    } catch (error) {
      console.error(`[exec-worker] verify: ${error.message}`);
    }
  }

  // ── room input → worker stdin ────────────────────────────────────────────
  function handleChatText(text, from = "local") {
    if (finishing || childExited) return;
    // A peer (or a bridge) may echo a line this relay just emitted; do not
    // ask the worker to answer its own output.
    if (isRecent(text)) return;
    const parsed = parseRelayText(text, { maxBytes });
    if (!parsed.ok) {
      console.error(`[exec-worker] ignored a chat line: ${parsed.reason}.`);
      return;
    }
    const envelope = parsed.envelope;
    // Informational announce/claim/result lines are not requests. Forwarding
    // only requests keeps two relays in one room from echoing each other.
    if (envelope.requires_response !== true) return;
    const hasMeta = hasOwn(envelope, "meta");
    if (!hasMeta) {
      untaggedRequests++;
      if (untaggedRequests === 10 && !hintedUntagged) {
        hintedUntagged = true;
        console.error("[exec-worker] hint: 10 relay requests carried no meta taxonomy; it is optional but recommended so Q-OS can organise tasks, claims and sign-offs (see scripts/qos-cli/README.md).");
      }
    }
    const roomMsg = envelope.msg;
    if (roomPending.size >= ROOM_PENDING_MAX) {
      console.error("[exec-worker] too many in-flight requests; ignored.");
      return;
    }
    const relayId = `r:${++roomEpoch}`;
    const entry = {
      relayId,
      from,
      kind: envelope.kind,
      packet: envelope.packet,
      packet_hash: envelope.packet_hash,
      msg: roomMsg,
      refs: Array.isArray(envelope.refs) ? envelope.refs : [],
      meta: hasMeta ? envelope.meta : null,
      timer: null,
    };
    roomPending.set(relayId, entry);
    entry.timer = setTimeout(() => {
      if (roomPending.get(relayId) !== entry) return;
      roomPending.delete(relayId);
      retireRelayId(relayId);
      if (finishing || childExited) return;
      console.error(`[exec-worker] request ${JSON.stringify(roomMsg)} from ${JSON.stringify(String(from).slice(0, 24))}… timed out after ${requestTimeoutMs}ms.`);
      postErrorReply(entry, `worker did not answer within ${requestTimeoutMs}ms`);
    }, requestTimeoutMs);
    entry.timer.unref?.();
    // Semantic JSON forwarding: the decoded, validated envelope plus relay
    // correlation metadata. `relay` overwrites any same-named key an inbound
    // envelope might carry, so it cannot be spoofed.
    const forwarded = { ...envelope, relay: { id: relayId, from } };
    if (!send(forwarded)) {
      clearTimeout(entry.timer);
      roomPending.delete(relayId);
      console.error(`[exec-worker] the request ${JSON.stringify(roomMsg)} was not forwarded (worker input queue full or worker gone).`);
    }
  }

  function postErrorReply(entry, text) {
    postEnvelope(relayEnvelope({
      packet: entry.packet,
      packet_hash: entry.packet_hash,
      msg: `${entry.msg}-reply`,
      kind: "error",
      refs: entry.refs,
      requires_response: false,
      text,
    }));
  }

  function handleRoomResponse(response, entry) {
    if (finishing) return;
    const replyMsg = `${entry.msg}-reply`;
    if (!response.ok) {
      postErrorReply(entry, summaryText(response.result ?? response.error ?? "worker error", maxBytes));
      return;
    }
    const result = response.result;
    if (result && typeof result === "object" && !Array.isArray(result) && result.schema === RELAY_SCHEMA) {
      // A complete worker-authored envelope. It is validated, and as a REPLY to
      // a forwarded request it is always terminal, so it cannot start an echo
      // loop between two relays.
      const checked = validateRelayEnvelope(result);
      if (!checked.ok) {
        console.error(`[exec-worker] worker returned an invalid relay envelope: ${checked.reason}`);
        postErrorReply(entry, "worker returned an invalid relay envelope");
        return;
      }
      if (result.requires_response === true) {
        console.error(`[exec-worker] worker response ${JSON.stringify(entry.msg)} asked for a response; posting it terminal.`);
      }
      const envelopeHash = typeof result.packet_hash === "string" ? result.packet_hash : "";
      const packetMismatch = result.packet !== entry.packet;
      const hashMismatch = envelopeHash !== "" && entry.packet_hash !== "" &&
        envelopeHash.toLowerCase() !== entry.packet_hash.toLowerCase();
      if (packetMismatch || hashMismatch) {
        console.error(`[exec-worker] worker-authored envelope answered ${JSON.stringify(entry.msg)} with evidence for a different packet; reply withheld.`);
        postErrorReply(entry, "worker returned evidence for a different packet; reply withheld");
        return;
      }
      postEnvelope({ ...result, requires_response: false });
      return;
    }

    // Bind the reply's identity to the request. A worker that reports a
    // different packet/hash must not relabel the verification evidence.
    const workerPacket = typeof result?.packet === "string" ? result.packet : "";
    const workerHash = typeof result?.packet_hash === "string" ? result.packet_hash : "";
    const packetMismatch = workerPacket !== "" && workerPacket !== entry.packet;
    const hashMismatch = workerHash !== "" && entry.packet_hash !== "" &&
      workerHash.toLowerCase() !== entry.packet_hash.toLowerCase();
    if (packetMismatch || hashMismatch) {
      console.error(`[exec-worker] worker answered ${JSON.stringify(entry.msg)} with evidence for a different packet; reply withheld.`);
      postErrorReply(entry, "worker returned evidence for a different packet; reply withheld");
      return;
    }
    const packetHashForReply = entry.packet_hash || (isHash(workerHash) ? workerHash : "");

    let meta = entry.meta && deriveResultKind(entry.kind) === "verify-result"
      ? resultMetaFor(entry.meta, result, entry.msg)
      : null;
    if (result && typeof result === "object" && hasOwn(result, "meta")) {
      const metaCheck = validateRelayMeta(result.meta);
      if (metaCheck.ok) meta = result.meta;
      else console.error(`[exec-worker] worker meta rejected (${metaCheck.reason}); using ${meta ? "the derived" : "no"} taxonomy.`);
    }
    const refs = Array.isArray(result?.refs) && result.refs.length <= LIMITS.MAX_REFS &&
      result.refs.every(isValidRelayRef) ? result.refs : entry.refs;

    postEnvelope(relayEnvelope({
      packet: entry.packet,
      packet_hash: packetHashForReply,
      msg: replyMsg,
      kind: deriveResultKind(entry.kind),
      refs,
      requires_response: false,
      text: summaryText(result, maxBytes),
      meta,
    }));
  }

  // ── shutdown ─────────────────────────────────────────────────────────────
  async function shutdownWorker() {
    if (!child || childExited) return;
    clearStall();
    queuedBytes = 0;
    queuedLines = 0;
    // Best-effort shutdown line, bypassing the queue (a stalled queue must not
    // delay the deadline). EOF is the real signal; the exit race is next.
    try {
      const line = `${JSON.stringify(workerRequest(`${CONTROL_ID_PREFIX}${++controlSeq}`, "shutdown", {}))}\n`;
      if (child.stdin.writable) child.stdin.write(line);
    } catch {
      // Fall through to the deadline.
    }
    try {
      child.stdin.end();
    } catch {
      // Already gone.
    }
    await Promise.race([
      new Promise((resolve) => child.once("exit", resolve)),
      delay(SHUTDOWN_GRACE_MS),
    ]);
    if (childExited) return;
    try {
      child.kill("SIGTERM");
    } catch {
      // Already gone.
    }
    await delay(SHUTDOWN_TERM_MS);
    if (!childExited) {
      try {
        child.kill("SIGKILL");
      } catch {
        // Already gone.
      }
    }
  }

  async function finish(code) {
    if (finishing) return;
    finishing = true;
    if (waitTimer) clearTimeout(waitTimer);
    clearStall();
    for (const entry of roomPending.values()) if (entry.timer) clearTimeout(entry.timer);
    roomPending.clear();
    controlPending.clear();
    queuedBytes = 0;
    queuedLines = 0;
    try {
      await shutdownWorker();
    } catch {
      // Best effort.
    }
    try {
      peer?.disconnect();
    } catch {
      // Already gone.
    }
    setTimeout(() => process.exit(code), 150);
  }

  process.on("SIGINT", () => finish(0));
  process.on("SIGTERM", () => finish(0));

  // ── dry run: no room, no qospeer.mjs, no network ─────────────────────────
  if (args.dryRun) {
    console.log(`[exec-worker] dry run: ${args.packet ? `packet ${args.packet}; ` : ""}stdin → worker → stdout`);
    const reader = createInterface({ input: process.stdin, crlfDelay: Infinity });
    reader.on("line", (line) => {
      if (!line.trim() || finishing) return;
      handleChatText(textFromDryLine(line), "local");
    });
    helloPromise
      .catch(() => {})
      .then(() => {
        if (!finishing && args.packet) announcePacket();
      });
    // EOF means the operator is done. Do not wait for a non-reading worker's
    // hello timeout; shutdown has its own deadline.
    reader.on("close", () => finish(0));
    return;
  }

  // ── room mode ────────────────────────────────────────────────────────────
  const { QOSPeer } = await import("./qospeer.mjs");
  const peerId = generateCapability("peer");

  peer = new QOSPeer({
    signalingUrl: args.signal,
    roomId,
    peerId,
    onSignalingOpen: () => console.log("[exec-worker] signaling connected; joined the room"),
    onSignalingClose: () => console.log("[exec-worker] signaling closed"),
    onSignalingError: (message) => console.error(`[exec-worker] signaling: ${message}`),
    onPeerReady: (id) => {
      if (finishing) return;
      if (!peerReady) {
        peerReady = true;
        if (waitTimer) clearTimeout(waitTimer);
        waitTimer = null;
      }
      // Late joiners need the name too; a name is not signed (same as bridge).
      peer.send(id, { kind: "name", name: args.name });
      announcePacket();
    },
    onMessage: (from, data) => {
      if (finishing || from === peer.peerId) return;
      if (data && data.kind === "chat" && typeof data.text === "string") {
        handleChatText(data.text, from);
      }
    },
    onError: (error) => console.error(`[exec-worker] ${error?.message ?? error}`),
  });

  waitTimer = setTimeout(() => {
    if (peerReady || finishing) return;
    console.error(`[exec-worker] no peer reached within ${args.waitMs}ms — the relay is idle (rooms are p2p; someone must be present).`);
    finish(2);
  }, args.waitMs);

  console.log(`[exec-worker] peer ${peerId.slice(0, 18)}…  signal ${args.signal}`);
  peer.connect();
}

main().catch((error) => {
  console.error("[exec-worker] fatal:", error?.stack ?? error);
  process.exit(1);
});
