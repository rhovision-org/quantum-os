# Factorial experiments for cooperative intelligence

**Status:** proposed research protocol. Tracking thread:
[#390](https://github.com/rhovision-org/quantum-os/issues/390).

This extends the experimental tradition of Starr Roxanne Hiltz and EIES into QuantumOS:
use factorial designs so that each observation contributes to several main effects and
interactions, instead of testing one feature at a time.

The exact 2 × 2 × 2 EIES study recalled in the proposal has not been independently
identified. The factors below are **proposed research priorities**, not established
findings.

## Why factorial designs

A 2 × 2 × 2 design has three factors with two levels each. Eight conditions estimate
seven effects:

- main effects: A, B, C
- pairwise interactions: AB, AC, BC
- joint interaction: ABC

Each factor is tested across all four combinations of the other two. Interactions may be
more important than individual effects: a mechanism can contribute little alone but
substantially improve outcomes in combination with another.

## Initial experiment

Replace the five-arm sequence in [#322](https://github.com/rhovision-org/quantum-os/pull/322)
with three independently configurable factors:

| Factor | Level 0 | Level 1 |
|---|---|---|
| **A — Memory** | Conventional RAG | Listener-triggered recollection |
| **B — Possibilities** | Single candidate | Multiple distance-scheduled candidates |
| **C — Closure** | Model-selected answer | Verifier-gated commitment |

| Experiment | A | B | C |
|---|---|---|---|
| 1 | No | No | No |
| 2 | Yes | No | No |
| 3 | No | Yes | No |
| 4 | Yes | Yes | No |
| 5 | No | No | Yes |
| 6 | Yes | No | Yes |
| 7 | No | Yes | Yes |
| 8 | Yes | Yes | Yes |

Four conditions correspond to existing arms B–E in #322; four configurations remain to
complete the design. Retain the direct model without retrieval as a ninth external
baseline.

### Questions

| Interaction | Question |
|---|---|
| A × B | Does listener-triggered memory become more valuable when multiple possibilities remain open? |
| A × C | Does relevant recollection improve the probability of valid closure? |
| B × C | Does maintaining multiple possibilities improve verified outcomes, or merely consume resources? |
| A × B × C | Does the complete QLF-inspired mechanism exceed its components and pairwise interactions? |

Match model/version, task set, prompts, memory corpus, verifier, retry allowance, token and
call budget, seeds and randomisation across conditions. An independent evaluator scores
every condition, including those without an internal gate.

## Outcomes

Report two distinct quantities:

- **Verified accuracy** — verified correct tasks / tasks.
- **Resource efficiency** — verified correct tasks / tokens or calls, and cost per
  verified result.

A threshold such as “+5 percentage points” must be stated in percentage points of verified
accuracy or as a standardised effect size with a paired 95% confidence interval. It cannot
be a threshold on a ratio whose denominator changes by condition.

Also measure:

- improvement over the best individual
- novel valid synthesis
- diversity of contributions
- false-consensus rate
- discrepancies resolved
- human effort
- commitments fulfilled
- learning across sessions
- recovery rate

## Human and mixed-agent study

| Factor | Level 0 | Level 1 |
|---|---|---|
| **D — Group size** | Two participants | Four participants |
| **E — Ideation** | Immediately visible | Independent sealed contributions (#369) |
| **F — Facilitation** | Procedural guidance | Active synthesis by AI (#132) |

Participants independently attempt each problem before cooperating. Apply the EIES
collective-intelligence criterion:

```text
G = Q_group − max_i Q_i
```

A positive `G` means the group exceeded its best individual member. Also measure gain
relative to total human and computational effort.

## Reuse observations and interactions

For six candidate factors, do not require a full 2^6 = 64-condition study. Study
strategically selected triples with shared control conditions:

| Study | Factor 1 | Factor 2 | Factor 3 |
|---|---|---|---|
| Intelligence | Listener memory | Multiple candidates | Closure |
| Social dynamics | Group size | Sealed ideation | AI synthesis |
| Cooperative synthesis | Sealed ideation | AI synthesis | Listener memory |
| Truth discovery | AI synthesis | Closure | Reasoned objections |
| Collective memory | Listener memory | Provenance | Feedback |
| Agency | Listener memory | AI synthesis | Outcome feedback |

Overlapping studies ABC and ABD can share four conditions where C and D are both disabled,
reducing 16 conditions to 12 distinct conditions. This does not reveal every interaction —
C × D remains untested — but later experiments can target relationships suggested by
earlier results. Fractional factorial designs can add efficiency when some effects may be
statistically confounded.

## Rigour

- Preregister primary outcomes, hypotheses, task sets and evaluation criteria.
- Randomise and counterbalance treatment assignment.
- Replicate conditions and account for repeated participants and tasks.
- Report confidence intervals, effect sizes and negative results.
- Distinguish exploratory correlations from confirmatory causal estimates.
- Freeze the item bank and per-task verifiers before collecting scores.
- Retain negative results and let them change development priorities.
- Distinguish genuine novel synthesis from selection among existing individual solutions.

## Native infrastructure

Experiments should run in QuantumOS itself, not a separate application:

```text
protocol: factors, hypotheses, tasks and outcomes
        ↓
human, AI and mixed human–AI rooms
        ↓
canonical event journal (#317)
        ↓
factorial analysis: main effects, interactions, uncertainty
        ↓
improved cooperative practices and the next experiment
```

Participants must consent to data collection. Private room activity remains private.
Security, voluntary participation and the ability to exit remain invariant across all
experimental conditions.

## Acceptance criteria

1. All eight initial factorial conditions are executable.
2. The three main effects, three pairwise interactions and three-way interaction can be
   independently estimated with uncertainty.
3. Results are reproducible from recorded protocols and evidence.
4. Negative results are retained and inform development priorities.
5. Human and mixed-agent experiments use the same general infrastructure.
6. Participation is voluntary and never weakens security or privacy guarantees.
7. The framework supports sequential discovery without exhaustive testing of every
   combination.
8. Verified accuracy and resource efficiency are reported separately.

## Related

- [#390 — factorial experimental framework](https://github.com/rhovision-org/quantum-os/issues/390)
- [#388 — approved cooperative intelligence direction](https://github.com/rhovision-org/quantum-os/issues/388)
- [#322 — listener controller](https://github.com/rhovision-org/quantum-os/pull/322)
- [#386 — Accomplish Together](https://github.com/rhovision-org/quantum-os/issues/386)
- [#387 — security and recovery release gates](https://github.com/rhovision-org/quantum-os/issues/387)
- [#132 — agents that do the work](https://github.com/rhovision-org/quantum-os/issues/132)
- [#369 — sealed ideation](https://github.com/rhovision-org/quantum-os/issues/369)
- [#372 — reasoned objections](https://github.com/rhovision-org/quantum-os/issues/372)
- [#358 — Federated Wiki](https://github.com/rhovision-org/quantum-os/issues/358)
- [#356 / #384 — provenance](https://github.com/rhovision-org/quantum-os/pull/356)
- [#317 — canonical journal](https://github.com/rhovision-org/quantum-os/issues/317)
- [#363 — ease of participation](https://github.com/rhovision-org/quantum-os/pull/363)
- [docs/cooperative-intelligence.md](cooperative-intelligence.md)
