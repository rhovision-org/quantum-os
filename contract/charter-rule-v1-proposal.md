# Selected charter rule: shared acceptance proposal

This **test-only** model addresses one part of the paired review of Quantum OS #299 and RhoGov #120. It does not wire either client, modify its legacy wire format, activate an opening, or qualify native ratification. The two existing client test entry points check their real handoff signatures using the byte-identical proposal fixture and test-only reference codec in this directory.

- Explicitly select `{ id, version }` in the signed body before computing the content hash. A reference carries that same identifier and version. The `qos/charter-ref/2:` prefix is a **proposed**, not deployed, identifier. The test leaves the existing reference-format and digest assertions in place.
- Use the same three synthetic voter labels and one evidenced affirmative ballot of unit weight. The no-quorum ballot preset yields a majority diagnostic and the strict-turnout preset yields no quorum. Both remain pending. No tested case interprets silence or determines an abstention denominator.
- Refuse missing or unsupported rules before invoking the fixture signer, and compare the reference to a verified signed artifact before applying any rule. Rehashed body tampering cannot pass the existing signature checks. Unknown native evidence cannot supply a diagnostic.
- The positive fixture is not evidence of live membership, authorization or native tally. This proposal neither changes public clients nor establishes that either production submission path currently refuses unknown rules before network activity. Defaults, authority, consent, abstention, deadline, native tally and rollout decisions are outside scope.

The expected charter hashes and roll digest are fixed known answers from canonical JSON. Both CI entry points print the canonical title digests for comparison at their exact tested heads.
