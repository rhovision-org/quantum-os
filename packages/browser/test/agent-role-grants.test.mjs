import assert from "node:assert/strict";
import { createHash, createHmac } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";

import { fileURLToPath } from "node:url";
import { build } from "esbuild";

import { roleControlBytes } from "../src/agent-role-wire.mjs";
import { createAgentRoleGrants } from "../../../scripts/qos-cli/agent-role-grants.mjs";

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
const chair = { action: "chair", minutes: 1, reason: "Design review" };

test("sponsor controls one action for one room and resident agent until expiry", t => {
  const f = setup(t);
  const grants = f.create();
  assert.equal(grants.permit("chair"), null);
  const command = request("role-grant", f.now(), chair);
  assert.equal(f.create({ roomId: "other-room" }).handleCtl(command).ok, false);
  assert.equal(f.create({ agentId: "other-agent" }).handleCtl(command).ok, false);
  assert.equal(f.create({ owner: undefined }).handleCtl(command).ok, false);
  assert.equal(grants.handleCtl({ ...command, action: "faucet" }).ok, false);
  assert.equal(grants.handleCtl(command).ok, true);
  const ticket = grants.permit("chair");
  assert.ok(ticket);
  assert.equal(grants.allows("faucet", ticket), false);
  assert.equal(grants.permit("chair", { roomId: "other-room", agentId: agent }), null);
  assert.equal(f.create({ owner: { id: () => "1".repeat(64) } }).permit("chair"), null);
  f.advance(60_000);
  assert.equal(grants.allows("chair", ticket), false);
});

test("persistent revocation blocks reconnect, replay and an old in-flight permit", t => {
  const f = setup(t);
  const grants = f.create();
  const saved = request("role-grant", f.now(), chair);
  assert.equal(grants.handleCtl(saved).ok, true);
  const stale = grants.permit("chair");
  f.advance(1);
  const revoke = request("role-revoke", f.now(), { action: "chair" });
  assert.equal(grants.handleCtl(revoke).ok, true);
  assert.equal(grants.allows("chair", stale), false);
  const restarted = f.create();
  assert.equal(restarted.handleCtl(saved).ok, false);
  assert.equal(restarted.permit("chair"), null);
  f.advance(1);
  assert.equal(restarted.handleCtl(request("role-grant", f.now(), chair)).ok, true);
  assert.ok(restarted.permit("chair"));
  assert.equal(restarted.allows("chair", stale), false);
});

test("a revocation fences a delayed grant before the grant reaches the agent", t => {
  const f = setup(t);
  const grants = f.create();
  const delayed = request("role-grant", f.now(), chair);
  f.advance(1);
  assert.equal(grants.handleCtl(request("role-revoke", f.now(), { action: "chair" })).ok, true);
  assert.equal(grants.handleCtl(delayed).ok, false);
  assert.equal(grants.permit("chair"), null);
});

test("a revoked permit is checked at the deploy POST after async preparation", async t => {
  const f = setup(t);
  const grants = f.create();
  assert.ok(grants.handleCtl(request("role-grant", f.now(), { ...chair, action: "faucet" })).ok);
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
    return new Response(JSON.stringify({ latestBlockNumber: 10, shardId: "fixture" }));
  };
  const out = await deployTerm({ url: "https://fixtures.invalid", key: "0".repeat(63) + "1",
    shard: "fixture", phloPrice: 1, phloLimit: 100 }, "return!(1)",
  { waitAttempts: 0, canSubmit: () => grants.allows("faucet", permit) });
  assert.equal(out.ok, false);
  assert.match(out.message, /before submission/);
  assert.equal(submitted, false);
});
