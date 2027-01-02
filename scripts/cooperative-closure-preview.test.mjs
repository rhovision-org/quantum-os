import test from "node:test";
import assert from "node:assert/strict";
import { previewData, previewHtml } from "./cooperative-closure-preview.mjs";
test("fixed existing engine outputs and independent lifecycle indicators", () => {
  const data = previewData();
  assert.equal(data.qlfDerivedAvailable, false);
  assert.ok(data.fixtures.length > 0 && data.fixtures.every(f => f.ok));
  const by = Object.fromEntries(data.examples.map(x => [x.label, x]));
  const expected = {
    open: ["open", []],
    "agreement only": ["candidate", ["social"]],
    "logical check": ["formally-verified", ["logical"]],
    "synthetic observation": ["empirically-supported", ["empirical"]],
    "logical and observation": ["empirically-supported", ["logical","empirical"]],
    "five-step fixture": ["constructively-fulfilled", ["constructive"]],
    "commitment only": ["candidate", []],
    "undetermined budget": ["undetermined", ["social"]],
    rejected: ["rejected", ["logical","empirical"]],
    superseded: ["superseded", ["logical","empirical"]],
    "external verdict only": ["candidate", []],
    "observation warrant without origin": ["candidate", []],
  };
  for (const [label, [state, closures]] of Object.entries(expected)) {
    const row = by[label];
    assert.equal(row.state.state, state, label);
    assert.deepEqual(row.badges.filter(b => b.established).map(b => b.kind), closures, label);
    assert.equal(row.state.qlfDerived, false);
    assert.equal(row.intact, true);
  }
});
test("offline static presentation explicitly limits claims and has no active inputs", () => {
  const html = previewHtml();
  assert.equal(html, previewHtml());
  for (const marker of ["Lifecycle: rejected","Lifecycle: superseded","Lifecycle: open","Lifecycle: undetermined",
    "synthetic observation support only","not established","no real action","QLF-derived: unavailable (CC4 open)",
    "No E-arm result","No real observations, actions","Structured synthetic certificate and lifecycle"]) assert.ok(html.includes(marker), marker);
  assert.doesNotMatch(html, /<(script|iframe|form|input|button|a)\b|https?:\/\//i);
});
