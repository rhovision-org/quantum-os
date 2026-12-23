export const ROLE_ACTIONS = Object.freeze(["faucet"]);
export const ROLE_OPERATIONS = Object.freeze(["role-grant", "role-grants", "role-revoke"]);
export const ROLE_CONTROL_WINDOW_MS = 60_000;
export const MAX_ROLE_GRANT_MINUTES = 7 * 24 * 60;

export function roleControlBytes(roomId, agentId, request) {
  return new TextEncoder().encode(JSON.stringify(["quantum-os/agent-role-control/1", roomId, agentId,
    request.op, request.at, request.action ?? null, request.minutes ?? null, request.reason ?? null]));
}

// Owner tasks: things an agent does for its owner on request, answered only to
// the owner. Each request carries a proof (HMAC-SHA256, keyed by the SHA-256 of
// the owner capability) over these bytes, so it is bound to this room and this
// agent, must be fresh, and cannot be replayed (the agent keeps the newest `at`).
export const OWNER_TASKS = Object.freeze(["ask", "note", "notes", "review", "do", "drafts", "confirm", "cancel"]);
export const OWNER_TASK_WINDOW_MS = 60_000;
export const OWNER_TASK_MAX_TEXT = 2000;

export function ownerTaskBytes(roomId, agentId, request) {
  return new TextEncoder().encode(JSON.stringify(["quantum-os/agent-owner-task/1", roomId, agentId,
    request.op, request.at, request.task ?? null, request.text ?? null]));
}
