#!/usr/bin/env node
// discord-bridge.mjs — one Discord bot process, N Discord channels, N native
// QuantumOS rooms (one QOSPeer per room; QOSPeer is single-room by design).
//
//   node --env-file=.env discord-bridge.mjs [--config bridge.config.json]
//
// Topology is a hub: channel A ↔ room A, channel B ↔ room B, never A → room B.
// See discord-bridge-core.mjs for why that differs from bridge.mjs's mesh.
//
// The bridge is a communications peer, not an agent: it announces a plain
// {kind:"name"} and never an `agent` field, so room agents treat Discord
// speakers as humans and answer their @mentions (agent.mjs:749/:1266).
//
// It relays ordinary chat ONLY. Lemmas, sync-*, governance, capability and
// financial envelopes are never forwarded, and Discord bots/webhooks are
// ignored. Message bodies are never logged.

import fs from "node:fs";
import { Client, GatewayIntentBits, Events, Partials, PermissionFlagsBits } from "discord.js";
import { QOSPeer } from "./qospeer.mjs";
import { generateCapability } from "./zfa.mjs";
import { validateRoutes, redactRoom, RouteRuntime } from "./discord-bridge-core.mjs";

const DEFAULT_SIGNAL = "wss://quantum-os-signaling.onrender.com";
const TAG = "[discord-bridge]";

const USAGE = `discord-bridge — relay Discord channels to QuantumOS rooms

  node --env-file=.env discord-bridge.mjs [--config <file>]

Environment:
  DISCORD_TOKEN   Bot token (required; Message Content intent must be enabled)
  QOS_SIGNAL      Signaling server (default ${DEFAULT_SIGNAL})
  BRIDGE_MAP      JSON array of routes; overrides the config file
  BRIDGE_CONFIG   Config path (default ./bridge.config.json)

Config entry: { "channelId", "roomId", "name"?, "askPrefix"?, "allowedCommands"? }
  /ask is translated to /<askPrefix> ask; other commands must be allowlisted.
  Only a message that @mentions the bot is treated as a command.
`;

function parseArgs(argv) {
  const a = { config: process.env.BRIDGE_CONFIG || "./bridge.config.json", help: false };
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === "--config") a.config = argv[++i];
    else if (argv[i] === "--help" || argv[i] === "-h") a.help = true;
  }
  return a;
}

function loadRawRoutes(file) {
  if (process.env.BRIDGE_MAP) return JSON.parse(process.env.BRIDGE_MAP);
  return JSON.parse(fs.readFileSync(file, "utf8"));
}

const log = (route, ...rest) => console.log(TAG, route ? `${route.name}:` : "", ...rest);
const warn = (route, ...rest) => console.warn(TAG, route ? `${route.name}:` : "", ...rest);

async function main() {
  const args = parseArgs(process.argv.slice(2));
  if (args.help) { console.log(USAGE); return; }

  const token = process.env.DISCORD_TOKEN;
  if (!token) { console.error(`${TAG} DISCORD_TOKEN is not set.`); process.exit(1); }
  const signalingUrl = process.env.QOS_SIGNAL || DEFAULT_SIGNAL;

  let raw;
  try { raw = loadRawRoutes(args.config); }
  catch (e) {
    console.error(`${TAG} could not read config (${process.env.BRIDGE_MAP ? "BRIDGE_MAP" : args.config}): ${e.message}`);
    process.exit(1);
  }

  const { routes, errors } = validateRoutes(raw);
  if (errors.length) {
    for (const e of errors) console.error(`${TAG} config: ${e}`);
    process.exit(1);
  }

  const bridgeId = generateCapability("peer");
  const client = new Client({
    intents: [GatewayIntentBits.Guilds, GatewayIntentBits.GuildMessages, GatewayIntentBits.MessageContent],
    partials: [Partials.Channel],
  });

  /** channelId -> { route, runtime, peer } */
  const byChannel = new Map();
  for (const route of routes) {
    byChannel.set(route.channelId, {
      route,
      runtime: new RouteRuntime({ route, bridgeId }),
      peer: null,
      channel: null,
    });
  }

  async function sendToChannel(entry, text) {
    const channel = entry.channel ?? await client.channels.fetch(entry.route.channelId);
    entry.channel = channel;
    // allowedMentions.parse = [] suppresses @everyone/@here and role/user pings
    // in relayed text; stripping the characters would not, because Discord
    // renders a mention from its text form.
    const sent = await channel.send({ content: text, allowedMentions: { parse: [] } });
    return sent.id;
  }

  function startRoute(entry) {
    const { route, runtime } = entry;
    const peerId = generateCapability("peer");
    const peer = new QOSPeer({
      signalingUrl,
      roomId: route.roomId,
      peerId,
      onSignalingOpen: () => log(route, "signaling connected", redactRoom(route.roomId)),
      onChannelOpen: (remoteId) => {
        try {
          // No `agent` field: this is what keeps mentions from Discord answered.
          peer.send(remoteId, { kind: "name", name: route.name });
        } catch (e) { warn(route, "name announce failed:", e?.message ?? e); }
      },
      onMessage: (from, envelope) => {
        runtime.handleQos({ from, peerId, envelope })
          .then((r) => { if (r?.error) warn(route, "relay to Discord failed:", r.error); })
          .catch((e) => warn(route, "relay to Discord threw:", e?.message ?? e));
      },
      onPeerLeft: () => {},
      onError: (e) => warn(route, "peer error:", e?.message ?? e),
    });

    runtime.setTransports({
      sendToDiscord: (text) => sendToChannel(entry, text),
      sendToQos: async (envelope) => {
        if (!peer.roomKey) throw new Error("room not connected yet");
        peer.broadcast(envelope);
      },
    });

    entry.peer = peer;
    peer.connect().catch((e) => warn(route, "connect failed:", e?.message ?? e));
    log(route, "route started", `channel=${route.channelId}`, `peer=${peerId.slice(0, 12)}…`);
  }

  client.on(Events.MessageCreate, (message) => {
    const entry = byChannel.get(message.channelId);
    if (!entry) return;
    // Ignore DMs, bots and webhooks before any parsing.
    if (!message.guildId || message.author?.bot || message.webhookId) return;
    // Discord's autocomplete may insert the bot's MANAGED ROLE mention
    // (<@&id>) instead of the user mention; either one means "the bot".
    const roleIds = [...(message.mentions?.roles?.values?.() ?? [])]
      .filter((r) => (r.tags?.botId ?? r.tags?.bot_id) === client.user.id)
      .map((r) => r.id);

    entry.runtime.handleDiscord({
      id: message.id,
      channelId: message.channelId,
      content: message.content ?? "",
      authorName: message.member?.displayName ?? message.author?.username ?? "unknown",
      isBot: Boolean(message.author?.bot),
      isWebhook: Boolean(message.webhookId),
      mentionsBot: Boolean(message.mentions?.users?.has(client.user.id) || roleIds.length),
      roleIds,
      botId: client.user.id,
      referenceId: message.reference?.messageId ?? null,
      // `/bridge on|off|status` from Discord is restricted to channel moderators.
      canManage: Boolean(
        message.member?.permissions?.has(PermissionFlagsBits.ManageMessages) ||
        message.member?.permissions?.has(PermissionFlagsBits.ManageChannels) ||
        message.member?.permissions?.has(PermissionFlagsBits.Administrator)
      ),
    }).then((r) => {
      if (r?.error) warn(entry.route, "relay to QOS failed:", r.error);
    }).catch((e) => warn(entry.route, "relay to QOS threw:", e?.message ?? e));
  });

  client.on(Events.Error, (e) => console.error(`${TAG} discord client error:`, e?.message ?? e));

  /** Post the route's consent/data-flow notice. A restart does not duplicate it
   *  if an identical notice from this bot is still in recent channel history.
   *  Pinning requires Manage Messages. */
  async function postNotice(entry) {
    const { route } = entry;
    if (!route.notice) return;
    try {
      const channel = entry.channel ?? await client.channels.fetch(route.channelId);
      entry.channel = channel;
      const recent = await channel.messages.fetch({ limit: 50 });
      if (recent.some((m) => m.author?.id === client.user.id && m.content === route.notice)) {
        log(route, "notice already present; not reposting");
        return;
      }
      const sent = await channel.send({ content: route.notice, allowedMentions: { parse: [] } });
      if (route.noticePin) {
        try { await sent.pin(); }
        catch (e) { warn(route, "notice posted but pin failed (needs Manage Messages):", e?.message ?? e); return; }
      }
      log(route, "notice posted");
    } catch (e) {
      warn(route, "notice failed:", e?.message ?? e);
    }
  }

  client.once(Events.ClientReady, (c) => {
    console.log(`${TAG} logged in as ${c.user.tag}`);
    for (const entry of byChannel.values()) {
      try { startRoute(entry); }
      catch (e) { warn(entry.route, "route failed to start (others continue):", e?.message ?? e); }
      void postNotice(entry);
    }
    console.log(`${TAG} bridging ${byChannel.size} channel(s) as "${bridgeId.slice(0, 12)}…"`);
  });

  const shutdown = async (sig) => {
    console.log(`\n${TAG} ${sig} — leaving all rooms…`);
    for (const entry of byChannel.values()) {
      try { entry.peer?.disconnect(); } catch {}
    }
    try { await client.destroy(); } catch {}
    setTimeout(() => process.exit(0), 200);
  };
  process.on("SIGINT", () => shutdown("SIGINT"));
  process.on("SIGTERM", () => shutdown("SIGTERM"));

  await client.login(token);
}

main().catch((e) => { console.error(`${TAG} fatal:`, e?.message ?? e); process.exit(1); });
