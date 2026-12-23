# Levels and trust — from a child to the people leading

A room has to work for someone opening it for the first time, a child included, and for the people
who lead a group. QuantumOS does that with **two separate things**. Mixing them up is the easiest
mistake to make about this project.

| | **Level** | **Trust** |
|---|---|---|
| What it is | How much of the room is on your screen | How much weight your vote has in a group |
| Values | Simple, Advanced, Expert | 0 to 5 in each group |
| Who sets it | You, in **Settings → Experience** | Other members, with `/gov trust` |
| Where it lives | This browser | The group, as signed ratings |
| What it changes | What is shown | Your voting weight, `1 + level`, and who can censure whom |
| What it never does | Grant or remove a permission | Change what is on your screen |

So nobody earns Expert, and choosing Expert earns nobody's trust. The code keeps them apart:
[`tiers.ts`](../packages/browser/src/tiers.ts) holds levels and
[`gov.ts`](../packages/browser/src/gov.ts) holds trust.

## A path through the room

| You are | A good level | What you can do |
|---|---|---|
| New here, or a child | **Simple** | Talk, call, share files, answer a poll, add an idea to **Decide together** |
| Taking part in a group | **Advanced** | Join a group, vote, hand your vote to someone you trust, rate members |
| Leading a group | **Advanced** or **Expert** | Start a group, add members, open votes, answer for the people you vouched for |

This is a suggestion, not a ladder. A child may open Expert, and a group's admin may stay on Simple.
Every command works when typed at any level. A room link is a bearer capability, so choosing who a
child meets means choosing whom you give the link to. No level does that for you.

## Where trust starts

**Anyone can rate anything, freely.** A person or a bot can rate a person, a bot, a group, a file or a
claim. A rating is always that one rater's opinion.

**Your view is worked out from you:** your own ratings, and those of the people you trust, each step
counting for less. rholo's
[Building a trust network](https://github.com/rhovision-org/rholo/blob/dev/docs/src/qucalc/trust-network.md)
shows this running.

**A group's rating is what the group decided.** No number worked out from its admins' or members'
ratings is the group's opinion. A group should also be able to prove how it decided, so that others
can check it. How much it shows, and to whom, is the group's choice. An association of groups works the same way.

## What a room does today

`/gov trust` is narrower than that. It is one way to weigh a group's votes:

1. The group's admins count as level 5.
2. A member rates another with `/gov trust <member> <0–5>`. The rating counts for at most **one less
   than the rater's own level**. A member at level 0 cannot rate anyone until someone vouches for them.
3. Vouching is a stake. If a two-thirds quorum censures someone, the members who vouched for them
   lose standing too.

With no ratings in a group, everyone has the same vote. The first rating turns trust weights on for the
whole group: an admin's vote then counts 6 and an unrated member's counts 1. The full rules are in
[Governance](../Governance.md).

**So a level shown by `/gov` is not the group's opinion of someone.** It is worked out from the admins'
ratings, and no group decision stands behind it.

## Where FreeTrust fits

[FreeTrust](https://github.com/rhovision-org/FreeTrust) means *freedom to trust*: identity you own,
trusted through people you know. It is a map of capabilities, not a program. The parts are spread
over several projects:

| Part of FreeTrust | Where it is |
|---|---|
| Rate members and weigh a group's votes | Here, with `/gov trust` |
| Keep a group's ratings on chain | Here, with `/gov chain` ([RGov_Core](../RGov_Core.md)), and in [rhogov](https://github.com/rhovision-org/rhogov) |
| Compute trust levels on a node | rholo's [`rho:gov:trustLevels`](https://github.com/rhovision-org/rholo/blob/dev/docs/src/qucalc/extensions.md) |
| Prove who someone is across rooms and groups | [BYOID](https://github.com/rhovision-org/BYOID) |

Rating anything from your own room, group ratings that are decided and not computed, and a way to check
a group's process are planned in [#484](https://github.com/rhovision-org/quantum-os/issues/484). They
are not built yet.

## For developers

- Do not gate a level on trust, or trust on a level. A level is presentation, and
  [experience-tiers.md](experience-tiers.md) says how to register a new surface.
- Trust is not permission to read or write. Capabilities decide that ([SECURITY.md](../SECURITY.md)).
- A rating is one rater's opinion. It is not evidence that a statement is true.
- Never label a computed level as a group's rating. Show the group's decision, or say that it has not
  decided.
