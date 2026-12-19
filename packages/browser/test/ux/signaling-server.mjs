#!/usr/bin/env node
// Real signaling server on a loopback port for the browser UX suite. Imports the
// compiled server from packages/signaling/dist (built before the UX suite runs).

import { fileURLToPath } from "node:url";
import { resolve } from "node:path";

const HERE = fileURLToPath(new URL(".", import.meta.url));
const BUILD = resolve(HERE, "../../../signaling/dist/server.js");
const { SignalingServer } = await import(`file://${BUILD}`);

const PORT = Number(process.argv[2] ?? process.env.QOS_UX_SIGNAL_PORT ?? 4577);
const server = new SignalingServer(PORT);
process.env.SIGNAL_GRACE_MS = process.env.SIGNAL_GRACE_MS ?? "1500";
server.start();
console.log(`[qos-ux-signal] ws://127.0.0.1:${PORT}`);

for (const sig of ["SIGINT", "SIGTERM"]) {
  process.on(sig, () => {
    try { server.stop(); } catch { /* ignore */ }
    process.exit(0);
  });
}
