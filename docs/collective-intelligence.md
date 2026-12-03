# Principle of Voluntary Collective Intelligence

> **Principle of Voluntary Collective Intelligence:** Collective intelligence is the emergent property of free, independent minds voluntarily synthesizing diverse perspectives, never the enforced uniformity of a crowd. No protocol, governance gate, or AI agent within quantum-os or rhogov may compel labor, restrict the right to fork or exit, or bind an individual without explicit, revocable consent. Shared truth and coordinated action earn legitimacy only through transparent deliberation, preserved dissent, and voluntary alignment.

The principle applies to room interaction, group governance and agents that
help a room decide. A group can ratify an outcome as a record. Any commitment
to act requires the member's own separately revocable opt-in.
[Quantum OS charter proposal](https://github.com/rhovision-org/quantum-os/issues/366) · [RhoGov Council charter proposal](https://github.com/rhovision-org/rhogov/issues/132)

## Structural principles

1. **Autonomy precedes synthesis.** Individuals own their contributions and
   choose whether to share a perspective, vote or take part.
2. **Exit and forking are fundamental rights.** Peers can leave a room, fork a
   record or withdraw a delegation. A refusal to take part carries no governance
   penalty. Past signed records can remain available for deliberation and audit.
3. **Consent over coercion.** A proposal can move forward when it is safe enough
   to try and reasoned objections have been addressed. Silence or a group tally
   carries no individual commitment. Record objections and voluntary offers.
4. **Revocable, scoped delegation.** Each peer controls their own delegation,
   with the scope visible and an immediate means of withdrawing it. A member can
   always cast their own ballot.

## Safeguards in the current room

| Failure mode | Safeguard | Status and current behavior | Follow-up |
|---|---|---|---|
| Anchoring and conformity | Blind ideation | **Open.** Nominations and arguments arrive in public room state. There is no sealed first round for a room decision. [Decision commands](../packages/browser/src/app.ts) · [Poll state](../packages/browser/src/polls.ts) | [#369](https://github.com/rhovision-org/quantum-os/issues/369) |
| Majority pressure or compelled work | Opt-in commitments | **Partial.** Polls and lemmas record outcomes. Rendezvous has its own explicit participation step. A member's consent to a follow-up action is separate from the decision record. [Decisions of record](../Group_Decisions.md#decision-of-record--lemma--persist) · [Rendezvous](../Group_Decisions.md#atomic-multiparty-agreement--rdv) | [RhoGov opt-in record](https://github.com/rhovision-org/rhogov/issues/135) |
| A single endorsed record erases dissent | Forkable outcomes | **Partial.** Publish an agreed decision as a lemma and keep a minority position under the author's own name. For a decision documented on a wiki page, `/wiki fork <page>` creates an authored fork. Keep its page reference with the decision. Automatic linking and ratification are tracked in the wiki work. [Wiki voices, proposals and dissent](wiki.md#voices--nobodys-version-is-overwritten) | [#358](https://github.com/rhovision-org/quantum-os/issues/358) |
| Dominance by loud or duplicate identities | Liquid trust and epistemic tagging | **Partial.** Trust ratings and censure affect governance weights. Claim provenance and confidence tags still need a decision-level record. [Trust and tally](../packages/browser/src/gov.ts) | [#370](https://github.com/rhovision-org/quantum-os/issues/370) |
| Unaccountable automation | Human-vouched capability bounds | **Partial.** Facilitator, scribe, skeptic and other roles have defined duties. The room can lower an agent's standing. Owners can scope and revoke permission to fork an agent. The charter calls for a human-sponsored, revocable grant for each privileged action. [Roles](../scripts/qos-cli/agent-roles.mjs) · [Standing](../scripts/qos-cli/agent.mjs) · [Fork grants](../scripts/qos-cli/fork-host.mjs) | [#373](https://github.com/rhovision-org/quantum-os/issues/373) |
| Delegated authority outlives a peer's consent | Revocable, scoped delegation | **Implemented.** `/gov delegate` is standing within a group or scoped to an issue. `/gov undelegate` clears the chosen scope. Clearing an issue override restores any standing delegate. A direct vote overrides delegation. [Delegation commands](../Governance.md#gov-command-reference) · [Resolver](../packages/browser/src/gov.ts) | |
| Participation persists after exit | Voluntary exit and membership | **Partial.** `/room leave` closes the active room tab. The off-chain governance roster has admin-managed membership. Leaving a room does not by itself withdraw a governance delegation. Use `/gov undelegate` to revoke it. [Room and group commands](../packages/browser/src/app.ts) | [#371](https://github.com/rhovision-org/quantum-os/issues/371) |
| A ballot silences a reasoned objection | Consent decision mode | **Open.** Approval and ranked ballots are available. An explicit process for raising, resolving and recording a reasoned objection remains a design. [Decision map](../Group_Decisions.md#the-map) | [#372](https://github.com/rhovision-org/quantum-os/issues/372) |

The facilitator surfaces the charter when opening a chaired decision with
`/facil chair`. `/facil ask about voluntary collective intelligence` returns the
same guidance without requiring a model backend. [Facilitator code](../scripts/qos-cli/agent.mjs) · [FAQ](../scripts/qos-cli/facilitator-faq.mjs)

## Formal basis in QLF

The results below are proved in their stated models. Their social readings
are conjectures. The charter is a design commitment for QuantumOS and RhoGov.
[QLF principle registry](https://github.com/rhovision-org/quantum-logical-framework/blob/71d38a87a3ffa881eccc56f17c17d8d79d7f4c15/Principles.md) · [Social principles](https://github.com/rhovision-org/quantum-logical-framework/blob/71d38a87a3ffa881eccc56f17c17d8d79d7f4c15/Social_Principles.md)

| Safeguard | QLF principle | Result in the model |
|---|---|---|
| Blind ideation | **C37** · Replication adds no information | Extending a record with its deterministic copy or summary preserves its predictive uncertainty. There are cases where an independent observation resolves that uncertainty. Blind submission reduces one source of anchoring. Independence requires its own evidence. [Replication and independent evidence proofs](https://github.com/rhovision-org/quantum-logical-framework/blob/71d38a87a3ffa881eccc56f17c17d8d79d7f4c15/lean/QLF_SocialPrinciples.lean#L247-L284) |
| Preserve dissent and varied perspectives | **C34** · Requisite variety | Pooled responses must cover the disturbance ledgers. Adding another member with an identical repertoire adds no regulatory variety. [Cooperation and clone proofs](https://github.com/rhovision-org/quantum-logical-framework/blob/71d38a87a3ffa881eccc56f17c17d8d79d7f4c15/lean/QLF_SocialPrinciples.lean#L75-L107) · [Requisite variety](https://github.com/rhovision-org/quantum-logical-framework/blob/71d38a87a3ffa881eccc56f17c17d8d79d7f4c15/lean/QLF_RequisiteVariety.lean) |
| Synthesize contributions | **C38** · Synthesis exceeds selection | Some obligations can be closed by a composition of contributions where a single contribution cannot close the obligation. This changes the aggregation problem considered by Arrow. [`synthesis_exceeds_fixed_alternatives`](https://github.com/rhovision-org/quantum-logical-framework/blob/71d38a87a3ffa881eccc56f17c17d8d79d7f4c15/lean/QLF_SocialPrinciples.lean#L288-L306) |
| Match commitments to scope | **C35** · Subsidiarity | A capable coalition contains an inclusion-minimal capable coalition. An irreducible obligation can need the whole coalition. [Minimal coalition and exception proofs](https://github.com/rhovision-org/quantum-logical-framework/blob/71d38a87a3ffa881eccc56f17c17d8d79d7f4c15/lean/QLF_SocialPrinciples.lean#L140-L161) |
| Revoke delegation without weakening safeguards | **C36** · Constraint release | Releasing a constraint admits exactly what it excluded. If it excluded an unsafe outcome, that outcome becomes possible too. Keep safeguards separate from the delegation being released. [`unsafe_forgetting_admits`](https://github.com/rhovision-org/quantum-logical-framework/blob/71d38a87a3ffa881eccc56f17c17d8d79d7f4c15/lean/QLF_SocialPrinciples.lean#L228-L238) |
| Preserve dissent and scoped choice | **C39** · Voluntary collective intelligence | A record that retains dissent beside the official outcome preserves the dissent. Within the delegation model, choosing per domain can improve on a single delegate, and keeping self-representation available retains that option. [Preserved dissent](https://github.com/rhovision-org/quantum-logical-framework/blob/71d38a87a3ffa881eccc56f17c17d8d79d7f4c15/lean/QLF_SocialPrinciples.lean#L320-L330) · [Scoped and revocable delegation](https://github.com/rhovision-org/quantum-logical-framework/blob/71d38a87a3ffa881eccc56f17c17d8d79d7f4c15/lean/QLF_SocialPrinciples.lean#L351-L365) |
