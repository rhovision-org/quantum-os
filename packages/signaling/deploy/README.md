# Self-hosted signaling on a DigitalOcean droplet

> Part of [docs/connection.md](../../../docs/connection.md#self-hosting-the-signaling-server).

The relay a room depends on, run on a machine we control instead of Render. It
is the same server (`packages/signaling`), behind [Caddy](https://caddyserver.com)
for the `wss://` certificate. It holds no secrets and reads nothing it relays:
the control plane is sealed under the room token before it reaches the server.

## What you need

- A droplet with Docker and the compose plugin. An existing one is fine — the
  relay is small (one Node process; a few MB per room).
- A DNS name pointing at it (an `A` record, e.g. `signal.rhobot.net`).
- Ports 80 and 443 open (80 is only for the certificate challenge).

## Bring it up

```bash
git clone https://github.com/rhovision-org/quantum-os
cd quantum-os/packages/signaling/deploy
echo "SIGNAL_DOMAIN=signal.rhobot.net" > .env      # your name here
# optional, for calls across strict NATs:
# echo "TURN_KEY_ID=…"         >> .env
# echo "TURN_KEY_API_TOKEN=…"  >> .env
docker compose up -d --build
curl https://signal.rhobot.net/                    # {"status":"ok","build":"2026-12-20-paced-relay",…}
```

To update: `git pull && docker compose up -d --build`. A restart drops every
socket once; clients resume their seats within the grace window
(`SIGNAL_GRACE_MS`), so a room sees a blip, not a departure.

## Check it holds a trial group

From any machine with the repo:

```bash
node scripts/qos-cli/signal-probe.mjs wss://signal.rhobot.net    # enforced rate
node scripts/qos-cli/room-scale.mjs --peers 15 --url wss://signal.rhobot.net
```

`room-scale.mjs` joins 15 headless peers at once and reports chat delivered,
join state delivered and overlay links opened. Its links need the peers to
reach each other, which they do when they all run on the one machine.

## Point rooms at it

- **One room, now:** add `?signal=wss://signal.rhobot.net` to the app URL, or
  paste the URL into the sidebar's signaling field. Everyone in a room must use
  the same server.
- **Every new visit:** set the repository variable `SIGNAL_URL`
  (Settings → Secrets and variables → Actions → Variables) to
  `wss://signal.rhobot.net`. The Pages build reads it as the default; the next
  deploy of `main` ships it.
- **Agents:** `SIGNAL=wss://signal.rhobot.net` before `add-agent.sh`, or
  `--signal` on `agent.mjs`. `/agent add` fills it in when the browser is on a
  non-default server.
