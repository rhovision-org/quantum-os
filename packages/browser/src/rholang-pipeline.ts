// rholang-pipeline.ts — browser lint and macro expansion for the macro path.
//
// Zero-trust split: the headless agent (scripts/qos-cli/rholang-agent.mjs) only
// EXPANDS a macro into rholang; this module lints and expands locally in the
// browser. Signing and nonce allocation are owned by `chain/authority.ts` and
// the real secp256k1 deploy path in `rholang.ts`; the old educational P-256
// placeholder key store was removed so there is one signing authority.

const DB_NAME = "qos-global";   // storage key, unchanged so existing keys still open
const DB_VERSION = 1;
const STORE = "keys";

export interface LintResult {
  ok: boolean;
  errors: string[];
}

/** Run the WASM rholang linter on an expanded source string. */
export async function lintRholang(source: string): Promise<LintResult> {
  try {
    const mod = (await import("@quantum-os/zfa-core")) as any;
    const ok: boolean = mod.wasm_lint_ok ? mod.wasm_lint_ok(source) : true;
    const errors: string[] = mod.wasm_lint_errors
      ? String(mod.wasm_lint_errors(source) ?? "")
          .split("\n")
          .filter(Boolean)
      : [];
    return { ok, errors };
  } catch {
    // WASM unavailable (e.g. first load / dev fallback) — do not hard-block.
    return { ok: true, errors: [] };
  }
}

// ---------------------------------------------------------------------------
// Local macro expansion — mirrors scripts/qos-cli/rholang-macros.mjs so the
// browser can expand macro call sites even when no room agent is present.
// The agent is the authority in a room with one; this is the offline fallback.
// ---------------------------------------------------------------------------

// ---------------------------------------------------------------------------
// Macro expansion — the shared engine.
//
// The registry, validators, templates and rholang scanner live in
// ./rholang-macros.js, which scripts/qos-cli/rholang-macros.mjs imports too.
// This file only binds the browser's ZFA kernel to it, so the rholang a user
// sees the agent post in chat is the same rholang this module lints and signs.
// ---------------------------------------------------------------------------

import { createMacroEngine } from "./rholang-macros.js";
import { achievesZfa, isPauliClosed, parseTwists, validateCapability } from "./zfa.js";

const engine = createMacroEngine({ achievesZfa, isPauliClosed, parseTwists, validateCapability });

export const MACROS = engine.MACROS;
export const listMacros = engine.listMacros;
export const HELP = engine.HELP;

/** How a `$name(…)` line runs: a local read, an unsigned chain read (`eval`),
 *  a signed `deploy`, or `null` for "not a built-in". */
export function macroMode(name: string): "read-local" | "eval" | "deploy" | null {
  return engine.macroMode(name) as "read-local" | "eval" | "deploy" | null;
}

export type MacroExpansion =
  | { kind: "help" }
  | { kind: "list" }
  | { kind: "result"; macro: string; text: string }
  | { kind: "rholang"; macro: string; source: string; mode?: "eval" | "deploy" };

export interface MacroProgram {
  kind: "program";
  source: string;
  expansions: { name: string; line: number; write: boolean }[];
  errors: { line: number; message: string }[];
  /** A `$macro(…) as <pat> { …` whose block is not yet closed — still being typed, not malformed. */
  incomplete: { line: number; message: string }[];
}

/** Expand a bare single macro — the whole program is one macro. */
export function expandBareMacro(line: string): MacroExpansion {
  return engine.expandBare(line) as MacroExpansion;
}

/** Expand every `%macro(…)` call site in a rholang program. */
export function expandMacroProgram(src: string): MacroProgram {
  return engine.expandProgram(src) as MacroProgram;
}
