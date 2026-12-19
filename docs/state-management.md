# State management — target model across browser, daemons, signaling, and chain

> **Normative target specification.** Every clause below is normative and describes
> the architecture this system is required to move toward. A clause appearing here is
> **not** a claim that the code already conforms. Observed violations, with code
> locators, live only in the gap register (`packages/browser/spec/gaps.ts`). Where
> this page disagrees with an implementation habit, this page is the target and the
> habit is a gap — not the other way round.
>
> **What passing checks mean.** The registry in `packages/browser/spec/` pins clause
> ids, evidence strength, gaps, and a small set of decidable source checks to this
> document. A passing check establishes only the finite predicate it declares. It does
> not establish conformance, linearizability, durability, or any untested semantic
> property. See [Conformance and gaps](#conformance-and-gaps) and
> [What this does not claim](#what-this-does-not-claim).

This page is part of the [architecture](architecture.md) documentation network. It
specifies how state is owned, changed, persisted, replicated, and projected across the
[browser UI](../README.md), the headless [agents and daemons](../scripts/qos-cli/README.md),
the [signaling server](connection.md), and the [chain clients](rholang.md) — including
the [QOS process](qos-process.md) and QOS/1 kernel state these layers share.

The user-facing counterpart is [participation.md](participation.md): the core modules a
person needs to take part at every Experience level, their design justification, and the
real-browser stories whose evidence supports the projection/UI clauses here.

## The target in one page

Three questions are answered separately, because they fail separately:

1. **Who may change a value?** One owning module per state cell. Other modules read
   it or submit intents. Identity, signatures, and authority decide disputes about
   replicated facts; "the peer that happened to be active" is never an authority.
2. **How do concurrent copies agree?** Every replicated value names its merge rule and
   tie-break. Removal is durable enough not to heal back. The chain is an external
   authority whose confirmed observations are never overwritten by a local cache.
3. **When does a change become durable and visible?** Commit first, then effects, then
   projection. Persistence copies committed values; it does not participate in the
   decision. Rendering is a function of a snapshot and view parameters.

The target is **not** a particular framework. Imperative DOM rendering is permitted.
The target is an explicit state model: a state cell has one class, one owner, one
write path, and a declared convergence and persistence rule. The current
`activeRoom` module-alias model in `app.ts` is the clearest counterexample: state is
selected globally by a mutable binding, and handlers mutate, persist, and paint in
the same branch. It is recorded as gaps under `L-SCOPE`, `L-WRITE`, and `U-SCOPE`.

## State classes

Every state cell has exactly one class. The class fixes its lifetime, ownership, and
whether it is replicated or derived.

| Class | Examples | Owned by | Rule |
|---|---|---|---|
| Authoritative domain | room lemmas, polls, groups, notes; daemon memory records; chain observations | one transition owner per component | Pure transition; projectable; never rewritten by a view |
| Persisted replica | browser `qos-*-<room>` records; agent JSON / JSONL files; OPFS bytes | storage adapter for its owner | Copies committed state; declares schema, migration, atomic unit |
| Transport session | signaling `Room.peers`, grace seats, browser `QOSPeer` connections, agent `_outbox`, `_sealChain` | transport owner | Disposable; restart may forget it; must not destroy client intent |
| Derived value | peer labels, trust standing, availability, tallies, selectors | computed from snapshot | Recomputes; a cache names its source version |
| Ephemeral UI | open modal, input draft, composer history, selection, focus | view instance | Explicit reset and preservation rules; never authoritative |
| Async job | QuCalc worker request, library fetch, attachment, recording, call setup, deploy | job cell owner | Inputs, states, cancellation, one terminal outcome |

## State model clauses (L)

### L-SCOPE · Explicit scope handles

State is named by an explicit scope handle — room id, daemon instance, signaling
session, chain node/shard, browser tab. No ambient "current room" binding governs
reads or writes. A function that acts on a room takes that room's handle or context
as an input.

### L-CLASS · One class per cell

Every state cell belongs to exactly one class from the table above: authoritative
domain, persisted replica, transport session, derived value, ephemeral UI, or async
job. The class is declared alongside the cell's owner; a cell that changes class is a
migration, not an accident.

### L-OWN · Single transition owner

One module owns transitions for a cell. Other modules read it or submit intents.
Network peers are co-authors of replicated facts through the shared merge rule, not
local callers of the owner's mutation functions. Each replicated field has one merge
rule, not one per receiver.

### L-WRITE · Commit only through the owner

A write commits through the cell's owner. Handlers do not fuse domain mutation,
persistence, and painting into one branch. A handler decodes an input, asks the owner
to decide a transition, and requests effects or a repaint after the transition
commits.

### L-PURE · Pure decisions

Decisions are pure transitions over values: same inputs produce the same output. Clock,
randomness, storage, and network are supplied as explicit inputs and performed as
effects. Rejected or illegal transitions return the input value unchanged.

### L-EVENT · Events are transitions

A committed change is represented by an identified event or transition. An inbound
message is input to a decision, not itself a mutation. Replaying the same event
against the same state cannot apply it twice.

### L-EFFECT · Effects after commit

Effects are requested only after the transition commits. Their results return as new
events carrying the identity of the request, and are idempotent by that identity. An
effect never mutates state synchronously while the transition is being decided.

### L-PROJECT · Views are projections

A view is computed from a snapshot and view parameters. Projection never writes domain
state. Painting a tab, re-rendering a card, and listing a sidebar are readings of one
snapshot, not opportunities to repair state.

### L-DERIVED · Derived values recompute

Derived values are recomputed from their sources. A stored or cached derived value
records the source version it was computed from and is never treated as independent
authority. If the source changes, the cache is stale by construction.

### L-PERSIST · Persistence copies committed state

Persistence copies committed values. It declares its schema version, migration rule,
and the atomic unit within which stored invariants must hold. An operation whose
invariants span several records either writes them as one atomic unit or states why
the intermediate state is safe.

### L-CONVERGE · Replication rules are declared

Each replicated value names its convergence rule, tie-break, and the outcome of a
concurrent removal. First-write-wins by name, last-write-wins by timestamp, and
merge-by-collection are all valid rules; an undeclared rule is not.

### L-TOMBSTONE · Removal cannot resurrect

Removal is represented long enough to prevent re-ingest from healing the item back.
Garbage collection of a tombstone has an explicit safety condition — for example, a
guarantee that no peer can replay the removed item again.

### L-TRUTH · External truth is not amended locally

An external authority such as the chain is not overwritten by a local cache. Mirrors
of external state carry their provenance (node, shard, block, contract) and distinguish
confirmed values from optimistic values. Local metadata alongside an external record
is labelled as local metadata.

### L-MIRROR · One source for each definition

A definition has one source. Other copies are generated from it, imported from it, or
explicitly registered as checked ports with a parity test. A hand-copied implementation
that is not registered as a port is a gap.

## Processes and asynchronous work clauses (P)

### P-JOB · Jobs are owned cells

Asynchronous work is an owned job cell with declared states, inputs, cancellation
behaviour, and a terminal outcome. Completion, failure, and cancellation all arrive as
transitions of that cell; callbacks from a worker, socket, or fetch are not state.

### P-EPOCH · Results commit against their epoch

A result commits only against the scope version it was computed for. Obsolete results
— after a room switch, hand reset, identity change, or newer request — are recorded as
discarded, not applied. Re-asserting a scope after every `await` is not a substitute
for an epoch check.

### P-COMMIT · Sending is not committing

An optimistic entry is identified separately from the authoritative value. It is
reconciled when the acknowledged change arrives or withdrawn on explicit failure.
Queuing a message for sending never mutates the authoritative replica.

### P-CANCEL · Cancellation is state

Cancellation changes the job state. A late result from a cancelled job remains inert
and cannot commit. Cancellation is observable by the UI as a terminal outcome.

### P-SERIAL · Order-sensitive operations serialize

Operations whose order matters — especially signing and nonce allocation — share one
serialized owner. The owner guarantees monotonic sequence and that reservations are
not reused concurrently. Multiple independent counters for one authority are a gap.

### P-RESUME · Resume by durable identity

Reconnection restores through durable identifiers and replayable operations, never
through object identity. Redelivery is harmless: either the operation is idempotent or
its identity prevents a second apply. A disconnect must not silently lose accepted
user intent.

### P-ORDER · Order is explicit

Order comes from sequence, causal, or authority metadata, not message arrival time.
Bounded buffers declare their capacity and what is discarded on overflow. Dropping an
item is a declared policy, not a memory side effect.

### P-FAIL · Failures are visible state

Failed user intent remains visible and retryable where retry is safe. Failure is a
renderable state, not an empty result, a dropped card, or a silent success.

## Presentation and interaction clauses (U)

### U-SCOPE · Handlers and renders receive their scope

Handlers and renderers receive their scope explicitly. Switching rooms changes which
snapshot is displayed, not which global aliases point where. A background peer's event
cannot paint the foreground room.

### U-SNAPSHOT · One render, one snapshot

One render uses one snapshot. It does not combine fields read at different times into
a state that never existed. A list, its counts, and its detail card drawn together are
consistent with one snapshot.

### U-LOCAL · Local cells are declared

Ephemeral fields — drafts, open panels, composition state, selection — belong to a
view instance and have explicit reset and preservation rules. They are declared, not
ambient module state shared across rooms or tabs.

### U-COMPOSE · Composition survives unrelated updates

Input composition and focus survive unrelated updates. Committing an edit is an
explicit action; a background sync or repaint does not discard half-typed input.

### U-OPTIMISTIC · Pending is projection, not mutation

Pending presentation comes from job and commit state. It does not mutate the domain
replica. The UI shows an optimistic value because the job cell says one is pending, not
because the domain store already contains it.

### U-ROUTE · Navigation is serializable scope

Navigation and selection are serializable scope with stated restoration rules. Reload
and back/forward navigation restore the same room, tab, and selection observably.

### U-ERROR · Rejections paint no partial change

Rejected transitions paint no partial domain change. Failure is itself renderable
state attached to the attempted action, not a half-updated panel.

## Component boundary clauses (C)

### C-IDENT · Session identity establishes the author

Authenticated session identity establishes the author of an envelope. Identity claims
carried in a payload are advisory. A verified dyncap anchor, not a `from` field alone,
is the basis for authorship checks such as retraction and member administration.

### C-WIRE · Wire messages are versioned envelopes

Messages are versioned envelopes. Unknown fields and unknown versions have defined
handling — ignored, refused with a reason, or preserved — declared at the boundary.
Decoding occurs once at the boundary; interior code consumes typed values.

### C-SIGN · One authority per signing material

One authority controls each signing key and its sequence/nonce allocation. Allocation is
durable or explicitly refused before anything is released; an unresolved nonce is
reconciled before reuse. Secrets do not enter snapshots, logs, or ordinary preference
stores and are available only to the signing boundary.

### C-RELAY · Signaling owns only delivery sessions

The signaling server owns delivery sessions and their short-lived queues. Restart may
forget rooms and queued messages; that loss must not destroy client-owned intent. The
relay remains untrusted and cannot read sealed envelopes.

### C-DAEMON · Daemon memory owns durable room facts

Daemon memory owns the durable room facts it persists (lemmas, currencies, series,
groups, dyncap chains, retractions, transcript) and validates ingest before commit.
Derived standing, tallies, and display values are rebuildable from those facts.

### C-MEMORY · One commit story for durable memory

Transcript, indexes, and dedupe records have one commit story. A dedupe record that
prevents replay survives restart, or the affected operation is idempotent without it.
An append-only log and the materialized index cannot silently disagree about what was
committed.

### C-CHAIN · Chain state comes from chain observations

Chain state comes from confirmed chain observations. Local group metadata (recorded
URIs, locker names, preferred nodes) and deploy configuration do not amend chain state;
they are local annotations with their own provenance.

### C-CURSOR · Cursors are resumable caches

Read cursors are resumable caches. Advancing over a gap is forbidden; replay from a
cursor is idempotent. A cursor book declares its key (node, shard, contract, channel) so
a cursor cannot be applied to another chain identity.

### C-STORAGE · Browser stores are declared

Each browser store has a declared role and key owner (localStorage, sessionStorage,
IndexedDB, OPFS, Cache). Fields whose invariant spans several keys share one record or
transaction. Concurrent browser tabs are governed by a lease or a stated conflict rule.

### C-MIRROR · Shared ports are registered

Every shared protocol port between browser, daemon, and CLI is registered with its
canonical module and parity evidence. Registration establishes review obligations, not
equivalence. Unregistered copies are gaps under `L-MIRROR`.

### C-COMPAT · Mixed versions are defined

Mixed-version operation and upgrade behaviour are stated for each replicated or
persisted format: how an older peer treats a newer field, how a newer reader migrates
an older record, and whether an unknown version is refused or preserved.

## Traceability clauses (T)

### T-ID · Clause ids are stable

Clause ids are unique and never reused. A retired id remains recorded in the registry
so it cannot be silently reassigned.

### T-BIDIR · Document and registry agree

The set of `### ID · Title` headings in this document and the set of clauses in
`packages/browser/spec/clauses.ts` correspond exactly, in both directions, with matching
titles.

### T-LOCATE · Evidence locators resolve

Every file path and literal anchor in evidence resolves: the file exists and the
literal occurs exactly once in it. A locator that matches nothing, or matches
ambiguously, is an audit failure.

### T-EVIDENCE · Assert only the strength evidence supports

Conformance is asserted only at the strength the evidence supports. A test or
inspection records examples or partial coverage. `met` requires a passing registered
check whose declared predicate covers the whole clause, or a machine-checked proof in
CI. Reviewers' coverage declarations are attestations, not proofs.

### T-GAP · Violations are recorded

A known violation has a gap record linked to the affected clauses, with a locator and
its consequence. Accepted risk remains nonconformance; "accepted for now" does not
change a verdict. Silence is never evidence of violation, and a violation is never
inferred from a missing test.

### T-CHECK · Checks state their finite predicate

Each mechanical check states the finite predicate it decides, its scope, and its
exemptions. Exemptions name a reason, an owner, and the affected paths; there are no
blanket directory exemptions. A scanner that silently matches nothing is a failure.

### T-BASELINE · Baselines suppress, never excuse

A baseline suppresses reporting of existing findings only. It never changes a verdict,
and it fails when an entry is stale (fixed but not removed from the baseline). Reports
say "known findings suppressed", never "conforming".

### T-LIMITS · Passing checks establish only their predicate

Passing checks do not establish untested semantic properties. Human coverage
declarations are attestations, not proofs. The specification says what is not claimed
as plainly as what is.

### T-CI · Traceability is enforced in continuous integration

Traceability and honesty audits fail the build. Conformance scanners fail on new
findings against the reviewed baseline. The spec job runs alongside the existing Rust,
WASM/browser, and documentation checks.

## Conformance and gaps

Clause statements are target. Their conformance records live separately in
`packages/browser/spec/conformance.ts` with one of four verdicts:

| Verdict | Meaning | Evidence required |
|---|---|---|
| `unverified` | No conformance claim; the default for every clause | — |
| `partial` | Some marked part holds or is checked, not the whole clause | Locators and a note |
| `violated` | An observed counterexample exists | An open gap record linked to the clause |
| `met` | The whole clause is established | A passing whole-clause check or proof, no open gap |

Evidence kinds are `check`, `test`, `inspection`, and `proof`. A gap record in
`gaps.ts` carries the affected clause ids, a description of the observed violation,
its consequence, and a locator into the code showing it. Closing a gap requires
replacement evidence — a check, a test, or an inspection covering the change — recorded
in its resolution field.

The baseline in `packages/browser/spec/baseline.json` holds reviewed findings of the
decidable checks (purity, storage keys, mirrors, state manifest, alias ban in
migrated areas). The audit fails on any new finding and on any stale baseline entry,
and always reports known findings as suppressed rather than resolved. The
state-management test suite (`packages/browser/test/state/`) holds the executable
conformance scenarios; the manifest (`packages/browser/spec/manifest.ts`) declares
each migrated owner, record and UI surface with locators to its projection and
scenarios.

## What this does not claim

- **No wholesale conformance claim from a partial migration.** The state kernel,
  record/job/scope/wire/view primitives, the poll domain, notes ledger, versioned
  room-collection records, signing authority, chain observations, durable
  browser/Node outboxes, commit-log room memory, mirror parity vectors, and UI
  surface projections are implemented and tested
  (`packages/browser/src/state/`, `packages/browser/src/ui/`,
  `packages/browser/test/state/`), with their declarations in
  `packages/browser/spec/manifest.ts`. Remaining app handlers and renderers,
  per-browser preference writers, the CLI nonce ledger, and module-level room
  aliases remain at the gap records above, and those gaps are still observed
  violations.
- **No general linearizability or durability guarantee for browser storage.**
  localStorage, IndexedDB, and OPFS can be cleared or refused by the browser; clauses
  ask that invariants and loss modes be stated, not that storage become reliable.
- **No framework or widget manifest.** Imperative DOM rendering is allowed. There is no
  per-widget control manifest, no `data-control-id` requirement, and no JSX wiring
  analysis.
- **No exhaustive gap census.** Recorded gaps are concrete, locator-backed examples of
  violations; their absence does not prove conformance.
- **No automatic verdict promotion.** A check passing does not rewrite a clause's
  conformance record; that change is a reviewed edit.
- **No formal proofs required.** A machine-checked proof is permitted as future
  evidence but not required for any clause today.
- **No claim from passing checks beyond their declared finite predicates.** In
  particular, a purity scan proves syntactic exclusions, not semantic purity.

## Applying this specification

- **Add a clause:** add a `### ID · Title` section here (normative target prose), add
  the matching entry in `packages/browser/spec/clauses.ts`, add a
  `conformance.ts` record defaulting to `unverified`, and run
  `pnpm --filter @quantum-os/browser spec`.
- **Record a gap:** add a gap record in `packages/browser/spec/gaps.ts` with a locator
  and consequence, link its clauses, and set those clauses to `violated` if they are
  not already. Never infer a violation without a locator.
- **Add a check:** describe its finite predicate, scope, and exemptions in
  `packages/browser/spec/checks.ts`, add fixture self-tests to `spec/audit.mjs`, and
  baseline existing findings in `baseline.json`. Only a whole-clause check may support
  `met`.
- **Close a gap:** change the code, add evidence (test/check/inspection), update the
  gap's resolution and the clause's conformance record. Remove stale baseline entries
  in the same change.

## References

- A. Church, *The Calculi of Lambda-Conversion*, 1941 — pure transitions over values.
- R. Milner, J. Parrow, D. Walker, "A Calculus of Mobile Processes", 1992 — concurrent
  processes, fresh names, message guards.
- L. Lamport, "Time, Clocks, and the Ordering of Events in a Distributed System", 1978 —
  order from metadata rather than arrival.
- [docs/architecture.md](architecture.md) — system map and contracts.
- [docs/qos-process.md](qos-process.md) · [docs/rholang.md](rholang.md) ·
  [docs/connection.md](connection.md) · [scripts/qos-cli/README.md](../scripts/qos-cli/README.md)
