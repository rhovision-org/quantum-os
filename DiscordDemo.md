# Discord ↔ QuantumOS bridge

One Discord bot process bridges many Discord channels to many QuantumOS rooms:
channel A ↔ room A, channel B ↔ room B. It is a **hub**, not a mesh — a message
in #general never appears in #dev.

The bridge is an ordinary room participant. It relays chat and nothing else.
Discord users talk to the room's existing agents, memory and governance; no
extra AI key and no Discord slash-command registration is involved.

---

## 1. Prerequisites

- Node.js **20.6+** (for `--env-file`; on 18+ export the variables yourself).
- `npm install` in `scripts/qos-cli` (adds `discord.js`).
- One QOS room capability (`cap:room:…`) **per Discord channel**. Create them
  in the app (`+ ROOM` → New room) and copy each invite link's `room=` value.

Room capabilities are bearer tokens: anyone holding one is in the room. Treat
`bridge.config.json` like a password file.

---

## 2. Create the Discord bot

1. <https://discord.com/developers/applications> → **New Application**.
2. **Bot** → **Reset Token** → copy it (this is `DISCORD_TOKEN`).
3. **Bot → Privileged Gateway Intents → Message Content Intent: ON.**
   Without it the bot receives empty message text and the bridge stays silent.
4. **OAuth2 → URL Generator**: scope `bot`; permissions
   `View Channels`, `Send Messages`, `Read Message History`.
5. Open the generated URL and invite the bot to your server.
6. Discord settings → **Advanced → Developer Mode: ON**, then right-click each
   channel → **Copy Channel ID**.

---

## 3. Configure

```bash
cd scripts/qos-cli
cp bridge.config.example.json bridge.config.json
```

`bridge.config.json`:

```json
[
  {
    "channelId": "123456789012345678",
    "roomId": "cap:room:…",
    "name": "discord-general",
    "askPrefix": "facil",
    "allowedCommands": ["facil status", "facil help"]
  }
]
```

| Field | Meaning |
| --- | --- |
| `channelId` | Discord channel id (must be unique) |
| `roomId` | `cap:room:…` capability (must be unique) |
| `name` | How the bridge announces itself in that room |
| `askPrefix` | Agent command prefix used for `/ask` (default `facil`) |
| `allowedCommands` | Command phrases Discord may run, without the slash |

`.env` (same directory, git-ignored, mode 600). Save the token without echoing it
or leaving it in shell history:

```bash
cp .env.example .env
read -rsp "Discord bot token: " T && \
  printf 'DISCORD_TOKEN=%s\nQOS_SIGNAL=wss://quantum-os-signaling.onrender.com\n' "$T" > .env && \
  chmod 600 .env && unset T
```

`.env` holds:

```bash
DISCORD_TOKEN=…
QOS_SIGNAL=wss://quantum-os-signaling.onrender.com
```

`BRIDGE_MAP` may hold the JSON array instead of a file.

---

## 4. Run

```bash
node --env-file=.env discord-bridge.mjs
```

Startup validates the config **before** connecting: duplicate channel ids,
duplicate room ids, or a malformed capability abort the process. Each route then
gets its own `QOSPeer` and its own identity; one room failing to connect does
not stop the others.

---

## 5. Use

| Discord | Result |
| --- | --- |
| `hello everyone` | arrives as `[Discord: Alice] hello everyone` |
| `@facilitator thoughts?` | mention survives; the room agent answers |
| reply to a bridged message | auto-addressed to that QOS speaker |
| `@YourBot /ask what is /poll` | becomes `/facil ask what is /poll` |
| `@YourBot /facil status` | relayed if allowlisted, otherwise refused |
| `/rholang deploy …` without a mention | plain chat; the prefix makes it inert |

Only a message that **mentions the bot** is parsed as a command. Everything else
is chat, prefixed, so it can never start with `/`.

### Turning a bridge on and off

Each route is controlled independently — the command affects only the channel
paired with the room you send it in.

| Where | Command | Who |
| --- | --- | --- |
| QOS room | `/bridge off`, `/bridge on`, `/bridge status` | any member; the room capability is the authority |
| Discord channel | `@YourBot /bridge off` etc. | members with Manage Messages or Manage Channels |

In Discord, mention either the bot **user** (the entry with the `BOT` tag) or its
managed **role** — Discord's mention picker often inserts the role, which is
`<@&…>` rather than `<@…>`. Both are accepted and stripped before parsing.

`off` stops chat in both directions for that route; control commands still work,
so it can be turned back on. The change is announced in both places and is never
relayed as a chat line. It is **runtime-only**: restarting the bridge re-enables
every configured route, so the config remains the source of truth.

On a browser build deployed before `/bridge` existed, the app rejects the
command locally without sending it. Use the app's `//` escape instead:
`//bridge off`, `//bridge on`, `//bridge status`. That broadcasts the literal
`/bridge …` line to the room, which is what the bridge watches for.

---

## 6. Troubleshooting

- **“Used disallowed intents”** — Message Content Intent is off.
- **No messages appear in QOS** — wrong channel id, or the bot lacks View/Send
  permissions in that channel.
- **Bot replies “not allowed”** — the command is not in that route's
  `allowedCommands`; add the phrase without the slash.
- **`/poll` (or another browser command) is rejected** — expected. Only `/ask`
  and the route's allowlisted **agent** commands run from Discord; browser
  commands such as `/poll`, `/lemma` and `/gov` run only in the QOS app. Adding
  `poll` to `allowedCommands` forwards the text, but no peer executes it.
- **A Discord command does nothing** — it must mention the bot on the same line
  (user mention or the bot's managed-role mention), with a single slash. Text
  without a mention is chat; `//cmd` is the browser's literal-slash escape and
  is chat in Discord.
- **`/ask` answers “needs AI mode”** — the room's facilitator was started
  without `--ai`; the bridge is working, the agent is not.
- **`/ask` reports the AI login expired** — with `--ai-backend claude-code` the
  local `claude` CLI must be signed in. Run `claude auth login`, or
  `claude setup-token` and set `CLAUDE_CODE_OAUTH_TOKEN` for unattended runs,
  then restart the agent. Chat relay and `/facil status` never need AI.
- **Bridge connects but hears nobody** — confirm the room cap is the one the
  humans/agents are actually in.

---

## 7. Trial rooms: consent, AI and retention

If the channel includes trial participants, the channel's messages are research data. Before the
session:

- **Post the notice.** Set `notice` on the route, and `noticePin: true` to pin it (needs Manage
  Messages). It should say that messages are relayed into a QOS room, may be answered by AI agents,
  and that secrets should not be shared. The bridge posts it on start and skips an identical notice
  already in recent history.
- **Disclose the AI backend.** `/ask` sends the question, and the context the agent assembles, to the
  configured provider. If that is not part of the consent, leave `ask` and `facil ask` out of
  `allowedCommands` for that route.
- **Names are identifiable.** `[Discord: <display name>]` is relayed. Use pseudonymous Discord accounts
  if the protocol requires pseudonyms.
- **Enforce a retention window.** `--persist` writes `transcript.jsonl` for every chat line:

  ```bash
  node prune-transcript.mjs --state .qos-memory --days 90          # dry run
  node prune-transcript.mjs --state .qos-memory --days 90 --apply  # rewrite
  ```

  Discord's own copy and the observer's record are separate; pruning the QOS transcript does not delete
  Discord history. The full policy is in [`docs/trials.md`](docs/trials.md#external-chat-bridges-discord).

## 8. What is deliberately not relayed

Private messages, message history, edits/deletes, attachments, reactions,
lemmas, `sync-*` state, governance envelopes, capability transfers and any
financial operation. Discord bots and webhooks are ignored in both directions.
Message bodies are never logged.

**Commands are not turned into room commands.** Only a message that mentions the
bot is parsed, and even then it must be `/ask` or a phrase in that route's
`allowedCommands`. Those are forwarded as chat for an **agent** to execute. The
bridge does not run browser commands: `/poll`, `/lemma`, `/estimate`, `/gov`,
`/rholang` and the rest are implemented by the QOS app in the browser, and a
browser does not execute a slash command that arrives as chat. From Discord,
only `/ask` and the allowlisted agent commands can run; everything else belongs
in the QOS app. An agent's answer about bridge policy is not authoritative —
`bridge.config.json` is.
