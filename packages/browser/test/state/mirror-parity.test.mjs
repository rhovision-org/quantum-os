// mirror-parity.test.mjs — parity vectors for browser ↔ Node protocol ports.
//
// Each registered mirror pair is exercised with fixed inputs on both sides;
// outputs must agree exactly. Platform-specific ports (transport) compare their
// shared pure ring-neighbor math and declared constants.

import { readFileSync } from "node:fs";
import { join } from "node:path";
import { webcrypto } from "node:crypto";
import { build } from "esbuild";
import {
  createRunner, loadModule, assert, assertEqual, makePrng, BROWSER_ROOT,
} from "./helpers/harness.mjs";

const ROOT = join(BROWSER_ROOT, "..", "..");
if (!globalThis.crypto) {
  Object.defineProperty(globalThis, "crypto", { value: webcrypto, configurable: true });
}

const runner = createRunner("mirror-parity.test.mjs");

// ---- dyncap ---------------------------------------------------------------
const browserDyn = await loadModule("./src/dyncap.ts");
const nodeDyn = await import(join(ROOT, "scripts", "qos-cli", "dyncap.mjs"));

await runner.test("parity: dyncap signing, verification, and serialization match", async () => {
  const seed = new Uint8Array(32);
  for (let i = 0; i < 32; i++) seed[i] = i;
  const b = await browserDyn.newDynCapState(seed);
  const n = await nodeDyn.newDynCapState(seed);
  assertEqual(b.anchor, n.anchor);
  assertEqual(browserDyn.toHex(seed), nodeDyn.toHex(seed));
  assertEqual([...browserDyn.fromHex(b.anchor)], [...nodeDyn.fromHex(n.anchor)]);

  const envelope = { kind: "chat", text: "hello", nested: { z: 1, a: 2 } };
  const bSig = await browserDyn.signEnvelope(b, "cap:room:01010101", envelope);
  const nSig = await nodeDyn.signEnvelope(n, "cap:room:01010101", envelope);
  assertEqual(bSig, nSig);
  assertEqual(browserDyn.nextSeqFor(b, "cap:room:01010101"), nodeDyn.nextSeqFor(n, "cap:room:01010101"));

  // Cross-verification: each side's verifier accepts the other's signature.
  const bVerify = await browserDyn.verifyEnvelope(undefined, "cap:room:01010101", envelope, nSig);
  assertEqual(bVerify.kind, "tofu");
  const nVerify = await nodeDyn.verifyEnvelope(undefined, "cap:room:01010101", envelope, bSig);
  assertEqual(nVerify.kind, "tofu");
  assertEqual(bVerify.entry.anchor, nVerify.entry.anchor);
  assertEqual(await browserDyn.verifyEnvelope(bVerify.entry, "cap:room:01010101", envelope, nSig), { kind: "ok", entry: bVerify.entry });
  assertEqual((await nodeDyn.verifyEnvelope(nVerify.entry, "cap:room:01010101", envelope, bSig)).kind, "ok");

  // Replay same seq/witness is ok; different witness at same seq is a fork.
  const fork = { ...bSig, witness: "0".repeat(64) };
  assertEqual((await browserDyn.verifyEnvelope(bVerify.entry, "cap:room:01010101", envelope, fork)).kind, "fork");
  assertEqual((await nodeDyn.verifyEnvelope(nVerify.entry, "cap:room:01010101", envelope, fork)).kind, "fork");

  // Serialization matches byte-for-byte and cross-parses.
  const bRaw = browserDyn.serializeState(b);
  const nRaw = nodeDyn.serializeState(n);
  assertEqual(bRaw, nRaw);
  const nFromB = await nodeDyn.deserializeState(bRaw);
  const bFromN = await browserDyn.deserializeState(nRaw);
  assertEqual(nFromB.anchor, bFromN.anchor);
  assertEqual(nFromB.seqByRoom, bFromN.seqByRoom);

  const chains = new Map([["peer-a", bVerify.entry]]);
  const cRaw = browserDyn.serializeChain(chains);
  assertEqual(cRaw, nodeDyn.serializeChain(chains));
  const bChain = browserDyn.deserializeChain(nodeDyn.serializeChain(chains));
  const nChain = nodeDyn.deserializeChain(browserDyn.serializeChain(chains));
  assertEqual(bChain.get("peer-a").lastSeq, nChain.get("peer-a").lastSeq);
  assertEqual([...bChain.get("peer-a").witnesses], [...nChain.get("peer-a").witnesses]);
});

// ---- zfa ------------------------------------------------------------------
const browserZfa = await loadModule("./src/zfa.ts");
const nodeZfa = await import(join(ROOT, "scripts", "qos-cli", "zfa.mjs"));

await runner.test("parity: zfa algebra predicates match on exhaustive small histories", async () => {
  const maxLen = 3;
  for (let len = 0; len <= maxLen; len++) {
    const total = 8 ** len;
    for (let code = 0; code < total; code++) {
      const tw = new Uint8Array(len);
      let n = code;
      for (let i = 0; i < len; i++) { tw[i] = n % 8; n = Math.floor(n / 8); }
      assertEqual(browserZfa.signedAction(tw), nodeZfa.signedAction(tw), `signedAction ${code}/${len}`);
      assertEqual(browserZfa.isPairwiseBalanced(tw), nodeZfa.isPairwiseBalanced(tw), `pairwise ${code}/${len}`);
      assertEqual(browserZfa.isPauliClosed(tw), nodeZfa.isPauliClosed(tw), `pauliClosed ${code}/${len}`);
      assertEqual(browserZfa.achievesZfa(tw), nodeZfa.achievesZfa(tw), `achievesZfa ${code}/${len}`);
      assertEqual(browserZfa.achievesZfaPairwise(tw), nodeZfa.achievesZfaPairwise(tw), `pairwise closure ${code}/${len}`);
    }
  }
  for (const s of ["", "0", "01234567", "^v", "07", "8", "12x"]) {
    const b = browserZfa.parseTwists(s);
    const n = nodeZfa.parseTwists(s);
    assertEqual(b === null ? null : [...b], n === null ? null : [...n], `parseTwists ${JSON.stringify(s)}`);
  }
  const tokB = browserZfa.generateCapability("peer");
  const tokN = nodeZfa.generateCapability("peer");
  assertEqual(browserZfa.validateCapability(tokN), true);
  assertEqual(nodeZfa.validateCapability(tokB), true);
  assertEqual(browserZfa.validateCapability("cap:peer:" + "0".repeat(32)), nodeZfa.validateCapability("cap:peer:" + "0".repeat(32)));
});

// ---- gov ------------------------------------------------------------------
const browserGov = await loadModule("./src/gov.ts");
const nodeGov = await import(join(ROOT, "scripts", "qos-cli", "gov.mjs"));

await runner.test("parity: gov trustLevels and accountability match", async () => {
  const prng = makePrng(99);
  const members = ["admin", "b", "c", "d", "e"];
  for (let sample = 0; sample < 40; sample++) {
    const group = {
      id: `g${sample}`, name: "G", creator: "admin", creatorLabel: "Admin", createdAt: 1,
      members: Object.fromEntries(members.map((m, i) => [m, {
        peerId: m, role: i === 0 ? "admin" : "member", label: m, at: 1, ...(i === 1 ? { anchor: "a".repeat(64) } : {}),
      }])),
      delegations: {}, issues: [],
    };
    if (prng.bool(0.8)) {
      group.trustRatings = {};
      for (const rater of members) {
        if (!prng.bool(0.7)) continue;
        group.trustRatings[rater] = {};
        for (const ratee of members) {
          if (ratee !== rater && prng.bool(0.5)) group.trustRatings[rater][ratee] = prng.int(6);
        }
      }
    }
    if (prng.bool(0.7)) {
      group.censures = {};
      for (const censurer of members) {
        if (!prng.bool(0.4)) continue;
        group.censures[censurer] = {};
        for (const target of members) {
          if (target !== censurer && prng.bool(0.4)) group.censures[censurer][target] = 1;
        }
      }
    }
    const bLevels = browserGov.trustLevels(group);
    const nLevels = nodeGov.trustLevels(group);
    for (const m of members) assertEqual(bLevels[m], nLevels[m], `trustLevels ${m} sample ${sample}`);
    assertEqual([...browserGov.discreditedMembers(group)].sort(), [...nodeGov.discreditedMembers(group)].sort());
    for (const p of members) {
      assertEqual(browserGov.isMember(group, p), nodeGov.isMember(group, p));
      assertEqual(browserGov.isAdmin(group, p), nodeGov.isAdmin(group, p));
    }
  }
});

// ---- chat-view ↔ chat-history --------------------------------------------
const browserChat = await loadModule("./src/chat-view.ts");
const nodeChat = await import(join(ROOT, "scripts", "qos-cli", "chat-history.mjs"));

await runner.test("parity: chat sync transcript trimming matches", async () => {
  assertEqual(browserChat.SYNC_CHAT_MAX_LINES, nodeChat.SYNC_CHAT_MAX_LINES);
  assertEqual(browserChat.SYNC_CHAT_MAX_BYTES, nodeChat.SYNC_CHAT_MAX_BYTES);
  const lines = Array.from({ length: 40 }, (_, i) => ({
    from: `peer-${i % 3}`, label: i % 2 ? "A" : undefined, text: i === 7 ? "" : `line ${i} `.repeat(1 + (i % 4)), at: 1000 + i,
  }));
  lines.push({ from: "x", text: "x".repeat(9000), at: 2000 });
  for (const [maxLines, maxBytes] of [[40, 120000], [10, 120000], [40, 900], [40, 100], [0, 100]]) {
    assertEqual(
      browserChat.transcriptForSync(lines, maxLines, maxBytes),
      nodeChat.historyForSync(lines, maxLines, maxBytes),
      `limits ${maxLines}/${maxBytes}`,
    );
  }
});

// ---- polls ↔ game-log -----------------------------------------------------
const browserPolls = await loadModule("./src/polls.ts");
const gameLog = await import(join(ROOT, "scripts", "qos-cli", "game-log.mjs"));

await runner.test("parity: poll tallies match game-log on generated ballots", async () => {
  const prng = makePrng(2024);
  for (let sample = 0; sample < 60; sample++) {
    const optionCount = 1 + prng.int(5);
    const options = Array.from({ length: optionCount }, (_, i) => ({ id: `o${i}`, text: `Opt ${i}`, by: "a", at: i }));
    const peers = ["a", "b", "c", "d", "e"].filter(() => prng.bool(0.8));
    const ballots = {};
    for (const p of peers) {
      const pool = options.map((o) => o.id);
      if (prng.bool(0.2)) pool.push(options[0].id); // duplicate id
      if (prng.bool(0.2)) pool.push("bogus");       // invalid id
      ballots[p] = prng.shuffle(pool).slice(0, prng.int(optionCount + 2));
    }
    const useWeights = prng.bool(0.5);
    const weights = useWeights
      ? Object.fromEntries(["a", "b", "c", "d", "e"].map((p) => [p, prng.int(4)]))
      : undefined;
    const poll = {
      id: "p", question: "Q", options, method: "approval", creator: "a", creatorLabel: "A",
      createdAt: 1, status: "open", ballots,
    };
    assertEqual(
      browserPolls.tallyApproval(poll, weights),
      gameLog.tallyApproval(options, ballots, useWeights ? weights : null),
      `approval sample ${sample}`,
    );
    const ranked = { ...poll, method: "ranked" };
    assertEqual(
      browserPolls.tallyRanked(ranked, weights),
      gameLog.tallyRanked(options, ballots, useWeights ? weights : null),
      `ranked sample ${sample}`,
    );
  }
});

// ---- rholang ↔ rholang-client --------------------------------------------
const browserRho = await loadModule("./src/rholang.ts");
// qos-cli is outside the pnpm workspace, so CI has no scripts/qos-cli/node_modules;
// bundle the port with the browser package's @noble dependencies (same trick as
// agent-role-grants.test.mjs).
const nodeRhoBundle = await build({
  entryPoints: [join(ROOT, "scripts", "qos-cli", "rholang-client.mjs")],
  nodePaths: [join(BROWSER_ROOT, "node_modules")],
  bundle: true, format: "esm", platform: "node", write: false,
});
const nodeRho = await import(
  "data:text/javascript;base64," + Buffer.from(nodeRhoBundle.outputFiles[0].text).toString("base64")
);

await runner.test("parity: rholang deploy encoding, signing, address derivation, and wrapping match", async () => {
  const secret = "0123456789abcdef".repeat(4);
  assertEqual(browserRho.publicKeyOf(secret), nodeRho.publicKeyOf(secret));
  assertEqual(browserRho.revAddressOf(secret), nodeRho.revAddressOf(secret));
  assertEqual(browserRho.registryUriOf(secret), nodeRho.registryUriOf(secret));
  const deploy = {
    term: 'new x in { x!("hi") }', timestamp: 1234567890, phloLimit: 100000, phloPrice: 1,
    validAfterBlockNumber: 10, shardId: "root",
  };
  assertEqual([...browserRho.encodeDeployData(deploy)], [...nodeRho.encodeDeployData(deploy)]);
  assertEqual(browserRho.signDeployData(deploy, secret), nodeRho.signDeployData(deploy, secret));
  const genesis = "ab".repeat(32);
  assertEqual(browserRho.signDeployData(deploy, secret, genesis), nodeRho.signDeployData(deploy, secret, genesis));
  for (const body of [
    "Nil",
    "new x in { x!(1) }",
    "new a, b in { a!(1) | for (@x <- b) { Nil } }",
  ]) {
    assertEqual(browserRho.splitTopNew(body), nodeRho.splitTopNew(body));
    for (const mode of ["eval", "deploy"]) {
      assertEqual(browserRho.wrapProgram(body, mode, 5), nodeRho.wrapProgram(body, mode, 5));
      assertEqual(browserRho.wrapProgram(body, mode), nodeRho.wrapProgram(body, mode));
    }
  }
});

// ---- peer ↔ qospeer -------------------------------------------------------
const browserPeer = await loadModule("./src/peer.ts");
const ringNode = await import(join(ROOT, "scripts", "qos-cli", "ring-neighbors.mjs"));

await runner.test("parity: transport ring-neighbor math and bounded-buffer constants match", async () => {
  for (let n = 0; n <= 9; n++) {
    const roster = Array.from({ length: n }, (_, i) => `p${String(i).padStart(2, "0")}`);
    for (const my of [...roster, "absent"]) {
      assertEqual(
        [...browserPeer.ringSkipNeighbors(roster, my)].sort(),
        [...ringNode.ringSkipNeighbors(roster, my)].sort(),
        `ring n=${n} my=${my}`,
      );
    }
  }
  const peerSrc = readFileSync(join(BROWSER_ROOT, "src", "peer.ts"), "utf8");
  const qosSrc = readFileSync(join(ROOT, "scripts", "qos-cli", "qospeer.mjs"), "utf8");
  const num = (src, name) => {
    const m = src.match(new RegExp(`${name}\\s*=\\s*([0-9_ *+]+)`));
    assert(m, `${name} constant found`);
    return Function(`"use strict"; return (${m[1].replace(/_/g, "")});`)();
  };
  for (const name of ["OUTBOX_MAX", "FRAME_MAX", "SEEN_RELAY_MAX"]) {
    assertEqual(num(peerSrc, name), num(qosSrc, name), `${name} parity`);
  }
});

runner.summary();
