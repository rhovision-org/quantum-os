# Room decision records

A formal issue can be opened as **signed**, so its decision can be checked later by someone who wasn't there. Issues are not signed unless the person asking chooses it. This is step 7 of [#484](https://github.com/rhovision-org/quantum-os/issues/484). It uses the scoped Ed25519 exception recorded in [SECURITY.md](../SECURITY.md#architecture-decision-transferable-room-records-375--381).

## What it is for

Someone who missed a group's vote can recount it in their own browser and see which parts are proved. Today they have only what another peer hands them: a closed poll carries ballots by peer ID, and nothing in it shows who cast them. A decision made on a chain can already be checked with `/gov chain check`.

## Using it

1. **Open the issue as signed.** End the command with `signed`: `/gov vote Sell the land? | yes, no signed`. On an issue's card, **open signed vote** fills that in.
2. **Vote.** Before you vote, the card says that a vote on this issue is signed, and that anyone who has it can prove how you voted, for good. Voting is how you agree to that. Someone who doesn't want a signed vote can leave this issue unanswered.
3. **Close it.** The asker's browser signs the closing after checking that it adds up.
4. **Check it.** Anyone holding the records can press **Check this decision** on the card, or type `/gov check <issue>`. Browsers in the room pass the records to each person who joins, so the asker needn't be there.

On an ordinary issue nothing is signed, and `/gov check` says so. A group whose first members joined before membership was signed can't open a signed issue.

## The records

Three new kinds of signed record, beside the group's [membership records](../packages/browser/src/group-membership-core.mjs), which are already signed:

| Record | Signed by | Says |
|---|---|---|
| question | the person who asks | the group, the poll, the wording, the method, and the asker's admission receipt |
| ballot | each voter | the question's signature, the choices, a sequence number, and the voter's admission receipt |
| closing | the person who asked | the options, the signatures of the counted ballots and of the membership records, the weights, how it was counted, and the result |

- **What is bound:** every record carries its kind, version, group and poll. Its signature also covers a scope made from a hash of the room, so the record never carries the room's capability.
- **Which key signs:** the voter's group seat key, so a ballot belongs to one admitted seat. The scope differs from membership's, so a signature on one can't be used as the other.
- **The group's id is the anchor.** It is a hash of the founder's key and a nonce, so a reader who knows the id can check the founding record and replay the membership from there.

**Version 2** adds two things for [associations](associations.md): a question can name the signed question it answers for another group, and a closing can list the groups whose answers it counted. A fourth record, **connection**, is one group's signed word that it is connected to another. Issues without linked votes keep version 1.

## What the reader is told

| Report | Meaning |
|---|---|
| **proved** | The votes, the members and the result were all recomputed from signed records. |
| **partly** | It adds up, but the report lists what rests on the closer's word. |
| **contested** | This browser holds a signed record that disagrees, such as a second closing. Neither is chosen. |
| **invalid** | It doesn't check, with the reason. |

A report also names any member whose signed vote this browser holds but the closing didn't count. There is no trusted clock, so it can't say whether that vote was late or left out.

**What rests on the closer's word in version 1:** any vote on a signed issue that arrived without a signature (from an older app, say), and the weights when the group counts by trust or with assigned votes. Ratings and delegations aren't signed records yet, so those weights can't be recomputed. An unsigned vote counts the same as a signed one, and the closing lists it without the voter's name.

**Checked and reported stay apart.** Only a proved decision has a verified outcome. Otherwise the report gives the signed votes for each option, one each, which are checked, and separately the outcome and weights the closer reported, which are not.

"Proved" is about the records shown. It does not mean the record is complete, that the closing was final, who a person is, or that they voted freely.

## Replay, migration and compromised keys

Each row marked *tested* is a case in [`room-decision.test.mjs`](../packages/browser/test/room-decision.test.mjs). [`signed-issue.spec.mjs`](../packages/browser/test/ux/signed-issue.spec.mjs) runs the whole path in three browsers, with the asker gone before the last one joins.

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
| Issues not opened as signed, including all earlier ones | They stay as they are: "as this browser saw it". Nothing is signed after the fact. | rule |
| Groups from before signed membership | Their first members were never signed for, so version 1 doesn't check them. | limit |

**Changing a key.** A seat's key comes from the member's identity seed, so a new key means a new identity: an admin removes the old seat and invites the new one. Old decisions keep the old key.

**Checkpoints.** For a reader who holds neither closing, the way to tell a rewritten one is a digest kept elsewhere: by another member, or on a chain. Recording one is optional and is not part of version 1.

## Cost

Measured with the test's last case, in Node on a cloud machine. A phone will be slower.

| Members, all voting | Whole bundle | Closing alone | Time to check |
|---|---|---|---|
| 5 | 10 KB | 2.7 KB | 14 ms |
| 30 | 58 KB | 14 KB | 79 ms |
| 100 | 191 KB | 46 KB | 262 ms |

One signed ballot is 0.6 KB. The signaling server's frame cap is 256 KB, so the records are sent in batches of about 60 KB. A single record can be at most 110 KB, which a closing reaches at somewhat over 200 voting members; past that the vote closes as an ordinary one, and the asker is told. A post-quantum signature of 8 KB or more would put 100 ballots over the cap by themselves, which is a cost for the separate evaluation to weigh.

## Inside the room only, for now

Membership records are signed under a scope that contains the room's capability. Someone outside the room can't check them without being given the capability, which would also let them in. So version 1 works for members who were away and people who join later, not for a group in another room. Checking from outside needs a membership record under a hashed scope, signed anew by the members, and is a later version. Step 12 ([associations](associations.md)) needs it only for groups in different rooms.

## Choices

1. **The issue is signed or not, and by default it is not** (Jim, 26 December: "signing should be opt in for formal issues"). A signed ballot is lasting proof of how someone voted, so the card says that before anyone votes. On a signed issue every vote is signed: Jim was asked whether a voter should also be able to vote unsigned there, as Aria's review proposed, and chose not. Someone who won't sign can leave the issue unanswered, and a vote they have assigned to another member still counts through that member.
2. **Openness is a screen setting.** On an issue that isn't open to non-members, the card's check button is hidden from them. The records still reach every browser in the room, as the votes already do.
3. **What comes next.** Signed ratings and delegations, so weights are proved too; then checking from another room. Room memory (`qos-daemon`, `--persist`) doesn't keep these records yet, so at least one browser that has them must be in the room when someone joins.
