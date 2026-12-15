# Council arguments snapshot / optional lock — proposed revision
Review: quantum-os#436; policy concurrence: quantum-os#441 / #442.

This is an implementation candidate, not a settled team decision. The two-argument start remains accepted and uses the proposed snapshot-only default. The original three-argument freeze-only form accepts exactly the freezeArgs boolean; the combined versioned form is specified below. Explicit true requires an existing, open, same-group arguments board controlled by the consent opener, without an active seal or another consent lock. Explicit false never gives the opener control over a different owner's board. A same-group arguments board can be snapshotted, but not frozen by an unrelated opener. Wrong-group/mode candidates are marked unpaired, not attributed. An absent board is recorded as absent, not conflated with an empty board. A request to lock an absent or invalid board is refused without starting the consent round.

The snapshot is a SHA-256 hash of the native Rholang serialized ordered list ["rhogov-args-at/1", boardId, groupId, boardOpener, options], with count, board ID, opener and codec recorded in the consent state. It commits only the public options present at start, not hidden commitments, authorship of individual arguments, or subsequent discussion. The native codec is not JSON. A client must verify the historical list/ordered prefix using the documented codec and trusted historical state; count alone is not a hash verification. No change to the hash after opening is permitted.

The state cell is consumed once; snapshot and optional lock are published together. The provisional lock lasts until a successful consent finish, not merely passage of the deadline; a successful finish removes only the lock owned by the matching round. The board is locked, not closed, during that interval. After the deadline, a non-opener can finish the round; releasing the lock does not require the original opener to return. The ordinary deadline and round-state checks still apply. The choice to use this duration and the snapshot-only default is open for team concurrence. Missing-board reservation, historical attribution and durable audit presentation remain separate design questions.

Issue/4, Group/4 and Group/5 installer strings are byte-identical to the previous head. Existing deployed contracts are not changed in place. New clients must probe consentArgsPolicySupported before sending the optional map; do not infer support from consentSupported, and do not silently fall back to legacy writes.


## Combined consent policy ABI

The candidate combines the roll/re-objection policy from
[consent policy](council-consent-policy.md) with snapshot/lock selection.
Probe `consentCombinedPolicySupported` before sending the exact combined map:

```text
["consent", [iid, "start", [index, blocks,
  {"version": "consent-policy/1", "rollPolicy": "open",
   "reobject": true, "freezeArgs": true}]]]
```

The older two-argument start retains frozen roll, final objections and
the proposed no-lock default. The freeze-only map retains frozen/final
behavior. The versioned roll/re-objection-only map defaults to no lock.
All accepted forms record one canonical versioned policy, and preserve
the top-level freezeArgs field for existing readers. Unknown fields,
versions and values refuse; clients must not downgrade or retry.
The board snapshot and optional lock are still applied in the same Issue
state transition as consent opening. Admission and re-objection do not
rewrite the snapshot, and finish releases only the matching lock.
These are candidate compatibility semantics, not team concurrence.
