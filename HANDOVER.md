# Handover — Discord ↔ QuantumOS bridge

**Branch:** `feat/discord-bridge` (pushed to origin)
**Base:** `origin/main` at `27bf401`
**Worktree on the authoring machine:** `~/wt/discord-bridge`
**Read first:** [`DiscordDemo.md`](DiscordDemo.md), then the Discord section of
[`Room_Bridges.md`](Room_Bridges.md). The header of
`scripts/qos-cli/discord-bridge-core.mjs` states the invariants inline.

## Where things stand

Implemented and committed:

- `scripts/qos-cli/discord-bridge-core.mjs` — dependency-free routing and guards
  (config validation, attribution, command allowlisting, `/ask`, dedupe, echo
  suppression, reply targeting).
- `scripts/qos-cli/discord-bridge.mjs` — discord.js client, one `QOSPeer` per
  route, per-route fault isolation, graceful shutdown.
- `scripts/qos-cli/discord-bridge.selftest.mjs` — 44 offline checks, all passing.
- `scripts/qos-cli/bridge.config.example.json`, `.env.example`, `.gitignore`
  entries, `package.json` (`discord.js ^14.16.3`).
- `DiscordDemo.md` (user setup) and the Discord section of `Room_Bridges.md`.

Verified: `discord.js 14.28.1` exports, module resolution, and the offline suite.
**Not verified: any live Discord session.** There is no bot token or channel id
in the repository.

## Next steps, in order

1. **Create the bot** — <https://discord.com/developers/applications>, reset the
   token, enable **Message Content Intent**, invite with `View Channels`,
   `Send Messages`, `Read Message History`. See `DiscordDemo.md` §2.
2. **Save the token** to `scripts/qos-cli/.env` without echoing it
   (`DiscordDemo.md` §3); `chmod 600`. Never commit it.
3. **Map a channel to a room** in `bridge.config.json`. The authoring machine's
   first test used the facilitator's existing room, but that capability is a
   **bearer secret and is not in git** — mint a fresh room, or transfer the cap
   over a secure channel.
4. **Run the bridge:** `node --env-file=.env discord-bridge.mjs` from
   `scripts/qos-cli`.
5. **Put a peer in the room**, or QOS → Discord has nothing to carry. A
   facilitator works:
   `node agent.mjs --room <cap> --name facilitator --role facilitator --state .qos-facilitator`
   Add `--ai --ai-backend claude-code` only for `/ask`.
6. **Verify both directions:** Discord text appears in the room as
   `[Discord: <name>] …`; room chat appears in Discord as `**<name>** …`; a
   reply to a bridged message is auto-prefixed `@<name> `; `/facil status`
   works if allowlisted; `/ask` becomes `/facil ask`.

## Load-bearing decisions (do not undo casually)

- **One `QOSPeer` per room.** The class is single-room by design; multi-room is N
  instances, N identities.
- **Hub, not mesh.** `bridge.mjs` relays each room to every other room. The
  Discord bridge must relay only channel ↔ its own room.
- **Never send an `agent` field.** `agent.mjs:1266` marks agent peers on it and
  `:749` ignores their mentions; omitting it is what lets Discord `@mentions`
  reach room agents.
- **Chat only.** No lemmas, sync, governance, capability or financial envelopes.
- **`allowedMentions: { parse: [] }`** on every relay; text stripping does not
  suppress pings.
- **`askPrefix` is per route** (`facil`, `scribe`, `skeptic`, `observer`), not a
  global assumption.
- **Attribution prefix is also the injection guard** — a relayed chat line never
  begins with `/`.

## Gotchas

- The branch originally tracked `origin/main`; upstream is now
  `origin/feat/discord-bridge`. A bare `git push` on this branch is safe now.
- The worktree shares `.git` with `~/quantum-os`, which is on
  `research/listener-controller`. The Discord files are **not** in that
  checkout; use the worktree or check the branch out.
- `.env`, `bridge.config.json`, `node_modules/`, `.agents/` are git-ignored.
- `/ask` needs a signed-in local `claude` CLI; on 2026-12-05 its login had
  expired (`claude auth login`, or `claude setup-token` +
  `CLAUDE_CODE_OAUTH_TOKEN`). Chat relay and `/facil status` never need AI.
- Known limitation: every Discord human shares one bridge peer in the room, so
  distinct-human heuristics see one participant.

## Test command

```bash
cd scripts/qos-cli
npm install
node discord-bridge.selftest.mjs   # expect: all discord-bridge checks passed
```
