// wiki.ts — Federated Wiki pages as room state (quantum-os#358, Gate 1).
//
// Pure: no DOM, no storage, no app imports. The page model IS fedWiki's own
// `{ title, story, journal }` JSON, kept losslessly — every field we do not
// understand (plugin item fields, journal extras, page-level keys) rides along
// untouched, so a page imported from a fedWiki site exports back byte-for-byte
// and an exported page loads in an unmodified upstream wiki.
//
// What this module adds on top of that format:
//   * edits that append the matching journal action (`add`/`edit`/`move`/
//     `remove`/`fork`), with exactly upstream's replay semantics
//     (`replayJournal` is a port of wiki-client lib/revision.coffee `apply`),
//   * scopes — `canonical/<slug>`, a peer's own `<name>.<anchor8>/<slug>` fork,
//     `ext-<site>/<slug>` imports, and the reserved `synthesis/` and `dissent/`
//     — so every voice is kept beside the others instead of overwriting them,
//   * item-level diff and three-way merge by fedWiki's stable item ids, with
//     conflicts reported rather than resolved silently,
//   * who may write which key (`acceptEntry`): a peer scope only by the anchor
//     it names; any other scope by whoever first wrote it (Single Steward,
//     the default rule — Gate 2 adds the configurable merger rules).

// ---------------------------------------------------------------------------
// The fedWiki format
// ---------------------------------------------------------------------------

export interface WikiItem {
  type: string;
  id: string;
  text?: string;
  [k: string]: unknown;
}

export interface WikiAction {
  type: string;
  id?: string;
  item?: unknown;
  after?: string;
  order?: string[];
  site?: string;
  date?: number;
  [k: string]: unknown;
}

export interface WikiPage {
  title: string;
  story: WikiItem[];
  journal: WikiAction[];
  [k: string]: unknown;
}

export type ParseResult = { ok: true; page: WikiPage } | { ok: false; error: string };

const clone = <T>(v: T): T => JSON.parse(JSON.stringify(v)) as T;
const isObj = (v: unknown): v is Record<string, unknown> =>
  !!v && typeof v === "object" && !Array.isArray(v);

/** Upper bound on a serialized page we hold or send (a room envelope carries it). */
export const MAX_PAGE_BYTES = 120_000;

/**
 * Read a fedWiki page from JSON text or a parsed value. Everything is kept —
 * unknown fields included — so the page round-trips. A missing journal reads
 * as `[]`; a story item must at least carry a string `id` and `type`, since
 * those are what fedWiki itself keys on.
 */
export function parsePage(input: unknown): ParseResult {
  let v: unknown = input;
  if (typeof input === "string") {
    try { v = JSON.parse(input); } catch (e) { return { ok: false, error: `not JSON: ${(e as Error).message}` }; }
  }
  if (!isObj(v)) return { ok: false, error: "a fedWiki page is a JSON object" };
  if (typeof v.title !== "string" || !v.title.trim()) return { ok: false, error: "page has no title" };
  if (!Array.isArray(v.story)) return { ok: false, error: "page has no story array" };
  for (const [i, it] of (v.story as unknown[]).entries()) {
    if (!isObj(it)) return { ok: false, error: `story item ${i} is not an object` };
    if (typeof it.id !== "string" || !it.id) return { ok: false, error: `story item ${i} has no id` };
    if (typeof it.type !== "string" || !it.type) return { ok: false, error: `story item ${i} has no type` };
  }
  if (v.journal !== undefined && !Array.isArray(v.journal)) return { ok: false, error: "journal is not an array" };
  for (const [i, a] of ((v.journal as unknown[]) ?? []).entries()) {
    if (!isObj(a) || typeof a.type !== "string") return { ok: false, error: `journal entry ${i} has no type` };
  }
  const page = clone(v) as WikiPage;
  if (page.journal === undefined) page.journal = [];
  return { ok: true, page };
}

/** The page as fedWiki JSON (two-space indent, the way wiki-server writes it). */
export function serializePage(page: WikiPage): string {
  return JSON.stringify(page, null, 2);
}

/** fedWiki's `asSlug` (wiki-client lib/page.coffee), exactly. */
export function asSlug(title: string): string {
  return title.replace(/\s/g, "-").replace(/[^A-Za-z0-9-]/g, "").toLowerCase();
}

/** A fresh item id: 8 random bytes as 16 hex digits, the shape fedWiki uses. */
export function newItemId(rand: (n: number) => Uint8Array = defaultRandom): string {
  return Array.from(rand(8), (b) => b.toString(16).padStart(2, "0")).join("");
}
function defaultRandom(n: number): Uint8Array {
  const b = new Uint8Array(n);
  globalThis.crypto.getRandomValues(b);
  return b;
}

/**
 * Apply one journal action to a page's story — a port of wiki-client
 * lib/revision.coffee `apply`, quirks included (an `add` whose `after` is
 * missing or unknown goes to the FRONT of the story, as upstream does). Only
 * the story and title change; the journal is not touched.
 */
export function applyAction(page: { title: string; story: WikiItem[] }, action: WikiAction): void {
  const order = (): (string | undefined)[] => page.story.map((it) => it?.id);
  const add = (after: string | undefined, item: WikiItem): void => {
    const index = order().indexOf(after as string) + 1;
    page.story.splice(index, 0, item);
  };
  const remove = (): void => {
    const index = order().indexOf(action.id as string);
    if (index !== -1) page.story.splice(index, 1);
  };
  switch (action.type) {
    case "create": {
      const item = action.item as Record<string, unknown> | undefined;
      if (item) {
        if (typeof item.title === "string") page.title = item.title;
        if (Array.isArray(item.story)) page.story = clone(item.story) as WikiItem[];
      }
      break;
    }
    case "add":
      add(action.after, clone(action.item) as WikiItem);
      break;
    case "edit": {
      const index = order().indexOf(action.id as string);
      if (index !== -1) page.story.splice(index, 1, clone(action.item) as WikiItem);
      else page.story.push(clone(action.item) as WikiItem);
      break;
    }
    case "move": {
      const ord = Array.isArray(action.order) ? action.order : [];
      const index = ord.indexOf(action.id as string);
      const after = index > 0 ? ord[index - 1] : undefined;
      const at = order().indexOf(action.id as string);
      if (at === -1) break;
      const item = page.story[at];
      remove();
      add(after, item);
      break;
    }
    case "remove":
      remove();
      break;
    default:
      break; // fork, and anything a plugin journals, change no story
  }
}

/** Rebuild a story from a journal (all of it, or the first `upTo` actions). */
export function replayJournal(journal: WikiAction[], upTo = journal.length): { title: string; story: WikiItem[] } {
  const page = { title: "", story: [] as WikiItem[] };
  for (const a of journal.slice(0, upTo)) applyAction(page, a ?? ({} as WikiAction));
  return page;
}

/** Does replaying the journal give the story the page holds? */
export function journalConsistent(page: WikiPage): boolean {
  return JSON.stringify(replayJournal(page.journal).story) === JSON.stringify(page.story);
}

// ---------------------------------------------------------------------------
// Edits — each returns a NEW page with the journal action appended
// ---------------------------------------------------------------------------

/** Who made an edit, recorded on the journal action (upstream ignores the field). */
export interface Author { by: string; anchor?: string; agent?: string; merged?: string }

export interface EditOpts { date?: number; author?: Author; rand?: (n: number) => Uint8Array }

function journaled(page: WikiPage, action: WikiAction, opts: EditOpts): WikiPage {
  const next = clone(page);
  const a: WikiAction = { ...action, date: opts.date ?? Date.now() };
  if (opts.author) a.qos = { ...opts.author };
  applyAction(next, a);
  next.journal.push(a);
  return next;
}

export function paragraph(text: string, rand?: (n: number) => Uint8Array): WikiItem {
  return { type: "paragraph", id: newItemId(rand), text };
}

/** A new page whose story is one paragraph per text, journaled as upstream does: `create` then one `add` each. */
export function createPage(title: string, texts: string[] = [], opts: EditOpts = {}): WikiPage {
  let page: WikiPage = { title, story: [], journal: [] };
  page = journaled(page, { type: "create", item: { title, story: [] } }, opts);
  for (const t of texts) page = addItem(page, paragraph(t, opts.rand), undefined, opts);
  return page;
}

/** Add an item after `afterId` — or, by default, at the end (upstream would put an `after`-less add first). */
export function addItem(page: WikiPage, item: WikiItem, afterId?: string, opts: EditOpts = {}): WikiPage {
  const after = afterId ?? page.story[page.story.length - 1]?.id;
  const action: WikiAction = { type: "add", id: item.id, item: clone(item) };
  if (after !== undefined) action.after = after;
  return journaled(page, action, opts);
}

/** Replace an item's fields (by default, its text). The id is kept: it is the item's identity across forks. */
export function editItem(page: WikiPage, id: string, patch: string | Partial<WikiItem>, opts: EditOpts = {}): WikiPage {
  const cur = page.story.find((it) => it.id === id);
  if (!cur) throw new Error(`no item ${id}`);
  const item = { ...clone(cur), ...(typeof patch === "string" ? { text: patch } : patch), id };
  return journaled(page, { type: "edit", id, item }, opts);
}

export function removeItem(page: WikiPage, id: string, opts: EditOpts = {}): WikiPage {
  if (!page.story.some((it) => it.id === id)) throw new Error(`no item ${id}`);
  return journaled(page, { type: "remove", id }, opts);
}

/** Move an item to position `toIndex` (0-based) in the story. */
export function moveItem(page: WikiPage, id: string, toIndex: number, opts: EditOpts = {}): WikiPage {
  const ids = page.story.map((it) => it.id);
  const from = ids.indexOf(id);
  if (from === -1) throw new Error(`no item ${id}`);
  ids.splice(from, 1);
  ids.splice(Math.max(0, Math.min(toIndex, ids.length)), 0, id);
  return journaled(page, { type: "move", id, order: ids }, opts);
}

/**
 * Journal that this copy was forked. `site` is the external host it came from
 * (upstream's meaning — a fedWiki site renders it as the fork's flag); a fork
 * inside the room names its source key in `qos.from` instead.
 */
export function forkPage(page: WikiPage, from: { site?: string; key?: string }, opts: EditOpts = {}): WikiPage {
  const action: WikiAction = { type: "fork" };
  if (from.site) action.site = from.site;
  const next = journaled(page, action, opts);
  if (from.key) {
    const last = next.journal[next.journal.length - 1];
    last.qos = { ...(isObj(last.qos) ? last.qos : {}), from: from.key };
  }
  return next;
}

/** The readable text of an item — what a list or a diff shows. */
export function itemText(item: WikiItem): string {
  if (typeof item.text === "string" && item.text) return item.text;
  for (const k of ["title", "prompt", "caption"]) if (typeof item[k] === "string" && item[k]) return item[k] as string;
  return `(${item.type})`;
}

// ---------------------------------------------------------------------------
// Diff and three-way merge, by item id
// ---------------------------------------------------------------------------

export interface StoryDiff {
  added: string[];     // ids in `b` and not `a`
  removed: string[];   // ids in `a` and not `b`
  edited: string[];    // ids in both whose items differ
  moved: string[];     // ids in both, out of relative order (outside the longest common order)
  same: boolean;
}

const itemsEqual = (x: WikiItem | undefined, y: WikiItem | undefined): boolean =>
  JSON.stringify(x) === JSON.stringify(y);

/** Longest common subsequence of two id lists. */
function lcs(a: string[], b: string[]): Set<string> {
  const m = a.length, n = b.length;
  const t: number[][] = Array.from({ length: m + 1 }, () => new Array(n + 1).fill(0));
  for (let i = m - 1; i >= 0; i--) for (let j = n - 1; j >= 0; j--)
    t[i][j] = a[i] === b[j] ? t[i + 1][j + 1] + 1 : Math.max(t[i + 1][j], t[i][j + 1]);
  const out = new Set<string>();
  for (let i = 0, j = 0; i < m && j < n;) {
    if (a[i] === b[j]) { out.add(a[i]); i++; j++; }
    else if (t[i + 1][j] >= t[i][j + 1]) i++;
    else j++;
  }
  return out;
}

export function diffStories(a: WikiItem[], b: WikiItem[]): StoryDiff {
  const am = new Map(a.map((it) => [it.id, it]));
  const bm = new Map(b.map((it) => [it.id, it]));
  const added = b.filter((it) => !am.has(it.id)).map((it) => it.id);
  const removed = a.filter((it) => !bm.has(it.id)).map((it) => it.id);
  const common = a.filter((it) => bm.has(it.id)).map((it) => it.id);
  const edited = common.filter((id) => !itemsEqual(am.get(id), bm.get(id)));
  const bCommon = b.filter((it) => am.has(it.id)).map((it) => it.id);
  const keep = lcs(common, bCommon);
  const moved = common.filter((id) => !keep.has(id));
  return { added, removed, edited, moved, same: !added.length && !removed.length && !edited.length && !moved.length };
}

export type ConflictKind = "edit-edit" | "edit-remove" | "remove-edit" | "add-add";
export interface MergeConflict { id: string; kind: ConflictKind; ours?: WikiItem; theirs?: WikiItem }
export interface MergeResult { story: WikiItem[]; conflicts: MergeConflict[]; clean: boolean }

/**
 * Three-way merge of two stories that share an ancestor, item by item. Where
 * only one side changed an item, that change is taken; where both changed it
 * differently (or one removed what the other edited), the conflict is
 * reported and OUR side is kept in the story — nothing is resolved silently,
 * and the losing version is in the conflict for the caller to preserve.
 * Order: ours, unless ours kept the ancestor's order and theirs did not; an
 * item only one side added goes after its nearest predecessor on that side.
 */
export function mergeStories(base: WikiItem[], ours: WikiItem[], theirs: WikiItem[]): MergeResult {
  const B = new Map(base.map((it) => [it.id, it]));
  const O = new Map(ours.map((it) => [it.id, it]));
  const T = new Map(theirs.map((it) => [it.id, it]));
  const conflicts: MergeConflict[] = [];
  const chosen = new Map<string, WikiItem>();

  for (const id of new Set([...B.keys(), ...O.keys(), ...T.keys()])) {
    const b = B.get(id), o = O.get(id), t = T.get(id);
    if (b) {
      if (o && t) {
        if (itemsEqual(o, b)) chosen.set(id, t);
        else if (itemsEqual(t, b) || itemsEqual(o, t)) chosen.set(id, o);
        else { conflicts.push({ id, kind: "edit-edit", ours: o, theirs: t }); chosen.set(id, o); }
      } else if (o && !t) {
        if (!itemsEqual(o, b)) { conflicts.push({ id, kind: "edit-remove", ours: o }); chosen.set(id, o); }
      } else if (!o && t) {
        if (!itemsEqual(t, b)) conflicts.push({ id, kind: "remove-edit", theirs: t });
      }
    } else if (o && t) {
      if (!itemsEqual(o, t)) conflicts.push({ id, kind: "add-add", ours: o, theirs: t });
      chosen.set(id, o);
    } else chosen.set(id, (o ?? t) as WikiItem);
  }

  const baseOrder = base.map((it) => it.id).filter((id) => chosen.has(id));
  const sub = (s: WikiItem[]): string[] => s.map((it) => it.id).filter((id) => B.has(id) && chosen.has(id));
  const oOrd = sub(ours), tOrd = sub(theirs);
  const sameOrd = (x: string[], y: string[]): boolean => {
    const xs = x.filter((id) => y.includes(id)), ys = y.filter((id) => x.includes(id));
    return xs.join() === ys.join();
  };
  let spine: string[] = !sameOrd(oOrd, baseOrder) || sameOrd(tOrd, baseOrder) ? oOrd : tOrd;
  for (const id of baseOrder) if (!spine.includes(id)) spine.push(id); // kept on one side only

  const placeNew = (side: WikiItem[]): void => {
    side.forEach((it, i) => {
      if (B.has(it.id) || spine.includes(it.id) || !chosen.has(it.id)) return;
      let at = 0;
      for (let k = i - 1; k >= 0; k--) {
        const p = spine.indexOf(side[k].id);
        if (p !== -1) { at = p + 1; break; }
      }
      spine = [...spine.slice(0, at), it.id, ...spine.slice(at)];
    });
  };
  placeNew(ours);
  placeNew(theirs);

  const story = spine.map((id) => clone(chosen.get(id) as WikiItem));
  return { story, conflicts, clean: conflicts.length === 0 };
}

// ---------------------------------------------------------------------------
// Scopes and references — `@wiki:<scope>/<slug>`
// ---------------------------------------------------------------------------

export const RESERVED_SCOPES = ["canonical", "synthesis", "dissent"] as const;
export type ScopeKind = "canonical" | "synthesis" | "dissent" | "ext" | "peer";

/** A peer's own scope: `<name-slug>.<first 8 hex of its dyncap anchor>`, so the key says whose it is. */
export function peerScope(name: string, anchor: string): string {
  const base = asSlug(name).replace(/^-+|-+$/g, "").slice(0, 24) || "peer";
  return `${base}.${anchor.slice(0, 8).toLowerCase()}`;
}

/** `ext-<host>` (or `ext-<host>-<path>`) for a page imported from a fedWiki site (dots kept, slashes become hyphens). */
export function extScope(site: string): string {
  return (
    "ext-" +
    site
      .toLowerCase()
      .replace(/\/+/g, "-")
      .replace(/[^a-z0-9.:-]/g, "")
      .replace(/-+/g, "-")
      .replace(/^-|-$/g, "")
  );
}

export function scopeKind(scope: string): ScopeKind | null {
  if ((RESERVED_SCOPES as readonly string[]).includes(scope)) return scope as ScopeKind;
  if (/^ext-[a-z0-9.:-]+$/.test(scope)) return "ext";
  if (/^[a-z0-9-]{1,24}\.[0-9a-f]{8}$/.test(scope)) return "peer";
  return null;
}

/** The anchor prefix a peer scope names, or null for any other scope. */
export function scopeAnchor(scope: string): string | null {
  return scopeKind(scope) === "peer" ? scope.slice(scope.lastIndexOf(".") + 1) : null;
}

export function wikiKey(scope: string, slug: string): string { return `${scope}/${slug}`; }

export function splitKey(key: string): { scope: string; slug: string } | null {
  const i = key.indexOf("/");
  if (i <= 0 || i === key.length - 1) return null;
  const scope = key.slice(0, i), slug = key.slice(i + 1);
  if (!scopeKind(scope) || slug !== asSlug(slug) || !slug) return null;
  return { scope, slug };
}

/** `@wiki:scope/slug`, `scope/slug`, `@wiki:slug` or `slug` → what was named. The scope may be a bare name. */
export function parseWikiRef(ref: string): { scope?: string; slug: string } | null {
  const s = ref.trim().replace(/^@wiki:/i, "").replace(/^@/, "");
  if (!s) return null;
  const i = s.lastIndexOf("/");
  if (i === -1) { const slug = asSlug(s); return slug ? { slug } : null; }
  const scope = s.slice(0, i).toLowerCase(), slug = asSlug(s.slice(i + 1));
  return scope && slug ? { scope, slug } : null;
}

export const refOf = (key: string): string => `@wiki:${key}`;

// ---------------------------------------------------------------------------
// fedWiki URLs
// ---------------------------------------------------------------------------

/**
 * A fedWiki page address → where its JSON lives. Accepts `site/slug.json`,
 * `site/slug.html`, a path-mounted static site
 * (`host/prefix/slug.json`, the QLF Pages and jimscarver.com case), and a
 * lineup `site/view/a/other.site/b` (the LAST page in it is the one meant;
 * `view` and `local` mean the host itself).
 */
export function parseFedwikiUrl(input: string): { site: string; slug: string; jsonUrl: string } | null {
  let u: URL;
  try { u = new URL(input.trim()); } catch { return null; }
  if (u.protocol !== "http:" && u.protocol !== "https:") return null;
  const segs = u.pathname.split("/").filter(Boolean);
  if (!segs.length) return null;
  const ext = /\.(json|html)$/i;
  const last = segs[segs.length - 1];
  let site = u.host, slug = "", base = "", lineup = false;

  if (ext.test(last)) {
    // A page file: everything before it is the site, including a path prefix.
    slug = last.replace(ext, "");
    const prefix = segs.slice(0, -1);
    base = prefix.length ? "/" + prefix.join("/") : "";
    site = u.host + base;
  } else if (segs.length >= 2 && segs.length % 2 === 0) {
    // A lineup: site/view/a/other.site/b — the last pair names the page.
    lineup = true;
    const s = segs[segs.length - 2], p = segs[segs.length - 1];
    slug = p.replace(ext, "");
    if (s !== "view" && s !== "local" && s !== "origin") site = s;
  } else return null;

  if (!slug || slug !== asSlug(slug)) return null;
  const jsonUrl = lineup
    ? `${u.protocol}//${site}/${slug}.json`
    : `${u.origin}${base}/${slug}.json`;
  return { site, slug, jsonUrl };
}

/** One entry of a fedWiki site's `system/sitemap.json`. Extra fields ride along. */
export interface SitemapEntry {
  slug: string;
  title: string;
  date?: number;
  synopsis?: string;
  [k: string]: unknown;
}

/** A whole-site import is bounded: one room message carries each page. */
export const MAX_SITEMAP_PAGES = 500;

/**
 * Read a fedWiki `system/sitemap.json`. The array is the contract; `slug` may
 * be omitted (it is derived from the title, as fedWiki does), and duplicate
 * slugs keep the first entry.
 */
export function parseSitemap(input: unknown): { ok: true; entries: SitemapEntry[] } | { ok: false; error: string } {
  let v: unknown = input;
  if (typeof input === "string") {
    try { v = JSON.parse(input); } catch (e) { return { ok: false, error: `not JSON: ${(e as Error).message}` }; }
  }
  if (!Array.isArray(v)) return { ok: false, error: "a sitemap is a JSON array" };
  const seen = new Set<string>();
  const entries: SitemapEntry[] = [];
  for (const [i, raw] of v.entries()) {
    if (!isObj(raw)) return { ok: false, error: `sitemap entry ${i} is not an object` };
    const title = typeof raw.title === "string" ? raw.title.trim() : "";
    if (!title) return { ok: false, error: `sitemap entry ${i} has no title` };
    const slug = typeof raw.slug === "string" && raw.slug ? raw.slug : asSlug(title);
    if (!slug || slug !== asSlug(slug)) return { ok: false, error: `sitemap entry ${i} has a bad slug: ${slug}` };
    if (seen.has(slug)) continue;
    seen.add(slug);
    entries.push({ ...raw, slug, title } as SitemapEntry);
    if (entries.length >= MAX_SITEMAP_PAGES) break;
  }
  if (!entries.length) return { ok: false, error: "the sitemap lists no pages" };
  return { ok: true, entries };
}

/**
 * Where a site's sitemap lives. Accepts a site root, a path-mounted site, a
 * page address, or the sitemap address itself.
 */
export function sitemapUrl(input: string): string | null {
  let u: URL;
  try { u = new URL(input.trim()); } catch { return null; }
  if (u.protocol !== "http:" && u.protocol !== "https:") return null;
  const segs = u.pathname.split("/").filter(Boolean);
  if (segs.length && segs[segs.length - 1] === "sitemap.json") return u.href;
  const target = parseFedwikiUrl(input);
  if (target) return `${u.protocol}//${target.site}/system/sitemap.json`;
  const base = u.origin + u.pathname.replace(/\/+$/, "");
  return `${base}/system/sitemap.json`;
}

// ---------------------------------------------------------------------------
// Content hash
// ---------------------------------------------------------------------------

/** JSON with object keys sorted, so two peers holding the same page hash it the same. */
export function canonicalJson(v: unknown): string {
  if (Array.isArray(v)) return `[${v.map(canonicalJson).join(",")}]`;
  if (isObj(v)) return `{${Object.keys(v).sort().map((k) => `${JSON.stringify(k)}:${canonicalJson(v[k])}`).join(",")}}`;
  return JSON.stringify(v ?? null);
}

/** SHA-256 (hex) of the page's canonical JSON. */
export async function contentHash(page: WikiPage): Promise<string> {
  const bytes = new TextEncoder().encode(canonicalJson(page));
  const d = await globalThis.crypto.subtle.digest("SHA-256", bytes);
  return Array.from(new Uint8Array(d), (b) => b.toString(16).padStart(2, "0")).join("");
}

// ---------------------------------------------------------------------------
// Room entries and who may write them
// ---------------------------------------------------------------------------

export interface WikiEntry {
  key: string;          // `<scope>/<slug>`
  page: WikiPage;
  by: string;           // peerId of the last writer
  byLabel: string;      // their display name then
  anchor: string;       // the dyncap anchor that owns this key
  at: number;           // when this version was written (epoch ms)
  source?: string;      // the URL an `ext-` page was imported from
  approvals?: number;   // canonical only: approvals a proposal needs, the owner's included (default 1)
}

/** Validate an entry that arrived from a peer. Null if anything is off. */
export function entryFromWire(raw: unknown): WikiEntry | null {
  if (!isObj(raw)) return null;
  const key = typeof raw.key === "string" ? raw.key : "";
  if (!splitKey(key)) return null;
  const parsed = parsePage(raw.page);
  if (!parsed.ok) return null;
  if (serializePage(parsed.page).length > MAX_PAGE_BYTES) return null;
  const anchor = typeof raw.anchor === "string" && /^[0-9a-f]{64}$/.test(raw.anchor) ? raw.anchor : "";
  if (!anchor) return null;
  const at = typeof raw.at === "number" && Number.isFinite(raw.at) ? raw.at : 0;
  if (!at) return null;
  const e: WikiEntry = {
    key, page: parsed.page, anchor, at,
    by: String(raw.by ?? ""), byLabel: String(raw.byLabel ?? "").slice(0, 80),
  };
  if (typeof raw.source === "string" && raw.source.length < 500) e.source = raw.source;
  if (typeof raw.approvals === "number" && Number.isInteger(raw.approvals) && raw.approvals >= 1 && raw.approvals <= 20) e.approvals = raw.approvals;
  return e;
}

export type AcceptVerdict = "added" | "updated" | "same" | "stale" | "refused";

/**
 * May `incoming`, sent by the holder of `senderAnchor`, go in the store?
 *   * the sender must be the anchor the entry claims (a signed envelope);
 *   * a peer scope is writable only by the anchor its name carries;
 *   * any other key belongs to whoever first wrote it (Single Steward) — a
 *     later write is honored only from the same anchor;
 *   * the newer version wins (`at`), and an identical one is a no-op.
 */
export function acceptEntry(existing: WikiEntry | undefined, incoming: WikiEntry, senderAnchor: string | undefined): AcceptVerdict {
  if (!senderAnchor || incoming.anchor !== senderAnchor) return "refused";
  const k = splitKey(incoming.key);
  if (!k) return "refused";
  const owner = scopeAnchor(k.scope);
  if (owner !== null && !senderAnchor.toLowerCase().startsWith(owner)) return "refused";
  if (!existing) return "added";
  if (existing.anchor !== incoming.anchor) return "refused";
  if (incoming.at < existing.at) return "stale";
  if (incoming.at === existing.at || (canonicalJson(existing.page) === canonicalJson(incoming.page) && existing.approvals === incoming.approvals)) return "same";
  return "updated";
}

/** Every voice on one slug, in the order a "Voices" bar shows them. */
export function voicesOf(entries: Iterable<WikiEntry>, slug: string): WikiEntry[] {
  const rank: Record<ScopeKind, number> = { canonical: 0, synthesis: 1, peer: 2, ext: 3, dissent: 4 };
  return [...entries]
    .filter((e) => splitKey(e.key)?.slug === slug)
    .sort((a, b) => {
      const ka = scopeKind(splitKey(a.key)!.scope)!, kb = scopeKind(splitKey(b.key)!.scope)!;
      return rank[ka] - rank[kb] || a.key.localeCompare(b.key);
    });
}

/** The label a voice is shown by: `canonical`, a peer's name, or the site an import came from. */
export function voiceLabel(e: WikiEntry): string {
  const k = splitKey(e.key);
  if (!k) return e.key;
  const kind = scopeKind(k.scope);
  if (kind === "peer") return e.byLabel || k.scope.slice(0, k.scope.lastIndexOf("."));
  if (kind === "ext") return k.scope.slice(4);
  return k.scope;
}

/**
 * Resolve what a user typed to a key in the store. A bare slug means the
 * canonical page, else my own fork, else the only voice there is; a scope may
 * be written as a peer's name. Returns an error string when it is ambiguous —
 * never a guess.
 */
export function resolveRef(entries: Map<string, WikiEntry>, ref: string, myScope?: string): { key: string } | { error: string } {
  const r = parseWikiRef(ref);
  if (!r) return { error: `not a wiki page: ${ref}` };
  if (r.scope) {
    const direct = wikiKey(r.scope, r.slug);
    if (entries.has(direct)) return { key: direct };
    if (r.scope === "mine" && myScope) {
      const k = wikiKey(myScope, r.slug);
      return entries.has(k) ? { key: k } : { error: `you have no fork of ${r.slug}` };
    }
    const byName = voicesOf(entries.values(), r.slug).filter((e) => {
      const s = splitKey(e.key)!.scope;
      return asSlug(voiceLabel(e)) === asSlug(r.scope!) || s.startsWith(r.scope + ".") || s === `ext-${r.scope}`;
    });
    if (byName.length === 1) return { key: byName[0].key };
    if (byName.length > 1) return { error: `${ref} names ${byName.length} voices: ${byName.map((e) => refOf(e.key)).join(", ")}` };
    return { error: `no page ${refOf(direct)}` };
  }
  const voices = voicesOf(entries.values(), r.slug);
  if (!voices.length) return { error: `no page ${r.slug}` };
  const canon = voices.find((e) => e.key === wikiKey("canonical", r.slug));
  if (canon) return { key: canon.key };
  if (myScope && entries.has(wikiKey(myScope, r.slug))) return { key: wikiKey(myScope, r.slug) };
  if (voices.length === 1) return { key: voices[0].key };
  return { error: `${r.slug} has ${voices.length} voices and no canonical page — name one: ${voices.map((e) => refOf(e.key)).join(", ")}` };
}

// ---------------------------------------------------------------------------
// Rewriting a story as journaled edits (what a merge appends to canonical)
// ---------------------------------------------------------------------------

/**
 * Turn `page`'s story into `target` by appending ordinary journal actions —
 * `remove`, `edit`, `add`, then `move` — so the merged page's journal still
 * replays to its story and fedWiki can read its history.
 */
export function applyStory(page: WikiPage, target: WikiItem[], opts: EditOpts = {}): WikiPage {
  let p = page;
  const want = new Map(target.map((it) => [it.id, it]));
  for (const it of [...p.story]) if (!want.has(it.id)) p = removeItem(p, it.id, opts);
  for (const it of [...p.story]) {
    const t = want.get(it.id)!;
    if (!itemsEqual(it, t)) p = journaled(p, { type: "edit", id: it.id, item: clone(t) }, opts);
  }
  target.forEach((it, i) => {
    if (p.story.some((s) => s.id === it.id)) return;
    const action: WikiAction = { type: "add", id: it.id, item: clone(it) };
    const prev = i > 0 ? target[i - 1].id : undefined;
    if (prev !== undefined) action.after = prev; // none → front, as upstream replays it
    p = journaled(p, action, opts);
  });
  target.forEach((it, i) => {
    if (p.story[i]?.id !== it.id) p = moveItem(p, it.id, i, opts);
  });
  return p;
}

// ---------------------------------------------------------------------------
// Proposals — how a fork becomes the canonical page
//
// The rule (Jim, 2026-11-30): the page's owner can approve a proposed version
// on their own, or wait for a second approval, or for some number of them.
// Two others (not the owner, not the proposer) approving also accepts it; if
// the owner raised the rule to n, it takes n others. The owner rejecting it, or
// rejections outnumbering approvals by two, drops it from consideration. The
// proposer's own vote never counts. More flexible rules later.
// ---------------------------------------------------------------------------

export type Vote = "approve" | "reject";
export interface VoteEntry {
  vote: Vote; at: number; label: string;
  /** Local only, never read from the wire: this browser heard the vote from the
   *  voter's own signed envelope rather than relayed in someone else's sync. */
  direct?: boolean;
}

export interface WikiProposal {
  id: string;
  slug: string;
  forkKey: string;              // the proposer's own fork
  page: WikiPage;               // the fork as proposed (a later edit to the fork is a new proposal)
  by: string;                   // proposer peerId
  byLabel: string;
  anchor: string;               // proposer anchor
  at: number;
  votes: Record<string, VoteEntry>;   // voter anchor → latest vote
  status: "open" | "merged" | "withdrawn";
  closedAt?: number;
}

export const DEFAULT_APPROVALS = 1;
export const MAX_APPROVALS = 20;
/** Rejections this many more than approvals drop a proposal. */
export const DROP_MARGIN = 2;
/** Approvals from others (not the owner, not the proposer) that accept a change without the owner. */
export const OTHERS_APPROVE = 2;

/** How many others' approvals accept a change without the owner: OTHERS_APPROVE, or the owner's rule if higher. */
export function othersRequired(required: number): number {
  return Math.max(OTHERS_APPROVE, required);
}

export function proposalId(forkKey: string, at: number): string {
  return `${forkKey}@${at.toString(36)}`;
}

export function requiredApprovals(canonical: WikiEntry | undefined): number {
  const n = canonical?.approvals;
  return typeof n === "number" && Number.isInteger(n) && n >= 1 && n <= MAX_APPROVALS ? n : DEFAULT_APPROVALS;
}

export interface Tally {
  approvals: number;
  /** Approvals from neither the owner nor the proposer. */
  others: number;
  rejections: number;
  ownerVote: Vote | null;
  required: number;
  state: "open" | "accepted" | "dropped" | "merged" | "withdrawn";
  why: string;
}

/**
 * `directOnly` counts, for the without-the-owner path, only votes this browser
 * heard from the voters themselves. A synced vote is relayed by whoever sends
 * the sync, and dyncap is hash-only, so a relayer could invent anchors; the
 * owner's browser, which does the merge, must not be talked into one by them.
 */
export function tallyProposal(p: WikiProposal, ownerAnchor: string, required: number, directOnly = false): Tally {
  let approvals = 0, rejections = 0, others = 0;
  for (const [anchor, v] of Object.entries(p.votes)) {
    if (anchor === p.anchor) continue;              // a proposer cannot approve their own change
    if (v.vote === "approve") {
      approvals++;
      if (anchor !== ownerAnchor && (!directOnly || v.direct)) others++;
    } else rejections++;
  }
  const ownerVote = p.votes[ownerAnchor]?.vote ?? null;
  const base = { approvals, others, rejections, ownerVote, required };
  if (p.status === "merged") return { ...base, state: "merged", why: "merged into the page" };
  if (p.status === "withdrawn") return { ...base, state: "withdrawn", why: "withdrawn by its author" };
  if (ownerVote === "reject") return { ...base, state: "dropped", why: "the page's owner rejected it" };
  if (rejections >= approvals + DROP_MARGIN) return { ...base, state: "dropped", why: `${rejections} rejections to ${approvals} approvals` };
  if (ownerVote === "approve" && approvals >= required) return { ...base, state: "accepted", why: "approved by the owner" };
  const needOthers = othersRequired(required);
  if (others >= needOthers) return { ...base, state: "accepted", why: `approved by ${others} others` };
  const owned = ownerVote === "approve";
  if (owned) {
    const more = required - approvals;
    return { ...base, state: "open", why: `waiting for ${more} more approval${more === 1 ? "" : "s"}` };
  }
  const more = needOthers - others;
  const viaOwner = required - approvals - 1;
  return { ...base, state: "open", why: `waiting for the owner's approval${viaOwner > 0 ? ` and ${viaOwner} more` : ""}, or ${more} more from others` };
}

/** `local`: read back from this browser's own storage, so a vote's `direct` mark is kept. */
export function proposalFromWire(raw: unknown, local = false): WikiProposal | null {
  if (!isObj(raw)) return null;
  const forkKey = typeof raw.forkKey === "string" ? raw.forkKey : "";
  const k = splitKey(forkKey);
  if (!k || scopeKind(k.scope) !== "peer") return null;
  const anchor = typeof raw.anchor === "string" && /^[0-9a-f]{64}$/.test(raw.anchor) ? raw.anchor : "";
  if (!anchor || !anchor.startsWith(scopeAnchor(k.scope)!)) return null;
  const at = typeof raw.at === "number" && Number.isFinite(raw.at) && raw.at > 0 ? raw.at : 0;
  if (!at || raw.id !== proposalId(forkKey, at) || raw.slug !== k.slug) return null;
  const parsed = parsePage(raw.page);
  if (!parsed.ok || serializePage(parsed.page).length > MAX_PAGE_BYTES) return null;
  const votes: Record<string, VoteEntry> = {};
  if (isObj(raw.votes)) {
    for (const [a, v] of Object.entries(raw.votes)) {
      if (!/^[0-9a-f]{64}$/.test(a) || !isObj(v) || (v.vote !== "approve" && v.vote !== "reject")) continue;
      votes[a] = { vote: v.vote, at: typeof v.at === "number" ? v.at : 0, label: String(v.label ?? "").slice(0, 80) };
      if (local && v.direct === true) votes[a].direct = true;
    }
  }
  const status = raw.status === "merged" || raw.status === "withdrawn" ? raw.status : "open";
  const p: WikiProposal = {
    id: raw.id as string, slug: k.slug, forkKey, page: parsed.page, anchor, at, votes, status,
    by: String(raw.by ?? ""), byLabel: String(raw.byLabel ?? "").slice(0, 80),
  };
  if (typeof raw.closedAt === "number") p.closedAt = raw.closedAt;
  return p;
}

/**
 * Record a vote; the voter's latest vote wins. `direct`: heard from the voter
 * themselves. Hearing a vote we already hold first-hand marks it so. Returns
 * whether anything changed.
 */
export function castVote(p: WikiProposal, voterAnchor: string, vote: Vote, at: number, label: string, direct = false): boolean {
  const cur = p.votes[voterAnchor];
  if (cur && cur.at === at && cur.vote === vote) {
    if (!direct || cur.direct) return false;
    cur.direct = true;
    return true;
  }
  if (cur && cur.at > at) return false;
  p.votes[voterAnchor] = direct ? { vote, at, label, direct } : { vote, at, label };
  return true;
}

/**
 * Fold a copy of a proposal (from a join handshake) into ours: votes by latest,
 * a closed status sticks. `senderAnchor` is who sent the copy; their own vote
 * in it is first-hand.
 */
export function mergeProposal(ours: WikiProposal, theirs: WikiProposal, senderAnchor?: string): boolean {
  let changed = false;
  for (const [a, v] of Object.entries(theirs.votes)) changed = castVote(ours, a, v.vote, v.at, v.label, a === senderAnchor) || changed;
  if (ours.status === "open" && theirs.status !== "open") {
    ours.status = theirs.status; ours.closedAt = theirs.closedAt; changed = true;
  }
  return changed;
}

/**
 * Merge a proposal into the canonical page: three-way, with the ancestor read
 * from the fork's own journal (what it held when it forked from canonical).
 * Returns the new canonical page plus any conflicts, whose losing (proposed)
 * versions belong in `dissent/<slug>`.
 */
export function mergeProposalInto(canonical: WikiPage, canonicalKey: string, p: WikiProposal, opts: EditOpts = {}): { page: WikiPage; conflicts: MergeConflict[] } {
  const fi = p.page.journal.findIndex((j) => j.type === "fork" && isObj(j.qos) && j.qos.from === canonicalKey);
  const base = fi === -1 ? canonical.story : replayJournal(p.page.journal, fi + 1).story;
  const m = mergeStories(base, canonical.story, p.page.story);
  const author = { ...(opts.author ?? { by: "" }), merged: p.id } as Author;
  return { page: applyStory(canonical, m.story, { ...opts, author }), conflicts: m.conflicts };
}
