# FedWiki synthetic cross-client qualification

The fixed synthetic garden document exercises QOS parse/serialization,
RhoGov import/export, and QOS re-import/journal replay in sandboxed Chromium.
The result checks title, story order, item IDs, journal actions, Unicode,
nested data and unknown fields, with no external browser requests.

The isolated [qualification run](https://github.com/rhovision-org/quantum-os/actions/runs/51973921900)
passed on exact candidate `3aafc3c1baea6b469066e38719a3c18b09984c10`.
Its [receipt](https://github.com/rhovision-org/quantum-os/actions/runs/51973921900/artifacts/17921837143)
records both parser blobs, source pins, the fixture digest and zero external requests.
That receipt applies to the isolated candidate; this PR has its own exact-head check.

The path-scoped PR workflow checks the actual head and the peer's exact
source/lock (RhoGov `02a09df8a962c5abf68eebf32a384c0a863b2feb`,
lock blob `c241f29e923438bcae20d94c37297665a469522d`).
It installs that locked dependency set, checks the pinned RhoGov parser blob
(the QOS parser is under test, so its blob is only recorded in the receipt),
runs the bundle test and sandboxed Chromium test and retains the receipt.
The QOS parser has no imports; no parser source or math is duplicated.

To run after the pinned peer checkout and its locked dependency installation:
- `node --test tools/fedwiki-cross-client/roundtrip.bundle.test.mjs`
- `node --test tools/fedwiki-cross-client/roundtrip.browser.mjs`

The bundle test is not browser evidence. The format-layer result does not
qualify live wiki/issue workflows or close #123. Default application and
existing workflows are unchanged.
