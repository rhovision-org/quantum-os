#!/usr/bin/env node
// Static server for the built browser app used by the real-browser UX stories.
// Serves packages/browser/dist under /quantum-os/ over plain HTTP on loopback:
// localhost is a secure context for Web Crypto, and ws:// from an http page
// avoids the mixed-content block a local signaling server would hit under HTTPS.

import { createServer } from "node:http";
import { createReadStream, existsSync, statSync } from "node:fs";
import { extname, join, normalize, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const HERE = fileURLToPath(new URL(".", import.meta.url));
const DIST = resolve(HERE, "../../dist");
const PREFIX = "/quantum-os";
const PORT = Number(process.argv[2] ?? process.env.QOS_UX_PORT ?? 4273);

const MIME = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".wasm": "application/wasm",
  ".ico": "image/x-icon",
  ".webmanifest": "application/manifest+json",
};

const server = createServer((req, res) => {
  try {
    const url = new URL(req.url ?? "/", `http://${req.headers.host ?? "127.0.0.1"}`);
    let pathname = decodeURIComponent(url.pathname);
    if (pathname === "/" || pathname === PREFIX) {
      res.writeHead(302, { Location: `${PREFIX}/` });
      res.end();
      return;
    }
    if (!pathname.startsWith(`${PREFIX}/`)) {
      res.writeHead(404, { "Content-Type": "text/plain" });
      res.end("not found");
      return;
    }
    pathname = pathname.slice(PREFIX.length);
    const rel = normalize(pathname).replace(/^([/\\])+/, "");
    let file = resolve(join(DIST, rel));
    if (!file.startsWith(DIST)) {
      res.writeHead(403, { "Content-Type": "text/plain" });
      res.end("forbidden");
      return;
    }
    if (!existsSync(file) || statSync(file).isDirectory()) file = join(DIST, "index.html");
    if (!existsSync(file)) {
      res.writeHead(404, { "Content-Type": "text/plain" });
      res.end("not found");
      return;
    }
    const headers = {
      "Content-Type": MIME[extname(file).toLowerCase()] ?? "application/octet-stream",
      "Cache-Control": "no-store",
    };
    if (req.method === "HEAD") { res.writeHead(200, headers); res.end(); return; }
    res.writeHead(200, headers);
    createReadStream(file).pipe(res);
  } catch (error) {
    res.writeHead(500, { "Content-Type": "text/plain" });
    res.end(error instanceof Error ? error.message : String(error));
  }
});

server.listen(PORT, "127.0.0.1", () => {
  console.log(`[qos-ux-static] http://127.0.0.1:${PORT}${PREFIX}/ -> ${DIST}`);
});

for (const sig of ["SIGINT", "SIGTERM"]) {
  process.on(sig, () => { server.close(() => process.exit(0)); });
}
