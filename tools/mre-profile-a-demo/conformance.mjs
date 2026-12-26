export function checkVectors(calculate, vectors) {
  if (!Array.isArray(vectors) || vectors.length !== 12) throw new Error("Expected exactly 12 official vectors");
  const failures = [];
  for (const v of vectors) {
    try {
      const actual = JSON.parse(calculate(v.prior, v.p_E_given_H, v.p_E_given_notH));
      if (actual.evidence !== v.evidence ||
          actual.posteriorGivenE !== v.posterior_given_E ||
          actual.posteriorGivenNotE !== v.posterior_given_notE) failures.push(v.name);
    } catch { failures.push(v.name); }
  }
  return {total: vectors.length, passed: vectors.length - failures.length, failures};
}
