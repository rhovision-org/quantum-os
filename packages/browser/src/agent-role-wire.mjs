export const ROLE_ACTIONS = Object.freeze(["chair", "publish-summary", "faucet"]);
export const ROLE_OPERATIONS = Object.freeze(["role-grant", "role-grants", "role-revoke"]);
export const ROLE_CONTROL_WINDOW_MS = 60_000;
export const MAX_ROLE_GRANT_MINUTES = 7 * 24 * 60;

export function roleControlBytes(roomId, agentId, request) {
  return new TextEncoder().encode(JSON.stringify(["quantum-os/agent-role-control/1", roomId, agentId,
    request.op, request.at, request.action ?? null, request.minutes ?? null, request.reason ?? null]));
}
