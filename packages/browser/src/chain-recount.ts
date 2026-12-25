// chain-recount.ts — check how a decision made on a chain was reached (#484 step 6).
//
// The Issue contract stores the ballots and, separately, the opener's claim
// about them (`resultsOf`); the Group contract stores ratings, admins,
// delegations and censures. No contract counts votes. So a reader recounts:
// one read-only query hands those facts to the node's own natives
// (rho:gov:trustLevels → :censure → :resolveWeights → :tally) and answers the
// winner they compute. Nothing here counts votes in TypeScript; it only builds
// that query and compares its answer with the claims made about it — the
// opener's on chain and the room's own closed poll.
//
// One input the chain does not hold: whether the group counts by trust or one
// member, one vote (#498). The room records that rule, so the reader passes it
// and the report says it came from the room.
//
// Pure: no DOM, storage or network. test/state/chain-recount.test.mjs.

const q = (s: string) => JSON.stringify(String(s));

/** Both registry reply shapes, like rgov-core's readProgram. */
const lookupRead = (uri: string, caps: string, rec: string) =>
  `lookup!(\`${uri}\`, *${rec}) | for (@r <- ${rec}) { match r { (_, c) => { ${caps}!(c) } c => { ${caps}!(c) } } }`;

/**
 * The recount query. `rule` is the group's vote-weight rule: under "equal"
 * every voter's base weight is 1 (trust is passed as {}), under "trust" it is
 * the trust levels after censure, as the natives compute them.
 */
export function recountProgram(groupUri: string, issueUri: string, gid: string, iid: string, rule: "equal" | "trust"): string {
  return `new return, lookup(\`rho:registry:lookup\`),
    trustLevels(\`rho:gov:trustLevels\`), censure(\`rho:gov:censure\`),
    resolveWeights(\`rho:gov:resolveWeights\`), tally(\`rho:gov:tally\`),
    gRec, gCaps, iRec, iCaps, r1, r2, r3, r4, r5, r6, r7, lv, cs, trustCh, w, t in {
  ${lookupRead(groupUri, "gCaps", "gRec")} |
  ${lookupRead(issueUri, "iCaps", "iRec")} |
  for (@gc <- gCaps; @ic <- iCaps) {
    match [gc, ic] {
      [{"read": gRead, ..._}, {"read": iRead, ..._}] => {
        @gRead!("ratingsOf", [${q(gid)}], *r1) |
        @gRead!("adminsOf", [${q(gid)}], *r2) |
        @gRead!("censuresOf", [${q(gid)}], *r3) |
        @gRead!("delegationsOf", [${q(gid)}, ${q(iid)}], *r4) |
        @iRead!("ballotsOf", [${q(iid)}], *r5) |
        @iRead!("modeOf", [${q(iid)}], *r6) |
        @iRead!("resultsOf", [${q(iid)}], *r7) |
        for (@ratings <- r1; @admins <- r2; @censures <- r3; @deleg <- r4; @ballots <- r5; @mode <- r6; @claims <- r7) {
          trustLevels!(ratings, admins, *lv) |
          for (@levels <- lv) {
            censure!(censures, levels, ratings, *cs) |
            for (@(_, levels2) <- cs) {
              match ${rule === "equal" ? "true" : "ratings.length() == 0"} {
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
                    return!({"winner": winner, "weights": weights, "ballots": ballots, "mode": mode, "claims": claims})
                  }
                }
              }
            }
          }
        }
      }
      _ => { return!(("gov-error", "no read facet", ${q(groupUri)}, ${q(issueUri)})) }
    }
  }
}`;
}

export interface ChainRecount {
  winner: string | null;
  weights: Record<string, number>;
  ballots: Record<string, string[]>;
  mode: string;
  /** opener address → the winner they claimed (null if their claim names none) */
  claims: Record<string, string | null>;
}

const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);

/** The query's answer, parsed by chain-channel's `firstValue`; null if it isn't one. */
export function readRecount(v: unknown): ChainRecount | null {
  if (!isObj(v) || !("winner" in v)) return null;
  const weights: Record<string, number> = {};
  if (isObj(v.weights)) for (const [k, n] of Object.entries(v.weights)) if (typeof n === "number") weights[k] = n;
  const ballots: Record<string, string[]> = {};
  if (isObj(v.ballots)) for (const [k, b] of Object.entries(v.ballots)) if (Array.isArray(b)) ballots[k] = b.map(String);
  const claims: Record<string, string | null> = {};
  if (isObj(v.claims)) {
    for (const [k, c] of Object.entries(v.claims)) {
      const w = isObj(c) ? c.winner : c;
      claims[k] = typeof w === "string" ? w : null;
    }
  }
  return {
    winner: typeof v.winner === "string" ? v.winner : null,
    weights, ballots, mode: typeof v.mode === "string" ? v.mode : "approval", claims,
  };
}

export type Agreement = "agrees" | "differs" | "tie" | "none";
export interface RecountVerdict {
  /** the opener's claim on chain against the recount */
  claim: Agreement;
  /** the room's closed poll against the recount */
  room: Agreement;
  /** ballots on chain vs in the room, when both are known */
  chainBallots: number;
  roomBallots: number | null;
}

/**
 * Compare the recount with the two claims about it. A claim "agrees" only if
 * it names the same single winner; "none" means there is no claim to compare
 * (nobody proposed one on chain, or the room's poll is not closed). "tie"
 * means the room's poll tied and the recounted winner is one of the tied
 * options: the natives break a tie the room leaves standing, which is a
 * difference of rule, not of count.
 */
export function compareRecount(r: ChainRecount, room: { winners: string[]; ballots: number } | null): RecountVerdict {
  const claimed = Object.values(r.claims);
  const claim: Agreement = claimed.length === 0 ? "none"
    : claimed.every((c) => c === r.winner) ? "agrees" : "differs";
  const roomV: Agreement = !room ? "none"
    : room.winners.length === 1 && room.winners[0] === r.winner ? "agrees"
    : room.winners.length === 0 && r.winner === null ? "agrees"
    : room.winners.length > 1 && r.winner !== null && room.winners.includes(r.winner) ? "tie" : "differs";
  return { claim, room: roomV, chainBallots: Object.keys(r.ballots).length, roomBallots: room ? room.ballots : null };
}
