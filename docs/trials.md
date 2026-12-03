# Trials: testing collective intelligence in a room

> Part of [QuantumOS](../README.md). See also [Group Decisions](../Group_Decisions.md),
> [Governance](../Governance.md), [Collective Optimization](../Collective_Optimization.md)
> and [The EIES legacy](../EIES_Legacy.md).

**This page is a research plan, not a result.** It says what we think is true about collective
intelligence, what a room can and cannot test, which use cases a trial can carry, and how to take
part. Nothing here is evidence yet. No trial has produced a result we would act on.

## The split: what is proved, and what is being tested

The [Quantum Logical Framework](https://github.com/rhovision-org/quantum-logical-framework) proves
results about *models*. A room is not a model. Every sentence below that reads like a claim about
people is a conjecture about people, and the theorem it leans on is only about a finite
construction.

| | QLF | a QuantumOS trial |
|---|---|---|
| Object | a finite model | people and agents in a room |
| Claim status | proved, in the stated model | conjecture |
| When it fails | the proof is wrong | the reading is wrong for that setting |
| Who decides | Lean | the pre-registered kill condition |

That separation is the whole point of running trials instead of asserting. It also means a failed
trial costs us a *reading*, not a theorem: the theorems stand either way, because they never claimed
anything about rooms in the first place.

## What the theory actually says

Five results carry the research programme. Each is proved, no axioms, in
[`QLF_SocialPrinciples`](https://github.com/rhovision-org/quantum-logical-framework/blob/main/lean/QLF_SocialPrinciples.lean);
the prose is [`Social_Principles.md`](https://github.com/rhovision-org/quantum-logical-framework/blob/main/Social_Principles.md)
and [`Cooperative_Intelligence.md`](https://github.com/rhovision-org/quantum-logical-framework/blob/main/Cooperative_Intelligence.md).

- **C34 — requisite variety.** A collective closes every disturbance from its pooled repertoires only
  if it holds as many distinct responses as there are disturbance ledgers. Clones add no variety
  (`clones_add_no_variety`): a second member with an identical repertoire buys nothing.
- **C37 — replication adds no information.** Extending a record with a copy or a summary of itself
  leaves its predictive uncertainty where it was. Independence has to be earned, not assumed.
- **C38 — synthesis exceeds selection.** Some obligations are closed by a *composition* of
  contributions that no single contribution can close. This changes the aggregation problem Arrow
  considered without contradicting him.
- **C39 — voluntary collective intelligence.** Collective intelligence is free, independent minds
  voluntarily synthesizing diverse perspectives, never enforced uniformity. Anchored ideation adds
  no information; forks preserve dissent; scoped, revocable delegation never does worse than a single
  delegate.
- **CC0/CC3 — consensus is not evidence, provenance is conserved.** Unanimity with no observation
  among its sources cannot discriminate the world, and a unanimous false consensus stays possible at
  every size.

Together these say something testable: **a group gets more from difference than from agreement, and
more from composition than from voting.** That is the claim the trials exist to attack.

## Four claims a trial can falsify

The first row is already pre-registered in
[`Social_Principles.md`](https://github.com/rhovision-org/quantum-logical-framework/blob/main/Social_Principles.md#the-experiment)
and is the primary trial. The rest are proposals whose metrics must be frozen in their own commit
before anyone looks at data.

| Claim | What is measured | Kill condition |
|---|---|---|
| **Blind ideation improves collective intelligence** (C39) | the number of distinct, independently sourced contributions the room's final closure uses, counted by provenance; secondarily, the fraction of rooms that close on a checkable answer | if blind does not exceed anchored beyond the spread between rooms *within* each arm, the reading is rejected for that setting |
| **Identical repertoires add nothing** (C34) | distinct pooled responses against the disturbance ledgers a room faces | a room of clones closing a disturbance no single member closes |
| **Composition closes what voting cannot** (C38) | obligations closed by a combination of contributions where no single one suffices | no such case in the sample |
| **Voluntary exit does not hollow out a room** (social resilience) | needs closed and obligations closed locally rather than escalated, after a member leaves with their record intact versus removed | no difference in either direction |

Note what the third row is *not*: a claim that composition always beats voting. C38 says synthesis
exceeds selection for some obligations; it does not say which ones, or that synthesis is available
for a given set of contributions.

## Use cases a trial can carry

A use case is only worth a trial if it can produce a measurement. These can.

| Use case | What the room does | What a trial can show | What it cannot show |
|---|---|---|---|
| **Decision with a checkable answer** | estimate, poll, then probe for consensus on a question with a right answer (a Fermi estimate, a forecast, a quantity to compute) | whether the group converges on truth, and how much the convergence owes to independence | anything about open questions, where "closed on it" is undefined |
| **Prioritization and scheduling** | anneal over candidates with `/facil optimize`, score trust-weighted, settle on a closure | that a room reaches a defensible ordering, and the cost of getting there | optimality — this is a metaheuristic, not a solver |
| **Contested deliberation** | `/consent` with a fixed objection window; objections, withdrawals and abstentions stay in the record | whether preserved dissent changes the outcome, and whether a reasoned objection is ever *answered* | whether the group was right |
| **Idea generation** | `/ideate open`, `/ideate commit`, `/ideate reveal`, then `/ideate poll` | the C39 comparison directly, on the substrate built to test it | independence itself — a sealed round removes anchoring, not shared bias |
| **Onboarding a group to a shared tool** | a [collaborative learning](../CollaborativeLearningCaseStudy.md) session where every peer runs the same commands against their own kernel | where groups actually get blocked, and whether the block is the person or the design | whether the tool is *good*, only whether it is learnable |
| **Multi-stakeholder governance** | the [RhoGov pilot kit](../scripts/rhogov-pilot-kit/README.md), a two-week bounded decision with frozen measurement | whether a group can hold a commitment for two weeks under a cap | anything about organizations at scale from a single cohort |
| **Agents in the room** | a facilitator, scribe or skeptic with a human-sponsored, revocable grant | whether an agent changes who participates, and whether anyone can revoke it mid-flight | whether the agent is trustworthy in general |
| **Analogical listening** | a listener that extends a partial mapping instead of averaging (the 2 × 2 × 2 factorial now in preparation) | whether a listener closes a relation a vote cannot | semantic truth — the proof is about the mapping, not the meaning |
| **Knowledge work with dissent** | wiki pages that can be forked under an author's own name | whether dissent survives a ratified decision | whether the dissent was correct |

## How one trial runs

Borrowed from the [pilot kit](../scripts/rhogov-pilot-kit/README.md), which already encodes these
as a measurement contract. The parts that matter generally:

1. **Pre-register before you look.** Freeze the question, the arms, the metric and the kill condition
   in a commit or a file. Data read before preregistration is not a trial.
2. **Fix the window in advance.** 14 days for a governance pilot; a single session for an ideation
   comparison. Issue creation does not start the window — agreement does.
3. **Measure the first attempt.** Record retries, but a later success never replaces the first
   attempt. Assistance disqualifies a qualifying success.
4. **Self-report is not verification.** Evidence has to be receipt-checked or observed by someone
   else. Disputed or unavailable evidence stays unresolved, and unresolved is not failure.
5. **Three distinct people on the same step is a design finding.** It triggers an advisory review;
   one person's repeated attempts count once.
6. **Count team hours**, including recruitment, preparation and review. Hitting the cap pauses the
   pilot for a human decision rather than quietly extending it.
7. **Amend by appending.** A change adds a linked version; the original targets stay fixed for that
   pilot. A different cohort or target is a different pilot.

## Data, consent and privacy

Rooms are local-first, and browsers keep their own records:

- **Storage is not encrypted.** Use pseudonyms. Do not enter wallet secrets or identifying details
  about participants.
- **Agree who may see raw observations** before the session, not after.
- **Export and hand over a JSON backup** when moving records between browsers or to a reviewer.
  Hosted and offline copies are separate.
- A participant can leave, and leaving withdraws no governance delegation automatically — that takes
  its own command.

## Where the code stands

The substrate these trials need is in review, not in `work`. This page is submitted as a draft and
is meant to land **after** the pieces it summarizes.

| Capability | Command | Pull request |
|---|---|---|
| Charter: voluntary collective intelligence | surfaces under `/facil chair` | #374 |
| Sealed ideation (the C39 arm) | `/ideate open\|commit\|reveal\|poll\|status` | #375 |
| Voluntary, revocable membership and self-exit | `/gov member`, `/room leave` | #381 |
| Human-sponsored grants for privileged agent actions | owner-bound grant/revoke | #382 |
| Consent decisions with reasoned objections | `/consent` | #383 |
| Signed deliberation evidence and scoped trust views | provenance on room records | #384 |
| Pareto efficiency rules | — | #404 |
| Listener controller, 2 × 2 × 2 factorial | — | #322, #394 |
| Cooperative closure: provenance, certificates, listener | — | #356 |

Until those land, the honest description of a trial run today is *a rehearsal*: the mechanics work,
the measurement does not yet have its substrate.

## How to participate

**Join #trials on Discord: https://discord.gg/eD25hUUabX**

You do not need to be a developer, and you do not need to agree with the framework. A trial needs
people who will disagree competently.

| Role | What you do | Time |
|---|---|---|
| **Participant** | join a room, answer the question, commit before reading others | one session |
| **Facilitator** | open the round, hold the window, keep the kill condition in view | one session, plus prep |
| **Scribe** | record the arm, the metric, the anomalies and the team hours | the session |
| **Skeptic** | argue that the result is an artifact — anchoring, self-selection, one loud person | the session |
| **Reviewer** | check the evidence against the preregistration after the fact | an hour, later |
| **Builder** | fix what the trial exposes; the [Contributing](#contributing-what-is-actually-useful) list is real | open-ended |

**What to bring:** a question with a checkable answer, or a real decision you actually have to make;
three or more people; about 90 minutes; and a willingness to be recorded under a pseudonym.

**First session, concretely:**

1. Open a room: <https://rhovision-org.github.io/quantum-os/> — no account, the link is the room.
2. Share the link. Confirm everyone appears in **Peers**.
3. `/ideate open <your question>` to start a sealed round.
4. Everyone `/ideate commit` before anyone `/ideate reveal`. This ordering is the experiment.
5. `/ideate poll` to decide among the revealed ideas, then `/lemma` the outcome and `/persist` it.
6. Export, and file what happened.

**Report it** as an issue with: the question, the arm, the metric as frozen, the raw export, what
surprised you, and what the kill condition says. A trial that kills its own hypothesis is a
successful trial and we will say so in the issue.

**Contribute theory:** the doc mismatches are as valuable as the proofs. If a page in QLF
overstates what the Lean actually shows, that is a bug — the
[contributing list](https://github.com/rhovision-org/quantum-logical-framework#contributing) is
exactly that request.

## What this page will not do

- It will not claim results. There are none yet.
- It will not turn a norm into a theorem. Exit, forking and no-compelled-labor are **commitments** of
  the charter, not consequences of ZFA.
- It will not claim that blindness equals independence. Sealing a round removes anchoring; shared
  priors survive it.
- It will not model trust. Trust calibration and Sybil resistance are not in the theory yet, and a
  room's trust weights are a design choice, not a result.

## See also

[Cooperative_Intelligence.md](https://github.com/rhovision-org/quantum-logical-framework/blob/main/Cooperative_Intelligence.md) ·
[Social_Principles.md](https://github.com/rhovision-org/quantum-logical-framework/blob/main/Social_Principles.md) ·
[Requisite_Variety.md](https://github.com/rhovision-org/quantum-logical-framework/blob/main/Requisite_Variety.md) ·
[QLF_as_Intelligence.md](https://github.com/rhovision-org/quantum-logical-framework/blob/main/QLF_as_Intelligence.md) ·
[EIES legacy](../EIES_Legacy.md) ·
[Group Decisions](../Group_Decisions.md) ·
[Governance](../Governance.md) ·
[Collective Optimization](../Collective_Optimization.md) ·
[Room Best Practices](../Room_Best_Practices.md) ·
[Live Testing](../Live_Testing.md) ·
[sealed ideation](sealed-ideation.md) ·
[success frameworks](success-frameworks.md) ·
[commands](commands.md)
