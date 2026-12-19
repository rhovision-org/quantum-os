// ui/surface.ts — declared UI surfaces, one snapshot per render, painter host.
//
// Each surface registers a projection and a painter. The host captures one
// snapshot per render call and passes the projected model to the painter.
// Tests can register recording painters to assert what repainted, in what
// order, and against which snapshot.

import type { Projection } from "./projection.js";

export interface SurfaceDefinition<Snapshot, View, Model> extends Projection<Snapshot, View, Model> {
  /** DOM selector or logical target the painter writes into. */
  target: string;
  paint(model: Model): void;
}

export interface RenderRecord {
  surfaceId: string;
  snapshot: unknown;
  view: unknown;
}

export class SurfaceHost<Snapshot, View> {
  private readonly surfaces = new Map<string, SurfaceDefinition<Snapshot, View, unknown>>();
  private readonly records: RenderRecord[] = [];

  register<Model>(surface: SurfaceDefinition<Snapshot, View, Model>): void {
    if (!surface.id) throw new Error("surface id must be non-empty");
    if (this.surfaces.has(surface.id)) throw new Error(`surface ${surface.id} already registered`);
    this.surfaces.set(surface.id, surface as unknown as SurfaceDefinition<Snapshot, View, unknown>);
  }

  has(id: string): boolean { return this.surfaces.has(id); }
  ids(): string[] { return [...this.surfaces.keys()]; }

  /**
   * Render one or more surfaces from a single captured snapshot. The snapshot
   * is read once by the caller (or via `snapshotSource`) and passed to every
   * projector, so a render cannot mix fields from different moments.
   */
  render(ids: readonly string[], snapshot: Snapshot, view: View): void {
    for (const id of ids) {
      const surface = this.surfaces.get(id);
      if (!surface) throw new Error(`surface ${id} is not registered`);
      const model = surface.project(snapshot, view);
      surface.paint(model);
      this.records.push({ surfaceId: id, snapshot, view });
    }
  }

  renderFrom(ids: readonly string[], snapshotSource: () => Snapshot, view: View): void {
    const snapshot = snapshotSource();
    this.render(ids, snapshot, view);
  }

  renderAll(snapshot: Snapshot, view: View): void {
    this.render([...this.surfaces.keys()], snapshot, view);
  }

  painted(): RenderRecord[] { return [...this.records]; }
  clearPaintLog(): void { this.records.length = 0; }
}
