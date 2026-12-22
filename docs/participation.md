# Participation — core modules, stories, and design justification

> **Normative specification.** This page defines the modules a person needs in order to
> take part in a QuantumOS room at **every Experience level** (Simple, Advanced, Expert),
> the user stories that justify each module's design, and the observable requirements the
> running browser application must meet. It is part of the
> [architecture](architecture.md) network and its state ownership/projection rules are
> specified in [state-management.md](state-management.md). The executable stories live in
> `packages/browser/test/ux/` and are traced by `packages/browser/spec/participation.ts`
> and the `participation` audit check.

## Why this specification exists

Experience tiers are **presentation only**: Simple, Advanced, and Expert change what is
on screen, never what a person is allowed or able to do. Therefore every core
participation module must remain usable at every level. A test suite that exercises pure
reducers, projections painted into an array, or only one presentation cannot prove that a
person can actually take part: it can stay green while a Settings modal never closes, an
invite link cannot be copied, or a second person lands in the wrong state.

The design justification for each module is written beside its stories because the
stories are the reason the module is shaped this way:

- **A room is a bearer capability, not an account.** There is no signup, server, or
  username registry. Creating a room is local capability generation; joining is reading a
  link carrying that capability. The capability is hidden from the address bar by default
  so a screen share does not leak it, but it must remain shareable through an explicit copy
  action at every level.
- **Tiers are presentation, not permission.** No tier may hide a control required to
  participate (create, invite, join, connect, chat, decide, change presentation). Advanced
  and Expert add surfaces; they are never prerequisites for Simple participation.
- **The signaling server is an untrusted relay; peers are the room.** Browser state is
  the durable record (no server persistence), so reload/recovery and explicit conflict
  rules are part of participation rather than an implementation detail.
- **Typed chat and group decisions are core room verbs.** They must be reachable through
  visible Simple controls, not only slash commands.

## Module map

| Id | Module | Required at Simple / Advanced / Expert | Primary code |
|---|---|---|---|
| `room-entry` | Room & entry | yes / yes / yes | `app.ts`, `room-names.ts`, `zfa.ts`, tabs |
| `invitation-join` | Invitation & joining | yes / yes / yes | `app.ts` invite/join dialogs, `room-names.ts` |
| `identity-connection` | Identity & connection | yes / yes / yes | `app.ts`, `peer.ts`, `dyncap.ts`, signaling |
| `conversation` | Conversation | yes / yes / yes | `app.ts`, `chat-view.ts`, `attachments.ts` |
| `collective-decisions` | Collective decisions | yes / yes / yes | `app.ts`, `polls.ts`, `poll-store.ts`, decision cards |
| `settings-presentation` | Settings & presentation | yes / yes / yes | `settings.ts`, `tiers.ts`, `appearance.ts`, settings owner |
| `durability-recovery` | Room durability & recovery | yes / yes / yes | storage records, `room-names.ts`, reload/reconnect |

---

## 1. Room & entry (`room-entry`)

**Design justification.** A person can participate immediately without an account or a
server-side room registry. Possessing the room capability is authorization; the local
browser is the only place that needs to remember it. A fresh browser receives a usable
room automatically, but creating another room must be discoverable and named so people can
tell their rooms apart. The address bar omits the capability by default (screen-share
safety); the room is not lost because joined rooms are persisted locally.

**Stories at every level**
- *Simple*: “I open the app and already have a private room; I can see its name, create
  another room from a visible control, and reload without losing either room.”
- *Advanced*: “I can create/name/switch rooms the same way, with the extra room details
  available without breaking the Simple flow.”
- *Expert*: “I can see room/capability details and still create, switch, and reopen rooms
  through the same controls.”

**Normative requirements**
- `PART-ROOM-1` — A fresh browser opens into a usable room on first load (no blank state).
- `PART-ROOM-2` — A Simple-visible control creates a named room; naming uses the styled
  dialog (no native `prompt`/`alert`), rejects duplicates with a suggestion, and opens the
  new room tab.
- `PART-ROOM-3` — The active room has a visible local name (a sensible default is given
  to an unnamed room). The capability stays out of the address bar unless explicitly
  revealed, and joined rooms survive reload and switching.
- `PART-ROOM-4` — Room creation/switching works identically at Simple, Advanced, and
  Expert; tier may change labels/detail, not availability.

**State/spec mapping.** `roomNames` (`qos-room-names`), `qos-joined-rooms`,
`qos-active-room`, room preset/tier suggestion keys; `room-names.ts` pure parsing/slug
logic; tabs surface projection; `U-LOCAL`, `U-SCOPE`, `L-PERSIST`.

## 2. Invitation & joining (`invitation-join`)

**Design justification.** In a serverless capability room, the invite link *is* the
invitation: it carries the room capability plus optional display-name and tier hints. The
creator must be able to copy it and verify what was copied; a joiner must be able to open
it or paste it and enter the same room without knowing slash commands or using a native
prompt. Copy failure must degrade visibly (a selectable fallback), never silently.

**Stories at every level**
- *Simple*: “I click Copy invite link, send it to a friend, and they open it to join my
  room under its name; or I paste a link into Join a room and enter it.”
- *Advanced*: “I can copy/open/paste invite links and see the room capability/share
  details when I ask for them.”
- *Expert*: “I can reveal the raw capability link and still copy/paste/open invite links
  with the same behaviour.”

**Normative requirements**
- `PART-JOIN-1` — A visible invite control copies a URL whose hash carries the active
  room capability and name; success is shown on the control. Clipboard refusal opens a
  selectable fallback containing the same URL.
- `PART-JOIN-2` — Opening an invite URL in a fresh browser creates/joins that exact room,
  adopts the carried name when free, hides the capability from the address bar, and shows
  the room. A second Simple user can join and connect with the creator.
- `PART-JOIN-3` — Join room is a styled dialog accepting an invite URL or raw
  `cap:room:…` token, with validation, Enter/Escape/backdrop/cancel handling, and no native
  `prompt()`/`alert()`. Invalid input keeps the dialog open with an error.
- `PART-JOIN-4` — Joining/opening a link carries its tier hint and works at all three
  levels.
- `PART-JOIN-5` — The capability stays out of the address bar on every load: a stored
  reveal (`qos-hide-room=no` from older builds) is ignored, a reveal (👁 or `/room show`)
  lasts for the page only, the reveal/hide toggle is on screen at every tier next to
  *Copy invite link*, and a room continued in its own tab from an embed opens the
  capability-free URL. Only an explicit copy action carries the capability.

**State/spec mapping.** `roomUrl`, `roomHash`, `syncRoomHash`, `adoptInviteName`,
`joinRoomFromInput`, invite/join dialogs; `room-names.ts` parsing (`parseRoomHash`,
`nameFromInvite`, `tierFromInvite`, `presetFromInvite`, `buildRoomHash`); `qos-room-tiers`,
`qos-room-presets`, `qos-room-names`, `qos-joined-rooms`.

## 3. Identity & connection (`identity-connection`)

**Design justification.** There are no accounts and no trusted server; a peer's visible
name is a local label, its identity is a local dyncap/leased peer id, and the signaling
server only relays handshakes and opaque sealed control frames. The default signaling
endpoint must work at Simple without exposing configuration; Advanced/Expert may expose
details without changing the connection path.

**Stories at every level**
- *Simple*: “I set my display name, press Connect, and see the other person appear; after
  a reload I can reconnect without creating a new identity.”
- *Advanced*: “I can set my name, connect, inspect peers/connection status, and reconnect.”
- *Expert*: “I can see my peer id and edit signaling/ICE settings, while the default
  Connect/name flow still works.”

**Normative requirements**
- `PART-ID-1` — The display name is editable at every level and is announced to peers
  after connection.
- `PART-ID-2` — Connect establishes the room signaling session (using the configured or
  default signaling URL) and surfaces connecting/connected/disconnected status; the
  composer becomes usable once connected.
- `PART-ID-3` — Connected peers appear in the roster with their names; leaving/reloading
  and reconnecting does not require a new account, and no tier removes the Connect control.
- `PART-ID-4` — Expert signaling/ICE inputs stay optional overrides; Simple cannot be
  blocked by hidden configuration.

**State/spec mapping.** `myName` (`qos-name`), dyncap identity (`qos-dyncap-state`),
`QOSPeer` signaling/data channels, room `peers`/`peerNames`; connection status state and
peer list projection; `C-IDENT`, `C-WIRE`, `C-RELAY`, `P-RESUME`.

## 4. Conversation (`conversation`)

**Design justification.** Typed chat is the universal participation channel available at
every tier. Messages are sealed on the peer transport, appended to the local transcript,
and merged by time/author/content so reloads and late joiners do not duplicate lines.
Attachments and cards decorate the conversation but must not make plain conversation
unreachable at Simple.

**Stories at every level**
- *Simple*: “I type a message, press Send or Enter, and the other person sees it; my
  conversation is still there after reload.”
- *Advanced*: “I can chat, see relayed/history lines, and use attachments/cards without
  disrupting typing.”
- *Expert*: “The same composer and transcript work alongside diagnostics and command
  surfaces.”

**Normative requirements**
- `PART-CHAT-1` — Typing and submitting in the composer sends a chat envelope to connected
  peers and renders the line locally.
- `PART-CHAT-2` — A message sent by one user renders in the other user's transcript with
  the sender's label; duplicate delivery/reload does not duplicate it.
- `PART-CHAT-3` — The transcript persists per room across reload and room switching; an
  empty room shows the welcome/onboarding actions.
- `PART-CHAT-4` — The composer and basic chat work at every level with the same controls.

**State/spec mapping.** `activeRoom.chatLog`, chat transcript record (`qos-chat-*`),
`chat-view.ts` merge/transcript helpers, `send()` / `renderChatLine`, composer view state,
attachments; `L-CONVERGE`, `L-PERSIST`, `U-COMPOSE`.

## 5. Collective decisions (`collective-decisions`)

**Design justification.** A room's purpose includes deciding together; decisions must be
reachable from visible Simple controls, not only slash commands. Options and ballots are
content-addressed, signed, and tallied deterministically so every peer reaches the same
result without a central counter. Closed decisions can be recorded as room lemmas so the
outcome survives card re-renders.

**Stories at every level**
- *Simple*: “I create a poll from the toolbar, add options, vote, close it, and record the
  decision; everyone sees the same result.”
- *Advanced*: “I can run polls/estimates/decisions alongside notes and governance while
  the core decision flow stays the same.”
- *Expert*: “The same decision controls work with the substrate surfaces present.”

**Normative requirements**
- `PART-DECIDE-1` — The toolbar exposes visible Poll/Estimate/Decision actions at every
  level; the Poll action creates a poll from a user-entered question.
- `PART-DECIDE-2` — A poll card lets a participant add an option, vote, and (as creator)
  close the poll; results render deterministically and identically on connected peers.
- `PART-DECIDE-3` — A closed poll can be recorded as a decision lemma through a visible
  control; the decision appears in the Decisions list and persists on reload.
- `PART-DECIDE-4` — Decision flows work at Simple, Advanced, and Expert; tier changes
  presentation, never availability of the decision action.

**State/spec mapping.** `polls.ts` pure tally, `state/domains/polls.ts`,
`state/owners/poll-store.ts` (`qos-polls-*`), poll/estimate/decision cards, lemma store
(`qos-lemmas-*`); `L-OWN`, `L-CONVERGE`, `L-PERSIST`, `U-OPTIMISTIC`, `U-ERROR`.

## 6. Settings & presentation (`settings-presentation`)

**Design justification.** Experience and appearance are presentation controls owned by
the browser, not capabilities. Settings is the single discoverable place to change them
and identity actions. A modal must visibly open/close (X, Escape, backdrop, Save) and the
Save action must be an explicit commit with visible failure/retry; an invisible `hidden`
attribute overridden by `display:flex` is a functional bug. Preference writes are
versioned records with an explicit cross-tab lease/LWW rule and legacy migration, so a
crash or second tab cannot silently corrupt presentation state.

**Stories at every level**
- *Simple*: “I open Settings, switch between Simple and appearance choices, press Save, and
  the modal closes; my choice is still there after reload. X/Escape/backdrop also close.”
- *Advanced*: “I can open Settings, toggle Advanced feature packs, change appearance, save,
  and reopen with my choices retained.”
- *Expert*: “All Experience/Appearance controls remain available; Save/close and
  persistence behave identically.”

**Normative requirements**
- `PART-SET-1` — The gear opens the modal; X, Escape, backdrop mousedown close it so the
  overlay is actually not visible (computed visibility), focus returns to the gear, and the
  keydown listener is removed. Clicking inside the card does not close.
- `PART-SET-2` — A clearly labelled Save settings button exists, commits the current
  Experience and Appearance, and closes only on success; a persistence failure keeps the
  modal open, renders an error, and allows retry. The one-time chooser still persists its
  answer.
- `PART-SET-3` — Every control works at its level and persists across reload: Experience
  radios, Follow, style, colour scheme, Advanced packs, Show all commands, room suggestion
  Use it/Keep mine, identity buttons (`/password`, `/login`, `/help`).
- `PART-SET-4` — Preferences use versioned records with legacy migration/quarantine/newer
  policy, a cross-tab lease or declared LWW revision rule, and pre-paint parity; tier/style
  changes alter only presentation, never capabilities or room content.

**State/spec mapping.** `settings.ts`, `state/domains/settings.ts` (declared modal view
state), `ui/surfaces.ts` `projectSettings`/`projectSettingsModel`,
`state/owners/settings-preferences.ts`, `state/persist/settings-records.ts`
(`qos-experience`, `qos-appearance`), `tiers.ts`, `appearance.ts`, pre-paint script;
`U-LOCAL`, `U-SNAPSHOT`, `U-COMPOSE`, `U-ERROR`, `L-PROJECT`, `L-PERSIST`, `C-STORAGE`.

## 7. Room durability & recovery (`durability-recovery`)

**Design justification.** No server holds room facts. The browser's declared records are
the durable copy: reload restores rooms, transcript, decisions, and settings; corrupt
values are quarantined rather than silently treated as empty; unknown-newer records are
preserved read-only; concurrent tabs follow the declared lease/LWW rule; reconnect
resumes without ghost/duplicate state.

**Stories at every level**
- *Simple*: “I reload and my room, name, chat, poll, and settings are still here; I can
  reconnect to the other person.”
- *Advanced*: “Room records and settings survive reload; corrupt storage is reported and
  quarantined rather than wiping the room.”
- *Expert*: “The same durability applies across all room records and diagnostics; newer
  schemas are preserved read-only.”

**Normative requirements**
- `PART-DUR-1` — Reload restores active/joined rooms, names, transcript, decision state,
  and settings.
- `PART-DUR-2` — Corrupt persisted data is quarantined beside its key and never treated
  as silently empty; an unknown-newer record is preserved read-only rather than
  overwritten.
- `PART-DUR-3` — Settings and other per-browser preference writes use the cross-tab
  lease/LWW rule; a refused write is visible to the initiator.
- `PART-DUR-4` — Reconnect/rejoin preserves accepted room content and does not duplicate
  messages or decisions.

**State/spec mapping.** `state/persist/records.ts`, `state/persist/settings-records.ts`,
`state/persist/cross-tab.ts`, room records (`qos-polls-*`, `qos-lemmas-*`, `qos-chat-*`,
`qos-note-ledger-*`, etc.), joined-room/name records; `L-PERSIST`, `C-STORAGE`, `P-RESUME`,
`C-COMPAT`.

---

## Traceability and conformance

- `packages/browser/spec/participation.ts` registers each module, its requirement ids, its
  three-and-only-three level stories, and locators to the real-browser tests in
  `packages/browser/test/ux/`.
- The `participation` audit check in `spec/checks.ts` / `spec/audit.mjs` requires every
  module to have Simple/Advanced/Expert stories, every story to name an existing browser
  test locator, and every registered UI surface to map to a module. Pure projection or
  helper tests do not satisfy it.
- The UX suite is part of CI (`pnpm --filter @quantum-os/browser test:ux`). A story is
  only satisfied by driving the built app in a real headless browser (Playwright
  Chromium): real clicks/typing, computed visibility, reloads, clipboard, and a local
  signaling relay for multi-peer stories.
