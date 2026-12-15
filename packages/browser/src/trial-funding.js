// Initial test-REV funding for the Simple trial (#420 A3).
// No automatic funding, no private keys, and no implicit retry.
import { revAddressFromPublicKey } from "./charter-chain.js";
import { readCharterPublicationIdentity, readCharterSigningIdentity } from "./charter-deploy.js";

export const TRIAL_NODE = "https://playground.rhobot.net";
const NETWORK = "playground", SHARD = "/playground";
const HASH = /^[a-f0-9]{64}$/;
const DEPLOY = /^(?:[a-f0-9]{2}){8,72}$/i;
const sameTarget = (a,b) => ["nodeUrl","networkId","shardId","genesis","wallet"]
  .every(k => a?.[k] === b?.[k]);

async function preview(publicKey) {
  const wallet = revAddressFromPublicKey(publicKey);
  const identity = await readCharterPublicationIdentity(TRIAL_NODE);
  if (identity.networkId !== NETWORK || identity.shardId !== SHARD)
    throw new Error("Unexpected trial chain; no faucet request");
  // devMode is a necessary indication, not proof that the faucet is funded.
  const r = await fetch(TRIAL_NODE + "/api/status", {
    cache:"no-store", redirect:"error", signal:AbortSignal.timeout(7000)
  });
  if (!r.ok) throw new Error("Trial status unavailable");
  const s = await r.json();
  if (s.devMode !== true || s.acceptsDeploys !== true ||
      s.networkId !== NETWORK || s.shardId !== SHARD)
    throw new Error("Test funding or admission unavailable");
  return Object.freeze({nodeUrl:TRIAL_NODE, networkId:NETWORK, shardId:SHARD,
    genesis:identity.genesis, wallet});
}

export const prepareTrialFunding = preview;

/** Read-only target resolution: admission may be closed during recovery. */
export async function prepareTrialFundingInspection(publicKey) {
  const wallet = revAddressFromPublicKey(publicKey);
  const identity = await readCharterSigningIdentity(TRIAL_NODE);
  if (identity.networkId !== NETWORK || identity.shardId !== SHARD)
    throw new Error("Unexpected trial chain; no funding status read");
  return Object.freeze({nodeUrl:TRIAL_NODE,networkId:NETWORK,shardId:SHARD,
    genesis:identity.genesis,wallet});
}

function scope(t) {
  if (t?.nodeUrl !== TRIAL_NODE || t.networkId !== NETWORK || t.shardId !== SHARD ||
      !HASH.test(t.genesis || "") || typeof t.wallet !== "string" || !t.wallet)
    throw new Error("Invalid trial funding target");
  return "qos-trial-initial-funding/1:" + JSON.stringify([t.genesis,t.wallet]);
}
function writeJournal(storage,key,value) {
  const text = JSON.stringify(value);
  storage.setItem(key,text);
  if (storage.getItem(key) !== text) throw new Error("Funding journal persistence failed");
}
export function readTrialFunding(target, storage = globalThis.localStorage) {
  const raw = storage.getItem(scope(target));
  if (raw === null) return null;
  const entry = JSON.parse(raw);
  if (!sameTarget(entry,target) || entry.schema !== "qos-trial-initial-funding/1" ||
      !["unknown","pending","failed"].includes(entry.state) ||
      (entry.state !== "unknown" && (!DEPLOY.test(entry.deployId || "") ||
        !Number.isSafeInteger(entry.amount) || entry.amount <= 0)) ||
      (entry.state === "pending" && (!["pending","resubmitted"].includes(entry.reportedStatus) ||
        entry.deployError !== null)) ||
      (entry.state === "failed" && (entry.reportedStatus !== "failed" ||
        typeof entry.deployError !== "string" || !entry.deployError)))
    throw new Error("Invalid funding journal; inspect before requesting again");
  return entry;
}

/** One initial request per browser, wallet and genesis. A separate read-back
 * must establish actual funding. A receipt or a 200 is not finality.
 * The caller must display the target and get fresh user confirmation.
 */
export async function requestInitialTrialFunding(target, publicKey, confirm,
    storage = globalThis.localStorage, locks = globalThis.navigator?.locks) {
  if (!locks?.request) throw new Error("Web Locks unavailable; no faucet request");
  // Snapshot the preview before waiting for a lock or any network I/O.
  const expected = Object.freeze({...target});
  const key = scope(expected);
  return locks.request(key, async () => {
    if (readTrialFunding(expected,storage))
      throw new Error("Existing funding attempt; inspect status, do not resend");
    const current = await preview(publicKey);
    if (!sameTarget(expected,current)) throw new Error("Funding target changed; prepare again");
    if (typeof confirm !== "function" || confirm(current) !== true)
      return {state:"cancelled"};
    // Retain an unknown attempt even if the response is lost, refused or malformed.
    const unknown = {...current,schema:"qos-trial-initial-funding/1",state:"unknown"};
    writeJournal(storage,key,unknown);
    try {
      const r = await fetch(TRIAL_NODE + "/api/faucet", {
        method:"POST",redirect:"error",signal:AbortSignal.timeout(10000),
        headers:{"content-type":"application/json"},body:JSON.stringify({address:current.wallet})
      });
      const body = await r.json();
      if (!r.ok || body?.ok === false || body?.to !== current.wallet ||
          !DEPLOY.test(body?.deployId || "") ||
          !Number.isSafeInteger(body?.amount) || body.amount <= 0) return unknown;
      // Rholo returns HTTP 200 for a previously processed failed drip too.
      // Retain the ID for inspection, but never infer delivery from this reply.
      const receipt = {...unknown,deployId:body.deployId,amount:body.amount};
      if (["pending","resubmitted"].includes(body.status) && body.deployError === null) {
        Object.assign(receipt,{state:"pending",reportedStatus:body.status,deployError:null});
      } else if (body.status === "failed" && typeof body.deployError === "string" && body.deployError) {
        Object.assign(receipt,{state:"failed",reportedStatus:"failed",deployError:body.deployError});
      }
      writeJournal(storage,key,receipt);
      return receipt;
    } catch { return unknown; }
  });
}

/** Recover node-reported processing status only. No journal mutation, no
 * resend, no claim of delivery, current balance or independent finality. */
export async function inspectTrialFunding(target, publicKey, storage = globalThis.localStorage) {
  const expected = Object.freeze({...target});
  const current = await prepareTrialFundingInspection(publicKey);
  if (!sameTarget(expected,current)) throw new Error("Funding target changed; inspect the original chain");
  const receipt = readTrialFunding(expected,storage);
  if (!receipt) return {state:"not-requested"};
  if (!receipt.deployId) return {state:"unknown",receipt};
  let observation = "unknown", blockHash = null;
  try {
    const r = await fetch(TRIAL_NODE + "/api/v1/deploy-status/" + encodeURIComponent(receipt.deployId), {
      cache:"no-store",redirect:"error",signal:AbortSignal.timeout(7000)
    });
    if (r.ok) {
      const j = await r.json();
      const success = j?.ProcessedWithSuccess;
      const failure = j?.ProcessedWithError;
      if (success && !failure && HASH.test(success.block?.blockHash || "")) {
        observation = "reported-processed"; blockHash = success.block.blockHash;
      } else if (failure && !success && typeof failure.deployError === "string" && failure.deployError) {
        observation = "reported-failed";
      }
    }
  } catch { /* read unavailable, not a new funding opportunity */ }
  const after = await prepareTrialFundingInspection(publicKey);
  if (!sameTarget(expected,after)) throw new Error("Funding target changed during inspection");
  return {state:observation,receipt,blockHash};
}

export async function inspectTrialBalance(target, publicKey) {
  const expected = Object.freeze({...target});
  const before = await prepareTrialFundingInspection(publicKey);
  if (!sameTarget(expected,before)) throw new Error("Funding target changed before balance read");
  let dust = null;
  const term = 'new return, revVault(`rho:rchain:revVault`), ret in {\n'
    + '  revVault!("getBalance", ' + JSON.stringify(before.wallet) + ', *ret) |\n'
    + '  for (@b <- ret) { return!(b) }\n}';
  try {
    // Explore is unsigned and read-only despite its HTTP POST method.
    const r = await fetch(TRIAL_NODE + "/api/explore-deploy", {
      method:"POST",redirect:"error",signal:AbortSignal.timeout(7000),
      headers:{"content-type":"application/json"},body:JSON.stringify(term)
    });
    if (r.ok) {
      const j = await r.json();
      if (Array.isArray(j?.expr) && j.expr.length === 1) {
        const e = j.expr[0];
        const n = typeof e === "number" ? e : e?.ExprInt?.data;
        if (Number.isSafeInteger(n) && n >= 0) dust = n;
      }
    }
  } catch { /* unavailable is not a zero balance */ }
  const after = await prepareTrialFundingInspection(publicKey);
  if (!sameTarget(expected,after)) throw new Error("Funding target changed during balance read");
  return {dust,observation:"node-reported-balance"};
}
