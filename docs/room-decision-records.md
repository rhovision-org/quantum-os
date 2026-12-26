# Room decision records

**A design for review, not a shipped feature.** The checking code exists and is tested ([`room-decision.ts`](../packages/browser/src/room-decision.ts)), but nothing in the app calls it: no vote is signed this way today. This is step 7 of [#484](https://github.com/rhovision-org/quantum-os/issues/484). It uses the scoped Ed25519 exception recorded in [SECURITY.md](../SECURITY.md#architecture-decision-transferable-room-records-375--381).

## What it is for

Someone who missed a group's vote can recount it in their own browser and see which parts are proved. Today they have only what another peer hands them: a closed poll carries ballots by peer ID, and nothing in it shows who cast them. A decision made on a chain can already be checked with `/gov chain check`.

## The records

Three new kinds of signed record, beside the group's [membership records](../packages/browser/src/group-membership-core.mjs), which are already signed:

| Record | Signed by | Says |
|---|---|---|
| question | the person who asks | the group, the poll, the wording, the method, and the asker's admission receipt |
| ballot | each voter | the question's signature, the choices, a sequence number, and the voter's admission receipt |
| closing | the person who asked | the options, the signatures of the counted ballots, the roster's digest, the weights, how it was counted, and the result |

- **What is bound:** every record carries its kind, version, group and poll. Its signature also covers a scope made from a hash of the room, so the record never carries the room's capability.
- **Which key signs:** the voter's group seat key, so a ballot belongs to one admitted seat. The scope differs from membership's, so a signature on one can't be used as the other.
- **The group's id is the anchor.** It is a hash of the founder's key and a nonce, so a reader who knows the id can check the founding record and replay the membership from there.

## What the reader is told

| Report | Meaning |
|---|---|
| **proved** | The votes, the members and the result were all recomputed from signed records. |
| **partly** | It adds up, but the report lists what rests on the closer's word. |
| **contested** | This browser holds a signed record that disagrees, such as a second closing. Neither is chosen. |
| **invalid** | It doesn't check, with the reason. |

A report also names any member whose signed vote this browser holds but the closing didn't count. There is no trusted clock, so it can't say whether that vote was late or left out.

**What rests on the closer's word in version 1:** any vote its voter didn't sign, a linked group's ballot, and the weights when the group counts by trust or with assigned votes. Ratings and delegations aren't signed records yet, so those weights can't be recomputed.

**Checked and reported stay apart.** Only a proved decision has a verified outcome. Otherwise the report gives the signed votes for each option, one each, which are checked, and separately the outcome and weights the closer reported, which are not.

"Proved" is about the records shown. It does not mean the record is complete, that the closing was final, who a person is, or that they voted freely.

## Replay, migration and compromised keys

Each row marked *tested* is a case in [`room-decision.test.mjs`](../packages/browser/test/room-decision.test.mjs).

| Case | What happens | |
|---|---|---|
| A record is moved to another room, group, question or seat | invalid | tested |
| A vote, weight or result is altered, or someone is counted twice | invalid | tested |
| The closer leaves a vote out | The record alone still reads proved. Anyone holding the signed vote sees that it wasn't counted. | tested |
| The closer signs two closings | contested for anyone who holds both | tested |
| A member leaves after the decision | The decision still checks: the closing pins the roster it was counted over. | tested |
| A key was removed before the decision | It can't vote in it. | tested |
| A voter's key is stolen after the closing | It can't change the result: the closing pins the ballots. | tested |
| The closer's key is stolen | A rewritten closing is contested where the first one is held. A reader with neither can't tell. | tested |
| The closer uses an older membership list, hiding a later change | Not detected from the bundle alone. | limit |
| A version this browser doesn't know | invalid, never read as version 1 | tested |
| Decisions closed before this ships | They stay as they are: "as this browser saw it". Nothing is signed after the fact. | rule |
| Groups from before signed membership | Their first members were never signed for, so version 1 doesn't check them. | limit |

**Changing a key.** A seat's key comes from the member's identity seed, so a new key means a new identity: an admin removes the old seat and invites the new one. Old decisions keep the old key.

**Checkpoints.** For a reader who holds neither closing, the way to tell a rewritten one is a digest kept elsewhere: by another member, or on a chain. Recording one is optional and is not part of version 1.

## Cost

Measured with the test's last case, in Node on a cloud machine. A phone will be slower.

| Members, all voting | Whole bundle | Closing alone | Time to check |
|---|---|---|---|
| 5 | 9 KB | 1.6 KB | 15 ms |
| 30 | 50 KB | 6.5 KB | 84 ms |
| 100 | 165 KB | 20 KB | 280 ms |

One signed ballot is 0.6 KB. The signaling server's frame cap is 256 KB, so a group well past 100 needs its bundle sent in parts. A post-quantum signature of 8 KB or more would put 100 ballots over the cap by themselves, which is a cost for the separate evaluation to weigh.

## Inside the room only, for now

Membership records are signed under a scope that contains the room's capability. Someone outside the room can't check them without being given the capability, which would also let them in. So version 1 works for members who were away and people who join later, not for a group in another room. Checking from outside needs a membership record under a hashed scope, signed anew by the members, and is a later version. Step 12 (associations) needs it only for groups in different rooms.

## Choices

1. **Signing is each voter's choice.** A signed ballot is lasting proof of how someone voted, and anyone who has it can show it to others. An unsigned vote counts the same, and the report says how many were unsigned. Aria's review asks that signing be off until the voter, told what it means, turns it on. *Not settled: Jim has the question.* No vote is signed before it is.
2. **Openness still applies.** A question that isn't open to non-members would keep its bundle among the members, as `/gov release` does now. This is a rule the app follows, not something signatures enforce.
3. **Order of work.** Sign questions, ballots and closings, with a "check this decision" button on the closed card; then signed ratings and delegations, so weights are proved too; then checking from another room.
