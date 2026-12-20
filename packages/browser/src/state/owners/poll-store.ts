// owners/poll-store.ts — the single owner of poll state for one room.
//
// Wraps the pure poll domain in a kernel Cell with synchronous persistence to
// one versioned record (`qos-polls-<roomId>`) and emits declared effects to
// the integration layer. App code reads through this owner and submits events;
// it never writes a second poll map.

import { Cell, type Commit, type DispatchOptions, type IdSource } from "../kernel.js";
import type { EffectRequest } from "../effects.js";
import {
  loadRecord, saveRecord, type LoadRecordResult, type RecordSpec, type StorageLike,
} from "../persist/records.js";
import {
  decidePoll, emptyPollState, pollRecordSpec,
  type PollDomainState, type PollEvent,
} from "../domains/polls.js";
import type { Poll } from "../../polls.js";

export interface PollStoreOptions {
  roomId: string;
  storage: StorageLike;
  onEffects?: (effects: readonly EffectRequest[], commit: Commit<PollDomainState>, event: PollEvent) => void;
  idSource?: IdSource;
  now?: () => number;
  /** Override storage key (tests / migrations). */
  key?: string;
}

export type PollStoreLoadStatus = "ok" | "empty" | "quarantined" | "newer" | "unavailable";

export class PollStore {
  readonly roomId: string;
  private readonly record: RecordSpec<PollDomainState>;
  private readonly cell: Cell<PollDomainState, PollEvent>;
  private currentEvent: PollEvent | undefined;
  readonly loadStatus: PollStoreLoadStatus;
  readonly loadReason: string | undefined;
  readonly migratedFrom: number | undefined;
  private readonly canWrite: boolean;
  private readonly readOnlyReason: string | undefined;

  constructor(private readonly options: PollStoreOptions) {
    this.roomId = options.roomId;
    this.record = pollRecordSpec(options.roomId, { key: options.key, now: options.now });

    let loaded: LoadRecordResult<PollDomainState>;
    try {
      loaded = loadRecord(options.storage, this.record);
    } catch (error) {
      loaded = { status: "unavailable", reason: error instanceof Error ? error.message : String(error) };
    }

    let initial = emptyPollState();
    let canWrite = true;
    let readOnlyReason: string | undefined;
    let loadStatus: PollStoreLoadStatus;
    let loadReason: string | undefined;
    let migratedFrom: number | undefined;
    switch (loaded.status) {
      case "ok":
        initial = loaded.value;
        loadStatus = "ok";
        migratedFrom = loaded.migratedFrom;
        break;
      case "empty":
        loadStatus = "empty";
        break;
      case "quarantined":
        loadStatus = "quarantined";
        loadReason = loaded.reason;
        // Corrupt data was quarantined; a fresh record may be written.
        break;
      case "newer":
        loadStatus = "newer";
        loadReason = loaded.reason;
        canWrite = false;
        readOnlyReason = loaded.reason;
        break;
      case "unavailable":
        loadStatus = "unavailable";
        loadReason = loaded.reason;
        canWrite = false;
        readOnlyReason = loaded.reason;
        break;
    }
    this.loadStatus = loadStatus;
    this.loadReason = loadReason;
    this.migratedFrom = migratedFrom;
    this.canWrite = canWrite;
    this.readOnlyReason = readOnlyReason;

    this.cell = new Cell<PollDomainState, PollEvent>({
      initial,
      decide: decidePoll,
      idSource: options.idSource,
      persist: (state) => {
        if (!this.canWrite) {
          throw new Error(this.readOnlyReason ?? "poll store is read-only");
        }
        saveRecord(options.storage, this.record, state);
      },
      effects: (effects, commit) => {
        if (!options.onEffects || !this.currentEvent) return;
        options.onEffects(effects, commit, this.currentEvent);
      },
    });
  }

  get state(): PollDomainState { return this.cell.state; }
  get version(): number { return this.cell.version; }
  get writable(): boolean { return this.canWrite; }

  get(pollId: string): Poll | undefined {
    return Object.hasOwn(this.cell.state.polls, pollId) ? this.cell.state.polls[pollId] : undefined;
  }

  has(pollId: string): boolean {
    return Object.hasOwn(this.cell.state.polls, pollId);
  }

  get size(): number {
    return Object.keys(this.cell.state.polls).length;
  }

  values(): Poll[] {
    return Object.values(this.cell.state.polls);
  }

  entries(): Array<[string, Poll]> {
    return Object.entries(this.cell.state.polls);
  }

  pendingOptionsFor(pollId: string) {
    return this.cell.state.pendingOptions[pollId] ?? [];
  }

  pendingBallotsFor(pollId: string) {
    return this.cell.state.pendingBallots[pollId] ?? [];
  }

  dispatch(event: PollEvent, opts?: DispatchOptions): Commit<PollDomainState> {
    this.currentEvent = event;
    try {
      return this.cell.dispatch(event, opts);
    } finally {
      this.currentEvent = undefined;
    }
  }

  subscribe(listener: (commit: Commit<PollDomainState>) => void): () => void {
    return this.cell.subscribe(listener);
  }
}
