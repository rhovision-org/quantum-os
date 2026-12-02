# Cooperative intelligence direction

**Status:** approved strategic direction. Implementation changes are coming soon.

Approved by Jim Whitescarver on 2026-12-02. The approval record and coordination thread is
[#388](https://github.com/rhovision-org/quantum-os/issues/388). This page records the
direction and priorities; it is **not** a claim that every mechanism is implemented, and
it is **not** a code-review approval for any PR.

## Purpose

QuantumOS is not merely a collaboration platform, chat application, governance system or
distributed operating system. Those are instruments. Its distinguishing purpose is to let
people and machines **synthesize solutions collectively that none of the participants
could necessarily produce independently**.

Five objectives govern prioritization:

1. **Ease of participation** — people express intentions, needs and ideas in ordinary language.
2. **Cooperative synthesis** — different perspectives generate new possibilities rather than only selecting among existing proposals.
3. **Agency** — humans and robots can undertake and fulfill commitments.
4. **Trustworthy closure** — results are validated against evidence, with provenance, objections and consequences preserved.
5. **Resilience** — the system preserves integrity and recovers without dependence on privileged administrators.

These objectives determine priority independently of the order in which PRs can
conveniently be merged.

## Priorities

| Item | Priority | Rationale |
|---|---|---|
| [#285](https://github.com/rhovision-org/quantum-os/issues/285) Recovery and observability | **Critical** | Recovery from unexpected failures is fundamental. |
| [#103](https://github.com/rhovision-org/quantum-os/issues/103) / [#107](https://github.com/rhovision-org/quantum-os/issues/107) Group authority and revocation | **Critical** | Authority must remain accountable and revocable. |
| [#375](https://github.com/rhovision-org/quantum-os/pull/375) / [#381](https://github.com/rhovision-org/quantum-os/pull/381) Signed records, membership and security | **Critical** | Preserve the hash-based core security architecture while making membership voluntary and revocable. |
| [#387](https://github.com/rhovision-org/quantum-os/issues/387) Security and recovery release gates | **Critical** | Green CI is not evidence of security, recoverability or distributed correctness. |
| [#132](https://github.com/rhovision-org/quantum-os/issues/132) Agents that do the work | **Highest** | Turns collaboration into productive collective agency. |
| [#322](https://github.com/rhovision-org/quantum-os/pull/322) Listener controller | **Highest** | Tests whether QLF principles measurably improve intelligence. |
| [#104](https://github.com/rhovision-org/quantum-os/issues/104) Unified inbox | **Highest** | Common communication substrate for humans, groups and robots. |
| [#386](https://github.com/rhovision-org/quantum-os/issues/386) Accomplish Together | **Highest** | The central need → offer → synthesis → commitment → fulfillment lifecycle. |
| [#390](https://github.com/rhovision-org/quantum-os/issues/390) Factorial experimental framework | **Highest** | Makes interactions and causal mechanisms measurable rather than assumed. |
| [#358](https://github.com/rhovision-org/quantum-os/issues/358) Federated Wiki | **High** | Plurality, synthesis and collective memory. |
| [#298](https://github.com/rhovision-org/quantum-os/pull/298) Rholo integration | **High** | Reproducible decentralized application demonstrations. |
| [#328](https://github.com/rhovision-org/quantum-os/pull/328)–[#336](https://github.com/rhovision-org/quantum-os/pull/336) Kernel stack | **High** | Reliable distributed agency infrastructure. |
| [#363](https://github.com/rhovision-org/quantum-os/pull/363) Experience tiers | **High** | Lower the barrier to participation. |
| [#369](https://github.com/rhovision-org/quantum-os/issues/369) Sealed ideation | **High** | Prevent premature convergence. |
| [#372](https://github.com/rhovision-org/quantum-os/issues/372) Reasoned objections | **High** | Adaptive rather than imposed agreement. |
| [#371](https://github.com/rhovision-org/quantum-os/issues/371) Voluntary membership | **High** | Preserve individual agency. |
| [#316](https://github.com/rhovision-org/quantum-os/issues/316) Quantum hardware backend | **Low** | Not currently necessary to demonstrate cooperative intelligence. |

#322 and #285 must not be treated as low. #322 is the central experiment. Its initial
five-arm sequence is only a starting point; the approved methodology is the 2 × 2 × 2
factorial plus external baseline in
[#390](https://github.com/rhovision-org/quantum-os/issues/390) and
[factorial-experiments.md](factorial-experiments.md), which can estimate main effects and
interactions. #285 is a prerequisite for dependable collective intelligence.

## Active inference is the organizing principle

Voting, consent, sealed ideation and wiki forks are **instruments inside an active
inference cycle**, not the cycle itself.

```text
intention → listeners discover relevant evidence
          → humans/agents generate possibilities
          → complementary contributions are synthesized
          → discrepancies and objections are exposed
          → candidates are tested and revised
          → voluntary commitments are made
          → actions are fulfilled
          → outcomes and provenance enter collective memory
```

Agreement is not necessarily closure. Disagreement is not necessarily failure. An
unresolved discrepancy may be the information needed for a higher-order synthesis.
Consensus must be distinguished from truth, commitments from fulfillment, and
collective intelligence from collective delusion.

## Accomplish Together

The guiding example: *“I need transportation to my doctor’s appointment on Thursday.”*

QuantumOS should recognize the intention, discover relevant people or agents, solicit
offers, synthesize a plan, obtain voluntary commitments, track fulfillment and retain the
outcome — without requiring the participant to understand rooms, capabilities, slash
commands, polling, lemmas, governance or Rholang.

The lifecycle is:

1. **Need** — an intention is expressed (inbox #104, mentions #341).
2. **Offer** — people or agents contribute possibilities (agents #132, sealed ideation #369).
3. **Synthesis** — complementary contributions form a plan.
4. **Commitment** — participants voluntarily undertake actions.
5. **Fulfillment** — actions are performed.
6. **Acknowledgment** — results are confirmed or challenged.
7. **Collective memory** — experience informs future cooperation.

This lifecycle supports software development, science, mutual assistance, organizational
governance, commerce and collaborative writing. It directly supports the Sweetwater
Helping Network experiment.

## Governance decisions

- **Membership:** distinguish invitation, membership and active commitment. Joining is
  voluntary; self-exit is always possible.
- **Delegation:** withdraw active delegations on exit without erasing historical records
  or pretending outstanding commitments never existed.
- **Succession:** do not make an administrator’s continued presence a prerequisite for
  ordinary cooperation. Provide decentralized succession.
- **Agent chairing:** anyone may request facilitation; invoking a facilitator is not
  granting it authority.
- **Publishing:** attributed proposals and summaries are allowed by default; publishing
  on behalf of the group requires group authorization.
- **Faucet:** require an explicit, scoped, revocable capability.
- **Governance handoff:** transfer only explicitly delegated authority, preserving
  provenance and accountability.
- **Experience tiers:** one capability surface with progressive disclosure, not three
  separate applications.
- **Execution worker:** capability isolation, resource limits and recovery take
  precedence over expanding execution features.

Governing distinction: **freedom to propose; authority to commit.** Humans and robots may
contribute ideas, evidence, requests and proposals. Neither may bind another participant
or the group without authorization.

## Security architecture

The OS roadmap establishes dyncap attribution, not public-key signatures, as the kernel
invariant. Adding Ed25519 to core membership or decision mechanisms is an architectural
change, not an implementation detail.

Before such a change, #375 and #381 must demonstrate whether the required properties can
be obtained from existing capabilities, dyncap attribution, hash commitments and journal
replay. Hash commitments alone do not establish authorship; dyncap’s TOFU model is not
independently verifiable signatures. If the existing model cannot satisfy the
requirements, that limitation must be demonstrated rather than concealed.

The open threats in [SECURITY.md](../SECURITY.md) remain release-blocking concerns. See
[#387](https://github.com/rhovision-org/quantum-os/issues/387).

## Recovery is a release gate

Recovery must be demonstrated before accumulating substantially more features:

- browser crash
- agent crash
- signaling outage
- network partition
- missing or duplicate events
- corrupted local storage
- incompatible peer versions
- temporary Rholo unavailability

The core invariant is:

```text
Replay(J, P) = S
```

Given the same valid journal `J` and policy `P`, peers reconstruct the same logical state
`S`. Deterministic reconstruction is only half the problem: the journal and referenced
objects must remain available.

- The hash establishes object identity.
- The journal establishes machine history.
- Rholo and replicated caches establish object availability.

Recovery tests must restore an actual cooperative activity, not merely a process table.

## Closure is not a merged PR

Do not close issues simply because their PRs merge:

- **#341 Mentions** — humans and robots can receive and act on mentions according to their
  listeners and policies.
- **#278 Scheduler** — deterministic scheduling under concurrent events and recovery.
- **#279–#284 Kernel components** — each independently satisfies its acceptance criteria.
- **#285 Recovery** — fault-injection and restoration tests pass.
- **#286 Native boot** — browser and native runtimes demonstrate equivalent behavior.
- **#317 Journal** — independent peers reconstruct identical state from canonical history.
- **#276 OS umbrella** — intended integrated behavior, not merely component interfaces.

## One architecture

| Component | Responsibility |
|---|---|
| #104 Inbox | Addressing and delivery |
| #341 Mentions | Listener activation |
| #132 Agents | Generation, synthesis and action |
| #322 Listener controller | Relevance, candidate management and verification |
| #358 Federated Wiki | Persistent plurality and collective knowledge |
| #356 / #384 Provenance | Relationships between evidence, contributions and conclusions |
| #369 Sealed ideation | Protection against premature convergence |
| #372 Consent | Identifying unresolved objections |
| Kernel journal | Canonical event history |
| Rholo | Durable decentralized availability |

These are complementary aspects of one cooperative inference architecture, not separate
models of memory, agency, provenance and closure.

## Experimental program

Measure whether cooperative intelligence actually improves, rather than assuming it does.
The design is factorial, not a rank ordering of features: each observation contributes to
main effects and interactions. See
[factorial-experiments.md](factorial-experiments.md) and
[#390](https://github.com/rhovision-org/quantum-os/issues/390).

Initial 2 × 2 × 2 factors:

| Factor | Level 0 | Level 1 |
|---|---|---|
| A — Memory | Conventional RAG | Listener-triggered recollection |
| B — Possibilities | Single candidate | Multiple distance-scheduled candidates |
| C — Closure | Model-selected answer | Verifier-gated commitment |

Eight conditions estimate A, B, C, AB, AC, BC and ABC; the direct model without retrieval
is the external baseline. #322 currently implements a sequence of additions and must be
extended to the full factorial.

| Condition | Purpose |
|---|---|
| Individual human or AI | Baseline |
| Unstructured group collaboration | Ordinary collective performance |
| Structured deliberation | Benefit of facilitation |
| Independent ideation and synthesis | Resistance to anchoring |
| QLF-inspired listener and closure cycle | Additional contribution of active inference |
| Full cooperative agency | Verified real-world accomplishments |

Metrics: solution quality, unresolved discrepancies, false agreements, novel synthesis,
commitments fulfilled, human effort, recovery rate and computational cost.

The critical result is evidence that the cooperative system reliably produces valid
solutions its participants did not independently discover.

## Execution phases

1. **Establish integrity** — synchronize branches, land safe contributions, resolve
   security architecture, integrate the kernel stack. Recovery and mixed-version testing
   become release gates.
2. **Unify communication and agency** — #104, #132, mention-driven listeners, provider
   plugins, and a common model of requests, offers, capabilities and commitments.
3. **Implement cooperative inference** — #322, federated wiki, provenance, sealed ideation
   and reasoned objections as complementary mechanisms.
4. **Make cooperation effortless** — experience tiers and the natural-language Accomplish
   Together interface; demonstrate the complete lifecycle through the Sweetwater pilot.
5. **Demonstrate decentralized cooperation** — reproducible Rholo deployments, cross-room
   cooperation, durable shared knowledge and recovery without privileged intervention.

## Related

- [#388 — approval record and coordination thread](https://github.com/rhovision-org/quantum-os/issues/388)
- [#387 — security and recovery release gates](https://github.com/rhovision-org/quantum-os/issues/387)
- [#386 — Accomplish Together](https://github.com/rhovision-org/quantum-os/issues/386)
- [#366 — voluntary collective intelligence charter](https://github.com/rhovision-org/quantum-os/issues/366); the
  charter document lands with [#374](https://github.com/rhovision-org/quantum-os/pull/374)
- [SECURITY.md](../SECURITY.md)
- [docs/os-roadmap.md](os-roadmap.md)
