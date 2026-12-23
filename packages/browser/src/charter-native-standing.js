// SPDX-License-Identifier: Apache-2.0
// Read-only port of the Issue outcome branch of RhoGov standingProgram at
// a09e62c3d943fbf05471183f1ecec01ec080a5a0 (src/chain/gov.ts).
// Native pipeline, no caller-supplied ballots/mode and no self/write facet.
// Return the exact input addresses as well, so this diagnostic does not
// silently count standing influence from outside the committed charter roll.
const URI = /^rho:id:[a-z0-9]+$/;
const ID = /^success-charter-[a-f0-9]{64}$/;
const plain = value => !!value && Object.getPrototypeOf(value) === Object.prototype;
const lookupRead = (uri, caps, record) =>
  `lookup!(\`${uri}\`, *${record}) | for (@r <- ${record}) { match r { (_, c) => { ${caps}!(c) } c => { ${caps}!(c) } } }`;

export function charterStandingProgram(groupUri, groupId, issueUri, proposalId) {
  if (!URI.test(groupUri) || !URI.test(issueUri) || typeof groupId !== "string" || !groupId
      || !ID.test(proposalId)) throw new Error("Invalid pinned charter standing target");
  const gid = JSON.stringify(groupId), iid = JSON.stringify(proposalId);
  return `new return, lookup(\`rho:registry:lookup\`),
    trustLevels(\`rho:gov:trustLevels\`), censure(\`rho:gov:censure\`),
    resolveWeights(\`rho:gov:resolveWeights\`), tally(\`rho:gov:tally\`),
    gRec, gCaps, iRec, iCaps, r1, r2, r3, r4, r5, r6, lv, cs, trustCh, w, t in {
  ${lookupRead(groupUri, "gCaps", "gRec")} |
  ${lookupRead(issueUri, "iCaps", "iRec")} |
  for (@gc <- gCaps; @ic <- iCaps) {
    match [gc, ic] {
      [{"read": gRead, ..._}, {"read": iRead, ..._}] => {
        @gRead!("ratingsOf", [${gid}], *r1) |
        @gRead!("adminsOf", [${gid}], *r2) |
        @gRead!("censuresOf", [${gid}], *r3) |
        @gRead!("delegationsOf", [${gid}, ${iid}], *r4) |
        @iRead!("ballotsOf", [${iid}], *r5) | @iRead!("modeOf", [${iid}], *r6) |
        for (@ratings <- r1; @admins <- r2; @censures <- r3; @deleg <- r4; @ballots <- r5; @mode <- r6) {
          trustLevels!(ratings, admins, *lv) |
          for (@levels <- lv) {
            censure!(censures, levels, ratings, *cs) |
            for (@(discredited, levels2) <- cs) {
              match ratings.length() == 0 {
                true  => { trustCh!({}) }
                false => { trustCh!(levels2) }
              } |
              for (@trust <- trustCh) {
                resolveWeights!(ballots.keys().toList(), deleg, trust, *w) |
                for (@weights <- w) {
                  match ballots.keys().toList().length() == 0 {
                    true  => { t!(Nil) }
                    false => { tally!(ballots, weights, mode, *t) }
                  } |
                  for (@winner <- t) {
                    return!({"weights": weights, "winner": winner, "ballots": ballots, "mode": mode,
                             "admins": admins, "ratings": ratings, "censures": censures, "delegations": deleg})
                  }
                }
              }
            }
          }
        }
      }
      _ => { return!(("gov-error", "no facet", "read", ${JSON.stringify(groupUri)})) }
    }
  }
}`;
}

/** Exact known wire shape. When standing includes actors outside the signed
 * roll, refuse to guess eligibility or recalculate a different native tally.
 */
export function charterStandingOutcome(row, voters) {
  if (!plain(row) || !plain(row.ballots) || !plain(row.weights) || !plain(row.delegations)
      || !Array.isArray(row.admins) || !Array.isArray(row.ratings) || !Array.isArray(row.censures)
      || row.mode !== "approval"
      || !(typeof row.winner === "string" || row.winner === null))
    throw new Error("Malformed pinned native standing response");
  const member = v => typeof v === "string" && /^[A-Za-z0-9_-]{1,128}$/.test(v);
  const pair = v => Array.isArray(v) && v.length === 2 && v.every(member);
  if (!row.admins.every(member) || !row.ratings.every(v => Array.isArray(v) && v.length === 3
        && member(v[0]) && member(v[1]) && Number.isSafeInteger(v[2]))
      || !row.censures.every(pair) || !Object.entries(row.delegations).every(pair))
    throw new Error("Malformed pinned native standing inputs");
  const roll = new Set(voters);
  const inputs = [...row.admins, ...row.ratings.flatMap(r => r.slice(0,2)), ...row.censures.flat(),
    ...Object.entries(row.delegations).flat(), ...Object.keys(row.ballots), ...Object.keys(row.weights)];
  if (inputs.some(addr => !roll.has(addr))) return null;
  return { mode: row.mode, ballots: row.ballots, weights: row.weights,
    winner: row.winner === "Nil" ? null : row.winner };
}
