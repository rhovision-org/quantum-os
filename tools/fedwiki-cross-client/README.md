# FedWiki synthetic cross-client qualification

Ordinary document-format roundtrip between the existing QOS and RhoGov parsers.
The fixed synthetic garden page includes create/add/edit/move/fork journal
entries, ordered IDs, Unicode text, nested data and unknown fields. The exact
browser bundle calls the existing QOS parser/serializer, RhoGov import/export,
then QOS parse and journal replay. No real user data, live wiki, chain, vote,
issue creation, or external browser requests.

Source pins are recorded in `roundtrip.mjs`. The peer checkout provides its own
locked dependencies (Noble 2.4.0, esbuild 0.25.12 and Playwright 1.64.0). The QOS
parser is pure and imports no dependencies. No parser code is copied into the
candidate. The sandboxed Chromium test serves only two in-memory local routes;
all other requests are rejected.

`node --test tools/fedwiki-cross-client/roundtrip.bundle.test.mjs` checks both
exact source files in a local JS bundle, while
`node --test tools/fedwiki-cross-client/roundtrip.browser.mjs` checks actual
Chromium with the same fixture and deep equality. The bundle test is not browser
proof. The receipt reports only synthetic format-layer compatibility; this
does not close #123 or qualify real wiki/issue workflows.
