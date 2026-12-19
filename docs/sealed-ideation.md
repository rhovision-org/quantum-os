# Sealed room ideation

Use a sealed round when peers should form an initial idea before seeing the others' contributions. A round can seed a regular room poll once it closes. Participation, disclosure and voting are separate decisions. [Charter safeguard](https://github.com/rhovision-org/quantum-os/issues/369)

1. `/ideate open <question> [| seconds per phase]` opens the commit window. The default is two minutes per phase.
2. `/ideate commit [round] <idea>` keeps the idea and its random nonce in this browser. The room receives the signed commitment only. Use `/ideate withdraw [round]` to withdraw your unpublished idea or skip the round to abstain.
3. `/ideate reveal [round]` publishes the idea during the reveal window. Each peer checks it against the opener's signed commitment snapshot. Reveal from the browser that sealed the idea. Signed public receipts replay when a peer joins again.
4. `/ideate poll [round]` lets the opener create a regular approval poll from validated reveals after closure. `/ideate status [round]` shows the phase and the revealed ideas.

The opener can advance the two windows early with `lock` and `close`. While their app is open, it also advances at the configured deadlines. A round can close with any number of reveals. If the opener disappears before locking, the round expires at the end of its reveal window.

The round identifier binds the room, opener and a random nonce. A commitment binds that round to its author's room-specific Ed25519 key, a fresh entry nonce and the idea. The app forwards signed receipts for verification after reconnect. The opener's snapshots determine which commitments and reveals reached the round. Conflicting snapshots received for the same phase mark it contested. A round accepts up to 64 ideas of up to 512 UTF-8 bytes each.
