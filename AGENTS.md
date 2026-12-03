# Contributor and agent execution rules

Implements the immediate operating standard in [quantum-os#393](https://github.com/rhovision-org/quantum-os/issues/393). These rules supplement, not replace, existing repository instructions.

Before proposing architecture, editing code or opening a PR, record a Pareto Efficiency Check:

- **The 20% Lever:** identify the existing primitive reused and the concrete acceptance criterion or user outcome it delivers.
- **The 80% Deferred:** identify speculative complexity intentionally excluded from this change.
- Keep changes single-purpose and testable. If more than three files are changed, or a schema or dependency is added, explain why the existing primitives cannot deliver the required result. The percentage is a prioritization heuristic, not a measured benefit unless evidence is provided.
- Prose off-chain; hashes on-chain. Do not put mutable prose, large JSON or high-frequency room chatter on Rholo where an off-chain document plus SHA-256/CID suffices.
- Preserve security, compatibility, provenance and acceptance tests. Never trade correctness for a smaller diff. Report unverified claims as unverified.
- Complete both Pareto sections in every PR. Reviewers assess the substance; CI checks the presence of meaningful entries, not the truth of the claims.

## Repository boundary

Read [CLAUDE.md](CLAUDE.md) and [SECURITY.md](SECURITY.md) first. Reuse existing room lemmas, `/grant`, `/dyncap`, `/probe`, `/persist`, the canonical journal and qos-cli roles. Preserve the hash-only core and existing release gates; do not treat green CI as security or recovery evidence. Headless agents require human-issued role-scoped grants and attributable output; humans retain authority for closure and on-chain ratification. Scribe: `@wiki:<slug>`; skeptic: `@risk:<slug>`; facilitator: `@draft:<slug>`. These are operating requirements, not a claim that runtime enforcement is already implemented.
