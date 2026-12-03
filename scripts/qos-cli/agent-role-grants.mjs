import { createHash, createHmac, randomUUID, timingSafeEqual } from "node:crypto";
import { mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import path from "node:path";

import { MAX_ROLE_GRANT_MINUTES, ROLE_ACTIONS, ROLE_CONTROL_WINDOW_MS, ROLE_OPERATIONS, roleControlBytes }
  from "../../packages/browser/src/agent-role-wire.mjs";

const MINUTE = 60_000;

export function createAgentRoleGrants({ stateDir, roomId, agentId, owner, now = Date.now }) {
  const scope = createHash("sha256").update(JSON.stringify([roomId, agentId])).digest("hex");
  const file = path.join(stateDir, "room-role-grants-" + scope + ".json");

  function load() {
    try {
      const state = JSON.parse(readFileSync(file, "utf8"));
      if (state.scope === scope && state.rows && typeof state.rows === "object") return state;
    } catch { /* Missing or unreadable grants leave no permit. */ }
    return { rows: {} };
  }

  function save(state) {
    mkdirSync(stateDir, { recursive: true });
    const temp = file + "." + randomUUID() + ".tmp";
    writeFileSync(temp, JSON.stringify({ scope, ...state }), { flag: "wx", mode: 0o600 });
    renameSync(temp, file);
  }

  function permit(action, context = { roomId, agentId }) {
    if (!ROLE_ACTIONS.includes(action) || context.roomId !== roomId || context.agentId !== agentId) return null;
    const sponsor = owner?.id();
    const row = load().rows[action];
    if (!sponsor || row?.sponsor !== sponsor || row.revoked !== false ||
        typeof row.id !== "string" || !Number.isSafeInteger(row.expiresAt) || row.expiresAt <= now()) return null;
    return row.id;
  }

  function allows(action, permitId) {
    return typeof permitId === "string" && permit(action) === permitId;
  }

  function handleCtl(d) {
    const reply = (ok, text) => ({ kind: "agent-ctl-reply", op: d.op, ok, text });
    const sponsor = owner?.id();
    if (!sponsor || !ROLE_OPERATIONS.includes(d.op) || !Number.isSafeInteger(d.at) ||
        Math.abs(d.at - now()) > ROLE_CONTROL_WINDOW_MS ||
        typeof d.proof !== "string" || !/^[0-9a-f]{64}$/.test(d.proof)) {
      return reply(false, "A fresh signed request from this resident agent's owner is required.");
    }
    const proof = createHmac("sha256", Buffer.from(sponsor, "hex"))
      .update(roleControlBytes(roomId, agentId, d)).digest();
    if (!timingSafeEqual(proof, Buffer.from(d.proof, "hex"))) {
      return reply(false, "The owner proof does not match this agent and room.");
    }
    const state = load();
    const rows = state.rows;
    if (d.op !== "role-grants" && state.sponsor === sponsor && d.at <= state.lastRequest) {
      return reply(false, "This owner request has already been superseded.");
    }
    if (d.op === "role-grants") {
      const items = Object.entries(rows)
        .filter(([action, row]) => ROLE_ACTIONS.includes(action) && row.sponsor === owner.id())
        .map(([action, row]) => action + " — " + (row.revoked ? "revoked" :
          row.expiresAt <= now() ? "expired" : "active through " + new Date(row.expiresAt).toISOString() + " · " + row.reason));
      return reply(true, items.join("\n") || "No room action grants.");
    }
    const update = (action, row) => save({ sponsor, lastRequest: d.at, rows: { ...rows, [action]: row } });
    const action = d.action;
    if (!ROLE_ACTIONS.includes(action)) return reply(false, "Choose one action: " + ROLE_ACTIONS.join(", ") + ".");
    if (d.op === "role-revoke") {
      const previous = rows[action]?.sponsor === sponsor ? rows[action] : { id: "", expiresAt: 0 };
      update(action, { ...previous, sponsor, revoked: true });
      return reply(true, "Revoked " + action + " for this agent in this room.");
    }
    if (d.op !== "role-grant") return reply(false, "Unknown room action grant command.");
    const minutes = d.minutes ?? 60;
    if (!Number.isInteger(minutes) || minutes < 1 || minutes > MAX_ROLE_GRANT_MINUTES) {
      return reply(false, "Duration must be between 1 and " + MAX_ROLE_GRANT_MINUTES + " minutes.");
    }
    const reason = typeof d.reason === "string" ? d.reason.trim() : "";
    if (!reason || reason.length > 200) return reply(false, "Supply a purpose of up to 200 characters.");
    const expiresAt = now() + minutes * MINUTE;
    update(action, { id: randomUUID(), sponsor, expiresAt, reason, revoked: false });
    return reply(true, "Granted " + action + " in this room through " + new Date(expiresAt).toISOString() + ".");
  }

  return { permit, allows, handleCtl };
}
