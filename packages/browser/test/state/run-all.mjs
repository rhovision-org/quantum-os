#!/usr/bin/env node
// test/state/run-all.mjs — deterministic runner for the state-management
// conformance suite. Spawns each *.test.mjs file in sorted order so a failure
// names the module; forwards --filter=<substr> and STATE_SEED.

import { spawnSync } from "node:child_process";
import { readdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const HERE = dirname(fileURLToPath(import.meta.url));
const filterArg = process.argv.find((a) => a.startsWith("--filter="));
const filter = filterArg ? filterArg.slice("--filter=".length) : "";
const files = readdirSync(HERE)
  .filter((f) => f.endsWith(".test.mjs"))
  .filter((f) => !filter || f.includes(filter))
  .sort();

if (files.length === 0) {
  console.error(`no state tests${filter ? ` matching ${filter}` : ""}`);
  process.exit(1);
}

let failures = 0;
for (const file of files) {
  console.log(`\n=== ${file} ===`);
  const result = spawnSync(process.execPath, [join(HERE, file)], {
    stdio: "inherit",
    env: { ...process.env, STATE_SEED: process.env.STATE_SEED ?? "1" },
  });
  if (result.status !== 0) failures++;
}

console.log(`\nstate suite: ${files.length - failures}/${files.length} file(s) passed`);
process.exit(failures === 0 ? 0 : 1);
