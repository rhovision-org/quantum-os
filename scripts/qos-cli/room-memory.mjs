import { SyncBudget, boundedSyncKind, syncStoreBudget, syncStoreAtLimit, syncBatches } from "../../packages/browser/src/sync-bounds.mjs";
// The room's memory: the durable half of a QuantumOS room, factored out of
// qos-daemon.mjs so it can be carried by any peer.
//
// A room is p2p — its state lives in the browsers that are in it, and when the
// last one closes, it is gone. Whoever holds this keeps lemmas, currencies,
// note terms-series, governance groups, dyncap chains and the transcript on
// disk, and re-serves them to every peer that joins. That is what makes a room
// outlive the people in it.
//
// Two carriers use it. `qos-daemon.mjs` is a peer that does nothing else — no
// AI, no Claude subscription, and it fails only if the process dies. `agent.mjs
// --persist <dir>` folds the same duty into a role agent, which costs one fewer
// peer against the signaling server's room-size ceiling (see run-agents.sh) at
// the price of tying durability to an agent that also talks.
//
// The carrier owns identity, signing and the socket, and passes in `signedSend`.
// Everything here is store-and-forward: it never tallies, resolves or decides.

import fs from "node:fs";
import path from "node:path";
import { generateCapability, validateCapability, parseTwists, achievesZfa } from "./zfa.mjs";
import { verifyEnvelope, serializeChain, deserializeChain } from "./dyncap.mjs";
import { openCommitLog, opIdFor, sha256Hex, canonicalJson, LOG_FILENAME, INDEX_FILENAME, GENESIS_HASH } from "./commit-log.mjs";

import { createMembershipProtocol, membershipScope, signedGroupId }
  from "../../packages/browser/src/group-membership-core.mjs";
import { digest, verifyRoomRecord } from "./room-records.mjs";

const { bindMembershipPeer, delegationApplies, groupFromRoot, mergeMembership, mergeMembershipSnapshot } =
  createMembershipProtocol({ digest, verifyRoomRecord });

/** Envelope kinds the carrier must dyncap-sign for the state it re-serves to be trusted. */
export const MEMORY_SIGNED_KINDS = ["sync-lemmas", "sync-currencies", "sync-series", "sync-gov", "lemma", "note-declare"];

const readJSON = (p, fallback) => { try { return JSON.parse(fs.readFileSync(p, "utf8")); } catch { return fallback; } };
// Atomic: write a temp file in the same directory, then rename over the target.
// identity.json holds the dyncap seed — a crash mid-write leaves it truncated,
// readJSON falls back to null, and the daemon mints a FRESH identity: a forked
// dyncap chain against every peer's TOFU pin, and its `/gov trust` standing
// (keyed by peerId) silently gone.
const writeJSON = (p, obj) => {
  const dir = path.dirname(p);
  fs.mkdirSync(dir, { recursive: true });
  const tmp = path.join(dir, `.${path.basename(p)}.${process.pid}.tmp`);
  fs.writeFileSync(tmp, JSON.stringify(obj, null, 2));
  fs.renameSync(tmp, p);
};

// Lemma names are canonicalized (trim + collapse inner whitespace) to match the
// browser's canonLemma, so multi-word names (referenced as @[name with spaces])
// key identically here and the daemon's first-write-wins agrees with the browser.
const canonLemma = (name) => String(name ?? "").trim().replace(/\s+/g, " ");

// Terms-series stamp: FNV-1a 32-bit → 8 hex, byte-for-byte the browser's
// termsHash8 (notes.ts). A note-series declaration is trustworthy when its terms
// hash to the stamp baked in the series id (self-verifying commitment).
const termsHash8 = (text) => {
  const s = String(text ?? "").trim().replace(/\s+/g, " ");
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193) >>> 0; }
  return h.toString(16).padStart(8, "0");
};

/**
 * Open a room's memory under `stateDir`.
 *
 * `signedSend(peerId, envelope)` must sign MEMORY_SIGNED_KINDS; `log`/`warn`
 * carry the carrier's own tag. Returns the handful of things a carrier wires
 * into its peer: serve on channel-open, ingest on message, transcribe, and a
 * flush for shutdown.
 */
export function openRoomMemory({ roomId, stateDir, myName, signedSend, log = console.log, warn = console.warn, verbose = false, seedLemmas = [], serveName = true }) {
  const roomHex = roomId.replace(/^cap:room:/, "");
  const roomDir = path.join(stateDir, "rooms", roomHex);
  const logPath = path.join(roomDir, LOG_FILENAME);
  const indexPath = path.join(roomDir, INDEX_FILENAME);
  const lemmasPath = path.join(roomDir, "lemmas.json");
  const currenciesPath = path.join(roomDir, "currencies.json");
  const chainsPath = path.join(roomDir, "chains.json");
  const seriesPath = path.join(roomDir, "series.json");
  const groupsPath = path.join(roomDir, "groups.json");
  const retractedPath = path.join(roomDir, "retracted.json");
  const transcriptPath = path.join(roomDir, "transcript.jsonl");

// ---- per-room stores: materialized projections of the commit log ----
let suppressPersist = true;
const syncLimitWarned = new Set();
let booting = true;
const lemmas = new Map();       // name -> {twists,who,cap?,dyncap?}
const currencies = new Map();   // token -> {currency,token,issuer,dyncap?}
const seriesTerms = new Map();  // seriesKey ("USD~hash") -> {seriesKey,baseCurrency,termsHash,terms,issuer,dyncap?}
const groups = new Map();       // groupId -> Group
const chains = new Map();       // peerId -> ChainEntry (rebuilt from dyncap envelopes in the log)
const retracted = new Set();    // canonical lemma names + "group:<id>"
const peerNames = new Map();
const peerKeys = new Map();
const persistLemmas = () => { if (!suppressPersist) writeJSON(lemmasPath, Object.fromEntries(lemmas)); };
const persistCurrencies = () => { if (!suppressPersist) writeJSON(currenciesPath, Object.fromEntries(currencies)); };
const persistSeries = () => { if (!suppressPersist) writeJSON(seriesPath, Object.fromEntries(seriesTerms)); };
const persistGroups = () => { if (!suppressPersist) writeJSON(groupsPath, Object.fromEntries(groups)); };
const persistRetracted = () => { if (!suppressPersist) writeJSON(retractedPath, [...retracted]); };
const groupIsAdmin = (g, peerId) => g.members?.[peerId]?.role === "admin" || (!g.membership && peerId === g.creator);
const persistChains = () => { if (!suppressPersist) writeJSON(chainsPath, JSON.parse(serializeChain(chains))); };
const persistAll = () => {
  if (suppressPersist) return;
  try {
    persistLemmas(); persistCurrencies(); persistSeries(); persistGroups(); persistChains(); persistRetracted();
    writeJSON(transcriptPath.replace(/transcript\.jsonl$/, "peer-names.json"), Object.fromEntries(peerNames));
  } catch { /* projections are rebuildable from the log */ }
};

const INTERNAL_KINDS = new Set(["__legacy_import__", "__seed_lemmas__"]);
const appendTranscriptLine = (record) => {
  try {
    fs.mkdirSync(roomDir, { recursive: true });
    fs.appendFileSync(transcriptPath, JSON.stringify({ t: new Date(record.ts).toISOString(), from: record.from, msg: record.msg }) + "\n");
  } catch { /* transcript is a rebuildable projection */ }
};

const _servedAt = new Map();   // peerId -> last full-state serve
const _servedSig = new Map();   // peerId -> signature of the state last served to them
const SERVE_COOLDOWN_MS = 15_000;

// A cheap fingerprint of everything serveStateTo would send. Two serves with the
// same signature carry identical (idempotent, first-write-wins) payloads, so the
// second is pure cost.
function stateSignature() {
  const lem = [...lemmas.entries()].map(([n, e]) => `${n}=${e.twists}`).sort().join(",");
  const cur = [...currencies.keys()].sort().join(",");
  const ser = [...seriesTerms.keys()].sort().join(",");
  const gov = [...groups.values()].map((g) => `${g.id}:${JSON.stringify(g).length}`).sort().join(",");
  return `${lem}|${cur}|${ser}|${gov}`;
}

function serveStateTo(peerId) {
  // The whole payload is idempotent (first-write-wins on the receiver), so
  // re-serving it because a data channel briefly flapped is pure cost — and
  // when a connection is unstable that flap repeats, which is how one bad link
  // turned into thousands of "serving state" lines and a pegged core.
  //
  // Two guards: a short cooldown absorbs a rapid reconnect burst, and — because a
  // genuinely flapping peer would still earn one full serve every window forever —
  // we also skip any re-serve whose payload is byte-for-byte what this peer last
  // got. A real new joiner has no signature on file; a peer whose only "change" is
  // that its channel bounced has the same one, and gets nothing.
  const now = Date.now();
  if (now - (_servedAt.get(peerId) ?? 0) < SERVE_COOLDOWN_MS) return;
  const sig = stateSignature();
  if (_servedSig.get(peerId) === sig) { _servedAt.set(peerId, now); return; }
  _servedAt.set(peerId, now);
  _servedSig.set(peerId, sig);
  log(`serving state to ${peerId.slice(0, 12)}…`);
  // Only announce a name when the carrier has no announce of its own. A role
  // agent's announce carries `agent: <role>`, which is what puts the 🤖 AI badge
  // on it in the browser — and the browser CLEARS that badge on any name
  // envelope without the field. So a bare name from here would silently strip
  // the marker off the very agent that sent it.
  if (serveName) signedSend(peerId, { kind: "name", name: myName });
  for(const batch of syncBatches("sync-lemmas",[...lemmas.entries()].map(([name,e])=>({name,twists:e.twists,who:e.who,cap:e.cap,dyncap:e.dyncap})),()=>warn("Oversized lemma retained locally")))signedSend(peerId,batch);
  for(const batch of syncBatches("sync-currencies",[...currencies.values()],()=>warn("Oversized currency retained locally")))signedSend(peerId,batch);
  if (seriesTerms.size) signedSend(peerId, { kind: "sync-series", entries: [...seriesTerms.values()] });
  for (const group of groups.values()) signedSend(peerId, { kind: "sync-gov", groups: [group] });
}

function verifyChain(from, d) {
  if (!d || typeof d !== "object" || !d.dyncap) return;
  const res = verifyEnvelope(chains.get(from), roomId, d, d.dyncap);
  if (res.kind === "fork") { warn(`⚠ fork from ${from.slice(0, 12)}… at seq ${res.seq} (identity contested)`); }
  else if (res.kind === "anchor-mismatch") { warn(`⚠ anchor mismatch from ${from.slice(0, 12)}…`); }
  if (res.entry) { chains.set(from, res.entry); persistChains(); }
}

function ingestLemma(e, fromName, canAdd=()=>true) {
  if (!e || typeof e.name !== "string" || typeof e.twists !== "string") return false;
  const name = canonLemma(e.name);
  if (!name || retracted.has(name)) return false;        // tombstoned — don't resurrect
  const tw = parseTwists(e.twists);
  if (!tw || !achievesZfa(tw)) return false;
  const existing = lemmas.get(name);
  if (existing) return false; // no redundant durable writes
  const entry={twists:e.twists,who:e.who??fromName.slice(0,256),cap:e.cap,dyncap:e.dyncap};
  if(!canAdd(name,entry))return false;
  lemmas.set(name,entry);
  return true;
}
function ingestCurrency(e, fromName, canAdd=()=>true) {
  if (!e || typeof e.token !== "string" || typeof e.currency !== "string") return false;
  // A currency authority token is cap:token-<currency>:<hex> (mintCurrencyToken
  // in notes.ts; the browser checks parseNoteLabel.kind === "token"). The old
  // "cap:currency:" prefix never matched, so currencies were silently dropped.
  if (!e.token.startsWith(`cap:token-${e.currency}:`) || !validateCapability(e.token)) return false;
  if (currencies.has(e.token)) return false; // FWW by token
  const entry={currency:e.currency,token:e.token,issuer:e.issuer??fromName.slice(0,256),dyncap:e.dyncap};
  if(!canAdd(e.token,entry))return false;
  currencies.set(e.token,entry);
  return true;
}
// Ingest a note terms-series declaration. `senderAnchor` is the sender's
// verified dyncap anchor (or undefined). `requireIssuer` is true for a live
// note-series (the sender claims to BE the issuer) and false for a forwarded
// sync-series (the stamp self-commits to the terms, so a forwarder can't fake
// them). FWW by seriesKey.
function ingestSeries(e, fromName, senderAnchor, requireIssuer) {
  if (!e || typeof e.seriesKey !== "string" || typeof e.terms !== "string") return false;
  const { seriesKey, baseCurrency, termsHash, terms } = e;
  if (typeof baseCurrency !== "string" || typeof termsHash !== "string") return false;
  // Self-consistency: the series id must be base~hash and the stamp must
  // commit to exactly these terms.
  if (termsHash8(terms) !== termsHash || seriesKey !== `${baseCurrency}~${termsHash}`) return false;
  if (requireIssuer) {
    // If we know who issues baseCurrency, the sender must be that issuer.
    const known = [...currencies.values()].find((c) => c.currency === baseCurrency);
    if (known?.dyncap?.anchor && senderAnchor && known.dyncap.anchor !== senderAnchor) return false;
  }
  if (seriesTerms.has(seriesKey)) return false; // FWW by series id
  seriesTerms.set(seriesKey, { seriesKey, baseCurrency, termsHash, terms, issuer: e.issuer ?? fromName, dyncap: e.dyncap });
  return true;
}
// Merge a Group from a sync-gov handshake: adopt unknown (unless tombstoned),
// else union members / delegations / topic delegations / issues / treasury by
// latest `at`. The daemon only stores + re-serves groups (no tally), so this
// is a coarse structural merge of the signed group record.
// How votes count (#484): carry a recorded rule, latest `at` wins.
function takeVoteWeights(g, v) {
  if (!v || (v.rule !== "equal" && v.rule !== "trust") || typeof v.at !== "number" || !(v.at >= 0)) return false;
  if (g.voteWeights && typeof g.voteWeights.at === "number" && v.at <= g.voteWeights.at) return false;
  g.voteWeights = { rule: v.rule, at: v.at, ...(typeof v.byIssue === "string" ? { byIssue: v.byIssue } : {}) };
  return true;
}
// Who may change how votes count (#484): admin (default) or only a group vote.
// Stored and re-served; each browser checks a change against the vote it names.
function takeRuleChange(g, v) {
  if (!v || (v.mode !== "admin" && v.mode !== "vote") || typeof v.at !== "number" || !(v.at > 0)) return false;
  if (g.ruleChange && typeof g.ruleChange.at === "number" && v.at <= g.ruleChange.at) return false;
  g.ruleChange = { mode: v.mode, at: v.at, ...(typeof v.byIssue === "string" ? { byIssue: v.byIssue } : {}) };
  return true;
}
// How handing over a task or decision starts (docs/delegation.md). Latest `at` wins.
function takeDelegating(g, v) {
  if (!v || !["go", "second", "wait", "vote"].includes(v.mode) || (v.mode === "wait") !== (Number.isSafeInteger(v.wait) && v.wait > 0) || typeof v.at !== "number" || !(v.at > 0)) return false;
  if (g.delegating && typeof g.delegating.at === "number" && v.at <= g.delegating.at) return false;
  g.delegating = { mode: v.mode, at: v.at, ...(v.mode === "wait" ? { wait: v.wait } : {}), ...(typeof v.byIssue === "string" ? { byIssue: v.byIssue } : {}) };
  return true;
}
// How open the group is to non-members (#484 step 8). Admin-recorded, latest `at` wins.
const OPENNESS = new Set(["open", "partly", "closed"]);
function takeOpenness(g, v) {
  if (!v || !OPENNESS.has(v.whileDeciding) || !OPENNESS.has(v.onceDecided) || typeof v.at !== "number" || !(v.at > 0)) return false;
  if (g.openness && typeof g.openness.at === "number" && v.at <= g.openness.at) return false;
  g.openness = { whileDeciding: v.whileDeciding, onceDecided: v.onceDecided, at: v.at };
  return true;
}
// Connections and released decisions (#484 step 9): latest `at` per link; one
// release per (sending group, question), the latest, at most 50.
function takeLink(g, to, l) {
  if (!l || typeof to !== "string" || to === g.id || typeof l.name !== "string" || typeof l.on !== "boolean" || typeof l.at !== "number") return false;
  if (g.links?.[to] && g.links[to].at >= l.at) return false;
  (g.links ??= {})[to] = { name: l.name.slice(0, 128), on: l.on, at: l.at };
  return true;
}
function takeRelease(g, r) {
  if (!r || r.to !== g.id || typeof r.from !== "string" || typeof r.issueId !== "string" || typeof r.at !== "number") return false;
  const list = g.received ?? [];
  const i = list.findIndex((x) => x.from === r.from && x.issueId === r.issueId);
  if (i >= 0 && list[i].at >= r.at) return false;
  const next = i >= 0 ? list.filter((_, k) => k !== i) : [...list];
  next.push(r);
  g.received = next.sort((a, b) => a.at - b.at).slice(-50);
  return true;
}
// Step 10: outside delegations (member -> scope -> row, latest at) and asks (one per asking group + question).
function takeOutsideDelegation(g, member, scope, row, at) {
  if (!g.members?.[member] || typeof scope !== "string" || !scope || typeof at !== "number") return false;
  if (row !== null && (!row || typeof row.group !== "string" || typeof row.groupName !== "string" || typeof row.at !== "number")) return false;
  const rows = g.outsideDelegations?.[member] ?? {};
  if (rows[scope] && rows[scope].at >= at) return false;
  if (!row && !rows[scope]) return false;
  const next = { ...rows };
  if (row) next[scope] = row; else delete next[scope];
  g.outsideDelegations ??= {};
  if (Object.keys(next).length) g.outsideDelegations[member] = next; else delete g.outsideDelegations[member];
  return true;
}
function takeAsk(g, a) {
  if (!a || a.to !== g.id || typeof a.from !== "string" || typeof a.issueId !== "string" || typeof a.at !== "number" || !Array.isArray(a.options)) return false;
  const list = g.asked ?? [];
  const i = list.findIndex((x) => x.from === a.from && x.issueId === a.issueId);
  if (i >= 0 && list[i].at >= a.at) return false;
  const next = i >= 0 ? list.filter((_, k) => k !== i) : [...list];
  next.push(a);
  g.asked = next.sort((x, y) => x.at - y.at).slice(-50);
  return true;
}
function takeGroupRating(g, rater, gid, value, at) {
  if (!g.members?.[rater] || typeof gid !== "string" || !gid || gid === g.id || typeof value !== "number" || typeof at !== "number") return false;
  const cur = g.groupRatings?.[rater]?.[gid];
  if (cur && cur.at >= at) return false;
  const v = Math.max(0, Math.min(5, Math.round(value)));
  if (!v && !cur) return false;
  g.groupRatings ??= {};
  const row = { ...(g.groupRatings[rater] ?? {}) };
  if (v) row[gid] = { value: v, at }; else delete row[gid];
  if (Object.keys(row).length) g.groupRatings[rater] = row; else delete g.groupRatings[rater];
  return true;
}
function takeOutside(g, o) {
  if (!o || typeof o.on !== "boolean" || typeof o.at !== "number" || (g.outside && g.outside.at >= o.at)) return false;
  g.outside = { on: o.on, at: o.at };
  return true;
}
const linked = (a, b) => a.links?.[b.id]?.on === true && b.links?.[a.id]?.on === true;
function mergeGroup(raw) {
  if (!raw || typeof raw !== "object") return false;
  const id = String(raw.id ?? ""); if (!id || retracted.has("group:" + id)) return false;
  let ex = groups.get(id);
  const added = !ex;
  if (!ex) {
    if (signedGroupId(id)) {
      ex = groupFromRoot(roomId, id, raw.membership?.root);
      if (!ex) return false;
    } else {
      ex = { id, name: String(raw.name ?? ""), creator: String(raw.creator ?? ""),
        creatorLabel: String(raw.creatorLabel ?? "?"), createdAt: raw.createdAt ?? 0,
        members: raw.membership?.baseline ?? raw.members ?? {}, delegations: {}, issues: [] };
    }
    groups.set(id, ex);
  }
  for (const [peer, key] of peerKeys) bindMembershipPeer(ex, peer, key);
  const evidence = [
    ...(Array.isArray(raw.membership?.records) ? raw.membership.records : []),
    ...(Array.isArray(raw.membership?.deferred) ? raw.membership.deferred.slice(0,64) : []),
  ];
  let changed = mergeMembershipSnapshot(ex, roomId, evidence) || added;
  if (!ex.membership) {
    for (const [pid, m] of Object.entries(raw.members ?? {})) {
      if (!m || ["__proto__", "constructor", "prototype"].includes(pid)) continue;
      const cur = ex.members[pid];
      if (!cur || (m.at ?? 0) > (cur.at ?? 0)) { ex.members[pid] = m; changed = true; }
    }
  }
  for (const [pid, dl] of Object.entries((raw.delegations && typeof raw.delegations === "object") ? raw.delegations : {})) {
    const cur = ex.delegations?.[pid]; if (dl && delegationApplies(ex, pid, dl) && (!cur || (dl.at ?? 0) > (cur.at ?? 0))) { (ex.delegations ??= {})[pid] = dl; changed = true; }
  }
  for (const [iid, mp] of Object.entries((raw.topicDelegations && typeof raw.topicDelegations === "object") ? raw.topicDelegations : {})) {
    for (const [pid, dl] of Object.entries(mp || {})) { const cur = ex.topicDelegations?.[iid]?.[pid]; if (dl && delegationApplies(ex, pid, dl) && (!cur || (dl.at ?? 0) > (cur.at ?? 0))) { ex.topicDelegations ??= {}; (ex.topicDelegations[iid] ??= {})[pid] = dl; changed = true; } }
  }
  for (const i of Array.isArray(raw.issues) ? raw.issues : []) {
    const iid = String(i.id ?? ""); if (!iid) continue;
    const cur = (ex.issues ??= []).find((x) => x.id === iid);
    if (!cur) { ex.issues.push(i); changed = true; } else if (i.pollId && !cur.pollId) { cur.pollId = String(i.pollId); changed = true; }
  }
  if (typeof raw.treasury === "string" && !ex.treasury) { ex.treasury = raw.treasury; changed = true; }
  if (typeof raw.kudos === "string" && !ex.kudos) { ex.kudos = raw.kudos; changed = true; }
  if (takeVoteWeights(ex, raw.voteWeights)) changed = true;
  if (takeRuleChange(ex, raw.ruleChange)) changed = true;
  if (takeDelegating(ex, raw.delegating)) changed = true;
  if (takeOpenness(ex, raw.openness)) changed = true;
  for (const [to, l] of Object.entries(raw.links && typeof raw.links === "object" ? raw.links : {})) if (takeLink(ex, to, l)) changed = true;
  for (const r of Array.isArray(raw.received) ? raw.received : []) if (takeRelease(ex, r)) changed = true;
  if (ex.ruleChange?.mode !== "vote" && takeOutside(ex, raw.outside)) changed = true;
  for (const [m, rows] of Object.entries(raw.outsideDelegations && typeof raw.outsideDelegations === "object" ? raw.outsideDelegations : {})) {
    for (const [scope, row] of Object.entries(rows && typeof rows === "object" ? rows : {})) if (takeOutsideDelegation(ex, m, scope, row, row?.at)) changed = true;
  }
  for (const a of Array.isArray(raw.asked) ? raw.asked : []) if (takeAsk(ex, a)) changed = true;
  for (const [rater, row] of Object.entries(raw.groupRatings && typeof raw.groupRatings === "object" ? raw.groupRatings : {})) {
    for (const [gid, x] of Object.entries(row && typeof row === "object" ? row : {})) if (takeGroupRating(ex, rater, gid, x?.value, x?.at)) changed = true;
  }
  // Members' encrypted identity vaults (handle -> record). LWW by `at`, same-anchor
  // overwrite only (squat-proof). Ciphertext only — the daemon can't decrypt it.
  for (const [h, v] of Object.entries((raw.vaults && typeof raw.vaults === "object") ? raw.vaults : {})) {
    if (!v || typeof v.blob !== "string" || !v.blob.startsWith("qos-vault:v1:") || typeof v.anchor !== "string" || v.anchor.length !== 64) continue;
    const at = typeof v.at === "number" ? v.at : 0;
    const cur = (ex.vaults ??= {})[h];
    if (cur && (cur.anchor !== v.anchor || at <= cur.at)) continue;
    ex.vaults[h] = { handle: String(v.handle ?? h), anchor: v.anchor, blob: v.blob, at };
    changed = true;
  }
  return changed;
}

function applyEnvelope(from, d, silent = false) {
  if (!d || typeof d !== "object") return;
  // Internal records replayed from the commit log.
  if (d.kind === "__legacy_import__") {
    if (d.lemmas) for (const [k, v] of Object.entries(d.lemmas)) lemmas.set(k, v);
    if (d.currencies) for (const [k, v] of Object.entries(d.currencies)) currencies.set(k, v);
    if (d.series) for (const [k, v] of Object.entries(d.series)) seriesTerms.set(k, v);
    if (d.groups) for (const [k, v] of Object.entries(d.groups)) groups.set(k, v);
    if (typeof d.chains === "string") for (const [k, v] of deserializeChain(d.chains)) chains.set(k, v);
    if (Array.isArray(d.retracted)) for (const k of d.retracted) retracted.add(k);
    return;
  }
  if (d.kind === "__seed_lemmas__") {
    for (const e of d.entries || []) {
      if (!e || typeof e.name !== "string" || lemmas.has(e.name) || retracted.has(e.name)) continue;
      lemmas.set(e.name, { twists: e.twists, who: e.who ?? myName, cap: e.cap });
    }
    return;
  }
  verifyChain(from, d);
  const fromName = peerNames.get(from) ?? from.slice(0, 8);
  switch (d.kind) {
    case "name": if (typeof d.name === "string") peerNames.set(from, d.name); break;
    case "chat": if (!silent) console.log(`[${peerNames.get(from) ?? from.slice(0, 8)}…] ${d.text}`); break;
    case "qlf": if (!silent) console.log(`[${peerNames.get(from) ?? from.slice(0, 8)}… /${d.cmd}] ${(d.lines || []).join(" | ")}`); break;
    case "lemma": if (ingestLemma(d, fromName)) { persistLemmas(); log(`+lemma "${d.name}"`); } break;
    case "note-declare": if (ingestCurrency({ currency: d.currency, token: d.token, dyncap: d.dyncap }, fromName)) { persistCurrencies(); log(`+currency "${d.currency}"`); } break;
    case "sync-lemmas": {
      const canAdd = syncStoreBudget(lemmas);
      let n = 0;
      for (const e of d.entries) if (ingestLemma(e, fromName, canAdd)) n++;
      if (n) { persistLemmas(); log(`+${n} lemma(s) via sync`); }
      else if (!syncLimitWarned.has("lemma") && syncStoreAtLimit(lemmas) && d.entries.length > 0) {
        syncLimitWarned.add("lemma");
        warn("local lemma store at sync limit — refusing new snapshot entries");
      }
      break;
    }
    case "sync-currencies": {
      const canAdd = syncStoreBudget(currencies);
      let n = 0;
      for (const e of d.entries) if (ingestCurrency(e, fromName, canAdd)) n++;
      if (n) { persistCurrencies(); log(`+${n} currency/ies via sync`); }
      else if (!syncLimitWarned.has("currency") && syncStoreAtLimit(currencies) && d.entries.length > 0) {
        syncLimitWarned.add("currency");
        warn("local currency store at sync limit — refusing new snapshot entries");
      }
      break;
    }
    case "note-series": { const senderAnchor = chains.get(from)?.anchor; if (ingestSeries(d, fromName, senderAnchor, true)) { persistSeries(); log(`+terms-series "${d.seriesKey}"`); } break; }
    case "sync-series": { let n = 0; for (const e of d.entries || []) if (ingestSeries(e, fromName, undefined, false)) n++; if (n) { persistSeries(); log(`+${n} terms-series via sync`); } break; }
    // Governance: persist + re-serve groups so they survive when every browser
    // leaves. Mutations are gated like the browser (admin by peerId; delegations
    // self-signed). The daemon stores state only — no tally/resolver.
    case "gov-identity": {
      const record = d.record;
      if (record?.data?.kind !== "peer" || record.data.peer !== from ||
          !verifyRoomRecord(membershipScope(roomId), record) ||
          (peerKeys.has(from) && peerKeys.get(from) !== record.author)) break;
      peerKeys.set(from, record.author);
      let changed = false;
      for (const g of groups.values()) {
        const previous = Object.values(g.members).find(member => member.roomKey === record.author);
        if (previous && previous.peerId !== from && !g.members[from]) {
          const oldId = previous.peerId;
          delete g.members[oldId];
          g.members[from] = { ...previous, peerId: from };
          if (g.creator === oldId) g.creator = from;
          for (const rows of [g.delegations, ...Object.values(g.topicDelegations ?? {})]) {
            if (rows[oldId]) { rows[from] = rows[oldId]; delete rows[oldId]; }
            for (const row of Object.values(rows)) if (row.delegate === oldId) row.delegate = from;
          }
          changed = true;
        } else changed = bindMembershipPeer(g, from, record.author) || changed;
      }
      if (changed) persistGroups();
      break;
    }
    case "group-open": {
      const id = String(d.id ?? "");
      if (!id || groups.has(id) || retracted.has("group:" + id)) break;
      const rootGroup = signedGroupId(id) ? groupFromRoot(roomId, id, d.root) : null;
      if (signedGroupId(id) && rootGroup?.creator !== from) break;
      const g = rootGroup ?? { id, name: String(d.name ?? ""), creator: from,
        creatorLabel: String(d.creatorLabel ?? fromName), createdAt: typeof d.createdAt === "number" ? d.createdAt : 0,
        members: { [from]: { peerId: from, role: "admin", label: String(d.creatorLabel ?? fromName), at: 0 } },
        delegations: {}, issues: [] };
      const key = peerKeys.get(from);
      if (rootGroup && key && g.members[from].roomKey !== key) break;
      if (key) bindMembershipPeer(g, from, key);
      takeVoteWeights(g, d.voteWeights);
      groups.set(id, g);
      persistGroups(); log(`+group "${g.name}"`); break;
    }
    case "group-membership": {
      const id = String(d.groupId ?? "");
      if (retracted.has("group:" + id) || !Array.isArray(d.records)) break;
      const g = groups.get(id) ?? groupFromRoot(roomId, id, d.root);
      if (!g || !mergeMembership(g, roomId, d.records)) break;
      groups.set(id, g);
      persistGroups();
      break;
    }
    case "group-member": {
      const g = groups.get(String(d.groupId ?? "")); if (!g || g.membership || !groupIsAdmin(g, from)) break;
      const pid = String(d.peerId ?? ""); if (!pid) break;
      if (d.remove === true) { delete g.members[pid]; if (g.delegations) delete g.delegations[pid]; }
      else g.members[pid] = { peerId: pid, role: d.role === "admin" ? "admin" : "member", label: String(d.label ?? pid.slice(0, 8)), at: 0 };
      persistGroups(); break;
    }
    case "group-release": {
      const r = d.release; const src = groups.get(String(r?.from ?? "")), dst = groups.get(String(r?.to ?? ""));
      if (src && dst && linked(src, dst) && groupIsAdmin(src, from) && takeRelease(dst, r)) persistGroups();
      break;
    }
    case "group-ask": {
      const a = d.ask; const src = groups.get(String(a?.from ?? "")), dst = groups.get(String(a?.to ?? ""));
      if (src && dst && linked(src, dst) && src.outside?.on && src.members?.[from] && takeAsk(dst, a)) persistGroups();
      break;
    }
    case "gov-rate-group": {
      const g = groups.get(String(d.groupId ?? ""));
      if (g && takeGroupRating(g, from, String(d.group ?? ""), d.value, d.at)) persistGroups();
      break;
    }
    case "gov-delegate-out": {
      const g = groups.get(String(d.groupId ?? ""));
      if (g && takeOutsideDelegation(g, from, String(d.scope ?? ""), d.delegation ?? null, d.at)) persistGroups();
      break;
    }
    case "group-meta": {
      const g = groups.get(String(d.groupId ?? "")); if (!g) break;
      const admin = groupIsAdmin(g, from);
      // A rule decided by a group vote may be recorded by any member; it names the vote.
      const member = !!g.members?.[from];
      if (admin || (member && typeof d.voteWeights?.byIssue === "string")) takeVoteWeights(g, d.voteWeights);
      if (admin || (member && typeof d.ruleChange?.byIssue === "string")) takeRuleChange(g, d.ruleChange);
      if ((admin && g.ruleChange?.mode !== "vote") || (member && typeof d.delegating?.byIssue === "string")) takeDelegating(g, d.delegating);
      if (!admin) { persistGroups(); break; }
      if (typeof d.treasury === "string") g.treasury = d.treasury;
      if (typeof d.kudos === "string") g.kudos = d.kudos;
      if (g.ruleChange?.mode !== "vote") takeOpenness(g, d.openness);
      if (d.link) takeLink(g, d.link.to, d.link);
      if (g.ruleChange?.mode !== "vote") takeOutside(g, d.outside);
      persistGroups(); break;
    }
    case "gov-delegate": {
      const g = groups.get(String(d.groupId ?? "")); const delegator = String(d.delegator ?? from);
      if (!g || from !== delegator || !g.members?.[delegator]) break;
      const delegate = d.delegate == null ? null : String(d.delegate);
      const iid = d.issueId ? String(d.issueId) : null;
      const row = { delegate, at: typeof d.at === "number" ? d.at : 0,
        fromAdmission: d.fromAdmission, toAdmission: d.toAdmission };
      if (g.members[delegator].admission !== d.fromAdmission ||
          (delegate !== null && !delegationApplies(g, delegator, row))) break;
      if (iid) {
        g.topicDelegations ??= {};
        const rows = (g.topicDelegations[iid] ??= {});
        if (delegate === null) delete rows[delegator]; else rows[delegator] = row;
        if (!Object.keys(rows).length) delete g.topicDelegations[iid];
      } else if (delegate === null) delete g.delegations[delegator]; else g.delegations[delegator] = row;
      persistGroups(); break;
    }
    case "gov-vault": {
      // A member replicates their password-encrypted identity into the group so
      // they can recover it in a new browser. Self-signed: sender's verified
      // anchor must equal the vault's anchor. FWW by handle; same-anchor newer-only.
      const g = groups.get(String(d.groupId ?? "")); if (!g) break;
      const senderAnchor = chains.get(from)?.anchor;
      const isMem = !!g.members?.[from] || (senderAnchor && Object.values(g.members || {}).some((m) => m.anchor === senderAnchor));
      if (!isMem) break;
      const handle = String(d.handle ?? "").trim().toLowerCase().replace(/\s+/g, " ");
      const blob = String(d.blob ?? ""); const anchor = String(d.anchor ?? "");
      const at = typeof d.at === "number" ? d.at : 0;
      if (!handle || anchor.length !== 64 || !blob.startsWith("qos-vault:v1:") || senderAnchor !== anchor) break;
      g.vaults ??= {};
      const cur = g.vaults[handle];
      if (cur && (cur.anchor !== anchor || at <= cur.at)) break;
      g.vaults[handle] = { handle, anchor, blob, at };
      persistGroups(); log(`+vault "${handle}"`); break;
    }
    case "group-issue": {
      const g = groups.get(String(d.groupId ?? "")); if (!g || !g.members?.[from]) break;
      const iss = d.issue; if (!iss || typeof iss !== "object" || !iss.title) break;
      const iid = String(iss.id ?? ""); if (!iid) break;
      if (!(g.issues ??= []).find((x) => x.id === iid)) { g.issues.push({ id: iid, title: String(iss.title), by: String(iss.by ?? fromName), at: typeof iss.at === "number" ? iss.at : 0, status: iss.status === "closed" ? "closed" : "open", pollId: iss.pollId ? String(iss.pollId) : undefined,
        ...(iss.membersOnly === true ? { membersOnly: true } : {}), ...(typeof iss.delegation === "string" ? { delegation: iss.delegation } : {}), ...(iss.askedBy && typeof iss.askedBy === "object" ? { askedBy: iss.askedBy } : {}) }); persistGroups(); }
      break;
    }
    case "group-vote": {
      const g = groups.get(String(d.groupId ?? "")); if (!g || !g.members?.[from]) break;
      const iss = (g.issues ?? []).find((x) => x.id === String(d.issueId ?? "")); if (iss && !(iss.delegation && iss.pollId)) { iss.pollId = String(d.pollId ?? ""); iss.status = "open"; persistGroups(); } break;
    }
    case "sync-gov": { let n = 0; for (const raw of d.groups || []) if (mergeGroup(raw)) n++; if (n) { persistGroups(); log(`+${n} group(s) via sync`); } break; }
    case "retract": {
      // Honor owner retractions so an always-on memory peer doesn't resurrect
      // what an author removed. Lemma: author by anchor. Group: creator by peerId.
      if (d.what === "lemma") {
        const name = canonLemma(d.id);
        const entry = lemmas.get(name);
        const senderAnchor = chains.get(from)?.anchor;
        if (!entry || !entry.dyncap?.anchor || !senderAnchor || entry.dyncap.anchor !== senderAnchor) break;
        lemmas.delete(name); retracted.add(name); persistLemmas(); persistRetracted();
        log(`-lemma "${name}" retracted by author ${fromName}`);
      } else if (d.what === "group") {
        const id = String(d.id ?? ""); const g = groups.get(id);
        if (!g || from !== g.creator || !groupIsAdmin(g, from)) break;
        groups.delete(id); retracted.add("group:" + id); persistGroups(); persistRetracted();
        log(`-group "${g.name}" disbanded by ${fromName}`);
      }
      break;
    }
  }
}

  // ---- commit log: source of truth; projections above are rebuilt from it ----
  const commitLog = openCommitLog({
    logPath,
    indexPath,
    apply: (record) => {
      try { applyEnvelope(record.from, record.msg, booting); }
      catch (error) { warn(`⚠ replay failed at seq ${record.seq}: ${error?.message ?? error}`); }
    },
    fsImpl: fs,
  });

  // One-time import of pre-log JSON files: one recorded event carrying a source digest.
  const legacyFiles = [lemmasPath, currenciesPath, seriesPath, groupsPath, chainsPath, retractedPath, transcriptPath];
  const legacyPresent = commitLog.records().length === 0 && legacyFiles.some((p) => fs.existsSync(p));
  if (legacyPresent) {
    const legacyTranscript = [];
    if (fs.existsSync(transcriptPath)) {
      for (const line of fs.readFileSync(transcriptPath, "utf8").split("\n")) {
        if (!line.trim()) continue;
        try { legacyTranscript.push(JSON.parse(line)); } catch { /* skip */ }
      }
    }
    const payload = {
      kind: "__legacy_import__",
      lemmas: readJSON(lemmasPath, {}),
      currencies: readJSON(currenciesPath, {}),
      series: readJSON(seriesPath, {}),
      groups: readJSON(groupsPath, {}),
      chains: fs.existsSync(chainsPath) ? fs.readFileSync(chainsPath, "utf8") : "{}",
      retracted: readJSON(retractedPath, []),
      transcript: legacyTranscript,
    };
    const sourceDigest = sha256Hex(canonicalJson({ ...payload, transcript: undefined }));
    commitLog.commit({
      from: "__legacy__",
      opId: `legacy-import:${sourceDigest}`,
      msg: payload,
    });
    log(`imported legacy room memory from JSON files (digest ${sourceDigest.slice(0, 12)}…)`);
  }

  // Seed durable lemmas through the same log (deterministic, idempotent by op id).
  if (commitLog.records().length === 0 || (seedLemmas?.length ?? 0) > 0) {
    const entries = [];
    const seenSeed = new Set();
    for (const lraw of seedLemmas ?? []) {
      const lname = canonLemma(lraw);
      if (!lname || seenSeed.has(lname) || lemmas.has(lname) || retracted.has(lname)) continue;
      const label = (lname.replace(/[^a-zA-Z0-9]/g, "").slice(0, 12) || "lemma");
      const cap = generateCapability(label);
      const twists = cap.split(":")[2];
      if (!achievesZfa(parseTwists(twists))) continue;
      seenSeed.add(lname);
      entries.push({ name: lname, twists, who: myName, cap });
    }
    if (entries.length > 0) {
      commitLog.commit({
        from: "__seed__",
        opId: `seed:${sha256Hex(canonicalJson(entries.map((e) => e.name)))}`,
        msg: { kind: "__seed_lemmas__", entries },
      });
      for (const e of entries) log(`seeded lemma "${e.name.slice(0, 48)}${e.name.length > 48 ? "…" : ""}"  ${e.cap.slice(0, 22)}…`);
    }
  }

  // Projection freshness: an index ahead/behind the log or a torn tail rebuilds
  // the transcript from the committed log records.
  const indexStatus = commitLog.indexStatus();
  const needTranscriptRebuild = !indexStatus?.fresh || commitLog.tornTail || !fs.existsSync(transcriptPath)
    || legacyPresent || commitLog.records().length === 0;
  booting = false;
  suppressPersist = false;
  if (needTranscriptRebuild) {
    try {
      fs.mkdirSync(roomDir, { recursive: true });
      const lines = [];
      for (const rec of commitLog.records()) {
        if (rec.msg && rec.msg.kind === "__legacy_import__") {
          for (const oldLine of Array.isArray(rec.msg.transcript) ? rec.msg.transcript : []) {
            lines.push(JSON.stringify(oldLine));
          }
          continue;
        }
        if (INTERNAL_KINDS.has(rec.msg?.kind) || boundedSyncKind(rec.msg?.kind)) continue;
        lines.push(JSON.stringify({ t: new Date(rec.ts).toISOString(), from: rec.from, msg: rec.msg }));
      }
      const tmp = path.join(roomDir, `.transcript.jsonl.${process.pid}.tmp`);
      if (lines.length > 0 || fs.existsSync(transcriptPath)) {
        fs.writeFileSync(tmp, lines.length ? lines.join("\n") + "\n" : "");
        fs.renameSync(tmp, transcriptPath);
      }
      if (indexStatus && !indexStatus.fresh) {
        warn(`⚠ rebuilt room projections: ${indexStatus.reason} (log head seq ${commitLog.head().seq})`);
      } else if (commitLog.tornTail) {
        warn("⚠ ignored torn tail of room commit log");
      }
    } catch { /* transcript rebuild best effort; log remains authoritative */ }
  }
  persistAll();
  try { commitLog.writeIndex(); } catch (e) { warn(`⚠ memory index write failed: ${e?.message ?? e}`); }

  const syncBudget = new SyncBudget();
  let syncQueue = Promise.resolve();
  let pendingSync = 0;

  function ingest(from, d) {
    if (!boundedSyncKind(d?.kind)) return ingestAccepted(from, d, false);
    if (pendingSync >= 128 || !syncBudget.admit(from, d)) return Promise.resolve({ committed: false, refused: true });
    pendingSync++;
    // Admission happens synchronously before enqueueing. At most the window
    // budget can queue; serialize durable snapshot updates and avoid writes
    // for duplicates. Snapshot data is persisted in the stores, not repeated
    // wholesale in the append-only conversation transcript.
    const next = syncQueue.then(() => ingestAccepted(from, d, true)).finally(() => { pendingSync--; });
    syncQueue = next.catch(() => { warn("Bounded sync persistence failed; snapshot not confirmed durable"); });
    return syncQueue;
  }

  async function ingestAccepted(from, d, bounded = false) {
    // The overlay's own liveness beacon (qospeer.mjs's periodic flood, kept for
    // isReachable) — every ~30s per present peer, and not room content, so it
    // doesn't belong in a durable transcript meant to capture what happened.
    if (d && typeof d === "object" && d.kind === "presence") return;
    if (verbose) log(` ⇐ ${from.slice(0, 8)}… ${typeof d === "object" ? JSON.stringify(d).slice(0, 200) : d}`);
    const res = commitLog.commit({ from, msg: d });
    if (!res.committed) return res;
    if (!bounded && !INTERNAL_KINDS.has(d?.kind)) appendTranscriptLine(res.record);
    try { commitLog.writeIndex(); } catch (e) { warn(`⚠ memory index write failed: ${e?.message ?? e}`); }
    return res;
  }

  function transcribe(from, msg) {
    const res = commitLog.commit({ from, msg });
    if (res.committed && !INTERNAL_KINDS.has(msg?.kind) && !boundedSyncKind(msg?.kind)) {
      appendTranscriptLine(res.record);
      try { commitLog.writeIndex(); } catch { /* best effort */ }
    }
    return res;
  }

  return {
    counts: () => ({ lemmas: lemmas.size, currencies: currencies.size, series: seriesTerms.size, groups: groups.size }),
    summary: () => `${lemmas.size} lemma(s), ${currencies.size} curr/ies, ${seriesTerms.size} terms-series, ${groups.size} group(s)`,
    serveStateTo,
    forgetPeer: (id) => { _servedAt.delete(id); _servedSig.delete(id); },
    ingest,
    transcribe,
    setPeerName: (id, name) => peerNames.set(id, name),
    anchorOf: (id) => chains.get(id)?.anchor,
    commitLog: () => ({ head: () => commitLog.head(), records: () => commitLog.records(), indexPath, logPath }),
    flush: () => {
      persistAll();
      try { writeJSON(transcriptPath.replace(/transcript\.jsonl$/, "peer-names.json"), Object.fromEntries(peerNames)); } catch {}
      try { commitLog.writeIndex(); } catch {}
    },
  };
}
