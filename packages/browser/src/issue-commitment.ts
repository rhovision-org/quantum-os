// A participant's personal receipt for undertaking a group proposal on this device.
// The compound primary key also identifies a retry after the browser loses the reply.
type Action = "commit" | "withdraw" | "fulfill";
type Scope = [room: string, group: string, issue: string, anchor: string];
interface Receipt {
  scope: Scope;
  id: string;
  proposal: string;
  committedAt: number;
  status: "committed" | "withdrawn" | "fulfilled";
  resolvedAt?: number;
}

const storeName = "receipts";
function openReceipts(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open("qos-personal-commitments", 1);
    request.onupgradeneeded = () => request.result.createObjectStore(storeName, { keyPath: "scope" });
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

async function receiptFor(scope: Scope, proposal: string, action?: Action): Promise<Receipt | undefined> {
  const db = await openReceipts();
  try {
    return await new Promise<Receipt | undefined>((resolve, reject) => {
      // Concurrent tabs serialize the lookup and insert. Acknowledgment follows durable commit.
      const tx = action ? db.transaction(storeName, "readwrite", { durability: "strict" })
                        : db.transaction(storeName, "readonly");
      const receipts = tx.objectStore(storeName);
      const read = receipts.get(scope);
      let receipt: Receipt | undefined;
      let refusal: string | undefined;
      tx.oncomplete = () => resolve(receipt);
      tx.onabort = () => reject(new Error(refusal ?? tx.error?.message ?? "Storage transaction aborted"));
      read.onsuccess = () => {
        receipt = read.result;
        if (!action) return;
        if (!receipt && action === "commit") {
          receipt = { scope, id: crypto.randomUUID(), proposal, status: "committed", committedAt: Date.now() };
          receipts.add(receipt);
        } else if (!receipt || receipt.proposal !== proposal) {
          refusal = "The original proposal is unavailable or has changed.";
          tx.abort();
        } else if (receipt.status === "committed" && action !== "commit") {
          receipt = { ...receipt, status: action === "withdraw" ? "withdrawn" : "fulfilled", resolvedAt: Date.now() };
          receipts.put(receipt);
        }
      };
    });
  } finally {
    db.close();
  }
}

export function personalCommitmentControls(scope: Scope, proposal: string, ownsIdentity: () => boolean, mayCommit: () => boolean): HTMLElement {
  const section = document.createElement("section");
  section.setAttribute("aria-label", "My commitment on this device");
  const status = document.createElement("p");
  status.setAttribute("role", "status");
  const controls = document.createElement("div");
  section.append(status, controls);

  function button(label: string, action: Action) {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "poll-ctlbtn";
    btn.textContent = label;
    btn.onclick = () => { if (ownsIdentity() && (action !== "commit" || mayCommit())) void render(action); };
    controls.appendChild(btn);
  }

  async function render(action?: Action) {
    controls.replaceChildren();
    try {
      const row = await receiptFor(scope, proposal, action);
      if (!row && !mayCommit()) { section.hidden = true; return; }
      status.textContent = row ? "My commitment on this device: " + row.status + " · receipt " + row.id
                               : "My commitment on this device";
      if (row && row.proposal !== proposal) {
        status.append(" · Original proposal: " + row.proposal);
        return;
      }
      if (mayCommit() && (!row || row.status === "committed")) button("Confirm my commitment", "commit");
      if (row?.status === "committed") {
        button("Withdraw my commitment", "withdraw");
        button("Mark my work fulfilled", "fulfill");
      }
    } catch (error) {
      status.textContent = "Could not read or confirm the commitment. " + String(error);
      const retry = document.createElement("button");
      retry.type = "button";
      retry.textContent = "Reload receipt";
      retry.onclick = () => { void render(); };
      controls.appendChild(retry);
    }
  }

  void render();
  return section;
}
