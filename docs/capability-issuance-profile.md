# Capability issuance profile

## Scope

The default issuer across Rust/WASM, browser fallback and the Node CLI. It uses the 34-byte profile: 34 independent uniform bytes per trial of the alternating positive/negative encoding, with rejection of non-scalar Pauli products. The legacy 16-byte issuer and its candidate-only API are removed. The profile is not a security certification.

## Entropy target and assumptions

The issuer uses 34 independent uniform bytes per trial of the existing alternating positive/negative encoding and rejects non-scalar Pauli products. The projective Pauli quotient is the Klein four group: the four positive and four negative twist classes each cover it once. Consequently each pair has 16 equally likely encodings and exactly four encodings per quotient class. After any nonempty number of independent pairs, the final quotient class is uniform. Conditioning on the scalar class retains one quarter of the equiprobable encodings, so the idealized output min-entropy is 4×34−2 = **134 bits** for a fixed label. Under generic Grover search that is about **67 bits** — the honest quantum figure. The previous 16-byte issuer retained only 4×16−2 = 62 bits. This is a mathematical distribution result under ideal independent uniform draws and successful rejection sampling, not a measured CSPRNG guarantee. The existing retry cap fails rather than emitting a rejected sample. No extra entropy is claimed from labels, hashes or key derivation. The native tests compare the quotient model with actual Pauli folding for all one- and two-pair cases; this is bounded conformance, not a mechanized general refinement proof.

## Compatibility and migration

- Issued tokens use 68 twist digits (34 alternating pos/neg pairs). The 32-digit legacy shape is no longer emitted.
- No silent extension, conversion or rekey of old bearer secrets is performed. Existing tokens and links are re-minted with fresh secrets; that is the deliberate cutover for old rooms and outstanding bearer rights.
- The generic algebra validator remains compatible with variable-length balanced histories because note denominations and arbitrary twist histories use the same `cap:label:hex` shape. The identity issuer no longer produces the legacy 32-digit profile.
- Labels normalize `:` to `-` at issuance, and `/cap` and `/grant` reject labels containing `:` so the wire shape cannot be broken.
- The profile does not establish issuer authenticity, revocation, replay protection, capability confinement or post-quantum application security. A versioned authenticated protocol and independent review precede any such claim.
