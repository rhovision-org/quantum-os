import assert from "node:assert/strict";
import { createHash, createHmac } from "node:crypto";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";
import { runInNewContext } from "node:vm";

import { fileURLToPath } from "node:url";
import { build } from "esbuild";

import { roleControlBytes } from "../src/agent-role-wire.mjs";
import { createAgentRoleGrants } from "../../../scripts/qos-cli/agent-role-grants.mjs";
// The sandbox below evaluates real slices of agent.mjs, so anything those slices
// close over has to exist in its context. The charter notice is imported from the
// FAQ module rather than restated, so the test cannot drift from the real text.
import { VOLUNTARY_CHARTER_NOTICE } from "../../../scripts/qos-cli/facilitator-faq.mjs";

const bundle = await build({
  entryPoints: [fileURLToPath(new URL("../../../scripts/qos-cli/rholang-client.mjs", import.meta.url))],
  nodePaths: [fileURLToPath(new URL("../node_modules", import.meta.url))],
  bundle: true, format: "esm", platform: "node", write: false,
});
const { deployTerm } = await import(
  "data:text/javascript;base64," + Buffer.from(bundle.outputFiles[0].text).toString("base64")
);

const owner = createHash("sha256").update("test-seat-owner").digest("hex");
const room = "test-room";
const agent = "test-agent";

function setup(t) {
  const stateDir = mkdtempSync(path.join(tmpdir(), "qos-role-"));
  t.after(() => rmSync(stateDir, { recursive: true, force: true }));
  let clock = 123_000;
  const opts = { stateDir, roomId: room, agentId: agent, owner: { id: () => owner }, now: () => clock };
  return { opts, create: (override = {}) => createAgentRoleGrants({ ...opts, ...override }),
    advance: ms => { clock += ms; }, now: () => clock };
}

function request(op, at, fields = {}, targetRoom = room, targetAgent = agent, key = owner) {
  const wire = { kind: "agent-ctl", op, at, ...fields };
  return { ...wire, proof: createHmac("sha256", Buffer.from(key, "hex"))
    .update(roleControlBytes(targetRoom, targetAgent, wire)).digest("hex") };
}
const faucet = { action: "faucet", minutes: 1, reason: "Test wallet funding" };

test("sponsor controls one action for one room and resident agent until expiry", t => {
  const f = setup(t);
  const grants = f.create();
  assert.equal(grants.permit("faucet"), null);
  const command = request("role-grant", f.now(), faucet);
  assert.equal(f.create({ roomId: "other-room" }).handleCtl(command).ok, false);
  assert.equal(f.create({ agentId: "other-agent" }).handleCtl(command).ok, false);
  assert.equal(f.create({ owner: undefined }).handleCtl(command).ok, false);
  assert.equal(grants.handleCtl({ ...command, reason: "changed after signing" }).ok, false);
  assert.equal(grants.handleCtl(command).ok, true);
  const ticket = grants.permit("faucet");
  assert.ok(ticket);
  assert.equal(grants.allows("chair", ticket), false);
  assert.equal(grants.permit("faucet", { roomId: "other-room", agentId: agent }), null);
  assert.equal(f.create({ owner: { id: () => "1".repeat(64) } }).permit("faucet"), null);
  f.advance(60_000);
  assert.equal(grants.allows("chair", ticket), false);
});

test("persistent revocation blocks reconnect, replay and an old in-flight permit", t => {
  const f = setup(t);
  const grants = f.create();
  const saved = request("role-grant", f.now(), faucet);
  assert.equal(grants.handleCtl(saved).ok, true);
  const stale = grants.permit("faucet");
  f.advance(1);
  const revoke = request("role-revoke", f.now(), { action: "faucet" });
  assert.equal(grants.handleCtl(revoke).ok, true);
  assert.equal(grants.allows("faucet", stale), false);
  const restarted = f.create();
  assert.equal(restarted.handleCtl(saved).ok, false);
  assert.equal(restarted.permit("faucet"), null);
  f.advance(1);
  assert.equal(restarted.handleCtl(request("role-grant", f.now(), faucet)).ok, true);
  assert.ok(restarted.permit("faucet"));
  assert.equal(restarted.allows("faucet", stale), false);
});

test("a revocation fences a delayed grant before the grant reaches the agent", t => {
  const f = setup(t);
  const grants = f.create();
  const delayed = request("role-grant", f.now(), faucet);
  f.advance(1);
  assert.equal(grants.handleCtl(request("role-revoke", f.now(), { action: "faucet" })).ok, true);
  assert.equal(grants.handleCtl(delayed).ok, false);
  assert.equal(grants.permit("faucet"), null);
});

test("a revoked permit is checked at the deploy POST after async preparation", async t => {
  const f = setup(t);
  const grants = f.create();
  assert.ok(grants.handleCtl(request("role-grant", f.now(), faucet)).ok);
  const permit = grants.permit("faucet");
  const originalFetch = globalThis.fetch;
  t.after(() => { globalThis.fetch = originalFetch; });
  let submitted = false;
  globalThis.fetch = async url => {
    if (url.endsWith("/api/deploy")) submitted = true;
    if (url.endsWith("/api/status")) {
      f.advance(1);
      assert.ok(grants.handleCtl(request("role-revoke", f.now(), { action: "faucet" })).ok);
    }
    const genesis = "ab".repeat(32);
    if (url.endsWith("/api/v1/shards"))
      return new Response(JSON.stringify({ primaryShard: "/fixture", shards: [{ shardId: "/fixture", genesisHash: genesis }] }));
    if (url.endsWith("/api/blocks/0/0"))
      return new Response(JSON.stringify([{ blockNumber: 0, blockHash: genesis }]));
    return new Response(JSON.stringify({ latestBlockNumber: 10, shardId: "/fixture", networkId: "fixture" }));
  };
  const out = await deployTerm({ url: "https://fixtures.invalid", key: "0".repeat(63) + "1",
    shard: "/fixture", phloPrice: 1, phloLimit: 100 }, "return!(1)",
  { waitAttempts: 0, canSubmit: () => grants.allows("faucet", permit) });
  assert.equal(out.ok, false);
  assert.match(out.message, /before submission/);
  assert.equal(submitted, false);
});

// Exercise the actual command handlers without joining a room or configuring a provider.
test("ordinary facilitation and attributed publication do not require a sponsor", async () => {
  const agentSource = readFileSync(new URL("../../../scripts/qos-cli/agent.mjs", import.meta.url), "utf8");
  const start = agentSource.indexOf("  function handleGamePublish()");
  const end = agentSource.indexOf("  // ---- health / diagnostics", start);
  assert.ok(start >= 0 && end > start);
  const replies = [];
  const records = [];
  let finishSynthesis;
  const context = {
    chair: null, CMD: "facil", TAG: "[fixture]", myName: "Facilitator",
    PHASES: ["define", "closure"], COLLECT_PHASES: ["define"],
    PHASE_PROMPT: { define: topic => "Define: " + topic },
    VOLUNTARY_CHARTER_NOTICE,
    advisor: { enabled: true, advise: async () => "This is a proposal." },
    cap: text => text, path, stateDir: "/fixture", roomHex: "room",
    identity: { peerId: "facilitator-peer" }, console: { log() {}, error() {} },
    lastSummary: { label: "Round", path: "round.json", text: "Summary text" },
    reply: text => replies.push(text), readJSON: () => [],
    writeJSON: (file, value) => records.push({ file, value }),
  };
  const handlers = runInNewContext(agentSource.slice(start, end) +
    "\n({ handleChair, closeChair, cancelChair, handleGamePublish });", context);
  await handlers.handleChair("Review");
  assert.match(replies.at(-1), /Define: Review/);
  handlers.handleGamePublish();
  assert.match(replies.at(-1), /by Facilitator, not a group statement/);
  await handlers.closeChair();
  assert.match(replies.at(-1), /Proposed synthesis.*by Facilitator/);
  assert.match(replies.at(-1), /not a group decision/);
  assert.equal(records[0].value.kind, "facilitator-proposal");
  assert.equal(records[0].value.chair, "facilitator-peer");

  context.advisor.advise = () => new Promise(resolve => { finishSynthesis = resolve; });
  await handlers.handleChair("Cancel while pending");
  const pending = handlers.closeChair();
  handlers.cancelChair();
  finishSynthesis("Stale proposal");
  await pending;
  assert.match(replies.at(-1), /cancelled/);
  assert.equal(records.length, 2);
});
