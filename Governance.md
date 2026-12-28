# Governance — liquid democracy on [quantum-os](README.md)

A governance layer that exposes the functionality of RChain's
[rgov](https://github.com/rhovision-org/rgov) — groups, members, issues,
delegated voting — using quantum-os's own primitives, rather than running rgov's
`.rho` contracts. The centerpiece is **delegated (liquid) democracy**: members
delegate their vote, delegation flows transitively, and a non-voter's weight is
cast by their delegate.

This is the same ZFA substrate as everything else: dyncap-attributed envelopes plus a
**deterministic, joiner-local tally** (every peer resolves the same delegation
graph from the signed delegations + ballots it holds — no central counter). See
[`Group_Decisions.md`](Group_Decisions.md) for the broader family of decision
processes and [`Group_Decisions_Demo.md`](https://github.com/rhovision-org/quantum-logical-framework/blob/main/Group_Decisions_Demo.md)
for a worked multi-peer walkthrough.

The [voluntary collective intelligence charter](docs/collective-intelligence.md)
sets the terms for participation, revocation, dissent and exit in groups and rooms.
[Governance layers](docs/governance-layers.md) separates what stays rigid (integrity)
from what each group chooses (quorums, deadlines, forecasts), lists the team's working
norms, and records the open decisions awaiting concurrence.

Membership, delegation, trust, censure, and vote tallying are all **off-chain**
— a group and its liquid-democracy graph exist entirely as signed state its own
peers hold and replicate, so who trusts whom and who delegated to whom is never
public ledger data. Treasury and kudos ride `/note` (also off-chain, bearer
tokens). A chain is optional and always additive: `/gov uri`/`/gov locker`
*record* (never derive) a URI or directory the group separately chose to deploy
to, and **`/gov chain`** mirrors a group onto the three governance contracts —
pointers and records a group can add later, never a prerequisite for governing.

---

## Design philosophy — RGOV as a liquid-trust network

The intent ported here predates rgov: it is the **RGOV liquid-trust network
governance** model from [Whitescarver, *Collective Intelligence Best
Practices*](https://docs.google.com/presentation/d/1qFK10rFcCiBO72aeSFIfII0e1TeIXDKgZqwVlP-wREk/edit)
(orig. RChain Governance Forum, 2018). Its principles are what `/gov` is *for*,
not just what it does — an **anti-fragile sociocratic polyarchy**: maximal
distribution of power with effective global coordination, representing **all**
stakeholders through interlinked autonomous teams.

| RGOV principle | How quantum-os realizes it |
|---|---|
| **Liquid democracy** (affirmative trust delegation) | `/gov delegate` — standing, transitive, revocable; direct vote overrides |
| **Self-governance by peer-to-peer agreements** | dyncap-attributed envelopes; each group sets its own roster, delegates, currencies — no central authority |
| **Exchange of capabilities (property)** | unforgeable capability tokens (`/cap`/`/grant`), `/note` currencies (treasury, kudos) |
| **Asset pools** — budgets, crowdfunds, staking | `/gov treasury`; *"budgets awarded to teams divided how they decide"* = sub-group autonomy |
| **Chat channels distributing communications & capabilities** | `/channel`, `/gov say` (membership-scoped) |
| **User-programmed — save and share actions** | the [RhoQuCalc macros](RhoQuCalc_Macros.md): name = quoted process = shareable capability |
| **Purposeful transparency + privacy** | public signed decisions of record; bearer-private balances; pseudonymous peers |

**Liquid *trust*, not only liquid democracy (shipped).** The RGOV vision weights
alternatives by **voter trust ratings** alongside delegation — affirmative trust,
not just vote-flow. `/gov trust <member> <0–5>` lets each member confer a trust
**level** on another. In a group whose rule is to count by trust, a member's
**base voting weight** becomes `1 + their trust level` instead of a flat `1`;
that weighted vote then flows through the *same* delegation resolver.

**A rating never changes how votes count by itself**
([#484](https://github.com/rhovision-org/quantum-os/issues/484) step 1). A
group counts one member, one vote until it decides to count by trust, and an
admin records that decision with **`/gov weights trust`** (or back with
**`/gov weights equal`**; bare `/gov weights` shows the rule). The rule rides
`group-meta` and `sync-gov` as `Group.voteWeights = {rule, at}`, latest `at`
wins, and a vote already closed keeps the weights it was counted with. A group
from before this rule that already held ratings keeps counting by trust, the
rule it had, and its card and `/gov status` ask an admin to confirm it or
switch; a browser pins a group with no recorded rule to what it counts by when
it first sees it (`pinVoteWeights`, `at: 0`), so a later first rating cannot
change the count.

**Who may change the rule is the group's own choice** (Jim, 2026-12-24). By
default an admin records it, or any member opens a group vote on it: a member
who is not an admin running `/gov weights trust` opens one, with fixed options
(`RULE_ISSUES` in `gov.ts`) so every peer reads the winner the same way.
**`/gov weights by vote`** (an admin) hands the rule to the group: from then on
no admin can change how votes count alone, and only a group vote can switch it
back (`/gov weights by admin` opens that vote). When a vote on a rule closes,
the closer records its single winner as `voteWeights` or `Group.ruleChange =
{mode, at, byIssue}`, naming the vote, and each browser takes it only if its own
copy of that closed vote, counted with the group's weights, has that winner
(`mayChangeRule`). A tie or a vote with no ballots changes nothing.

**How the group hands work over** is set the same way: **`/gov delegating go|second|wait [2h]|vote`** (`Group.delegating`,
default `second`). `wait` needs a second and then a set time with no objection (a day unless an admin records another). With `vote`, each `/delegate` in the group opens a Yes/No group vote and is assigned
when it closes on Yes. See [docs/delegation.md](docs/delegation.md).

**Ask the group to rate something** (#484 step 5): **`/gov rate <person|file|group|@lemma>`**,
or *Ask <group> to rate this* in the ☆ dialog, opens a group vote with fixed options (1 to 5
stars, `RATING_OPTIONS`). Any member may ask. While it is open its running figure is shown as
"not the group's until it closes"; once closed, the group's rating is worked out from the ballots
under the weights frozen at closure (`groupRating` in `gov.ts`). A ballot counts the median of
the stars it chose, and a voter's weight w carries the votes assigned to them and, where the group
counts by trust, 1 + their trust level, so a zero-trust member still counts. How the ballots are
combined is chosen by whoever asks and recorded on the question (`Issue.ratingMethod`), so every
closed rating keeps the method it closed with:

- **`rms`, the default**: the weighted root mean square, sqrt(Σ w·r² / Σ w) (Jim, 25 Dec). It
  leans toward the higher ratings, so many low ratings do not drown out a strong one the way they
  do in a mean (1, 1, 1, 5 is 2.6, not 2), while no single rater sets the result. For this method
  each member's trust weight is squared, w = Σ (1 + trust)² over the members a voter carries, so
  the number of low-trust raters matters little (two at trust 4 rating 5 against ten at trust 0
  rating 1 gives 4.6) while a zero-trust rater still counts 1, and a vote assigned to someone
  still adds one member. In an equal group every w is 1, so it is the plain root mean square.
- **`median`**: the weighted median (lower median on an even split), robust to extremes. Questions
  asked before the choice existed closed this way and still read this way.
- **`max`**: the highest rating anyone with weight gave.

The result is rounded to one decimal and summed in a fixed order, and the range of ratings is
shown beside it, so the spread is never hidden behind one number. Nothing new is sent: each browser recounts the
group's rating from the closed vote it holds, and `/rate why` shows it with how it was counted
(E/T/A).

**How open the group is** (#484 step 8): **`/gov openness <while> [once]`** sets what non-members
are shown, while a question is being decided and once it is decided (`Group.openness`, admin-recorded
on `group-meta` and sync; while the group lets only a vote change its rules, it stays as it is,
since a vote on openness isn't built yet). Members always see everything. Open is the default (Jim:
a transparent group shows its running votes), and each group may choose to be more closed:

| | `closed` | `partly` | `open` |
|---|---|---|---|
| **While deciding** | nothing | the question and how many have answered | each answer as it comes in |
| **Once decided** | nothing, until released | the result and the count | the whole record |

The setting is **fixed on each question when it opens** (`Issue.openness`), so a change applies only
to questions asked after it, and a question asked under a less open setting says so on its card
before anyone votes. What enforces it: in a room, every browser present still receives the votes, so
this decides what non-members are **shown** (`shownTo` in `gov.ts`), not what they could read.
That is said wherever it is set. A public chain is open to everyone, so `/gov chain push` leaves out
any question that wasn't open both ways (`chainPublishable`). For votes nobody else can read,
[docs/secret-ballots.md](docs/secret-ballots.md) is the sealed mode. Releasing a decision to
connected groups is step 9.

**Connecting groups and releasing a decision** (#484 step 9). **`/gov connect <group>`** records
this group's side (`Group.links`, by the other group's id, admin-recorded on `group-meta`); two groups
are connected only while both say so, and either can `/gov disconnect`. **`/gov release <issue> to
<group>`** first shows a preview (what will be sent, to whom, and that it can't be taken back); adding
`confirm` sends it as a signed `group-release`, accepted only from an admin of the sending group while
the two are connected, and kept on the receiving group (`Group.received`, one per question, the
latest). What it carries is the sending group's own choice: the whole record (ballots and the weights
they were counted with) if it is open once decided, otherwise the result and the count. A release
speaks for the group, so an admin sends it; approval by a group vote is not built yet. The receiving
card shows each release with what it **would weigh there**: a group is rated like anyone, by people
outside it, so your view of the sending group (which leaves out its own members' ratings) gives its
level L, and a group that counts by trust would weigh it 1 + L, one that counts equally 1. It is shown,
not counted: turning a release into a linked ballot is step 10. Groups connect within a room; the room
bridge (`bridge.mjs --gov`) relays `group-release` between rooms.

**Delegating a decision outside the group** (#484 step 10). Off unless the group turns it on:
**`/gov outside on`** (an admin, or a vote where the group changes rules only by vote). A member then
runs **`/gov delegate <connected group> [on <issue>] [for <days>]`**: their vote goes to that group's
own decision, for every question or one, until the end date, and **`/gov undelegate`** takes it back.
A member asks the other group with **`/gov ask <issue> to <group>`**; a member there opens the vote
with **`/gov answer <question>`**, it decides its own way, and an admin releases the answer
(`/gov release`, which now carries the question it answers). Back in the asking group the answer is
**one linked ballot** (voter `group:<id>`), frozen into the record when the vote closes and counted as
**[D] Delegated**. A question opened with `members-only` refuses it.

It is counted once, by construction: a member who votes directly is counted by that ballot, never also
through the other group; there is one linked ballot per answering group per question, its latest
release; the answering group counts once in its own right, like a member holding delegations: its own
weight (1 + its level here where the group counts by trust, 1 where it counts equally) plus the
weight of the members whose votes landed on it. A group is rated like anyone, by people outside it
(Jim): its level is worked out the way a member's is, from this group's members' ratings of it
(`/gov trust <group> <0–5>`, capped below the rater's own level), leaving out anyone who belongs to
it, and frozen with the weights when the question closes, never a viewer's own rating, which differs
between browsers; and a question one group asked can't be asked onward, so no answer
returns through a chain or a cycle. Where a member has both, the more specific delegation wins (one
question over standing), and at the same scope the later one.

**Associations** (#484 step 12). A group whose connected groups answer its questions is an association.
When the question is a signed issue and a group opens its answer with **`/gov answer <question>
signed`**, `/gov check` follows that answer to the group's own signed decision and says whether it is
proved. `/gov connect` is signed too, so the check can show the groups were connected. An ordinary
answer counts the same and reads as the group's word ([docs/associations.md](docs/associations.md)).

**Counts hidden until you vote, an option for trials** (#484): votes are transparent by default,
and a group's running votes are shown to everyone (Jim, 25 December). Hiding them is an opt-in
for trials, never the default: ending `/poll new`, `/gov vote` or `/gov rate` with
`blind` sets `Poll.hideUntilVoted` at open, fixed after and carried on `poll-open` and sync. While
the vote is open, a person who hasn't voted sees how many have voted but no counts, bars or running
rating; once they vote, or once it closes, they see everything. It exists to test the anchoring
effect seen in the EIES trials, where an early lead steers later votes. It is off by default and
the asker's choice. It is a screen setting, not secrecy: every browser still receives every ballot
in the clear, so it hides nothing from anyone who looks. For ballots nobody can read,
[docs/secret-ballots.md](docs/secret-ballots.md) is the separate sealed mode; the two don't
overlap. A sealed ballot shows no running counts to anyone, so `blind` adds nothing to it.

**A group is rated like anyone** (Jim, 2026-12-25), and **only from outside it**. Its decided
ratings count in your view the way a person's published ratings do: at most the group's own
level in your view minus one, so a group you have not rated, directly or through people you
trust, moves nothing (`groupDecisionsHeard` in `app.ts`, `viewOf` in `trust-view.ts`). A
member's rating of their own group, yours included, is not counted toward the group's level, and
a group's decision about itself is ignored. The same rating is what will weigh the group's
decision wherever it takes part beyond itself (a vote delegated to it, a federation): #484 steps
9–10.

**Every closed vote records how it was counted**, frozen with its weights
(`Poll.countedBy`, carried on `poll-close` and `sync-polls`), shown as a
letter and a plain word: **E — Equal** (one member, one vote, cast directly),
**T — Trust** (the group counts by trust ratings), or **A — Assigned** (some
member's vote assigned to another member). **D — Delegated** (a vote
delegated outside the group, e.g. to a federation) is reserved: today a
delegate must be a member, so no vote can leave the group. The wire ids are
`democratic`, `trust`, `assigned` and `delegated`; the wording lives in one table (`COUNTED_BY_LABEL`). The defining rule (per Jim): **you can only confer a
level strictly below your own.** Admins are the trust root (level `5`); trust
descends hop-by-hop, strictly decreasing, so two untrusted members cannot bootstrap
each other — the hierarchy, not just admin gating, is the Sybil boundary. And
because **vouching is a stake** (a **⅔ quorum** of eligible peers can `/gov
censure` a member who holds undeserved trust, discrediting them and *slashing
everyone who vouched for them* — no single member, admin included, acts alone),
the web self-corrects — there is accountability for conferring trust carelessly.
Under the
default rule, or with no ratings, the base is `1` for everyone, reproducing
equal-weight liquid democracy exactly — so trust weighting is the group's
choice, never a side effect of someone rating someone. The room-side
complement — *who* should be in the room and how it closes well — is
[`Room_Best_Practices.md`](Room_Best_Practices.md), grounded in the same talk's
collective-intelligence findings.

---

## Why not run the `.rho` directly?

> **The on-chain half is now built.** A 2026-09 audit of rgov's rholang found that four of the five
> core governance capabilities — trust, delegation, tallying, censure — are already node powerbox
> natives (`rho:gov:*`), leaving three contracts that hold nothing but durable state: **Inbox,
> Group, Issue**. They are in [`rgov-core.js`](packages/browser/src/rgov-core.js), verified live, and
> reachable from a room through **`/gov chain`** (below). They match the shapes on *this* page, not
> rgov's 2021 ones. Design and evidence: **[RGov_Core.md](RGov_Core.md)**.
>
> Everything else on this page still runs off-chain and needs no node. The chain is where a group
> records what it decided, not where it decides.

rgov uses full RChain Rholang — persistent `contract`s, the RSpace tuplespace with
`for`/COMM matching, pattern destructuring, the registry, `rho:` system processes
(`registry`, `deployId`, `deployerId`, RevVault), and signed, phlogiston-metered
deploys ordered by Casper consensus. quantum-os has none of that machinery (its
"RhoQu" is a macro transpiler, `/channel` is fire-and-forget, there's no
tuplespace or global consensus). Literally executing the contracts would mean
embedding a Rholang interpreter or deploying to a real RNode.

Instead we port the **intent**. rgov's governance behavior maps cleanly onto
primitives quantum-os already has:

| rgov | quantum-os |
|---|---|
| `Group` / `WorkingGroup` / `addMember` / `MemberDirectory` | a group record + membership capabilities; `/gov member` |
| `Issue` / `newIssue` | an issue record per group (`/gov issue`) |
| `Ballot` / `castBallot` / `castVote` / `tallyVotes` | `/poll` (approval + ranked-choice IRV), opened via `/gov vote` |
| **`delegateVote`** | **`/gov delegate`** — standing, revocable, transitive delegation (global or per-issue) |
| `RevIssuer` / `makeMint` / `transfer` / `checkBalance` | **`/gov treasury`** — a per-group `/note` currency (declare/grant/balance) |
| `Kudos` / `awardKudos` | **`/gov kudos`** — a per-group `/note` reputation currency |
| `Inbox` / `Chat` / `sendMail` | **`/gov say`** — a membership-scoped `group-msg` (only fellow members see it) |
| `deployerId` identity | `/dyncap` anchor |
| registry lookup / durable link | `/lemma` + the memory-peer daemon |

---

## Liquid democracy — the governing rule

**Per issue:** if a member casts a ballot, their own vote counts (it **overrides**
delegation). If they do **not** vote, their vote is cast by their **delegate** —
transitively: it flows to whoever their delegate's delegate … ultimately voted.
Each member has one standing delegate; direct voting always overrides for that
issue. A chain that reaches no direct voter, or loops, **abstains**.

**Resolution** (pure, in `gov.ts` `resolveWeights`, recomputed by every peer):
- `directVoters` = members who cast a ballot on the issue's poll.
- Each member's vote walks the delegation chain to the first direct voter reached
  (its weight flows there); cycles / dead-ends with no direct voter abstain.
- `weight(d) = Σ baseWeight(m)` over members `m` whose chain terminates at `d`,
  where `baseWeight(m) = 1 + trustLevel(m)` when the group counts by trust
  (`gov.ts` `trustWeightsFor`, `voteWeightRule`); flat `1` otherwise or when
  there are no ratings, so this reduces to `1 + #delegators`.
- The weighted counts feed the existing approval / IRV poll engine (`tally(poll,
  weights)`), so votes are *ranked-choice*, *delegation-weighted*, **and
  trust-weighted**, with the same deterministic tie-breaks.

**Trust levels** (`gov.ts` `trustLevels`) are a **hierarchical web of trust rooted
at the admins** (`level = 5`). A rating `v` from rater `r` confers
`min(v, level(r) − 1)` on the ratee — **strictly below the rater's own level** —
and a member's level is the highest conferred on them, computed as a deterministic
least fixed point (a monotone relaxation every peer reproduces from the signed
`gov-trust` envelopes it holds). Ratings are self-attributed (you set only your own
outgoing ratings, like delegation); self-ratings and non-member ratings are ignored.

Because each hop *strictly decreases*, **two untrusted members cannot bootstrap
each other** — a level-0 member can confer nothing, and a colluding clique can
never lift itself above the level an admin actually conferred on it. Trust must
descend from an admin; the hierarchy itself is the Sybil boundary, not merely
admin-gated membership. Enforcement lives in the aggregation (the conferral cap is
re-applied on every recompute), so a forged high rating from a low-level peer is
automatically capped — the `/gov trust` command's cap is only the UX hint.

### Accountability — vouching is a stake

Conferring trust is not free: **you are accountable for assigning undeserved
trust.** `/gov censure <member>` flags a member as holding trust they don't
deserve. The **eligible censurers** of `m` are the members whose current standing
≥ `m`'s (you can call out a peer or subordinate, not someone above you — symmetric
to "confer only below your own level"). `m` is **discredited** when a **quorum of
that eligible body — a ⅔ supermajority, floored at 2 — has censured them**
(reusing the ⅔-supermajority precedent of [`Consensus.md`](Consensus.md)). On
discredit, `m`'s level → 0 **and every member who vouched for `m` is slashed by
the level they staked** on them (`gov.ts` `trustLevels`, phase 2 — a decreasing
fixed point, so slashing a voucher can cascade and still converge). So a steward
who hands out trust carelessly loses their own standing when those endorsements go
bad — the web of trust self-corrects.

The quorum is the point: **no single member can discredit anyone — not even an
admin.** A lone admin's censure is one vote short of the floor of 2; and because a
disagreeing admin is counted in the eligible *body* (the quorum denominator) but
not in the censuring *set*, **a quorum of the others discredits over that admin's
objection** — admin opinion carries no veto and no unilateral power here. Censures
are self-attributed (`gov-censure`), so a member below `m`'s standing can record one
but it is not counted toward the quorum.

Example: members A, B, C; B delegates A; C delegates B. If only **A** votes, A
carries weight **3** (self + B + C transitively). If **C** then votes directly, C
reclaims weight 1 and A drops to 2 (self + B). A delegation cycle with no direct
voter abstains.

### What a level is, and your own view

The levels `/gov trust` works out are **worked out from the admins' ratings,
not decided by the group** ([#484](https://github.com/rhovision-org/quantum-os/issues/484)
step 2), and the card and `/gov status` say so. A group's rating is what the
group decided, and nothing else; deciding one is a later step of #484.

Your own trust is yours: `/rate` (see [commands](docs/commands.md#rate-sub))
rates a person, file, group or lemma privately, shows your view with the reason
for each level, and publishes a rating to a room under your name if you choose.
Ratings you gave with `/gov trust` come with you by identity, and none of it
changes a vote.

---

## `/gov` command reference

`/gov` subcommands act on the **focused group** (set by `/gov new`/`show`, by
clicking it in the Governance sidebar, or implicitly when there's only one group).

| Command | Effect |
|---|---|
| `/gov new <name>` | Create a group (you become admin); focus + show its card |
| `/gov claim` | Re-attach an **orphaned** group to this identity. A peerId is per-tab and can change; a member record written before anchors were stamped carries no durable identity, so a creator whose peerId moved could lose admin of their own group with no way back. Gated on the group having **at most one member** — not a permission check but a situation in which the question does not arise: either the sole record is this identity under an old peerId, or the group is empty, and there is nobody a claim could take anything from. A group with two members is somebody else's to grant, and `member invite` is how they offer a seat |
| `/gov show <name>` · `/gov list` | Focus + render a group / list all groups |
| `/gov member invite <peer> [admin]` · `member remove <peer>` | A current admin offers a seat or removes a member. `member add` is an alias for invite. |
| `/gov member list` · `member accept [id]` · `member decline [id]` | View your pending offers and sign your own reply. Supply the displayed invitation ID when several are pending. |
| `/gov member leave` | Leave this group under your own signature, even when the inviting admin is away. |
| `/gov issue <title>` · `/gov issue list` | Record / list issues to decide. Each issue gets its own **issue card** (title, group, weighted result, open-vote/vote) that persists in the transcript and replays on reload, like a poll card |
| `/gov delegate <member> [on <issue>]` · `/gov undelegate [on <issue>]` | Set / clear your **standing delegate**, or a **per-issue** delegate that overrides it for one issue |
| `/gov trust <member> <0–5>` | Set / clear (`0`) your **affirmative trust rating** of a member; confers a level **below your own**, raising their base voting weight (liquid *trust*). Self-attributed |
| `/gov censure <member>` · `/gov uncensure <member>` | Flag / unflag a member for **undeserved trust**; a **⅔ quorum** of eligible censurers (min 2, even over an admin) discredits them and **slashes their vouchers** (accountability). Self-attributed |
| `/gov vote <issue> \| opt1, opt2 [ranked] [signed]` | Open a poll bound to the issue (find-or-create the issue). `signed`, never the default, makes it a signed issue: each vote is signed, lasting proof of how that person voted |
| `/gov check [issue]` | Recount a closed signed issue in your own browser and say what is and isn't proved ([room decision records](docs/room-decision-records.md)) |
| `/gov treasury declare \| grant <member> <n> \| balance` | Group funds — a per-group `/note` currency (admin declares + funds; balances are bearer-private) |
| `/gov kudos <member> <n> \| balance` | Award reputation — a per-group kudos `/note` currency (admin issues; members re-gift what they hold) |
| `/gov say <message>` | Post to the group's inbox — a `group-msg` only fellow members see |
| `/gov status` | Group overview: members, delegations, issue results |
| `/forget group <name>` | Disband (creator) / hide (others) — tombstoned, dyncap-attributed |

### Membership and succession

For a new group, the creator signs its founding seat. Every other seat starts
with an invitation addressed to a room signing key and takes effect when that
peer signs acceptance. Declining closes that invitation without taking a seat.
The creator can invite a willing member as an admin. Have that member accept
the promotion before the creator leaves. A last admin can always leave.
Admissions pause in a group with no current admin; ordinary cooperation does
not require an admin. For signed seats, `/gov member succeed <peer>` records a
vote bound to the exact active membership and admission receipts. The candidate
policy uses distinct active members, ceil(2N/3) with a minimum of two, including
the nominee's own vote. Prior-seat votes cannot carry over a membership change.
This uses the existing signed-record format and remains conditional on the
security architecture review in #388 and confirmation of the candidate quorum
policy in #103; no one-member or legacy-roster automatic promotion is added.
`/gov claim` applies only to groups still using the legacy roster.

Leaving withdraws every live standing and issue-specific delegation to or from
that seat, and removes its weight from open group votes. Signed membership
receipts and recorded ballots are kept. Closed group votes retain the weights
at closure. Reconnecting with the same room signing key retains the departure.
Returning to the group requires a fresh invitation and acceptance, followed
by fresh delegations and a fresh ballot to participate in an existing open vote.
Existing groups carry their previously shared roster into the first signed
membership change.

The **group card** (sidebar → click) shows members with roles and their delegate,
each member's **trust weight** `[wt N]` and a `⚠` on any discredited member, a
"your vote flows to … unless you vote" note, each issue's **weighted** leader/
winner, and per-member controls — **delegate**, a **trust** dropdown (confer a
level 0…*below your own*), and a **censure** toggle — plus buttons to open a vote,
vote, invite or leave, add an issue, set up treasury, or disband.

The founding seat, identity proofs and membership changes carry standalone
room signatures, including when conveyed in `sync-gov`. Ordinary group
envelopes use existing dyncap attribution. Ballots for group issues use the
`poll-ballot` envelope and identify the voter's accepted seat. The room-memory
daemon persists the signed receipts along with the group and its recovery
vaults when every browser disconnects.

---

## Worked exemplar — rgov `delegateVote.rho` + `castVote.rho` + `tallyVotes.rho`

rgov: a member sends `delegateVote` to point their vote at another member; voting
on an issue casts directly; `tallyVotes` walks delegations to total the result.
The quantum-os equivalent over a P2P room (cast: A admin, B, C, D):

```
A> /gov new Stewards
·  🏛 created group "Stewards" — you are admin.
A> /gov member invite Bob       ·  /gov member invite Carol  ·  /gov member invite Dave
B> /gov member accept
C> /gov member accept
D> /gov member accept
A> /gov issue Adopt the new logo
B> /gov delegate Alice          ·  (B's vote will flow to Alice unless B votes)
C> /gov delegate Bob            ·  (C → Bob → Alice, transitively)
A> /gov vote Adopt the new logo | keep, replace ranked
·  🗳 vote opened on "Adopt the new logo" (ranked)
A> /poll vote keep              ·  Alice votes directly
D> /poll vote replace           ·  Dave votes directly; B and C have not voted
A> /gov status
·  ▸ Adopt the new logo — leading: keep · 4 weight
·    (Alice carries 3 = self + Bob + Carol delegated; Dave carries 1)
C> /poll vote replace            ·  Carol overrides her delegation for this issue
A> /gov status
·  ▸ Adopt the new logo — tie/▸ leading reflects Alice 2 (self + Bob), Dave+Carol 2
```

`tallyVotes` is the deterministic `resolveWeights` + weighted IRV: no contract
deploy, no consensus round — every peer computes the same result from the signed
delegations and ballots. Overriding is just voting; delegation is revocable with
`/gov undelegate`.

---

## The group on chain — `/gov chain`

Optional, additive, and off by default. A room decides; the chain is where a group *records* what
it decided, for the readers who were not in the room and the browsers that have all since closed.

The contracts are [`rgov-core.js`](packages/browser/src/rgov-core.js) — **Inbox, Group, Issue** —
and they hold state and nothing else. The trust metric, delegation resolution, tallying and censure
are node natives (`rho:gov:*`) that compute over what the contracts hold, which is why every read
verb is named after the argument of the native it feeds. Full design: [RGov_Core.md](RGov_Core.md).

| | |
|---|---|
| `/gov chain` | what the group has recorded, your chain address, how many members have published one |
| `/gov chain install` | *(admin)* deploy Inbox, Group and Issue and record the three uris for everyone |
| `/gov chain inbox\|group\|issue <uri>` | *(admin)* record one somebody already deployed |
| `/gov chain push` | write **your own** rows: join, your delegation, ratings, censures, the issues you opened, and your ballots |
| `/gov chain pull` | report what the contracts hold, including each issue's ballots — a report, never a merge |
| `/gov chain check [issue]` | **check how a decision was reached** (#484 step 6): one read-only query hands the chain's ballots, ratings, admins, delegations and censures to the node's own natives, which recount the winner, and the report compares it with the opener's claim on chain (`resultsOf`) and with the room's closed poll. It flags a claim that disagrees, a room result that differs (often because not everyone has pushed), and a room tie that the natives break. Anyone can run it, and it writes nothing. The chain doesn't record the group's vote-weight rule (one member, one vote or by trust), so the room's rule is used, and the report says so. `scripts/localnet/recount-check.mjs` runs it against a local node |
| `/gov chain inbox` | open your locker if needed and **receive** — which *consumes*, because a capability read twice by two holders is the bug an inbox of capabilities must not have |
| `/gov chain send <peer> <msg>` | put a message in a member's locker. Unlike `/gov say`, this reaches somebody who was not in the room — and a body may be a capability, so it hands over authority rather than text |

**Why uris and not names.** The design wants one public constant and a name per contract, and
`PORT_READ_CAP` really is the master directory's `read` facet, so `read("Inbox", ret)` resolves. But
that map is genesis content with no published `write` or `grant`, and the `Directory` entry is a
*factory* — every call mints a fresh empty directory, so a write to it changes nothing anyone else
can see. Until the node exposes a restricted per-name grant, an installed contract has no name to
be found under, and a uri is what there is. [RGov_Core.md](RGov_Core.md#naming-addressing-migration)
has the measurements.

**Push is per-member by construction, not by policy.** `delegate`, `rate` and `censure` are `self`
verbs on the contract: the caller's identity is *derived* inside it from their deployer id, so an
admin cannot write a member's row and a member needs no admin to write their own. That is the same
rule the room already follows for `gov-delegate`/`gov-trust`/`gov-censure` — self-attributed only —
arriving at the chain by a different road.

**A member has to publish a chain address first.** The contracts key every row by REV address; a
room knows peerIds and dyncap anchors. So `/gov chain push` publishes yours to the group as a
self-attributed `gov-chain` envelope, and skips — out loud — any delegation or rating whose *target*
has not published one. Nothing is guessed: a delegation pointed at the wrong address would be a
silent misdirection of a vote.

**Pull reports rather than merges.** The room's state is live and the chain's is a record; silently
overwriting the first with the second would make a stale contract the last word on a group that has
since moved on.

## Scope

**Phase 1 (shipped):** groups, members, issues, **standing delegation + per-issue
override + weighted liquid-democracy tally**, the Governance UI, and this doc.

**Phase 2a (shipped):** **per-topic (issue-scoped) delegation** — `/gov delegate
<member> on <issue>` sets a delegate that overrides your global one for that issue
only (revoke with `/gov undelegate on <issue>`). The per-issue map overrides the
global map (`gov.ts` `delegationMapFor`); the resolver and weighted tally are
unchanged. So you can delegate finance decisions to one steward and design
decisions to another, while still voting directly to override either.

**Phase 2b (shipped):** **treasury + kudos** — each group can declare a `/note`
treasury currency (`/gov treasury`) and a kudos reputation currency
(`/gov kudos`); both are thin orchestration over `/note` (declare/grant/pass/
balance), with the currency names recorded on the group (`group-meta`, synced).
Because notes are bearer instruments, a balance readout shows *your own* holdings,
not a global ledger.

**Phase 2c (shipped):** a **per-group inbox** (`/gov say` → a membership-scoped
`group-msg`; only fellow members render it) and **daemon persistence of groups** —
the headless memory peer now stores `groups.json` and re-serves `sync-gov`, so a
group's members, delegations, issues, and treasury/kudos currencies survive when
every browser leaves; it also honors a creator's group disband (`retract` /
tombstone) and won't resurrect it.

**Phase 2d (shipped):** **trust-rating weights + accountability** — the RGOV
liquid-*trust* extension. `/gov trust <member> <0–5>` (self-attributed `gov-trust`)
confers a trust level **below the rater's own** in an admin-rooted hierarchy
(`trustLevels`); base voting weight is `1 + level`, fed into the same
deterministic `resolveWeights` tally. **Accountability:** `/gov censure <member>`
(self-attributed `gov-censure`) flags undeserved trust; a **⅔ quorum of eligible
censurers (min 2)** discredits the target and **slashes their vouchers** by the
level they staked (phase 2 of `trustLevels`) — no single member, admin included,
acts alone, and a disagreeing admin can't block a real quorum. Opt-in and
backward-compatible — no ratings ⇒ flat one-person-one-vote. `/gov status` shows
each member's `[wt N]` and any `⚠ discredited` flags.

**Phase 2d UI (shipped):** the group card carries the **trust dropdown** (confer a
level below your own), the **censure** toggle, and per-member `[wt N]` / `⚠
discredited` readouts — so liquid trust and accountability are usable without
typing `/gov trust` / `/gov censure`.

**Phase 2e (planned):** hard role/permission enforcement; more rgov exemplars.

---

## See also

- **[QuantumOS README](README.md)** — the runtime this governance layer is built on: rooms, peers, capability tokens, slash commands, and the ZFA substrate.
- **[Quantum Logical Framework (QLF) README](https://github.com/rhovision-org/quantum-logical-framework/blob/main/README.md)** — the physics/formalism repo: ZFA closure, the machine-verified Lean proofs, and the collective-intelligence theory ([`Room_Best_Practices.md`](Room_Best_Practices.md)) that motivates liquid trust.
