// Offline self-test of the Discord bridge core (no network, no discord.js, no
// WebRTC). Proves the routing/guard rules the daemon relies on: config
// isolation, attribution, command allowlisting and injection handling, echo and
// duplicate suppression, reply targeting, and per-route fault isolation.
// Run: node discord-bridge.selftest.mjs

import {
  validateRoutes, redactRoom, stripBotMentions, attributeDiscord, parseInbound,
  chunkText, TtlSet, RouteRuntime, MAX_DISCORD_CONTENT, parseBridgeControl,
} from "./discord-bridge-core.mjs";

let fail = 0;
const ok = (cond, msg) => { console.log(`${cond ? "PASS" : "FAIL"}  ${msg}`); if (!cond) fail++; };

const CH_A = "111111111111111111";
const CH_B = "222222222222222222";
const ROOM_A = "cap:room:aaaa1111";
const ROOM_B = "cap:room:bbbb2222";
const BOT = "999999999999999999";

// ---- 1. config validation -------------------------------------------------
{
  const { routes, errors } = validateRoutes([
    { channelId: CH_A, roomId: ROOM_A, name: "discord-general", allowedCommands: ["/facil status", "facil help"] },
    { channelId: CH_B, roomId: ROOM_B },
  ]);
  ok(errors.length === 0 && routes.length === 2, "valid config yields two routes");
  ok(routes[0].allowedCommands.join(",") === "facil status,facil help", "leading slash stripped from allowedCommands");
  ok(routes[1].name === `discord-${CH_B.slice(-4)}`, "name defaults from channel id");
  ok(routes[1].askPrefix === "facil", "askPrefix defaults to facil");
  ok(routes[1].notice === "" && routes[1].noticePin === false, "notice defaults to off");
}

{
  const { routes } = validateRoutes([{
    channelId: CH_A, roomId: ROOM_A,
    notice: "Messages here are relayed into a QuantumOS room and may be answered by an AI agent.",
    noticePin: true,
  }]);
  ok(routes[0].notice.startsWith("Messages here") && routes[0].noticePin === true, "consent notice and pin flag carried through");
}
{
  const { errors } = validateRoutes([{ channelId: CH_A, roomId: ROOM_A, notice: "x".repeat(1501) }]);
  ok(errors.some((e) => e.includes("notice must be")), "over-long notice rejected");
}

{
  const { errors } = validateRoutes([
    { channelId: CH_A, roomId: ROOM_A },
    { channelId: CH_A, roomId: ROOM_B },
  ]);
  ok(errors.some((e) => e.includes("duplicate channelId")), "duplicate channelId rejected");
}
{
  const { errors } = validateRoutes([
    { channelId: CH_A, roomId: ROOM_A },
    { channelId: CH_B, roomId: ROOM_A },
  ]);
  ok(errors.some((e) => e.includes("duplicate roomId")), "duplicate roomId rejected");
}
{
  const { errors } = validateRoutes([{ channelId: CH_A, roomId: "not-a-cap" }]);
  ok(errors.some((e) => e.includes("cap:room:")), "non-capability roomId rejected");
}
ok(validateRoutes([]).errors.length === 1, "empty config rejected");
ok(!redactRoom("cap:room:0123456789abcdef0123456789abcdef").includes("abcdef0123456789"), "redactRoom hides the capability tail");

// ---- 2. attribution & mention handling ------------------------------------
{
  const route = validateRoutes([{ channelId: CH_A, roomId: ROOM_A }]).routes[0];
  ok(attributeDiscord("hi", "Alice") === "[Discord: Alice] hi", "attribution prefix");
  ok(stripBotMentions(`<@${BOT}> hello`, BOT).trim() === "hello", "bot mention stripped");
  ok(stripBotMentions(`<@!${BOT}> hello`, BOT).trim() === "hello", "nickname bot mention stripped");
  const ROLE = "333333333333333333";
  ok(stripBotMentions(`<@&${ROLE}> hello`, BOT, [ROLE]).trim() === "hello", "managed-role mention stripped");
  ok(stripBotMentions(`<@&${ROLE}> hello`, BOT, []).includes("<@&"), "unrelated role mention left alone");

  const chat = parseInbound({ content: "/rholang deploy x", speaker: "Bob", mentionsBot: false, botId: BOT, route });
  ok(chat.kind === "chat" && chat.text.startsWith("[Discord: Bob] "), "unmentioned slash text stays chat");
  ok(chat.text.startsWith("[Discord:"), "relayed text never starts with a slash (injection guard)");

  const ask = parseInbound({ content: `<@${BOT}> /ask what is /poll`, speaker: "Bob", mentionsBot: true, botId: BOT, route });
  ok(ask.kind === "command" && ask.text === "/facil ask what is /poll", "/ask maps to /<askPrefix> ask");

  const roleCmd = parseInbound({ content: `<@&${ROLE}> /bridge off`, speaker: "Bob", mentionsBot: true, botId: BOT, roleIds: [ROLE], route });
  ok(roleCmd.kind === "control" && roleCmd.action === "off", "managed-role mention parses as a command");

  const allowed = parseInbound({ content: `<@${BOT}> /facil status`, speaker: "Bob", mentionsBot: true, botId: BOT, route });
  ok(allowed.kind === "reject", "unlisted command rejected on a route with no allowlist");

  const route2 = validateRoutes([{ channelId: CH_A, roomId: ROOM_A, allowedCommands: ["facil status", "facil help"] }]).routes[0];
  const okCmd = parseInbound({ content: `<@${BOT}> /facil status`, speaker: "Bob", mentionsBot: true, botId: BOT, route: route2 });
  ok(okCmd.kind === "command" && okCmd.text === "/facil status", "allowlisted command passes");
  const bad = parseInbound({ content: `<@${BOT}> /facil publish`, speaker: "Bob", mentionsBot: true, botId: BOT, route: route2 });
  ok(bad.kind === "reject", "non-allowlisted command rejected");
  ok(/browser commands/.test(bad.reason), "rejection explains the browser-only boundary");

  const inject = parseInbound({
    content: `<@${BOT}> /ask explain\n/facil faucet 0xdead`,
    speaker: "Mal", mentionsBot: true, botId: BOT, route,
  });
  ok(inject.kind === "command" && !/\n/.test(inject.text), "newline injection collapsed into one line");
  ok(inject.text === "/facil ask explain /facil faucet 0xdead", "second line cannot become a second command");

  const empty = parseInbound({ content: `<@${BOT}> /ask   `, speaker: "Bob", mentionsBot: true, botId: BOT, route });
  ok(empty.kind === "reject", "empty /ask rejected");
}

// ---- 3. chunking ----------------------------------------------------------
{
  const parts = chunkText("x".repeat(MAX_DISCORD_CONTENT + 50));
  ok(parts.every((p) => p.length <= MAX_DISCORD_CONTENT), "chunks respect the Discord limit");
  ok(parts.join("").length === MAX_DISCORD_CONTENT + 50, "chunking loses no characters");
  ok(chunkText("short").length === 1, "short text is one chunk");
}

// ---- 4. dedupe cache ------------------------------------------------------
{
  let t = 1000;
  const s = new TtlSet({ limit: 3, ttlMs: 100, now: () => t });
  ok(s.seen("a") === true && s.seen("a") === false, "TtlSet admits a key once");
  t += 101;
  ok(s.seen("a") === true, "TtlSet expires old keys");
  s.seen("b"); s.seen("c"); s.seen("d");
  ok(s.map.size <= 3, "TtlSet stays bounded");
}

// ---- 5. runtime: QOS -> Discord -------------------------------------------
{
  const route = validateRoutes([{ channelId: CH_A, roomId: ROOM_A }]).routes[0];
  const sent = [];
  const rt = new RouteRuntime({ route, bridgeId: "cap:peer:bridge" });
  rt.setTransports({
    sendToDiscord: async (text) => { sent.push(text); return `m${sent.length}`; },
    sendToQos: async () => {},
  });

  const from = "cap:peer:abcd1234";
  await rt.handleQos({ from, peerId: "cap:peer:me", envelope: { kind: "name", name: "alice" } });
  ok(rt.peerNames.get(from) === "alice", "name envelope recorded for attribution");

  await rt.handleQos({ from, peerId: "cap:peer:me", envelope: { kind: "chat", text: "hello" } });
  ok(sent.length === 1 && sent[0] === "**alice** hello", "QOS chat relayed with bold attribution");

  await rt.handleQos({ from, peerId: "cap:peer:me", envelope: { kind: "chat", text: "hello" } });
  ok(sent.length === 1, "duplicate QOS chat suppressed");

  await rt.handleQos({ from, peerId: "cap:peer:me", envelope: { kind: "chat", text: "echo", _bridge: "cap:peer:bridge" } });
  ok(sent.length === 1, "own bridge echo suppressed");

  await rt.handleQos({ from: "cap:peer:me", peerId: "cap:peer:me", envelope: { kind: "chat", text: "self" } });
  ok(sent.length === 1, "self frames suppressed");

  for (const kind of ["lemma", "sync-lemmas", "gov-trust", "note", "currency"]) {
    await rt.handleQos({ from, peerId: "cap:peer:me", envelope: { kind, text: "secret" } });
  }
  ok(sent.length === 1, "non-chat kinds never reach Discord");
  ok(rt.replies.get("m1") === "alice", "relayed Discord message id maps back to the QOS name");
}

// ---- 6. runtime: Discord -> QOS, replies, bots ----------------------------
{
  const route = validateRoutes([{ channelId: CH_A, roomId: ROOM_A, allowedCommands: ["facil status"] }]).routes[0];
  const toQos = [];
  const rt = new RouteRuntime({ route, bridgeId: "cap:peer:bridge" });
  rt.setTransports({ sendToDiscord: async () => "m1", sendToQos: async (e) => { toQos.push(e); } });
  rt.replies.set("m1", "alice");

  const base = { id: "d1", channelId: CH_A, authorName: "Bob", isBot: false, isWebhook: false, botId: BOT };
  await rt.handleDiscord({ ...base, content: "hi there" });
  ok(toQos.length === 1 && toQos[0].text === "[Discord: Bob] hi there", "Discord chat attributed");
  ok(toQos[0].kind === "chat" && toQos[0]._hops === 1, "relay tagged for hop/echo control");
  ok(!("agent" in toQos[0]), "bridge never sends an agent field");

  await rt.handleDiscord({ ...base, id: "d2", content: "reply", referenceId: "m1" });
  ok(toQos[1].text.startsWith("@alice "), "verified reply auto-addresses the QOS participant");

  await rt.handleDiscord({ ...base, id: "d1", content: "hi there" });
  ok(toQos.length === 2, "duplicate Discord message id suppressed");

  await rt.handleDiscord({ ...base, id: "d3", content: "bot", isBot: true });
  await rt.handleDiscord({ ...base, id: "d4", content: "hook", isWebhook: true });
  ok(toQos.length === 2, "bots and webhooks ignored");

  await rt.handleDiscord({ ...base, id: "d5", content: `<@${BOT}> /facil status` , mentionsBot: true });
  ok(toQos[2].text === "/facil status", "allowlisted command relayed verbatim");

  await rt.handleDiscord({ ...base, id: "d6", content: `<@${BOT}> /facil publish`, mentionsBot: true });
  ok(toQos.length === 3, "rejected command is not relayed");
}

// ---- 7. /bridge control ---------------------------------------------------
{
  ok(parseBridgeControl("/bridge off").action === "off", "room control: off parsed");
  ok(parseBridgeControl("/bridge").action === "status", "bare /bridge is status");
  ok(parseBridgeControl("hello") === null, "ordinary chat is not a control line");
  ok(parseBridgeControl("[Discord: Alice] /bridge off") === null, "relayed Discord text cannot control the bridge");

  const route = validateRoutes([{ channelId: CH_A, roomId: ROOM_A }]).routes[0];
  const toDiscord = [];
  const toQos = [];
  const rt = new RouteRuntime({ route, bridgeId: "cap:peer:bridge" });
  rt.setTransports({
    sendToDiscord: async (t) => { toDiscord.push(t); return `m${toDiscord.length}`; },
    sendToQos: async (e) => { toQos.push(e); },
  });

  const off = await rt.handleQos({ from: "cap:peer:alice", peerId: "cap:peer:me", envelope: { kind: "chat", text: "/bridge off" } });
  ok(off.control === "off" && rt.enabled === false, "room member can turn the bridge off");
  ok(toQos.length === 1 && toQos[0].text.startsWith("[bridge] off"), "control is announced to the room, not relayed as chat");
  ok(toDiscord.some((t) => t.includes("off")), "control is announced to Discord");

  await rt.handleQos({ from: "cap:peer:alice", peerId: "cap:peer:me", envelope: { kind: "chat", text: "while off" } });
  ok(!toDiscord.some((t) => t.includes("while off")), "chat is not relayed while off");

  const st = await rt.handleQos({ from: "cap:peer:alice", peerId: "cap:peer:me", envelope: { kind: "chat", text: "/bridge status" } });
  ok(st.control === "status" && rt.enabled === false, "status works while off");
  const on = await rt.handleQos({ from: "cap:peer:alice", peerId: "cap:peer:me", envelope: { kind: "chat", text: "/bridge on" } });
  ok(on.control === "on" && rt.enabled === true, "room member can turn it back on");

  const before = toQos.length;
  await rt.handleDiscord({ id: "c1", channelId: CH_A, authorName: "Bob", isBot: false, isWebhook: false, botId: BOT, content: "discord chat" });
  ok(toQos.length === before + 1, "Discord chat relays while enabled");

  const denied = await rt.handleDiscord({ id: "c2", channelId: CH_A, authorName: "Bob", isBot: false, isWebhook: false, botId: BOT, mentionsBot: true, canManage: false, content: `<@${BOT}> /bridge off` });
  ok(denied.rejected === "permission" && rt.enabled === true, "non-moderator cannot toggle from Discord");

  const modOff = await rt.handleDiscord({ id: "c3", channelId: CH_A, authorName: "Mod", isBot: false, isWebhook: false, botId: BOT, mentionsBot: true, canManage: true, content: `<@${BOT}> /bridge off` });
  ok(modOff.control === "off" && rt.enabled === false, "moderator can turn it off from Discord");
  ok(toQos[toQos.length - 1].text.startsWith("[bridge] off"), "Discord control is not relayed as a chat line");

  const whileOff = toQos.length;
  await rt.handleDiscord({ id: "c4", channelId: CH_A, authorName: "Bob", isBot: false, isWebhook: false, botId: BOT, content: "not delivered" });
  ok(toQos.length === whileOff, "Discord chat is not relayed while off");

  const modOn = await rt.handleDiscord({ id: "c5", channelId: CH_A, authorName: "Mod", isBot: false, isWebhook: false, botId: BOT, mentionsBot: true, canManage: true, content: `<@${BOT}> /bridge on` });
  ok(modOn.control === "on" && rt.enabled === true, "moderator can turn it back on");

  // Discord autocomplete can insert the bot's managed role instead of the bot.
  const ROLE = "333333333333333333";
  const roleOff = await rt.handleDiscord({ id: "c6", channelId: CH_A, authorName: "Mod", isBot: false, isWebhook: false, botId: BOT, mentionsBot: true, roleIds: [ROLE], canManage: true, content: `<@&${ROLE}> /bridge off` });
  ok(roleOff.control === "off" && rt.enabled === false, "managed-role mention controls the bridge end to end");
}

// ---- 8. per-route fault isolation ----------------------------------------
{
  const routes = validateRoutes([
    { channelId: CH_A, roomId: ROOM_A },
    { channelId: CH_B, roomId: ROOM_B },
  ]).routes;
  const rtA = new RouteRuntime({ route: routes[0], bridgeId: "cap:peer:bridge" });
  const rtB = new RouteRuntime({ route: routes[1], bridgeId: "cap:peer:bridge" });
  const got = [];
  rtA.setTransports({ sendToDiscord: async () => { throw new Error("discord down"); }, sendToQos: async () => {} });
  rtB.setTransports({ sendToDiscord: async (t) => { got.push(t); return "b1"; }, sendToQos: async () => {} });

  const r = await rtA.handleQos({ from: "cap:peer:x", peerId: "cap:peer:me", envelope: { kind: "chat", text: "boom" } });
  ok(Boolean(r.error) && rtA.stats.errors === 1, "failing route reports an error instead of throwing");
  await rtB.handleQos({ from: "cap:peer:y", peerId: "cap:peer:me", envelope: { kind: "chat", text: "fine" } });
  ok(got.length === 1, "healthy route keeps working when another fails");
}

console.log(fail ? `\n${fail} FAILED` : "\nall discord-bridge checks passed");
process.exit(fail ? 1 : 0);
