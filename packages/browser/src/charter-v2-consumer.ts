// Versioned charter helpers; the current transport still uses v1.
import { charterProposalId, verifyCharterAuthorizations } from "./charter-chain.js";
import { buildCharterV2, charterReferenceV2, readCharterReferenceV2 } from "./charter-protocol-v2.js";
import { projectLegacySuccessCharterBody } from "./success-charter.js";

interface Observation {
  id: string; gid: string; title: string; mode: string; options: string[];
  status: string; voters: string[]; guests: string[]; rollLog: unknown[];
}

interface TrustedGroup {
  groupId: string;
  charterHash: string;
  // Supply independent group wallet evidence, not roles from the artifact.
  members?: readonly { anchor: string; revAddr: string; role: "admin" | "member" }[];
}

export const buildQosCharterV2 = (body: unknown, rule: unknown) =>
  buildCharterV2(body, rule, projectLegacySuccessCharterBody);

export const encodeQosCharterReferenceV2 = (artifact: unknown, voters: string[]) =>
  charterReferenceV2(artifact, voters, projectLegacySuccessCharterBody);

export function readQosCharterReferenceV2(observation: Observation, artifact: unknown, trusted: TrustedGroup) {
  if (!trusted.groupId || observation?.gid !== trusted.groupId ||
      observation.id !== charterProposalId(trusted.charterHash))
    throw new Error("unexpected charter proposal or group");
  return readCharterReferenceV2(observation, artifact, projectLegacySuccessCharterBody,
    (checked: { charterHash: string; signatures: string[] }) => {
      if (!trusted.members?.length) throw new Error("independent wallet membership is required");
      return verifyCharterAuthorizations(checked, [...trusted.members]).valid === true;
    });
}
