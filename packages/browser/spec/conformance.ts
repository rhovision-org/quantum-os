// conformance.ts — what is established about each target clause today.
//
// Every clause is always target. This file records only the current evidence
// position; `unverified` is the default and is not a claim of conformance.

import { CLAUSES } from "./clauses.js";
import type { ConformanceRecord, ConformanceVerdict, EvidenceKind, TestLocator } from "./types.js";

interface Override {
  verdict: ConformanceVerdict;
  kind: EvidenceKind;
  checkIds?: string[];
  locators?: TestLocator[];
  note: string;
}

const IN_ROOM: Override = {
  verdict: "partial",
  kind: "inspection",
  locators: [{
    file: "packages/signaling/src/server.ts",
    contains: "private holdSeat(roomId: string, peerId: string): void {",
  }],
  note:
    "Signaling holds a seat across a socket blip and replay is harmless for sealed frames, but "
    + "queued transport state and agent/browser outboxes are in-memory only; see G-TRANSPORT-DURABILITY.",
};

const OVERRIDES: Record<string, Override> = {
  "L-SCOPE": {
    verdict: "violated", kind: "inspection",
    note: "Module-level activeRoom/uiActiveRoom aliases select room state globally; see G-ALIASES.",
  },
  "L-WRITE": {
    verdict: "violated", kind: "inspection",
    note: "Inbound branches mutate, persist, broadcast and paint inline; see G-INLINE-HANDLERS.",
  },
  "L-EFFECT": {
    verdict: "violated", kind: "inspection",
    note: "Persistence, broadcast and DOM painting happen inside the deciding branch; see G-INLINE-HANDLERS.",
  },
  "L-PERSIST": {
    verdict: "violated", kind: "inspection",
    note: "Per-room invariants span independent localStorage keys with no declared schema/atomic unit; see G-STORAGE-ATOMICITY.",
  },
  "L-TRUTH": {
    verdict: "violated", kind: "inspection",
    note: "Group chain/locker URIs are local annotations with no chain-confirmation boundary; see G-CHAIN-METADATA.",
  },
  "L-MIRROR": {
    verdict: "violated", kind: "inspection",
    note: "Hand-synced protocol ports exist without generation or registered parity evidence; see G-MIRRORS.",
  },
  "P-EPOCH": {
    verdict: "violated", kind: "inspection",
    note: "Async handlers re-assert activeRoom after await instead of checking a scope epoch; see G-AWAIT-RESYNC.",
  },
  "P-RESUME": IN_ROOM,
  "U-SCOPE": {
    verdict: "violated", kind: "inspection",
    note: "Renders read ambient activeRoom aliases and guard with isUiActive() instead of receiving scope; see G-ALIASES.",
  },
  "C-SIGN": {
    verdict: "violated", kind: "inspection",
    note: "Two browser key systems plus an in-memory CLI nonce map; see G-SIGNING-KEYS.",
  },
  "C-RELAY": IN_ROOM,
  "C-MEMORY": {
    verdict: "violated", kind: "inspection",
    note: "Transcript append and store JSON writes have no shared commit record; see G-DAEMON-COMMIT.",
  },
  "C-STORAGE": {
    verdict: "violated", kind: "inspection",
    note: "Storage keys are declared in the registry but invariants span keys and tabs lack a conflict rule; see G-STORAGE-ATOMICITY and G-TABS.",
  },
  "C-MIRROR": {
    verdict: "violated", kind: "inspection",
    note: "Shared ports are not registered with parity evidence; see G-MIRRORS.",
  },
};

export const CONFORMANCE: ConformanceRecord[] = CLAUSES.map((clause) => {
  const override = OVERRIDES[clause.id];
  if (override) return { clauseId: clause.id, ...override };
  return {
    clauseId: clause.id,
    verdict: "unverified",
    kind: "inspection",
    note: "No conformance claim has been established.",
  };
});
