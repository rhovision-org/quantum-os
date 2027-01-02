// ballot-flow.js — the steps of one secret ballot, for a voter and a tallier.
// EXPERIMENTAL (quantum-os#504): uses share-delivery.js, and the app loads it only after
// `/ballot on`. Aria concurred with the narrow ML-KEM design exception on #504; the gates in
// SECURITY.md are still open. Not for production.
//
// Glue only. The arithmetic is secret-ballot.js, the envelopes are
// share-delivery.js, the contract calls are rgov-core.js builders. This file
// decides what to do next from what is on chain, so a voter or tallier can run
// the same command again and it does the next thing, or says what it waits for.
//
// Everything outside is injected, so it runs in the browser (/ballot in app.ts)
// and in Node (scripts/localnet/ballot-flow-check.mjs) the same way:
//   deploy(program) → Promise<values|null>   a signed write as `me`
//   read(program)   → Promise<values>        an unsigned read at the newest block
//   store           → { get(key), set(key, value) }   this browser's private store
//   me              — this identity's REV address
import * as S from "./secret-ballot.js";
import * as D from "./share-delivery.js";
import * as C from "./rgov-core.js";

const KINDS = ["weights", "nonce", "round1", "round2", "sums"];
const hexed = (x) => JSON.parse(JSON.stringify(x, (_, v) => (typeof v === "bigint" ? v.toString(16) : v)));
const randomHex = (n) => Array.from(globalThis.crypto.getRandomValues(new Uint8Array(n)), (b) => b.toString(16).padStart(2, "0")).join("");

/** The ballot spec and committee an issue's secret round describes, or null. */
export function describe(issue) {
  const r = issue?.secret;
  if (!r || !Array.isArray(r.committee)) return null;
  return {
    spec: { mode: issue.mode, options: r.options ?? issue.options ?? [] },
    talliers: r.committee,
    committee: { t: r.t, n: r.committee.length },
    record: r,
    status: issue.status,
  };
}

/** The challenge, from what is on chain after close: commitments (by voter), then nonces (committee order). */
export function challengeOf(record) {
  return S.challengeFrom([
    ...Object.keys(record.commits).sort().map((v) => v + ":" + record.commits[v]),
    ...record.committee.map((a) => C.secretPostOf(record.posts?.[a]?.nonce) ?? ""),
  ]);
}

/** Which committed voters passed the validity check, read from published posts alone. */
export function validVoters(d) {
  const { record, talliers, spec, committee } = d;
  const posts = (kind) => talliers.map((a) => C.secretPostOf(record.posts?.[a]?.[kind]) ?? []);
  const r1 = posts("round1"), r2 = posts("round2");
  const out = {};
  for (const voter of Object.keys(record.commits).sort()) {
    const m1 = r1.map((list) => list.find((m) => m.voter === voter)).filter(Boolean);
    const one = S.openRound1(m1, spec, committee);
    if (!one.valid) { out[voter] = { valid: false, reason: one.reason }; continue; }
    const m2 = r2.map((list) => list.find((m) => m.voter === voter)).filter(Boolean);
    const two = m2.length ? S.checkRound2(m2, spec, committee) : { valid: false, reason: "no round 2 yet" };
    out[voter] = two.valid ? { valid: true, opened: one.opened } : { valid: false, reason: two.reason, opened: one.opened };
  }
  return out;
}

/**
 * The weights every tallier published right after close, if they all agree.
 * { agreed: {rule, weights} } · { waiting } · { differ: [...] }.
 */
export function agreedWeights(d) {
  const posts = d.talliers.map((a) => C.secretPostOf(d.record.posts?.[a]?.weights));
  if (posts.some((p) => !p || typeof p !== "object")) return { waiting: "other talliers' weights" };
  const key = JSON.stringify(posts[0]);
  if (posts.some((p) => JSON.stringify(p) !== key)) return { differ: posts };
  return { agreed: posts[0] };
}

/**
 * `weightsOf(gid, iid, voters)` answers { rule, weights } — the group's rule
 * and the natives' weights for those voters (delegation applied, and trust
 * under "trust"); omitted, null, or with no weights, every voter counts 1 and
 * delegations do not count.
 * @param {{ deploy: any, read: any, store: any, me: any, issueUri: any,
 *   weightsOf?: ((gid: string, iid: string, voters: string[]) => Promise<{ rule: string, weights: Record<string, number> | null } | null>) | null }} opts
 */
export function createBallotFlow({ deploy, read, store, me, issueUri, weightsOf = null }) {
  const weightsFor = async (issue, voters) => {
    const sorted = [...voters].sort();
    const got = weightsOf ? await weightsOf(issue.gid, issue.iid, sorted) : null;
    if (!got?.weights) return { rule: "equal", delegation: false, weights: Object.fromEntries(sorted.map((v) => [v, 1])) };
    return { rule: got.rule === "trust" ? "trust" : "equal", delegation: true, weights: Object.fromEntries(sorted.map((v) => [v, got.weights[v] ?? 0])) };
  };
  const issueOf = async (iid) => (await read(C.readProgram(issueUri, "issueOf", [JSON.stringify(iid)])))[0];
  const keyName = (iid) => `ballot-key:${issueUri}:${iid}`;
  const heldName = (iid) => `ballot-held:${issueUri}:${iid}`;
  const held = (iid) => store.get(heldName(iid)) ?? {};

  return {
    issueOf,

    /** The weights that would be used for the issue's roll now, and the warnings to show before voting. */
    async preview(iid) {
      const issue = await issueOf(iid);
      const d = describe(issue);
      if (!d) return null;
      const roll = [...Object.keys(issue.voters ?? {}), ...Object.keys(issue.guests ?? {})];
      const w = await weightsFor({ ...issue, iid }, roll);
      const warnings = S.beforeVoteWarnings(w.weights);
      if (!w.delegation) warnings.push("Delegations will not count in this secret ballot: this room has no group contract on chain for the issue's group, so every voter counts 1.");
      return { ...w, warnings, collusion: S.collusion(d.committee) };
    },

    /** Opener: make an open, empty issue secret. */
    start: (iid, talliers, t) => deploy(C.secretStartProgram(issueUri, iid, talliers, t)),

    /** Tallier: this identity's key for the issue (made once, kept private), and the announcement to sign and send. */
    tallierKey(iid) {
      let k = store.get(keyName(iid));
      if (!k) { k = D.newTallierKey(); store.set(keyName(iid), k); }
      return { publicKey: k.publicKey, announcement: { kind: "ballot-key", issue: issueUri, iid, tallier: me, publicKey: k.publicKey } };
    },

    /**
     * Tallier: record this key's fingerprint on chain, signed by this identity,
     * so voters seal only to the key the tallier's own address vouches for.
     */
    async recordKey(iid) {
      const { publicKey } = this.tallierKey(iid);
      const v = await deploy(C.secretKeyProgram(issueUri, iid, await D.keyFingerprint(publicKey)));
      if (!v?.some?.((x) => Array.isArray(x) && x[0] === "secret-key")) throw new Error("the key fingerprint was not recorded: " + JSON.stringify(v));
      return publicKey;
    },

    /** Tallier: forget the key once the tally is published, so the packets can no longer be opened. */
    forgetKey(iid) { store.set(keyName(iid), null); },

    /**
     * Voter: commit on chain, then seal one envelope per tallier. `keys` maps
     * tallier address → the public key(s) heard for it; only a key whose
     * fingerprint the tallier recorded on chain is used. Returns the envelopes
     * to send; nothing is sent here.
     */
    async vote(iid, choice, keys) {
      const d = describe(await issueOf(iid));
      if (!d) throw new Error("this issue has no secret round");
      if (d.status !== "open") throw new Error("this issue is closed");
      const onChain = d.record.keys ?? {};
      const unrecorded = d.talliers.filter((a) => !onChain[a]);
      if (unrecorded.length) throw new Error(`${unrecorded.length} tallier(s) have not recorded a key on chain: ${unrecorded.join(", ")}`);
      const chosen = {};
      for (const a of d.talliers) {
        for (const pk of [keys[a] ?? []].flat()) if (await D.keyFingerprint(pk) === onChain[a]) { chosen[a] = pk; break; }
      }
      const missing = d.talliers.filter((a) => !chosen[a]);
      if (missing.length) throw new Error(`no key matching the chain heard yet from ${missing.length} tallier(s): ${missing.join(", ")}`);
      keys = chosen;
      const b = await S.makeBallot({ iid, voter: me, spec: d.spec, choice, committee: d.committee });
      const done = await deploy(C.secretCommitProgram(issueUri, iid, b.commitments));
      if (!done?.some?.((v) => Array.isArray(v) && v[0] === "secret-committed")) throw new Error("the commitment was not recorded: " + JSON.stringify(done));
      return Promise.all(b.packets.map((p, j) => D.sealPacket(p, keys[d.talliers[j]])));
    },

    /** Tallier: open an envelope sent to me and keep the packet. Checked against the chain when tallying. */
    async receive(envelope) {
      const k = store.get(keyName(envelope.iid));
      if (!k) throw new Error("no tallier key for this issue");
      const tallier = await this._myNumber(envelope.iid);
      const packet = await D.openPacket(envelope, k.seed, { iid: envelope.iid, tallier });
      const h = held(envelope.iid);
      h[packet.voter] = packet;
      store.set(heldName(envelope.iid), h);
      return packet.voter;
    },

    async _myNumber(iid) {
      const d = describe(await issueOf(iid));
      const j = d?.talliers.indexOf(me) ?? -1;
      if (j < 0) throw new Error("you are not a tallier on this issue");
      return j + 1;
    },

    /**
     * Tallier: do the next tallying step, or say what it waits for. Returns
     * { did: kind } after publishing, or { waiting: reason }.
     */
    async step(iid, weights = null) {
      const d = describe(await issueOf(iid));
      if (!d) return { waiting: "no secret round" };
      if (d.status !== "closed") return { waiting: "the issue is still open" };
      const j = d.talliers.indexOf(me);
      if (j < 0) return { waiting: "you are not a tallier on this issue" };
      const mine = d.record.posts?.[me] ?? {};
      const all = (kind) => d.talliers.every((a) => d.record.posts?.[a]?.[kind] !== undefined);
      // Only packets that match the voter's commitment as recorded at close.
      const packets = [];
      for (const [voter, raw] of Object.entries(held(iid))) {
        const committed = C.splitCommitments(d.record.commits[voter] ?? "")[j];
        const p = S.packetFromWire(hexed(raw), d.spec);
        if (committed && await S.verifyPacket(p, committed)) packets.push(p);
      }
      const publish = async (kind, payload) => {
        const v = await deploy(C.secretPublishProgram(issueUri, iid, kind, payload));
        return v?.some?.((x) => Array.isArray(x) && x[0] === "secret-published") ? { did: kind } : { waiting: "publish failed: " + JSON.stringify(v) };
      };
      // Weights first, straight after close, so every tallier freezes the same
      // ones before anything is summed; the chain keeps what each one read.
      const readWeights = async () => weightsFor({ ...(await issueOf(iid)), iid }, Object.keys(d.record.commits));
      if (mine.weights === undefined) return publish("weights", await readWeights());
      if (!all("weights")) return { waiting: "other talliers' weights" };
      const aw = agreedWeights(d);
      if (aw.differ) {
        // The group changed between two talliers' reads. Nobody has posted a
        // nonce (that needs agreement), so the contract still lets a tallier
        // re-read: whoever is out of date re-publishes until all agree.
        const fresh = await readWeights();
        if (JSON.stringify(C.secretPostOf(mine.weights)) !== JSON.stringify(fresh)) return publish("weights", fresh);
        return { waiting: "the other talliers to re-read the weights (the group changed while they were recorded)" };
      }
      if (mine.nonce === undefined) return publish("nonce", randomHex(16));
      if (!all("nonce")) return { waiting: "other talliers' nonces" };
      const r = await challengeOf(d.record);
      if (mine.round1 === undefined) return publish("round1", packets.map((p) => S.validityRound1(p, r)));
      if (!all("round1")) return { waiting: "other talliers' round 1" };
      if (mine.round2 === undefined) {
        const v = validVoters({ ...d, record: { ...d.record, posts: Object.fromEntries(d.talliers.map((a) => [a, { ...d.record.posts[a], round2: undefined }])) } });
        const msgs = packets.filter((p) => v[p.voter]?.opened).map((p) => S.validityRound2(p, r, v[p.voter].opened));
        return publish("round2", msgs);
      }
      if (!all("round2")) return { waiting: "other talliers' round 2" };
      if (mine.sums === undefined) {
        const v = validVoters(d);
        const ok = packets.filter((p) => v[p.voter]?.valid);
        if (!ok.length) return { waiting: "no valid ballots to sum" };
        const w = weights ?? aw.agreed.weights;
        return publish("sums", S.tallierSums(ok, w));
      }
      return { waiting: all("sums") ? "done: anyone can read the result" : "other talliers' sums" };
    },

    /** Anyone: the result from what is on chain. */
    async result(iid) {
      const d = describe(await issueOf(iid));
      if (!d) return { ok: false, reason: "no secret round" };
      const sums = d.talliers.map((a) => C.secretPostOf(d.record.posts?.[a]?.sums)).filter(Boolean);
      const opened = S.openTotals(sums, d.committee);
      if (!opened.ok) return { ...opened, published: sums.length };
      const v = validVoters(d);
      const aw = agreedWeights(d);
      if (!aw.agreed) return { ok: false, reason: aw.differ ? "talliers froze different weights" : "weights not published" };
      const valid = Object.keys(v).filter((x) => v[x].valid);
      for (const m of sums) {
        const off = S.checkSummedVoters(m, valid, aw.agreed.weights);
        if (off) return { ok: false, reason: "a tallier's sums do not cover exactly the voters who passed the public check, with the frozen weights", tallier: m.tallier, ...off };
      }
      return {
        ok: true,
        rule: aw.agreed.rule,
        weights: aw.agreed.weights,
        totals: opened.totals,
        labels: S.cellsOf(d.spec).labels,
        input: S.toTallyInput(d.spec, opened.totals),
        committed: Object.keys(d.record.commits).length,
        counted: Object.values(v).filter((x) => x.valid).length,
        warnings: S.leakWarnings(d.spec, opened.totals, sums[0].weights ?? {}),
      };
    },
  };
}

export { KINDS };
