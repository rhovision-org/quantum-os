// scope.ts — explicit state scopes (L-SCOPE, P-EPOCH).
//
// State is named by a scope handle, never by an ambient "current room"
// binding. A RoomRef carries an incarnation that changes when the room is
// replaced or the identity is reset, so work started for an older incarnation
// cannot commit into a newer one.

export interface RoomRef {
  /** Stable room id (capability token or hash). */
  readonly id: string;
  /** Increments whenever this room id gets a fresh runtime for a new identity. */
  readonly incarnation: number;
}

export interface ViewRef {
  readonly tabId: string;
  readonly room: RoomRef;
}

export function sameRoomRef(a: RoomRef | null | undefined, b: RoomRef | null | undefined): boolean {
  return !!a && !!b && a.id === b.id && a.incarnation === b.incarnation;
}

export function sameViewRef(a: ViewRef | null | undefined, b: ViewRef | null | undefined): boolean {
  return !!a && !!b && a.tabId === b.tabId && sameRoomRef(a.room, b.room);
}

/**
 * Registry of live room scopes. `ensure` returns the existing ref for an id;
 * `replace` (identity reset or room replacement) mints a new incarnation;
 * `resetAll` invalidates every outstanding ref.
 */
export class RoomRegistry {
  private nextIncarnation = 1;
  private readonly open = new Map<string, RoomRef>();

  ensure(id: string): RoomRef {
    if (!id) throw new Error("RoomScope: room id must be non-empty");
    const existing = this.open.get(id);
    if (existing) return existing;
    const ref: RoomRef = { id, incarnation: this.nextIncarnation++ };
    this.open.set(id, ref);
    return ref;
  }

  replace(id: string): RoomRef {
    if (!id) throw new Error("RoomScope: room id must be non-empty");
    const ref: RoomRef = { id, incarnation: this.nextIncarnation++ };
    this.open.set(id, ref);
    return ref;
  }

  close(id: string): void {
    this.open.delete(id);
  }

  resetAll(): void {
    this.nextIncarnation++;
    this.open.clear();
  }

  isCurrent(ref: RoomRef): boolean {
    const current = this.open.get(ref.id);
    return !!current && current.incarnation === ref.incarnation;
  }

  get(id: string): RoomRef | undefined {
    return this.open.get(id);
  }
}
