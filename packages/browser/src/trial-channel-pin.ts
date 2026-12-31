// Where Playground decision records go when nobody configured it (#420 A3).
//
// Publishing a trial decision needs the registry URI of a Channel/2 contract on
// the Playground. RhoGov installs one per Playground chain and publishes its
// URI in a pin file (rhogov docs/decision-records.md). A job there checks the
// pin but does not repair it: after a Playground reset an operator reinstalls
// the contract by hand. Before this, a person had to find that URI and type
// `/channel chain use <uri>` first.
//
// The pin is a hint from a web page, not an authority, so it is used only when
// it names this exact chain: the Playground endpoint, network and shard the
// trial targets, and the genesis the node itself reported a moment ago. A pin
// left over from before a reset names the old genesis and is refused, rather
// than sending a deploy to a contract that is no longer there. The existing
// empty-channel check in trial-publication.ts still runs against whatever URI
// is chosen. An explicitly configured `cfg.channels` keeps winning.

import { TRIAL_NODE } from "./trial-funding.js";

export const DECISION_PIN_URLS = [
  "https://rhovision-org.github.io/rhogov/playground-decisions.json",
  "https://raw.githubusercontent.com/rhovision-org/rhogov/main/public/playground-decisions.json",
] as const;

const HEX = /^[a-f0-9]{64}$/;
const URI = /^rho:id:[a-z0-9]+$/;

export interface DecisionPin {
  schema: "rhogov.decision-registry/v1";
  endpoint: string;
  networkId: string;
  shardId: string;
  genesisBlockHash: string;
  channels: string;
}

/** The pin's fields this client relies on, checked; null when it is not a usable pin. */
export function readDecisionPin(value: unknown): DecisionPin | null {
  const p = value as Partial<DecisionPin> | null;
  if (!p || typeof p !== "object" || p.schema !== "rhogov.decision-registry/v1") return null;
  if (typeof p.endpoint !== "string" || typeof p.networkId !== "string" || typeof p.shardId !== "string" ||
      typeof p.genesisBlockHash !== "string" || !HEX.test(p.genesisBlockHash) ||
      typeof p.channels !== "string" || !URI.test(p.channels)) return null;
  return { schema: p.schema, endpoint: p.endpoint.replace(/\/+$/, ""), networkId: p.networkId, shardId: p.shardId,
    genesisBlockHash: p.genesisBlockHash, channels: p.channels };
}

/**
 * The Channel/2 URI for a pin, if it names the chain the trial is about to
 * write to. Throws with the reason a person can act on otherwise.
 */
export function pinnedChannelFor(pin: DecisionPin,
  chain: { nodeUrl: string; networkId: string; shardId: string; genesis: string }): string {
  if (pin.endpoint !== chain.nodeUrl.replace(/\/+$/, "") || pin.networkId !== chain.networkId ||
      pin.shardId !== chain.shardId) {
    throw Error("RhoGov's decision registry pin names a different chain; no publication");
  }
  if (pin.genesisBlockHash !== chain.genesis) {
    throw Error("The Playground was reset after RhoGov's decision registry was installed. "
      + "It works again once a RhoGov operator reinstalls it, which is not automatic; "
      + "or set your own Channel/2 URI (/channel chain use <uri>)");
  }
  return pin.channels;
}

/** Fetch the pin from its first reachable mirror. Null when none answers with a usable pin. */
export async function fetchDecisionPin(fetcher: typeof fetch = fetch): Promise<DecisionPin | null> {
  for (const url of DECISION_PIN_URLS) {
    try {
      const r = await fetcher(url, { cache: "no-store", redirect: "error", signal: AbortSignal.timeout(7000) });
      if (!r.ok) continue;
      const pin = readDecisionPin(await r.json());
      if (pin) return pin;
    } catch { /* try the next mirror */ }
  }
  return null;
}

/**
 * The Channel/2 URI to publish to: the configured one if there is one,
 * otherwise RhoGov's pin for this exact chain.
 */
export async function trialChannelUri(configured: string | undefined,
  chain: { nodeUrl: string; networkId: string; shardId: string; genesis: string },
  fetcher: typeof fetch = fetch): Promise<string> {
  if (configured) return configured;
  if (chain.nodeUrl !== TRIAL_NODE) throw Error("No Channel/2 URI configured for this node; no publication");
  const pin = await fetchDecisionPin(fetcher);
  if (!pin) {
    throw Error("RhoGov's Playground decision registry is not published yet, and no Channel/2 URI is configured "
      + "(/channel chain use <uri>)");
  }
  return pinnedChannelFor(pin, chain);
}
