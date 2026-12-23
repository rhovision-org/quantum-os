// gaps.ts — locator-backed examples of current code violating the target.
//
// Gaps are illustrative, not an exhaustive census (T-GAP). Accepted risk stays
// nonconformance; closing a gap requires replacement evidence.

import type { GapRecord } from "./types.js";

export const GAPS: GapRecord[] = [
  {
    id: "G-ALIASES",
    clauses: ["L-SCOPE", "U-SCOPE"],
    summary:
      "The browser selects room state through mutable module-level bindings: activeRoom/uiActiveRoom "
      + "and ~40 aliased `let`s reassigned by setActiveRoom(ctx). Handlers and renders read the ambient "
      + "binding instead of receiving a room scope.",
    consequence:
      "A background callback or async continuation can observe or mutate the wrong room's state unless "
      + "every caller restores the alias; correctness depends on runtime call ordering.",
    locator: {
      file: "packages/browser/src/app.ts",
      contains: "let uiActiveRoom!: RoomContext;",
    },
  },
  {
    id: "G-INLINE-HANDLERS",
    clauses: ["L-WRITE", "L-EFFECT"],
    summary:
      "Inbound envelope branches and command cases fuse verification, domain mutation, localStorage "
      + "persistence, signed rebroadcast, message rendering and DOM painting in one branch (e.g. the "
      + "`lemma` handler).",
    consequence:
      "There is no single commit point to test, replay, or reject atomically; painting and persistence "
      + "can diverge from the domain value on an exception or partial branch.",
    locator: {
      file: "packages/browser/src/app.ts",
      contains: "lemmaStore.set(name, { twists, who, cap, dyncap, decision: decision || undefined,",
    },
  },
  {
    id: "G-STORAGE-ATOMICITY",
    clauses: ["L-PERSIST", "C-STORAGE"],
    summary:
      "Most per-room stores use versioned records (polls, notes ledger, lemmas, groups, retractions, "
      + "chat, estimate, library, wiki, dyncap chains, ignored-sync, channel-subs), and Settings "
      + "preferences (experience, appearance) now use versioned cross-tab records with legacy migration "
      + "(state/owners/settings-preferences.ts). Remaining plain records are other per-browser "
      + "preferences/identity (joined rooms, room names, macros, ICE config) rewritten wholesale with "
      + "no schema version and no cross-tab conflict rule.",
    consequence:
      "A concurrent tab can still last-write-wins a remaining per-browser preference record (joined "
      + "rooms, room names, macros, ICE config); an unknown newer preference format there has no "
      + "declared preservation/migration policy. Settings preferences are covered by "
      + "test/state/settings-state.test.mjs and the Settings browser UX stories.",
    locator: {
      file: "packages/browser/src/app.ts",
      contains: "localStorage.setItem(\"qos-joined-rooms\", JSON.stringify(ids));",
    },
  },
  {
    id: "G-AWAIT-RESYNC",
    clauses: ["P-EPOCH"],
    summary:
      "All 36 inbound dyncap-verify awaits now run under a captured room/identity epoch guard "
      + "(`scopeCurrent()`), discarding results after a close or identity replacement; the synchronous "
      + "`inRoom(ctx, fn)` helper remains for a few local async command continuations.",
    consequence:
      "The remaining inRoom re-scope sites still rely on alias restoration rather than a version check; "
      + "they are local command flows rather than background peer callbacks.",
    locator: {
      file: "packages/browser/src/app.ts",
      contains: "const scopeCurrent = (): boolean => rooms.get(ctx.roomId) === ctx && identityEpoch === scopeEpoch;",
    },
    resolution:
      "Inbound verification path covered by test/state/scope-epoch.test.mjs and the JobCell epoch tests; "
      + "inRoom sites are a recorded residual.",
  },
  {
    id: "G-SIGNING-KEYS",
    clauses: ["C-SIGN"],
    summary:
      "The browser deploy secret now lives in a dedicated signing-authority record with durable nonce "
      + "reservations (`chain/authority.ts`), serialized across same-origin tabs with Web Locks and "
      + "collision-safe operation IDs; ordinary reads are side-effect-free and quarantine/repair happen "
      + "only under that lock, refusing signing until explicit recovery. The old P-256 placeholder key "
      + "store was removed. The CLI port in scripts/qos-cli/rholang-client.mjs still tracks its nonce in an in-memory map.",
    consequence:
      "CLI/agent deploy crashes can still lose a nonce reservation; the browser authority blocks further "
      + "allocation on unresolved reservations until chain evidence reconciles them, refuses signing "
      + "or key changes when cross-tab locking is unavailable, and a quarantined record is never treated "
      + "as a fresh ledger.",
    locator: {
      file: "scripts/qos-cli/rholang-client.mjs",
      contains: "const nonceByUrl = new Map();",
    },
    resolution:
      "Browser side resolved by chain/authority.ts + rholang.ts migration tests and the two-tab browser "
      + "regression; CLI port remains explicit test-system-only and its in-memory nonce is the recorded residual.",
  },
  {
    id: "G-CHAIN-METADATA",
    clauses: ["L-TRUTH"],
    summary:
      "A group records its on-chain record URI and locker locally on the Group object in room state; "
      + "these are local metadata annotations, not chain confirmations.",
    consequence:
      "Local room state and chain truth can disagree; the UI and command output now label these as "
      + "local annotations, and chain observations keep confirmed/optimistic values separate.",
    locator: {
      file: "packages/browser/src/chain/observations.ts",
      contains: "export function localAnnotation<T>(",
    },
    resolution:
      "Labelled local annotations in group card/commands; observation/annotation separation and "
      + "confirmed dominance tested in test/state/authority-observations.test.mjs.",
  },
  {
    id: "G-MIRRORS",
    clauses: ["L-MIRROR", "C-MIRROR"],
    summary:
      "Seven protocol definitions are hand-synced ports between browser TypeScript and Node .mjs "
      + "(dyncap, zfa, gov, chat history, transport peer/qospeer, rholang deploy client, poll tally).",
    consequence:
      "Reviewed parity vectors now cover all seven pairs; without them a fix on one side could silently "
      + "diverge the other. The transport port remains re-implemented on werift, so only its shared "
      + "ring math/constants are covered by parity vectors rather than the whole transport.",
    locator: {
      file: "scripts/qos-cli/dyncap.mjs",
      contains: "Must match",
    },
    resolution:
      "Registered parity tests in packages/browser/test/state/mirror-parity.test.mjs; "
      + "game-log tallies aligned to polls.ts and `mirrors` check reports no missing parity tests.",
  },
  {
    id: "G-DAEMON-COMMIT",
    clauses: ["C-MEMORY"],
    summary:
      "Room memory now commits every accepted envelope to a checksummed append-only log and rebuilds "
      + "JSON stores/transcript/index as projections with sequence and hash offsets; logical branch "
      + "cloning still happens after the commit, but every applied envelope is replayable from the log.",
    consequence:
      "A crash or torn tail is recovered by truncating/replaying the log; projections ahead/behind the "
      + "log are rebuilt. Residual: non-serializable store validation happens on replay as on first ingest.",
    locator: {
      file: "scripts/qos-cli/room-memory.mjs",
      contains: "const commitLog = openCommitLog({",
    },
    resolution:
      "Implemented in scripts/qos-cli/commit-log.mjs and room-memory.mjs; covered by "
      + "test/state/commit-log.test.mjs and test/state/room-memory-commit.test.mjs.",
  },
  {
    id: "G-TRANSPORT-DURABILITY",
    clauses: ["C-RELAY", "P-RESUME"],
    summary:
      "Signaling grace seats/queues remain process-local (delivery sessions, per C-RELAY), but browser "
      + "and agent/daemon control-plane outboxes now persist accepted frames before delivery and remove "
      + "them only after handing to an open socket; queue caps/overflow are declared and counted.",
    consequence:
      "A signaling restart still forgets rooms/queues and a lost sender ack can cause a duplicate "
      + "delivery after reconnect; duplicate delivery relies on application idempotence.",
    locator: {
      file: "packages/browser/src/transport/outbox.ts",
      contains: "export class DurableOutbox {",
    },
    resolution:
      "Browser outbox in transport/outbox.ts and Node outbox in scripts/qos-cli/outbox.mjs; signaling "
      + "queue policy/statistics in packages/signaling/src/room.ts; tests in test/state/outbox.test.mjs, "
      + "test/state/node-outbox.test.mjs, test/state/signaling-queue.test.mjs.",
  },
  {
    id: "G-TABS",
    clauses: ["C-STORAGE"],
    summary:
      "Per-browser records such as room names, name, macros, and focused group are still read at module "
      + "load and rewritten wholesale on change. The cross-tab lease/LWW primitive "
      + "(state/persist/cross-tab.ts) is used by the Settings preferences owner, but the remaining "
      + "app.ts preference writers are not migrated to it.",
    consequence:
      "Two tabs can still last-write-wins a room-name, macro, or ICE preference and overwrite each "
      + "other's changes; Settings preferences now serialise/revision through the primitive.",
    locator: {
      file: "packages/browser/src/app.ts",
      contains: "let focusedGroup: string | null = (() =>",
    },
  },
];
