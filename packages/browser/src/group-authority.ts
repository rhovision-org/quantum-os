// #103/#107 candidate admission boundary, not a wire verifier.
// Only independently established, locally admitted observations may be
// supplied here. Dyncap continuity cannot authenticate a forwarded record
// independently. Do not populate this API directly from network messages.
import { canonicalJson, sha256Hex } from "./qos-process.js";

const HEX = /^[0-9a-f]{64}$/;
const NONCE = /^[0-9a-f]{32}$/;
const MAX_MEMBERS = 128;
const MAX_OBSERVATIONS = 256;
export interface MembershipSnapshot {
  readonly group: string;
  readonly epoch: number;
  readonly members: readonly string[];
  readonly policy: "active-distinct-two-thirds-min-two";
  readonly threshold: number;
  readonly id: string;
}
export interface GroupAction {
  readonly group: string;
  readonly snapshot: string;
  readonly nonce: string;
  readonly resource: string;
  readonly version: number;
  readonly payloadHash: string;
}
export interface LocalApproval {
  readonly anchor: string;
  readonly group: string;
  readonly nonce: string;
  readonly action: string;
}
export type Decision =
  | { ok: true; action: string; receipt: string; anchors: string[] }
  | { ok: false; reason: "invalid" | "stale" | "replayed" | "quorum" };

const hash = (domain: string, value: unknown) =>
  sha256Hex(canonicalJson([domain, value]));
const versionValid = (n: number) => Number.isSafeInteger(n) && n >= 0;

/** The caller must supply a membership set already authorized by the group.
 * No bootstrap, transitions, or authority are inferred from a local roster.
 * #107 specifies active members; #103 leaves weighting open. This explicit
 * candidate uses distinct anchors, no trust/delegation weights, minimum two
 * as in the existing censure rule. A different policy needs a new identifier.
 */
export async function membershipSnapshot(group: string, epoch: number, members: readonly string[]): Promise<MembershipSnapshot> {
  if (!HEX.test(group) || !versionValid(epoch) || members.length > MAX_MEMBERS ||
      !members.length || members.some(a => !HEX.test(a)) || new Set(members).size !== members.length) {
    throw Error("invalid membership snapshot");
  }
  const sorted = Object.freeze([...members].sort());
  const body = {group, epoch, members: sorted, policy: "active-distinct-two-thirds-min-two" as const,
    threshold: Math.max(2, Math.ceil(2 * sorted.length / 3))};
  return Object.freeze({...body, id: await hash("qos/group-membership/1", body)});
}

export async function groupActionHash(a: GroupAction): Promise<string> {
  if (!HEX.test(a.group) || !HEX.test(a.snapshot) || !NONCE.test(a.nonce) ||
      !HEX.test(a.resource) || !versionValid(a.version) || !HEX.test(a.payloadHash)) {
    throw Error("invalid group action");
  }
  return hash("qos/group-action/1", {group:a.group,snapshot:a.snapshot,nonce:a.nonce,
    resource:a.resource,version:a.version,payloadHash:a.payloadHash});
}

/** Bind the exact proxy mutation, not just its target or a yes/no poll. */
export async function proxySetPayloadHash(change: unknown): Promise<string> {
  return hash("qos/proxy-set/1", change);
}

/** Pure check over a trusted resource-local view of the admitted journal.
 * The resource must atomically recheck version/snapshot and record the
 * receipt with the mutation. This function alone does not provide that
 * transaction, distributed finality, admission, or authenticated genesis.
 */
export async function authorizeGroupAction(input: {
  snapshot: MembershipSnapshot;
  action: GroupAction;
  currentVersion: number;
  actualPayloadHash: string;
  approvals: readonly LocalApproval[];
  contested: ReadonlySet<string>;
  spent: ReadonlySet<string>;
}): Promise<Decision> {
  const {snapshot:s, action:a, approvals} = input;
  if (approvals.length > MAX_OBSERVATIONS || !versionValid(input.currentVersion)) return {ok:false,reason:"invalid"};
  // Reconstruct rather than trusting supplied threshold or mutable metadata.
  const current = await membershipSnapshot(s.group,s.epoch,s.members).catch(()=>null);
  if (!current || current.id !== s.id || current.policy !== s.policy || current.threshold !== s.threshold) return {ok:false,reason:"invalid"};
  const digest = await groupActionHash(a).catch(()=>null);
  if (!digest || a.payloadHash !== input.actualPayloadHash) return {ok:false,reason:"invalid"};
  if (a.group !== current.group || a.snapshot !== current.id || a.version !== input.currentVersion) return {ok:false,reason:"stale"};
  const receipt = await hash("qos/group-action-receipt/1", [a.group,a.nonce]);
  if (input.spent.has(receipt)) return {ok:false,reason:"replayed"};
  const eligible = new Set(current.members);
  const observed = new Map<string, Set<string>>();
  for (const approval of approvals) {
    if (approval.group !== a.group || approval.nonce !== a.nonce ||
        !eligible.has(approval.anchor) || input.contested.has(approval.anchor) ||
        !HEX.test(approval.action)) continue;
    const set = observed.get(approval.anchor) ?? new Set<string>();
    set.add(approval.action);
    observed.set(approval.anchor,set);
  }
  // An equivocator does not count even when one observation matches.
  const anchors = [...observed].filter(([,v])=>v.size===1&&v.has(digest)).map(([k])=>k).sort();
  if (anchors.length < current.threshold) return {ok:false,reason:"quorum"};
  return {ok:true,action:digest,receipt,anchors};
}
