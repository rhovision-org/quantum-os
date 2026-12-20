# Selected charter rule: shared acceptance proposal

This is a test-only proposal. The same fixture and checker run against the Quantum OS and RhoGov charter signatures. No production codec, rule defaults, submission path, or rollout changes.

- The signed body records `charterRule: { id, version, settings }`. A UX preset may populate the settings, but the signed charter carries the actual settings used. No default preset is selected by this proposal.
- For one affirmative ballot from the same three synthetic voters, two rows have the same rule ID and version. The only body difference is the quorum share: 1/4 yields a majority; 1/2 yields no quorum. Both remain pending. The fixture uses a strict turnout comparison and does not decide borderline equality, abstention, consent, or native tally policy.
- Missing, unknown and malformed rules or settings are refused before signing. Changing the settings changes both the charter hash and the proposed reference title. Recomputing the hash without a new signature still fails verification.
- The `qos/charter-ref/2:` prefix is proposed, not deployed. The shape leaves room for a separately reviewed consent rule; this v1 checker does not activate it or change the legacy format.
- These are fixed canonical JSON known answers and client signature checks, not evidence of live membership, authorization, native tally, or finality.
