// room-names.ts — human names for room tabs, and the slug that carries one in
// the address bar.
//
// A room is identified by its capability (`cap:room:…`), which is a bearer
// secret and unreadable besides. A name is the opposite: something a person
// chose, safe to have on screen, and what the tab shows. The name is NOT the
// room — two browsers can call different rooms by the same name — so it never
// replaces the cap anywhere authority matters. It is a local label that an
// invite link carries along so the person joining sees the same one.
//
// Uniqueness is per browser: the store is this browser's own, so "already
// taken" means taken among the rooms this browser has joined. There is no
// registry to make it global, by design (no server, no trust).
//
// URL shape (the hash, so switching rooms never reloads the page):
//
//   #/my-room                               the active room, cap hidden
//   #/my-room?name=My+Room&room=cap:room:…  revealed, and the invite link
//   #room=cap:room:…                        legacy / unnamed — still accepted
//
// Pure: no DOM, no storage. `test/room-names.test.mjs` covers it.

/** Longest name accepted. The tab shows the whole name, so it has to end somewhere. */
export const ROOM_NAME_MAX = 60;

/** Trim and collapse internal whitespace; the name as it will be stored and shown. */
export function normalizeRoomName(raw: string): string {
  return raw.replace(/\s+/g, " ").trim();
}

/**
 * The URL form of a name: lowercase ASCII letters and digits joined by single
 * dashes. Accents are folded ("Café" → "cafe"); anything else separates words.
 * Two names with the same slug are the same name, for uniqueness.
 */
export function slugify(name: string): string {
  return normalizeRoomName(name)
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

/** The room (if any) whose name has this slug. `names` is roomId → name. */
export function findRoomBySlug(slug: string, names: ReadonlyMap<string, string>): string | null {
  const s = slugify(slug);
  if (!s) return null;
  for (const [roomId, name] of names) if (slugify(name) === s) return roomId;
  return null;
}

/** Is `name` used by a room other than `selfRoomId`? */
function takenBy(name: string, names: ReadonlyMap<string, string>, selfRoomId?: string): string | null {
  const owner = findRoomBySlug(name, names);
  return owner && owner !== selfRoomId ? owner : null;
}

/** The first of "Name 2", "Name 3", … that no other room uses. */
export function suggestRoomName(name: string, names: ReadonlyMap<string, string>, selfRoomId?: string): string {
  const base = normalizeRoomName(name).replace(/\s+\d+$/, "") || "Room";
  for (let n = 2; ; n++) {
    const suffix = ` ${n}`;
    const candidate = base.slice(0, ROOM_NAME_MAX - suffix.length).trimEnd() + suffix;
    if (!takenBy(candidate, names, selfRoomId)) return candidate;
  }
}

export type RoomNameCheck =
  | { ok: true; name: string; slug: string }
  | { ok: false; error: string; suggestion?: string };

/**
 * Check a proposed name against the names this browser already uses.
 * `selfRoomId` is the room being (re)named, so keeping its own name is fine.
 */
export function checkRoomName(
  raw: string,
  names: ReadonlyMap<string, string>,
  selfRoomId?: string,
): RoomNameCheck {
  const name = normalizeRoomName(raw);
  if (!name) return { ok: false, error: "Give the room a name." };
  if (name.length > ROOM_NAME_MAX) {
    return { ok: false, error: `That name is ${name.length} characters — keep it to ${ROOM_NAME_MAX}.` };
  }
  if (/^cap:/i.test(name)) return { ok: false, error: "A name can't start with “cap:” — that looks like a capability." };
  const slug = slugify(name);
  if (!slug) return { ok: false, error: "A name needs at least one letter or digit." };
  const owner = takenBy(name, names, selfRoomId);
  if (owner) {
    const existing = names.get(owner) ?? name;
    return {
      ok: false,
      error: `A room named “${existing}” already exists.`,
      suggestion: suggestRoomName(name, names, selfRoomId),
    };
  }
  return { ok: true, name, slug };
}

export interface RoomHash {
  /** The `#/slug` part, if the hash has one. */
  slug: string | null;
  /** Everything else: `room`, `name`, and whatever other parameters were there. */
  params: URLSearchParams;
}

/** Read a location hash (with or without the leading `#`) in either shape. */
export function parseRoomHash(hash: string): RoomHash {
  let h = hash.startsWith("#") ? hash.slice(1) : hash;
  let slug: string | null = null;
  if (h.startsWith("/")) {
    const q = h.indexOf("?");
    const path = q === -1 ? h.slice(1) : h.slice(1, q);
    h = q === -1 ? "" : h.slice(q + 1);
    try { slug = decodeURIComponent(path) || null; } catch { slug = path || null; }
  }
  return { slug, params: new URLSearchParams(h) };
}

/** The invite-link parameter that carries a room's suggested experience. */
export const INVITE_TIER_PARAM = "tier";

/**
 * The experience an invite link suggests, if any. A suggestion is advisory:
 * the joiner's browser asks before applying it, and an explicit choice always
 * wins. (The type is kept loose so this module stays free of tiers.ts.)
 */
export function tierFromInvite(input: string): "simple" | "advanced" | "expert" | null {
  const s = input.trim();
  const i = s.indexOf("#");
  if (i === -1) return null;
  const v = parseRoomHash(s.slice(i)).params.get(INVITE_TIER_PARAM);
  return v === "simple" || v === "advanced" || v === "expert" ? v : null;
}

export const INVITE_PRESET_PARAM = "preset";
/** Room presets an invite can carry. Only "decide" (Decide together) exists today. */
export type RoomPreset = "decide";

/**
 * The room preset an invite link names, if any. Like the tier, a preset is a
 * presentation hint: it changes what the joiner is shown first, never what
 * they are allowed to do.
 */
export function presetFromInvite(input: string): RoomPreset | null {
  const s = input.trim();
  const i = s.indexOf("#");
  if (i === -1) return null;
  return parseRoomHash(s.slice(i)).params.get(INVITE_PRESET_PARAM) === "decide" ? "decide" : null;
}

export const INVITE_FORECAST_PARAM = "forecast";
export type ForecastMode = "off" | "ask" | "required";
export function parseForecastMode(value: unknown): ForecastMode | null {
  return value === "off" || value === "ask" || value === "required" ? value : null;
}
export interface RoomPresetChoice { preset: RoomPreset; forecast?: ForecastMode; objectionSeconds?: number; }

/** The old string-valued preset remains readable; malformed values do not enable a prompt. */
export function readRoomPreset(value: unknown): RoomPresetChoice | null {
  if (value === "decide") return { preset: "decide" };
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const v = value as Record<string, unknown>;
  if (v.preset !== "decide") return null;
  const out: RoomPresetChoice = { preset: "decide" };
  const forecast = parseForecastMode(v.forecast);
  if (forecast) out.forecast = forecast;
  // The objection window for proposals this browser opens (a room setup).
  if (typeof v.objectionSeconds === "number" && Number.isInteger(v.objectionSeconds) && v.objectionSeconds >= 10 && v.objectionSeconds <= 86_400) out.objectionSeconds = v.objectionSeconds;
  return out;
}

/** An invite can suggest a local opener preference, not set another peer's policy.
 * Bind the suggestion to exactly one matching room and one unambiguous preset.
 */
export function forecastFromInvite(input: string, roomId: string): ForecastMode | null {
  const at = input.indexOf("#");
  if (at < 0) return null;
  const { params } = parseRoomHash(input.slice(at));
  const rooms = params.getAll("room"), presets = params.getAll(INVITE_PRESET_PARAM);
  const modes = params.getAll(INVITE_FORECAST_PARAM);
  if (rooms.length !== 1 || rooms[0] !== roomId || presets.length !== 1 ||
      presets[0] !== "decide" || modes.length !== 1) return null;
  return parseForecastMode(modes[0]);
}

/** Resolve an opening without touching storage or the wire. Only a supplied
 * nonblank prediction enters the existing commitment/validation path.
 */
export function chooseOpeningForecast(mode: ForecastMode, ask: () => string | null):
  { open: true; prediction?: string } | { open: false } {
  if (mode === "off") return { open: true };
  const answer = ask()?.trim();
  if (answer) return { open: true, prediction: answer };
  return mode === "ask" ? { open: true } : { open: false };
}

/** Add (or remove) the suggested-experience parameter on an invite hash. */
export function setInviteTier(params: URLSearchParams, tier: "simple" | "advanced" | "expert" | null): void {
  if (tier) params.set(INVITE_TIER_PARAM, tier);
  else params.delete(INVITE_TIER_PARAM);
}

/** Write a hash (including `#`), or "" when there is nothing to carry. */
export function buildRoomHash(slug: string | null, params: URLSearchParams): string {
  // `:` is legal in a fragment; keep `cap:room:…` readable and matchable by
  // the `room=(cap:room:…)` pattern older code and pasted links rely on.
  const q = params.toString().replace(/%3A/gi, ":");
  if (slug) return `#/${slug}${q ? `?${q}` : ""}`;
  return q ? `#${q}` : "";
}

/**
 * The name a pasted invite link carries, if any: its `name=` parameter, else
 * nothing (a bare slug is only a lowercase stand-in for the name, so it is not
 * used as one).
 */
export function nameFromInvite(input: string): string | null {
  const s = input.trim();
  const i = s.indexOf("#");
  if (i === -1) return null;
  const name = parseRoomHash(s.slice(i)).params.get("name");
  return name ? normalizeRoomName(name) || null : null;
}
