// The command resolves its preset before parsing explicit settings.
export const CHARTER_V2_PREVIEW_USAGE =
  "/gov chain charter prepare <closed-issue-id> (signed default: simple-majority)\n" +
  "/gov chain charter prepare-v2 <closed-issue-id> --rule simple-majority\n" +
  "or: /gov chain charter prepare-v2 <closed-issue-id> --rule majority-with-quorum --quorum <n>/<d>";

export function parseCharterV2PreviewRule(args) {
  const [flag, id, quorumFlag, share] = args;
  if (flag === "--rule" && id === "simple-majority" && args.length === 2)
    return { id, version: 1, settings: {} };
  if (flag === "--rule" && id === "majority-with-quorum" && quorumFlag === "--quorum" && args.length === 4) {
    const parts = /^([1-9][0-9]*)\/([1-9][0-9]*)$/.exec(share);
    if (parts) {
      const numerator = Number(parts[1]), denominator = Number(parts[2]);
      if (Number.isSafeInteger(numerator) && Number.isSafeInteger(denominator) && numerator <= denominator)
        return { id, version: 1, settings: { quorum: { numerator, denominator } } };
    }
  }
  throw new Error("Select an explicit rule and, where required, an exact quorum fraction.\n" +
    CHARTER_V2_PREVIEW_USAGE);
}
