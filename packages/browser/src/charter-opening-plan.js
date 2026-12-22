// Pure Issue/4 opening plan: the writer and exact-term reader can both use it.
// This checks the artifact encoding, not its wallet authority or finality.
import { OPTIONS, frozenRoll, opening as openingV1 } from "./charter-policy.js";
import { charterReferenceV2 } from "./charter-protocol-v2.js";

export function charterOpeningPlan(artifact, voters, projectLegacy) {
  if (artifact?.schema === "success-charter/1" && artifact.version === 1) {
    return { ...openingV1(artifact, voters), mode: "approval" };
  }
  if (artifact?.schema !== "success-charter/2" || artifact.version !== 2) {
    throw new Error("unsupported charter opening version");
  }

  const roll = Object.freeze(frozenRoll(voters));
  const { reference, title } = charterReferenceV2(artifact, roll, projectLegacy);
  // Both currently defined v2 majority policies use the Issue/4 approval
  // transport. Their specific rule/settings are bound in the signed artifact
  // and reference, not inferred from a group setting or the transport mode.
  return Object.freeze({
    voters: roll, options: Object.freeze([...OPTIONS]),
    locator: reference.locator, title, mode: "approval",
  });
}
