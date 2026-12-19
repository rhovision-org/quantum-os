# Council consent policy candidate

Status: implementation candidate for [#435](https://github.com/rhovision-org/quantum-os/pull/435).
The social choices in [#441](https://github.com/rhovision-org/quantum-os/pull/441)
are not ratified by this change. The existing two-argument start keeps
the frozen roll and final-objection behavior. No deployed contract is modified.

The new Issue/5 read capability is `consentPolicySupported`. Only use the
explicit policy arity after probing it. Unknown policy versions, values or
fields are refused; a client must not retry with the legacy arity. A new
consent round accepts:

```text
["consent", [iid, "start", [index, blocks,
  {"version": "consent-policy/1", "rollPolicy": "open", "reobject": true}]]]
```

The selected policy is immutable. `rollPolicy` is either `frozen` or
`open`; `reobject` is a boolean. `openingRoll` records the initial
electorate; `roll` is the effective consent electorate. For an open
round, only the issue opener can use `consent/enroll [address]` before
the deadline to append a new signer, with an admission record containing
the opener, admitted address, sequence and height in `rollHistory`.
This is issue-level authority, **not** an authenticated Group/5 membership
proof or permission to act for another signer. Clients must not represent
it as such. Group membership is a separate contract. The ordinary guest
ballot enrollment and setRoll paths remain refused during consent; the
opening issue voter map is not rewritten. Additions cannot erase any
response or standing objection. Consent responses are signer-derived.

With `reobject: true`, the same signer may object again after resolving
or withdrawing their own objection. An active objection cannot be
overwritten. Each response stays in the append-only response history.
The terminal outcome depends on outstanding objections, not a minimum
turnout; eligible and responded count the effective roll and distinct
responders respectively.

The combined admission and response history is capped at 512 events,
with 128 voters, 64 options and the existing reason limit. Three response
slots are reserved for each newly eligible signer (abstain, object,
resolve or withdraw). A direct objection releases the unused abstention
slot. Admission requires four additional slots including its log event;
a repeat objection requires two free slots, including its possible
resolution. Thus repeat cycles cannot consume capacity already reserved
for another eligible person's initial response sequence or outstanding
objection. The invariant is
`history.length + rollHistory.length + responseReserve <= 512`.
This is an event-count safeguard, not a measured worst-case phlo bound.

The existing 1–100 block window and Group/5 exit/delegation behavior are
unchanged pending technical qualification and team concurrence. Larger
windows, delegation cleanup policy and the integration of the optional
board snapshot/lock in #436 are separate work. The policy capability
alone does not imply support for the #436 arguments-board ABI. See
[the combined candidate](council-arguments-policy.md) and its separate
capability probe. Downstream re-vendoring and resource qualification
remain separate work. Older
Issue/4 and Group installers are unchanged.
