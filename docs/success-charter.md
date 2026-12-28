# Success charter handoff

The [identity boundary](success-charter-identity-boundary.md) describes the relationship between room identity and the chain signer.

New browser proposals use `success-charter/2`. The signed artifact includes the
rule identifier, version and settings. The default preset is `simple-majority`
with no turnout requirement. Read-back uses the signed rule even if the preset
later changes. The local approval poll and group-admin checks still apply.
Existing `qos/charter-ref/1:` references remain readable. V1 publication is
disabled in the browser and public submission API. Historical compatibility
tests use a separate loopback-only fixture. See [#291](https://github.com/rhovision-org/quantum-os/issues/291).

## Legacy V1 shape for historical reads

```json
{
  "schema": "success-charter/1",
  "version": 1,
  "group": { "id": "grp-…", "name": "…", "uri": "…" },
  "objectives": [
    { "id": "obj-1", "title": "…", "keyResults": ["…"], "owner": "cap:peer/dyn:…" }
  ],
  "decisions": [
    { "issueId": "i-1", "pollId": "p-1", "lemmaHash": "…", "result": "adopted", "quorum": { "yes": 3, "no": 1 } }
  ],
  "members": [
    { "anchor": "cap:peer/dyn:…", "role": "admin", "signature": "…" },
    { "anchor": "cap:peer/dyn:…", "role": "member" }
  ],
  "ratifiedAtSeq": 42,
  "proposer": "cap:peer/dyn:…",
  "charterHash": "…",
  "signatures": ["…"]
}
```

## Canonical hash

- The hash is SHA-256 over canonical JSON of the **content**: schema, version,
  group, objectives, decisions, members, `ratifiedAtSeq`, and `proposer`.
- `charterHash` and `signatures` are excluded, so signing does not change the id.
- Canonical JSON sorts object keys; reordering fields does not change the hash.
- The hash is the idempotency key for the handoff.

## Validation

`validateSuccessCharter(value, { requireSignatures })` checks:

- schema and version;
- non-empty group id/name, at least one objective, decision, and member;
- valid roles (`admin` / `member`), key-result strings, and quorum shape;
- non-negative integer `ratifiedAtSeq` and a non-empty proposer;
- lowercase 64-hex `charterHash`, recomputed and compared;
- signatures are non-empty strings; a handoff requires at least one;
- **no raw room capability** anywhere in a value or field name.

A draft may be unsigned for preview. A handoff must be signed and authorized by
the group decision.

## Handoff lifecycle

1. The group ratifies the charter through `/gov` + `/poll`/`/vote`.
2. The decision is recorded with `/lemma`; ids/hashes are captured.
3. The group builds `success-charter/2` and previews the exact payload.
4. The preview checks the existing admin wallet and binds its secp256k1
   signature to the charter hash and the claimed room anchor. The anchor is
   attribution, not a dyncap seed signature.
5. After separate human confirmation, the handoff submits through the existing
   RhoGov/Rholo path with the charter hash as the idempotency key.
6. The group records the proposal id and charter hash after matching read-back.
7. A read-only status query returns `pending | unknown`. A closed issue is not
   charter ratification.

Failure leaves the off-chain record intact and reports the error. There is no
automatic re-handoff and no silent chain write.

## Security boundaries

- **Never export `cap:room:…`.** It is a bearer secret; use the group id/hash and
  a display label.
- Personal goals, habits, and private notes are not part of the artifact.
- The existing REV wallet signs the charter authorization. Room attribution
  does not prove dyncap seed possession or replace group authorization.
- AI may draft or summarize a charter, but cannot sign or trigger the handoff.

## Status

| Piece | State |
|---|---|
| canonical builder/validator + tests | implemented |
| no-room-cap / no-personal-state checks | implemented |
| chain submission + status query | #291, cross-repo |
| compact group panel | later |

Tests: `packages/browser/test/success-charter.test.mjs`.


## Concrete RhoGov Issue/4 transport — #291

This is a **human-authorized**, never automatic chain action. A group must
already have a known `Group/4` and `Issue/4` registry URI, and the signer's
existing REV wallet must be a member and admin of that on-chain group. A signed
room announcement of a wallet address does **not** substitute for the on-chain
Group membership check.

### Interactive commands

After `/gov show <group>`, `/gov chain install` (if necessary), and
`/gov chain push`, hold a **closed** approval poll linked to a group issue.
Options must uniquely identify `approve`, `reject`, and optionally `abstain`
(or accepted synonyms). Preparation applies the signed V2 rule: approval
weight must strictly exceed rejection weight, and the configured quorum (if
any) must be met, including equality at its threshold. Only direct, eligible
current-seat ballots selecting exactly one recognized option count toward
turnout. Abstention counts toward turnout but not the approve/reject
denominator; a missing or withdrawn ballot does not count as abstention.
Invalid choices and ballots outside the current electorate are omitted.
Delegation contributes resolved weight, not additional direct turnout.
Preparation and handoff re-evaluate the currently observed room membership
and accepted ballots; this is not an independent closing-time snapshot.
A per-group default override is not implemented.

```text
/gov issue list
/gov chain charter prepare <closed-issue-id>
/gov chain charter prepare <closed-issue-id> --rule majority-with-quorum --quorum 1/2
/gov chain charter export-v2 <exact-preview-hash>
/gov chain charter handoff-v2 <exact-preview-hash>
/gov chain charter status [64-hex-charter-hash]
```

Choose one of the two preparation commands above. The first signs the default
preset. The second signs an explicit quorum. Use `export-v2` for the exact signed JSON.
The read-only preview shows the rule, content hash,
Proposal ID, accepted poll counts and omitted ballot-record counts,
target node and RhoGov Issue URI. It uses the
signer's existing dyncap anchor and wallet, and validates the **secp256k1**
wallet signature and its already published group REV address. The
`ratifiedAtSeq` field is the signer's *observed* dyncap sequence at
preparation time; it is not by itself a cryptographic poll-close receipt.
The current release requires at least one authorized admin wallet signer;
full multi-party signing/independent council tally are separate promotion gates.

`handoff-v2` requires a separate human confirmation of **exact charter hash,
Proposal ID, node endpoint, Group/4 and Issue/4 contracts, wallet and
configured phlo parameters**. The transient preview binds these values and
the configured shard (the node still reports the actual deploy shard).
A changed target, wallet, room or admin context requires preparation again;
the browser rechecks the binding after read-before-write and before invoking
the charged deploy callback. No private key is stored in the preview.
This is a configuration binding, not independent network identity or
finality verification. It attempts at most one signed deploy; uncertain
outcomes are not automatically retried. If the
immutable Issue is already present, the exact canonical title and signers
must match or it fails closed. A missing proposal (including explicit Nil)
authorizes an absence claim only when both `issueOf` and the Issue/4 index
are read at the same explicit block hash. If that pinned snapshot cannot be
read, handoff refuses to submit. This is snapshot-level consistency, not a
proof of finality or of atomic read-before-write across concurrent submitters.
Group metadata records only a proposal
ID/hash/Issue URI after independent read-back of the exact reference.

`status` is read-only and reports `pending | unknown` under the current
Issue/4 protocol. It checks locally available signed bytes after a browser reload. The status carries read-block provenance, including
whether the observation could come from an unfinalized tip. **Do not**
interpret an opener's `closed` or `proposed` result as independent
multi-stakeholder approval/rejection; native tally + council policy
verification is still required for those labels.

### Reading a version 2 reference

Status recognizes a version 2 reference without treating it as verified policy.
A hash-only read reports the proposal as pending and the signed charter as
unverified. It does not publish a version 2 charter or establish ratification.

### Legacy on-chain encoding (success-charter/1)

The proposal id is `success-charter-<charterHash>`.

The immutable Issue/4 title uses `qos/charter-ref/1:` plus URI-encoded canonical JSON.
It binds the charter content hash, sorted signer public keys, a SHA-256 URN for
the exact signed file, a digest of the sorted Group/4 voter addresses and the
rule. The opening sends every address as an Issue/4 voter. Reject guest rolls,
any logged roll edit (including before the first ballot), and digest drift.
Group/4 and Issue/4 are separate contracts. An opening-block membership
comparison is still needed to rule out a concurrent change.

The browser keeps the signed file under its URN in local storage before
submission. A different browser needs a copy from the group. The reference
alone proves neither availability nor authorization. A matching local copy
is reported as `hash-verified`. Missing bytes are reported as `unavailable`.
Older full-title proposals require separate inspection and block a new
submission under the same id.

For legacy `success-charter/1` only, one explicit choice per voter counts
toward turnout. Strictly more than half
the frozen roll must cast approve, reject or abstain. Below that threshold the
audit reports `no-quorum`. The current interpretation includes abstention weight
in cast weight. Approval requires strictly more than half that weight and a
matching native winner. A diagnostic never changes the chain-facing status.
V2 instead evaluates the signed rule and excludes abstention weight from the
approval denominator. Its matched native tally audit remains diagnostic and
does not establish finality or independent ratification.
A common deadline and a pinned settlement and native tally are outstanding.

Signatures use `sc1:<anchor>:<compressed-secp256k1-pubkey>:<compact-signature>`
over `SHA-256("qos:success-charter/1:handoff\\n" + charterHash + "\\n" + anchor)`.
They are verified against published group wallet addresses. This is
cryptographic **wallet** authorization, but the pre-existing dyncap
anchor-to-wallet binding is room/TOFU metadata, not a publicly verifiable
seed proof. No AI agent may sign or initiate the handoff.

The existing `Group/4`/`Issue/4` contracts remain unchanged. No Rholo
consensus change is required. On-chain status `approved`/`rejected`
requires an independently verified vote/tally; no implicit promotion is
implemented here. See
[RhoGov handoff protocol](https://github.com/rhovision-org/rhogov/blob/main/docs/success-charter-handoff.md)
for cross-repo source and exact evidence requirements.


### Mandatory trust classification (QOS/1 review)

- `walletSignature = secp256k1-wallet-verified`: the `sc1` authorization proves control of the matching REV wallet key for the domain-separated charter hash and claimed anchor.
- `dyncapAttribution = hash-only-tofu-unverified`: the room anchor is hash/TOFU attribution, **not** a dyncap seed signature or proof of seed possession.
- `pollRatification = not-independently-verified`: a room poll and Issue/4 record are not independent council ratification.

Reserve "signed" for the verified secp256k1 wallet authorization and on-chain deploy. Never label the room journal or dyncap anchor cryptographically signed.

### Transport preflight and privacy parity

Both handoff adapters validate the canonical content hash and reject reserved
private-state field names (including underscore/hyphen variants) before
network access. The shared negative fixture exercises rehashed, wallet-authorized
synthetic private fields: a valid hash or wallet signature does not override
this restriction. Field-name checks are not semantic detection of sensitive
information embedded in ordinary free text. QuantumOS status-by-hash inspects
the same observed record instead of selecting a second moving tip. No change
to council policy, finality, or status promotion is made.

### Opening receipt diagnostics

When settlement is available, the handoff rechecks the observed height-zero
hash, requires finalized success and settlement confirmation for the submitted
signature, and matches the execution result to the same block. Group/4 and
Issue/4 must each return exactly one value at that explicit block hash. Missing
or mismatched response-block metadata is refused. The electorate, signed
artifact, and signer membership are checked against the opening-block post-state.
The application distinguishes a node-reported `opened` result from `already`;
neither is an independent proof of execution-time membership or ratification.
If the original receipt cannot be verified, a matching proposal observation is
still only `pending`, with `openingEvidence: unverified` and a diagnostic reason.
A pre-existing proposal does not establish original opening provenance.

### D-1 browser handoff and durable journal

The browser charter command now uses a dedicated D-1 signer, separate from
the general-purpose legacy deploy helper and the disposable legacy CLI fixture.
The human preview and confirmation include the node-reported network, primary
shard, and genesis. The signer requires the shard topology and height-zero
hash to agree, rechecks the confirmed identity immediately before signing,
and refuses old or unsupported nodes rather than silently downgrading.
This is a human-confirmed node-reported identity, not independent chain
authentication. The signed preimage follows the RhoGov D-1 known-answer vector.

Before the sole POST, an origin-local journal stores the signature, public
deployer, exact signed deploy data, term digest, destination and charter
reference, then reads back the identical bytes. No private key is journaled.
Web Locks serializes submissions in the same browser origin. Missing locks,
unavailable storage, or an existing journal entry prevent sending. The journal
is retained even for a definite refusal; no automatic clearing or retry.
A lost reply can be inspected through the status command using the charter
hash and the original saved endpoint. This is a local at-most-one-send barrier,
not a cross-device exactly-once protocol: clearing browser data, another
origin, or a different client is outside its scope.

The legacy CLI fixture still checks the old Issue/4 handoff separately, not
the new D-1 browser transport. The new signer and journal tests use a
deterministic simulated transport; disposable D-1 node qualification of the
browser path remains outstanding. Exact signed-term-to-contract execution
proof, ordering and closing/tally evidence are still required for ratification.
No status is promoted to approved/rejected.


### Signed opening intent and D-1 recovery qualification

Journal v2 commits a SHA-256 digest of canonical destination context in a
comment inside the signed Rholang term, without publishing the raw endpoint
or changing the contract ABI. The context includes the original group and
issue URIs, charter ID and locator, wallet and chain identity. Recovery
verifies the signature, checks that context, reconstructs the precise
expected Issue/4 opening from the artifact and pinned electorate, and
compares the signed term byte for byte. An unrelated validly signed deploy
or a changed destination cannot pass this check. V1 receipts remain retained
and block retries; they are not silently promoted to authenticated intent.

The new separate CI job builds the pinned RhoGov D-1 fixture at
`f2806bdd028259135a90d52fc80eda35b7446709`. It uses a fresh loopback node and
throwaway fixture key, creates contracts and a group, persists the journal,
drops the real accepted HTTP response, recreates the storage adapter,
checks finalized inclusion and the exact signed opening, and asserts one
charter POST. This is a module-level qualification, not a real browser
reload or a browser Web Locks implementation test. The existing legacy
fixture remains separate. A CI artifact records source, executable digest,
genesis, deploy ID, block hash, term digest, and POST count. No live result
is claimed until that job completes successfully.

Authenticated signed intent does not independently authenticate registry
installation, node responses, execution ordering, or the first opening
event. Ratification remains pending.

### Hash-bound inclusion and installation diagnostics

Rholo source `f2806bdd028259135a90d52fc80eda35b7446709` defines
`GET /api/v1/block/{hash}/raw` as the protobuf preimage used by
`hash_block` (BLAKE2b-256 over `BlockMessageProto` with block hash zeroed
and block signature cleared). The v2 receipt reader now requires this
preimage, hashes it locally, parses the actual processed deploy from
`RholangStateProto`, and checks the D-1 signature and exact signed data
against the receipt. No JSON-summary or byte-substring substitute is
accepted. Duplicate, missing, errored, mismatched or unsupported selected
deploys fail closed. The parser has a 16 MiB preimage limit and is deliberately
scoped to the pinned protobuf format and attachment-free D-1 deploys.
V1/legacy observations remain unverified.

A separate read-only installation diagnostic checks the inclusion and
D-1 signature of an exact Group/4 or Issue/4 installer, its reported
settlement block and the singleton installed-kind/URI/owner result. The
disposable recovery job records these diagnostics for both installations
and the charter opening. This does not authenticate the registry COMM
event or prove that the same capability is subsequently resolved. It
does not elevate arbitrary existing contract URIs.

The hash of bytes returned by a node binds those bytes to the reported
block hash, but neither authenticates that hash as part of a trusted
finalized DAG nor proves execution. In the pinned Rholo source,
`BlockReportApi::block_report` replays blocks only on a read-only node;
its report is still an observation unless independently replayed and
verified against trusted roots. A future witness must bind registry
insertion and lookup, actual facet invocation and electorate at the
opening COMM, not simply deploy order or matching pre/post snapshots.
Accordingly `contractIdentityEvidence` and `executionOrderEvidence`
remain `unverified`. All charter-facing states remain pending.

### Registry/replay evidence boundary and causal installation paths

The pinned runtime implements registry lookup and insertion in native state
(`rholang/src/system_processes.rs`): arbitrary URI derivation hashes the
execution random state's serialized bytes, not the source term. Signed
insertion uses a deployer-derived URI and a nonce. A matching URI string,
the installer signature, or a matching COMM count cannot establish the
actual native registry mapping. The block's EventProto commits channel
and event hashes, not the data and continuation preimages necessary to
interpret those events.

The selected ProcessedDeploy now yields a domain-separated BLAKE2b-256
commitment over its ordered, length-framed EventProto bytes, with counts
of produce/consume/comm. It checks oneof framing, not the semantic
validity of each event. The raw block decoder also extracts the committed
justifications. A bounded DAG walk checks each fetched block hash, shard,
and decreasing height along edges, and requires paths from the opening
block to both installation blocks. A same-block installation is refused
rather than treated as proof of order. No claim of consensus or total
ordering follows from these paths.

The isolated D-1 CI fixture captures raw preimages for this bounded walk
and the three selected deploys, and rechecks their hash paths and event
commitments offline. It emits a checksummed raw witness artifact, using
only the disposable fixture's chain. This is not a replay of RSpace.

For independent registry/transition verification, a verifier must start
from authenticated pre-state roots and the pinned runtime, reproduce
native state and random derivation, bind the installed facet map to the
lookup result, check the actual invocation and membership at its COMM,
consume the recorded trace, and match the resulting post-state, execution
status and cost. The read-only `/reporting/trace` endpoint is opt-in and
does not by itself prove these obligations. No user or operator-supplied
JSON claim is accepted as a substitute. Registry binding, replay semantics,
finality authentication and ratification remain unverified.

## Offline replay of the disposable charter fixture

The browser checks above still stop at inclusion and recorded evidence. The
D-1 CI job also runs a separate Rust example after the producer stops. Its
trust inputs are the reviewed fixture driver, its expected signed commands
and genesis, the repository's bonds.txt and wallet.txt, and the Rholo source
revision pinned in scripts/localnet/charter-replay.sh. A bare witness from
the earlier ancestry walk can stop at the first installer. It lacks the
preceding history and the native genesis allocations needed for replay.

The driver walks the sole parent back to height zero, verifies the block
preimages and compares each selected D-1 term against the fixture. The
example uses a fresh store, replays genesis from the runtime's empty root,
sets the chain domain and runs RecoveryReplay through the opening block.
The runtime derives random streams from the block and deploy index, rigs
the recorded trace, enforces status and cost and checks the resulting roots.
The fixture requires one successful user deploy per selected block.

For each installer the harness reads the deploy-ID channel directly from
the replayed state. It checks the kind, owner and returned URI, requires
an absent registry entry before installation, then checks three distinct
write-only private capabilities under admin, read and self. It compares
the full installed value at both boundaries of the opening block. The
exact opening command invokes Issue.self. Its result channel must go
from empty to a single opened tuple for the expected proposal, group and
opener. No HTTP result supplies that replayed answer.

To reproduce on Linux with the node build prerequisites, check out the
reported QuantumOS head. Download qos291-d1-recovery-evidence outside the
checkout. From the checkout root copy qos291-replay-input.json into place
and run bash scripts/localnet/charter-replay.sh. This fetches the pinned
source and builds an example in a temporary checkout. Only the build needs
network access. Compare the output JSON with the original artifact.
The checksum manifest covers the input, verdict, refusals, binary digest
file and both genesis files. The executable digest identifies that build.
A byte-identical rebuild across toolchains is not assumed.

Negative controls run in two layers. Fresh processes receive incorrect
expectations against intact signed blocks. A second set of probes mutates
the opening user deploy below block signature validation, with a fresh
runtime fork for each case. Those probes omit block system deploys and use
a matching user-only control. Their roots are never used for acceptance.

This is a locally trusted linear fixture. The input file carries expectations
and cannot authenticate its own origin. No browser status is promoted.
The fixture does not establish public consensus finality, the electorate
at the opening event, the first closing transition or ratification.
