# Associations of groups

**Design, not built.** This is step 12 of [#484](https://github.com/rhovision-org/quantum-os/issues/484). What already works is marked below; the rest is a proposal.

## What it is

An association is an ordinary group whose voters include other groups. Each group decides a question its own way, and its answer counts as one vote in the association. There is no new kind of object, role or voting method: whatever a group can do, an association can do, including rating something.

## What already works

Steps 9 and 10 of #484 built the voting ([Governance.md](../Governance.md)):

1. Someone starts a group for the association, turns on `/gov outside on`, and each side runs `/gov connect`.
2. A member of the association asks each group with `/gov ask <issue> to <group>`.
3. Each group votes with `/gov answer <question>`, and an admin releases the result with `/gov release`.
4. Each answer is one linked vote in the association. It has the group's own weight (1 when votes are equal), plus the votes of any members who delegated to that group.

A question one group asked can't be asked onward, so there are no chains or loops.

## What is missing

The association takes each answer on the word of the admin who released it. Even when the association's own issue is signed, `/gov check` lists each group's answer as an unsigned vote and doesn't say whose it was. So an association's decision can never read as proved.

## The proposal

**Let the check follow each answer back to the group's own signed decision.**

1. **The closing names its linked votes.** A second version of the signed closing lists, for each linked vote, the group's id, its choices, its weight, and the signature of that group's own signed closing if there is one. Version 1 closings are still read as they are now.
2. **The check goes one level down.** `/gov check` on an association's issue runs the existing check on each group's decision too, using the records already in this browser. It confirms that the group's proved result is the one that was counted.
3. **The report names each group.**

| The group's answer | How it reads | Does it count? |
|---|---|---|
| Comes from a signed issue that checks as proved | proved | yes |
| Comes from a signed issue that is only partly proved | partly, with the reasons | yes |
| Comes from an ordinary issue | the group's word, not checked | yes |
| Its members' votes aren't open to the reader | this group keeps its votes private, not checked | yes |
| Its signed decision says something else than what was counted | doesn't match: the association's decision is invalid | it was counted wrongly |

The association's decision is **proved** only when its own votes, every linked answer and every weight are proved. Otherwise it reads **partly**, and says which groups' answers are missing proof.

4. **A group can answer with a signed issue.** `/gov answer <question> signed` opens it, as `/gov vote … signed` does today. An ordinary answer stays the default.
5. **Belonging is signed too.** Today a connection between two groups is ordinary room state. For the whole decision to be proved, the reader must also see that the group really was connected. So each side's `/gov connect` also makes a small signed record, by an admin whose role comes from the group's signed membership. Until both records are there, "this group was connected" stays on the asker's word, and the decision reads partly.

### History stays as it was

- **The closing pins what it relied on:** each side's connection record and each group's own closing, by signature, as it already pins the association's membership records. The check reads those, never the connection or the members as they are today.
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
- **Someone in two of its groups takes part in both answers.** Each group's answer is its own decision, so this isn't hidden or corrected.

## Limits

- **One room, for now.** Every group has to be in the same room, because signed membership can be checked only there ([why](room-decision-records.md#inside-the-room-only-for-now)). Answers relayed from another room still count, as the group's word.
- **Trust weights and delegated votes** aren't signed yet, so an association that counts by trust, or an answer that carries delegated votes, reads partly.
- **Chain decisions.** `/gov chain check` already recounts one. Linking an association's vote to it needs the group's contract address and the block in the closing, and is left for later.
- **A proof covers the records shown.** It can't show that everyone took part, that every group was asked, that an answer wasn't left out, or that the groups have different members. The report lists connected groups whose answer wasn't counted when this browser holds one.

## Order of work

The two new record formats extend the exception in [SECURITY.md](../SECURITY.md#architecture-decision-transferable-room-records-375--381), so they are reviewed separately, with the code.

1. The second version of the closing, `/gov answer … signed`, the one-level check and the report, with a test in a real browser: two groups and an association in one room.
2. Signed connection records.

Checking across rooms, signed weights and chain-backed answers come after, each on its own.
