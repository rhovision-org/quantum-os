// room-setup.ts — a decision room's setup, as something people can share.
//
// A setup is the handful of choices that make a room a decision room: the
// Experience it suggests, whether it opens on Decide together, the forecast
// preference for rounds you open, and how long an objection window stays
// open. A setup link carries those choices and nothing else. It has no room
// capability in it, so opening one makes a NEW room; it cannot let anyone
// into an existing one.
//
// Every value is a local preference of whoever applies it. A setup changes
// what that browser shows first and what it proposes by default (the window
// is signed into each round it opens, so others see it there); it never sets
// another peer's rules. Pure module: no DOM, storage or network.

export type SetupTier = "simple" | "advanced" | "expert";
export type SetupForecast = "off" | "ask" | "required";

export interface RoomSetup {
  /** A suggested name for the new room. Rooms are still named per browser. */
  name?: string;
  /** The Experience the room suggests to people who join it. */
  tier?: SetupTier;
  /** Opens on Decide together (ideas → vote → objections → record). */
  decide?: boolean;
  /** Ask for a private prediction when you open a round. */
  forecast?: SetupForecast;
  /** Objection window, in seconds, for proposals you open. */
  objectionSeconds?: number;
}

export const SETUP_VERSION = 1;
export const SETUP_PARAM = "setup";
export const SETUP_PREFIX = "qos-setup:";
export const DEFAULT_WINDOW = 300;
export const MIN_WINDOW = 10;
export const MAX_WINDOW = 86_400;
export const SETUP_NAME_MAX = 60;
/** Encoded setups are short; anything much longer is not one of ours. */
export const SETUP_CODE_MAX = 1024;

/** Windows the setup dialog offers, in seconds. Any whole number in range is valid. */
export const WINDOW_CHOICES: ReadonlyArray<{ seconds: number; label: string }> = [
  { seconds: 60, label: "1 minute" },
  { seconds: 300, label: "5 minutes" },
  { seconds: 900, label: "15 minutes" },
  { seconds: 3600, label: "1 hour" },
  { seconds: 86_400, label: "1 day" },
];

const KNOWN = new Set(["v", "name", "tier", "decide", "forecast", "objectionSeconds"]);

const isTier = (v: unknown): v is SetupTier => v === "simple" || v === "advanced" || v === "expert";
const isForecast = (v: unknown): v is SetupForecast => v === "off" || v === "ask" || v === "required";

/** True for a whole number of seconds a consent round accepts. */
export function validWindow(v: unknown): v is number {
  return typeof v === "number" && Number.isInteger(v) && v >= MIN_WINDOW && v <= MAX_WINDOW;
}

/**
 * A capability must never travel in a setup, even by accident in its name:
 * a setup link is meant to be posted where anyone can read it.
 */
function carriesCapability(s: string): boolean {
  return /cap:[a-z0-9_-]*:/i.test(s);
}

/** Keep only what is valid; returns the cleaned setup and the keys dropped. */
export function normalizeSetup(raw: unknown): { setup: RoomSetup; dropped: string[] } | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const r = raw as Record<string, unknown>;
  const setup: RoomSetup = {};
  const dropped: string[] = [];
  for (const k of Object.keys(r)) if (!KNOWN.has(k)) dropped.push(k);
  if ("name" in r) {
    const n = typeof r.name === "string" ? r.name.trim() : "";
    if (n && n.length <= SETUP_NAME_MAX && !carriesCapability(n)) setup.name = n;
    else dropped.push("name");
  }
  if ("tier" in r) { if (isTier(r.tier)) setup.tier = r.tier; else dropped.push("tier"); }
  if ("decide" in r) { if (typeof r.decide === "boolean") setup.decide = r.decide; else dropped.push("decide"); }
  if ("forecast" in r) { if (isForecast(r.forecast)) setup.forecast = r.forecast; else dropped.push("forecast"); }
  if ("objectionSeconds" in r) { if (validWindow(r.objectionSeconds)) setup.objectionSeconds = r.objectionSeconds; else dropped.push("objectionSeconds"); }
  return { setup, dropped };
}

function toBase64Url(text: string): string {
  const bytes = new TextEncoder().encode(text);
  let bin = "";
  for (const b of bytes) bin += String.fromCharCode(b);
  return btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function fromBase64Url(code: string): string | null {
  if (!/^[A-Za-z0-9_-]*$/.test(code)) return null;
  try {
    const bin = atob(code.replace(/-/g, "+").replace(/_/g, "/"));
    const bytes = Uint8Array.from(bin, (c) => c.charCodeAt(0));
    return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch { return null; }
}

/** The setup as a short code (`qos-setup:…`). Keys are written in a fixed order. */
export function encodeSetup(setup: RoomSetup): string {
  const clean = normalizeSetup(setup)?.setup ?? {};
  const out: Record<string, unknown> = { v: SETUP_VERSION };
  for (const k of ["name", "tier", "decide", "forecast", "objectionSeconds"] as const) {
    if (clean[k] !== undefined) out[k] = clean[k];
  }
  return SETUP_PREFIX + toBase64Url(JSON.stringify(out));
}

/** A link that opens a new room with this setup. `base` is origin + path. */
export function setupLink(base: string, setup: RoomSetup): string {
  // The code is base64url plus one colon, all legal in a fragment, so it stays readable.
  return `${base}#${SETUP_PARAM}=${encodeSetup(setup)}`;
}

export type DecodedSetup =
  | { ok: true; setup: RoomSetup; dropped: string[] }
  | { ok: false; error: string };

/** Find the setup code in pasted text: a setup link, or the code itself. */
export function findSetupCode(input: string): string | null {
  const s = input.trim();
  if (s.startsWith(SETUP_PREFIX)) return s;
  const at = s.indexOf("#");
  if (at === -1) return null;
  let h = s.slice(at + 1);
  if (h.startsWith("/")) { const q = h.indexOf("?"); h = q === -1 ? "" : h.slice(q + 1); }
  const v = new URLSearchParams(h).get(SETUP_PARAM);
  return v ? v.trim() : null;
}

/** True when pasted text looks like a setup link or code (valid or not). */
export function looksLikeSetup(input: string): boolean {
  return findSetupCode(input) !== null;
}

/** Read a setup link or code. Errors say what to do. */
export function decodeSetup(input: string): DecodedSetup {
  const code = findSetupCode(input);
  if (!code) return { ok: false, error: "That is not a setup link. Ask for a link made with Copy setup link." };
  if (code.length > SETUP_CODE_MAX) return { ok: false, error: "That setup is too long to be a room setup. Ask for the link again." };
  const body = code.startsWith(SETUP_PREFIX) ? code.slice(SETUP_PREFIX.length) : code;
  const text = fromBase64Url(body);
  if (text === null) return { ok: false, error: "The setup link is damaged (it may have been cut short). Copy the whole link and try again." };
  let raw: unknown;
  try { raw = JSON.parse(text); } catch { return { ok: false, error: "The setup link is damaged. Copy the whole link and try again." }; }
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return { ok: false, error: "The setup link is damaged. Copy the whole link and try again." };
  const v = (raw as Record<string, unknown>).v;
  if (v !== SETUP_VERSION) {
    return { ok: false, error: `This setup was made by a different version of QuantumOS (version ${String(v)}). Reload to get the newest build, then try again.` };
  }
  if (carriesCapability(text)) {
    return { ok: false, error: "This setup contains a room key, so it was not applied. A setup link should never carry one; ask for a fresh link." };
  }
  const n = normalizeSetup(raw)!;
  return { ok: true, setup: n.setup, dropped: n.dropped.filter((k) => k !== "v") };
}

export function windowLabel(seconds: number): string {
  const hit = WINDOW_CHOICES.find((c) => c.seconds === seconds);
  if (hit) return hit.label;
  if (seconds % 3600 === 0) return `${seconds / 3600} hours`;
  if (seconds % 60 === 0) return `${seconds / 60} minutes`;
  return `${seconds} seconds`;
}

const TIER_LABEL: Record<SetupTier, string> = { simple: "Simple", advanced: "Advanced", expert: "Expert" };
const FORECAST_LABEL: Record<SetupForecast, string> = {
  off: "no prediction asked",
  ask: "ask for a private prediction",
  required: "a private prediction is required",
};

/** Plain lines describing a setup, for the chat and the dialog. */
export function describeSetup(setup: RoomSetup): string[] {
  const out: string[] = [];
  if (setup.name) out.push(`Name: ${setup.name}`);
  out.push(`Experience suggested to people who join: ${setup.tier ? TIER_LABEL[setup.tier] : "their own choice"}`);
  out.push(`Opens on Decide together: ${setup.decide ? "yes" : "no"}`);
  out.push(`When you open a round: ${FORECAST_LABEL[setup.forecast ?? "off"]}`);
  out.push(`Objection window for proposals: ${windowLabel(setup.objectionSeconds ?? DEFAULT_WINDOW)}`);
  return out;
}

/** Two setups say the same thing (defaults filled in; the name is ignored). */
export function sameSetup(a: RoomSetup, b: RoomSetup): boolean {
  return (a.tier ?? null) === (b.tier ?? null) && !!a.decide === !!b.decide &&
    (a.forecast ?? "off") === (b.forecast ?? "off") &&
    (a.objectionSeconds ?? DEFAULT_WINDOW) === (b.objectionSeconds ?? DEFAULT_WINDOW);
}
