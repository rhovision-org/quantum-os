import { ProvenanceGraph, sealCertificate, deriveState, certificateIntact,
  CLOSURE_KINDS, CONSTRUCTIVE_STEPS, QLF_CC4_AVAILABLE,
  runFixtures, zfaClosesForSelftest } from "../packages/browser/src/cooperative-closure.js";

// The engine commit this preview was first qualified against, not the engine it is running.
const source = "e3469e9de84fc51cf94e15aa6b23436c61743048";
const pass = kind => ({ kind, outcome: "pass" });
const graph = new ProvenanceGraph();
graph.add({ id: "a", origin: "A", kind: "observation", content: "fixed synthetic observation" });
const logical = [pass("recomputable-check")];
const empirical = [pass("empirical-observation")];
const social = [pass("social-commitment")];
const constructive = CONSTRUCTIVE_STEPS.map(step => ({ ...pass("constructive-step"), step }));
const specs = [
  ["open", [], [], {}],
  ["agreement only", social, [], {}],
  ["logical check", logical, [], {}],
  ["synthetic observation", empirical, ["a"], {}],
  ["logical and observation", [...logical, ...empirical], ["a"], {}],
  ["five-step fixture", constructive, [], {}],
  ["commitment only", constructive.slice(0, 3), [], {}],
  ["undetermined budget", social, [], { undetermined: true }],
  ["rejected", [...logical, ...empirical], ["a"], { objections: [{ warrant: { kind: "empirical-observation", outcome: "fail" } }] }],
  ["superseded", [...logical, ...empirical], ["a"], { supersededBy: "fixed-example" }],
  ["external verdict only", [pass("external-verdict")], [], {}],
  ["observation warrant without origin", empirical, [], {}],
];

export function previewData() {
  return { source, qlfDerivedAvailable: QLF_CC4_AVAILABLE, experiment: "not evaluated (mock only)",
    fixtures: runFixtures({ closes: zfaClosesForSelftest }),
    examples: specs.map(([label, warrants, support, context]) => {
      const certificate = sealCertificate({ claim: label, scope: "synthetic fixture only", warrants, support }, graph);
      const state = deriveState(certificate, context);
      return { label, certificate, intact: certificateIntact(certificate), state,
        badges: CLOSURE_KINDS.map(kind => ({ kind, established: state.closures.includes(kind) })) };
    }) };
}

const escape = v => String(v).replace(/[&<>"']/g, ch => ({ "&":"&amp;", "<":"&lt;", ">":"&gt;", '"':"&quot;", "'":"&#39;" }[ch]));
const badgeLabels = {
  social: "agreement in fixture", logical: "recomputable-check warrant in fixture",
  empirical: "synthetic observation support only", constructive: "five completed fixture steps (no real action)",
};

export function previewHtml(data = previewData()) {
  const rows = data.examples.map(({ label, certificate, intact, state, badges }) =>
    '<article><h2>' + escape(label) + '</h2><p><strong>Lifecycle: ' + escape(state.state) +
    '</strong></p><p>Independent closure indicators (not an overall verdict):</p><ul>' +
    badges.map(({kind, established}) => '<li><b>' + escape(kind) + '</b>: ' +
       escape(established ? badgeLabels[kind] : "not established") + '</li>').join("") +
    '</ul><p>Certificate ID (content ID, not a security digest): ' + escape(certificate.id) +
    ' · intact: ' + escape(intact) + '</p><p>Origins: ' + escape(certificate.origins.join(", ") || "none") +
    ' · observing origins (synthetic): ' + escape(certificate.observationOrigins.join(", ") || "none") +
    '</p><p>QLF-derived: unavailable (CC4 open).</p><p>' +
    escape(state.notes.join("; ") || "No additional fixture notes.") +
    '</p><details><summary>Structured synthetic certificate and lifecycle</summary><pre>' +
    escape(JSON.stringify({ certificate, state }, null, 2)) + '</pre></details></article>').join("");
  return '<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">' +
    '<title>Cooperative closure — synthetic preview</title><style>body{font:16px system-ui;max-width:75rem;margin:2rem auto;padding:0 1rem}article{border:1px solid #999;padding:1rem;margin:1rem 0}pre{white-space:pre-wrap;overflow-wrap:anywhere}li{margin:.3rem 0}</style>' +
    '<h1>Cooperative closure — fixed synthetic preview</h1><p>Offline presentation only. No real observations, actions, room data or empirical claims. A positive indicator is not a current verdict, especially when the lifecycle is rejected or superseded. Unknown or absent evidence is not established. Undetermined within a budget does not mean impossible.</p>' +
    '<p>QLF-derived: unavailable (CC4 open). Five-arm experiment: not evaluated; mock harness only. No E-arm result.</p><p>Engine originally qualified at: ' +
    escape(data.source) + '</p><p>Existing shared fixture checks: ' + data.fixtures.filter(x=>x.ok).length + '/' + data.fixtures.length + ' passed.</p>' +
    rows + '</html>';
}

if (process.argv[1]?.endsWith("cooperative-closure-preview.mjs")) process.stdout.write(previewHtml());
