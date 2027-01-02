// Optional local mathematical example. No room, estimate, or storage state is used.
type Calculate = (prior: string, likelihoodGivenH: string, likelihoodGivenNotH: string) => string;
type Load = () => Promise<Calculate>;

let binding: Promise<Calculate> | undefined;
async function loadWebBinding(): Promise<Calculate> {
  // Use only the generated web binding from the existing Rust crate. No fallback math.
  const assetBase = new URL("mre-profile-a/", document.baseURI);
  if (assetBase.origin !== window.location.origin) throw new Error("Local Profile A binding unavailable");
  const response = await fetch(new URL("mre_core_bg.wasm", assetBase), {cache: "no-store"});
  if (!response.ok) throw new Error("Optional Profile A web WASM is not installed");
  const bytes = await response.arrayBuffer();
  if (!WebAssembly.validate(bytes)) throw new Error("Generated Profile A web WASM is invalid");
  const moduleUrl = new URL("mre_core.js", assetBase);
  const mod = await import(/* @vite-ignore */ moduleUrl.href);
  if (typeof mod.default !== "function" || typeof mod.mre_profile_a_json !== "function") {
    throw new Error("Generated Profile A web binding unavailable");
  }
  await mod.default({module_or_path: bytes});
  return mod.mre_profile_a_json as Calculate;
}

function loadProfileA(): Promise<Calculate> {
  if (!binding) binding = loadWebBinding().catch(error => { binding = undefined; throw error; });
  return binding;
}

function addField(dialog: HTMLDialogElement, title: string, sample: string): HTMLInputElement {
  const label = document.createElement("label");
  label.style.display = "block";
  label.style.margin = ".65rem 0";
  label.append(title + " ");
  const input = document.createElement("input");
  input.type = "text";
  input.maxLength = 64;
  input.value = sample;
  label.appendChild(input);
  dialog.appendChild(label);
  return input;
}

export function openMreProfileAPreview(load: Load = loadProfileA): void {
  if (document.getElementById("mre-profile-a-preview")) return;
  const dialog = document.createElement("dialog");
  dialog.id = "mre-profile-a-preview";
  dialog.setAttribute("aria-labelledby", "mre-profile-a-title");
  dialog.style.maxWidth = "min(32rem, 90vw)";
  dialog.style.padding = "1rem";
  const header = document.createElement("h2");
  header.id = "mre-profile-a-title";
  header.textContent = "Profile A — local mathematical example";
  const note = document.createElement("p");
  note.textContent = "Enter hypothetical binary probabilities as rational strings. This is unrelated to the room's estimates, median or IQR; nothing is submitted or saved.";
  dialog.append(header, note);
  const p = addField(dialog, "Prior P(H)", "1/2");
  const a = addField(dialog, "Likelihood P(E | H)", "3/4");
  const b = addField(dialog, "Likelihood P(E | not H)", "1/4");
  const calculate = document.createElement("button");
  calculate.type = "button";
  calculate.textContent = "Calculate example";
  const close = document.createElement("button");
  close.type = "button";
  close.textContent = "Close";
  const status = document.createElement("p");
  status.setAttribute("role", "status");
  status.textContent = "Not calculated.";
  const result = document.createElement("pre");
  result.style.whiteSpace = "pre-wrap";
  result.setAttribute("aria-label", "Profile A result");
  dialog.append(calculate, close, status, result);
  calculate.addEventListener("click", async () => {
    result.textContent = "";
    const inputs = [p.value.trim(), a.value.trim(), b.value.trim()];
    // A bounded input format for a small interactive example; Rust decides the domain.
    if (inputs.some(v => v.length > 64 || !/^\d+(?:\/\d+)?$/.test(v))) {
      status.textContent = "Enter three non-negative rational strings, such as 1/2.";
      return;
    }
    calculate.disabled = true;
    status.textContent = "Calculating…";
    try {
      const compute = await load();
      const out: unknown = JSON.parse(compute(inputs[0], inputs[1], inputs[2]));
      if (!out || typeof out !== "object") throw new Error("Invalid Profile A result");
      const value = out as Record<string, unknown>;
      const evidence = value.evidence, givenE = value.posteriorGivenE, givenNotE = value.posteriorGivenNotE;
      if (typeof evidence !== "string" || typeof givenE !== "string" ||
          (givenNotE !== null && typeof givenNotE !== "string")) throw new Error("Invalid Profile A result");
      result.textContent = "P(E) = " + evidence + "\nP(H | E) = " + givenE +
        "\nP(H | not E) = " + (givenNotE === null ? "undefined" : givenNotE);
      status.textContent = "Exact rational example from the generated binding.";
    } catch (error) {
      status.textContent = "Not calculated: " + (error instanceof Error ? error.message : String(error));
    } finally {
      calculate.disabled = false;
    }
  });
  close.addEventListener("click", () => dialog.close());
  dialog.addEventListener("close", () => dialog.remove(), {once: true});
  document.body.appendChild(dialog);
  dialog.showModal();
}
