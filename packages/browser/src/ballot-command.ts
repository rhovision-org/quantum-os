// ballot-command.ts — `/ballot`, the room's screen for a secret ballot.
// EXPERIMENTAL (quantum-os#504): app.ts loads this only after `/ballot on` in this browser.
// Aria concurred with the narrow ML-KEM design exception on #504; the gates in SECURITY.md
// are still open. Not for production.
//
// The steps live in ballot-flow.js; this file parses the command, keeps the
// tallier keys this browser has heard, and turns flow answers into lines.
// app.ts supplies the chain, the room and storage through BallotEnv, so the
// whole thing can be driven without the DOM.
import { createBallotFlow, describe } from "./ballot-flow.js";
import { keyFingerprint } from "./share-delivery.js";
import { readProgram } from "./rgov-core.js";

export interface BallotEnv {
  /** A signed deploy as this browser's key; the parsed answers, or null. */
  deploy(program: string): Promise<unknown[] | null>;
  /** An unsigned read at the newest block; the parsed answers. */
  read(program: string): Promise<unknown[]>;
  /** This browser's REV address, or undefined with no key. */
  me: string | undefined;
  /** A dyncap-signed room broadcast. */
  broadcast(envelope: Record<string, unknown>): void;
  say(line: string): void;
  /** The group's rule and, under "trust", the natives' weights; null if this room does not know the group. */
  weightsOf?(gid: string, iid: string, voters: string[]): Promise<{ rule: string; weights: Record<string, number> | null } | null>;
  store: { get(key: string): unknown; set(key: string, value: unknown): void };
}

const CONTRACT = "qos-ballot-issue";
const KEYS = "qos-ballot-keys";

export const BALLOT_HELP = [
  "/ballot — a secret ballot (experimental; /ballot off turns it off; shares are ML-KEM encrypted to each tallier)",
  "  /ballot use <rho:id:…>                  — the Issue/7 contract the ballots live in",
  "  /ballot start <issue> <t> <addr> <addr> … — opener: make an open, empty issue secret (t of the listed talliers)",
  "  /ballot key <issue>                     — tallier: make your key, record its fingerprint on chain, announce it",
  "  /ballot vote <issue> <choice>[, <choice>…] — commit on chain, send each tallier its share",
  "  /ballot tally <issue>                   — tallier: do the next tallying step (repeat until done)",
  "  /ballot result <issue>                  — anyone: the totals, rebuilt from the chain",
  "  /ballot status <issue>                  — committee, keys heard, commitments, posts",
  "  Needs: every tallier online to receive shares before close. A vote seals only to the key whose",
  "  fingerprint that tallier recorded on chain; other keys heard in the room are ignored.",
];

/** Keys heard per tallier: every distinct one, since the chain (not arrival order) says which is theirs. */
type HeardKeys = Record<string, Record<string, { publicKeys?: string[]; publicKey?: string; from?: string }>>;
const HEARD_MAX = 4;
const candidates = (k?: { publicKeys?: string[]; publicKey?: string }): string[] => k?.publicKeys ?? (k?.publicKey ? [k.publicKey] : []);

export function createBallotCommand(env: BallotEnv) {
  const contract = () => env.store.get(CONTRACT) as string | undefined;
  const heard = (): HeardKeys => (env.store.get(KEYS) as HeardKeys | undefined) ?? {};
  const slot = (iid: string) => `${contract()}|${iid}`;
  const flow = () => createBallotFlow({ deploy: env.deploy, read: env.read, store: env.store, me: env.me, issueUri: contract(), weightsOf: env.weightsOf ?? null });
  type Preview = { rule: string; delegation?: boolean; weights: Record<string, number>; warnings: string[]; collusion: { text: string } };
  const showPreview = (p: Preview | null, say: (l: string) => void) => {
    if (!p) return;
    say(`  ${p.collusion.text}`);
    say(p.rule === "trust" ? "  Votes count by trust and delegation, with the weights recorded on chain right after close."
      : p.delegation ? "  Votes count one each plus delegations, with the weights recorded on chain right after close." : "  Every vote counts 1.");
    for (const w of p.warnings) say(`  ⚠ ${w}`);
  };

  async function run(args: string[], rest: string): Promise<void> {
    const verb = (args[0] ?? "").toLowerCase();
    const iid = args[1];
    const say = env.say;
    if (!verb || verb === "help") { BALLOT_HELP.forEach(say); return; }
    if (verb === "use") {
      if (!/^rho:id:[a-z0-9]+$/.test(iid ?? "")) { say("usage: /ballot use <rho:id:…>"); return; }
      const ok = (await env.read(readProgram(iid, "tallierKeysSupported", [])).catch(() => []))[0] === true;
      env.store.set(CONTRACT, iid);
      say(ok ? `ballots use ${iid}` : `ballots use ${iid} — but it does not answer tallierKeysSupported here: is it an Issue/7 install on this node?`);
      return;
    }
    if (!contract()) { say("no ballot contract — /ballot use <rho:id:…> (an Issue/7 install)"); return; }
    if (!iid) { say(`usage: /ballot ${verb} <issue> …`); return; }
    if (!env.me && verb !== "result" && verb !== "status") { say("no deploy key — /rholang key generate first"); return; }
    const f = flow();
    try {
      switch (verb) {
        case "start": {
          const t = Number(args[2]);
          const talliers = args.slice(3);
          const v = await f.start(iid, talliers, t);
          const started = v?.some((x: unknown) => Array.isArray(x) && x[0] === "secret-started");
          say(started ? `🔒 ${iid} is a secret ballot: ${t} of ${talliers.length} talliers` : `✗ ${JSON.stringify(v)}`);
          if (started) showPreview(await f.preview(iid) as Preview | null, say);
          return;
        }
        case "key": {
          const d = describe(await f.issueOf(iid));
          if (!d) { say("that issue has no secret round"); return; }
          if (!d.talliers.includes(env.me)) { say("you are not a tallier on this issue"); return; }
          const { publicKey, announcement } = f.tallierKey(iid);
          const fp = await keyFingerprint(publicKey);
          const recorded = ((d.record.keys ?? {}) as Record<string, string>)[env.me as string];
          if (recorded === undefined) await f.recordKey(iid);
          else if (recorded !== fp) { say(`✗ the chain already records a different key for you on ${iid} (${recorded.slice(0, 16)}…); this browser's key cannot be used`); return; }
          env.broadcast({ ...announcement, issue: contract() });
          say(`🔑 recorded your tallier key on chain and announced it for ${iid} (fingerprint ${fp.slice(0, 16)}…)`);
          return;
        }
        case "vote": {
          const choice = rest.slice(rest.indexOf(iid) + iid.length).split(",").map((s) => s.trim()).filter(Boolean);
          showPreview(await f.preview(iid) as Preview | null, say);
          const keys = heard()[slot(iid)] ?? {};
          const envs = await f.vote(iid, choice, Object.fromEntries(Object.entries(keys).map(([a, k]) => [a, candidates(k)])));
          for (const e of envs) env.broadcast({ kind: "ballot-share", envelope: e });
          say(`🗳 your secret ballot on ${iid} is committed, and its ${envs.length} shares are sent (each opens only for its tallier)`);
          return;
        }
        case "tally": {
          const out = (await f.step(iid)) as { did?: string; waiting?: string };
          say(out.did ? `✓ published ${out.did} for ${iid}` : `… ${iid}: waiting for ${out.waiting}`);
          return;
        }
        case "result": {
          const r = (await f.result(iid)) as { ok: boolean; reason?: string; published?: number; counted?: number; committed?: number; labels?: string[][]; totals?: number[]; warnings?: string[]; rule?: string; tallier?: number; missing?: string[]; extra?: string[]; wrong?: string[] };
          if (!r.ok) {
            if (r.missing || r.extra || r.wrong) {
              say(`✗ ${iid}: ${r.reason} (tallier ${r.tallier})`);
              if (r.missing?.length) say(`  left out: ${r.missing.join(", ")}`);
              if (r.extra?.length) say(`  not valid, but counted: ${r.extra.join(", ")}`);
              if (r.wrong?.length) say(`  counted with the wrong weight: ${r.wrong.join(", ")}`);
              return;
            }
            say(`no result yet: ${r.reason}${r.published !== undefined ? ` (${r.published} tallier sums published)` : ""}`); return;
          }
          say(`📊 ${iid}: ${r.counted} of ${r.committed} committed ballots counted, ${r.rule === "trust" ? "weighted by trust (frozen on chain after close)" : "one vote each"}`);
          (r.labels ?? []).forEach((l, i) => say(`  ${l.join(" > ")}: ${r.totals?.[i]}`));
          for (const w of r.warnings ?? []) say(`  ⚠ ${w}`);
          return;
        }
        case "status": {
          const d = describe(await f.issueOf(iid));
          if (!d) { say("that issue has no secret round"); return; }
          const keys = heard()[slot(iid)] ?? {};
          say(`🔒 ${iid}: ${d.status}, ${d.committee.t} of ${d.committee.n} talliers, ${Object.keys(d.record.commits).length} committed`);
          showPreview(await f.preview(iid) as Preview | null, say);
          for (const a of d.talliers) {
            const onChain = (d.record.keys ?? {})[a] as string | undefined;
            let match = false;
            for (const pk of candidates(keys[a])) if (onChain && await keyFingerprint(pk) === onChain) match = true;
            const posts = Object.keys(d.record.posts?.[a] ?? {}).join(", ") || "none";
            say(`  ${a.slice(0, 12)}… key ${!onChain ? "not on chain" : match ? "on chain, heard" : "on chain, not heard"} · posted ${posts}`);
          }
          return;
        }
        default: say(`unknown /ballot verb: ${verb}`); BALLOT_HELP.slice(1).forEach(say);
      }
    } catch (e) { say(`✗ ${(e as Error).message}`); }
  }

  /** An inbound `ballot-key` (dyncap-verified by the caller) or `ballot-share`. */
  async function onEnvelope(from: string, d: Record<string, unknown>): Promise<void> {
    if (d.kind === "ballot-key") {
      const iid = String(d.iid ?? ""), tallier = String(d.tallier ?? ""), pk = String(d.publicKey ?? "");
      if (!iid || !tallier || !/^[0-9a-f]{2368}$/.test(pk) || d.issue !== contract()) return;
      const all = heard();
      const s = (all[slot(iid)] ??= {});
      const list = candidates(s[tallier]);
      if (!list.includes(pk) && list.length < HEARD_MAX) s[tallier] = { publicKeys: [...list, pk], from };
      env.store.set(KEYS, all);
      return;
    }
    if (d.kind === "ballot-share" && env.me) {
      const e = d.envelope as { iid?: string } | undefined;
      if (!e?.iid) return;
      try {
        const voter = await flow().receive(e);
        env.say(`📥 holding a share from ${String(voter).slice(0, 12)}… for ${e.iid}`);
      } catch { /* not ours, or not a tallier here: every share goes to everyone, and only its tallier opens it */ }
    }
  }

  return { run, onEnvelope };
}
