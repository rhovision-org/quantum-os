// test/state/helpers/harness.mjs — shared, dependency-free harness for the
// state-management conformance suite. Uses the repo's existing esbuild
// data-URL bundling pattern and injected clocks/storages/ports.

import { build } from "esbuild";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const HERE = dirname(fileURLToPath(import.meta.url));
export const BROWSER_ROOT = join(HERE, "..", "..", "..");

export async function loadSource(exportSource, sourcefile = "state-test-entry.ts") {
  const result = await build({
    stdin: {
      contents: exportSource,
      resolveDir: BROWSER_ROOT,
      loader: "ts",
      sourcefile,
    },
    bundle: true,
    format: "esm",
    platform: "node",
    write: false,
    target: "es2022",
  });
  const code = result.outputFiles[0].text;
  return import("data:text/javascript;base64," + Buffer.from(code).toString("base64"));
}

export async function loadModule(relPath, sourcefile = "state-test-entry.ts") {
  return loadSource(`export * from "${relPath}";`, sourcefile);
}

/** Tiny deterministic sync/async test runner in the repo's style. */
export function createRunner(label) {
  let passed = 0;
  let failed = 0;
  return {
    async test(name, fn) {
      try {
        await fn();
        passed++;
        console.log(`ok   ${name}`);
      } catch (error) {
        failed++;
        console.error(`FAIL ${name}`);
        console.error(error && error.stack ? error.stack : String(error));
      }
    },
    summary() {
      console.log(`${label}: ${passed} passed, ${failed} failed`);
      if (failed > 0) process.exitCode = 1;
      return failed === 0;
    },
  };
}

export function assert(condition, message) {
  if (!condition) throw new Error(message ?? "assertion failed");
}

export function assertEqual(actual, expected, message = "") {
  const a = JSON.stringify(actual);
  const e = JSON.stringify(expected);
  if (a !== e) throw new Error(`${message} expected ${e} got ${a}`);
}

export function assertThrows(fn, pattern = null, message = "") {
  let threw = false;
  try { fn(); } catch (error) {
    threw = true;
    if (pattern && !pattern.test(error instanceof Error ? error.message : String(error))) {
      throw new Error(`${message} threw unexpected error: ${error instanceof Error ? error.message : String(error)}`);
    }
  }
  if (!threw) throw new Error(message ? `${message}: expected throw` : "expected throw");
}

export function makeClock(start = 0) {
  let value = start;
  return {
    now: () => value,
    advance(ms) { value += ms; return value; },
    set(v) { value = v; return value; },
  };
}

/** Deterministic seeded PRNG (mulberry32). */
export function makePrng(seed) {
  let state = (seed >>> 0) || 0x9e3779b9;
  const next = () => {
    state = (state + 0x6D2B79F5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  return {
    next,
    int(n) { return Math.floor(next() * n); },
    bool(p = 0.5) { return next() < p; },
    pick(list) { return list[Math.floor(next() * list.length)]; },
    shuffle(list) {
      const out = [...list];
      for (let i = out.length - 1; i > 0; i--) {
        const j = Math.floor(next() * (i + 1));
        [out[i], out[j]] = [out[j], out[i]];
      }
      return out;
    },
  };
}

/** Fault-injecting in-memory storage implementing StorageLike. */
export class FaultyStorage {
  constructor(initial = {}) {
    this.map = new Map(Object.entries(initial));
    this.failGet = false;
    this.failSet = false;
    this.failRemove = false;
    this.failSetAfter = Infinity;
    this.writes = 0;
  }

  getItem(key) {
    if (this.failGet) throw new Error("storage get failed");
    return this.map.has(key) ? this.map.get(key) : null;
  }

  setItem(key, value) {
    if (this.failSet || this.writes >= this.failSetAfter) throw new Error("quota exceeded");
    this.writes++;
    this.map.set(key, String(value));
  }

  removeItem(key) {
    if (this.failRemove) throw new Error("storage remove failed");
    this.map.delete(key);
  }

  keys() { return [...this.map.keys()]; }
  dump() { return Object.fromEntries(this.map); }
}

export function factorial(n) {
  let out = 1;
  for (let i = 2; i <= n; i++) out *= i;
  return out;
}

export function permutations(list) {
  if (list.length <= 1) return [[...list]];
  const out = [];
  for (let i = 0; i < list.length; i++) {
    const rest = [...list.slice(0, i), ...list.slice(i + 1)];
    for (const tail of permutations(rest)) out.push([list[i], ...tail]);
  }
  return out;
}
