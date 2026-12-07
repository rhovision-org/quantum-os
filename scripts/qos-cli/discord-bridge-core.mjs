// discord-bridge-core.mjs — routing and guard logic for the Discord ↔ QuantumOS
// bridge. Pure: no discord.js, no WebRTC, no I/O. Everything the daemon decides
// is decided here, so it can be tested offline (discord-bridge.selftest.mjs).
//
// The topology is a HUB, not the mesh bridge.mjs implements. bridge.mjs stands
// in N rooms and relays each room's messages to every OTHER room; a Discord
// bridge must relay each channel only to its own room and back. Reusing
// bridge.mjs's `others(src)` fan-out would cross-post every message into every
// channel, so only its echo/replay conventions are reused here:
//
//   _bridge  this process's bridge capability — drop our own relayed frames
//   _hops    set to 1 so a co-resident bridge.mjs (maxHops=1) will not fan a
//            Discord-originated message out into unrelated QOS rooms
//
// Peer identity: the bridge announces {kind:"name"} and never an `agent` field.
// agent.mjs:1266 marks a peer as an agent only on `typeof d.agent === "string"`,
// and agent.mjs:749 refuses to answer an agent peer's mention. Omitting `agent`
// is therefore what makes a Discord user's @mention reach a room's AI agent.

export const MAX_DISCORD_CONTENT = 2000;   // Discord's hard per-message limit
export const MAX_QOS_TEXT = 1800;          // headroom under Discord's limit
export const DEFAULT_ASK_PREFIX = "facil"; // role.cmd for the facilitator role
const SNOWFLAKE = /^\d{15,25}$/;
const ROOM_CAP = /^cap:room:[A-Za-z0-9:_-]+$/;
const CMD_NAME = /^[A-Za-z0-9_.-]+$/;
const CMD_PHRASE = /^[A-Za-z0-9_.-]+(?: [A-Za-z0-9_.-]+)*$/;

/** Per-route control: `/bridge on|off|status` (no argument = status). */
const BRIDGE_ACTIONS = new Set(["on", "off", "status"]);

/**
 * Read a `/bridge` control line from plain room chat. Returns null when the
 * text is not a control line at all, so ordinary chat (including a relayed
 * `[Discord: …] /bridge off`) is untouched.
 * @returns {null | {action: "on"|"off"|"status"|"invalid"}}
 */
export function parseBridgeControl(text) {
  const m = /^\/bridge(?:\s+(\S+))?\s*$/.exec(asString(text).trim());
  if (!m) return null;
  const action = (m[1] ?? "status").toLowerCase();
  return { action: BRIDGE_ACTIONS.has(action) ? action : "invalid" };
}

/** Optional consent data-flow notice posted (and optionally pinned) in the
 *  channel. Kept well under Discord's 2000-char cap. */
export const MAX_NOTICE = 1500;

const asString = (v) => (typeof v === "string" ? v : "");
const collapse = (s) => asString(s).replace(/[\r\n\t]+/g, " ").replace(/\s+/g, " ").trim();

/** Shorten a bearer capability for logs — never print a full room token. */
export function redactRoom(roomId) {
  const s = asString(roomId);
  if (s.length <= 18) return s;
  return `${s.slice(0, 18)}…`;
}

function normalizeRoute(raw, i) {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    throw new Error(`route[${i}] must be an object`);
  }
  const channelId = asString(raw.channelId).trim();
  if (!SNOWFLAKE.test(channelId)) {
    throw new Error(`route[${i}].channelId must be a Discord channel id (digits), got ${JSON.stringify(raw.channelId)}`);
  }
  const roomId = asString(raw.roomId).trim();
  if (!ROOM_CAP.test(roomId)) {
    throw new Error(`route[${i}].roomId must be a cap:room: capability`);
  }
  const name = collapse(raw.name) || `discord-${channelId.slice(-4)}`;
  if (name.length > 64) throw new Error(`route[${i}].name must be ≤64 chars`);

  const askPrefix = collapse(raw.askPrefix) || DEFAULT_ASK_PREFIX;
  if (!CMD_NAME.test(askPrefix)) {
    throw new Error(`route[${i}].askPrefix must match ${CMD_NAME}`);
  }

  const allowedCommands = [];
  for (const entry of Array.isArray(raw.allowedCommands) ? raw.allowedCommands : []) {
    const v = collapse(entry).replace(/^\/+/, "");
    if (!v) continue;
    if (!CMD_PHRASE.test(v)) throw new Error(`route[${i}].allowedCommands entry ${JSON.stringify(entry)} is not a command phrase`);
    if (!allowedCommands.includes(v)) allowedCommands.push(v);
  }

  const notice = asString(raw.notice).trim();
  if (notice.length > MAX_NOTICE) {
    throw new Error(`route[${i}].notice must be ≤${MAX_NOTICE} chars`);
  }
  const noticePin = raw.noticePin === true;

  return Object.freeze({
    channelId, roomId, name, askPrefix,
    allowedCommands: Object.freeze(allowedCommands),
    notice, noticePin,
  });
}

/**
 * Validate a parsed bridge.config.json / BRIDGE_MAP value.
 *
 * Duplicate channel ids would make route lookup ambiguous; duplicate room ids
 * would put two Discord channels in one room, which the plan treats as a leak
 * (the second channel could see the first's traffic). Both are rejected here
 * rather than at first message.
 *
 * @returns {{routes: Array, errors: string[]}}
 */
export function validateRoutes(rawRoutes) {
  const errors = [];
  if (!Array.isArray(rawRoutes)) return { routes: [], errors: ["config must be a JSON array of routes"] };
  if (rawRoutes.length === 0) return { routes: [], errors: ["config must contain at least one route"] };

  const routes = [];
  rawRoutes.forEach((raw, i) => {
    try { routes.push(normalizeRoute(raw, i)); }
    catch (e) { errors.push(e.message); }
  });

  const channels = new Map();
  const rooms = new Map();
  for (const r of routes) {
    if (channels.has(r.channelId)) errors.push(`duplicate channelId ${r.channelId} (routes ${channels.get(r.channelId)} and ${r.name})`);
    else channels.set(r.channelId, r.name);
    if (rooms.has(r.roomId)) errors.push(`duplicate roomId ${redactRoom(r.roomId)} (${rooms.get(r.roomId)} and ${r.name})`);
    else rooms.set(r.roomId, r.name);
  }
  return { routes: errors.length ? [] : routes, errors };
}

/** Remove the bridge bot's own mention forms: <@id>, <@!id>, and its managed
 *  role <@&roleId> (Discord's autocomplete often offers the role, not the bot). */
export function stripBotMentions(content, botId, roleIds = []) {
  let s = asString(content);
  if (SNOWFLAKE.test(asString(botId))) {
    s = s.replace(new RegExp(`<@!?${botId}>`, "g"), " ");
  }
  for (const rid of Array.isArray(roleIds) ? roleIds : []) {
    if (SNOWFLAKE.test(asString(rid))) s = s.replace(new RegExp(`<@&${rid}>`, "g"), " ");
  }
  return s;
}

/** Discord speaker → QOS text. The prefix is also a command-injection guard:
 *  a relayed line never *starts* with "/", so it is parsed as chat, not as a
 *  slash command. */
export function attributeDiscord(text, speaker) {
  const who = collapse(speaker) || "unknown";
  return `[Discord: ${who}] ${asString(text).trim()}`;
}

/**
 * Classify one inbound Discord message.
 *
 * Commands are recognised ONLY when the bot was mentioned; an unmentioned
 * "/foo" is ordinary chat and is prefixed, which neuters it.
 *
 * @returns {{kind:"chat", text:string}
 *          |{kind:"command", command:string, text:string}
 *          |{kind:"reject", reason:string}}
 */
export function parseInbound({ content, speaker, mentionsBot, botId, roleIds, route }) {
  const raw = asString(content);
  const base = mentionsBot ? stripBotMentions(raw, botId, roleIds) : raw;
  const trimmed = base.trim();

  if (!(mentionsBot && trimmed.startsWith("/"))) {
    return { kind: "chat", text: attributeDiscord(trimmed, speaker) };
  }

  const m = /^\/([^\s]+)(?:\s+([\s\S]*))?$/.exec(trimmed);
  if (!m) return { kind: "reject", reason: "malformed command" };

  const command = m[1].toLowerCase();
  const args = collapse(m[2] ?? "");

  if (command === "bridge") {
    const action = (args || "status").toLowerCase();
    if (!BRIDGE_ACTIONS.has(action)) {
      return { kind: "reject", reason: "/bridge takes on, off, or status" };
    }
    return { kind: "control", command, action };
  }

  if (command === "ask") {
    if (!args) return { kind: "reject", reason: "/ask needs a question" };
    // Collapsing newlines above is the injection guard: a second line cannot
    // become a second slash command inside the agent's ask handler.
    return { kind: "command", command, text: `/${route.askPrefix} ask ${args}` };
  }

  const phrase = args ? `${command} ${args}` : command;
  const allowed = route.allowedCommands.some((a) => phrase === a || phrase.startsWith(`${a} `));
  if (!allowed) {
    const list = route.allowedCommands.length ? route.allowedCommands.map((a) => `/${a}`).join(", ") : "none";
    return {
      kind: "reject",
      reason: `/${phrase} is not allowed here. Discord commands are limited to this route's allowlist (${list}); browser commands such as /poll run only in the QOS app.`,
    };
  }
  return { kind: "command", command, text: `/${phrase}` };
}

/** Split text into Discord-sized chunks, preferring newline boundaries. */
export function chunkText(text, limit = MAX_DISCORD_CONTENT) {
  const s = asString(text);
  if (s.length <= limit) return [s];
  const out = [];
  let rest = s;
  while (rest.length > limit) {
    let cut = rest.lastIndexOf("\n", limit);
    if (cut <= 0) cut = limit;
    out.push(rest.slice(0, cut));
    rest = rest.slice(cut).replace(/^\n/, "");
  }
  if (rest.length) out.push(rest);
  return out;
}

/** Bounded, time-boxed set used for both directions' replay suppression. */
export class TtlSet {
  constructor({ limit = 5000, ttlMs = 10 * 60 * 1000, now = Date.now } = {}) {
    this.limit = Math.max(1, limit);
    this.ttlMs = Math.max(0, ttlMs);
    this.now = now;
    this.map = new Map();
  }
  _purge() {
    if (!this.ttlMs) return;
    const t = this.now();
    for (const [k, at] of this.map) {
      if (t - at <= this.ttlMs) break; // insertion order == age order
      this.map.delete(k);
    }
  }
  has(key) { this._purge(); return this.map.has(key); }
  /** true the first time only. */
  seen(key) {
    if (this.has(key)) return false;
    this.map.set(key, this.now());
    while (this.map.size > this.limit) this.map.delete(this.map.keys().next().value);
    return true;
  }
}

/** Discord message id → QOS display name, so a verified reply can @-address it. */
export class ReplyTargets {
  constructor({ limit = 2000 } = {}) {
    this.limit = Math.max(1, limit);
    this.map = new Map();
  }
  set(id, name) {
    if (!id) return;
    this.map.set(id, name);
    while (this.map.size > this.limit) this.map.delete(this.map.keys().next().value);
  }
  get(id) { return id ? this.map.get(id) : undefined; }
}

const shortPeer = (id) => asString(id).replace(/^cap:peer:/, "").slice(0, 8) || "peer";

/**
 * One route = one Discord channel + one QOSPeer. Transports are injected so the
 * selftest can drive both directions with fakes; the daemon supplies the real
 * discord.js channel and QOSPeer.broadcast.
 *
 * Transport contract:
 *   sendToDiscord(text) -> Promise<string|undefined>   (sent message id)
 *   sendToQos(envelope) -> Promise<void>
 */
export class RouteRuntime {
  constructor({ route, bridgeId, now = Date.now, seenLimit = 5000, seenTtlMs = 10 * 60 * 1000, replyLimit = 2000 }) {
    if (!route) throw new Error("RouteRuntime needs a route");
    this.route = route;
    this.bridgeId = bridgeId;
    this.peerNames = new Map();
    this.seenDiscord = new TtlSet({ limit: seenLimit, ttlMs: seenTtlMs, now });
    this.seenQos = new TtlSet({ limit: seenLimit, ttlMs: seenTtlMs, now });
    this.replies = new ReplyTargets({ limit: replyLimit });
    this.sendToDiscord = null;
    this.sendToQos = null;
    this.enabled = true;              // runtime-only; config re-enables on restart
    this.stats = { toDiscord: 0, toQos: 0, ignored: 0, errors: 0, controls: 0 };
  }

  setTransports({ sendToDiscord, sendToQos }) {
    this.sendToDiscord = sendToDiscord;
    this.sendToQos = sendToQos;
  }

  _ignore(reason) { this.stats.ignored++; return { ignored: reason }; }

  async _sendDiscord(text) {
    if (!this.sendToDiscord) return [];
    const ids = [];
    for (const part of chunkText(text, MAX_DISCORD_CONTENT)) {
      const id = await this.sendToDiscord(part);
      if (id) ids.push(id);
    }
    return ids;
  }

  /** Apply `/bridge on|off|status` to this route and report it on both sides.
   *  Runtime-only: a restart returns every route to enabled. */
  async _applyControl(action, { source, actor } = {}) {
    if (action !== "status") {
      this.enabled = action === "on";
      this.stats.controls++;
    }
    const state = this.enabled ? "on" : "off";
    const who = actor ? ` — set by ${actor} via ${source}` : "";
    let error;
    try { await this._sendDiscord(`**bridge:** ${state} for this channel${who}.`); }
    catch (e) { this.stats.errors++; error = String(e?.message ?? e); }
    if (this.sendToQos) {
      // Tagged with our bridge id so this notice is never relayed back out.
      try {
        await this.sendToQos({ kind: "chat", text: `[bridge] ${state}${who}`, _bridge: this.bridgeId, _hops: 1 });
      } catch (e) { this.stats.errors++; error = error ?? String(e?.message ?? e); }
    }
    return { control: action, enabled: this.enabled, ...(error ? { error } : {}) };
  }

  /** Discord → QOS. `msg` is the daemon's normalised message shape. */
  async handleDiscord(msg) {
    if (!msg || !this.sendToQos) return this._ignore("no-transport");
    if (msg.isBot || msg.isWebhook) return this._ignore("bot");
    if (msg.channelId !== this.route.channelId) return this._ignore("channel");
    if (!msg.id || !this.seenDiscord.seen(`d:${msg.id}`)) return this._ignore("duplicate");

    const parsed = parseInbound({
      content: msg.content,
      speaker: msg.authorName,
      mentionsBot: Boolean(msg.mentionsBot),
      botId: msg.botId,
      roleIds: msg.roleIds ?? [],
      route: this.route,
    });

    if (parsed.kind === "control") {
      if (!msg.canManage) {
        try { await this._sendDiscord(`**bridge:** \`/bridge ${parsed.action}\` needs Manage Messages or Manage Channels.`); }
        catch (e) { this.stats.errors++; return { error: String(e?.message ?? e) }; }
        return { rejected: "permission" };
      }
      return this._applyControl(parsed.action, { source: "discord", actor: msg.authorName });
    }

    // Everything else is relaying: stop here while the route is off, but keep
    // control working (handled above) so `/bridge on` can re-enable it.
    if (!this.enabled) return this._ignore("disabled");

    if (parsed.kind === "reject") {
      try { await this._sendDiscord(`**bridge:** ${parsed.reason}`); }
      catch (e) { this.stats.errors++; return { error: String(e?.message ?? e) }; }
      return { rejected: parsed.reason };
    }

    let text = parsed.text;
    if (parsed.kind === "chat" && msg.referenceId) {
      const target = this.replies.get(msg.referenceId);
      if (target) text = `@${target} ${text}`;
    }
    if (text.length > MAX_QOS_TEXT) text = `${text.slice(0, MAX_QOS_TEXT - 1)}…`;

    try {
      await this.sendToQos({ kind: "chat", text, _bridge: this.bridgeId, _hops: 1 });
      this.stats.toQos++;
      return { sent: true, kind: parsed.kind };
    } catch (e) {
      this.stats.errors++;
      return { error: String(e?.message ?? e) };
    }
  }

  /** QOS → Discord. Only plain chat crosses; every other kind is refused, so
   *  sync/lemma/governance/financial envelopes cannot leak into a server. */
  async handleQos({ from, peerId, envelope }) {
    if (!envelope || typeof envelope !== "object") return this._ignore("malformed");
    if (from === peerId) return this._ignore("self");
    if (envelope._bridge === this.bridgeId) return this._ignore("echo");

    if (envelope.kind === "name") {
      const name = collapse(envelope.name);
      if (from && name) this.peerNames.set(from, name);
      return { named: true };
    }
    if (envelope.kind !== "chat") return this._ignore("kind");

    const text = asString(envelope.text);
    if (!text.trim()) return this._ignore("empty");

    // `/bridge on|off|status` from any member of the room. Possession of the
    // room capability is the authority; handled before dedupe so every explicit
    // control gets a reply, and before the enabled check so `on` still works.
    const control = parseBridgeControl(text);
    if (control) {
      if (control.action === "invalid") {
        try {
          await this.sendToQos({ kind: "chat", text: "[bridge] usage: /bridge on|off|status", _bridge: this.bridgeId, _hops: 1 });
        } catch (e) { this.stats.errors++; }
        return { control: "invalid" };
      }
      const actor = this.peerNames.get(from) ?? shortPeer(from);
      return this._applyControl(control.action, { source: "room", actor });
    }

    if (!this.enabled) return this._ignore("disabled");
    if (!this.seenQos.seen(`q:${from}:${text}`)) return this._ignore("duplicate");

    const name = this.peerNames.get(from) ?? shortPeer(from);
    try {
      const ids = await this._sendDiscord(`**${name}** ${text}`);
      for (const id of ids) this.replies.set(id, name);
      this.stats.toDiscord++;
      return { sent: true };
    } catch (e) {
      this.stats.errors++;
      return { error: String(e?.message ?? e) };
    }
  }
}
