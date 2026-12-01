function canonicalize(value) {
  if (value === null || typeof value !== "object") return value;
  if (Array.isArray(value)) return value.map(canonicalize);
  const out = Object.create(null);
  for (const key of Object.keys(value).sort()) {
    out[key] = canonicalize(value[key]);
  }
  return out;
}

/// Deterministic JSON: object keys sorted recursively, array order preserved.
/// Both a room peer and a rholo/rholalc consumer hash the same bytes from the
/// same event, so a payload hash is not serializer-dependent.
export function canonicalJson(value) {
  return JSON.stringify(canonicalize(value));
}
