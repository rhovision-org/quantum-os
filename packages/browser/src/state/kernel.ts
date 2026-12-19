// kernel.ts — pure decisions, serialized commits, events are transitions.
//
// A cell owns one state value. `dispatch` runs the cell's pure decider over the
// current value, persists the next value (if the cell has a persist port)
// before making it visible, then emits the effects the decision asked for.
// Persistence failure rejects the whole transition: state stays at the prior
// value and no effect runs. The same event id is applied at most once while it
// remains in the cell's bounded seen window; duplicates are reported, not
// re-applied.

import { materializeEffects, type EffectIntent, type EffectRequest } from "./effects.js";

export interface Decision<S, EI extends EffectIntent = EffectIntent> {
  state: S;
  changed: boolean;
  effects?: EI[];
  /** Why a rejected/no-op transition did nothing. */
  reason?: string;
  /** Optional domain result metadata passed through to the commit. */
  outcome?: unknown;
}

export type Decider<S, Ev, EI extends EffectIntent = EffectIntent, Env = undefined> =
  (state: S, event: Ev, env: Env) => Decision<S, EI>;

export interface Commit<S, EI extends EffectIntent = EffectIntent> {
  eventId: string;
  changed: boolean;
  duplicate: boolean;
  state: S;
  previousVersion: number;
  version: number;
  effects: EffectRequest[];
  reason?: string;
  outcome?: unknown;
}

export interface IdSource {
  next(): string;
}

export function counterIdSource(prefix = "evt"): IdSource {
  let n = 0;
  return { next: () => `${prefix}-${++n}` };
}

export interface CellOptions<S, Ev, EI extends EffectIntent = EffectIntent, Env = undefined> {
  initial: S;
  decide: Decider<S, Ev, EI, Env>;
  env?: Env;
  idSource?: IdSource;
  /**
   * Commit-time persistence. Called synchronously after the decision and
   * before the new state becomes visible. Throwing rejects the transition.
   */
  persist?: (state: S, meta: { eventId: string; version: number }) => void;
  /** Receives materialized effects after the commit is visible. */
  effects?: (effects: readonly EffectRequest[], commit: Commit<S, EI>) => void;
  /** Bounded duplicate-id window (FIFO eviction). */
  seenCapacity?: number;
}

export type DispatchOptions = { id?: string };

const DEFAULT_SEEN_CAPACITY = 4096;

export class Cell<S, Ev, EI extends EffectIntent = EffectIntent, Env = undefined> {
  private current: S;
  private env: Env;
  private _version = 0;
  private readonly seen = new Set<string>();
  private readonly seenOrder: string[] = [];
  private readonly seenCapacity: number;
  private readonly listeners = new Set<(commit: Commit<S, EI>) => void>();
  private readonly idSource: IdSource;

  constructor(private readonly options: CellOptions<S, Ev, EI, Env>) {
    this.current = options.initial;
    this.env = options.env as Env;
    this.idSource = options.idSource ?? counterIdSource();
    this.seenCapacity = Math.max(1, options.seenCapacity ?? DEFAULT_SEEN_CAPACITY);
  }

  get state(): S { return this.current; }
  get version(): number { return this._version; }

  /** Explicit snapshot read for projections. */
  snapshot(): S { return this.current; }

  setEnv(env: Env): void { this.env = env; }

  subscribe(listener: (commit: Commit<S, EI>) => void): () => void {
    this.listeners.add(listener);
    return () => { this.listeners.delete(listener); };
  }

  private unchanged(eventId: string, reason: string | undefined, duplicate: boolean): Commit<S, EI> {
    return {
      eventId,
      changed: false,
      duplicate,
      state: this.current,
      previousVersion: this._version,
      version: this._version,
      effects: [],
      ...(reason === undefined ? {} : { reason }),
    };
  }

  dispatch(event: Ev, opts: DispatchOptions = {}): Commit<S, EI> {
    const eventId = opts.id
      ?? (typeof (event as { eventId?: unknown })?.eventId === "string" ? (event as { eventId: string }).eventId : undefined)
      ?? this.idSource.next();

    if (this.seen.has(eventId)) return this.unchanged(eventId, undefined, true);

    let decision: Decision<S, EI>;
    try {
      decision = this.options.decide(this.current, event, this.env);
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      return this.unchanged(eventId, `decider-error: ${message}`, false);
    }

    if (!decision.changed) return this.unchanged(eventId, decision.reason, false);

    const previousVersion = this._version;
    const version = previousVersion + 1;
    try {
      this.options.persist?.(decision.state, { eventId, version });
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      return this.unchanged(eventId, `persist-failed: ${message}`, false);
    }

    this.current = decision.state;
    this._version = version;
    this.remember(eventId);

    const effects = materializeEffects(eventId, decision.effects ?? []);
    const commit: Commit<S, EI> = {
      eventId,
      changed: true,
      duplicate: false,
      state: decision.state,
      previousVersion,
      version,
      effects,
      ...(decision.outcome === undefined ? {} : { outcome: decision.outcome }),
    };

    for (const listener of this.listeners) {
      try { listener(commit); } catch { /* observer failure cannot undo the commit */ }
    }
    if (this.options.effects) {
      try { this.options.effects(effects, commit); } catch { /* effect failure is reported by its port */ }
    }
    return commit;
  }

  private remember(eventId: string): void {
    if (this.seen.has(eventId)) return;
    this.seen.add(eventId);
    this.seenOrder.push(eventId);
    while (this.seenOrder.length > this.seenCapacity) {
      const oldest = this.seenOrder.shift();
      if (oldest !== undefined) this.seen.delete(oldest);
    }
  }
}

/**
 * A room-scoped collection of cells. Dispatch is synchronous and therefore
 * serialized per room; cells have independent versions so an unrelated cell's
 * change does not invalidate a job working against another cell.
 */
export class RoomRuntime {
  private readonly cells = new Map<string, Cell<unknown, unknown, EffectIntent, unknown>>();
  readonly snapshotVersion = new Map<string, number>();

  constructor(readonly ref: import("./scope.js").RoomRef) {}

  register<S, Ev, EI extends EffectIntent = EffectIntent, Env = undefined>(
    name: string,
    cell: Cell<S, Ev, EI, Env>,
  ): Cell<S, Ev, EI, Env> {
    if (this.cells.has(name)) throw new Error(`RoomRuntime: cell ${name} already registered`);
    this.cells.set(name, cell as unknown as Cell<unknown, unknown, EffectIntent, unknown>);
    return cell;
  }

  cell<S, EI extends EffectIntent = EffectIntent>(name: string): Cell<S, unknown, EI, unknown> {
    const found = this.cells.get(name);
    if (!found) throw new Error(`RoomRuntime: unknown cell ${name}`);
    return found as unknown as Cell<S, unknown, EI, unknown>;
  }

  cellVersion(name: string): number {
    return this.cell(name).version;
  }

  /** One consistent snapshot of every cell at the moment of the call. */
  snapshot(): Record<string, unknown> {
    const out: Record<string, unknown> = {};
    for (const [name, cell] of this.cells) out[name] = cell.snapshot();
    this.snapshotVersion.clear();
    for (const [name, cell] of this.cells) this.snapshotVersion.set(name, cell.version);
    return out;
  }
}
