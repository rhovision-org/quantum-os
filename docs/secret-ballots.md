# Secret ballots for groups

> **Status (2026-12-25):** the core and the contract are code; delivery and the screen are
> design. Built and tested: [`packages/browser/src/secret-ballot.js`](../packages/browser/src/secret-ballot.js)
> — shares, commitments, the 0-or-1 validity check, weighted tallier sums, opening the totals,
> the cross-check that catches a lying tallier, and the small-group warnings
> (`node packages/browser/src/secret-ballot.js --selftest`, in CI); and an opt-in **secret**
> round in the Issue/5 candidate contract ([`rgov-core.js`](../packages/browser/src/rgov-core.js)
> `councilSecret`), run end to end by
> [`scripts/localnet/secret-ballot-check.mjs`](../scripts/localnet/secret-ballot-check.mjs)
> on a local chain and on the playground. Not built: delivering shares to talliers privately,
> choosing talliers, and the ballot screen in rhogov. Discussion:
> [quantum-os#504](https://github.com/rhovision-org/quantum-os/issues/504).

## What the code does

| Step | Function | Who runs it |
| --- | --- | --- |
| Turn a choice into cells of 0 and 1 | `cellsOf`, `encodeChoice` | voter |
| Split it into shares with validity material, and commit | `makeBallot` → `{commitments, packets}` | voter |
| Check a packet against its commitment (also settles a complaint) | `verifyPacket`, `packetFromWire` | tallier, anyone |
| Pick the challenge after close | `challengeFrom(commitment root, tallier nonces)` | talliers |
| Check each cell is 0 or 1 without seeing it | `validityRound1`, `validityRound2`, `checkValidity` | talliers |
| Sum the valid ballots, weighted | `tallierSums(packets, weights)` | each tallier |
| Open the totals; catch a tallier who lies | `openTotals` | anyone |
| Feed the existing tally | `toTallyInput` → ballots and weights for `polls.ts` `tally` or `rho:gov:tally` | anyone |
| Say what the totals may give away | `leakWarnings` | ballot screen |

Anyone who reads the published round messages can run the check again with `openRound1` and
`checkRound2`; `checkValidity` runs both in one process for tests.

A tallier must check every packet against the voter's commitment before using it, and must
refuse a commitment that changed after close. The challenge must be fixed only after every
commitment is in, or a voter could aim a bad ballot at it.

## The contract round

A secret round is an opt-in part of an Issue/5 issue, beside the sealed and consent rounds. It
holds commitments and what talliers publish, never a choice or a share.

| Verb (`self` facet, `secret`) | Who | When | What it does |
| --- | --- | --- | --- |
| `start [committee, t]` | the opener | open, no ballots yet, no sealed or consent round | records the tallier list (entry *j* holds the shares at *x* = *j* + 1), *t* (2 ≤ *t* ≤ *n* ≤ 32, addresses distinct) and the options |
| `key [fingerprint]` | a tallier | while open, once | records the SHA-256 fingerprint (64 hex) of that tallier's share-delivery key, under the tallier's own derived address |
| `commit [digests]` | a voter or enrolled guest | while open | stores one 64-hex digest per tallier, concatenated; a re-vote replaces it |
| `withdraw []` | that voter | while open | removes their commitment |
| `publish [kind, payload]` | a tallier | after close | `weights`, `nonce`, `round1`, `round2` or `sums`, once each, except that `weights` may be re-published until any tallier has posted a `nonce`; base64 text up to 64 KB |
| read `secretOf [iid]` | anyone | any time | the whole round; `secretSupported` probes for it |

Once a round starts, an open `cast` (including an enrolled guest's) and `addOption` are refused,
so an issue never mixes open and secret ballots, and the cells keep the options they started
with. It cannot be turned off. Who may vote is unchanged: `setRoll` and `enroll` still work,
and closing is the ordinary `close`. Issue/4 and every issue that never starts a round behave
exactly as before.

**Lifecycle and who may do what.** Open ballots stay the default: an issue is secret only if
its opener runs `start` while it is open and empty, and the contract has no default that turns
it on. The secret round has its own policy, separate from the open ballot's:

1. *Open.* `open` works as today and records the options and the roll.
2. *Make secret.* Only the opener may, and only before any ballot. The committee and *t* are the
   opener's choice; the contract checks only their shape (distinct, 2 ≤ *t* ≤ *n* ≤ 32), not who
   the talliers are or whether the group agreed to them. Choosing talliers is deferred (#504).
3. *Vote.* Anyone on the roll, or an enrolled guest, may commit, re-commit or withdraw while the
   issue is open. Options are fixed from here; the roll is not (Jim's open-roll rule), and the
   opener's `setRoll`/`enroll` stay as they are. Eligibility at tally time is the reader's check
   against the roll and roll log, as for open ballots.
4. *Close.* The opener's ordinary `close`. Commitments are fixed from then on.
5. *Tally.* Each listed tallier may publish each of its four posts once. The opener's `propose`
   records the result as for any issue.

This is a candidate contract. It does not change the team's existing policy for open ballots,
and nothing here authorizes deploying it.

**What is recorded, and what it proves.** The chain keeps three kinds of record, and none of them
is a verification:

| Record | Holds | Private? |
| --- | --- | --- |
| commitments | one salted SHA-256 digest per voter per tallier | public; reveals nothing without the packet, computationally |
| validity posts (`round1`, `round2`) | each tallier's shares of values the check opens anyway (0, 1 and masked differences) | public by design |
| sums | each tallier's weighted sums, with the voters and weights it used | public by design |

The raw ballot material, each voter's packets and salts, never goes on chain. It stays with the
voter and the tallier it was sent to, and how long they keep it is theirs to decide: the
contract cannot delete it or limit it. A complaint publishes one packet on purpose.

A result rebuilt from these posts, by the check script or any other client, is a recomputation
from what the talliers said. It shows the posts are consistent with one another. It does not
show on its own that every committed ballot was included, that the voters and weights the
talliers used are the right roll and weights, or that the totals are correct if *n* − *t* + 1
talliers collude. Those stay the reader's obligations, as *Guarantees and limits* lists them.

The challenge is `challengeFrom` over every voter's address and commitment (sorted), then each
tallier's nonce in committee order, all read from the chain after close.

**Evidence.** `scripts/localnet/secret-ballot-check.mjs` runs in the *Council native* workflow
on a fresh disposable chain from the pinned `bin/rnode`, after the existing Council checks pass on
the same chain. It also checks that an ordinary issue on the same contract still takes open
ballots and new options. It has passed by hand on a local chain and on the playground.

**What the contract does not check.** It does not verify the sums, the validity rounds or that a
tallier used the right packets; a reader does that from the posts (the check script shows how).
The last tallier to publish a nonce sees the others first and could choose its own to steer *r*.
A tallier colluding with a voter could try nonces offline until a bad ballot passes. Each try
succeeds with probability at most 2*m*/P for a ballot of *m* cells, so 2^40 tries give about
*m* × 2^−20. Committing to nonces before close would remove that search; it is not built.

## Share delivery (experimental, off by default)

> **Off until a browser runs `/ballot on`. Not for production.** Aria concurred on #504 with the narrow design exception:
> ML-KEM-768 only to encrypt packets to talliers. The implementation,
> [`packages/browser/src/share-delivery.js`](../packages/browser/src/share-delivery.js), is
> experimental: the gates in SECURITY.md are still open. While it is off, neither this code nor the
> ML-KEM dependency is loaded, and ballot envelopes from the room are dropped unread.

Each tallier makes an ML-KEM-768 key pair for the issue (`newTallierKey`; the 64-byte seed is
FIPS 203's *d* ‖ *z*) and announces the public key. A voter seals each packet to its tallier's key
(`sealPacket`): ML-KEM establishes a shared secret, HKDF-SHA256 derives an AES-256-GCM key, and
AES-GCM keeps the packet confidential and detects tampering, with the version, issue, voter,
tallier number and key fingerprint bound as additional data. A key that fails the FIPS 203
encapsulation-key check is refused.

**Format** (`secret-ballot-delivery/1`, `validateEnvelope`): exactly the fields `v`, `iid`,
`voter`, `tallier`, `key`, `kem`, `iv`, `ct`; ids of 1 to 128 characters; tallier 1 to 32; `key`
the 64-hex SHA-256 of the public key; `kem` 1088 bytes, `iv` 12 bytes and `ct` 17 bytes to 1 MB,
all base64. Anything else is refused before any cryptography runs.

**Opening is not acceptance.** `openPacket` succeeds only for a well-formed envelope sealed to this
key, for this issue and tallier number, whose packet names the same issue, voter and tallier. A
tallier still has to check it against the voter's commitment as recorded at close
(`verifyPacket`; `ballot-flow.js` does), and that the round is the authorized one.

Because only the tallier's key opens an envelope, it can travel over the room's ordinary channel,
be held by the room daemon until the tallier comes online, or be passed any other way.

What it needs, and what it does not give:

- **Talliers must be reachable before close.** A tallier who never receives a packet cannot sum
  it; the voter can re-send, or publish that one packet in a complaint.
- **The tallier's public key must be authentic.** Whoever swaps it reads that tallier's shares.
  Each tallier records its key's fingerprint on chain with `key`, signed by its own deploy key,
  and a voter seals only to a heard key whose fingerprint matches (`ballot-flow.js` `vote`). That
  binds the key to the tallier's REV address. It does not protect a tallier whose deploy key is
  taken, and it does not stop a tallier from recording a key someone else controls.
- **Key custody is the tallier's.** The seed opens every packet sealed to it. It sits in this
  browser's localStorage, unencrypted, under the identity. It should be deleted once the tally is
  published; `forgetKey` does that, but nothing calls it automatically, and nothing can delete a
  copy someone made.
- **Recorded copies.** The key establishment is not exposed to Shor's algorithm, so a recorded
  envelope stays closed to a future quantum computer unless ML-KEM itself is broken. That is a
  property of the primitive, not an everlasting-privacy guarantee for the ballot, which also rests
  on the assumptions in *Guarantees and limits*.
- **Evidence and assurance.** The primitive matches NIST ACVP vectors (pinned in
  `test/data/acvp-ml-kem-768.json`); the library (`@noble/post-quantum` 0.8.1) has not been
  independently audited, per its own README. See SECURITY.md for the full statement.

### `/ballot` in the room (experimental)

[`ballot-flow.js`](../packages/browser/src/ballot-flow.js) holds the steps;
[`ballot-command.ts`](../packages/browser/src/ballot-command.ts) is the `/ballot` command over
them (Advanced, *Chain* pack). It is in quantum-os rather than rhogov because rhogov has no room
channel to carry the envelopes.

Everyone who votes or tallies runs `/ballot on` first; `/ballot off` turns it off again.

1. `/ballot use <rho:id:…>` names an Issue/7 install (the group's recorded issue contract is
   Issue/4, which has no secret round).
2. The opener opens the issue as usual and runs `/ballot start <issue> <t> <addr> …`.
3. Each tallier runs `/ballot key <issue>`: a key is made for that issue, kept in this browser
   under its identity, its fingerprint is recorded on chain from the tallier's own address, and
   its public half is announced in a dyncap-signed `ballot-key`.
4. A voter runs `/ballot vote <issue> A, B`: the commitment goes on chain, and one `ballot-share`
   envelope per tallier goes to the room. Every peer receives every envelope; only its tallier
   can open it. A vote is refused until every tallier has recorded a key on chain and a matching
   key has been heard.
5. After close, each tallier runs `/ballot tally <issue>` until it says done (weights, nonce,
   round 1, round 2, sums). Anyone runs `/ballot result <issue>`.

`/ballot start`, `/ballot status` and `/ballot vote` say plainly how many talliers it would take
to break the committee (`secret-ballot.js` `collusion`): any *t* together could read every vote,
and any *n* − *t* + 1 together could change the totals without it showing, or stop the result by
refusing to publish. With the default 2 of 3 that is two either way; 3 of 5 makes it three. They
also show, before anyone commits, how votes will count and the warnings that follow from it
(`beforeVoteWarnings`): fewer than five on the roll, or, when votes count by trust, someone whose
weight is unlike anyone else's.

`/ballot key` records the key's fingerprint on chain before announcing it, and `/ballot vote`
uses only a heard key that matches the fingerprint each tallier recorded, ignoring any other key
announced for that tallier. `/ballot` output
is never rebroadcast to the room. [`scripts/localnet/ballot-flow-check.mjs`](../scripts/localnet/ballot-flow-check.mjs)
runs the flow for four voters and three talliers, with a changed vote, then again in a group that
counts by trust (one member rated 3, and another rating changed while the talliers record the
weights), and in a group that counts one each with a delegation, on a disposable local chain, in the *Council native* workflow (which runs when the ballot files change). It is one
fixture, not governance assurance.

#### What a `/ballot` result does and does not establish

- **Which round counts.** The round is the Issue/7 install the reader named with `/ballot use`
  and the issue id given. That choice is local to each browser: nothing ties it to the group's
  recorded issue contract, so two readers who name different installs read different rounds.
  Within one install, the committee, threshold and options are what `start` recorded, and only
  the opener could record them.
- **Who counts, and with what weight.** The voters are the addresses with a commitment on chain
  when the issue closed; the contract admits voters and guests of the issue, one commitment per
  address, the latest replacing earlier ones. The weight follows the group's rule as this room
  records it (#498), and delegation applies under either rule, as it does in an open vote. Each
  tallier's first step after close reads the weights from the node's natives (`rgov-core.js`
  `secretWeightsProgram`: delegation through `rho:gov:resolveWeights` with the committed voters
  as the direct voters, and trust after censure as the base weight where the group counts by
  trust, as `/gov chain check` recounts an open vote) and publishes them as its `weights` post.
  Nobody sums until every tallier has published the same weights. If the group changed between
  two talliers' reads, any tallier whose post no longer matches a fresh read re-publishes it,
  until they agree; once a tallier posts its nonce the contract refuses any further `weights`.
  So the weights are those of the moment the talliers agree, shortly after close, not of the
  closing block itself (the contract does not record that block). Someone who keeps changing
  ratings can delay agreement, at the cost of a deploy per change, and a tallier who never
  re-reads stalls the round like any absent tallier. If the room knows no group contract for the
  issue's group, every vote counts **1** and delegations do not count; `/ballot` says so before
  anyone votes. Different browsers could record different rules for one group; the agreed
  `weights` posts are what every reader checks against.
- **Opening, acceptance and the result are three different things.** Opening an envelope shows
  it is well formed and sealed to this tallier for this issue. A tallier accepts a packet only if
  it matches the voter's commitment as recorded at close, and counts it only if the voter passed
  the published 0/1 check. The result is what the talliers' published sums open to. None of
  this is finality of the issue itself, which is the contract's ordinary close.
- **Availability.** A result needs every committee member to publish its nonce and both validity
  rounds, and at least *t* to publish sums. A tallier who never comes online stops the tally at
  that step; nothing replaces a tallier or times one out. A voter whose packet never reached a
  tallier is not counted by that tallier, and with *t* = *n* that drops the voter.
- **Consistency, not independent verification.** `openTotals` checks that the published sums of
  different tallier subsets agree, and the validity check is recomputed from public posts by
  anyone. `result` also refuses unless each tallier's sums cover exactly the voters who passed
  the public check, with the frozen weights (`checkSummedVoters`), so a voter cannot be left out
  or added without it showing. That shows the talliers are consistent with each other and that
  counted ballots were 0/1. It does not show that the sums are the true sums of the committed
  shares: the commitments are hashes, so nobody can add them up. Any *n* − *t* + 1 colluding
  talliers can publish sums that open to a total of their choosing, and with *t* = *n* a single
  tallier can. The only independent evidence a voter has is their own packet and commitment,
  which they can publish in a complaint; complaints are not built.
- **Closing that gap, later.** A tallier could publish a proof that its sums are the weighted
  sums of shares that open its commitments. Keeping to hash-only cryptography, that means a
  hash-based (STARK-style) proof, which is a new primitive and dependency: an option recorded
  here, not built, and it would need Aria's concurrence first.

## Guarantees and limits

This section states what the code establishes and under which assumptions. It is the bar the
code is reviewed against. Anything not listed here is not claimed, and nothing here qualifies
a live ballot, a chain deployment or a rollout.

**Privacy of a choice** is threshold secret sharing. It holds when all of these hold:

- the voter's randomness is uniform and unknown to others (the browser's `getRandomValues`);
- fewer than *t* talliers pool their shares, or otherwise disclose them;
- each packet reaches its tallier over a confidential channel (not built; see *Decisions*);
- the voter does not reveal their own packets, except one in a complaint, which reveals nothing when *t* ≥ 2.

Under those, any set of fewer than *t* shares is independent of the choice, against an
attacker of any power. The rest is weaker:

- **The commitments** are SHA-256 over the packet and a 256-bit salt. They hide only
  computationally, under the usual assumptions about SHA-256. They are not perfectly hiding.
- **Delivery** inherits whatever the channel gives: ML-KEM's lattice assumption, or the
  classical key exchange of WebRTC.
- **Public results** reveal what they reveal. Totals, participation and weights are public by
  design, and in small groups or with unusual weights they can show how people voted
  (`leakWarnings`). So the module does not give end-to-end or everlasting anonymity.

**Validity of a ballot.** Fix the voter's packets, then choose the challenge *r* uniformly from
the field, independently of them. If every tallier follows the protocol, then:

- a ballot with a cell outside {0, 1} passes the check for that cell with probability at most
  2/P (≈ 8.7 × 10⁻¹⁹), because a nonzero polynomial of degree 2 has at most two roots;
- a ballot of *m* cells passes with probability at most 2*m*/P, and a round of *M* cells in
  total passes any bad cell with probability at most 2*M*/P (union bound). A 5-option ranked
  ballot has *m* = 120;
- a one-choice ballot whose cells do not sum to 1 is always refused (the sum is opened exactly);
- for an honest ballot, every value opened is either 0 or uniform and independent of the
  choice, so the check reveals nothing more to fewer than *t* talliers.

What this does not cover: a tallier who deviates can make a good ballot look bad, and without
authenticated round messages that cannot be pinned on them. Choosing *r* fairly, authenticating
each tallier's round messages, and recording which commitments were accepted are integration
obligations. The module states them but does not discharge them. The bound is argued here, not
machine-checked; the self-tests are evidence that the construction is implemented as described,
not a proof of it.

**Consistency is not correctness.** `openTotals` checks that the talliers' sums lie on one
polynomial, and that they report the same voters and weights. That catches a single tallier who
misreports, and names it when *n* ≥ *t* + 2. It does not show:

- that the voters and weights they agree on are the authorized roll and the issue's weights.
  The caller must compare them with the issue's record;
- that talliers summed honestly when enough of them deviate together. *n* − *t* + 1 talliers
  shifting their sums consistently go unnoticed;
- who misbehaved, in general. `suspects` is a hint from the best-fitting polynomial, not
  attribution.

**Ranges.** Weights are whole numbers from 0 up. A tallier refuses a total weight above
`MAX_TOTAL_WEIGHT` (2^53 − 1). Every total is at most the total weight, so it is exact both as
a field element (P ≈ 2.3 × 10^18) and as a JS number. `openTotals` refuses a total above that
bound.

**Tally equivalence.** `test/secret-ballot.test.mjs` checks that totals passed through
`toTallyInput` give `polls.ts` `tally` the same per-option counts and winners (approval), and
the same rounds, eliminations, tie-breaks, winners and ballot weight (ranked IRV). It covers
random weighted votes, ties, empty ballots and no ballots. One known difference: an approval
result's `totalBallots` becomes the sum of approvals, because totals cannot show how many
ballots were non-empty. Equivalence with `rho:gov:tally` on chain, the ranked case especially,
is **not yet tested**. Estimate and consent results are computed here, not by an existing tally.

**Decision boundary.** The field changed from the design's 2^31 − 1 to 2^61 − 1, because a
challenge from a hash of public data could otherwise be searched by a voter. As a result, the
chain can't recheck the sums yet. Share delivery, authenticated integration, tallier selection
and winner-only publishing are deferred; commitments in the Issue contract are now built (see
*The contract round*). A review of this
module is not agreement on the delivery decision.

## Summary

Groups could have a secret ballot whose privacy does not rest on factoring or discrete logs. The chain would show who voted, with what weight, and the totals, but would not directly record anyone’s choice. Shares stay private as long as fewer than *t* talliers collude and shares reach them privately; the public totals, participation and weights can still let someone infer a vote (see *Small groups and weights*). It needs no new chain native, and no public-key cryptography in the ballot itself; delivering shares privately is the one place a post-quantum key exchange is proposed (see *Decisions*).

The idea is to split each ballot into secret shares, not to encrypt it. A voter splits their ballot into random shares, one for each of a small committee of talliers (for example any 2 of 3). Only salted hash commitments to the shares go on chain. Each tallier adds up the shares it holds and publishes its sums, and anyone can rebuild the totals from those sums. One share, or any set smaller than the threshold, says nothing about the vote, whatever computer is used. That holds only under the assumptions in *Guarantees and limits* above. The hash commitments are a separate, computational property.

This would be one optional setting per group, beside the open ballot rhogov has today and a simpler *sealed* ballot (hidden until close, then shown with names). Open stays the default.

Three limits remain. In small groups, or when weights differ, the totals alone can reveal votes. Getting shares to talliers privately needs one non-hash primitive, a post-quantum key exchange (ML-KEM). And a voter can still prove their vote to someone who pays them. The decisions are recorded at the end. Aria concurred on #504 with the narrow ML-KEM design exception; its implementation is experimental and off by default.

## Why secret ballots

Research on computer-mediated groups found that anonymity improves group results. The NJIT work behind EIES is the basis for rule 11 in `Room_Best_Practices.md`, and the README lists “privacy, anonymity, autonomy and messaging” as what a collective intelligence needs. It also says anonymous voting within groups is planned.

The same research gives a caveat, recorded in `docs/trials.md`: **anonymity raises participation and lowers commitment.** So this design hides *choices* and keeps *participation and commitments* named. You can see that someone voted and that they stand behind the outcome, but not which option they chose.

Two separate effects are involved, and the design keeps them apart:

- **Independence**: people don’t follow early votes or high-status voters. A sealed ballot gets this cheaply, by hiding votes until close.
- **Anonymity**: people vote their view without social cost, before or after close. Only a secret ballot gets this.

## What exists today

| Piece | Where | What it hides | What it shows |
| --- | --- | --- | --- |
| Open ballot | rgov-core `Issue`: `ballots: {addr: [optionId…]}`, read by `ballotsOf` | nothing | every voter’s choices; rhogov’s “Who voted, and with what weight” panel |
| Tally | rholo natives `rho:gov:resolveWeights` then `rho:gov:tally(ballots, weights, mode)` | nothing | anyone can recompute the result from public ballots |
| Sealed round | rgov-core Issue/5 candidate, `councilSeal`: SHA-256 commit, then reveal within block windows (estimate and args modes only) | choices until reveal | choices with names after reveal |
| Sealed ideation | `/ideate` in quantum-os (`sealed-ideation.ts`) | ideas until reveal | ideas with signed authors after reveal; uses Ed25519, still “proposed” in SECURITY.md |
| Hash natives | rholo `rho:crypto:sha256Hash`, `blake2b256Hash`, `keccak256Hash` | n/a | lets a contract check commitments |

So the *sealed* level mostly exists. There is nothing yet that keeps a choice secret after close. The tally natives take a full map of named ballots, so a secret ballot has to feed them something else (see the section on what rholo can check).

## Requirements

The hard part on a blockchain is that **everything posted is public forever**. An encrypted ballot on chain is safe only as long as its encryption lasts. Votes encrypted with today’s elliptic-curve schemes (Helios and most blockchain voting) could be decrypted by a future quantum computer. So the chain must hold nothing that a better computer could open later.

1. **No RSA or ECC in the ballot path** (`SECURITY.md`, *Quantum security*). On-chain data is hash commitments only, with 256-bit random salts. That limits a quantum attacker to Grover-type speedups. It is not a proof of everlasting privacy.
2. **One ballot per eligible voter.** Eligibility is the issue’s roll; a voter may re-vote until close, and the latest ballot counts.
3. **Rolls stay open.** Jim’s rule: people and options can be added while an issue is open. The tally uses the roll at close.
4. **Liquid democracy still works.** Delegation needs to know who voted directly, so *participation* stays public. Weights come from public trust ratings and stay public.
5. **Every current mode has a path**: approval, ranked (IRV), estimate (median), and consent.
6. **Anyone can recount.** The result can be rebuilt from public data, and a voter can check their ballot was counted.
7. **A malformed ballot can’t skew the total**, for example a hidden “1000 votes for A”.
8. **Optional per group, light default.** Integrity checks are rigid, but whether to use secrecy is the group’s choice (the two-layer rule).

## Options compared

Of these, secret sharing among talliers is the only one that keeps choices secret after close (under the assumptions above), relies on no factoring or discrete-log hardness, and needs no new rholo native.

| Option | Secret after close | Quantum-safe on chain | Weights and delegation | Needs from rholo | Main risk |
| --- | --- | --- | --- | --- | --- |
| **Sealed (commit, then reveal)** | no | yes (hash) | unchanged | nothing (Issue/5 has it) | anonymity is never gained |
| **Secret-shared tally** (Prio-style) | yes, if fewer than *t* talliers collude | yes for shares (fewer than *t* reveal nothing); commitments are computational (SHA-256) | public weights multiply shares | nothing for commitments and complaints; checking tallier sums on chain is deferred (122-bit products) | enough colluding talliers can open ballots; talliers must be online at close |
| **Homomorphic encryption** (Helios-style ElGamal) | yes | **no**: a quantum computer can later decrypt the archived ballots | works | elliptic-curve arithmetic native | breaks the security rule |
| **Lattice encryption** (e.g. Epoque, T-EVOLVE) | yes | yes, in theory | works | large proofs; new verifier native | research-grade, heavy in a browser |
| **Anonymous tokens with nullifiers** (Semaphore-style, using STARK proofs) | yes, and ballots are public but unlinkable | yes (STARKs are hash-based) | weight must be split into unit tokens; liquid delegation is hard | STARK verifier native | large build; a weight can identify a voter |
| **Trusted tallier** (one agent sees all) | yes, but only from outsiders | yes | works | nothing | one party sees every vote |

The rvote discussion from 2020 ([issue 18](https://github.com/rhovision-org/rvote/issues/18)) listed Helios, ThreeBallot, functional encryption and a trusted committee. The secret-shared tally is the committee idea, made so no single member learns anything.

## Recommended design: the secret-shared tally

Each ballot is split into Shamir shares for a committee of *n* talliers, and any *t* of them can open the **totals**. Fewer than *t* learn nothing about any ballot from their shares, given the assumptions in *Guarantees and limits*. The suggested default is 2 of 3. All arithmetic is mod the prime 2^61 − 1. A smaller field would let a voter search for a challenge that hides a bad ballot.

**How a vote runs**

1. **Open.** The issue records the committee and each tallier’s post-quantum public key (ML-KEM-768). The secret setting is fixed when the issue opens and can’t change after the first ballot.
2. **Encode.** The browser turns the choice into a vector of 0s and 1s: one cell per option for approval, one cell per ranking for ranked, one cell per bin for estimate.
3. **Split.** Each cell is split into *n* Shamir shares. The browser also makes a Prio-style validity proof, split the same way, so talliers can check each cell is 0 or 1 without seeing it.
4. **Commit on chain.** The signed deploy stores one salted SHA-256 commitment per tallier under the voter’s address. This is the record that they voted. A re-vote replaces it.
5. **Deliver off chain.** Each share and salt is encrypted to its tallier and sent through the room, or held by the room daemon until the tallier is online. Nothing encrypted goes on chain, so breaking ML-KEM later would reveal nothing from the chain.
6. **Close.** The roll is fixed. `rho:gov:resolveWeights` runs as today, with the voters who committed as the direct voters, so delegation and trust weights stay public and unchanged.
7. **Sum.** Each tallier checks its shares against the commitments, runs the validity check with the other talliers, multiplies each share by the voter’s public weight, and publishes one sum per cell.
8. **Open totals.** Anyone combines any *t* tallier sums into the weighted totals. With *n* > *t* every subset must agree, so a lying tallier shows up as an inconsistency, and when *n* ≥ *t* + 2 a possible suspect is suggested. This holds under the assumptions in *Guarantees and limits*: it is detection, not definitive attribution, and *n* − *t* + 1 or more talliers lying together go unnoticed.
9. **Decide.** The totals go to the existing `rho:gov:tally` (see the rholo section), and the result is recorded as today.

**Complaints without losing secrecy.** If a tallier says a share never arrived or didn’t match, the voter can publish that one share and its salt. One share reveals nothing when *t* ≥ 2, so the dispute is settled in public at no cost to the voter’s secrecy.

**Re-voting.** The latest commitment counts. This allows changing one’s mind while the issue is open. It also weakens vote buying, since a sold vote can be changed afterwards.

**Modes**

| Mode | Encoding | What becomes public |
| --- | --- | --- |
| Approval | one 0/1 cell per option | weighted approvals per option |
| Ranked (IRV) | one-hot over full rankings, up to 5 options (120 cells); more options are not supported yet | weighted count per ranking, which IRV then runs on |
| Estimate (median) | one-hot over bins the opener sets | a weighted histogram, and the median bin |
| Consent | one 0/1 “I object” cell | how many object; the reasons go through anonymous ideas |

**Who the talliers are** is a group setting: members elected for the issue, members drawn at random from the roll using the block hash, or an agent the group runs. Talliers learn who voted, which is public anyway, and nothing about choices unless *t* of them collude.

## Small groups and weights

No cryptography can hide what the totals themselves reveal, so the app has to warn about it and offer to publish less.

- **Unanimity reveals everyone.** If all 4 voters approve A, everyone knows how each voted. In a group of 3, a 2–1 split tells the losing side’s supporter who they are.
- **Distinct weights reveal voters.** Trust weights run from 1 to 6 (`1 + level`). If only one member has weight 6 and A’s total is 6 more than its count, that member chose A. Delegated weight makes this worse, since a delegate’s weight is visible.
- **Ranked and estimate modes reveal more**, because a per-ranking count or a histogram has many cells, and each nearly-empty cell points at a voter.

Three ways to publish less, each a group setting:

1. **Winner only.** Talliers jointly compute only which option won, not the totals. This is the strongest option, but nobody can audit the margin, and the talliers need a comparison protocol between them, which is more work to build.
2. **Equal weights for secret votes.** The weight setting from #498 (`/gov weights equal`) removes the weight leak at the cost of trust weighting.
3. **Minimum group size.** Below a size the group sets (suggested 5 voters), the app warns that the totals may show how people voted. It still allows a secret ballot.

The ballot screen should say plainly what is hidden and what isn’t, for example “Your choice is secret. That you voted, and your weight, are public. With 3 voters, the totals may show how you voted.” This follows rhogov’s rule that a claim in the copy names what enforces it.

## Settings per group

Each setting has a light default, and the settings used are recorded on the issue so a recount knows the rules. The defaults follow Jim’s principle of maximum autonomy and choice (2026-12-24). Where a default was open, it is the one that leaves voters and groups the most freedom: every mode is offered, voters can reveal their own choice, and nothing is hard-blocked when a warning will do.

| Setting | Values | Default |
| --- | --- | --- |
| Ballot | open · sealed · secret; the group picks per issue | open; sealed and secret offered when an issue is created |
| Reveal my own vote | any voter, in sealed or secret mode, may publish their own choice | allowed |
| Committee | *t* of *n*, any size the group sets | 2 of 3 |
| Talliers chosen by | election · random draw from the roll · named agent, all allowed | random draw |
| What is published | totals · winner only | totals |
| Weights in secret votes | the group’s weight rule · equal | the group’s rule, with a warning when weights can identify voters |
| Small groups | a warning below a number the group sets, never a block | warn below 5 voters |
| Delegates | each delegate chooses whether to vote openly; their delegators see that choice and can re-delegate | delegate’s choice |
| Delivery to talliers | ML-KEM · direct WebRTC | ML-KEM, WebRTC allowed (design exception concurred on #504; implementation under review) |

The integrity layer stays rigid. Commitments are checked, one ballot per address, the roll at close, complaint handling and the cross-check between tallier subsets. None of these are settings.

## What rholo can check on chain

The design needs no new rholo native. Everything the chain checks uses natives it already has.

| Check | How | Native |
| --- | --- | --- |
| The voter is on the roll, one ballot per address | the deployer's address, derived in the contract as today | `rho:rev:address` |
| A share delivered to a tallier matches what the voter committed | hash of the share and salt equals the stored commitment, used for complaints | `rho:crypto:sha256Hash` |
| The tallier sums agree | anyone checks the published sums with `openTotals`; on chain this needs 122-bit products, so it stays off chain in the first version | none yet |
| Weights | unchanged; committed voters are the direct voters | `rho:gov:resolveWeights` |
| The result | totals become synthetic ballots: one entry per option or ranking, weighted by its total | `rho:gov:tally` |

The last row reuses the existing tally unchanged. For example, ranked totals become `{"rank:B>A>C": ["B","A","C"], …}` with weight equal to that ranking's count, and IRV runs as it does now. This still has to be checked against `tally_ranked` in rholo's `qucalc` crate before anyone relies on it.

The chain **cannot** check that a tallier summed honestly. It only sees the result: inconsistent subsets, or a complaint the voter wins. It also can't check the validity proofs, which the talliers run among themselves. A native to do that would be a rholo decision under its contribution policy. It isn't needed for a first version.

## Decisions

Applying “maximum autonomy and choice” settles four of the six questions. Jim then asked for the other two to be decided by collective intelligence and decision support best practice (2026-12-24).

**Settled by the principle**

1. **Secret tally or sealed only?** Offer all three ballots (open, sealed, secret) and let each group choose per issue.
2. **Should delegates vote openly?** Each delegate chooses. Their delegators can see whether a delegate votes openly and re-delegate if they want to watch. Nobody is forced either way.
3. **Who picks the talliers?** The group, from election, a random draw, or a named agent, all allowed. Random draw is the default because it needs no extra step.
4. **Vote buying.** A voter may prove or publish their own vote. That is their choice, and re-voting until close softens selling. Small groups get a warning, not a block.

**Decided by best practice**

5. **ML-KEM for delivering shares: a narrow, documented exception.** It is used only to encrypt shares sent to talliers. It never signs anything, never touches tokens, dyncap or the vault, and nothing it encrypts goes on chain. SECURITY.md gets an entry like the one for sealed ideation. Because it bends the hash-only rule, it needed Aria’s concurrence, under the team norm of seeking concurrence: he concurred with the narrow design exception on #504 (2026-12-25). That is not approval of the implementation, which is experimental and off by default. It would come from `@noble/post-quantum` until browsers offer ML-KEM in WebCrypto. Direct WebRTC delivery stays allowed.
6. **Group default ballot: open.** Sealed and secret are offered when an issue is created. Open needs no committee, so a new group can vote at once, and the choice of secrecy stays with the group.

## Testing the EIES result

The three ballots make the EIES warning testable: *anonymity raises participation and lowers commitment*. Sealed and secret differ only in whether choices are named after close, so the trial can also separate **independence** (sealed) from **anonymity** (secret).

The design builds on `docs/trials.md`: ballot type replaces “sealed submissions against open ones” as the anonymity factor, the silent observer and pre-registration stay required, and everything else is held fixed.

| Arm | During the vote | After close | Prediction (pre-registered) |
| --- | --- | --- | --- |
| Open | choices visible | choices named | lowest participation, highest commitment |
| Sealed | hidden | choices named | less herding than open; commitment close to open |
| Secret | hidden | only totals | highest participation and dissent; lowest commitment |

**What is measured**

- **Participation**: turnout per issue, ballots changed before close, and how evenly contributions spread (the quiet members’ share).
- **Dissent**: the share of weight against the eventual winner, from the totals.
- **Commitment**: named actions after the decision, such as council commitments taken up and used, tasks done by their deadline, and reversals or re-opened issues within a set window.
- **Quality**, where the task has a checkable answer: estimate error against the true value, or hidden-profile tasks where the best option is known only by pooling.

**Protecting the secret arm**

- The observer records totals, turnout and named commitments, but **never ballots or shares** in a secret arm. Today `trials.md` says an observer “holds every message and every ballot”, so this needs a secret-arm mode.
- Commitment is measured from what people do under their own names, never by linking it to a hidden ballot. Asking “did you vote for it?” is not allowed, since it would expose a vote.
- A secret arm needs at least 5 voters. The trials doc’s three-person rooms would let the totals reveal each vote, so the secret arm runs with larger rooms, and room size is recorded for all arms.
- The trial can run without the chain. The same commitments and tallier sums can be room-signed records, and the chain stays off as `trials.md` defaults.

**Kill condition.** The EIES prior fails here if the secret arm does not beat open on participation, or does not fall below it on commitment, by more than the spread between rooms within each arm. Either outcome is a finding and gets reported.

## Suggested order of work

Each step is its own PR, after these decisions.

1. Extend Issue/5’s sealed round from estimate and args to approval and ranked. This is small and hash-only.
2. Secret tally for approval with equal weights, 2 of 3, totals published.
3. Add trust and delegated weights, then ranked, estimate and consent.
4. Winner-only publishing and the small-group warnings.

## Sources

- [rvote issue 18: secret ballot stretch goal (2020)](https://github.com/rhovision-org/rvote/issues/18)
- [Prio: Private, Robust, and Scalable Computation of Aggregate Statistics, Corrigan-Gibbs and Boneh, NSDI 2017](https://arxiv.org/pdf/1703.06255.pdf)
- [Secrecy and Verifiability: An Introduction to Electronic Voting (2026 survey, on everlasting privacy)](https://arxiv.org/pdf/2602.12398)
- [Lattice-based voting with post-quantum verifiability and everlasting privacy (IACR 2021/304)](https://eprint.iacr.org/2021/304)
- [T-EVOLVE, threshold lattice e-voting (IACR 2026/2500)](https://eprint.iacr.org/2026/2500)
- [Chromium intent to add ML-KEM to WebCrypto (June 2026)](https://groups.google.com/a/chromium.org/g/blink-dev/c/TF8y175J3YU)
- In the repos: `quantum-os/packages/browser/src/rgov-core.js` (Issue, `councilSeal`), `rhogov/src/chain/gov.ts` (`standingProgram`), `rholo/rholang/src/system_processes.rs` (natives), `quantum-os/SECURITY.md`, `quantum-os/docs/trials.md`, `quantum-os/Room_Best_Practices.md`.

