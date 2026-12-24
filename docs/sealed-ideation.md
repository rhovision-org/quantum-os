# Sealed room ideation

Use a sealed round when peers should form an initial idea before seeing the others' contributions. A round can seed a regular room poll once it closes. Participation, disclosure and voting are separate decisions. [Charter safeguard](https://github.com/rhovision-org/quantum-os/issues/369)

1. `/ideate open <question> [| seconds per phase] [| anonymous]` opens the commit window. The default is two minutes per phase. Add `anonymous` to keep from the room who wrote which idea (below).
2. `/ideate commit [round] <idea>` keeps the idea and its random nonce in this browser. The room receives the signed commitment only. Use `/ideate withdraw [round]` to withdraw your unpublished idea or skip the round to abstain.
3. `/ideate reveal [round]` publishes the idea during the reveal window. Each peer checks it against the opener's signed commitment snapshot. Reveal from the browser that sealed the idea. Signed public receipts replay when a peer joins again.
4. `/ideate poll [round]` lets the opener create a regular approval poll from validated reveals after closure. `/ideate status [round]` shows the phase and the revealed ideas.

The opener can advance the two windows early with `lock` and `close`. While their app is open, it also advances at the configured deadlines. A round can close with any number of reveals. If the opener disappears before locking, the round expires at the end of its reveal window.

The round identifier binds the room, opener and a random nonce. A commitment binds that round to its author's room-specific Ed25519 key, a fresh entry nonce and the idea. The app forwards signed receipts for verification after reconnect. The opener's snapshots determine which commitments and reveals reached the round. Conflicting snapshots received for the same phase mark it contested. A round accepts up to 64 ideas of up to 512 UTF-8 bytes each.

## Anonymous rounds

Ideas are always listed without names. In an ordinary round, though, each commitment and reveal is signed with the author's room key and broadcast from their browser, so any peer's browser can tell whose idea is whose. An anonymous round closes that gap for everyone except the opener:

- Each participant signs the round's commitment, reveal and withdrawal with a key made for that round alone (`roundSigner` in `room-signatures.ts`). It does not match their room key or their key in any other round.
- Those records go directly to the opener's browser and are never broadcast. Other peers first see them inside the opener's signed lock and close snapshots, and a peer passing records to a joiner hands over only those snapshots.
- The opener signs a route record naming its current peer. A peer accepts it only from the peer it names, so a relayed copy cannot point the round's ideas elsewhere. If the opener can't be reached, nothing is sent and the idea is not marked sealed.

What it does not hide:

- **From the opener's browser.** It receives each record from a known peer, so it could tell who wrote what. The app does not show this. Hiding authors from the opener too needs a mixing protocol, which is part of the secret ballot design rather than this option.
- **From the content.** In a group of two, or with a recognisable writing style, the ideas themselves may give people away.
- **Who took part.** The signaling server can see that a browser sent the opener a message, though not what it said, and the opener knows who sealed an idea.

Others see revealed ideas once the opener finishes the reveal. Older builds do not recognise an anonymous round and ignore it.
