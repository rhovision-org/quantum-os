# Associations of groups

Several groups can decide something together, and anyone in the room can check how. This is step 12 of [#484](https://github.com/rhovision-org/quantum-os/issues/484).

## What it is

An association is an ordinary group whose voters include other groups. Each group decides a question its own way, and its answer counts as one vote in the association. There is no new kind of object, role or voting method: whatever a group can do, an association can do, including rating something.

## Using it

The voting is the one connected groups already have ([Governance.md](../Governance.md)):

1. Someone starts a group for the association, turns on `/gov outside on`, and each side runs `/gov connect`.
2. A member of the association asks each group with `/gov ask <issue> to <group>`.
3. Each group votes with `/gov answer <question>`, adding `signed` if it wants its answer to be checkable, and an admin releases the result with `/gov release`.
4. Each answer is one linked vote in the association. It has the group's own weight (1 when votes are equal), plus the votes of any members who delegated to that group.

A question one group asked can't be asked onward, so there are no chains or loops.

## Checking an association's decision

When the association's issue is signed, `/gov check` follows each group's answer back to that group's own signed decision.

1. **A group can answer with a signed issue.** `/gov answer <question> signed` opens it, as `/gov vote … signed` does. An ordinary answer is the default. The signed answer names the question it answers, by signature, so an older decision with the same wording can't stand in for it.
2. **The closing names its linked votes.** Version 2 of the signed closing lists, for each linked vote, the group's id, its choices, its weight, the signature of that group's own signed closing if there is one, and the signatures of both sides' connection records. An issue with no linked votes still gets a version 1 closing.
3. **Connections are signed.** `/gov connect` and `/gov disconnect` also make a small signed record, by an admin whose role comes from the group's signed membership. Groups that connected before this can run `/gov connect` again to sign it.
4. **The check goes one level down**, using the records already in this browser, and the report names each group.

| The group's answer | How it reads | Does it count? |
|---|---|---|
| Comes from a signed issue that checks as proved | proved by its own signed decision | yes |
| Comes from a signed issue that is only partly proved | partly proved, with the reasons | yes |
| Comes from an ordinary issue | the group's word | yes |
| Its votes aren't open to the reader | not checked: the group keeps its votes private | yes |
| Its records aren't in this browser, or don't check from what is | not checked, with the reason | yes |
| The group signed two different closings | contested, and so is the association's decision | yes |
| Its signed decision says something else than what was counted, or is for another question | the association's decision doesn't check | it was counted wrongly |

The association's decision is **proved** only when its own votes, every linked answer and every connection are proved, and each vote weighs one. Otherwise it reads **partly**, and names what is missing.

### History stays as it was

- **The closing pins what it relied on:** each side's connection record and each group's own closing, by signature, as it already pins the association's membership records. The check reads those, never the connection or the members as they are today. The connection must be signed by someone who was an admin when the decision closed; if that admin had left, another can run `/gov connect` again.
- **Disconnecting later changes nothing already decided.** It is a newer record, which ends the connection for questions closed after it. An earlier decision still checks, and the report can add that the groups are no longer connected.
- **Connecting grants no membership.** It doesn't admit anyone to either group, give them a seat or let them vote there. It only lets one group's released answer count as one linked vote.
- **There is no trusted clock.** If this browser holds a disconnection that the closing doesn't mention, the report says so, and can't say which came first.

### Four kinds of evidence, kept apart

| Kind | Meaning |
|---|---|
| verified | recomputed here from signed records |
| reported | someone's word, shown with whose |
| private or missing | the group keeps its votes private, or this browser doesn't hold the records; the report says which |
| contradictory | signed records held here disagree; neither is chosen |

Only verified evidence makes a decision proved. The other three are never merged into it or into each other.

## Choices

- **Signing stays opt-in.** The association's issue is signed only if its asker chooses that. Each group separately chooses whether its answer is signed. The association can't require it.
- **An unproved answer still counts, with its label.** The default is permissive. A group that wants to count only proved answers could be given that setting later, if someone asks for it.
- **A group's privacy setting wins.** If a group doesn't show its votes to outsiders, its answer is never shown as proved to them. The browser says so rather than showing the votes.
- **People can still vote in an association directly.** Whether it is for groups only is up to its members, and the app doesn't enforce it.
- **Someone in two of its groups takes part in both answers.** Each group's answer is its own decision, so this isn't corrected.

## Limits

- **One room, for now.** Every group has to be in the same room, because signed membership can be checked only there ([why](room-decision-records.md#inside-the-room-only-for-now)). Answers relayed from another room still count, as the group's word.
- **Trust weights and delegated votes** aren't signed yet, so an association that counts by trust, or an answer that carries delegated votes, reads partly.
- **Chain decisions.** `/gov chain check` already recounts one. Linking an association's vote to it needs the group's contract address and the block in the closing, and is left for later.
- **A proof covers the records shown.** It can't show that everyone took part, that every group was asked, that an answer wasn't left out, or that the groups have different members. The report lists connected groups whose answer wasn't counted when this browser holds one.

## Evidence

The `association:` cases in [`room-decision.test.mjs`](../packages/browser/test/room-decision.test.mjs) cover each row of the table, a later disconnection, and connection records from a stranger or a member who isn't an admin. [`signed-issue.spec.mjs`](../packages/browser/test/ux/signed-issue.spec.mjs) runs two groups in one room, with someone who joins after the asker has left.

## Still to come

Checking across rooms, signed ratings and delegations, and answers backed by a chain decision, each on its own. The two record formats are inside the exception in [SECURITY.md](../SECURITY.md#architecture-decision-transferable-room-records-375--381).
