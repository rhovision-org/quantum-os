# Running a Decide together session

A one-page run sheet for taking one real group through one real decision in a QuantumOS room, start to
finish, and writing down where people got stuck. It is the facilitator guide asked for in
[#420](https://github.com/rhovision-org/quantum-os/issues/420) A8, and the procedure for its A9 dogfood
pass. The method behind it, and why the stall log matters most, is in [trials.md](trials.md#how-one-trial-runs).

## The path

Every card shows where the group is: **Step N of 4**. Nothing below needs a typed command.

| Step | Card | Who clicks what |
|---|---|---|
| 1. Ideas | 🤝 the question | The opener clicks **Decide together** and types the question. Everyone types an idea and clicks **seal**. Nobody sees another idea yet. The opener clicks **start the reveal**, everyone clicks **reveal my idea**, then the opener clicks **finish the reveal**. |
| 2. Vote | 🗳 the poll | The opener clicks **vote on these ideas**. Everyone ticks the ideas they can live with (approval). The opener clicks **close poll**. |
| 3. Objections | ✋ Proposal | Anyone clicks **Next: check the winner for objections** on the closed poll. For five minutes anyone may object, with a reason, or **stand aside**. The proposer clicks **close and record** when the window ends. |
| 4. Record | ✋ Proposal | If no objection stands, it reads *safe enough to try*. Click **record as decision** (or **record with prediction**, to set a review date). It appears in everyone's Decisions list. |

Shortcuts the cards also offer: with only one idea, or to skip the vote, click **propose** next to a
revealed idea to go straight to step 3. A tied vote has no single winner, so propose one of the tied
ideas from the ideas card instead. An objection that stands means the proposal is not adopted, and its
reason stays on the card; the group can propose a changed version.

Timings: each idea phase runs two minutes by default and the objection window five. The opener can move
the idea phases on early; the objection window cannot be cut short, because that is the time people
have to object.

## Before the session

- **One live question** the group actually has to decide this week, with more than one plausible
  answer. Write it down before anyone sees a room.
- **Two to six people**, plus a note-taker who does not take part. Rooms of up to about four are
  reliable on the public signaling server today; more needs the bigger-room server (#420 A5).
- **Thirty minutes.** The target is a recorded decision within fifteen (#420 A6).
- **A room in the Simple tier.** Open the app, start a room, click **Copy invite link**, and send it.
  The link opens in the Simple tier with no account or install.
- Optional: a prediction. If the opener's forecast preference is *ask* (`/ideate forecast ask`), they are asked what they
  expect to happen; that becomes the pre-registration ([trials.md](trials.md#keep-a-decide-together-pre-registration)).

## During: the note-taker's stall log

Write a line every time someone stops, asks what to do, or needs help. Don't help unless they are
stuck for more than a minute, and note it when you do: an assisted step does not count as a success.

| Time | Who | Step | What they tried or asked | Helped? |
|---|---|---|---|---|
| | | | | |

Also note: the time the link was opened, the time the decision was recorded, and every question people
asked out loud.

## After

- Read the stall log together for five minutes. Three different people stuck on the same step is a
  design finding.
- Post the question, the two times, the outcome and the stall log as a comment on #420 (A9). Leave out
  anything a participant asked to keep private.
- Open an issue only for a stall someone commits to fixing.
