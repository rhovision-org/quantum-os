// Run from packages/browser. Only use a signaling server you can test.
// CHROMIUM=chromium-browser node test/nine-peer-trial.mjs <signal-url> [1..10]
import { build } from "esbuild";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { mkdtemp, rm } from "node:fs/promises";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";

async function trial(QOSPeer, generateCapability, ringSkipNeighbors, signalingUrl) {
  const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
  const roomId = generateCapability("room");
  const ids = Array.from({ length: 9 }, () => generateCapability("peer"));
  const sorted = [...ids].sort();
  const directions = ids.flatMap((_, i) => ids.flatMap((_, j) => i === j ? [] : [[i, j]]));
  const required = directions.filter(([i, j]) => ringSkipNeighbors(sorted, ids[i]).has(ids[j]));
  const roster = new Set(), sealed = new Set(), direct = new Set();
  const errors = [];
  const peers = ids.map((peerId, i) => new QOSPeer({
    peerId, roomId, signalingUrl, iceServers: [],
    onPeerJoined(id) { if (ids.includes(id) && id !== peerId) roster.add(id + peerId); },
    onPeerLeft(id) { roster.delete(id + peerId); },
    onSignalingError(message) { errors.push(/rate limit/i.test(message) ? "rate limit" : "server error"); },
    onMessage(from, data) {
      if (!ids.includes(from) || from === peerId || data?.from !== from || data.to !== peerId) return;
      if (data.path === "sealed") sealed.add(from + peerId);
      if (data.path === "direct") direct.add(from + peerId);
    },
  }));
  const start = performance.now();
  const elapsed = () => Math.round(performance.now() - start);
  const ready = ([i, j]) => peers[i].hasChannel(ids[j])
    && peers[i].hasSocketChannel(ids[j], "stream") && peers[i].hasSocketChannel(ids[j], "dgram");
  const result = { passed: false };
  let stage = "join";
  async function until(label, condition, timeout) {
    stage = label;
    const end = elapsed() + timeout;
    while (!condition()) {
      if (elapsed() >= end) throw Error(label);
      await sleep(100);
    }
  }
  function send(path) {
    for (const [i, j] of directions) {
      const payload = { from: ids[i], to: ids[j], path };
      if (!peers[i].send(ids[j], payload, { bulk: path === "direct" })) throw Error(path);
    }
  }
  try {
    if (required.length !== 36 || new Set(ids).size !== 9) throw Error("topology");
    for (const peer of peers) {
      await peer.connect();
      await sleep(500);
    }
    await until("roster", () => roster.size === 72 && peers.every(p => p.isSignalingUp()), 20000);
    result.rosterMs = elapsed();
    send("sealed");
    await until("control", () => sealed.size === 72, 15000);
    await until("overlay", () => required.every(ready), 50000);
    result.overlayMs = elapsed();
    result.defaultDirections = directions.filter(ready).length;
    // Pin one end of each extra pair. Keep the default topology measurement separate.
    for (const [i, j] of directions) {
      if (i < j && !peers[i].hasChannel(ids[j])) {
        peers[i].pinNeighbor(ids[j]);
        await sleep(120);
      }
    }
    await until("mesh", () => directions.every(ready), 30000);
    result.meshMs = elapsed();
    send("direct");
    await until("delivery", () => direct.size === 72, 10000);
    await sleep(500);
    stage = "final";
    result.passed = errors.length === 0 && roster.size === 72
      && peers.every(p => p.isSignalingUp()) && directions.every(ready);
  } catch {
    result.failedAt = stage;
  } finally {
    Object.assign(result, { elapsedMs: elapsed(), roster: roster.size, sealed: sealed.size,
      overlay: required.filter(ready).length, open: directions.filter(ready).length,
      direct: direct.size, errors: errors.slice(0, 5) });
    for (const peer of peers) peer.disconnect();
  }
  return result;
}

// Force simultaneous first offers before delivering either. Use real browser
// SDP, ICE and SCTP, with an in-memory signaling barrier for reproducibility.
async function glare(QOSPeer) {
  const ids = ["a", "b"];
  const received = new Set();
  const peers = ids.map((peerId, i) => new QOSPeer({
    peerId, roomId: "local", signalingUrl: "", iceServers: [],
    onMessage(from, data) {
      if (from === ids[1-i] && data === "probe-" + from) received.add(from);
    },
  }));
  const frames = [[], []];
  const started = performance.now();
  try {
    peers.forEach((peer, i) => { peer.signal = msg => frames[i].push(msg); });
    await Promise.all(peers.map((peer, i) => peer.initiateConnection(ids[1-i])));
    const offers = frames.map(queue => queue.find(m => m.type === "offer"));
    await Promise.all(peers.map((peer, i) => peer.handleOffer(ids[1-i], offers[1-i].sdp)));
    const answer = frames[0].find(m => m.type === "answer");
    await peers[1].handleAnswer(ids[0], answer.sdp);
    let sent = false;
    while (performance.now() - started < 10000 && received.size < 2) {
      for (let i = 0; i < 2; i++) {
        for (const m of frames[i].splice(0)) {
          if (m.type === "ice") await peers[1-i].handleIce(ids[i], m.candidate);
        }
      }
      if (!sent && peers.every((p, i) => p.hasChannel(ids[1-i]))) {
        sent = true;
        peers.forEach((p, i) => p.send(ids[1-i], "probe-" + ids[i], { bulk: true }));
      }
      await new Promise(resolve => setTimeout(resolve, 50));
    }
    return { passed: received.size === 2, openedBoth: sent, delivered: received.size };
  } finally {
    peers.forEach(p => p.disconnect());
  }
}

const collision = process.argv[2] === "--glare";
const signal = collision ? null : new URL(process.argv[2]);
const count = Number(process.argv[3] ?? 1);
if ((signal && !["ws:", "wss:"].includes(signal.protocol)) || !Number.isInteger(count) || count < 1 || count > 10)
  throw Error("Expected a WebSocket URL and 1 to 10 attempts");
const code = await build({
  stdin: { resolveDir: process.cwd(), contents: `
    import { QOSPeer, ringSkipNeighbors } from "./src/peer.ts";
    import { generateCapability } from "./src/zfa.ts";
    ${collision ? `(${glare})(QOSPeer)` :
      `(${trial})(QOSPeer, generateCapability, ringSkipNeighbors, ${JSON.stringify(signal.href)})`}
      .catch(e => ({ passed: false, exception: e.name }))
      .then(result => fetch("/result", { method: "POST", body: JSON.stringify(result) }));
  ` },
  bundle: true, format: "esm", write: false, external: ["@quantum-os/zfa-core"],
});

async function attempt() {
  const profile = await mkdtemp(join(tmpdir(), "qos-nine-"));
  let browser, timer;
  const { promise, resolve, reject } = Promise.withResolvers();
  const server = createServer(async (req, res) => {
    if (req.url === "/result" && req.method === "POST") {
      let body = "";
      for await (const chunk of req) body += chunk;
      res.end();
      try { resolve(JSON.parse(body)); } catch (error) { reject(error); }
    } else if (req.url === "/trial.js") {
      res.writeHead(200, { "Content-Type": "text/javascript" });
      res.end(code.outputFiles[0].text);
    } else {
      res.end('<!doctype html><script type="module" src="/trial.js"></script>');
    }
  });
  try {
    server.listen(0, "127.0.0.1");
    await once(server, "listening");
    browser = spawn(process.env.CHROMIUM || "chromium", [
      "--headless", "--disable-gpu", "--no-first-run", "--disable-background-networking",
      "--user-data-dir=" + profile, "http://127.0.0.1:" + server.address().port,
    ], { stdio: "ignore" });
    browser.on("error", reject);
    browser.on("exit", () => reject(Error("Browser exited before reporting")));
    timer = setTimeout(() => reject(Error("Browser timeout")), 150000);
    return await promise;
  } finally {
    clearTimeout(timer);
    server.close();
    if (browser?.pid && browser.exitCode === null && !browser.signalCode) {
      const exit = once(browser, "exit");
      browser.kill();
      await exit;
    }
    await rm(profile, { recursive: true, force: true, maxRetries: 3 });
  }
}

console.log(JSON.stringify({ origin: signal?.origin ?? "local-glare", count, started: new Date(), node: process.version }));
for (let i = 1; i <= count; i++) {
  const result = await attempt();
  console.log(JSON.stringify({ attempt: i, ...result }));
  if (!result.passed) {
    process.exitCode = 1;
    break;
  }
}
