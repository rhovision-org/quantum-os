// persist/room-collections.ts — versioned records for the remaining browser
// room stores (lemmas, groups, retractions, chat, estimates, library, wiki).
//
// Each simple collection is one versioned record: legacy plain JSON is read as
// version 0 and migrated to `{v, kind, data}` on first load. Multi-key stores
// (library index/held/seen, wiki pages/proposals) are collapsed into one atomic
// bundle record with a verified one-time migration and per-key quarantine.

import {
  loadRecord, saveRecord, type LoadRecordResult, type RecordSpec, type StorageLike,
} from "./records.js";

export function isObject(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === "object" && !Array.isArray(value);
}

export function stringArray(value: unknown): value is string[] {
  return Array.isArray(value) && value.every((v) => typeof v === "string");
}

export function objectRecordSpec<T>(
  kind: string,
  key: string,
  atomicUnit: string,
  valueCheck: (value: unknown) => boolean = isObject,
  now?: () => number,
): RecordSpec<Record<string, T>> {
  return {
    kind,
    key,
    version: 1,
    atomicUnit,
    migrations: { 0: (raw) => raw },
    validate: (raw): raw is Record<string, T> => isObject(raw) && valueCheck(raw),
    now,
  };
}

export function arrayRecordSpec<T>(
  kind: string,
  key: string,
  atomicUnit: string,
  valueCheck: (value: unknown) => boolean = () => true,
  now?: () => number,
): RecordSpec<T[]> {
  return {
    kind,
    key,
    version: 1,
    atomicUnit,
    migrations: { 0: (raw) => raw },
    validate: (raw): raw is T[] => Array.isArray(raw) && valueCheck(raw),
    now,
  };
}

export type CollectionLoad<T> =
  | { status: "ok"; value: T; migratedFrom?: number }
  | { status: "empty"; value: T }
  | { status: "quarantined"; value: T; reason: string }
  | { status: "newer"; value: T; reason: string }
  | { status: "unavailable"; value: T; reason: string };

export function loadCollection<T>(storage: StorageLike, spec: RecordSpec<T>, empty: () => T): CollectionLoad<T> {
  let loaded: LoadRecordResult<T>;
  try {
    loaded = loadRecord(storage, spec);
  } catch (error) {
    return { status: "unavailable", value: empty(), reason: error instanceof Error ? error.message : String(error) };
  }
  switch (loaded.status) {
    case "ok": return { status: "ok", value: loaded.value, ...(loaded.migratedFrom !== undefined ? { migratedFrom: loaded.migratedFrom } : {}) };
    case "empty": return { status: "empty", value: empty() };
    case "quarantined": return { status: "quarantined", value: empty(), reason: loaded.reason };
    case "newer": return { status: "newer", value: empty(), reason: loaded.reason };
    case "unavailable": return { status: "unavailable", value: empty(), reason: loaded.reason };
  }
}

export function saveCollection<T>(storage: StorageLike, spec: RecordSpec<T>, value: T): void {
  saveRecord(storage, spec, value);
}

export function removeCollection(storage: StorageLike, key: string): void {
  storage.removeItem?.(key);
}

// ---- named specs ----------------------------------------------------------

export const lemmasRecordSpec = (room: string, now?: () => number) =>
  objectRecordSpec("qos.lemmas", `qos-lemmas-${room}`, "lemmas: name → entry for one room", isObject, now);
export const groupsRecordSpec = (room: string, now?: () => number) =>
  objectRecordSpec("qos.groups", `qos-groups-${room}`, "groups: groupId → group for one room", isObject, now);
export const retractedRecordSpec = (room: string, now?: () => number) =>
  arrayRecordSpec<string>("qos.retracted", `qos-retracted-${room}`, "retraction tombstones for one room", stringArray, now);
export const chatRecordSpec = (room: string, now?: () => number) =>
  arrayRecordSpec<unknown>("qos.chat", `qos-chat-${room}`, "chat transcript projection for one room", () => true, now);
export const estimateRecordSpec = (room: string, now?: () => number) =>
  objectRecordSpec("qos.estimate", `qos-estimate-${room}`, "estimate round for one room", isObject, now);
export const delegationsRecordSpec = (room: string, now?: () => number) =>
  objectRecordSpec("qos.delegations", `qos-delegations-${room}`, "delegated tasks and decisions for one room", isObject, now);
export const ignoredSyncRecordSpec = (room: string, now?: () => number) =>
  arrayRecordSpec<string>("qos.ignored-sync", `qos-ignored-sync-${room}`, "probe ignored-for-sync peers for one room", stringArray, now);
export const channelSubsRecordSpec = (room: string, now?: () => number) =>
  arrayRecordSpec<string>("qos.channel-subs", `qos-channel-subs-${room}`, "channel subscriptions for one room", stringArray, now);
export const dyncapChainsRecordSpec = (room: string, now?: () => number) =>
  objectRecordSpec("qos.dyncap-chains", `qos-dyncap-chains-${room}`, "dyncap TOFU chains for one room", isObject, now);

// ---- library bundle -------------------------------------------------------

export interface LibraryBundle {
  entries: Record<string, unknown>;
  held: string[];
  seen: Record<string, number>;
}

export function emptyLibraryBundle(): LibraryBundle {
  return { entries: {}, held: [], seen: {} };
}

function isLibraryBundle(raw: unknown): raw is LibraryBundle {
  if (!isObject(raw) || !isObject(raw.entries) || !Array.isArray(raw.held) || !isObject(raw.seen)) return false;
  if (!raw.held.every((h) => typeof h === "string")) return false;
  for (const t of Object.values(raw.seen)) if (typeof t !== "number" || !Number.isFinite(t)) return false;
  return true;
}

export function libraryRecordSpec(roomId: string, now?: () => number): RecordSpec<LibraryBundle> {
  return {
    kind: "qos.library-ledger",
    key: `qos-library-ledger-${roomId}`,
    version: 1,
    atomicUnit: "library: index, held hashes and holder-seen times for one room",
    migrations: {},
    validate: isLibraryBundle,
    now,
  };
}

function quarantineLegacy(storage: StorageLike, key: string, raw: string, reason: string): void {
  try {
    storage.setItem(`${key}:quarantine`, JSON.stringify({ key, reason, raw }));
    storage.removeItem?.(key);
  } catch { /* preserve original when quarantine cannot be written */ }
}

export type BundleLoad<T> =
  | { status: "ok"; value: T; migratedFromLegacy?: boolean; quarantinedKeys?: string[] }
  | { status: "empty"; value: T }
  | { status: "quarantined"; value: T; reason: string }
  | { status: "newer"; value: T; reason: string }
  | { status: "unavailable"; value: T; reason: string };

export function loadLibraryBundle(storage: StorageLike, roomId: string, options: { now?: () => number } = {}): BundleLoad<LibraryBundle> {
  const spec = libraryRecordSpec(roomId, options.now);
  let loaded: LoadRecordResult<LibraryBundle>;
  try { loaded = loadRecord(storage, spec); }
  catch (error) { return { status: "unavailable", value: emptyLibraryBundle(), reason: error instanceof Error ? error.message : String(error) }; }
  if (loaded.status === "empty") {
    const keys = {
      entries: `qos-library-${roomId}`,
      held: `qos-library-held-${roomId}`,
      seen: `qos-library-seen-${roomId}`,
    };
    let found = false;
    const corrupt: string[] = [];
    const bundle = emptyLibraryBundle();
    const read = (key: string, parse: (raw: string) => void) => {
      let raw: string | null;
      try { raw = storage.getItem(key); } catch { return; }
      if (raw === null) return;
      found = true;
      try { parse(raw); }
      catch { quarantineLegacy(storage, key, raw, "invalid JSON"); corrupt.push(key); }
    };
    read(keys.entries, (raw) => {
      const parsed = JSON.parse(raw);
      if (!isObject(parsed)) throw new Error("not an object");
      bundle.entries = parsed;
    });
    read(keys.held, (raw) => {
      const parsed = JSON.parse(raw);
      if (!stringArray(parsed)) throw new Error("not a string array");
      bundle.held = parsed;
    });
    read(keys.seen, (raw) => {
      const parsed = JSON.parse(raw);
      if (!isObject(parsed)) throw new Error("not an object");
      const seen: Record<string, number> = {};
      for (const [k, v] of Object.entries(parsed)) if (typeof v === "number") seen[k] = v;
      bundle.seen = seen;
    });
    if (!found) return { status: "empty", value: emptyLibraryBundle() };
    let wrote = false;
    try {
      saveRecord(storage, spec, bundle);
      wrote = loadRecord(storage, spec).status === "ok";
    } catch { wrote = false; }
    if (wrote) for (const key of Object.values(keys)) { try { storage.removeItem?.(key); } catch { /* best effort */ } }
    return {
      status: "ok", value: bundle, migratedFromLegacy: wrote,
      ...(corrupt.length > 0 ? { quarantinedKeys: corrupt } : {}),
    };
  }
  if (loaded.status === "ok") return { status: "ok", value: loaded.value };
  if (loaded.status === "quarantined") return { status: "quarantined", value: emptyLibraryBundle(), reason: loaded.reason };
  if (loaded.status === "newer") return { status: "newer", value: emptyLibraryBundle(), reason: loaded.reason };
  return { status: "unavailable", value: emptyLibraryBundle(), reason: loaded.reason };
}

export function saveLibraryBundle(storage: StorageLike, roomId: string, bundle: LibraryBundle, options: { now?: () => number } = {}): void {
  saveRecord(storage, libraryRecordSpec(roomId, options.now), bundle);
}

// ---- wiki bundle ----------------------------------------------------------

export interface WikiBundle {
  pages: Record<string, unknown>;
  proposals: unknown[];
}

export function emptyWikiBundle(): WikiBundle {
  return { pages: {}, proposals: [] };
}

function isWikiBundle(raw: unknown): raw is WikiBundle {
  return isObject(raw) && isObject(raw.pages) && Array.isArray(raw.proposals);
}

export function wikiRecordSpec(roomId: string, now?: () => number): RecordSpec<WikiBundle> {
  return {
    kind: "qos.wiki-ledger",
    key: `qos-wiki-ledger-${roomId}`,
    version: 1,
    atomicUnit: "wiki: pages and merge proposals for one room",
    migrations: {},
    validate: isWikiBundle,
    now,
  };
}

export function loadWikiBundle(storage: StorageLike, roomId: string, options: { now?: () => number } = {}): BundleLoad<WikiBundle> {
  const spec = wikiRecordSpec(roomId, options.now);
  let loaded: LoadRecordResult<WikiBundle>;
  try { loaded = loadRecord(storage, spec); }
  catch (error) { return { status: "unavailable", value: emptyWikiBundle(), reason: error instanceof Error ? error.message : String(error) }; }
  if (loaded.status === "empty") {
    const keys = { pages: `qos-wiki-${roomId}`, proposals: `qos-wiki-proposals-${roomId}` };
    let found = false;
    const corrupt: string[] = [];
    const bundle = emptyWikiBundle();
    const read = (key: string, parse: (raw: string) => void) => {
      let raw: string | null;
      try { raw = storage.getItem(key); } catch { return; }
      if (raw === null) return;
      found = true;
      try { parse(raw); } catch { quarantineLegacy(storage, key, raw, "invalid JSON"); corrupt.push(key); }
    };
    read(keys.pages, (raw) => {
      const parsed = JSON.parse(raw);
      if (!isObject(parsed)) throw new Error("not an object");
      bundle.pages = parsed;
    });
    read(keys.proposals, (raw) => {
      const parsed = JSON.parse(raw);
      if (!Array.isArray(parsed)) throw new Error("not an array");
      bundle.proposals = parsed;
    });
    if (!found) return { status: "empty", value: emptyWikiBundle() };
    let wrote = false;
    try {
      saveRecord(storage, spec, bundle);
      wrote = loadRecord(storage, spec).status === "ok";
    } catch { wrote = false; }
    if (wrote) for (const key of Object.values(keys)) { try { storage.removeItem?.(key); } catch { /* best effort */ } }
    return {
      status: "ok", value: bundle, migratedFromLegacy: wrote,
      ...(corrupt.length > 0 ? { quarantinedKeys: corrupt } : {}),
    };
  }
  if (loaded.status === "ok") return { status: "ok", value: loaded.value };
  if (loaded.status === "quarantined") return { status: "quarantined", value: emptyWikiBundle(), reason: loaded.reason };
  if (loaded.status === "newer") return { status: "newer", value: emptyWikiBundle(), reason: loaded.reason };
  return { status: "unavailable", value: emptyWikiBundle(), reason: loaded.reason };
}

export function saveWikiBundle(storage: StorageLike, roomId: string, bundle: WikiBundle, options: { now?: () => number } = {}): void {
  saveRecord(storage, wikiRecordSpec(roomId, options.now), bundle);
}
