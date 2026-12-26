import { checkVectors } from "./conformance.mjs";

const element = id => document.getElementById(id);
const status = element("status"), output = element("output");
let binding;
async function getBinding() {
  if (binding) return binding;
  const bytesResponse = await fetch("./generated/mre_core_bg.wasm", {cache: "no-store"});
  if (!bytesResponse.ok) throw new Error("Generated web WASM unavailable");
  const bytes = await bytesResponse.arrayBuffer();
  if (!WebAssembly.validate(bytes)) throw new Error("Generated file is not valid WebAssembly");
  const mod = await import("./generated/mre_core.js");
  if (typeof mod.default !== "function" || typeof mod.mre_profile_a_json !== "function") {
    throw new Error("Invalid web binding");
  }
  await mod.default({module_or_path: bytes});
  binding = mod.mre_profile_a_json;
  return binding;
}
async function run(task) {
  output.textContent = "";
  status.textContent = "Running…";
  element("calculate").disabled = element("vectors").disabled = true;
  try {
    const calculate = await getBinding();
    await task(calculate);
  } catch (e) {
    status.textContent = "Not qualified: " + (e instanceof Error ? e.message : "WASM calculation failed");
  } finally {
    element("calculate").disabled = element("vectors").disabled = false;
  }
}
element("calculate").addEventListener("click", () => run(async calculate => {
  const result = JSON.parse(calculate(element("p").value, element("a").value, element("b").value));
  output.textContent = JSON.stringify(result, null, 2);
  status.textContent = "Exact rational result from generated WASM";
}));
element("vectors").addEventListener("click", () => run(async calculate => {
  const response = await fetch("../../crates/mre-core/tests/qlf_vectors.json", {cache: "no-store"});
  if (!response.ok) throw new Error("Official bundled QLF vector file unavailable");
  const {vectors} = await response.json();
  const result = checkVectors(calculate, vectors);
  output.textContent = JSON.stringify(result, null, 2);
  status.textContent = result.passed === result.total
    ? "PASS: 12/12 exact rational vectors in web WASM"
    : "FAIL: exact rational vector comparison";
}));
