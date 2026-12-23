# Levels and trust — from a child to the people leading

A room has to work for someone opening it for the first time, a child included, and for the people
who lead a group. QuantumOS does that with **two separate things**. Mixing them up is the easiest
mistake to make about this project.

| | **Level** | **Trust** |
|---|---|---|
| What it is | How much of the room is on your screen | How much weight a group gives you |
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

Trust starts with **one person or bot rating another**. Personal trust grows into group trust, and
group trust into the trust of an association of groups. The ratings stay the same and the starting
point grows: you, then your group's members, then the members of several groups. rholo's
[Building a trust network](https://github.com/rhovision-org/rholo/blob/dev/docs/src/qucalc/trust-network.md)
shows all three with one set of ratings, and which network suits each.

## How trust grows in a room today

A room starts one step later than that, from a group's admins:

1. A group starts with its admins at level 5.
2. A member rates another with `/gov trust <member> <0–5>`. The rating counts for at most **one less
   than the rater's own level**, so two strangers cannot lift each other. A member at
   level 0 cannot rate anyone until someone vouches for them.
3. Vouching is a stake. If a two-thirds quorum censures someone, the members who vouched for them
   lose standing too.

With no ratings in a group, everyone has the same vote. The first rating, from anyone, turns trust
weights on for the whole group: an admin's vote then counts 6 and an unrated member's counts 1. The
full rules are in [Governance](../Governance.md).

## Where FreeTrust fits

[FreeTrust](https://github.com/rhovision-org/FreeTrust) means *freedom to trust*: identity you own,
trusted through people you know. It is a map of capabilities, not a program. The parts are spread
over several projects:

| Part of FreeTrust | Where it is |
|---|---|
| Rate people and weigh a group's votes | Here, with `/gov trust` |
| Keep a group's ratings on chain | Here, with `/gov chain` ([RGov_Core](../RGov_Core.md)), and in [rhogov](https://github.com/rhovision-org/rhogov) |
| Compute trust levels on a node | rholo's [`rho:gov:trustLevels`](https://github.com/rhovision-org/rholo/blob/dev/docs/src/qucalc/extensions.md) |
| Prove who someone is across rooms and groups | [BYOID](https://github.com/rhovision-org/BYOID) |

**Two things in `/gov` do not fit that model yet.** Trust is counted from the group's admins, and a
member at level 0 cannot rate anyone, so a new person or bot cannot make the first rating.
[Visual RhoBuilder](https://github.com/rhovision-org/visual-rhobuilder/pull/11) models personal, group
and association trust with made-up people. Whether to change `/gov` is an open question in
[#482](https://github.com/rhovision-org/quantum-os/issues/482). The plan for rating people from your own
room, with private and fair defaults, is in
[#484](https://github.com/rhovision-org/quantum-os/issues/484).

## For developers

- Do not gate a level on trust, or trust on a level. A level is presentation, and
  [experience-tiers.md](experience-tiers.md) says how to register a new surface.
- Trust is not permission to read or write. Capabilities decide that ([SECURITY.md](../SECURITY.md)).
- A rating is one person's opinion. It is not evidence that a statement is true.
