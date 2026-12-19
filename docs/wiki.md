# Federated Wiki pages in a room (`/wiki`)

**Gate 1 of [quantum-os#358](https://github.com/rhovision-org/quantum-os/issues/358) is built:**
the page model, lossless fedWiki import and export, forking on edit, the Voices bar, and
item-level diff and three-way merge, plus proposals with an owner-approval rule. The rest is
still design: configurable merger rules and blind proposals (Gate 2), AI co-editors,
on-chain ratification, and the live federation bridge. Parent:
[commands.md](commands.md). Code: [`wiki.ts`](../packages/browser/src/wiki.ts) (pure),
`/wiki` and the page card in [`app.ts`](../packages/browser/src/app.ts), tests in
[`wiki.test.mjs`](../packages/browser/test/wiki.test.mjs).

## What a page is

A page is [Federated Wiki](http://fed.wiki.org)'s own `{ title, story, journal }` JSON.
It is kept **losslessly**: plugin item types, unknown fields and the whole journal ride along
untouched. A page imported from a fedWiki site exports back deep-equal, and an exported page
loads in an unmodified upstream wiki. The tests check this against unmodified pages from
fedWiki's default data, including one whose journal uses every action type.

Every edit appends the journal action upstream would write (`create`, `add`, `edit`, `move`,
`remove`, `fork`), so the page's history stays readable by fedWiki itself.
[`replayJournal`](../packages/browser/src/wiki.ts) is a port of wiki-client's
`lib/revision.coffee` `apply`. It keeps upstream's quirks too: an `add` with no `after` goes
to the front. Each action the room writes also carries a `qos: { by, anchor }` field naming
who made it. Upstream ignores the field.

## Voices — nobody's version is overwritten

Every version of a page lives side by side under a **scope**:

| Key | Whose |
|---|---|
| `canonical/<slug>` | The room's page. Its first writer is its steward. |
| `<name>.<anchor8>/<slug>` | A peer's own fork. The scope carries the first 8 hex of the peer's dyncap anchor. |
| `ext-<site>/<slug>` | A page imported from a fedWiki site, owned by whoever imported it. |
| `synthesis/<slug>`, `dissent/<slug>` | Reserved for Gates 2 and 3 (Scribe synthesis, archived minority blocks). |

Editing a page you don't own, from the card or with `/wiki edit|add|remove|move`, **forks it
into your own scope first**. The fork's journal records a `fork` action naming its source, and
the original is unchanged. The page card's **Voices** bar switches between every version in
one click, and **diff** shows what a fork changes.

Who may write a key is [`acceptEntry`](../packages/browser/src/wiki.ts). Only a signed
(dyncap) envelope can write. A peer scope can be written only by the anchor its name carries,
even the first time. Any other key belongs to its first writer, and later writes are honored
only from that same anchor; the newer version wins. That is the "Single Steward" rule.
`diff` reports whether a fork would merge cleanly. It uses the fork's own journal to find the
ancestor, then runs `mergeStories`.

## Proposals — how a fork becomes the page

You propose your own fork with the card's **propose** button or `/wiki propose <page>`. The
proposal is a snapshot of that version: editing the fork again and re-proposing replaces it.
Anyone in the room can **approve** or **reject** it from the card or with `/wiki approve|reject
<page>`. A voter's latest vote counts, and the proposer's own vote never does. The rule is
[`tallyProposal`](../packages/browser/src/wiki.ts):

- The page's **owner** can approve a change on their own. That is the default, `approvals 1`.
- The owner can choose to wait for a second approval, or for more, with `/wiki rule <page> <n>`.
  The owner's approval is one of the `n` that count.
- **Two others** approving also accepts a change, without the owner (`OTHERS_APPROVE`). "Others"
  means neither the owner nor the proposer. If the owner raised the rule to `n`, it takes `n`
  others (`othersRequired`).
- The owner **rejecting** a change drops it. So does getting **two more rejections than
  approvals** (`DROP_MARGIN`).
- The proposer can **withdraw** it.

Only the owner can write the canonical page, so the owner's browser does the merge. It runs
when the owner approves, or when the vote that tips the proposal arrives. A change two others
approved while the owner was away merges when the owner's browser is next in the room. The merge is the
three-way `mergeProposalInto`, appended to the canonical page as ordinary journal actions
(`applyStory`) that each name the proposal. Where both sides changed the same paragraph, the
owner's text stays. The proposed text, with who wrote it, is saved in `dissent/<slug>` so
nothing is lost. The owner's browser then announces the proposal as merged. Wire:
`wiki-propose`, `wiki-vote` and `wiki-proposal-status` are all signed. `sync-wiki-proposals`
carries proposals and their votes to a joiner. A synced vote is relayed by whoever sends the
sync, as with `sync-polls` ballots, and dyncap is hash-only, so a relayer could invent voters.
So for the without-the-owner path the owner's browser counts only approvals it heard from the
voters themselves: a live `wiki-vote`, or the voter's own vote in a sync the voter sent
(`VoteEntry.direct`, local only and never read from the wire). Each voter's browser sends its
sync on every join, so the owner hears them first-hand once they are in the room together. Jim set this rule on 2026-11-30 as a starting point;
flexible rules come later.

## Merge

`mergeStories(base, ours, theirs)` is a three-way merge keyed on fedWiki's stable item ids.
A change made on only one side is taken. When both sides changed an item differently, or one
removed what the other edited, the merge reports a **conflict** and keeps our version in the
story. The losing version comes back in the conflict, and an accepted proposal archives it to
`dissent/<slug>` with its author attached. A new item goes after its nearest predecessor on
the side that added it.

## Moving pages in and out

- `/wiki import <url>` reads `site/slug.json`, `site/slug.html`, a path-mounted
  `host/prefix/slug.json` (the prefix stays part of the site), or a `/view/…` lineup,
  where the last page is the one meant. The page lands under `ext-<site>/<slug>`.
  fedWiki servers send open CORS headers. If a site sends none, download the JSON and run
  `/wiki import` with no address to pick the file. A file or pasted JSON lands in your own scope.
- `/wiki import-site <site-or-sitemap>` reads `<site>/system/sitemap.json` and imports every
  listed page under `ext-<site>/…`. A site root (`https://jimscarver.com`), a path-mounted
  site (`https://jimscarver.com/fedwiki/`), a page address, or the sitemap URL itself are all
  accepted. Duplicate slugs keep the first entry; a page that fails to fetch or parse is
  reported and the rest continue.
- `/wiki export <page>` downloads `<slug>.json`, and `export <page> copy` puts it on the
  clipboard. Drop the file on any fedWiki page to fork it there.

## Room state

Pages are public room state, the same as lemmas and polls. They are stored per room under
`qos-wiki-<room>`, broadcast as a signed `wiki-page`, and handed to a joiner as `sync-wiki`
batches sized to stay inside one relay frame. A page is capped at 120 KB (`MAX_PAGE_BYTES`),
because it travels in a single room message. Peer text is rendered through the room's
XSS-safe Markdown renderer plus fedWiki's `[[Page]]` and `[url label]` links. An `html` item
from an imported page is shown as text, never as HTML.


## Anchoring a static site on rholo

A published site can put its **proof** on chain without moving the wiki into chain
state. `scripts/qos-cli/anchor-wiki.mjs` reads a site's canonical pages, builds a
`WikiHeads` value, signs and deploys it, and verifies the registry value at the
deploy's block before writing `system/anchors.json`:

    cd scripts/qos-cli
    npm install
    node anchor-wiki.mjs --site /path/to/site --key-file ~/.config/quantum-os/wiki-anchor.key

The value holds, per page, its canonical JSON head, journal head, journal
sequence, last edit and JSON URI, plus `site`, `owner`, `registry`, `seq` and the
previous anchor's deploy id. The pages stay at their normal URLs, so any FedWiki
interface reads them unchanged. The deploy's signed registry slot at
`registryUriOf(key)` is the anchor; `/anchors/` on the site verifies all page
heads in the browser.

Rholang string literals have no escape sequences, so the value is base64 of the
canonical WikiHeads JSON. `rho:registry:lookup` returns the stored `(nonce,
value)` directly; clients match `(n, value)`, not a wrapped `(uri, (n, value))`.
The tool passes `cfg.nonce` from the previous snapshot's `seq` so a just-written
record does not have to be visible at the finalized fringe before the next anchor.

Not yet built: removing a page (a `/forget wiki` tombstone), sidebar listing, and everything
in Gates 2–5 of the issue.
