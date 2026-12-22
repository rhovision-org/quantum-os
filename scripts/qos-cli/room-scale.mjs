#!/usr/bin/env node
// room-scale.mjs — does a room of N peers actually connect?
//
//   node room-scale.mjs [--peers 15] [--rate 200] [--burst N] [--stagger-ms 0]
//                       [--url ws://host:port] [--settle-ms 25000]
//
// Starts the REAL signaling server (packages/signaling/dist — run
// `pnpm build:signaling` first) in-process on a free port, unless --url points
// at one already running, then joins N headless peers (qospeer.mjs, the same
// transport agents use) to one room, all at once by default. It reports the
// three things a trial group needs:
//
//   chat     every peer broadcasts one line over the control plane (the sealed
//            relay on the signaling socket); a room works for chat when every
//            peer hears every other: N·(N−1) deliveries.
//   links    direct WebRTC channels open, against the overlay's own target
//            (ring ±1/±2 past five peers, full mesh at five or fewer). Calls
//            and files ride these; chat does not.
//
// plus how many frames the server refused or delayed under its rate limit.
//
// Node peers dial with no stagger, so this is HARSHER than a room of browsers
// (which pace their offers, peer.ts JOIN_STAGGER_MS / MAX_IN_FLIGHT). A room
// that passes here passes in browsers as far as the server is concerned; what
// it cannot test is a phone's NAT, which is TURN's job (docs/connection.md).
//
// `--rate 20` reproduces the old code default, the limit docs/trials.md
// measured "7 peers → 0 of 6 channels" against.
//
//   sync     on each arrival every peer sends it ~10 sealed frames (the
//            browser's join handshake: name and the sync-* state); a room
//            whose server refuses some of those has peers missing state.
//
// Exit code 0 when every chat line and join frame arrived and every overlay
// link opened.
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import { dirname, resolve } from "node:path";
import { QOSPeer } from "./qospeer.mjs";
import { generateCapability } from "./zfa.mjs";
import { ringSkipNeighbors } from "./ring-neighbors.mjs";

const args = process.argv.slice(2);
const opt = (name, dflt) => {
  const i = args.indexOf(`--${name}`);
  return i >= 0 && args[i + 1] !== undefined ? args[i + 1] : dflt;
};
const N = parseInt(opt("peers", "15"), 10);
const RATE = opt("rate", null);
const BURST = opt("burst", null);
const STAGGER_MS = parseInt(opt("stagger-ms", "0"), 10);
const SETTLE_MS = parseInt(opt("settle-ms", "25000"), 10);
// What the browser sends a peer the moment it can (app.ts onPeerReady): name,
// sync-lemmas, -currencies, -chat, -polls, -gov, -library, -macros, -wiki,
// library-have… about ten sealed frames to EACH arrival. On the socket these
// count against the same per-connection limit as the handshake.
const HANDSHAKE_FRAMES = parseInt(opt("handshake-frames", "10"), 10);
let url = opt("url", null);

let server = null;
if (!url) {
  // The limiter reads its env at import, so set it before loading the module.
  if (RATE) process.env.SIGNAL_RATE_LIMIT = RATE;
  if (BURST) process.env.SIGNAL_RATE_BURST = BURST;
  const here = dirname(fileURLToPath(import.meta.url));
  const dist = resolve(here, "../../packages/signaling/dist/server.js");
  let mod;
  try { mod = await import(dist); }
  catch (e) { console.error(`cannot load ${dist} — run \`pnpm build:signaling\` first (${e.message})`); process.exit(2); }
  const port = 4600 + Math.floor(Math.random() * 300);
  server = new mod.SignalingServer(port);
  server.start();
  url = `ws://127.0.0.1:${port}`;
  await new Promise((r) => setTimeout(r, 200));
}

const room = generateCapability("room");
const ids = Array.from({ length: N }, () => generateCapability("peer"));
const peers = [];
const heard = new Map(ids.map((id) => [id, new Set()]));
const synced = new Map(ids.map((id) => [id, new Map()]));   // who → from → sync frames received
const errors = new Map();
const count = (m, k) => m.set(k, (m.get(k) ?? 0) + 1);

for (const id of ids) {
  const p = new QOSPeer({
    signalingUrl: url, roomId: room, peerId: id, iceServers: [],
    onPeerReady: (to) => {
      for (let k = 0; k < HANDSHAKE_FRAMES; k++) p.send(to, { kind: "sync-test", k, pad: "x".repeat(400) });
    },
    onChannelOpen: () => {},
    onMessage: (from, d) => {
      if (d?.kind === "chat") heard.get(id).add(from);
      if (d?.kind === "sync-test") count(synced.get(id), from);
    },
    onError: (e) => count(errors, String(e?.message ?? e).slice(0, 60)),
  });
  peers.push(p);
}

const t0 = Date.now();
for (let i = 0; i < N; i++) {
  if (STAGGER_MS && i) await new Promise((r) => setTimeout(r, STAGGER_MS));
  peers[i].connect();
}
console.log(`${N} peers joining ${url}${STAGGER_MS ? ` (${STAGGER_MS}ms apart)` : " (all at once)"}…`);

// Everyone speaks once the room has had a moment to assemble, then again near
// the end — the second round is what a late, rate-limited joiner would miss.
await new Promise((r) => setTimeout(r, 3000 + N * STAGGER_MS));
for (const p of peers) p.broadcast({ kind: "chat", text: `hello from ${p.peerId.slice(9, 15)}` });
await new Promise((r) => setTimeout(r, SETTLE_MS));

const sorted = [...ids].sort();
let wantLinks = 0, haveLinks = 0;
const edges = new Set();
for (const id of ids) for (const n of ringSkipNeighbors(sorted, id)) edges.add([id, n].sort().join("|"));
wantLinks = edges.size;
for (const e of edges) {
  const [a, b] = e.split("|");
  const pa = peers[ids.indexOf(a)];
  if (pa._channelOpen(pa.channels.get(b))) haveLinks++;
}
const wantChat = N * (N - 1);
let haveChat = 0;
for (const s of heard.values()) haveChat += s.size;

// Every peer is owed HANDSHAKE_FRAMES from every other (the handshake fires on
// both sides of each arrival, so at least that many).
let wantSync = N * (N - 1), haveSync = 0;
for (const m of synced.values()) for (const c of m.values()) if (c >= HANDSHAKE_FRAMES) haveSync++;
if (!HANDSHAKE_FRAMES) wantSync = haveSync = 0;

const secs = ((Date.now() - t0) / 1000).toFixed(1);
console.log(`after ${secs}s:`);
console.log(`  chat   ${haveChat}/${wantChat} deliveries${haveChat === wantChat ? " ✓" : " ✗"}`);
if (HANDSHAKE_FRAMES) console.log(`  sync   ${haveSync}/${wantSync} pairs got all ${HANDSHAKE_FRAMES} join frames${haveSync === wantSync ? " ✓" : " ✗"}`);
console.log(`  links  ${haveLinks}/${wantLinks} overlay channels open${haveLinks === wantLinks ? " ✓" : " ✗"}`);
if (errors.size) for (const [m, c] of errors) console.log(`  error  ${c}× ${m}`);
if (server) {
  const st = server.rateStats?.();
  if (st) console.log(`  server refused ${st.refused} · paced ${st.paced} frames`);
}

for (const p of peers) { try { p.disconnect(); } catch {} }
server?.stop();
setTimeout(() => process.exit(haveChat === wantChat && haveSync === wantSync && haveLinks === wantLinks ? 0 : 1), 300);
