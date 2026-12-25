# Trials: testing collective intelligence in a room

> Part of [QuantumOS](../README.md). See also [Group Decisions](../Group_Decisions.md),
> [Governance](../Governance.md), [Collective Optimization](../Collective_Optimization.md)
> and [The EIES legacy](../EIES_Legacy.md).

> **Start here: the [trials gate (#420)](https://github.com/rhovision-org/quantum-os/issues/420).** Trials begin on the **Playground**, with hosted QuantumOS rooms and decision records published to RhoGov on `playground.rhobot.net`. Full decentralization comes later (Phase 2 of #420: self-hosted signaling, groups of groups, Testnet and a scale demonstration).

**This page is a research plan, not a result.** It says what we are trying to do, what the theory
does and does not give us, which of our tools a trial can test, and how to take part. Nothing here is
evidence yet. No trial has produced a result we would act on.

## A3 funding candidate (Simple tier)

On a completed consent card, **Test REV / funding status** opens the initial funding
path. If no deploy key is saved, the browser asks to create one locally and
checks that it persisted. The browser reuses an existing deploy key without
replacing it or changing the configured node. It previews the fixed Playground
destination, shard, genesis and recipient before an explicit confirmation.
A request is journaled before the faucet POST; another click recovers the
existing attempt for that browser, wallet and genesis rather than resending.
Recovery checks identity even if deploy admission is closed and reports
node-observed processing and balance separately; unavailable is not zero.
Neither observation proves attribution of funds to the faucet or finality.

This is a candidate funding control, not A3 publication. It requires consistent
D-1 genesis metadata and explicit admission for a new request. If those are
missing, the UI refuses rather than using a legacy fallback. No automatic public
faucet request or decision deploy takes place. Native faucet delivery, hosted
browser verification, actual decision publication and finality remain open.

## A3 decision evidence boundary

The consent engine can export a versioned, hashed signed closure for a
non-contested local view. It preserves the original signed opening, closing,
all objection reasons (including withdrawn ones) and explicit abstentions.
A reader replays the existing consent acceptance rules using the public hashed
scope, without the private room capability. It recomputes the outcome and
record hash and refuses altered records. A newly observed conflicting view
blocks a new export; a historical export cannot establish that no other
signed evidence existed. Silence is not a signature or personal commitment.

This is the consent component of a decision-publication record, not the full
A3 artifact. The current consent opening has no signed reference to an ideation
question or a forecast. Neither is inferred from nearby chat or round order.
Question/prediction linkage and the RhoGov publication/read-back adapter remain
separate work; a charter vote is not substituted for an ordinary room closure.

## A3 linked decision evidence candidate

Proposing an exact revealed idea from a closed ideation card now binds the
signed opening, lock and closing snapshot into the consent opening nonce.
The link is saved before broadcasting. The existing 128-bit nonce format
and consent message schema are unchanged. Manual or old proposals remain
valid consent records but cannot masquerade as linked decisions. The proposer
can export the linked closure and question as a JSON file after confirmation.
A forecast is optional: an available A4 registration can be disclosed by
explicit choice and is verified against the exact signed ideation opening.
Null means no disclosure, not proof that a prediction was never made.

The link is the consent opener's commitment to a particular source view.
It does not independently establish equivalence of the domain-separated
room scopes, common human identity, group membership or universal agreement.
The source link is browser-local; a recipient needs the exported artifact
for portable verification. The A4 registration engine is reused from #432;
its forecast selection UI and branch integration remain separate. On-chain
publication, native read-back, independent finality and hosted trial
qualification remain open.

## A3 signed publication candidate

The Simple consent card offers **publish / recover decision** to the proposer
holding the linked evidence. This candidate uses the existing RhoGov
Channel/2 contract, not a synthetic Issue/4 vote or charter ratification.
The browser requires an existing local key. The Channel/2 URI is the one
configured with `/channel chain use <uri>` when there is one; otherwise it is
RhoGov's published Playground pin (`playground-decisions.json`, see RhoGov
`docs/decision-records.md`), used only when its endpoint, network, shard and
`genesisBlockHash` match what the node itself just reported. A pin from before
a Playground reset is refused with the reason, never written to. The browser
does not install a contract or change the configured node. The fixed target is the
Playground, with D-1 chain identity and deploy admission checks.

One deploy opens a round-specific public channel, posts the exact canonical
evidence once, then closes the channel. An existing channel refuses a new
attempt; intermediate failure may leave partial state and requires inspection.
The proposed trial post bound is 12,000 encoded UTF-8 bytes; larger records
must be exported, never silently truncated. The maximum precharge uses the
configured phlo limit/price and is shown before the user confirms public
disclosure of revealed ideas, objections and signatures. Forecast disclosure
remains optional. No UI action implies group permission for public disclosure.

The browser signs the full term and destination context using D-1, and
persists the signed attempt before the sole deploy POST. The journal scope
is the consent round, not the wallet, chain or optional forecast variant.
A lost response is not permission to resend. A submission receipt is not
proof of execution, content read-back or finality. Native qualification,
actual contract identity, cost calibration, recovery/read-back, and the
hosted Playground configuration remain open (the pin names a contract RhoGov
installed; it is not a qualification of it). The Channel/2 route is a
candidate integration choice for review, not an approved change to the
RhoGov decision/charter policy or an A3 completion claim.

## A3 read-only publication recovery candidate

The browser recovery action now checks the saved signed attempt without
requesting admission, creating another signature or resending a deploy.
It requires matching chain identity, the exact node-reported finalized
settlement and execution result, raw signed-deploy inclusion, and a
post-state read pinned to that same block. The public channel must contain
exactly one post by the expected publisher, be closed, and decode to the
exact canonical decision artifact. Missing or inconsistent evidence does
not establish publication. No latest-state fallback is used.

This client-side check does not independently verify consensus finality,
registry identity, or execution replay. Native Channel/2 publication,
measured phlo cost and hosted configuration remain to be qualified.

## Keep a Decide together pre-registration

Ordinary **Decide together** rounds open without a forecast prompt. For a
trial, use Other → Group → Forecast preference, or
`/ideate forecast off|ask|required`. The explicit choice is remembered locally
with this room's preset. Explicitly setting a forecast mode in a room without
a preset also enables its local Decide together preset, even when choosing
`off`. Accepting a suggested forecast in an invite uses that same preset.
In ask mode, leaving the prediction blank or cancelling opens without a forecast. In required mode, cancelling or leaving it blank
stops the opening. A supplied prediction must still pass the original validation
(up to 512 UTF-8 bytes) and private persistence checks.

An invite may carry a forecast suggestion for its room. The recipient must
accept it before it changes their local preference. Neither an invite nor this
preference is a signed, group-binding rule: it affects only rounds that this
browser opens. The signed opening format is unchanged, and peers do not reject
an opening merely because their preferences differ. A group-wide requirement
would need a separately authorized and versioned shared-policy mechanism.

After opening with a prediction, choose **export pre-registration** on the
opener's card. Keep the JSON before clearing site data or starting many more
rounds. The room retains at most 16 rounds. Share the file after independent
answers, since it discloses the prediction and a room-specific public key.

Participants receive the normal signed question with a random-looking nonce.
The nonce commits to a salted prediction and the local start time. Keep the
original signed opening to compare with the later disclosure. In
`packages/browser/src/trial-registration.ts`, call
`verifyTrial(parsedFile, ideationScope(roomId), originalOpening.signature)`
using the signature received at the start. Leading and trailing whitespace
in a new prediction is removed before commitment; internal whitespace is
preserved. The original pre-registration command already trimmed the prediction
before preparing the commitment. The optional prompt now does so earlier to
recognize blank answers. This does not change the commitment format or the
bytes committed by that earlier command for the same nonblank input.
For an existing export, verify the exact stored disclosure, including its
prediction, salt and start time: do not trim or otherwise normalize the file
before verification. The verifier uses those stored bytes and the original
opening signature. A file alone cannot establish when other people saw it
or authenticate wall-clock time.

This browser record covers the opening only. The observer commands below
remain available for game logs. Later decisions and outcomes are separate.
No file is published automatically.

## The mission

> *"The aim is humanity acting with collective intelligence rather than collective stupidity."*
> — Jim, 2026-11-30, quoted at the head of
> [Social_Principles.md](https://github.com/rhovision-org/quantum-logical-framework/blob/main/Social_Principles.md)

That is the whole of it. Everything else on this page is instrumentation.

rhovision builds tools for groups that have to decide something real: rooms where peers hold a shared
process, governance where trust is earned and can be withdrawn, and a game theory that says what a
group's payoff has to look like before cooperation stops being a losing move. The tools are the easy
part to claim and the hard part to know. **A tool that has not been sat in by a group that disagreed
is a hypothesis with a user interface.** These trials are how we find out.

The motivating failure has a name. Groups routinely do worse than their members — they anchor on the
first speaker, they launder a bad idea through consensus, they let one loud or coercive member set the
terms, and they call the result agreement. We call the outcome *collective stupidity*, and the
participant who extracts private gain by degrading everyone else's contribution **the bully**. The
research programme is a set of specific, falsifiable claims about how much of that is fixable by
design rather than by hoping for better people.

**None of this is proven about people.** What is proved is about models, and the next section is
careful about which is which.

## The short version

**You do not need to learn all of this, and no trial uses all of it.**

Here is one shape a first trial can take — three people, one command and an observer, in a room that
works on a phone:

1. Someone types the pre-registration: `/observer start <label> predict: …`
2. Everyone answers the same question without seeing the others first.
3. The room decides, the observer stops recording, the record is kept.

**That is an example, not a procedure.** Your group may be two people or fifteen, in one room or
across time zones, on a call or over a week, with an agent in the room or none but the observer. The
steps, the questions, the timings and the commands on this page are all drawn from trials that worked
— they are options to pick from, not gates to get through. If a group would rather run something the
page never describes, that is the better trial, provided the record still shows what was expected
before it happened.

## User-driven: examples, not requirements

**The group decides what to try, what to measure and when to stop.** We supply instruments and the
discipline that makes a record worth reading; the group supplies the question, which is the part we
cannot invent.

What that means in practice:

- **The steps are examples.** Every numbered list on this page is illustrative. Take a step, skip a
  step, reorder them, or bring your own.
- **A perceived group requirement is obeyed only where it is reasonable.** Three people, ninety
  minutes, one question, a single session — those are figures from sittings that went well, not
  conditions of entry. Two people is a group. An hour is enough. A group that meets for ten minutes a
  week for a month is running a trial, not failing to run one. The one requirement that is genuinely
  technical rather than procedural is the signaling server's peer limit (below, now about 25); everything else
  bends.
- **Either/or is fine.** Same room or remote. Synchronous or not. One decision or a dozen. A group of
  like-minded people or one that argues. A trial designed for "this" can be run as "that", if the
  record says which it was.
- **The catalog is a menu.** Nothing on this page has to be used. A group that uses one command and
  ignores the other nine has run a complete trial.
- **Early targets beat thorough ones.** Prefer the next real decision the group has to make, this
  week, over a well-designed study of a decision it will face later. A trial that closes in the first
  sitting — even on a small question — is worth more than an ambitious one that never finishes,
  because it teaches the group the instrument while the question is still live.

Two rules keep the scope honest, and they are commitments rather than aspirations:

- **Not every trial has every feature.** A trial switches on the most promising features for its
  question and leaves the rest off. A room with everything enabled is uninterpretable — every feature
  is another candidate cause — and unusable, which is worse.
- **Ease of use is a first-class result, not a nicety.** If a group cannot reach its first decision
  unaided, that is a finding about the tool, and it outranks whatever the trial was originally
  measuring. The rest of this page is the rigorous version; the short version is the one to read
  first.

## Who this is for

Groups that have to decide something and would like the decision to be better than the loudest person
in the room. Concretely, that has looked like **a team picking its next step or its next hire, a
household splitting real work, a co-op or board facing a contested call, a class or study group
testing a claim, a committee with a deadline, an open-source project choosing a direction, and two
people plus an agent trying to think something through.** Those are examples too. If your group
resembles one of them — or is an and/or of two of them — the instruments below apply unchanged.

## Precedent: what EIES 1 already tried

QuantumOS is the third EIES ([EIES legacy](../EIES_Legacy.md)). The first ran from 1976 at NJIT under
Murray Turoff on NSF funding, and this project's account of it is blunt: *the science of EIES was
collective intelligence research*.

**One of this repo's authors was there.** Jim Whitescarver directed EIES2, sat through the EIES 1 trials
and their data analysis, and carried what they learned into the next system. So this section is not a
survey of the literature — it is a participant's account, and that is why it can say something a
citation cannot: **the practices the EIES team settled on were not rediscovered until this century.**

The account also has a boundary in what was published. The published results came from real corporate
trials with companies such as IBM; the dozens of student pretrials Jim witnessed were never reported.
We intend to replicate both streams — the published corporate findings and those unreported student
pretrials — treating the latter as a reconstruction target, not recovered evidence.

The repo already holds the receipts. [`EIES_Legacy.md`](../EIES_Legacy.md) runs EIES across eighteen
dimensions against Web 1.0, 2.0 and 3.0, and on interface tailorability, authoring, privacy by default,
user-held security, permission delegation by default, facilitated participation, hackability and a
formal language for user programming, **EIES and "Web 3.0" land in the same cells — the two middle
decades are the detour.** The inventory of what EIES had reads, in that document's own words, *like a
checklist of things later rediscovered*. Twenty years of groupware re-learned what was already running
on a host in Newark.

EIES 1 varied four things that are still the four worth varying here:

| Factor | EIES 1 compared | What a trial varies here | Where it lives |
|---|---|---|---|
| **Anonymity** | anonymous against identified participants | sealed submissions against open ones | `/ideate`, the C39 arm |
| **Synchrony** | a live sitting against time-independent conferencing | one session against a window that stays open | the trial's window |
| **Group size** | small groups against larger ones | two people against a full room | room size — recorded, not required |
| **Decision support** | a structured procedure against none | objections, welfare scoring and trust weighting on or off | "what is switched on" above |

The mapping is the useful part: **our feature switches are that factor list, re-expressed as things a
room can turn on.** Two things bound what the precedent can carry:

- **A witness is not a re-analysis.** The account above is first-hand and the raw EIES data are not in
  this repo, so no figure from those trials appears here as evidence. The published record of the same
  programme is Hiltz and Turoff's *The Network Nation* (1978) for anyone who wants it.
- **Retrieval is not recreation.** EIES asked its questions on a machine everyone dialled into, where a
  cohort could be held still. A room is a link anyone can join, fork or leave without asking — which
  is the whole point, and why these trials carry their own preregistration instead of inheriting one.

The finding worth designing against is not a number but a warning that came out of those trials:
**anonymity raises participation and lowers commitment.** Treat it as a prior. If our rooms reproduce
it, that is a finding and we will say so.

## The split: what is proved, and what is being tested

The [Quantum Logical Framework](https://github.com/rhovision-org/quantum-logical-framework) proves
results about *models*. A room is not a model. Every sentence below that reads like a claim about
people is a conjecture about people, and the theorem it leans on is only about a finite construction.

| | QLF | a trial |
|---|---|---|
| Object | a finite model | people and agents in a room |
| Claim status | proved, in the stated model | conjecture |
| When it fails | the proof is wrong | the reading is wrong for that setting |
| Who decides | Lean | the pre-registered kill condition |

That separation is the point of running trials instead of asserting. A failed trial costs us a
*reading*, not a theorem: the theorems stand either way, because they never claimed anything about
rooms in the first place.

## What the theory says about a group

Five results carry the social programme. Each is proved, no axioms, in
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
  voluntarily synthesizing diverse perspectives, never enforced uniformity. Anchored ideation adds no
  information; forks preserve dissent; scoped, revocable delegation never does worse than a single
  delegate.
- **CC0/CC3 — consensus is not evidence, provenance is conserved.** Unanimity with no observation
  among its sources cannot discriminate the world, and a unanimous false consensus stays possible at
  every size.

Together: **a group gets more from difference than from agreement, and more from composition than from
voting.** That is the claim the trials exist to attack.

## The game theory, in order

This is the part that decides whether "beat the bully" is a slogan or an engineering target. It is
worth going through in order, because each rung is short and the last one is the surprise. Full
treatment, with every anchor and the honest boundary:
[`Game_Theory_QLF.md`](https://github.com/rhovision-org/quantum-logical-framework/blob/main/Game_Theory_QLF.md).
Its one-line summary: **conflict is not in the substrate — it is in the question.**

### 1. A game, and what "solving" one means

A game here is the ordinary thing: players, options, and a payoff to each player for each combination
of options. A *Nash equilibrium* is a combination where no single player gains by changing only their
own option. Most of the trouble in group decision-making starts by treating "what everyone agreed to"
as if it were that.

### 2. Which games a free-action substrate can even express

A game has a free-action functional **if and only if it is a potential game** — the Monderer–Shapley
square condition, proved in both directions, for two players and at any number of players
(`free_action_iff_four_cycle`). A potential game is one where a single shared function of everyone's
options tracks every player's incentive to move.

That is a real restriction, and it took three killed representations to find out how real. The lesson
recorded there: **a payoff that is the multiplicity of a shared closure is always a potential game**,
because a closure is a shared event with no private payoff inside it to capture at a partner's expense.

### 3. The equilibrium *is* a closure

Under that functional, a Nash equilibrium is a ZFA closure (`nash_iff_closure`). Free-action descent
terminates on any finite state space, a unilateral improvement raises the potential
(`improve_increases_potential`), and every finite two-player potential game has a pure Nash
equilibrium (`exists_nash_of_potential`).

So "the room settled on something nobody wants to unilaterally deviate from" is not a metaphor here.
It is the same statement as "the process closed."

### 4. But the room settles on the *safe* answer, not the *best* one

Least free action selects the **risk-dominant** convention, never the welfare-optimal one
(`risk_dominance_is_potential_order`). A room that anneals toward a low-energy consensus is
conservative, reliably and on any schedule. The canonical case is the Stag Hunt: two equilibria, one
safe and one better, and the group picks safe.

This is the important negative result. **A well-built consensus mechanism can be counted on to find
the timid answer.**

### 5. The remedy is the objective, not the temperature

To maximise welfare `W = u₁ + u₂`, change what the closure *is*: pay every player the total. Then the
game is common-interest, hence potential with potential `W` (`welfare_game_potential`), its closures
are the local welfare optima (`welfare_nash_iff_local_optimum`), and least free action *is* welfare
maximisation. Pre-registered and run with `--optimize --welfare`: three Stag Hunts go from **0 % to
100 %** payoff-dominant, and the Prisoner's Dilemma becomes **100 % cooperation** — under a welfare
payoff, cooperation is dominant.

That last line is the closest thing to a theorem about the bully. **Make the closure joint and
defection stops being the best reply.** Groves/VCG alignment, read as "score candidates by the shared
objective."

### 6. Why a device either works or does not

The prediction is a step function, not a slope. A commitment device — a public `/lemma`, a
trust-weighted score, a commitment round — works **iff it moves the basin threshold `p*` across ½**
(Kandori–Mailath–Rob, cited not reproven). Devices do not help a little. They flip a room or they do
nothing.

### 7. Where the theory stops

The characterization, Nash = closure, pure-equilibrium existence and the welfare theorem are proved at
any number of players. The *selection* results are 2 × 2 by nature. Young's stochastic-stability
theorem is cited, not reproven. The lattice inequality behind "like-with-like is the worst partner" is
measured, not proven. Nothing in this section models a bully who holds more power than the rules, and
nothing in it models trust or Sybil resistance at all.

### What "beat the bully" means, operationally

A bully, for trial purposes, is **a participant whose best reply is to take a private gain by lowering
others' closures**. The theory gives two levers, and the tools give a third:

| Lever | What it does | Status |
|---|---|---|
| **Joint closure** | score by the shared objective, so cooperation is the best reply | proved in the model: Prisoner's Dilemma at 100 % cooperation under welfare payoffs |
| **Commitment** | a public, signed commitment flips coordination *if* it crosses the basin threshold | predicted as a step; the human experiment is open (quantum-os #137) |
| **Accountability and exit** | trust that is earned and can be withdrawn, censure, forkable dissent, voluntary exit | **design, not theorem** — see [Governance](../Governance.md) and rhogov below |

The third lever is where honesty matters. Censuring a bad actor, slashing a voucher, forking a record
and leaving a room are charter commitments and product decisions. They are not consequences of ZFA,
and a page that blurred that distinction would be the exact failure this section exists to prevent.

## Seven claims a trial can falsify

The C39 row is already pre-registered in
[`Social_Principles.md`](https://github.com/rhovision-org/quantum-logical-framework/blob/main/Social_Principles.md#the-experiment)
and is the primary trial. The Stag Hunt row is pre-registered in
[Game_Theory_QLF §7](https://github.com/rhovision-org/quantum-logical-framework/blob/main/Game_Theory_QLF.md)
against quantum-os #137. The rest are proposals whose metrics must be frozen in their own commit
before anyone reads data.

| Claim | What is measured | Kill condition |
|---|---|---|
| **Blind ideation improves collective intelligence** (C39) | distinct, independently sourced contributions the room's final closure uses, counted by provenance; secondarily, the fraction of rooms closing on a checkable answer | blind does not exceed anchored beyond the spread between rooms *within* each arm |
| **A room converges on the safe convention**, and a commitment round flips it **only** when it crosses the threshold (Stag Hunt, #137) | Stag share per round, raw and trust-weighted, before and after the first commitment | the room does not track the safe convention; or a commitment flips it while the threshold is not crossed; or crosses the threshold and nothing changes |
| **A group reaches its first decision unaided** (ease of use) | time to first `/lemma` plus `/persist`, with no help from outside the room; number of distinct people blocked, and at which step | the median room does not reach a first decision inside the threshold frozen at preregistration |
| **Identical repertoires add nothing** (C34) | distinct pooled responses against the disturbance ledgers a room faces | a room of clones closing a disturbance no single member closes |
| **Composition closes what voting cannot** (C38) | obligations closed by a combination of contributions where no single one suffices | no such case in the sample |
| **Welfare scoring changes the reply** | cooperation rate under a private payoff versus the shared objective, same question, matched rooms | no difference, or a difference in the wrong direction |
| **Voluntary exit does not hollow out a room** | needs closed, and obligations closed locally rather than escalated, after a member leaves with their record intact versus removed | no difference in either direction |

Note what rows four and five are *not*: a claim that composition always beats voting, or that clones
are always useless. C38 says synthesis exceeds selection for *some* obligations. It does not say which
ones.

The ease-of-use row is deliberately third, above three theory rows. **A tool nobody can start is not
evidence about collective intelligence** — it is evidence about the tool, and that finding pre-empts
the trial. Run it first, every time, even when the question is a theoretical one.

## What is switched on in a given trial

**No trial enables everything.** Each one turns on the most promising features for its own question
and leaves the rest off, for two reasons: a room where everything is on cannot tell you which feature
did anything, and a room with everything on is hard to use, which contaminates the first result.

Defaults, so a trial is boring to set up:

| Feature | Default | On when |
|---|---|---|
| sealed ideation (`/ideate`) | **on** for any idea-generation trial | the C39 comparison, or a room that keeps anchoring |
| consent decisions (`/consent`) | off | the trial is about dissent and objections |
| group polls, estimates, `/probe` | **on** | always — they are how a room decides anything |
| lemmas and `/persist` | **on** | always — a decision that is not recorded did not happen |
| governance, trust weights, liquid democracy | off | the trial is about standing, delegation or censure |
| agents (facilitator, skeptic, scribe) | off, except the observer | the trial is about agents — and the observer is never optional |
| the chain (`/rholang`, rhogov, wallets) | off | the trial needs a durable public record or real value |
| wiki forking | off | dissent under a ratified record is the question |

**The 2 × 2 × 2.** Three binary features are varied together — the *most promising* ones for the
current question, chosen before the trial, not after — giving eight arms. Each arm gets its own
preregistered prediction, and every feature outside the design is held fixed, so a difference between
arms is attributable to a factor rather than to the room having more buttons.

Eight arms is eight rooms of three people, which is why the factor set stays at three and why arms can
run across sessions rather than at once. If an arm cannot be staffed, say so and run fewer — a design
that quietly becomes 2 × 2 × 1 is honest; one that pretends otherwise is not.

This is *not* the same as the listener controller's 2 × 2 × 2 factorial experiment (#322 / #394), which
varies listener properties rather than room features. Two things called 2 × 2 × 2 in one repo; check
which one a sentence is about.

## The silent observer: required, not optional

**Every trial runs with an observer in the room.** This is the instrument the whole plan depends on,
and it already exists.

An observer is *a perspective, not a participant*: it has no proactive duties, posts nothing
unprompted, and answers only when addressed. It never steers, never nudges a quiet member, never
synthesizes, never takes sides. That silence is what makes its record worth having.

The move that makes it a research instrument rather than a meeting transcript: **the text of
`/observer start` is the pre-registration.** It becomes the record's first event, signed by whoever
typed it, on file before a single round is played. The predictions are committed ahead of the data by
the same mechanism that records the data.

- **Start:** `/observer start <label> [payoffs a,b,c,d] [stag=<option>] [hare=<option>] [predict: …; …]`
- **Stop:** `/observer stop` — materializes a `qos-game/1` record.
- **Read:** `/observer summarize` (an AI reading that cites the exact event range), `/observer publish`
  (posts it so the room can `/lemma` it), `/observer games`, `/observer status`.

Between start and stop it appends **every envelope it receives** — polls with every ballot *and* both
tallies (raw and trust-weighted), estimate rounds, lemmas, chat, `/qlf-action` proposals — timestamped
on receipt with the sender's dyncap attribution:

```
<state>/rooms/<room>/games/<ts>-<label>.events.jsonl   raw {t, from, msg} — the data, never edited
<state>/rooms/<room>/games/<ts>-<label>.json           the record, with both tallies
<state>/rooms/<room>/games/<ts>-<label>.summary.md     the AI reading, citing the event range
```

Analysis lives in QLF: [`game_log_analysis.py`](https://github.com/rhovision-org/quantum-logical-framework/blob/main/game_log_analysis.py)
scores a record against its own pre-registered predictions and returns **held / killed / not
testable** — including "not testable", which is the outcome most tools cannot bring themselves to
report.

**Bringing one.** Headless, beside the peers: `node agent.mjs --role observer` (in
[scripts/qos-cli](../scripts/qos-cli/README.md)), or in the browser `/agent add` with the `observer`
role. It runs on your own key and provider, like any agent.

**The constraint you had to design around, and what changed.** An observer joining to watch **counts
as a peer**. On the hosted signaling server the handshake was rate-limited and over-limit frames were
dropped; measured there: **7 peers → 0 of 6 channels open**, 5 → 1 of 4, 4 → 3 of 3. Since build
`2026-12-20-paced-relay` the server paces those frames instead of dropping them, and a room has been
measured to hold **25 peers joining at once** (chat, join state and overlay links all complete —
[connection.md](connection.md#how-many-people-a-room-holds)). For a trial group of 8–15, use a server
running that build: the [self-hosted relay](connection.md#self-hosting-the-signaling-server), or the
hosted one once it is redeployed. Video calls are still a full mesh and stay small (about six).

A session with no observer is not a trial. It is a rehearsal, and it is worth running as one — but it
cannot settle anything, because there is no record of what was predicted before the room spoke.

**Not the same thing as [Rho Observer](https://github.com/rhovision-org/rho-observer).** That project
watches several Rholo nodes and reports which finalized block an application should trust. Both are
called observer; one records a group, the other checks a chain. Do not cite one when you mean the
other.

### Rehearsing a nine-peer room

From `packages/browser` with workspace dependencies installed, Node 22 or newer and Chromium,
run the [transport check](../packages/browser/test/nine-peer-trial.mjs) against a server you
have permission to test. For example, for a local server on port 4444 run

```sh
CHROMIUM=chromium-browser node test/nine-peer-trial.mjs ws://127.0.0.1:4444 10
```

To isolate simultaneous first offers locally, run
`CHROMIUM=chromium-browser node test/nine-peer-trial.mjs --glare 3`.
This holds both offers until both peers have dialled, then checks direct delivery both ways.

Supply the hosted WSS URL to test hosted signaling. Each attempt starts a fresh browser
profile and a fresh room. Nine QOSPeer instances join 500 ms apart. The harness stops at
the first failure. Keep the complete output, including a failed attempt, with the browser
version and source revision. A complete series has ten consecutive passing rows.

- `roster` and `sealed` each count up to 72 directed pairs. Every participant sees eight
  others and receives a directed encrypted message from each.
- `overlay` checks both ends of the 18 links required by the final ring. Extra links may
  survive earlier joins. `defaultDirections` counts all ready directions before pinning.
- The harness then pins missing connections. `open` requires all three data channels
  (qos, stream, dgram) for each direction. `direct` counts messages delivered on qos with
  the bulk flag, which prevents fallback to signaling. Both must reach 72.
- Times are cumulative milliseconds from the first join. They include the deliberate
  stagger and exclude Chromium startup.

This is a single-device rehearsal with host ICE candidates only. The extra pins exercise
full connectivity beyond the default topology. Check actual devices, networks, TURN,
invite flow and observer participation separately before counting a team trial.

## Use cases a trial can carry

A use case is only worth a trial if it can produce a measurement. These can — and they are a menu, not
a curriculum. A group's own question is usually better than any row here; pick the row that resembles
it only to borrow the measurement.

| Use case | What the room does | What a trial can show | What it cannot show |
|---|---|---|---|
| **Coordination under risk** | play a Stag Hunt with real stakes; add a commitment round halfway | whether the room tracks the safe convention, and whether one commitment flips it | whether people are "cooperative" in general |
| **Decision with a checkable answer** | estimate, poll, then probe for consensus on a question with a right answer (a Fermi estimate, a quantity to compute) | whether the group converges on truth, and how much the convergence owes to independence | anything about open questions, where "closed on it" is undefined |
| **Idea generation** | `/ideate open`, `/ideate commit`, `/ideate reveal`, then `/ideate poll` | the C39 comparison directly, on the substrate built to test it | independence itself — a sealed round removes anchoring, not shared bias |
| **Contested deliberation** | `/consent` with a fixed objection window; objections, withdrawals and abstentions stay in the record | whether preserved dissent changes the outcome, and whether a reasoned objection is ever *answered* | whether the group was right |
| **Prioritization and scheduling** | anneal over candidates with `/facil optimize`, score trust-weighted, settle on a closure | that a room reaches a defensible ordering, and the cost of getting there | optimality — a metaheuristic, not a solver |
| **Multi-stakeholder governance** | the [RhoGov pilot kit](../scripts/rhogov-pilot-kit/README.md), a two-week bounded decision with frozen measurement | whether a group holds a commitment for two weeks under a cap | anything about organizations at scale from one cohort |
| **Agents in the room** | a facilitator, scribe or skeptic with a human-sponsored, revocable grant | whether an agent changes who participates, and whether anyone can revoke it mid-flight | whether the agent is trustworthy in general |
| **Onboarding a group to a shared tool** | a [collaborative learning](../CollaborativeLearningCaseStudy.md) session where every peer runs the same commands against their own kernel | where groups actually get blocked, and whether the block is the person or the design | whether the tool is *good*, only whether it is learnable |
| **Dissent-preserving knowledge work** | wiki pages that can be forked under an author's own name | whether dissent survives a ratified decision | whether the dissent was correct |

## The tools, and what a trial owes each one

The mission is not carried by one repo. These are the pieces a trial can be run against — and **each
of them still needs a session with an observer in the room** before we claim anything about it.

| Tool | What it is | What a trial can test in it |
|---|---|---|
| [**quantum-os**](https://github.com/rhovision-org/quantum-os) | P2P rooms: a shared ZFA process, decisions, polls, lemmas, agents | everything above — it is the room the other tools run inside |
| [**rhogov**](https://github.com/rhovision-org/rhogov) | On-chain governance on Rholo: communities, groups, ranked and approval votes, liquid democracy, web of trust, censure, inbox | whether trust-weighted voting changes a real outcome; whether censure is ever used, and on what; whether a delegation is revoked or left standing |
| [**rgov**](https://github.com/rhovision-org/rgov) | The 2017–21 liquid-democracy demo that rhogov succeeds; does not run against current contracts | historical only — a prior, not a live trial target |
| [**r-gen**](https://github.com/rhovision-org/r-gen) | Rholang contracts + Lean model for the CoEngineers/Ingenesist vision: work becomes a claim, validation is its quality | whether a group validates each other's claims honestly when the stake is their own — **devnet, no real value** |
| [**FreeTrust**](https://github.com/rhovision-org/FreeTrust) | Umbrella vision for voluntary web-of-trust identity; maps each capability to the project that now builds it | which link in the trust chain a group actually relies on, and which one it ignores |
| [**rho-observer**](https://github.com/rhovision-org/rho-observer) | Read-only multi-node finality evidence — which block should an app read | not a group trial: a network-evidence trial, run alongside |

The remaining on-chain tool suite — `r-share` (booking and rental primitives), `r-sure` (insurance
syndicates and claims), `r-cash` (payments), `r-print` (newspaper and magazine primitives), `r-bridge`
(cross-chain), `r-wallet`, `BYOID` (verifiable credentials), `rho-weave`, `rho-forge` and
`rhobuilder*` — is **unassessed**. Each is a candidate for one bounded session. A tool joins this
table with a preregistered question and an observer record, and not before.

## How one trial runs

Borrowed from the [pilot kit](../scripts/rhogov-pilot-kit/README.md), which already encodes these as a
measurement contract. These are the parts that make a record mean something — the group still chooses
the question, the size, the cadence and the window.

1. **Pre-register before you look.** Freeze the question, the arms, the metric and the kill condition.
   In a room this is not a separate step: it is the text of `/observer start`, which the observer
   records as the first signed event. Data read before preregistration is not a trial. *This is the
   one step that does not bend* — everything else on this list can be adapted to the group.
2. **Set the window, early and small.** Prefer the group's next real decision this week over a study of
   a decision it will face later, and a window the group will actually keep. 14 days for a governance
   pilot and a single session for an ideation comparison are examples; what matters is that the window
   is agreed before the first round and is short enough to finish. Issue creation does not start it —
   agreement does.
3. **Measure the first attempt.** Record retries, but a later success never replaces the first attempt.
   Assistance disqualifies a qualifying success.
4. **Self-report is not verification.** Evidence has to be receipt-checked or observed by someone else.
   Unresolved is not failure.
5. **Distinct people stuck on the same step is a design finding.** Three is the figure the pilot kit
   uses; whatever the group's number, report it and review it — one person's repeated attempts count
   once.
6. **Count team hours**, including recruitment, preparation and review. If there is a cap, hitting it
   pauses for a human decision rather than quietly extending the pilot.
7. **Amend by appending.** A change adds a linked version; the original targets stay fixed for that
   trial. A different cohort or target is a different trial.
8. **Record how hard it was to start.** Time to first decision, the step people stalled on, and what
   had to be explained. This is the ease-of-use row in the table above, and it is collected every
   session whether or not the trial was about ease of use — it is the cheapest measurement we have and
   the one that decides whether any of the rest matters.

If a group only keeps rule 1 and rule 8, it has run a usable trial. The other six improve the record;
they are not the price of admission.

For the session itself — what each person clicks at each step, and a stall log for rule 8 — use the
one-page run sheet, [Running a Decide together session](decide-together-session.md).

## Data, consent and privacy

Rooms are local-first, and browsers keep their own records:

- **Storage is not encrypted.** Use pseudonyms. Do not enter wallet secrets or identifying details.
- **Agree who may see raw observations** before the session, not after. An observer's `.events.jsonl`
  is raw: it holds every message and every ballot.
- **Export and hand over the record** when a trial ends; the observer's record is the one to keep.
- A participant can leave, and leaving withdraws no governance delegation automatically — that takes
  its own command. Say so when you invite people, since C39's exit right is the point.

### External chat bridges (Discord)

A Discord ↔ QOS bridge relays ordinary chat only, and the bridge itself logs no message bodies. That
does not make the channel private:

- **Discord is a separate store.** Messages live on Discord's infrastructure under its retention and
  can be exported by server admins. Bridging neither moves nor deletes them.
- **Room persistence is a second copy.** A memory peer started with `--persist` appends every chat line
  to `rooms/<roomHex>/transcript.jsonl` as `{t, from, msg}` (`room-memory.mjs`). Agents also log their
  own replies, and `--verbose` logs held inbound text.
- **`/ask` is AI processing.** It sends the question and the context the agent assembles to the
  configured provider (for example `claude-code`). Disclose that in consent; if the trial does not
  include it, leave `ask` and `facil ask` out of the bridge's `allowedCommands`.
- **Display names are relayed** as `[Discord: <name>]`, so participants are identifiable in the room.
  Use pseudonymous Discord accounts where the protocol calls for pseudonyms.
- **Retention is two policies, not one.** State a window for the QOS transcript and enforce it with
  `scripts/qos-cli/prune-transcript.mjs --state <dir> --days <n>` (dry run) then `--apply`. Undated and
  unparseable lines are preserved. Discord's copy needs its own answer.
- **Notice before speech.** Set the bridge's `notice` (and `noticePin`) so the data flow is visible in
  the channel before the session, not only in the consent form.

## How to participate

**Join #trials on Discord: https://discord.gg/eD25hUUabX** — or email
**[trials@rhovision.org](mailto:trials@rhovision.org)** if you would rather not use Discord. Both reach
the same people; use whichever you will actually check.

You do not need to be a developer, and you do not need to agree with the framework. A trial needs
people who will disagree competently.

| Role | What you do | Time |
|---|---|---|
| **Participant** | join a room, answer the question, commit before reading others | one session |
| **Observer** | run `--role observer`, type the pre-registration, stay silent, keep the record | one session |
| **Facilitator** | open the round, hold the window, keep the kill condition in view | one session, plus prep |
| **Skeptic** | argue the result is an artifact — anchoring, self-selection, one loud person, novelty | the session |
| **Reviewer** | score the record against the preregistration; accept *not testable* as an answer | an hour, later |
| **Builder** | fix what the trial exposes | open-ended |

**Roles are optional too.** One person can be participant, facilitator and observer's typist; five
people can share three of these. Pick the ones that keep the record honest and skip the rest.

**What a group might bring**, if it helps: a question with a checkable answer, or a real decision it
actually has to make; whoever is around, from one other person upward (three humans plus an observer is
what fits the free server, not what a trial requires); as long as it takes, from ten minutes to a
fortnight; and a willingness to be recorded under a pseudonym.

**What you do not need to bring:** any feature beyond the one the trial turns on, any particular
number of people, or a schedule that matches this page. If you are asked to learn four commands to take
part, the trial is badly designed and you should say so in the room — that is the ease-of-use signal we
want most, and it costs us nothing to hear it.

**A first session, as one example among many:**

1. Start the observer: `node agent.mjs --role observer` beside the peers, or `/agent add` with the
   `observer` role in the browser.
2. Open a room: <https://rhovision-org.github.io/quantum-os/> — no account, the link is the room. Share
   it; confirm everyone appears in **Peers**.
3. `/observer start <label> predict: …` — **this is the pre-registration.** Say what you expect before
   anyone speaks.
4. `/ideate open <your question>`; everyone `/ideate commit` before anyone `/ideate reveal`. That
   ordering is the experiment.
5. `/ideate poll` to decide among the revealed ideas, then `/lemma` the outcome and `/persist` it.
6. `/observer stop`, then `/observer summarize` and `/observer publish` so the room can `/lemma` the
   reading.
7. Keep the record, and file what happened.

A group that runs steps 1–3 and 6–7, then decides the old way, has still run a trial — a *rehearsal of
the instrument*, which is what most groups should do first. Note that this example turns on three
things (an observer, sealed ideation, the ordinary decision commands); consent windows, governance,
agents and the chain are all off, and a group that wants none of the three can substitute its own.

**Early targets.** Whatever the shape, aim the first trial at something small and near: this week's
decision, one contested item, one claim worth checking. The instrument is the thing being learned, and
the question only has to be real enough that people mean their answers.

**Report it** as an issue with: the question, the arm, the metric as frozen, the observer record, what
surprised you, and what the summary says against the prediction. A trial that kills its own hypothesis
is a successful trial, and we will say so in the issue.

**Contribute theory:** doc mismatches are as valuable as proofs. If a page in QLF overstates what the
Lean shows, that is a bug — the
[contributing list](https://github.com/rhovision-org/quantum-logical-framework#contributing) is
exactly that request.

## What this page will not do

- It will not claim results. There are none yet.
- It will not prescribe a procedure. Every sequence, count and duration here comes from a sitting that
  worked; none of them is a condition of entry, and a group that improvises its own shape has not
  failed to follow the plan. The only thing this page insists on is that the expectation is recorded
  before the data.
- It will not turn a norm into a theorem. Exit, forking, censure and no-compelled-labor are
  **commitments** of the charter and product decisions, not consequences of ZFA.
- It will not claim we can beat a bully who holds the platform. These tools give a group a record and a
  lever; they do not give it power it does not have. A group that cannot exit, fork or withhold is not
  protected by a proof about closures.
- It will not claim that blindness equals independence. Sealing a round removes anchoring; shared priors
  survive it.
- It will not model trust. Trust calibration and Sybil resistance are not in the theory yet, and a
  room's trust weights are a design choice, not a result.
- It will not let an observer steer. If an observer's summary changes what the room does before the
  trial closes, the trial is void — that is what "silent" is protecting.
- It will not put a feature into a trial because the feature is finished. Features earn a place by
  being the most promising for a question, or by being a factor we need to tell arms apart — not by
  existing. Building something and shipping it into a room are different acts, and the second one
  needs a preregistration.
- It will not trade ease of use for rigor. If the honest design costs more commands than a group will
  learn, the design is wrong, and the answer is a smaller trial rather than a better explanation.

## See also

[Game_Theory_QLF.md](https://github.com/rhovision-org/quantum-logical-framework/blob/main/Game_Theory_QLF.md) ·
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
[agents](../scripts/qos-cli/README.md) ·
[sealed ideation](sealed-ideation.md) ·
[success frameworks](success-frameworks.md) ·
[commands](commands.md)
