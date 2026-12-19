// effects.ts — declared effects requested after a transition commits (L-EFFECT).
//
// A decision returns effect intents; the kernel materializes each intent with a
// stable id derived from the commit's event id, so a replay of the same event
// cannot run the same effect twice under a different name. Effects are declared
// requests: persistence, broadcast, job start, and repaint are performed by
// ports the composition root wires in.

export interface EffectIntent<K extends string = string, P = unknown> {
  kind: K;
  payload?: P;
}

export interface EffectRequest<K extends string = string, P = unknown> {
  /** Stable identity: `<eventId>#<index>`. */
  id: string;
  kind: K;
  payload?: P;
}

export function materializeEffects(
  eventId: string,
  intents: readonly EffectIntent[],
): EffectRequest[] {
  return intents.map((intent, index) => ({
    id: `${eventId}#${index}`,
    kind: intent.kind,
    ...(intent.payload === undefined ? {} : { payload: intent.payload }),
  }));
}

export type EffectPort<K extends string = string, P = unknown> = (
  effects: readonly EffectRequest<K, P>[],
) => void;
