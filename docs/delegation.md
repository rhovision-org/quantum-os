# Delegating tasks and decisions

**Built** ([what works now](#what-works-now)); what is left for later is at the end of [Order of work](#order-of-work). It covers handing a task or a decision to someone, for [#484](https://github.com/rhovision-org/quantum-os/issues/484). Jim, 26 December: "delegation is the main way things get done so it should be easy", with room to "work fast or have tighter controls in some issues or groups".

## The short version

1. **Someone proposes it:** "Ana to book the hall by Friday".
2. **Someone else seconds it.** It is Ana's from that moment, and she can start.
3. **Anyone can object.** That stops it until the objection is settled.

Two taps from two people get something moving, and one tap stops it.

## What works now

- The **Delegate** button and `/delegate`, at every tier; one card per item; **Who's doing what** in the sidebar.
- **Pass it on.** Whoever was asked can ask someone else, before or after saying no. The card offers the person who asked first, then the person that one delegates their vote to in the group, then everyone else. It stays with the first person until the new one, or another person, agrees.
- `/delegate second | object | withdraw | accept | decline | done | take [id] [text]`, `/delegate pass [id] <name>`, `/delegate change <id> <name> to <task>` and `/delegate list` do what the card's buttons do. The id can be left out when only one item fits.
- For a group, start with its name: `/delegate in Garden: Ana to plant beans`. The proposer and the person must both be members.
- Everything starts with **Second**, unless the group has chosen otherwise. In a room without a group, `--go` starts an item at once.
- **A group can choose how its delegations start:** `/gov delegating go | second | wait [2h] | vote`. An admin records it, or a group vote does, the same way as [how votes count](../Governance.md). The group's card shows it.
- **With `vote`, each delegation opens a group vote** with the answers Yes and No, and it is assigned when that vote closes on Yes. Passing it on or changing it needs a new vote.
- **With `wait`, an item starts only after a set time with no objection,** counted from the first person to agree. The card says when. The time is a day unless you say, for example `wait 2h` (`30m`, `2h`, `3d`; up to 30 days). A group vote on the setting always means a day; an admin can record another time where the group lets an admin set its rules. Any item can have it, in a group or not: `/delegate Ana to sell the van --wait 3d`.
- **Any group item can be put to a vote,** whatever the setting: *Put it to a vote* on the card, `/delegate vote [id]`, or `--vote` when proposing. The vote settles it, objections included. A no refuses it; *Vote again* asks again, and the latest answer counts from then on.

**When things cross.** Two people can act before they hear from each other. Every browser settles it the same way:

- The person's own answer is one of yes, handed back or finished. Finished beats handed back, which beats yes.
- Finished stands against an objection made after it. An objection made before it, and still standing, keeps it stopped.
- A changed proposal takes over only once it is itself agreed. Until then the old one keeps its status. It counts as a change only from the proposer or the person named, or from anyone once it has been handed back.
- **Only one version ever stands.** An item can be changed, passed on or taken over more than once at the same time. Whatever happened first counts: the item being finished, or one of its versions being agreed. Equal times go to the finish, then to the lower id. The rest say "another version of this stands", take no more answers and can't be recorded as a decision. The same rule applies to a version of a version.
- An objection to the version that stands stops that one. It doesn't bring back an older or a rival version. If the group votes that version down, the next one agreed stands.
- **An item that waits** starts when its time is up. An objection made before that and still standing means it never started; if it is withdrawn, the item goes by the original time. An objection after that stops it like any other. Finished work counts from the start, not before.
- **A vote counts from the moment it closes,** by the clock of whoever closed it, not from when it was opened. Until then nothing changes. A tie, or a vote nobody answered, changes nothing either: the item stays as it was, and anyone can put it to a vote again.
- **Finished work stays finished when the group votes no later,** whichever way it was agreed. Every closed vote is kept with the item and can't be removed or replaced while the item is there, so the yes it was done under still counts for it. A no that closed before the finish, or at the same moment, does count, until a later yes. Work not finished by then is refused.
- A browser that hasn't yet heard of an earlier agreement shows what it knows, and corrects itself when it does. A decision someone recorded in between stays in Decisions until it is removed there.
- Times are each person's own clock, so "before" and "after" are only as good as those clocks.

**Who is speaking.** A live message counts only for the person who sent it. A browser that joins also gets what the others hold; that counts only for people who aren't there to speak for themselves, and the card says "passed on by others". Membership is checked when a message arrives, so leaving the group later doesn't undo what someone agreed to.

**What it is worth.** These are ordinary room records of who agreed to what, for coordinating. They aren't signed for outsiders and shouldn't be treated as formal group decisions.

**What it doesn't do yet.** A group can't mark some decisions as never to be handed over, and an item has no end date of its own; both can be written in the wording or objected to.

The rules are in [`delegation.ts`](../packages/browser/src/delegation.ts), and [`delegation.test.mjs`](../packages/browser/test/state/delegation.test.mjs) checks them.

## Two kinds, one card

| | Task | Decision |
|---|---|---|
| Example | "Ana to book the hall" | "Ana to choose the hall, under $300" |
| It ends when | Ana marks it done, with a note or link if she likes | Ana picks the answer, which becomes the group's decision |
| What is kept | who did it, and who proposed and seconded it | the same, and the answer reads "decided by Ana for the group" |

A decision can list the allowed answers. Then Ana can pick only one of those. Any other limit, such as a budget, is part of the wording for people to judge; the app doesn't enforce it.

This is different from assigning your own vote to someone (`/gov delegate`), which moves only your vote.

## How it moves

| Now | What happens | Then |
|---|---|---|
| Proposed | a second person agrees; that can be Ana herself | Assigned |
| Proposed or assigned | Ana declines or hands it back | Open for someone else |
| Proposed or assigned | someone objects, with a reason if they give one | Stopped |
| Stopped | the objection is withdrawn | back to where it was |
| Stopped | the proposer changes it | a new proposal, linked to the old one |
| Any of these | someone puts it to a group vote | the vote settles it, objection included |
| Assigned | Ana finishes or decides | Done |

- **You can propose yourself.** "I'll book the hall" needs only one other person to second it.
- **Ana needn't accept first.** Seconding assigns it, as Jim described. The card shows whether she has said yes, and she can decline at any time.
- **An objection stops it; it isn't a permanent veto.** Any member can take it to a vote, and the vote decides.
- **Stopping doesn't undo what is done.** Work already done stays done. A decision Ana already made stands until the group makes another, which anyone can ask for.
- **Passing it on** is a new proposal by Ana, linked to hers, and follows the same steps. She can pass it to anyone who could have been asked, including back to whoever asked her. The person she asks can pass it on too.

## Faster or tighter

Each group picks how its delegations start, and one item can be made tighter than the group's setting.

| Setting | It is assigned when | Good for |
|---|---|---|
| **Go** | it is proposed; an objection stops it | small teams that trust each other |
| **Second** (default) | one other person agrees; an objection stops it | most things |
| **Wait** | it is seconded and a set time passes with no objection | when people need a chance to see it |
| **Vote** | the group votes for it | money, hiring, anything hard to undo |

The setting is fixed on each item when it is proposed and shown on its card. The group changes it the way it changes its other rules (`/gov weights by admin|vote`). A group can only be loosened by the group: one person can't pick **Go** for an item in a **Vote** group. Any person can make one item tighter, and it keeps that wait or vote when it is changed or passed on.

## Where people meet it

- **A Delegate button** in the toolbar at every tier, which asks who and what. Typed: `/delegate Ana to book the hall`, `/delegate Ana decides the hall | Oak Room, Library`.
- **On a closed vote or a recorded decision:** "Who will do this?" (👉 in the list of decisions) puts the request in the box with the wording filled in, so only the name is left to type. It isn't offered where there is nothing to carry out: a tie, a "No", or a vote on a group's rule, a rating or a hand-over.
- **On an open issue:** "Let someone decide", so the group can hand it over instead of voting. The box is filled in the same way. The issue itself stays open and can still be voted on.
- **What these don't do.** They only fill in a request, which then follows the usual steps. The item isn't linked back to the vote, decision or issue it came from. From the list of decisions it is always the room's, even when a group made the decision; put `in <group>:` first to make it the group's.
- **One card per item,** with the buttons that apply to you: Second, Object, Accept, Decline, Done.
- **A list in the sidebar:** yours first, then what waits for a second, then what is stopped.

It works in a room with no group, where anyone present can propose, second or object. In a group, only its members can.

## What it is built on

- **Shared state and joining:** the same attributed (dyncap) envelopes and join sync as groups and issues. Status is worked out from the set of things people said, not the order they arrived, so every browser agrees. A standing objection always wins over a second.
- **Voting:** ordinary group votes, linked to the item.
- **Proof:** like issues, an item isn't signed for outsiders by default. A signed version would be a new kind of record and would need its own review under [SECURITY.md](../SECURITY.md#architecture-decision-transferable-room-records-375--381).

**Limits.** In an ordinary item, someone who joins later has the word of the browsers that were there. "Wait" uses each browser's clock, so an objection that arrives at the very end can look late to some; it still stops the item. The app can't stop Ana acting outside it. An assignment gives her the group's say, not access to its money or keys.

## Measured in trials

Each item keeps its setting and its times, so a trial can compare the four: how long until someone starts, how many get done, how many are stopped, and how many are reversed. That fits the EIES question of how much structure helps a group.

## Order of work

1. **Built.** Propose, second, object, decline and done, for tasks and decisions, with **Go** and **Second**, the card, the button and the list.
2. **Built.** "Who will do this?" on closed votes and decisions, and "Let someone decide" on issues.
3. **Built.** **Vote** and **Wait**, set per group and per item.

Later, each on its own: assigning to a connected group or to a bot whose owner allows it, reminders, signed items, items on a chain, and revocable access ([#107](https://github.com/rhovision-org/quantum-os/issues/107)).
