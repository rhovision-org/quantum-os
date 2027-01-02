# qos-cli — headless QuantumOS room peer

A standalone Node script that joins a QuantumOS room by its capability token,
connects to the live peers over WebRTC, and broadcasts a chat message — then
exits. Useful for announcements, bots, or scripting from outside the browser.

It uses the same `QOSPeer` transport as the browser and the agent daemons
(`qospeer.mjs`), so it joins the same room and speaks the same wire protocol:

- signaling joins `roomIdFor(cap)`, not the raw capability token
- data channel label `"qos"`, frames sealed under `deriveRoomKey(cap)`
- chat envelope `{ kind: "chat", text }` (plus an optional `{ kind: "name", name }`)
- peer identity is a freshly generated `cap:peer:…` ZFA token (ported from `zfa.ts`)

> **This directory is intentionally outside the pnpm workspace** (`packages/*`),
> so it does not affect the repo's typecheck or CI. Install its deps locally.

## The one thing to understand first

QuantumOS rooms are **pure peer-to-peer**. The signaling server only routes
WebRTC handshakes — there is **no server-side room and no message history**. A
broadcast reaches only the peers connected *at that moment*. **If nobody is in
the room, the message goes nowhere.** So to announce something, a human (or
another peer) must have the room open when you run this.

## Install

```bash
cd scripts/qos-cli
npm install          # pulls ws + werift (werift = pure-TS headless WebRTC)
```

## Use

```bash
# Announce to the public room (someone must be in it):
node qos-cli.mjs \
  --room "https://rhovision-org.github.io/quantum-os/#room=cap%3Aroom%3A05214747236101414325074505234721" \
  --name "release-bot" \
  --message "QLF v1.6.0 released — https://github.com/rhovision-org/quantum-logical-framework/releases/tag/v1.6.0"

# A bare cap works too:
node qos-cli.mjs --room cap:room:0521… -m "hello room"

# Listen and print room chat (Ctrl-C to exit):
node qos-cli.mjs --room cap:room:0521… --listen
```

Options: `--room` (cap or URL, required), `--message`/`-m`, `--name`,
`--signal <url>` (default `wss://quantum-os-signaling.onrender.com`),
`--stun <url>`, `--turn <url,user,pass>` (repeatable; when neither is given,
`QOSPeer` fetches the signaling server's short-lived relay credentials),
`--wait <ms>` (give up if no peer reached, default 15000), `--linger <ms>`
(stay after delivery, default 2000), `--listen`, `--help`.

Exit codes: `0` delivered (or listened), `1` error, `2` no peer reached in time.

In a browser, **`/ask <question>`** picks the facilitator when present, otherwise
another live agent, and says so if none is present. `qos-cli --listen` is a useful
headless witness for a live test; it prints all room envelopes, while a one-shot
send prints only names and chat replies.

## Persistent "memory peer" daemon (`qos-daemon.mjs`)

The room has no server and no history — when every browser leaves, its lemmas,
currencies, and chat are gone. The daemon fixes that: it stays connected (with
auto-reconnect), **persists the room's public state + transcript to disk**, and
**re-serves that state to every peer who joins** (`name` + `sync-lemmas` +
`sync-currencies`, all dyncap-attributed). It holds a **stable dyncap identity**
(`cap:peer` + dyncap anchor) across restarts, so peers TOFU-pin it as one
continuous peer.

```bash
node qos-daemon.mjs \
  --room "https://rhovision-org.github.io/quantum-os/#room=cap%3Aroom%3A05214747236101414325074505234721" \
  --name "memory" --state ./.qos-state
```

Options: `--room` (cap or URL, required), `--name` (default `qos-memory`),
`--signal <url>`, `--state <dir>` (default `./.qos-state`, gitignored),
`--lemma <name>` (seed a durable lemma the daemon holds + re-serves to
joiners; ZFA twists minted automatically; repeatable), `--verbose`.
Runs until Ctrl-C, then flushes state and leaves.

Seeding a durable announcement (chat is ephemeral; a lemma persists and is
re-served to late joiners):

```bash
node qos-daemon.mjs --room "<…>" --name memory \
  --lemma "QLF v1.6.0 released — …/releases/tag/v1.6.0"
```

State layout (`--state` dir):

```
identity.json                 # { peerId, name, dyncap:{seed,anchor,seqByRoom} } — cross-room
rooms/<roomhex>/lemmas.json   # { name: { twists, who, cap?, dyncap? } }
rooms/<roomhex>/currencies.json
rooms/<roomhex>/chains.json   # dyncap TOFU pins (fork detection survives restart)
rooms/<roomhex>/series.json   # note terms-series { "USD~hash": { baseCurrency, termsHash, terms, issuer, dyncap? } }
rooms/<roomhex>/groups.json   # governance groups { groupId: { members (each with anchor?), delegations, topicDelegations, issues, treasury?, kudos?, vaults? } }
rooms/<roomhex>/retracted.json     # canonical lemma names + "group:<id>" retracted by their owner (tombstones)
rooms/<roomhex>/transcript.jsonl   # one JSON line per inbound message
```

Ingest rules mirror the browser: lemma names are **canonicalized** (trim +
collapse inner whitespace, matching `@[multi word]` names); lemmas are
first-write-wins by canonical name and immutable (a different-twists redeclare is
rejected); currencies are FWW by token; both are ZFA-validated before storing.
The daemon also honors a **`retract`** for a lemma from its **author** (the
sender's dyncap anchor must match the lemma's stored anchor): it drops the lemma,
tombstones it in `retracted.json`, and stops re-serving it — so an always-on
memory peer can't resurrect a lemma the author removed. **Note terms-series**
(`note-series`) are persisted and re-served via `sync-series`: a declaration is
accepted only when its terms hash to the series stamp (self-verifying), and a
live `note-series` additionally requires the sender to be the currency's issuer
(verified anchor). **Governance groups** are persisted and re-served via
`sync-gov`: the daemon applies the same group mutation envelopes the browser sends
(`group-open` / `group-member` admin-gated / `gov-delegate` self-attributed /
`group-issue` / `group-vote` / `group-meta`), and honors a creator's group
disband (`retract` → tombstone), so groups + delegations + treasury/kudos
currencies survive when every browser leaves. It also ingests **`gov-vault`**
(a member's password-encrypted identity, keyed by a public handle) and carries
`vaults` through `sync-gov`, so a member can recover their identity with
`/login <handle>` after every browser has left — first-write-wins by handle,
same-anchor overwrite, ciphertext the daemon can't read. Polls and the per-group inbox
(`group-msg`) are ephemeral and not persisted. Held notes/receipts are never
gossiped, so the daemon never stores private bearer value.

**To reset the room's remembered state**, delete the `--state` directory.

## Push a lemma to already-connected peers (`pushlemma.mjs`)

The daemon hands lemmas to a peer via `sync-lemmas` only when that peer's data
channel **opens** (join/refresh). A lemma seeded or learned *after* a peer
connected is therefore not pushed to it — and restarting the daemon does not
help, because it keeps a stable `cap:peer:…` identity, so an already-connected
browser treats it as the same open peer and never re-handshakes.

`pushlemma.mjs` closes that gap: it joins from a **fresh** peerId (which every
browser will handshake with) and broadcasts the lemma live as a `lemma` envelope
— the same kind a browser emits on `/lemma` — so connected peers ingest it
immediately.

```bash
# Forward a lemma the daemon already holds (read from its state file):
node pushlemma.mjs --room "<cap|url>" --select "<lemma-name>"
node pushlemma.mjs --room "<cap|url>" --cap-prefix cap:QLFv170

# Or broadcast an ad-hoc lemma (validated for ZFA before sending):
node pushlemma.mjs --room "<cap|url>" --lemma-name foo --twists "^v<>/\+-"
```

It stays connected for `--linger` ms (default 12000) to reach peers, then leaves.

## Bridge rooms — share inputs/outputs across perspectives (`bridge.mjs`)

A room is a Markov blanket: peers inside share a closure, peers outside see
nothing. `bridge.mjs` is one perspective that stands in **two or more rooms at
once** and relays each room's channel outputs as the others' inputs — the
QuantumOS realization of ER=EPR at the collaboration layer (a member of both
rooms *is* the shared closure between them). See [`../../Room_Bridges.md`](../../Room_Bridges.md).

```bash
# Every channel message in one room becomes an input to the other:
node bridge.mjs --room "cap:room:…A…" --room "cap:room:…B…" --name team-bridge

# Restrict to named channels, and also relay chat:
node bridge.mjs --room <A> --room <B> --channel decisions --channel alerts --chat

# Also bridge durable state — lemmas and governance/groups:
node bridge.mjs --room <A> --room <B> --lemmas --gov

# Hub over three rooms:
node bridge.mjs --room <A> --room <B> --room <C> --channel status
```

Rooms may be bare caps or full app URLs; at least two distinct rooms are
required. Chat/channel messages are prefixed with their origin room label
(`[R1:abc123] …`) so provenance is never lost. With **`--lemmas`** the bridge
relays published lemmas and imports each room's existing set (`sync-lemmas`);
with **`--gov`** it relays group/governance mutations and imports existing
groups (`sync-gov`). These signed envelopes are relayed **verbatim** so the
original signer's dyncap chain carries through (receivers accept forwarded
entries on the forwarder's trust). Loops are prevented by a per-bridge tag plus
a `--max-hops` counter (default 1) and a durable per-item dedupe for state.
Options: `--room` (repeatable), `--channel <name>` (repeatable; default all),
`--chat`, `--lemmas`, `--gov`, `--name`, `--signal <url>`, `--max-hops <n>`.
Like the daemon, it only relays what is live — run it long-lived for a standing
link (it auto-reconnects), and pair it with a memory daemon per room for
durable cross-room state. See [`../../Room_Bridges.md`](../../Room_Bridges.md).

## Relay chat to an external stdio worker (`exec-worker.mjs`)

Some tools should be able to announce a verifiable artifact and collect a
verification result without q-os learning a new event type. `exec-worker.mjs`
(issue [#364](https://github.com/rhovision-org/quantum-os/issues/364)) is a
generic carrier for that: it joins a room as an ordinary peer, sends only
`{kind:"name"}` and `{kind:"chat"}`, and relays a small JSONL protocol between
chat and an external command over stdin/stdout. It publishes no lemma or anchor,
writes no chain state, and gives the command no capability: the child gets a
minimal environment (never `QOS_*`, so never the room capability), and the relay
envelope is scrubbed for `cap:` tokens in both directions — including after JSON
decoding. It
does not depend on any particular tool — azoth, the motivating producer, is only
the default suggestion. The worker is **trusted local code**: it runs with your
filesystem and network access, and the carrier is not a sandbox (see the safety
note at the end of this section).

```bash
# Publish a packet's messages and an independent verify-result, then relay any
# qos-relay/1 request a peer posts. (The azoth worker is a follow-up in azoth.)
node exec-worker.mjs \
  --room "cap:room:…" \
  --name "qos-pump" \
  --packet artifacts/qos/qos-pump \
  --rgen antoine=artifacts/rgen/antoine \
  --command "python -m azoth.qos worker --stdio"

# Offline: no room, no dependencies — feed chat lines on stdin, read rendered
# lines on stdout:
node exec-worker.mjs --dry-run --packet <dir> --command "<worker>"
```

Rooms are p2p, so the packet is published when a peer is present. If none is
reached within `--wait` (default 15000 ms) the relay exits `2`.

### The carrier (`qos-relay/1`)

An application envelope inside ordinary chat, **not** a `qos.event/1` type:

```
[<packet> <msg> <kind>] <text> qos-relay/1 {"schema":"qos-relay/1","packet":…,
  "packet_hash":…,"msg":…,"kind":…,"refs":[…],"requires_response":…,"text":…,
  "meta":{…}}                    ← optional taxonomy
```

A chat line containing **exactly one** `qos-relay/1 ` marker is parsed. When it
asks for a response (`requires_response: true`), the decoded envelope is
re-serialized and written to the worker's stdin as one JSONL line. This is
**semantic JSON forwarding**, not byte-verbatim forwarding: the relay validates
the decoded object and sends that object, so duplicate keys cannot be smuggled
past validation. Informational `announce` / `claim` / `result` lines are not
forwarded, so two relays in one room do not echo each other.

Validation fails closed and is reported on stderr. The envelope must carry all
of `schema`, `packet`, `packet_hash`, `msg`, `kind`, `refs`, `requires_response`
and `text`, with:

- `packet` a non-empty id (`[A-Za-z0-9]` then `[A-Za-z0-9._:/-]`, ≤128);
- `packet_hash` empty or 64 hex digits;
- `msg` a non-empty id that does not use the relay's reserved `ctl:` prefix
  (≤120 chars inbound, leaving room for the `-reply` suffix);
- `kind` a short word (≤56 inbound, leaving room for `-result`);
- `refs` an array of at most 64 ids;
- `requires_response` a boolean;
- `text` one line (no CR/LF/NUL) and without the carrier marker;
- `meta`, if present, a valid taxonomy (a present `null` is malformed).

Unknown top-level keys are allowed and preserved for forward compatibility, but
they are scanned at every depth for capability tokens and for the prototype keys
`__proto__` / `constructor` / `prototype`. A capability token that only appears
after JSON decoding (for example `"cap:room:…"`) is refused. A missing or
duplicate marker is refused because the framing would be ambiguous. Bad JSON, an
unknown schema and over-size lines are refused too. `--max-bytes` defaults to
4096 — azoth's own chat-line contract — and clamps to 64 KiB.

Correlation is per request, not per message id. Each forwarded request carries a
relay-generated `relay` object:

```json
"relay": { "id": "r:7", "from": "cap:peer:…" }
```

`relay.id` is the correlation token the worker echoes as its response `id`; the
room's `msg` stays the message id used for the `-reply`. `relay.from` is the
requester's ephemeral peer id, so the worker can attribute the request. Because
each request gets its own id, two peers (or the same peer) reusing a `msg` are
independent — one peer cannot squat another's id. A completed or timed-out relay
id is retired for five minutes so a late or duplicate response is recognised and
dropped. If the worker does not answer within `--request-timeout` (default 60000
ms), the relay posts an `error` reply and frees the slot.

Relay control requests use the reserved `ctl:<n>` space, so a room message named
`verify`, `render` or `shutdown` cannot collide with one.

The room capability never enters the worker and is never logged. The requester's
peer id in `relay.from` is an identity already visible to every room member, not
a capability; the room capability, dyncap seed and grants are never passed.

### Optional taxonomy (`meta`)

Tools are **strongly recommended** to classify what they send, so Q-OS can
organise tasks, claims, sign-offs and the rest instead of receiving
indistinguishable text. It is optional: a line without `meta` is still ordinary
relay chat. It is **not** a `qos.event/1` type, a new wire kind, or a proof — it
is a label the relay validates, never an authority.

```json
"meta": {
  "schema": "qos-relay-taxonomy/1",
  "category": "claim",
  "about": "C01",
  "status": "supported",
  "title": "Base shaft power",
  "owner": "A. Originator",
  "checker": "B. Checker",
  "verdict": "supported",
  "attributes": { "card": "water at 20 C", "eos": "incompressible", "state": "base" }
}
```

- `schema` — exactly `qos-relay-taxonomy/1`.
- `category` — one of `announce`, `task`, `claim`, `challenge`, `sign-off`,
  `verify-request`, `verify-result`, `decision`. Use `task` for azoth's
  `work-item`; the envelope's own `kind` stays the tool's word.
- `about` — **required**; the stable id of the object classified (`C01`, `W01`,
  `R01`, a packet id, a message id). `envelope.msg` remains the message id.
- `in_reply_to` — optional; the `msg` of the message this answers.
- `status`, `title`, `owner`, `checker`, `signer`, `verdict` — optional strings
  (≤ 256 chars). Recommended `status`: `task` open/claimed/done/blocked; `claim`
  supported/partial/unsupported/withdrawn; `verify-result` verified/failed;
  `announce` ready/updated; `challenge` open/answered; `sign-off`
  signed/rejected; `decision` proposed/agreed/rejected.
- `attributes` — optional flat map (≤ 16 keys), scalar string/number/boolean
  values only, for tool-specific fields (`card`, `eos`, `state`, …).

Validation is **fail closed only when a tool opts in**: an absent `meta` is
fine; a present one must have the schema, a known category, an `about` id
(alphanumeric, then up to 127 chars of `[A-Za-z0-9._:-]`), short text fields,
and a canonical meta object of at most 2048 bytes. A present `null` is
malformed — omit the key entirely when there is nothing to classify. A malformed
opted-in line is dropped with a stderr reason. `__proto__` / `constructor` /
`prototype` keys, deep nesting, control characters, nested attribute values and
over-size fields are refused. A `cap:` anywhere in the line is still refused
(azoth's own rule), including one that only appears after JSON decoding.

The relay passes `meta` through on forwarded requests and on `render` messages,
logs a one-line taxonomy count after a render
(`taxonomy: announce=1 claim=3 task=2; unclassified=0`), and after ten untagged
requests logs a one-time hint. A tagged `challenge` / `verify-request` gets a
tagged `verify-result` reply (`about` copied from the request, `in_reply_to` the
request's `msg`, `status` verified/failed, scalar counts); an untagged request
gets an untagged reply. The startup `verify` is always tagged; if `render`
yielded no packet id it falls back to `about: "packet"` (a placeholder, not an
azoth packet id).

### The worker (`qos.worker/1`)

One JSON object per line on stdout; diagnostics on stderr:

```json
{"schema":"qos.worker/1","id":"ctl:1","op":"hello","args":{}}   // relay → worker (control)
{"schema":"qos.worker/1","id":"ctl:1","ok":true,"result":{…}}    // worker → relay

{"schema":"qos-relay/1",…,"relay":{"id":"r:7","from":"cap:peer:…"}}  // relay → worker (application)
{"schema":"qos.worker/1","id":"r:7","ok":true,"result":{…}}          // worker → relay
```

Control ids are `ctl:<n>` and never collide with room message ids; an
application request is answered by echoing `relay.id` as `id` (a worker that
echoes the room `msg` still works while that msg is unambiguous, with a
diagnostic). The relay
drives `hello` at startup; with `--packet` it asks for `render` (posts the
packet's messages) and `verify` (posts one `verify-result`) once a peer is
present; and `shutdown` on exit. A response to a room message is rendered back
as `qos-relay/1` using the request's packet/hash/refs and a `-reply` message id
— a `verify-request` or `challenge` becomes a `verify-result`. If the request
carried `meta`, the reply carries a paired `verify-result` `meta`; an untagged
request gets an untagged reply.

Every response line is validated before it may resolve anything: the schema must
be `qos.worker/1`, `id` a non-empty string, and `ok` a boolean. A numeric id or a
stringly `ok` is ignored with a diagnostic. A reply's packet/hash are bound to
the request: if the worker reports a different packet or hash, the relay posts an
`error` reply and withholds the evidence rather than silently relabelling it
(when the request carried no hash, the worker's returned hash is used as its
evidence and documented as such). An invalid worker-supplied `meta` is logged
and replaced by the derived (or no) taxonomy rather than dropping the result.

A result may instead be a complete `qos-relay/1` envelope. It is validated,
bound to the request's packet/hash exactly like a structured reply (a mismatch
is an `error` reply, never a relabelled result), and because it is a **reply** it
is always posted terminal (`requires_response: false`), so two relays cannot
echo each other. (That policy applies to replies to forwarded requests, not to a
packet's own `render` messages, which may legitimately be requests.)

Input to the worker is bounded at 256 KiB / 256 queued lines; beyond that the
relay drops with a diagnostic. A worker that stops draining stdin for about 15
seconds ends the relay instead of growing without bound. Shutdown never waits
for stdin drainage: it writes a best-effort `shutdown`, ends stdin, and starts
the 2 s exit deadline immediately, then SIGTERM / SIGKILL.

The default command is `python -m azoth.qos worker --stdio`. It is a suggestion:
the relay never imports the tool. `--command` is split into argv **without a
shell** — quotes group, a backslash escapes; there is no expansion, globbing,
pipe or redirection.

Options: `--room` (or `QOS_ROOM`), `--name`, `--packet <dir>`,
`--rgen <id=path>` (repeatable), `--command <string>`, `--pass-env <NAME>`
(repeatable), `--signal <url>`, `--max-bytes <n>`, `--wait <ms>`,
`--request-timeout <ms>` (default 60000), `--dry-run`, `--help`.
Exit codes: `0` clean shutdown, `1` config/spawn/protocol error, `2` no peer in
time.

**Environment and the worker boundary.** The child is spawned with a fresh
allowlist-only environment: `PATH`, `HOME`, `TMP`/`TEMP`/`TMPDIR`, `LANG`/
`LANGUAGE`/`LC_*`, `TZ`, and the Windows process basics. `QOS_*` variables are
never inherited, because they can carry capabilities — `QOS_ROOM` is the room
itself. `--pass-env NAME` deliberately opts one more variable in, but refuses any
`QOS_*` name and any value containing `cap:` (and never echoes the value). A
virtualenv may need `--pass-env PYTHONPATH` or `--pass-env VIRTUAL_ENV`.

This is capability hygiene, **not a sandbox**. The worker runs as the invoking
user with the same filesystem and network access and can read the parent
process; `hello`'s `network:false` is self-reported, and the relay does not
enforce issue #364's read-only / root / network rules. Run only commands you
trust.

The forwarded request's `relay.from` is the requester's peer id — an ephemeral
identity already visible to every room member, not the room capability. It is
the only `cap:`-prefixed value the worker receives; the relay envelope's own
fields are cap-scrubbed in both directions.

Honest limits: chat is a stop-gap carrier until the shell/service surfaces
exist (quantum-os#281/#284); the relay gives no history and no delivery
guarantee, and it adds no task, assignment, result, claim or sign-off event to
the core. The taxonomy is a **label, not a verification**: the relay checks its
shape, never that an `owner`, `checker`, `signer` or `verdict` is true, and any
peer can claim any category — treat it as untrusted chat metadata. The browser
does not yet render the taxonomy; the relay contract is the first layer.

## Verify offline (no network, no deps)

```bash
node selftest.mjs        # ZFA: 200 peer caps + closure facts + parseTwists
node dyncap.selftest.mjs # dyncap: sign→verify chain, canonicalization, fork detection, state round-trip
node exec-worker.selftest.mjs                # relay protocol/taxonomy/framing + env isolation, correlation, output bounds, and a never-reading worker
node facilitator-faq.mjs --selftest          # /facil ask answers QOS/decision basics without AI
node facilitator-advisor.selftest.mjs        # advisor failures surface (incl. a Claude session limit)
node skills.selftest.mjs                     # activity skills parse, load by name/path, reach the advisor's prompt
node persona-source.mjs --selftest           # a role's grounding text: file, URL, cache fallback, never a guess
node visitor-memory.mjs --selftest           # what visitors tell the Jim bot waits for review; only approved items reach it
node agent-roles.selftest.mjs                # --role person: a bot for anyone, named for them, with Jim's rules and none of his details
node skill-play.e2e.mjs                      # an agent with a skill answers /greeter rules and /greeter play over a relay
node fork-host.selftest.mjs                  # fork grants: owner check, use limits, expiry, revoke + stop, restart
node fork.e2e.mjs                            # a real fork: the owner's grant, a request from outside, a copy in room B, revoke stop
node listener-controller.selftest.mjs        # 8-condition 2x2x2 controller (mock LLM, no API)
node factorial-metrics.selftest.mjs          # accuracy vs tokens/calls, Wilson and paired deltas
node factorial-manifest.selftest.mjs         # frozen item bank/verifier manifest validation + digest
```

See the [offline factorial pilot](../../docs/factorial-pilot.md) for scoring and coverage checks using synthetic data.

The **listener controller** is a standalone reasoning harness around the existing Claude-backed
advisor, not a new model client and not yet part of `agent.mjs`. It implements the full 2 × 2 × 2
design: RAG vs listener-triggered memory, single vs multiple candidates, and model vs verifier-gated
closure. Four of the eight conditions are new; `direct` remains the external no-retrieval baseline.
The advisor supplies `complete()`. See
[docs/listener-controller.md](../../docs/listener-controller.md). Use
`node listener-controller.cli.mjs --list-arms` for the conditions. Its selftest uses a deterministic
mock; real runs inject `makeAdvisor(...).complete` with `--backend claude-code` or `api`. Freeze the
item bank and verifiers with `--manifest-check` before collecting scores. No formal reasoning claim
is made yet, and PR #322 stays draft until that manifest is reviewed.

The dyncap suite proves the witness port matches the browser byte-for-byte
(so the daemon's attributions verify there). The room key and hashed room id
are not ported at all — `qospeer.mjs` imports the browser's own
`packages/browser/src/room-crypto.js` (plain JS, `--selftest`), so an agent
and a browser cannot derive them differently.

The local relays these scripts run against are one shared file,
`mini-relay.mjs` (the real server's protocol including the sealed `data`
frame; no grace/replay — that is `packages/signaling/test/server.test.mjs`,
which runs the real server over real sockets).

```bash
npm install && node loopback.mjs            # two Node peers over a local relay: sealed chat over the control plane + a werift↔werift link for bulk
node room-scale.mjs --peers 15              # 15 peers join the real signaling server at once: chat, join state, overlay links (needs pnpm build:signaling)
node qos-cli.e2e.mjs                        # the one-shot CLI lands in the hashed room and exchanges sealed chat with a real QOSPeer
node exec-worker.e2e.mjs                    # live room: announce + tagged verify-result + tagged challenge, two peers on one msg, QOS_ROOM isolation, no-peer exit 2
node media-reject.selftest.mjs              # a data-only agent rejects a call's audio/video, keeps the data channel
node turn-relay.selftest.mjs                # the default-relay auto-fetch (GET /turn) merges, falls back, and never overrides an explicit config
node werift-patched.selftest.mjs            # RTCCertificate.getFingerprints() is memoized (issue #125) and still returns the right value
node reap-orphans.selftest.mjs              # QOSPeer._reapOrphans closes the connections werift's missing consent timer would leave burning CPU (no network)
```

The loopback test spins an in-process signaling relay and two peers that
connect and exchange a chat — exercising the full handshake + data channel
locally (needs `ws` + `werift`).

These end-to-end tests drive the **real `agent.mjs`** the same way — an
in-process relay, the agent in a role, and one driver peer that talks to it
and checks the replies (and, for the observer, the files it writes):

```bash
node list-cmd.e2e.mjs    # `/scribe list N` — the room's screen history
node mentions.e2e.mjs    # `@skeptic` / `@scribe` in plain chat: each robot reads the mention for its own role (#341)
node jim.e2e.mjs         # the Jim bot: its story reaches the model, it answers only when addressed, a missing story is said aloud, visitor memories wait for review
node person.e2e.mjs      # a bot for anyone (--role person): announced under its own command, only its person's story reaches the model, visitor memories wait for review
node mentions.mjs --selftest   # the `@name` parser: word boundaries, ambiguity, lemmas, code, emails
node cooperative-closure-experiment.mjs --selftest   # #354 experiment harness: frozen bank, arms A–D, E unavailable (docs/cooperative-closure-experiment.md)
node history.e2e.mjs    # a joiner is handed the conversation the facilitator heard (sync-chat)
node chat-history.mjs --selftest   # history trimming + reading it back from a --persist transcript
node observer.e2e.mjs    # `/observer start … stop` — records a game, materializes the qos-game/1 record + index
```

None of these are in the repo's CI (`scripts/qos-cli` is outside the pnpm
workspace) — run the ones touching what you changed before pushing.

What none of them can see — two real browsers on two real networks, the
signaling rate limit, the TURN relay — is the live matrix in
[`../../Live_Testing.md`](../../Live_Testing.md): twelve tests, each naming its
participants, the script that drives it, and what pass is.

`media-reject.selftest.mjs` drives an inbound offer that carries audio + video
(what a browser sends when someone starts a call) and asserts the agent answers
with every media m-line rejected — so werift never spins up an RTP receiver and
never burns a core decrypting call media it will never use.

`turn-relay.selftest.mjs` drives `QOSPeer._loadAutoTurn`/`_iceServers` against a
stand-in HTTP server (not the real signaling server, not Cloudflare) — see
CLAUDE.md "Calls must work across networks" for why an agent needs this too:
the flood relay only works if some agent actually holds a direct link to both
sides of a NAT boundary.

```bash
node optimize-demo.mjs   # collective-annealing demo on a classic problem (TSP)
```

Runs the collective-optimization loop (generate → score → anneal → converge) on a
small Travelling Salesman instance and checks the result against the brute-force
optimum — the same loop a room runs collectively. No deps. See
[`OptimizationDemo.md`](../../OptimizationDemo.md) and
[`Collective_Optimization.md`](../../Collective_Optimization.md).

## Verified

- **Offline:** ZFA layer, dyncap sign/verify, and `loopback.mjs` (werift↔werift
  data channel) all pass.
- **Live (2026-06-08):** the daemon connected to the public room through the
  Render signaling server, established a WebRTC data channel **with a browser
  peer**, received its `name` + `sync-lemmas`, and persisted the room's lemmas
  to `--state`. werift↔browser interop confirmed. Lemmas that are count-balanced
  but not Pauli-closed are skipped on sync — identical to the browser's own
  `sync-lemmas` gate (`achievesZfa` required), so the daemon mirrors the room
  faithfully.

## Agents (facilitator, scribe, greeter …)

**The easy way:** in the room, type `/agent add [role] [name]`. You need your own AI
account on the computer that runs it (the `claude` CLI logged in, or your own
`ANTHROPIC_API_KEY` / `DEEPSEEK_API_KEY`); with none, the line stops and says how to set one up. It copies one line
with the room already in it; paste that into a terminal on any computer with git
and Node 18+. The line runs [`add-agent.sh`](add-agent.sh), which installs
dependencies the first time, uses the `claude` CLI if present (your Claude plan),
else `ANTHROPIC_API_KEY`, else `DEEPSEEK_API_KEY` (`AI=<provider>` forces one, `AI=off`
starts it without AI on purpose), keeps the room's memory (`--persist`, `NO_MEMORY=1` to skip), starts the
agent detached, and waits until it has joined. `/agent add … --ai deepseek` (or
`claude`, `anthropic`, `none`) picks the model provider; each is a plugin in
[`ai-providers/`](ai-providers/README.md), and `--ai-backend ./your-plugin.mjs` loads your own.
Every agent has the [standard skills](skills/README.md) (brainstorm, debate, retrospective,
story-round, twenty-questions, word-chain): `/<cmd> use <skill>`, `/<cmd> rules`,
`/<cmd> play <move>`. `--skill <name|/abs/path.md>` (`SKILL=` for the script) starts with one on
or adds your own.

**Forks.** The line `/agent add` copies carries the browser's owner capability in the
agent's environment (`QOS_AGENT_OWNER`). The owner's `/agent grant` gets a `cap:fork:` grant;
`/agent fork <grant>` in another room starts a detached copy there (`--fork-of`: same role,
skills and AI; its own state under `<state>/forks/`; no room memory, no key, no owner cap).
`/agent revoke <id> stop` ends it. [`fork-host.mjs`](fork-host.mjs) has the details.
Keys are read from the agent machine's environment, never from the room. `bash stop-agents.sh <role>` stops
it. Unlike `run-agents.sh` it has no default room and never turns on the faucet.

**Owner update / restart.** An agent started with `QOS_AGENT_OWNER` can be updated or
restarted from its owner's browser: `/agent update` runs `git pull --ff-only` in the agent's
checkout and restarts it with the new code; `/agent restart` restarts it as it is (which
re-reads the story sources). Without an owner the agent refuses — start it from `/agent add`
or set `QOS_AGENT_OWNER` (the browser's owner capability, kept in `localStorage` under
`qos-agent-owner`; `/agent owner` in the room copies it to carry it to another device).
Normally the agent spawns a detached copy of itself to restart. Under a supervisor
(systemd) set **`QOS_AGENT_SUPERVISED=1`** in the unit's environment instead: the agent
then exits non-zero on update/restart and the unit (`Restart=on-failure`) starts the new
process — a detached copy would be killed with the unit's cgroup when the main process
exits.


`agent.mjs` is a sibling daemon that joins a room as a **full member** (stable
`cap:peer` + dyncap identity) and posts **measured** nudges according to its
`--role` — effectively the runtime of
[`Room_Best_Practices.md`](../../Room_Best_Practices.md). It has no special
authority (it only posts `chat`); the group decides, and can `/gov trust` it up
or `/gov censure` it down like any peer — so its disruption level is governed by
the room, not hard-coded.

```bash
node agent.mjs --room <cap:room:… | room-URL> [--role facilitator] [--name <s>] \
  [--budget 4] [--silent-min 6] [--quiet | --active] \
  [--ai] [--ai-backend api|claude-code] [--state ./.qos-agent] [--key <hex>]
```

**Run the persistent room** (detached, on a Claude subscription): `bash run-agents.sh`
launches `facilitator` and `skeptic` on the `claude-code` backend with stable per-role
identities. The **room's memory rides with the first role** (`--persist`), so lemmas,
currencies, note terms-series, gov groups, dyncap chains and the transcript are kept on
disk and re-served to every joiner — room state survives when every browser leaves —
without spending a peer on a separate daemon. `NO_MEMORY=1` turns it off, `PERSIST_DIR`
moves the store. Logs/pids under `.agents/`; `bash stop-agents.sh` stops everything with
a pidfile.

**From Claude (a cloud session or project thread):** see
[docs/agents-from-claude.md](../../docs/agents-from-claude.md) for the cloud environment
setting the signaling host needs, the exact command, and how long the agent lasts.

Why those two roles, and not `scribe`: a scribe's duties are a strict subset of the
facilitator's (compare `duties` in `agent-roles.mjs` — scribe sets nothing the
facilitator does not), so it needs no peer of its own, and a facilitator carrying
`--persist` is literally the one keeping the record. `skeptic` is separate because it
is the only role with `verify` — which predicate a history actually passed.

`qos-daemon.mjs` still runs the same duty standalone, sharing the implementation in
`room-memory.mjs`. Prefer it when durability should not depend on an agent that also
talks: it needs no Claude subscription and fails only if its process dies. Vary the agents by passing a room then roles
(`bash run-agents.sh <room> facilitator skeptic`); `NO_MEMORY=1 bash run-agents.sh`
skips the daemon. (nohup'd, so they survive closing the terminal; use tmux/screen or a
service to survive logout/reboot.)

> **How many agents a room can hold.** The free signaling server rate-limits, and the
> limit covers the WebRTC offer/answer/ICE exchange, not just joining. Past a handful
> of peers, handshakes stop completing: everyone still shows up in the room and no data
> channel opens, which from a browser is indistinguishable from the agents never
> starting. Measured on that server, same room, same code, counting *total peers in
> the room* — an observer joining to watch counts as one: **7 → 0 of 6** channels
> open, **5 → 1 of 4**, **4 → 3 of 3**. Four is the most that has been seen to work;
> the default set (facilitator, memory, one browser) is three. Hence one role by
> default and a 15s stagger (`STAGGER=n` to change it); `NO_MEMORY=1` frees a slot.
> Add roles deliberately, and run your own signaling server if you want a full cast —
> that removes the ceiling.

**Running your own signaling server** (no ceiling, and nothing leaves the machine):

```bash
# 1. the server — the raised limit is the whole point
cd packages/signaling && npx tsc && SIGNAL_RATE_LIMIT=200 PORT=4444 node dist/index.js

# 2. agents — Node has no mixed-content rule, so plain ws is fine
bash run-agents.sh <room> facilitator scribe skeptic   # then --signal per agent

# 3. browser — the vite dev server proxies /signal, so this is wss:// on the
#    origin the page already loaded from, with no second certificate
open "https://<host>:5173/quantum-os/?signal=wss://<host>:5173/signal#room=<cap>"
```

`?signal=` presets the sidebar's signaling field, so the whole setup is one link.
Measured this way: **6 peers in the room → 5 of 5 channels open**, the same room
size that opened 0 of 6 against the public server.

The public server remains the default and the supported path. Run your own only if
you actually need a bigger cast, and remember agents pointed at it are invisible to
anyone on the public one — mixing the two silently splits the room.

Note this only works from the vite dev server. A page served from GitHub Pages is
a different origin and cannot proxy to your machine, so a local signaling server
needs a certificate of its own there.

**Roles** (`agent-roles.mjs`): `facilitator` (greet, name-prompts, participation
nudges, dis/agreement synthesis), `scribe` (quietly tracks decisions, offers to
record them as `/lemma`), `greeter` (welcomes newcomers, helps set a name), and
`skeptic` (surfaces the unexamined assumption and asks for evidence before the group
closes — the Room Best Practices Skeptic), `observer` (records a live game —
see below — and never steers), and `jim` (below). Each role picks a default name, a command
prefix (`/facil`, `/scribe`, `/greeter`, `/skeptic`, `/observer`, `/jim`), an AI persona, and which
proactive duties it performs.

**The Jim bot (`--role jim`).** A role that speaks for a real person: Jim
Whitescarver, in the first person, from his own story. Its persona is grounded in
a **source** (`persona-source.mjs`) — by default his
[MyStory.md](https://github.com/rhovision-org/quantum-logical-framework/blob/main/MyStory.md)
and the pages of his website (jimscarver.com's Current Work, including the
[Jimbot](https://jimscarver.com/view/jimbot/) page), plus the fuller story file `jimbot/story.md` on that site (unlinked), fetched at startup so a restart picks up new chapters, and cached in `--state` for
when it can't be fetched; `--source <path|url>` (repeatable) points it elsewhere, and `--add-source` adds
one beside the defaults (an unpublished story kept on the machine as `~/…`, or in a private GitHub
repo read with the token in `QOS_SOURCE_TOKEN`, which is sent to GitHub hosts only). It says it is
a bot whenever asked, states life facts only from the source, never promises,
votes or pays on Jim's behalf, and — with no readable source — says it knows
nothing of his life rather than guessing. It introduces itself once and then speaks
only when addressed (`/jim ask …`, `@jimbot …`, `/ask`) — except that while one
person is alone with it, it answers their messages without being addressed, and says
so once when a second person joins — and with `--ai` every
question goes to the model in his voice rather than the canned FAQ. **What visitors
tell it about Jim** (`/jim remember …`, or a memory shared in conversation, which the
model marks with a private `REMEMBER:` line) goes onto a review list in
`<state>/visitor-memories.json`, credited to whoever said it, and is never treated as
fact while pending. Jim reviews it on the machine that runs the bot —
`node visitor-memory.mjs --state <state> list | approve <id> | reject <id>` — and an
approved item joins the bot's grounding on its next answer, no restart.
`node bot-review.mjs --state <state>` is the whole review in one read-only command
(it works for any `--role person` bot as well as Jimbot):
the list, plus the room transcript scanned for lines that read as suggestions for
improving a RhoVision project (a `should`, a `would be good`, a `could you`, …) with
their sender and time — whether or not the bot queued them — since the last review.
The log scan needs the room transcript, which is kept when the bot runs with `--persist`.
**Owner tasks** (`owner-tasks.mjs`) let the owner use the bot for themselves, from any browser holding the owner
capability (`/agent owner` carries it to a phone): `/agent ask [@agent] <question>` answers from the whole saved
conversation of the room plus the owner's notes, `/agent note <text>` keeps a private note in `<state>/owner-notes.jsonl`
(mode 0600), `/agent notes` reads them back, and `/agent review` returns the bot-review report. Each request is a direct
`agent-ctl` envelope with an HMAC proof keyed by the SHA-256 of the owner capability over the room, the agent, the task
and a timestamp, so the capability never travels, the proof is good for one room and one agent, it must be within a
minute of the agent's clock, and the agent refuses any `at` not newer than the last one it accepted (no replay).
Answers go to the owner alone; neither requests nor notes enter the room's memory, its transcript or the persona
visitors are answered with. Those tasks touch nothing outside the agent's state folder. **Drafts, confirmed one at a time** (Jim, 23 December
2026): `/agent do <task>` has the model propose the exact commands, which are shown and kept as draft `#n`, and nothing
runs; `/agent confirm <n>` runs exactly that draft's commands once (it is forgotten first, so it can't run twice),
`/agent cancel <n>` drops it, `/agent drafts` lists them, and a draft expires after 30 minutes. Each step is a program
and its arguments run with no shell, in a folder inside the work folder (`--workdir`, else `QOS_OWNER_WORKDIR`, else
the home folder), with a two-minute timeout, stopping at the first failure. `node owner-tasks.mjs --selftest`
and `node owner-tasks.e2e.mjs` test it.

**Ratings (#484 step 11).** An agent rates as freely as a person, and **ratings are on by default**, also for an
existing agent whose state has no `rating.json` (restart it with `--no-rate`, or send `/agent rate off`, to keep it
quiet); its owner controls that: `--no-rate` at start, or
`/agent rate off|on` from the owner's browser (an `agent-ctl` proved by the owner capability, kept in
`<state>/rating.json`). Each rating is a signed `rating-publish`, with its `reason` when it has one. Today it rates
each lemma against QLF's closure (`bot-ratings.mjs`). `node bot-ratings.mjs --selftest`
and `node rating.e2e.mjs` test it.
There is no
in-room approve: a display name is self-chosen, so nothing said in a room proves it
is Jim. Needs `--ai`
to be more than an intro: `node agent.mjs --room <cap> --role jim --ai --ai-backend claude-code`. `facilitator.mjs` remains as a
thin back-compat shim (`--role facilitator`, historical `--state ./.qos-facilitator`).

**What a person's bot does about trust.** Jimbot and every `--role person` bot share one
goal (`trustPersona` in `agent-roles.mjs`): help the people in the room build trust in each
other. The bot may point out a disagreement once and ask what each side sees that the other
does not. It never decides, never leads beside a leader, and never says whom to trust or
scores anyone. These are instructions to the AI model, not something the code enforces.

**A bot for anyone (`--role person`).** The Jim bot's rules, for any person:
`node agent.mjs --room <cap> --role person --person "Ann Smith" --source ~/my-story.md --ai --ai-backend claude-code --state ~/.qos-annbot`.
It is named `annbot` and answers to `/ann` and `@annbot` (`--cmd` and `--name`
change those; a command another role already owns is refused). It has no default
source, so it speaks only from the `--source` files, and it keeps the same review
list for what visitors tell it. How to write the story it speaks from — the
interview, old sources, what to hold back for approval — is
[MyBot.md](https://github.com/rhovision-org/quantum-logical-framework/blob/main/MyBot.md).

**Recording a live game (`--role observer`).** An observer is a perspective, not a
participant: it has no proactive duties, posts nothing unprompted, and answers only
`/observer …`. Between `/observer start <label> [payoffs a,b,c,d] [stag=<option>]
[hare=<option>] [predict: …; …]` and `/observer stop` it appends **every envelope it
receives** — polls with every ballot, estimate rounds, lemmas, chat, `/qlf-action`
proposals — to its own append-only events file, timestamped on receipt with the sender's
dyncap attribution, then materializes a structured record (`game-log.mjs`):

```
<state>/rooms/<room>/games/<ts>-<label>.events.jsonl   raw {t, from, msg} — the data, never edited
<state>/rooms/<room>/games/<ts>-<label>.json           the record: polls (every ballot, raw AND
                                                       trust-weighted tally), estimates, lemmas,
                                                       chat, participants with anchors
<state>/rooms/<room>/games/<ts>-<label>.summary.md     the AI reading (`/observer summarize`, needs --ai;
                                                       cites the exact event range; `/observer publish`
                                                       posts it so the room can `/lemma` it)
<state>/rooms/<room>/games.json                        index
```

The text of `/observer start` **is the pre-registration**: it becomes the record's first
event, so predictions are on file, signed by whoever typed them, before any round is
played. `/observer games` lists what's on record; `/observer status` shows a running
recording. Recording is the observer's own — it does not depend on any agent carrying the
room's memory (`--persist`), though the trust-weighted tally uses a persisted `groups.json`
when one is present under the same state dir. Analysis lives in the QLF repo
(`game_log_analysis.py`), which scores a record against its pre-registered predictions
([Game_Theory_QLF](https://github.com/rhovision-org/quantum-logical-framework/blob/main/Game_Theory_QLF.md) §7).
`node observer.e2e.mjs` exercises the whole path against an in-process relay.

**Multiple agents in one room.** Run several with different `--role` (and distinct
`--state` dirs). They tag their `name` envelope with their role, so they recognize
each other and (a) **elect a single lead** per shared proactive duty — only the
lowest-`peerId` agent that performs a duty acts, so N agents don't all greet — and
(b) count their posts **collectively** against the human fair-share, so adding
agents can't inflate the budget. Direct replies (`/facil`, `/<role> ask`) still
come from each agent for itself.

**The skeptic's verifier duty.** The room's `achieves_zfa` conjoins Pauli closure
with *aggregate* count balance, where QLF's `is_zfa` wants every conjugate pair
balanced on its own. The aggregate predicate over-accepts — at length 6 it admits
20,480 histories against QLF's 5,120 — so a history can read "ZFA ✓" in the room
and not be a QLF closure. A `--role skeptic` agent checks both predicates on every
inbound `lemma` and `/qlf-action` / `/zfa-check` history and, when only the weaker
one passes, says so once: the signed action vector, which conjugate pairs are off,
and how wide the gap is at that length. Histories that pass both, or fail both, get
no comment. Backed by `crates/zfa-core/tests/data/census_inventory.json`.

**Trust-governed membership.** An agent is an ordinary trust-weighted member: the
room governs its voice through the *same* liquid-trust primitives as humans
(`gov.mjs` is a faithful port of the browser's `trustLevels`). It ingests
`group-open` / `group-member` / `gov-trust` / `gov-censure` (and `sync-gov`) and
computes its **own standing**, then applies the rule *operate one level below your
actual rating, at full power for that capped level*: a rated agent posts up to
`min(configured budget, trustLevel)` per window — exactly one rung below a same-rated
human's weight `1 + level` — and **stands down** (posts nothing, direct replies only)
if a ⅔ censure quorum discredits it. With no ratings in its groups it runs at the
configured `--budget` (back-compat). `/<role> trust` reports its standing and its
`peerId` (so an admin can `/gov member add <peerId>` then `/gov trust`). Ingesting
unverified gov envelopes only ever *throttles* the agent's own voice (never exceeds
the operator's `--budget`), and the ⅔ quorum blocks a lone griefer from muting it.
Agents are **rated/governed, not raters** — they don't autonomously `/gov trust` or
`/gov censure` humans.

**Telling it's there / commands.** Because it's mostly silent, say `/facil` (or
"anyone here?", or just "hi") and it replies — that's how you confirm it's
present. In a browser, **`/ask <question>`** picks the facilitator when one is
present and otherwise another live agent, and reports if none is present;
`/facil ask <question>` addresses the facilitator directly. `/facil help` lists
what it does; `/facil ask <question>` answers basics
about QuantumOS and group decisions **without** `--ai` (from the deterministic
[`facilitator-faq.mjs`](facilitator-faq.mjs)), and sends open-ended questions to
the AI advisor when `--ai` is on. If the AI backend is unavailable — no key, a
Claude session limit, a logged-out CLI — the reply names that reason instead of
claiming it has no answer. The FAQ also covers `/goal` and the success
frameworks, the QOS process table, current RhoQu limits, and the AI assistant
boundary. `/facil optimize
<objective + constraints>` facilitates an annealing-style optimization round —
proposes candidates and the next `/estimate`/`/poll` step (needs `--ai`; see
[`Collective_Optimization.md`](../../Collective_Optimization.md)); `/facil chair
<topic>` chairs a structured deliberation (needs `--ai`; see below); `/facil health`
reports diagnostics for a long-running daemon — uptime, RSS, CPU, signaling/channel
state, present peers, posts used against the budget, trust standing, and the last
error. CPU is given both as a lifetime average and as a delta since the previous
check, because a lifetime average hides a runaway; `/facil list [n]` dumps the
room's screen history the agent has seen — chat lines and `/command → result`
lines, oldest first, `n` in 1..500 (default 25) — as a 1:1 answer to the asker,
for a peer whose own browser can't scroll back far enough or who joined late (the
agent's own `/facil …` control chatter is left out); `/facil off` /
`/facil on` mute and unmute it at runtime. These replies *answer a request*, so they're responsive
(rate-limited only by a short per-command cooldown) and work even while muted.

**Test REV faucet (`--key <hex>`, TEST SYSTEMS ONLY).** Pass a secp256k1 deploy
key and the agent will hold it in memory and answer `/facil faucet [address]`
by signing and deploying a fixed-amount (10) REV transfer to that address, via
`rholang-client.mjs` — a hand port of the browser's `rholang.ts` deploy-signing
path (verified byte-identical against `scripts/localnet/keys.mjs`'s REV-address
derivation) and the *same* `$transfer` macro (`rholang-macros.mjs`'s
`MACROS.transfer`) the browser's `/rholang` uses. `/facil ask give me some test
rev` routes to the identical function through a deterministic regex match —
never an LLM decision to move funds. The address is given explicitly the first
time (`/facil faucet <address>`) and remembered per-peer after that
(`known[peerId].revAddress`, alongside the agent's existing per-peer state); a
bare `/facil faucet` with no address on file asks for one. No rate limit — a
faucet on a test system is meant to be asked repeatedly. Absent `--key`, the
subcommand and the NL intercept both just say so; nothing else about the agent
changes. **Holding a signing key in a headless agent is a deliberate, narrow
exception to this repo's "an agent never holds a key" invariant** (contrast
`rholang-agent.mjs`, which only ever previews a program for a human to sign
client-side) — never pass `--key` for anything holding real value. Fund the
facilitator's own address (logged at startup) via `scripts/localnet`'s genesis
wallet or a transfer from an already-funded key.

**The faucet over HTTP (`--faucet-http <port>`, needs `--key`).** The room
command is a chat message over the mesh — fine for a person in the room,
useless to a wallet (r-wallet on the playground/testnet) that only speaks
HTTP. `faucet-http.mjs` gives the same faucet an HTTP face, calling the same
`faucetSend` (one function moves REV, whichever door it comes through):

```
POST /faucet   {"address": "1111…"}      → 200 {"deployId":…,"amount":1000000000,"to":…, "ok":true,…}
POST /api/faucet                          (the same — rnode's own path, see below)
GET  /faucet?address=1111…               (the same)
GET  /health                             → the terms: amount (dust) + amountRev, funding address, rnode, limits
```

**Wire-compatible with rnode's own faucet.** A rholo node in dev mode
has a native `POST /api/faucet {"address"}` → `{deployId, amount, to}` (amount
in dust, 1 REV = 10⁸), and r-wallet already calls exactly that against the
node it is pointed at. This endpoint answers in that shape (its own fields
after) and is served at `/api/faucet` too, so a reverse proxy in front of the
node can route `/api/faucet` here and a wallet needs no change at all — it
just meets a faucet that also rate-limits. `deployId` is the deploy's
signature, the id `/api/v1/deploy-status/<id>` takes. (The amount moved is
`FAUCET_REV × 10⁸` dust: the vault counts in dust, and the room command used
to pass `10` straight through — ten dust while saying "10 REV".) CORS is open
(a wallet is a web page). What the room command deliberately
lacks, this one must have: the room is reachable only by whoever holds its
cap, a port by anyone on the internet, and an unlimited faucet on a public
port is a drained faucet. So: **one grant per address per day, five per
client per hour** (`429` with `retryAfterMs`); a failed deploy is `502` and
still spends the address's grant, so a failing chain cannot be hammered.
The client is the first `X-Forwarded-For` hop when present — the port is
meant to sit behind a TLS proxy (`https://<host>/faucet`), and it trusts that
proxy. Limits live in memory; a restart forgets them, which on a test system
is the right failure. `run-agents.sh` passes it through as
`FAUCET_HTTP=<port>`. `faucet-http.selftest.mjs` covers every path against a
stub `send` — no chain, no key.

**Which chain (`--rnode <url>`, `FACIL_RNODE=` in `run-agents.sh`).** The
same key holds REV separately on every chain its address was funded on, so a
faucet is always a faucet *for one chain*: the one it deploys to. Default is
`rholang-client.mjs`'s (`https://testnet.rhobot.net`); the playground and
testnet are two chains, so they are two facilitators with two `--rnode`
values, and `/health` reports which (`rnode`) so a wallet can tell them
apart. On the node's own host `--rnode http://127.0.0.1:40403` skips the
proxy. The shard needs no flag — the deploy path asks the node its `shardId`
first (`/testnet` on the testnet) and signs for that.

**Chaired deliberation (`/facil chair <topic>`, needs `--ai`).** The facilitator
becomes the room's **single neutral chair** and walks the group through six phases —
**define → alternatives → evaluate → disagreements → agreements → closure** — posting
a short neutral synthesis at each step and recording an **attributed proposal** at the
end. Any participant can request it without a grant from the agent owner. Steer it with `/facil next` (a *participant readiness signal* — anyone can send it;
the one chair performs the transition), `/facil back` (reopen the previous phase),
`/facil close` (jump to closure), and `/facil cancel`. `/facil status` shows the current
phase. The closure receipt is written under
`<state>/rooms/<room>/deliberations/<ts>-<slug>.json` (with a `deliberations.json`
index). The proposal does not speak for the group or establish a decision of record.
**One leader by
design:** Jim's EIES research found a computer leader *and* a human leader at once
stymies consensus, so the chair is the single leader for the session — don't run it on
top of a separately human-led topic. It follows best-practice facilitation (neutral
framing, equal airtime, surface disagreement before converging).

**Many facilitators, each speaks only for itself.** A room may have more than one
facilitator (or none) — `/facil` is broadcast, so each present facilitator replies
on its own. The browser does **not** run facilitation and does not vouch for any
facilitator; it only relays the command, and the `/help facil` text describes the
*relay*, not any facilitator's behaviour. Trust a facilitator's **self-description**
(its `/facil help` / `/facil ask` reply, attributed to its signed `name`/identity),
and judge each by its own replies — the AdvisorSystem prompt likewise tells the
daemon to describe only itself.

Deterministic behaviours (no AI):

- **Greets** new members once each (after a short grace) and **prompts the
  nameless** to set a `/name`. A greet held by the throttle re-queues (bounded).
- **Participation** (Room_Best_Practices Rules 6 & 12): solicits the silent
  quarter, gently rebalances a dominator.
- **Surfaces (dis)agreement** from `state-discrepancy` consensus broadcasts —
  names a contested split, or offers to record a converged value.

**AI advisor (`--ai`, opt-in).** With `--ai`, a pluggable advisor
([`facilitator-advisor.mjs`](facilitator-advisor.mjs)) adds two judgment behaviours —
*stimulate* (re-engage after a lull, invite the quieter voices) and *disagreement →
agreement* (name the crux + a path forward) — plus the `/facil ask`, `/facil optimize`,
and `/facil chair` flows. It is
**advisory only**: it proposes a nudge that the same throttle gates, and is called
*only when a post would be allowed*, so usage stays bounded. The daemon is fully
functional without it. Two backends (`--ai-backend`):

- **`api`** (default) — Anthropic Messages API via `fetch` (no SDK dep), key from
  `ANTHROPIC_API_KEY`; pay-as-you-go API credits.
- **`claude-code`** — shells out to the local `claude` CLI in print mode, using your
  **Claude subscription** (Pro/Max) instead of API credits. Requires the `claude` CLI
  installed and logged in (`claude` once interactively to authenticate). No key needed:
  `node facilitator.mjs --room <…> --ai --ai-backend claude-code`.

`/facil ask` basics about QuantumOS and group decisions are answered by
[`facilitator-faq.mjs`](facilitator-faq.mjs) without either backend. When the
backend itself fails — no key, a network error, a logged-out CLI, or a Claude
session limit — the advisor records the real reason in `lastError` and the agent
says it instead of falling back to "I don't have a good answer." A Claude session
limit is reported with its reset time (e.g. *"You've hit your session limit ·
resets 3:10pm"*).

**Measured disruption** is enforced by a post budget (`--budget` per 5-min
window), a minimum gap between posts, per-behaviour cooldowns, a fair-share check
so it never out-talks the humans in an active thread, and quiet-by-default.
`--quiet` / `--active` shift the whole policy. Stable identity + who-we've-greeted
persist under `--state`.

## Status / caveats

- **ZFA capability layer: tested** (`selftest.mjs`, all pass). Faithful port of
  the `zfa.ts` pure-TS fallback.
- **WebRTC interop: not yet exercised in CI / offline.** It requires a live
  browser peer in the room plus outbound network (STUN + the Render signaling
  server). `werift`'s event API has shifted across versions; the script guards
  both the `.subscribe(...)` and browser-compat (`.onopen`/`onicecandidate`)
  shapes, but if a method is missing on your installed `werift`, that's the
  first place to look. Pinned to `werift ^0.20`.
- **Legacy room token.** The published public-room cap
  `cap:room:05214747236101414325074505234721` predates the v0.17 Pauli-closure
  rule, so it fails `validateCapability` — exactly like the browser, this script
  only **warns** and proceeds (the cap is still a valid rendezvous id).
- Trust model unchanged: possessing the room cap **is** authorization; the
  signaling server is an untrusted relay; data channels are DTLS-encrypted.

## RChain capability macros — the `/rholang` agent (`rholang-agent.mjs`)

The `/rholang` macro agent joins the room and turns chat messages into RChain capability
operations. It maps macro requests to the rholo system contracts and shares
the results back into the room chat:

```bash
node rholang-agent.mjs --room <cap:room:… | room-URL> [--name rholang]
```

While connected, any peer types in the room chat:

- `/rholang macros` — list the approved macro library.
- `/rholang macro <name> <args…>` — the bare form, when the whole program is one macro.
- `/rholang eval|deploy <rholang…>` — expand the `%name(…)` call sites in a program.

**The body is rholang.** Macro call sites are written `%name(arg, …)` and expand
in place inside an ordinary program, one line or many:

```
/rholang eval
new ret in {
  %ballot("Q4 budget", ["ship auth", "pay down debt"]) |
  %directory("Q4 notes")
}
```

The rholang is not parsed — the scanner finds call sites (skipping string
literals and comments, balancing brackets) and passes every other byte through
as written. Errors never abort: each carries its line, and a failed site is left
exactly as typed.

**Read macros are answered by the agent** (locally, via the ZFA engine) and the
result is broadcast to the room:

- `zfa 01` → `zfa(01) → ZFA true (pauli-closed true)`
- `verify cap:room:…` → `verify(cap:room:…) → valid`

**Write macros return a human-readable rholang preview** for the requestor to
review and sign *client-side* (the agent never holds keys — zero-trust):

- proofs — `%grant(twists)`, `%fuse(subject, predicate)`
- group decisions — `%trust(…)`, `%weights(…)`, `%tally(…)`, `%censure(…)`,
  `%ballot(issue, options)`, `%delegate(to)`
- bearer capabilities — `%issuer(currency)`, `%note(authority, amount)`,
  `%redeem(…)`, `%directory(name)`, `%mailbox(name)`, `%group(name)`,
  `%transfer(amount, to)`
- structural patterns — `%swap(a, b, toA, toB)`, `%philosophers([names])`,
  `%multisig(nonce, proposal, quorum)`

Macros are **typed templates**, and the registry lives in
[`packages/browser/src/rholang-macros.js`](../../packages/browser/src/rholang-macros.js) —
**one source shared with the browser**, so the rholang posted in chat is the
rholang the browser signs. `rholang-macros.mjs` is a thin binding that supplies
the Node-side ZFA kernel. Arguments are structurally validated and interpolated:
a string always lands inside a rholang string literal (so it cannot escape its
position), an amount is always a BigInt of decimal digits (so the value approved
is the value signed).

Arguments are **not** content-policed, and the linter checks only that the
expansion is well-formed. There is no forbidden rholang — capability security
decides what a deploy can reach. Run `node rholang-macros.mjs --selftest` to
verify (26 cases).

Twenty macros, mirroring the `qucalc/examples/*.rho` in rholo — see
[`RChain_Macros.md`](../../RChain_Macros.md) for the full library and for running
a local node.

`run-agents.sh` does not launch it: the browser expands locally, so the agent is
only worth a peer against the room-size ceiling above when you want the expansion
posted into chat for the room to read. Start it by hand if you do:
`node rholang-agent.mjs --room <cap> --name rholang`.

A room's **own** commands are a different library — `/macro define $name(…)`,
invoked `+name args`, expanded from
[`packages/browser/src/macro-lang.js`](../../packages/browser/src/macro-lang.js).
Both sigils expand in the same pass over a program, built-ins first. Nothing in
the agent uses the `$` half yet.

### Browser side (the zero-trust signing loop)

The agent only *expands*; the browser validates and signs. `packages/browser/src/rholang-pipeline.ts`
provides linting and local macro expansion:

- `lintRholang(source)` — runs the WASM linter (`crates/zfa-core/src/lint.rs`,
  exposed as `wasm_lint_ok` / `wasm_lint_errors`) on the expanded rholang.
- `expandBareMacro` / `expandMacroProgram` / `macroMode` / `listMacros` — the
  browser's copy of the `%` macro engine.

Signing and nonce allocation are owned by `packages/browser/src/chain/authority.ts`
(one serialized authority per browser; durable nonce reservations; key material
kept out of the node preference config), and real secp256k1 signing/deploy lives
in `packages/browser/src/rholang.ts`. The old ECDSA P-256 placeholder key store
was removed so there is a single signing authority.
