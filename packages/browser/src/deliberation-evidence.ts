import { digest, verifyRoomRecord, type RoomRecord } from "./room-signatures.js";
import { membershipScope, membershipSigner } from "./group-membership.js";

const kinds = ["observation", "inference", "proposal", "forward", "summary", "decision"] as const;
type Kind = typeof kinds[number];
type Confidence = "low" | "medium" | "high" | "";
type Entry = { protocol: "deliberation-evidence/1"; id: string; kind: Kind; confidence: Confidence; source: string; text: string; cites: string[] };
type Receipt = RoomRecord<Entry>;
const ID = /^[0-9a-f]{64}$/;
const LIMIT = 512;
const encoder = new TextEncoder();
const clean = (s: string) => s.normalize("NFC").trim().replace(/\s+/gu, " ");
const bounded = (s: unknown, n: number): s is string => typeof s === "string" && encoder.encode(s).length <= n && s === clean(s) && !/[\x00-\x1f\x7f]/u.test(s);
const refs = (a: string[]) => [...new Set(a)].sort();
const tagged = (k: Kind) => k === "observation" || k === "inference" || k === "proposal";
function contentId(author: string, d: Omit<Entry, "id">) {
  return digest([d.protocol, author, d.kind, d.confidence, d.source, d.text, d.cites]);
}
export class DeliberationEvidence {
  private readonly scope: string;
  private readonly key: string;
  private readonly accepted = new Map<string, Receipt>();
  private readonly pending = new Map<string, Receipt>();
  constructor(private readonly room: string, private readonly storage: Pick<Storage, "getItem" | "setItem">) {
    this.scope = membershipScope(room);
    this.key = "qos-deliberation-evidence/1:" + this.scope;
    try {
      const raw: unknown = JSON.parse(storage.getItem(this.key) ?? "[]");
      if (Array.isArray(raw)) for (const r of raw.slice(0, LIMIT)) this.receive(r, false);
    } catch { /* invalid local cache is not evidence */ }
  }
  records(): Receipt[] { return [...this.accepted.values(), ...this.pending.values()].map(r => structuredClone(r)); }
  private valid(raw: unknown): raw is Receipt {
    if (!verifyRoomRecord<Entry>(this.scope, raw)) return false;
    const d = raw.data;
    if (!d || Object.keys(d).length !== 7 || d.protocol !== "deliberation-evidence/1" ||
      typeof d.id !== "string" || !ID.test(d.id) || !kinds.includes(d.kind) ||
      !bounded(d.source, 384) || !bounded(d.text, 2048) || !Array.isArray(d.cites) ||
      d.cites.length > 32 || !d.cites.every(x => typeof x === "string" && ID.test(x)) ||
      d.cites.join() !== refs(d.cites).join() || d.cites.includes(d.id) ||
      contentId(raw.author, d) !== d.id) return false;
    if (tagged(d.kind) ? !["low","medium","high"].includes(d.confidence) : d.confidence !== "") return false;
    if (d.kind === "observation") return !!d.source && !!d.text && d.cites.length === 0;
    if (d.source || !d.cites.length) return false;
    return d.kind === "forward" ? !d.text : !!d.text;
  }
  receive(raw: unknown, persist = true): boolean {
    if (!this.valid(raw) || this.accepted.has(raw.data.id) || this.pending.has(raw.data.id) ||
        this.accepted.size + this.pending.size >= LIMIT) return false;
    this.pending.set(raw.data.id, structuredClone(raw));
    let progress = true;
    while (progress) {
      progress = false;
      for (const [id, r] of this.pending) {
        if (!r.data.cites.every(c => this.accepted.has(c))) continue;
        this.pending.delete(id);
        if (r.data.kind === "decision" && !r.data.cites.some(c => this.accepted.get(c)?.data.kind === "proposal")) continue;
        this.accepted.set(id, r);
        progress = true;
      }
    }
    if (persist) try { this.storage.setItem(this.key, JSON.stringify(this.records())); } catch { /* session only */ }
    return this.accepted.has(raw.data.id);
  }
  show(id: string, say: (s: string) => void, attest: (author: string) => string[]): void {
    if (!this.accepted.has(id)) { say("Evidence is unavailable or awaiting cited records."); return; }
    const seen = new Set<string>(), sources = new Set<string>(), stack = [id];
    while (stack.length) {
      const key = stack.pop()!;
      if (seen.has(key)) continue;
      const r = this.accepted.get(key)!;
      seen.add(key);
      if (r.data.kind === "observation") sources.add(r.data.source);
      stack.push(...r.data.cites);
    }
    say(id + " · " + sources.size + " distinct reported source IDs (not proof of independence)");
    for (const key of [id, ...[...seen].filter(x => x !== id).sort()]) {
      const r = this.accepted.get(key)!;
      const d = r.data;
      say([d.id, d.kind, "author " + r.author, d.confidence, d.source, d.text].filter(Boolean).join(" · "));
      for (const a of attest(r.author)) say(a);
    }
  }
  handle(arg: string, seed: Uint8Array, publish: (r: Receipt) => void, say: (s: string) => void, attest: (author: string) => string[]): void {
    const [op, ...words] = arg.trim().split(/\s+/u);
    if (op === "show") { this.show(words[0] ?? "", say, attest); return; }
    if (op === "list") { for (const r of this.accepted.values()) say(r.data.id + " · " + r.data.kind + " · " + r.data.text.slice(0,100)); return; }
    if (!kinds.includes(op as Kind)) { say("/evidence observation <low|medium|high> <source ID> | <text>; inference/proposal <confidence> <IDs> | <text>; forward <IDs>; summary/decision <IDs> | <text>; list; show <ID>"); return; }
    const kind = op as Kind;
    const confidence = tagged(kind) ? words.shift() as Confidence : "";
    const pipe = words.indexOf("|");
    const header = clean((pipe < 0 ? words : words.slice(0,pipe)).join(" "));
    const text = pipe < 0 ? "" : clean(words.slice(pipe+1).join(" "));
    const source = kind === "observation" ? header : "";
    const cites = kind === "observation" ? [] : refs(header.split(/[\s,]+/u).filter(Boolean));
    const signer = membershipSigner(this.room, seed);
    const data = { protocol: "deliberation-evidence/1" as const, kind, confidence, source, text, cites };
    const id = contentId(signer.author, data);
    if (this.accepted.has(id)) { this.show(id, say, attest); return; }
    if (!cites.every(c => this.accepted.has(c))) { say("Cited evidence is not available."); return; }
    const r = signer.sign({ ...data, id });
    if (!this.receive(r)) { say("Invalid or full evidence record; decisions must cite a proposal."); return; }
    publish(r);
    this.show(id, say, attest);
  }
}
