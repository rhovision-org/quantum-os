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
// A chat line containing the marker `qos-relay/1 ` is parsed (fail closed on an
// unknown schema, bad JSON, over-size, or a `cap:` token). When it asks for a
// response (`requires_response: true`) the envelope after the marker is written
// VERBATIM to the worker's stdin as one JSONL line; informational announce /
// claim / result lines are not forwarded, so two relays cannot echo each other.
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
// malformed one is dropped (fail closed). It is NOT a `qos.event/1` type.
//
// ── Worker side: qos.worker/1 ─────────────────────────────────────────────
//
//   stdin   {"schema":"qos.worker/1","id":"hello","op":"hello","args":{}}
//           …plus the forwarded qos-relay/1 objects above (dispatch on schema)
//   stdout  {"schema":"qos.worker/1","id":"hello","ok":true,"result":{…}}
//   stderr  diagnostics, never posted to the room
//
// The relay drives hello at startup; with --packet it also drives render (posts
// the packet's announce/claims) and verify (posts one verify-result) once a
// peer is present; and shutdown on exit. A worker response to a room message is
// rendered back as qos-relay/1 chat using the request's packet, hash, msg and
// refs — a verify-request/challenge becomes a verify-result.
//
// ── Safety ────────────────────────────────────────────────────────────────
//
// Chat is untrusted: JSON parse + size/cap checks only, never eval, never a
// shell. --command is split into argv and spawned with shell:false. The worker
// receives no room capability, peer id, dyncap secret or grant; `cap:` is
// scrubbed in both directions. The room cap is never logged.
//
// This directory is outside the pnpm workspace. --dry-run (and the selftest)
// need NO dependencies: qospeer.mjs is imported lazily only when joining a room.
//
// Usage:
//   node exec-worker.mjs --room <cap:room:… | room-URL> [--packet <dir>] \
//     [--rgen id=path]… [--command "python -m azoth.qos worker --stdio"] \
//     [--name <label>] [--signal <wss url>] [--max-bytes <n>] [--wait <ms>]
//   node exec-worker.mjs --dry-run [--packet <dir>] --command "<worker>"  # stdin→worker→stdout
//
// Exit codes: 0 clean shutdown, 1 config/spawn/protocol error, 2 no peer reached.

import { spawn } from "node:child_process";
import { createInterface } from "node:readline";
import process from "node:process";

import { generateCapability, validateCapability } from "./zfa.mjs";
import {
  DEFAULT_MAX_BYTES,
  WORKER_SCHEMA,
  LIMITS,
  RELAY_SCHEMA,
  parseRelayText,
  textFromDryLine,
  chatLine,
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
} from "./exec-worker-protocol.mjs";

const DEFAULT_SIGNAL = "wss://quantum-os-signaling.onrender.com";
const DEFAULT_COMMAND = "python -m azoth.qos worker --stdio";
const RECENT_TTL_MS = 8000;
const RECENT_MAX = 500;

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
  --signal <url>       Signaling server (default ${DEFAULT_SIGNAL}).
  --max-bytes <n>      Max chat-line bytes relayed each way (default ${DEFAULT_MAX_BYTES},
                       clamped ${LIMITS.MIN_MAX_BYTES}..${LIMITS.WORKER_LINE_MAX}).
  --wait <ms>          Exit 2 if no peer is reached in this long (default 15000).
  --dry-run            Do not join a room; read chat lines from stdin, print the
                       worker's rendered lines to stdout. No dependencies needed.
  --help, -h           Show this help.

Taxonomy (optional, strongly recommended): add
  "meta":{"schema":"qos-relay-taxonomy/1","category":"task|claim|sign-off|…","about":"C01"}
to a qos-relay/1 envelope so Q-OS can organise tasks, claims and sign-offs.
Untagged lines remain plain chat; a malformed meta is dropped.

The worker contract is qos.worker/1; the chat carrier is qos-relay/1. The relay
sends only name and chat envelopes, publishes no lemma or anchor, writes no chain
state, and gives the worker no capability. Rooms are p2p: someone must be present.`;

function parseArgs(argv) {
  const args = {
    name: "exec-worker",
    signal: DEFAULT_SIGNAL,
    command: DEFAULT_COMMAND,
    maxBytes: DEFAULT_MAX_BYTES,
    waitMs: 15000,
    rgenValues: [],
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
    else if (arg === "--signal") args.signal = argv[++i];
    else if (arg === "--max-bytes") args.maxBytes = Number(argv[++i]);
    else if (arg === "--wait") args.waitMs = Number(argv[++i]);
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
  const pending = new Map();         // worker request id → control resolver or room request
  const recent = new Map();          // chat line → emitted-at
  let knownPacketId = "";
  let knownPacketHash = "";
  let peer = null;
  let peerReady = false;
  let waitTimer = null;
  let child = null;
  let childExited = false;
  let writeChain = Promise.resolve();
  let finishing = false;
  let announced = false;
  let roomMessageSeq = 0;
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

  // ── worker process ───────────────────────────────────────────────────────
  child = spawn(argv[0], argv.slice(1), { shell: false, stdio: ["pipe", "pipe", "pipe"] });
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

  function send(obj) {
    let encoded;
    try {
      encoded = JSON.stringify(obj);
    } catch (error) {
      console.error(`[exec-worker] could not serialize a worker line: ${error.message}`);
      return writeChain;
    }
    const line = `${encoded}\n`;
    if (utf8Length(line) > LIMITS.WORKER_LINE_MAX) {
      console.error(`[exec-worker] dropped a ${utf8Length(line)}-byte worker line (limit ${LIMITS.WORKER_LINE_MAX}).`);
      return writeChain;
    }
    writeChain = writeChain
      .then(() => new Promise((resolve) => {
        if (!child.stdin.writable) return resolve();
        child.stdin.write(line, () => resolve());
      }))
      .catch(() => {});
    return writeChain;
  }

  let outputBuffer = "";
  let discarding = false;
  child.stdout.on("data", (chunk) => {
    outputBuffer += chunk;
    let newline;
    while ((newline = outputBuffer.indexOf("\n")) >= 0) {
      const line = outputBuffer.slice(0, newline);
      outputBuffer = outputBuffer.slice(newline + 1);
      if (discarding) {
        discarding = false;
        continue;
      }
      handleWorkerLine(line);
    }
    if (utf8Length(outputBuffer) > LIMITS.WORKER_RESPONSE_MAX) {
      outputBuffer = "";
      discarding = true;
      console.error(`[exec-worker] discarded an over-size worker response (limit ${LIMITS.WORKER_RESPONSE_MAX} bytes).`);
    }
  });

  function request(op, requestArgs, id = op) {
    return new Promise((resolve) => {
      pending.set(String(id), { origin: "control", op, resolve });
      send(workerRequest(id, op, requestArgs));
    });
  }

  function withTimeout(promise, ms, label) {
    return Promise.race([
      promise,
      new Promise((_, reject) => {
        const timer = setTimeout(() => reject(new Error(`${label} timed out after ${ms}ms`)), ms);
        timer.unref?.();
      }),
    ]);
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
    if (!response || response.schema !== WORKER_SCHEMA) {
      console.error("[exec-worker] worker response has an unknown schema (ignored).");
      return;
    }
    const entry = pending.get(String(response.id));
    if (!entry) {
      console.error(`[exec-worker] worker response with unknown id ${JSON.stringify(response.id)} (not posted).`);
      return;
    }
    pending.delete(String(response.id));
    if (entry.origin === "control") {
      entry.resolve(response);
      return;
    }
    handleRoomResponse(response, entry);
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
      console.error("[exec-worker] WARNING: the worker does not report network:false; the relay cannot enforce its sandbox.");
    }
  }

  const helloPromise = withTimeout(request("hello", {}), 10000, "hello");
  helloPromise.then(logHello).catch((error) => console.error(`[exec-worker] ${error.message}`));

  // ── posting to the room (or stdout in --dry-run) ─────────────────────────
  function postEnvelope(envelope) {
    const line = chatLine(envelope, { maxBytes });
    if (!line.ok) {
      console.error(`[exec-worker] dropped an outbound line: ${line.reason}`);
      return false;
    }
    if (isRecent(line.text)) return false;
    remember(line.text);
    if (envelope.packet) knownPacketId = envelope.packet;
    if (envelope.packet_hash) knownPacketHash = envelope.packet_hash;
    if (args.dryRun) {
      process.stdout.write(`${line.text}\n`);
    } else if (peer) {
      peer.broadcast({ kind: "chat", text: line.text });
    }
    return true;
  }

  function postRenderMessages(result) {
    const messages = Array.isArray(result?.messages) ? result.messages : [];
    if (result?.packet_hash) knownPacketHash = String(result.packet_hash);
    const posted = [];
    const accept = (envelope) => {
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
            packet: message.packet ?? knownPacketId ?? "packet",
            packet_hash: message.packet_hash ?? knownPacketHash ?? "",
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
    const about = knownPacketId || "packet";
    return relayEnvelope({
      packet: about,
      packet_hash: result?.packet_hash ?? knownPacketHash ?? "",
      msg: "verify",
      kind: "verify-result",
      refs: [],
      requires_response: false,
      text: summaryText(result, maxBytes),
      meta: resultMetaFor({ about }, result),
    });
  }

  async function announcePacket() {
    if (announced || !args.packet) return;
    announced = true;
    try {
      await helloPromise;
    } catch {
      // hello already reported; the worker may still answer render/verify.
    }
    try {
      const rendered = await withTimeout(request("render", { packet: args.packet }), 30000, "render");
      if (!rendered.ok) {
        console.error(`[exec-worker] render failed: ${summaryText(rendered.result, 300)}`);
      } else {
        postRenderMessages(rendered.result);
      }
    } catch (error) {
      console.error(`[exec-worker] render: ${error.message}`);
    }
    try {
      const verified = await withTimeout(
        request("verify", { packet: args.packet, rgen }),
        30000,
        "verify",
      );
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
  function handleChatText(text) {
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
    const hasMeta = Object.prototype.hasOwnProperty.call(envelope, "meta");
    if (!hasMeta) {
      untaggedRequests++;
      if (untaggedRequests === 10 && !hintedUntagged) {
        hintedUntagged = true;
        console.error("[exec-worker] hint: 10 relay requests carried no meta taxonomy; it is optional but recommended so Q-OS can organise tasks, claims and sign-offs (see scripts/qos-cli/README.md).");
      }
    }
    const id = typeof envelope.msg === "string" && envelope.msg ? envelope.msg : `relay-${++roomMessageSeq}`;
    const cutoff = Date.now() - 5 * 60 * 1000;
    for (const [key, entry] of pending) {
      if (entry.origin === "room" && entry.at < cutoff) pending.delete(key);
    }
    if (pending.has(id)) {
      console.error(`[exec-worker] duplicate in-flight message id ${JSON.stringify(id)}; ignored.`);
      return;
    }
    if (pending.size >= 512) {
      console.error("[exec-worker] too many in-flight requests; ignored.");
      return;
    }
    pending.set(id, {
      origin: "room",
      kind: envelope.kind,
      packet: envelope.packet,
      packet_hash: envelope.packet_hash,
      msg: envelope.msg || id,
      refs: Array.isArray(envelope.refs) ? envelope.refs : [],
      meta: hasMeta ? envelope.meta : null,
      at: Date.now(),
    });
    // Forward the JSON after the marker verbatim, as the issue specifies.
    send(envelope);
  }

  function handleRoomResponse(response, entry) {
    const replyMsg = entry.msg ? `${entry.msg}-reply` : "reply";
    if (!response.ok) {
      postEnvelope(relayEnvelope({
        packet: entry.packet || knownPacketId || "packet",
        packet_hash: entry.packet_hash || knownPacketHash || "",
        msg: replyMsg,
        kind: "error",
        refs: Array.isArray(entry.refs) ? entry.refs : [],
        requires_response: false,
        text: summaryText(response.result ?? response.error ?? "worker error", maxBytes),
      }));
      return;
    }
    const result = response.result;
    if (result && typeof result === "object" && result.schema === RELAY_SCHEMA) {
      postEnvelope(result);
      return;
    }
    const derived = entry.meta && deriveResultKind(entry.kind) === "verify-result"
      ? resultMetaFor(entry.meta, result, entry.msg)
      : null;
    postEnvelope(relayEnvelope({
      packet: result?.packet ?? entry.packet ?? knownPacketId ?? "packet",
      packet_hash: result?.packet_hash ?? entry.packet_hash ?? knownPacketHash ?? "",
      msg: replyMsg,
      kind: deriveResultKind(entry.kind),
      refs: Array.isArray(result?.refs) ? result.refs : (Array.isArray(entry.refs) ? entry.refs : []),
      requires_response: false,
      text: summaryText(result, maxBytes),
      meta: result?.meta ?? derived,
    }));
  }

  // ── shutdown ─────────────────────────────────────────────────────────────
  async function shutdownWorker() {
    if (childExited) return;
    try {
      // Register the id so the worker's reply is not reported as unsolicited;
      // the exit below is what the relay actually waits on.
      request("shutdown", {});
      await writeChain;
    } catch {
      // Fall through to the wait/kill below.
    }
    await Promise.race([
      new Promise((resolve) => child.once("exit", resolve)),
      new Promise((resolve) => {
        const timer = setTimeout(resolve, 2000);
        timer.unref?.();
      }),
    ]);
    if (!childExited) {
      try {
        child.kill("SIGTERM");
      } catch {
        // Already gone.
      }
      await new Promise((resolve) => {
        const timer = setTimeout(resolve, 500);
        timer.unref?.();
      });
      if (!childExited) {
        try {
          child.kill("SIGKILL");
        } catch {
          // Already gone.
        }
      }
    }
  }

  async function finish(code) {
    if (finishing) return;
    finishing = true;
    if (waitTimer) clearTimeout(waitTimer);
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
      if (!line.trim()) return;
      handleChatText(textFromDryLine(line));
    });
    const startupDone = helloPromise
      .catch(() => {})
      .then(() => (args.packet ? announcePacket() : undefined));
    reader.on("close", () => {
      startupDone.finally(() => finish(0));
    });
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
      if (from === peer.peerId) return;
      if (data && data.kind === "chat" && typeof data.text === "string") {
        handleChatText(data.text);
      }
    },
    onError: (error) => console.error(`[exec-worker] ${error?.message ?? error}`),
  });

  waitTimer = setTimeout(() => {
    if (peerReady) return;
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
