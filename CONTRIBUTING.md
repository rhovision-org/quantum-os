# Contributing to QuantumOS

The aim is that a finished change reaches the live site the same day, and that nobody's
PR sits waiting without an answer. These rules apply to everyone, maintainers and agents
included. They follow the node's own policy in
[rholo's contribution policy](https://github.com/rhovision-org/rholo/blob/dev/docs/src/contributor/contribution-policy.md),
scaled to an app.

## One branch

- **Every PR targets `main`.** Cut your branch from `main`, open the PR against `main`.
  There is no `work` or integration branch.
- `main` is protected: a PR is required and the three CI checks (`Document network`,
  `Rust tests`, `WASM build + TypeScript`) must pass. No approval count is required.
- Merging to `main` deploys GitHub Pages. The signaling server is redeployed by hand.

## What a PR is

1. **One concern.** A fix, a feature or a doc, not several. Split only when the parts
   can never conflict.
2. **Green before review.** Run `cd packages/browser && npx tsc --noEmit`, the tests your
   change touches and `python3 scripts/doc_network_check.py` before asking anyone to look.
3. **A body that says** what changed, which surface it changes, what it does not claim,
   and the evidence (a test, a run, a screenshot).
4. **A decision comes before the code.** A change to governance rules, the security model
   or the wire format starts as an issue that gets a decision. A PR is not the place to
   argue the question.
5. **Stacks are at most two deep.** A PR may sit on one other open PR, not on a chain.
   If you have more, fold them into one PR or land the base first.

## Review and merge

- **Anyone on the team can review and merge.** A PR merges when CI is green and one
  person other than the author has approved it, or when it has had no objection for
  3 days after review was requested.
- **"Changes requested" is answered within 3 days**, either by the reviewer re-reviewing
  once the author says it is fixed, or by the author. A change request that was addressed
  and not re-reviewed in 3 days may be dismissed by a maintainer, with a comment linking
  the fixing commit.
- **Merge, don't sit.** An approved, green PR is merged the same day.

## Keeping the queue short

- **At most 5 open PRs per author awaiting review.** Land or close before opening more.
- **A PR with no activity for 14 days is closed** with a comment. Reopen it when you pick
  it up again; nothing is lost.
- A PR that is superseded is closed with a link to what replaced it.
