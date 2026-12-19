// ui/projection.ts — views are pure projections of one snapshot (L-PROJECT,
// U-SNAPSHOT).
//
// A projector takes a snapshot value and view parameters and returns a plain
// view model. It never writes state, storage, or the DOM; the painter consumes
// the model after projection.

export type Projector<Snapshot, View, Model> = (snapshot: Snapshot, view: View) => Model;

export interface Projection<Snapshot, View, Model> {
  readonly id: string;
  project: Projector<Snapshot, View, Model>;
}

export function defineProjection<Snapshot, View, Model>(
  id: string,
  project: Projector<Snapshot, View, Model>,
): Projection<Snapshot, View, Model> {
  if (!id) throw new Error("projection id must be non-empty");
  return { id, project };
}

/** Capture the current value once for a render; fields must come from this snapshot. */
export function capture<Snapshot>(source: () => Snapshot): Snapshot {
  return source();
}
