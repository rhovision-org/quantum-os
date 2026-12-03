# Offline factorial evaluation pilot

Run `node --test scripts/qos-cli/factorial-pilot.test.mjs` on the listener-controller branch.
The tests use four public synthetic items against the eight factorial arms and the external
direct baseline, producing 36 fixture rows. The scorer sees only the reference answer and
the submitted answer. A coverage gate rejects incomplete, duplicated, unknown or mismatched
rows. The digest identifies the fixture; it does not attest that any model ran.

The answers are public. This pilot is deliberately unfrozen and must not be used for
performance estimates. It neither exercises the listener treatment nor replaces the held-out
item bank. Before collecting real scores, review and freeze the separate item bank and analysis
plan, bind actual controller inputs and raw outputs to their manifest and run identifiers,
and score all arms independently of the internal closure verifier.
