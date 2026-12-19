import type { Delegation, Group, Member, Role } from "./gov.js";
import { digest, randomHex, roomSigner, verifyRoomRecord, type RoomRecord } from "./room-signatures.js";
import { createMembershipProtocol, membershipScope } from "./group-membership-core.mjs";
export { membershipScope, MEMBERSHIP_RECEIPT, signedGroupId } from "./group-membership-core.mjs";

type Root = { kind: "root"; nonce: string; peer: string; label: string; name: string; createdAt: number };
type Invite = { op: "invite"; group: string; seq: number; target: string; peer: string; label: string; role: Role; after: string };
type Reply = { [Op in "accept" | "decline"]: { op: Op; group: string; seq: number; invite: string } }["accept" | "decline"];
type Exit = { op: "exit"; group: string; seq: number };
type Remove = { op: "remove"; group: string; seq: number; target: string };
type Succeed = { op: "succeed"; group: string; seq: number; target: string; snapshot: string };
export type MembershipEvent = Invite | Reply | Exit | Remove | Succeed;
type Receipt = RoomRecord<MembershipEvent>;

export interface MembershipLog {
  root?: RoomRecord<Root>;
  baseline?: Record<string, Member>;
  records: Receipt[];
  deferred?: Receipt[];
}

interface MembershipProtocol {
  rootId(root: RoomRecord<Root>): string;
  groupFromRoot(room: string, id: string, root: unknown): Group | null;
  bindMembershipPeer(group: Group, peer: string, key: string): boolean;
  nextMembershipAction(group: Group, key: string): {
    seq: number; pending: RoomRecord<Invite>[]; departed(target: string): string;
    succession: { snapshot: string; threshold: number } | null;
  };
  mergeMembership(group: Group, room: string, records: unknown[]): boolean;
  mergeMembershipSnapshot(group: Group, room: string, records: unknown): boolean;
  delegationApplies(group: Group, from: string, delegation: Delegation): boolean;
  pruneDelegations(group: Group): void;
}

const protocol: MembershipProtocol = createMembershipProtocol({ digest, verifyRoomRecord });
export const { groupFromRoot, bindMembershipPeer, nextMembershipAction, mergeMembership,
  mergeMembershipSnapshot, delegationApplies, pruneDelegations } = protocol;

export const membershipSigner = (room: string, seed: Uint8Array) => roomSigner(seed, membershipScope(room));

export function createSignedGroup(room: string, seed: Uint8Array, peer: string, label: string, name: string): Group {
  const root = membershipSigner(room, seed).sign<Root>({ kind: "root", nonce: randomHex(16), peer, label, name, createdAt: Date.now() });
  const group = groupFromRoot(room, protocol.rootId(root), root);
  if (!group) throw new Error("Group names can have up to 240 characters.");
  return group;
}
