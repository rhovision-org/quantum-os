// persist/note-ledger.ts — atomic versioned record for notes and obligations.
//
// Replaces the legacy sequence of eight independent localStorage keys written
// by `saveNotes`. The ledger is one record (`qos-note-ledger-<room>`) holding
// the related note/obligation collections: issued currencies, held notes,
// receipts, honored redemptions, known currencies, series terms, accepted
// terms, and locks. A save is one atomic `setItem`. Legacy keys are read once,
// migrated into the ledger, verified, and then removed; corrupt legacy values
// are quarantined individually.

import {
  loadRecord, saveRecord, type LoadRecordResult, type RecordSpec, type StorageLike,
} from "./records.js";

export interface LedgerNote {
  token: string;
  currency: string;
  denomination: number;
  receivedFrom?: string;
}

export interface LedgerReceipt {
  token: string;
  currency: string;
  denomination: number;
  issuer: string;
}

export interface LedgerRedemption {
  token: string;
  currency: string;
  denomination: number;
  redeemer: string;
  at: number;
}

export interface LedgerKnownCurrency {
  currency: string;
  token: string;
  issuer: string;
  dyncap?: unknown;
}

export interface LedgerSeriesTerms {
  seriesKey: string;
  baseCurrency: string;
  termsHash: string;
  terms: string;
  issuer: string;
  dyncap?: unknown;
}

export interface LedgerAcceptedTerms {
  termsHash: string;
  at: number;
}

export interface LedgerLockedNote extends LedgerNote {
  proposalId: string;
  lockedAt: number;
}

export interface NoteLedgerState {
  currencies: Record<string, string>;
  notes: Record<string, LedgerNote>;
  receipts: Record<string, LedgerReceipt>;
  redemptions: Record<string, LedgerRedemption>;
  knownCurrencies: Record<string, LedgerKnownCurrency>;
  seriesTerms: Record<string, LedgerSeriesTerms>;
  acceptedTerms: Record<string, LedgerAcceptedTerms>;
  lockedNotes: Record<string, LedgerLockedNote>;
}

export const NOTE_LEDGER_KIND = "qos.note-ledger";
export const NOTE_LEDGER_VERSION = 1;

const LEGACY_KEYS = (roomId: string) => ({
  currencies: `qos-currencies-${roomId}`,
  notes: `qos-notes-${roomId}`,
  receipts: `qos-receipts-${roomId}`,
  redemptions: `qos-redemptions-${roomId}`,
  knownCurrencies: `qos-known-currencies-${roomId}`,
  seriesTerms: `qos-series-terms-${roomId}`,
  acceptedTerms: `qos-accepted-terms-${roomId}`,
  lockedNotes: `qos-locked-notes-${roomId}`,
});

export function legacyNoteKeys(roomId: string): Record<keyof NoteLedgerState, string> {
  return LEGACY_KEYS(roomId);
}

function isObject(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === "object" && !Array.isArray(value);
}

function nonEmptyString(value: unknown): value is string {
  return typeof value === "string" && value.length > 0;
}

export function emptyNoteLedgerState(): NoteLedgerState {
  return {
    currencies: {},
    notes: {},
    receipts: {},
    redemptions: {},
    knownCurrencies: {},
    seriesTerms: {},
    acceptedTerms: {},
    lockedNotes: {},
  };
}

function isNote(raw: unknown): raw is LedgerNote {
  return isObject(raw) && nonEmptyString(raw.token) && nonEmptyString(raw.currency)
    && typeof raw.denomination === "number" && Number.isFinite(raw.denomination);
}

function isReceipt(raw: unknown): raw is LedgerReceipt {
  return isNote(raw) && isObject(raw) && typeof raw.issuer === "string";
}

function isRedemption(raw: unknown): raw is LedgerRedemption {
  return isNote(raw) && isObject(raw) && typeof raw.redeemer === "string" && typeof raw.at === "number";
}

function isKnownCurrency(raw: unknown): raw is LedgerKnownCurrency {
  return isObject(raw) && typeof raw.currency === "string" && nonEmptyString(raw.token) && typeof raw.issuer === "string";
}

function isSeriesTerms(raw: unknown): raw is LedgerSeriesTerms {
  return isObject(raw) && nonEmptyString(raw.seriesKey) && typeof raw.baseCurrency === "string"
    && typeof raw.termsHash === "string" && typeof raw.terms === "string" && typeof raw.issuer === "string";
}

function isAcceptedTerms(raw: unknown): raw is LedgerAcceptedTerms {
  return isObject(raw) && typeof raw.termsHash === "string" && typeof raw.at === "number";
}

function isLockedNote(raw: unknown): raw is LedgerLockedNote {
  return isNote(raw) && isObject(raw) && typeof raw.proposalId === "string" && typeof raw.lockedAt === "number";
}

export function isNoteLedgerState(raw: unknown): raw is NoteLedgerState {
  if (!isObject(raw)) return false;
  const collections: Array<[string, (v: unknown) => boolean]> = [
    ["currencies", (v) => typeof v === "string"],
    ["notes", isNote],
    ["receipts", isReceipt],
    ["redemptions", isRedemption],
    ["knownCurrencies", isKnownCurrency],
    ["seriesTerms", isSeriesTerms],
    ["acceptedTerms", isAcceptedTerms],
    ["lockedNotes", isLockedNote],
  ];
  for (const [key, check] of collections) {
    const collection = raw[key];
    if (!isObject(collection)) return false;
    for (const value of Object.values(collection)) if (!check(value)) return false;
  }
  return true;
}

export function noteLedgerRecordSpec(roomId: string, options: { key?: string; now?: () => number } = {}): RecordSpec<NoteLedgerState> {
  return {
    kind: NOTE_LEDGER_KIND,
    key: options.key ?? `qos-note-ledger-${roomId}`,
    version: NOTE_LEDGER_VERSION,
    atomicUnit: "notes ledger: issued currencies, held notes, receipts, redemptions, known currencies, series/accepted terms, locks for one room",
    migrations: {},
    validate: isNoteLedgerState,
    now: options.now,
  };
}

function quarantineLegacy(storage: StorageLike, key: string, raw: string, reason: string): void {
  try {
    storage.setItem(`${key}:quarantine`, JSON.stringify({ key, reason, raw }));
    storage.removeItem?.(key);
  } catch {
    // Preserve the original if the quarantine write fails.
  }
}

interface LegacyRead {
  state: NoteLedgerState;
  found: boolean;
  corruptKeys: string[];
}

function readLegacyLedger(storage: StorageLike, roomId: string): LegacyRead {
  const keys = LEGACY_KEYS(roomId);
  const state = emptyNoteLedgerState();
  const corruptKeys: string[] = [];
  let found = false;

  const readCollection = <T>(
    key: string,
    checkValue: (v: unknown) => v is T,
    assign: (entries: Record<string, T>) => void,
  ): void => {
    let raw: string | null;
    try { raw = storage.getItem(key); } catch { return; }
    if (raw === null) return;
    found = true;
    let parsed: unknown;
    try { parsed = JSON.parse(raw); } catch { quarantineLegacy(storage, key, raw, "invalid JSON"); corruptKeys.push(key); return; }
    if (!isObject(parsed)) { quarantineLegacy(storage, key, raw, "legacy value is not an object"); corruptKeys.push(key); return; }
    const out: Record<string, T> = {};
    for (const [k, v] of Object.entries(parsed)) {
      if (!checkValue(v)) {
        quarantineLegacy(storage, key, raw, `malformed entry ${k}`);
        corruptKeys.push(key);
        return;
      }
      out[k] = v;
    }
    assign(out);
  };

  readCollection<string>(keys.currencies, (v): v is string => typeof v === "string", (v) => { state.currencies = v; });
  readCollection<LedgerNote>(keys.notes, isNote, (v) => { state.notes = v; });
  readCollection<LedgerReceipt>(keys.receipts, isReceipt, (v) => { state.receipts = v; });
  readCollection<LedgerRedemption>(keys.redemptions, isRedemption, (v) => { state.redemptions = v; });
  readCollection<LedgerKnownCurrency>(keys.knownCurrencies, isKnownCurrency, (v) => { state.knownCurrencies = v; });
  readCollection<LedgerSeriesTerms>(keys.seriesTerms, isSeriesTerms, (v) => { state.seriesTerms = v; });
  readCollection<LedgerAcceptedTerms>(keys.acceptedTerms, isAcceptedTerms, (v) => { state.acceptedTerms = v; });
  readCollection<LedgerLockedNote>(keys.lockedNotes, isLockedNote, (v) => { state.lockedNotes = v; });
  return { state, found, corruptKeys };
}

/**
 * Locked notes left by a previous session are orphans: proposal state is
 * in-memory only. Release them back to the wallet so value is not lost.
 */
export function releaseOrphanLocks(state: NoteLedgerState): { state: NoteLedgerState; released: number } {
  const locked = Object.values(state.lockedNotes);
  if (locked.length === 0) return { state, released: 0 };
  const notes = { ...state.notes };
  for (const lock of locked) {
    notes[lock.token] = {
      token: lock.token,
      currency: lock.currency,
      denomination: lock.denomination,
      ...(lock.receivedFrom === undefined ? {} : { receivedFrom: lock.receivedFrom }),
    };
  }
  return { state: { ...state, notes, lockedNotes: {} }, released: locked.length };
}

export type NoteLedgerLoad =
  | { status: "ok"; state: NoteLedgerState; migratedFromLegacy?: boolean; quarantinedKeys?: string[]; releasedLocks: number }
  | { status: "empty"; state: NoteLedgerState; releasedLocks: 0 }
  | { status: "quarantined"; state: NoteLedgerState; reason: string; releasedLocks: 0 }
  | { status: "newer"; state: NoteLedgerState; reason: string; releasedLocks: 0 }
  | { status: "unavailable"; state: NoteLedgerState; reason: string; releasedLocks: 0 };

export function loadNoteLedger(storage: StorageLike, roomId: string, options: { now?: () => number } = {}): NoteLedgerLoad {
  const record = noteLedgerRecordSpec(roomId, { now: options.now });
  let loaded: LoadRecordResult<NoteLedgerState>;
  try {
    loaded = loadRecord(storage, record);
  } catch (error) {
    return { status: "unavailable", state: emptyNoteLedgerState(), reason: error instanceof Error ? error.message : String(error), releasedLocks: 0 };
  }

  if (loaded.status === "empty") {
    const legacy = readLegacyLedger(storage, roomId);
    if (!legacy.found) return { status: "empty", state: emptyNoteLedgerState(), releasedLocks: 0 };
    const released = releaseOrphanLocks(legacy.state);
    // Verify the migrated record can be read back before removing the source keys.
    let wrote = false;
    try {
      saveRecord(storage, record, released.state);
      wrote = true;
    } catch {
      // Keep legacy keys intact when the new record cannot be written.
    }
    if (wrote) {
      const check = loadRecord(storage, record);
      if (check.status === "ok") {
        for (const key of Object.values(LEGACY_KEYS(roomId))) {
          try { storage.removeItem?.(key); } catch { /* best effort */ }
        }
      } else {
        wrote = false;
      }
    }
    return {
      status: "ok",
      state: released.state,
      migratedFromLegacy: wrote,
      ...(legacy.corruptKeys.length > 0 ? { quarantinedKeys: legacy.corruptKeys } : {}),
      releasedLocks: released.released,
    };
  }

  if (loaded.status === "ok") {
    const released = releaseOrphanLocks(loaded.value);
    if (released.released > 0) {
      try { saveRecord(storage, record, released.state); } catch { /* next save retries */ }
    }
    return { status: "ok", state: released.state, releasedLocks: released.released };
  }

  if (loaded.status === "quarantined") {
    return { status: "quarantined", state: emptyNoteLedgerState(), reason: loaded.reason, releasedLocks: 0 };
  }
  if (loaded.status === "newer") {
    return { status: "newer", state: emptyNoteLedgerState(), reason: loaded.reason, releasedLocks: 0 };
  }
  return { status: "unavailable", state: emptyNoteLedgerState(), reason: loaded.reason, releasedLocks: 0 };
}

export function saveNoteLedger(storage: StorageLike, roomId: string, state: NoteLedgerState, options: { now?: () => number } = {}): void {
  saveRecord(storage, noteLedgerRecordSpec(roomId, { now: options.now }), state);
}
