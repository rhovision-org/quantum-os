// factorial-metrics.mjs — outcome accounting for the 2x2x2 experiment.
//
// The controller's internal verifier is treatment C, not an independent
// evaluator. These functions take externally scored rows:
//   { arm, taskId, seed, verified, tokens, calls, latencyMs? }
//
// Accuracy (verified / tasks) and resource efficiency (verified / tokens or
// calls) are deliberately separate; they have different denominators.

const mean = (xs) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null);

export function wilsonInterval(successes, n, z = 1.96) {
  if (!Number.isFinite(n) || n <= 0) return { low: null, high: null, p: null };
  const p = Math.max(0, Math.min(1, successes / n));
  const z2 = z * z;
  const denominator = 1 + z2 / n;
  const center = (p + z2 / (2 * n)) / denominator;
  const margin = (z * Math.sqrt((p * (1 - p)) / n + z2 / (4 * n * n))) / denominator;
  return {
    low: Math.max(0, center - margin),
    high: Math.min(1, center + margin),
    p,
  };
}

function safeRate(numerator, denominator) {
  return Number.isFinite(denominator) && denominator > 0 ? numerator / denominator : null;
}

/**
 * Summarize externally scored rows for one arm or a whole experiment.
 * Verified accuracy and the two efficiency ratios are reported separately.
 */
export function summarize(rows) {
  if (!Array.isArray(rows) || rows.length === 0) {
    return {
      tasks: 0,
      verified: 0,
      accuracy: null,
      accuracyCI95: { low: null, high: null },
      tokens: 0,
      calls: 0,
      tokensPerVerified: null,
      callsPerVerified: null,
      meanTokens: null,
      meanCalls: null,
    };
  }
  let verified = 0;
  let tokens = 0;
  let calls = 0;
  for (const row of rows) {
    if (row.verified === true) verified += 1;
    tokens += Math.max(0, Number(row.tokens) || 0);
    calls += Math.max(0, Number(row.calls) || 0);
  }
  const interval = wilsonInterval(verified, rows.length);
  return {
    tasks: rows.length,
    verified,
    accuracy: safeRate(verified, rows.length),
    accuracyCI95: { low: interval.low, high: interval.high },
    tokens,
    calls,
    tokensPerVerified: safeRate(tokens, verified),
    callsPerVerified: safeRate(calls, verified),
    meanTokens: mean(rows.map((row) => Math.max(0, Number(row.tokens) || 0))),
    meanCalls: mean(rows.map((row) => Math.max(0, Number(row.calls) || 0))),
  };
}

/** Group rows by arm and summarize each. */
export function byArm(rows) {
  const groups = new Map();
  for (const row of rows ?? []) {
    const arm = String(row.arm ?? "unknown");
    if (!groups.has(arm)) groups.set(arm, []);
    groups.get(arm).push(row);
  }
  return Object.fromEntries([...groups.entries()].map(([arm, group]) => [arm, summarize(group)]));
}

/**
 * Paired difference between two arms on the same taskId/seed.
 * Returns mean differences, standard error and a normal 95% interval.
 * For small N this is descriptive; a preregistered exact/bootstrap interval
 * should be used for the final analysis.
 */
export function pairedDifference(rows, armA, armB) {
  const key = (row) => `${row.taskId ?? ""}\u0000${row.seed ?? ""}`;
  const a = new Map();
  const b = new Map();
  for (const row of rows ?? []) {
    if (row.arm === armA) a.set(key(row), row);
    if (row.arm === armB) b.set(key(row), row);
  }
  const diffs = [];
  const tokenDiffs = [];
  const callDiffs = [];
  for (const [k, rowA] of a) {
    const rowB = b.get(k);
    if (!rowB) continue;
    diffs.push(Number(Boolean(rowA.verified)) - Number(Boolean(rowB.verified)));
    tokenDiffs.push((Number(rowA.tokens) || 0) - (Number(rowB.tokens) || 0));
    callDiffs.push((Number(rowA.calls) || 0) - (Number(rowB.calls) || 0));
  }
  const n = diffs.length;
  if (!n) {
    return {
      n: 0,
      accuracyDifference: null,
      accuracySE: null,
      accuracyCI95: { low: null, high: null },
      tokenDifference: null,
      callDifference: null,
    };
  }
  const accuracyDifference = mean(diffs);
  const variance = diffs.reduce((sum, d) => sum + (d - accuracyDifference) ** 2, 0) / Math.max(1, n - 1);
  const accuracySE = Math.sqrt(variance / n);
  return {
    n,
    accuracyDifference,
    accuracySE,
    accuracyCI95: {
      low: accuracyDifference - 1.96 * accuracySE,
      high: accuracyDifference + 1.96 * accuracySE,
    },
    tokenDifference: mean(tokenDiffs),
    callDifference: mean(callDiffs),
  };
}

/** Convenience for one externally scored result. */
export function scoreRow({ arm, taskId, seed, verified, tokens, calls }) {
  return {
    arm,
    taskId,
    seed,
    verified: verified === true,
    tokens: Math.max(0, Number(tokens) || 0),
    calls: Math.max(0, Number(calls) || 0),
  };
}
