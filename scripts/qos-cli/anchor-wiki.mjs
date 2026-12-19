#!/usr/bin/env node
// anchor-wiki.mjs — anchor a static Federated Wiki site's page heads on rholo.
//
// The chain stores the *proof*, not the wiki: one signed WikiHeads value with
// each page's head hash, journal head, sequence, last edit and JSON URI. The
// deploy's signed registry slot is the anchor; the site's page JSON stays where
// any FedWiki interface can read it.
//
//   node anchor-wiki.mjs --site /path/to/site --key-file ~/.config/quantum-os/wiki-anchor.key
//
// Options:
//   --site <dir>         site root containing system/sitemap.json and <slug>.json
//   --site-url <url>     canonical site URL (default https://jimscarver.com)
//   --key-file <path>    secp256k1 deploy key (default ~/.config/quantum-os/wiki-anchor.key)
//   --node <url>         rholo node (default https://playground.rhobot.net)
//   --phlo-limit <n>     default 2,000,000
//   --phlo-price <n>     default 1
//   --faucet             request 0.3 test REV for this key before anchoring
//   --dry-run            print the WikiHeads value and stop
//
// The tool writes <site>/system/anchors.json. Run the site build afterwards to
// bake the anchor badge into the pages and generate /anchors/.

import { createHash } from "node:crypto";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join, resolve } from "node:path";
import {
  deployTerm,
  publicKeyOf,
  registryUriOf,
  revAddressOf,
  wrapProgram,
} from "./rholang-client.mjs";

const args = process.argv.slice(2);
const arg = (name, fallback) => {
  const i = args.indexOf(name);
  return i >= 0 && args[i + 1] ? args[i + 1] : fallback;
};
const flag = (name) => args.includes(name);

const site = resolve(arg("--site", "."));
const siteUrl = arg("--site-url", "https://jimscarver.com").replace(/\/+$/, "");
const keyFile = arg(
  "--key-file",
  join(homedir(), ".config", "quantum-os", "wiki-anchor.key"),
);
const node = arg("--node", "https://playground.rhobot.net").replace(/\/+$/, "");
const chain = /testnet/i.test(node) ? "testnet" : "playground";
const phloLimit = Number(arg("--phlo-limit", "2000000"));
const phloPrice = Number(arg("--phlo-price", "1"));
const faucet = flag("--faucet");
const dryRun = flag("--dry-run");

const fail = (message) => {
  console.error(`anchor-wiki: ${message}`);
  process.exit(1);
};
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const sha256 = (s) => createHash("sha256").update(s, "utf8").digest("hex");
const isObj = (v) => !!v && typeof v === "object" && !Array.isArray(v);

/** Exact port of quantum-os wiki.ts canonicalJson. */
function canonicalJson(v) {
  if (Array.isArray(v)) return `[${v.map(canonicalJson).join(",")}]`;
  if (isObj(v)) {
    return `{${Object.keys(v)
      .sort()
      .map((k) => `${JSON.stringify(k)}:${canonicalJson(v[k])}`)
      .join(",")}}`;
  }
  return JSON.stringify(v ?? null);
}

const pageHash = (page) => `sha256:${sha256(canonicalJson(page))}`;
const valueHash = (value) => `sha256:${sha256(canonicalJson(value))}`;

/** A JSON value as a Rholang string literal (quote and backslash escaped). */
function rholangString(s) {
  return `"${s.replace(/\\/g, "\\\\").replace(/"/g, '\\"')}"`;
}

async function readJson(path) {
  return JSON.parse(readFileSync(path, "utf8"));
}

async function postJson(path, body) {
  const res = await fetch(node + path, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  const text = await res.text();
  if (!res.ok) throw new Error(`${path} answered ${res.status}: ${text}`);
  try {
    return JSON.parse(text);
  } catch {
    return text;
  }
}

async function deployStatus(signature) {
  const res = await fetch(`${node}/api/v1/deploy-status/${signature}`);
  if (!res.ok) throw new Error(`deploy-status answered ${res.status}`);
  return res.json();
}

async function waitForDeploy(signature, label) {
  for (let i = 0; i < 60; i++) {
    const status = await deployStatus(signature);
    if (status?.ProcessedWithSuccess) {
      return status.ProcessedWithSuccess;
    }
    if (status?.ProcessedWithError) {
      throw new Error(
        `${label} failed: ${status.ProcessedWithError.deployError || "processed with error"}`,
      );
    }
    await sleep(1000);
  }
  throw new Error(`${label} did not finalize within 60s`);
}

/** Read the registry slot at a specific block; rholo stores `(nonce, value)` directly. */
async function readAnchorAtBlock(blockHash, registry) {
  const term = `new lookup(\`rho:registry:lookup\`), stored in {
  lookup!(\`${registry}\`, *stored) |
  for (@record <- stored) {
    match record { (n, value) => { return!((n, value)) }  _ => { Nil } }
  }
}`;
  const res = await fetch(`${node}/api/explore-deploy-by-block-hash`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      term: wrapProgram(term, "eval"),
      blockHash,
      usePreStateHash: false,
    }),
  });
  if (!res.ok) return null;
  const body = await res.json();
  const tuple = body?.expr?.[0]?.ExprTuple?.data;
  return tuple?.[1]?.ExprString?.data ?? null;
}

async function requestFaucet(address) {
  console.log(`faucet: requesting 0.3 test REV for ${address}`);
  const reply = await postJson("/api/v1/faucet", { address });
  if (!reply?.deployId) throw new Error(`faucet did not return a deployId: ${JSON.stringify(reply)}`);
  await waitForDeploy(reply.deployId, "faucet");
  console.log(`faucet: funded (${reply.amount} drops)`);
}

function buildHeads() {
  const sitemapPath = join(site, "system", "sitemap.json");
  if (!existsSync(sitemapPath)) fail(`no ${sitemapPath}`);
  const sitemap = JSON.parse(readFileSync(sitemapPath, "utf8"));
  if (!Array.isArray(sitemap) || !sitemap.length) fail("system/sitemap.json is empty");

  const pages = {};
  for (const entry of sitemap) {
    const slug = entry.slug;
    const path = join(site, `${slug}.json`);
    if (!existsSync(path)) fail(`missing page ${path}`);
    const page = JSON.parse(readFileSync(path, "utf8"));
    const journal = Array.isArray(page.journal) ? page.journal : [];
    const last = journal[journal.length - 1];
    pages[slug] = {
      title: page.title,
      head: pageHash(page),
      journalHead: last ? `sha256:${sha256(canonicalJson(last))}` : null,
      seq: journal.length,
      updated: last?.date ?? null,
      uri: `${siteUrl}/${slug}.json`,
    };
  }

  const previousPath = join(site, "system", "anchors.json");
  let previous = null;
  if (existsSync(previousPath)) {
    previous = JSON.parse(readFileSync(previousPath, "utf8"));
  }

  const publicKey = publicKeyOf(readKey());
  const registry = registryUriOf(readKey());
  const anchoredAt = Date.now();
  const value = {
    format: "fedwiki-wikiheads/1",
    site: siteUrl,
    owner: publicKey,
    registry,
    seq: (previous?.seq ?? 0) + 1,
    previous: previous?.deployId ?? null,
    anchoredAt,
    pages,
  };
  return { value, previous, publicKey, registry };
}

function readKey() {
  if (!existsSync(keyFile)) fail(`no key file ${keyFile}`);
  const key = readFileSync(keyFile, "utf8").trim();
  if (!/^[0-9a-fA-F]{64}$/.test(key)) fail(`${keyFile} is not a 32-byte hex key`);
  return key;
}

function writeSnapshot({ value, previous, publicKey, registry, deploy, encoded, verified, chain }) {
  const snapshot = {
    format: value.format,
    site: value.site,
    chain,
    node,
    shard: deploy.shard,
    registry,
    deployer: publicKey,
    revAddress: revAddressOf(readKey()),
    deployId: deploy.signature,
    blockNumber: deploy.block?.blockNumber ?? null,
    blockHash: deploy.block?.blockHash ?? null,
    anchoredAt: value.anchoredAt,
    seq: value.seq,
    previous: value.previous,
    valueEncoding: "base64",
    valueBase64: encoded,
    valueHash: valueHash(value),
    onchainVerified: verified,
    pages: value.pages,
  };
  const path = join(site, "system", "anchors.json");
  writeFileSync(path, JSON.stringify(snapshot, null, 2) + "\n");
  console.log(`wrote ${path}`);
  console.log(`deploy ${deploy.signature}`);
  if (deploy.block) {
    console.log(`block ${deploy.block.blockNumber} ${deploy.block.blockHash}`);
  }
  if (previous?.deployId && previous.deployId === value.previous) {
    console.log(`previous anchor ${previous.deployId}`);
  }
}

(async () => {
  if (!existsSync(keyFile)) fail(`no key file ${keyFile} (run with --faucet after creating one, or point --key-file at a funded key)`);
  const { value, previous, publicKey, registry } = buildHeads();
  console.log(`site: ${siteUrl}`);
  console.log(`pages: ${Object.keys(value.pages).length}`);
  console.log(`owner: ${publicKey}`);
  console.log(`registry: ${registry}`);
  console.log(`seq: ${value.seq}`);
  const valueJson = JSON.stringify(value);
  const encoded = Buffer.from(valueJson, "utf8").toString("base64");
  console.log(`valueHash: ${valueHash(value)}`);
  console.log(`valueBase64: ${encoded.length} chars`);
  if (dryRun) {
    console.log(JSON.stringify(value, null, 2));
    console.log(`base64: ${encoded}`);
    return;
  }

  if (faucet) await requestFaucet(revAddressOf(readKey()));

  const status = await (await fetch(`${node}/api/v1/status`)).json();
  const shard = status.shardId || "/playground";
  const cfg = { url: node, shard, phloLimit, phloPrice, key: readKey(), nonce: value.seq };
  console.log(`node: ${node} shard ${shard} block ${status.latestBlockNumber}`);

  // Rholang string literals have no escape sequences, so the JSON rides as
  // base64. The site snapshot keeps the decoded record and the exact base64.
  const term = `return!(${rholangString(encoded)})`;
  const result = await deployTerm(cfg, term, { waitAttempts: 30 });
  if (!result.ok) fail(`deploy refused: ${result.message}`);
  console.log(`submitted ${result.sig}`);
  const settlement = await waitForDeploy(result.sig, "anchor deploy");
  const deploy = {
    signature: result.sig,
    shard,
    block: settlement.block ?? null,
  };
  let verified = false;
  if (deploy.block?.blockHash) {
    const onchain = await readAnchorAtBlock(deploy.block.blockHash, registry);
    if (onchain !== encoded) {
      fail("the anchor landed but the registry value at that block does not match the submitted WikiHeads");
    }
    verified = true;
    console.log("onchain anchor verified");
  } else {
    console.warn("warning: no block hash in the deploy result; the snapshot is unverified");
  }
  writeSnapshot({ value, previous, publicKey, registry, deploy, encoded, verified, chain });
})();
