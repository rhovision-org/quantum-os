# Experience tiers — Simple, Advanced, Expert

QuantumOS can show the same room at three levels of detail. The tier is a
**display setting for one browser**, chosen behind the **Settings** gear in the
header. It is not an account level, a role, or a permission: it changes what is
on screen, never what you are allowed to do.

| Tier | For | What it feels like |
|---|---|---|
| **Simple** (default for new browsers) | Someone arriving from Slack, Discord or Mattermost | People, files, chat, calls, and click-through **Decide together · Poll · Estimate · Decision · Ask**. No capability tokens, hex ids or twist counts. |
| **Advanced** | A responsible, non-technical super-user | Simple plus notes/value, governance and delegation, room and file management, identity recovery, and **feature packs** for automation, AI agents and chain. |
| **Expert** | Someone who has mastered the room | Everything, including the QLF/kernel commands, chain tooling, diagnostics, ids and the room process. |

The three are cumulative: a pack only adds surfaces. It never removes something
Simple already shows.

How this relates to the trust a group gives you: **[Levels and trust](levels-and-trust.md)**.

## Switching

- **Settings → Experience** changes the tier immediately. No reload.
- The Settings modal closes with its **✕**, **Escape**, or a backdrop click (the
  overlay is really hidden, not just marked `hidden` under a `display:flex`
  rule). It has a **Save settings** button that commits the current Experience
  and Appearance and closes; if storage refuses the commit, the modal stays open
  with the error and lets you retry.
- Experience and Appearance are stored as versioned per-browser records
  (`qos-experience`, `qos-appearance`) with a cross-tab lease/last-writer-wins
  rule and a legacy flat-key fallback/migration. The live product behaviour is
  specified in [participation.md](participation.md).
- A **new browser** starts Simple.
- A browser that has been used before the tiers existed gets a **one-time
  "Choose your experience" dialog**, with its current page pre-selected
  (Expert for a previous medium/high view, Simple for a previous "low"). The
  dialog writes the choice whether it is confirmed or dismissed, so it appears
  once.
- A room's **invite link may suggest a tier** (the `tier=` parameter). The
  joiner sees "This room suggests …" in Settings and chooses; nothing is
  applied automatically.

### Appearance (how it looks)

How the room looks is a separate axis: **Settings → Appearance** chooses a
**Consumer / Standard / IDE** style and a **Light / Neutral / Dark** scheme.
The style follows the Experience — Simple → Consumer, Advanced → Standard,
Expert → IDE — until you pick one; the scheme is independent. It is purely
cosmetic: nothing about capability or what is shown changes. New browsers start
Simple + Consumer + Neutral. → **[Appearance](appearance.md)**

## Feature packs (Advanced)

Advanced has five self-contained packs. Two are on by default; the rest are one
checkbox away:

| Pack | Default | Reveals |
|---|---|---|
| Value & notes | on | Currencies, promissory notes, receipts, `/note`, `/rdv` |
| Governance | on | Groups, roles, trust, delegation, censure, `/gov`, group/issue cards |
| Automation | off | Custom `+commands`, the macro language, `/script` |
| AI agents | off | Adding, inspecting, forking and revoking assistants with `/agent`/`/facil` |
| Chain | off | rnode, rholang, signing keys, chain channels and on-chain group records |

Everything else in Advanced is core: files and library management, room tabs,
claims/lemma detail, estimates and consensus, identity recovery, screen
recording, channels, sharing and persistence.

**A pack governs tools, not delivery.** If someone sends you a note or a group
card while the pack is off, the content still reaches you: the sidebar block
reveals itself and a line says where to turn the feature on. Capability delivery
never depends on the UI tier.

## What each tier shows

| Surface | Simple | Advanced | Expert |
|---|---|---|---|
| Chat, name, people, files, calls, room tabs | ✓ | ✓ | ✓ |
| Polls, estimates, decisions, delegating tasks, Ask (when an agent is present) | ✓ | ✓ | ✓ |
| Screen recording, full file management, `/share`, `/persist`, `/channel`, `/goal` | — | ✓ | ✓ |
| Identity save/restore (Settings → Your account) | ✓ | ✓ | ✓ |
| Currencies + notes | — | Value pack | ✓ |
| Governance and delegation | — | Governance pack | ✓ |
| Custom commands | — | Automation pack | ✓ |
| AI agents (`/agent`, `/facil`) | — | AI agents pack | ✓ |
| Chain / rholang | — | Chain pack | ✓ |
| Copy invite link, and the 👁 reveal/hide toggle for the room capability | ✓ | ✓ | ✓ |
| Raw room URL in the share row + copy button | — | — | ✓ |
| Your ID, room id, signaling URL/STUN, room process | — | — | ✓ |
| QLF/kernel (`/qucalc`, `/search`, `/solve`, `/coupling`, …), `/probe`, `/dump` | — | — | ✓ |
| Diagnostics (`/conn`, `/ice`, `/version`, `/reset`), QOS processes | — | — | ✓ |
| `/cap`, `/grant`, `/zfa`, `/dyncap`, `/render`, `/rhoqu` | — | — | ✓ |

`/help` lists the commands the current tier offers; `/help --all` lists
everything. Autocomplete follows the same filter, and Settings has a **Show all
commands** checkbox.

## Simple's decision tools

The "quantum magic" in Simple is click-through, and only where a group needs it:

- **Decide together** — the trial flow ([#420](https://github.com/rhovision-org/quantum-os/issues/420) A2).
  Pose a question; everyone seals an idea privately (sealed ideation, #369) so the
  first speaker cannot anchor the rest. The opener starts and finishes the
  reveal, then votes on the revealed ideas or **proposes** one directly. A closed
  vote's single winner goes on with one click to an objection round: it is safe
  enough to try unless someone raises a reasoned objection before the window
  closes (#372). Objection reasons, withdrawn ones included, stay on the card
  after the decision, and a safe-enough proposal can be recorded as the room's
  decision. Each card says which of the four steps it is (ideas, vote,
  objections, record). Run sheet: [decide-together-session.md](decide-together-session.md).
  For a trial, the proposal opener chooses **record with prediction**, enters
  an expected result and selects a future UTC date. The signed prediction
  references the exact consent close. Everyone can see it under **Decisions**.
  On the review date the same opener chooses **record outcome**. The room
  displays both statements together. Each statement fits 512 UTF-8 bytes.
  A contested close pauses reporting. The ordinary **record as decision**
  option still records a plain decision without a scheduled review.
  These are room records. Dates use device clocks and the opener reports
  the outcome. Signatures alone cannot establish an independent timestamp,
  group endorsement of the prediction, or Playground finality.
  Both steps are cards backed by the same signed `/ideate` and `/consent` records
  as the typed commands; below Expert the cards replace the terse round-id lines.
  An invite link carrying `preset=decide` (added automatically once a room has
  run a round) suggests Simple and shows the joiner how the flow works.
- **Poll** — approval or ranked-choice, with an interactive card; the creator
  closes it for a deterministic, joiner-local result.
- **Estimate** — ask the room for a number; the card shows the median, range and
  IQR, so one confident outlier cannot swing it.
- **Decision** — record what the room decided as a room lemma. No twist syntax is
  exposed: the capability is auto-allocated deterministically, so every peer
  derives the same record. A closed poll also offers **"Record this decision"**,
  which derives the outcome from the poll itself.
- **Ask** — appears only while an AI agent is actually in the room. It routes to
  the facilitator when one is present, otherwise another live agent.

## What the tiers are not

- **Not a security boundary.** Hiding a command revokes nothing. Every slash
  command still works when typed at any tier; only discovery is filtered. A tier
  is presentation, and the app is built so that ceasing to display a surface
  never ceases to enforce it (see [SECURITY.md](../SECURITY.md)).
- **Not delegation.** Powers delegated to you arrive through `/gov` roles and
  trust, or through `/note` bearer instruments. Those are capabilities. The
  Governance and Value packs make them visible; they do not grant them.
- **Not a third-party plugin system.** Packs are first-party toggles. Custom
  commands (`/macro`, `+name`) remain the in-room automation surface.

## For developers

The implementation is [`packages/browser/src/tiers.ts`](../packages/browser/src/tiers.ts)
and [`settings.ts`](../packages/browser/src/settings.ts):

- `FEATURES` is the one registry: each surface's `minTier` and optional `pack`.
- `COMMAND_FEATURE` maps every command; a missing entry is **Expert-only**, so a
  new command cannot leak into Simple by omission. A test enforces coverage of
  `SLASH_COMMANDS`, `CMD_HELP` and every top-level `handleCommand` case.
- `<html data-tier>` drives static CSS (`data-tier-min`, `data-tier-max`,
  `data-label-tier`); `applyExperienceToDocument` toggles `.qos-hidden` for packs
  and honors `data-has-content`.
- New technical UI should carry `data-feature="…"` and `data-tier-min="advanced"`
  or `"expert"`.
- Appearance is the orthogonal cosmetic layer (`src/appearance.ts`): it sets
  `<html data-style>`/`data-scheme` and the token region in `index.html`, and
  never writes `data-tier`/`data-packs`. Cosmetic UI uses the tokens; no colour
  literal belongs outside the `qos-appearance-tokens` region.

Run the checks with:

```bash
corepack pnpm --filter @quantum-os/browser typecheck
node packages/browser/test/tiers.test.mjs
node packages/browser/test/palette.test.mjs
node packages/browser/test/appearance.test.mjs
```
