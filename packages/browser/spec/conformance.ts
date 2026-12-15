// conformance.ts — what is established about each target clause today.
//
// Every clause is always target. This file records only the current evidence
// position; `unverified` is the default and is not a claim of conformance.

import { CLAUSES } from "./clauses.js";
import type { ConformanceRecord, ConformanceVerdict, EvidenceKind, TestLocator } from "./types.js";

interface Override {
  verdict: ConformanceVerdict;
  kind: EvidenceKind;
  checkIds?: string[];
  locators?: TestLocator[];
  note: string;
}

const IN_ROOM: Override = {
  verdict: "partial",
  kind: "inspection",
  locators: [{
    file: "packages/signaling/src/server.ts",
    contains: "private holdSeat(roomId: string, peerId: string): void {",
  }],
  note:
    "Signaling holds a seat across a socket blip and replay is harmless for sealed frames, but "
    + "queued transport state and agent/browser outboxes are in-memory only; see G-TRANSPORT-DURABILITY.",
};

const STATE_TESTS = "packages/browser/test/state";

const OVERRIDES: Record<string, Override> = {
  // Phase 0/1 evidence: state primitives and the poll domain are implemented and
  // tested; the rest of the system remains at the gap records below.
  "L-CLASS": {
    verdict: "partial", kind: "test",
    locators: [
      { file: "packages/browser/spec/manifest.ts", contains: 'stateClass: "authoritative-domain"' },
      { file: `${STATE_TESTS}/poll-store.test.mjs`, contains: "poll record spec declares version, atomic unit, and key" },
    ],
    note: "Poll owner/record/surface are declared with class and scope in the manifest; other cells are not yet migrated.",
  },
  "L-OWN": {
    verdict: "partial", kind: "test",
    locators: [
      { file: "packages/browser/src/state/owners/poll-store.ts", contains: "the single owner of poll state for one room" },
      { file: `${STATE_TESTS}/poll-wiring.test.mjs`, contains: "no second writable poll copy or direct poll persistence remains in app.ts" },
    ],
    note: "The poll domain has one owner module; other stores still have direct app.ts owners/mutations.",
  },
  "L-PURE": {
    verdict: "partial", kind: "test",
    locators: [
      { file: "packages/browser/src/state/domains/polls.ts", contains: "pure poll-domain decisions (L-PURE, L-EVENT, L-CONVERGE)" },
      { file: `${STATE_TESTS}/polls-domain.test.mjs`, contains: "noop/rejected decisions leave the input state untouched" },
    ],
    note: "Poll decisions are pure and input-preserving; other reducers remain inline in app.ts.",
  },
  "L-EVENT": {
    verdict: "partial", kind: "test",
    locators: [
      { file: `${STATE_TESTS}/kernel.test.mjs`, contains: "duplicate event ids are not applied twice; bounded window evicts oldest" },
      { file: `${STATE_TESTS}/polls-domain.test.mjs`, contains: "open creates a poll, canonicalizes options, and is idempotent by id" },
    ],
    note: "Kernel/poll events are identified transitions with idempotent replay; other inbound handlers still mutate inline.",
  },
  "L-CONVERGE": {
    verdict: "partial", kind: "test",
    locators: [
      { file: `${STATE_TESTS}/polls-domain.test.mjs`, contains: "option and ballot events converge under permutations and duplicate delivery" },
      { file: `${STATE_TESTS}/polls-domain.test.mjs`, contains: "ballots order by sequence metadata, reject stale/same-seq conflicts" },
    ],
    note: "Poll options, ballots and sync merge declare rules/tie-breaks and pass permutation tests; other replicated stores are not migrated.",
  },
  "P-JOB": {
    verdict: "partial", kind: "test",
    locators: [
      { file: `${STATE_TESTS}/jobs.test.mjs`, contains: "start/succeed applies one terminal outcome in the captured epoch" },
    ],
    note: "JobCell primitive has states and one terminal outcome; existing async surfaces (search, fetch, deploy) are not yet moved onto it.",
  },
  "P-CANCEL": {
    verdict: "partial", kind: "test",
    locators: [
      { file: `${STATE_TESTS}/jobs.test.mjs`, contains: "cancellation aborts the signal, is observable, and ignores late completion" },
    ],
    note: "JobCell cancellation is a tested transition; app async surfaces do not all use it yet.",
  },
  "P-ORDER": {
    verdict: "partial", kind: "test",
    locators: [
      { file: "packages/browser/src/state/domains/polls.ts", contains: "export const PENDING_LIMIT = 256;" },
      { file: `${STATE_TESTS}/polls-domain.test.mjs`, contains: "ballots order by sequence metadata, reject stale/same-seq conflicts" },
    ],
    note: "Poll ballots use dyncap sequence metadata and pending buffers declare capacity/overflow; other streams still rely on arrival order.",
  },
  "U-SNAPSHOT": {
    verdict: "partial", kind: "test",
    locators: [
      { file: "packages/browser/src/ui/surface.ts", contains: "export class SurfaceHost<Snapshot, View> {" },
      { file: `${STATE_TESTS}/poll-surface.test.mjs`, contains: "projection is pure and renders one snapshot" },
      { file: `${STATE_TESTS}/surfaces.test.mjs`, contains: "one render uses one snapshot: background-room changes never alter the foreground model" },
    ],
    note: "SurfaceHost and all registered surface projections capture one snapshot and ignore background-room changes; app renderers are not all wired through the host yet.",
  },
  "L-PROJECT": {
    verdict: "partial", kind: "test",
    locators: [
      { file: "packages/browser/src/ui/surfaces.ts", contains: "export function projectChat(" },
      { file: `${STATE_TESTS}/surfaces.test.mjs`, contains: "every registered surface projects empty, populated, loading, and failed snapshots" },
    ],
    note: "Projections exist and are tested for every UI surface/card and never write state; wiring every app.ts renderer to them remains.",
  },
  "U-COMPOSE": {
    verdict: "partial", kind: "test",
    locators: [
      { file: "packages/browser/src/state/view.ts", contains: "export function preserveLocal(" },
      { file: `${STATE_TESTS}/merge-view-surface.test.mjs`, contains: "view state preserves composition across unrelated updates" },
      { file: `${STATE_TESTS}/surfaces.test.mjs`, contains: "local composition, drafts, optimism, and errors are explicit projection inputs" },
    ],
    note: "View cells preserve drafts/focus across unrelated updates and projection accepts explicit drafts; app composer/card wiring is only partially migrated.",
  },
  "U-ERROR": {
    verdict: "partial", kind: "test",
    locators: [
      { file: "packages/browser/src/ui/surfaces.ts", contains: "export function surfaceFrame(" },
      { file: `${STATE_TESTS}/surfaces.test.mjs`, contains: "local composition, drafts, optimism, and errors are explicit projection inputs" },
    ],
    note: "Rejected/failed presentations are explicit frame/error fields in projections and tested; not every app branch is migrated to them yet.",
  },
  "P-FAIL": {
    verdict: "partial", kind: "test",
    locators: [
      { file: `${STATE_TESTS}/jobs.test.mjs`, contains: "failure is a visible terminal state and dispose cancels in-flight work" },
      { file: `${STATE_TESTS}/surfaces.test.mjs`, contains: "local composition, drafts, optimism, and errors are explicit projection inputs" },
    ],
    note: "JobCell failure is a visible terminal state and projection errors are renderable; existing async surfaces are not all moved onto job cells.",
  },
  "L-SCOPE": {
    verdict: "violated", kind: "inspection",
    note: "Module-level activeRoom/uiActiveRoom aliases select room state globally; see G-ALIASES.",
  },
  "L-WRITE": {
    verdict: "violated", kind: "inspection",
    note: "Inbound branches mutate, persist, broadcast and paint inline; see G-INLINE-HANDLERS.",
  },
  "L-EFFECT": {
    verdict: "violated", kind: "inspection",
    note: "Persistence, broadcast and DOM painting happen inside the deciding branch; see G-INLINE-HANDLERS.",
  },
  "L-PERSIST": {
    verdict: "violated", kind: "inspection",
    note: "Per-room invariants span independent localStorage keys with no declared schema/atomic unit; see G-STORAGE-ATOMICITY.",
  },
  "L-TRUTH": {
    verdict: "partial", kind: "test",
    locators: [
      { file: "packages/browser/src/chain/observations.ts", contains: "export interface ChainObservation<T = unknown> {" },
      { file: "packages/browser/test/state/authority-observations.test.mjs", contains: "chain identity is enforced and local annotations are separate" },
    ],
    note: "Observation/annotation types and dominance rules are tested; recorded group URI/locker metadata in app/groups still needs explicit local-annotation labelling; see G-CHAIN-METADATA.",
  },
  "L-MIRROR": {
    verdict: "partial", kind: "test",
    locators: [
      { file: "packages/browser/src/peer.ts", contains: "export function ringSkipNeighbors(" },
      { file: "packages/browser/test/state/mirror-parity.test.mjs", contains: "parity: dyncap signing, verification, and serialization match" },
      { file: "packages/browser/test/state/mirror-parity.test.mjs", contains: "parity: poll tallies match game-log on generated ballots" },
    ],
    note: "All seven registered ports now have cross-side parity vectors; ports remain hand-synced rather than generated, and peer/qospeer parity covers shared ring math and constants only.",
  },
  "P-EPOCH": {
    verdict: "partial", kind: "test",
    locators: [
      { file: `${STATE_TESTS}/scope-epoch.test.mjs`, contains: "every dyncap-verify await in onMessage checks room/identity epoch before applying" },
      { file: `${STATE_TESTS}/jobs.test.mjs`, contains: "epoch, scope version, and room incarnation changes discard late results" },
    ],
    note: "All inbound dyncap verification awaits are room/identity epoch-guarded and JobCell checks epoch/versions; the synchronous inRoom helper remains a residual for some local async command continuations.",
  },
  "P-RESUME": {
    verdict: "partial", kind: "test",
    locators: [
      { file: "packages/browser/test/state/outbox.test.mjs", contains: "acceptance persists the sealed frame before returning and survives restart" },
      { file: "packages/browser/test/state/node-outbox.test.mjs", contains: "file outbox persists accepted frames, survives restart, and removes only explicitly" },
      { file: "packages/browser/test/state/commit-log.test.mjs", contains: "duplicate operation ids are not committed or re-applied, including across restart" },
    ],
    note: "Control-plane accepted frames persist in browser/Node outboxes and room memory dedupes by operation id across restarts; signaling delivery sessions are memory-only by design, and application-level acks are not universal.",
  },
  "U-SCOPE": {
    verdict: "violated", kind: "inspection",
    note: "Renders read ambient activeRoom aliases and guard with isUiActive() instead of receiving scope; see G-ALIASES.",
  },
  "C-SIGN": {
    verdict: "partial", kind: "test",
    locators: [
      { file: "packages/browser/src/chain/authority.ts", contains: "export class SigningAuthority {" },
      { file: "packages/browser/test/state/authority-observations.test.mjs", contains: "reserveAndSign persists a write-ahead reservation before releasing a signature" },
      { file: "packages/browser/test/state/rholang-authority.test.mjs", contains: "legacy plaintext key in qos-rnode-config migrates into the authority record and is scrubbed" },
    ],
    note: "Browser has one signing authority with durable nonce reservations and secrets out of preference config; the CLI test-system port keeps an in-memory nonce map (residual in G-SIGNING-KEYS).",
  },
  "C-WIRE": {
    verdict: "partial", kind: "test",
    locators: [
      { file: "packages/browser/src/state/wire.ts", contains: "export function decodeWireEnvelope(" },
      { file: "packages/browser/test/state/wire.test.mjs", contains: "unknown versions follow declared refuse/ignore/preserve policies" },
    ],
    note: "A versioned-envelope decoder with per-kind unknown-field/version policies is implemented and tested; existing room envelopes are not yet migrated to carry an explicit v field.",
  },
  "C-CHAIN": {
    verdict: "partial", kind: "test",
    locators: [
      { file: "packages/browser/src/chain/observations.ts", contains: "export function mergeObservation<T>(" },
      { file: "packages/browser/test/state/authority-observations.test.mjs", contains: "confirmed observations are never replaced by optimistic or lower-block reads" },
    ],
    note: "Chain observations carry provenance and confirmed values dominate optimistic/local annotations; group URI/locker local labels still need UI/ingest wiring to advertise that status everywhere.",
  },
  "C-CURSOR": {
    verdict: "partial", kind: "test",
    locators: [
      { file: "packages/browser/src/chain/observations.ts", contains: "export function advanceCursor(" },
      { file: "packages/browser/test/state/authority-observations.test.mjs", contains: "cursors advance contiguously, replay idempotently, and refuse gaps/other scopes" },
    ],
    note: "Cursor identity and contiguous-advance rules are implemented and tested; the app chain-channel cursor book still uses its existing keying shape (same node/shard/contract/channel identity).",
  },
  "C-DAEMON": {
    verdict: "partial", kind: "test",
    locators: [
      { file: "scripts/qos-cli/room-memory.mjs", contains: "const commitLog = openCommitLog({" },
      { file: "packages/browser/test/state/room-memory-commit.test.mjs", contains: "envelopes commit through the log, project to JSON/transcript, and survive restart" },
    ],
    note: "Daemon memory validates ingest and persists durable room facts through the commit log; derived standing/tallies remain rebuilt by consumers.",
  },
  "C-RELAY": {
    verdict: "partial", kind: "test",
    locators: [
      { file: "packages/signaling/src/server.ts", contains: "private holdSeat(roomId: string, peerId: string): void {" },
      { file: "packages/signaling/src/room.ts", contains: "export const QUEUE_MAX_MSGS = 256;" },
      { file: "packages/browser/test/state/signaling-queue.test.mjs", contains: "queue overflow drops oldest first and counts drops" },
    ],
    note: "Signaling owns only disposable delivery sessions with declared bounded queues and counted drops; durable client intent lives in the browser/Node outboxes, independent of relay restart.",
  },
  "C-MEMORY": {
    verdict: "partial", kind: "test",
    locators: [
      { file: "scripts/qos-cli/commit-log.mjs", contains: "export function openCommitLog({" },
      { file: "packages/browser/test/state/commit-log.test.mjs", contains: "a torn final record is ignored and truncated" },
      { file: "packages/browser/test/state/room-memory-commit.test.mjs", contains: "projections and transcript are rebuilt from the log when missing or stale" },
    ],
    note: "Room memory commits envelopes to a checksummed log with durable dedupe and rebuildable projections; in-memory branch cloning happens after commit and is replayable, not a separate durable record.",
  },
  "C-STORAGE": {
    verdict: "violated", kind: "inspection",
    note: "Storage keys are declared in the registry but invariants span keys and tabs lack a conflict rule; see G-STORAGE-ATOMICITY and G-TABS.",
  },
  "C-MIRROR": {
    verdict: "partial", kind: "test",
    locators: [
      { file: "packages/browser/spec/scopes.ts", contains: "parity: transport ring-neighbor math and bounded-buffer constants match" },
      { file: "packages/browser/test/state/mirror-parity.test.mjs", contains: "parity: rholang deploy encoding, signing, address derivation, and wrapping match" },
    ],
    note: "Every registered mirror pair carries a parityTest locator and the mirrors check passes with no missing-parity findings; registration is review obligation, not equivalence proof.",
  },
};

export const CONFORMANCE: ConformanceRecord[] = CLAUSES.map((clause) => {
  const override = OVERRIDES[clause.id];
  if (override) return { clauseId: clause.id, ...override };
  return {
    clauseId: clause.id,
    verdict: "unverified",
    kind: "inspection",
    note: "No conformance claim has been established.",
  };
});
