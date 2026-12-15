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
      "Room state is spread across seventeen-plus independent localStorage keys (e.g. saveNotes writes "
      + "ten keys in sequence); there is no declared schema version, migration rule, or atomic unit "
      + "spanning an invariant.",
    consequence:
      "A crash or quota failure between writes leaves a mixed-generation snapshot; nothing in the "
      + "format says which fields must agree.",
    locator: {
      file: "packages/browser/src/app.ts",
      contains: "localStorage.setItem(`qos-currencies-${room}`",
    },
  },
  {
    id: "G-AWAIT-RESYNC",
    clauses: ["P-EPOCH"],
    summary:
      "Inbound handlers re-assert `setActiveRoom(ctx)` after `await verifyDyncapIfPresent(...)` and use "
      + "the `inRoom(ctx, fn)` helper; there is no epoch/version check that a result still belongs to "
      + "the room state that issued it.",
    consequence:
      "A slow verification resumed after a room switch, reset, or newer message can apply or paint a "
      + "result computed against an obsolete scope.",
    locator: {
      file: "packages/browser/src/app.ts",
      contains: "function inRoom<T>(ctx: RoomContext, fn: () => T): T {",
    },
  },
  {
    id: "G-SIGNING-KEYS",
    clauses: ["C-SIGN"],
    summary:
      "The browser holds a secp256k1 deploy key and result-nonce cache in localStorage "
      + "(`qos-rnode-config`) alongside a separate IndexedDB passphrase-wrapped P-256 placeholder key "
      + "system in rholang-pipeline.ts; the CLI port keeps an in-memory nonce map.",
    consequence:
      "Two key authorities, one of them a plaintext preference value, and non-durable nonce reservation "
      + "mean no single boundary owns signing material or allocation.",
    locator: {
      file: "packages/browser/src/rholang.ts",
      contains: 'const CONFIG_KEY = "qos-rnode-config"',
    },
  },
  {
    id: "G-CHAIN-METADATA",
    clauses: ["L-TRUTH"],
    summary:
      "A group records its on-chain record URI and locker locally on the Group object in room state; "
      + "there is no on-chain read that confirms the recorded URI still names the group's chain record.",
    consequence:
      "Local room state and chain truth can disagree; the recorded URI is a local annotation presented "
      + "alongside chain-derived facts without a provenance boundary.",
    locator: {
      file: "packages/browser/src/gov.ts",
      contains: "  uri?: string;",
    },
  },
  {
    id: "G-MIRRORS",
    clauses: ["L-MIRROR", "C-MIRROR"],
    summary:
      "Six-plus protocol definitions are hand-synced ports between browser TypeScript and Node .mjs "
      + "(dyncap, zfa, gov, chat history, transport peer/qospeer, rholang deploy client, poll tally) "
      + "without registered parity tests; comments say 'must match' or 'keep in sync by hand'.",
    consequence:
      "A fix on one side can silently diverge the other; browser and daemon peers then disagree on "
      + "hashing, verification, ordering, or tallies with no test witnessing equivalence.",
    locator: {
      file: "scripts/qos-cli/dyncap.mjs",
      contains: "Must match",
    },
  },
  {
    id: "G-DAEMON-COMMIT",
    clauses: ["C-MEMORY"],
    summary:
      "Room memory writes each store as a separate JSON file and appends the transcript to JSONL; "
      + "there is no shared commit record tying an envelope's store mutation to its transcript line or "
      + "dedupe state.",
    consequence:
      "A crash between writes can leave a transcript line whose store mutation is absent, or a store "
      + "mutation not represented in the transcript, with no reconciliation rule.",
    locator: {
      file: "scripts/qos-cli/room-memory.mjs",
      contains: "appendFileSync",
    },
  },
  {
    id: "G-TRANSPORT-DURABILITY",
    clauses: ["C-RELAY", "P-RESUME"],
    summary:
      "Signaling grace seats and queues live only in process memory, and agent/browser outboxes are "
      + "bounded in-memory buffers; no durable record separates accepted user intent from disposable "
      + "transport state.",
    consequence:
      "A signaling restart can drop queued frames and a peer's connection blip can drop an outbox item "
      + "without the client knowing which intent was lost.",
    locator: {
      file: "packages/signaling/src/server.ts",
      contains: "private holdSeat(roomId: string, peerId: string): void {",
    },
  },
  {
    id: "G-TABS",
    clauses: ["C-STORAGE"],
    summary:
      "Per-browser records such as room names, name, macros, and focused group are read at module load "
      + "and rewritten wholesale on change; concurrent tabs have no lease or conflict rule.",
    consequence:
      "Two tabs last-write-wins a preference or macro record and overwrite each other's changes.",
    locator: {
      file: "packages/browser/src/app.ts",
      contains: "let focusedGroup: string | null = (() =>",
    },
  },
];
