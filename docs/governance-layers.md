# Governance layers: integrity vs. group choice

**Status: proposal for team concurrence.** Nothing here is built yet. It records
the rule for reviewing governance PRs, the team's working norms, and the open
decisions that need concurrence before the
[Council](https://github.com/rhovision-org/rhogov/pull/141) and charter PRs merge.
Parent: [Governance.md](../Governance.md). The detailed audit is
[quantum-os#442](https://github.com/rhovision-org/quantum-os/issues/442).

## The two-layer rule

1. **Integrity is rigid.** This layer covers signature verification,
   anti-tampering, append-only audit records and deterministic contract
   execution. The system protects the integrity of *what* a group agrees to.
2. **How a group decides is the group's choice.** Quorums, deadlines, forecasts,
   frozen rolls and locked argument boards are not hardcoded into contracts or
   default flows. Each is an optional room or group setting with a lightweight
   default. For example,
   [quantum-os#435](https://github.com/rhovision-org/quantum-os/pull/435) imposes
   no turnout threshold and records `responded` against `eligible`.
3. **Choices are progressive and remembered only if wanted.** A simple room
   needs no configuration. A preset is saved per room or per user only when
   someone changes it.

Three things are kept apart. A **personal preference** remembered by one
browser may *suggest* a setting. A **room preset** is what a room offers by
default. The **policy committed by an authorized opening** is what binds a
round. A preference never changes a committed policy. Each round records the
policy it ran under, with its version, and an unknown or incompatible value is
refused, never silently replaced by a default.

## Cooperative work norms

These are taken from the team's *Guiding Cooperative Work Norms*. The last three
were added on 2026-12-15.

- [ ] We work, play and learn together
- [ ] We learn to guide ourselves
- [ ] We seek guidance and guide others
- [ ] We work in small, well-connected teams
- [ ] We value people over process
- [ ] We add value wherever we can
- [ ] We work out loud
- [ ] We have fun
- [ ] We respond to requests
- [ ] We delegate and take responsibility
- [ ] We express our concerns
- [ ] We reward each other
- [ ] We express consent, and object when something is not safe enough to try or does not fit the collective's goals
- [ ] We evaluate how well our activities work, and consider alternatives
- [ ] We resolve disputes
- [ ] We embrace change
- [ ] We seek concurrence before deciding: a decision is final once another team member concurs, or once a request has gone unanswered long enough
- [ ] We protect the integrity of what a group agrees to, and leave how it decides to the group
- [ ] We keep choices optional and lightweight: defaults for everyone, settings remembered only when someone wants them

## Open decisions

To concur, tick your box (A = Aria, P = Patrick, J = Jim) by editing this file or
commenting on the PR. A choice in this register is settled once two members'
concurrences are recorded. A box nobody ticks is not a concurrence.

Open: whether the team norm that an unanswered request can settle a decision
also applies to this register. Aria proposes it does not.

| Decision | Choice | A | P | J |
| --- | --- | --- | --- | --- |
| **Arguments board when consent starts** ([qos#436](https://github.com/rhovision-org/quantum-os/pull/436), [rhogov#150](https://github.com/rhovision-org/rhogov/pull/150)) | Stays open; a snapshot is recorded at start; freezing is opt-in | ☐ | ☐ | ☐ |
| | Frozen, as #436 does now | ☐ | ☐ | ☐ |
| | Stays open with no snapshot | ☐ | ☐ | ☐ |
| **Consent roll during the window** ([qos#435](https://github.com/rhovision-org/quantum-os/pull/435)) | Open; additions are logged in history | ☐ | ☐ | ☐ |
| | Frozen at start, as #435 does now | ☐ | ☐ | ☐ |
| **Objections after resolve or withdraw** ([qos#435](https://github.com/rhovision-org/quantum-os/pull/435)) | Final by default; a group can allow re-objecting | ☐ | ☐ | ☐ |
| | Always final, as #435 does now | ☐ | ☐ | ☐ |
| **Forecast before a Decide round** ([qos#432](https://github.com/rhovision-org/quantum-os/pull/432)) | A room setting, off by default | ☐ | ☐ | ☐ |
| | Required on every round, as #432 does now | ☐ | ☐ | ☐ |
| **Default charter rule** ([qos#299](https://github.com/rhovision-org/quantum-os/pull/299), [rhogov#120](https://github.com/rhovision-org/rhogov/pull/120)) | Simple majority of ballots cast, no quorum | ☑ | ☐ | ☑ |
| | More than half the roll votes, then strict majority (as now) | ☐ | ☐ | ☐ |
| | Consent: no outstanding objection, no turnout | ☐ | ☐ | ☐ |
| **Who can propose a charter handoff** ([qos#299](https://github.com/rhovision-org/quantum-os/pull/299)) | Any member proposes; admins sign | ☐ | ☐ | ☐ |
| | Admins only, as now | ☐ | ☐ | ☐ |
| **Leaving a group and delegations** ([qos#381](https://github.com/rhovision-org/quantum-os/issues/381), Group/5 in [qos#435](https://github.com/rhovision-org/quantum-os/pull/435)) | Drop delegations both ways, as Group/5 does now | ☐ | ☐ | ☐ |
| | Drop only delegations to the leaver | ☐ | ☐ | ☐ |
| | Keep delegations until their owners remove them | ☐ | ☐ | ☐ |
| **Custom charters** ([rhogov#137](https://github.com/rhovision-org/rhogov/pull/137)) | Allowed; the voluntary clause is required | ☐ | ☐ | ☐ |
| | Allowed freely | ☐ | ☐ | ☐ |
| | Built-in charter only, as now | ☐ | ☐ | ☐ |

**Settled 2026-12-25: default charter rule.** Jim chose a simple majority with no
quorum, and Aria concurred in
[quantum-os#442](https://github.com/rhovision-org/quantum-os/issues/442#issuecomment-8052537573). The
majority is by voting weight, including delegated votes: approval must outweigh
rejection. Aria's conditions are that the group can clearly see the default, that
a group can sign a different rule (including `majority-with-quorum`), that
abstentions are reported separately, that uncast or ineligible ballots are not
counted as votes, and that a preset never overrides the signed rule. This settles
the policy choice, not any implementation or rollout.

## One shape for optional settings

Each fix above has the same shape: an optional settings map whose defaults keep
simple rooms simple. The settings a round used are written into its record, so
anyone can see which rules applied. **Every default below is proposed** until
the matching decision above records two concurrences.

| Setting | Proposed default | Where it lives | Replaces |
| --- | --- | --- | --- |
| `freezeArgs` | off (snapshot only) | consent `start` argument; Council preset | the permanent board lock in #436 |
| `forecast` | off | room preset, carried in the invite link | the forced prompt in #432 |
| `charterRule` | the group's choice | charter field, committed in the reference | the `RULE` constant in #299/#120 |
| `rollPolicy` | open, additions logged | consent `start` argument | the roll frozen at start in #435 |
| `reobject` | false | consent `start` argument | final objections in #435 |
| `windowBlocks` | chosen by the opener, under a large ceiling | consent and sealed `start` | the 100-block cap |

Boundaries each setting must keep:

- **`freezeArgs` off (snapshot only).** The snapshot is a committed native
  digest of the board at start. An argument added after it is marked as late,
  measured against that digest. When freezing is on, the lock states its
  release condition, such as the consent round closing.
- **`charterRule`.** A majority ballot and reasoned consent need different
  evidence. A zero-objection consent outcome is never inferred from missing
  approval ballots. Each rule names its denominator, its eligible and
  participation counts, and its evidence model.
- **`rollPolicy` open.** The opening's provenance, effective membership and
  authority are kept separately. A departed member's history gives them no
  execution rights, and leaving never erases an outstanding objection.

The integrity layer stays exactly as built. That covers signer-derived identity,
sealed commit hashes, the append-only consent history, opt-in Issue/5 and
Group/5 installers, single-state-update atomicity, the charter's committed hash
and roll, and signed predictions bound to their close.
