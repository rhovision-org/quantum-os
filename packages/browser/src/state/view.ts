// view.ts — declared per-tab / per-room local view state (U-LOCAL, U-COMPOSE,
// U-ROUTE).
//
// Ephemeral fields belong to a view instance with explicit reset and preserve
// rules. Repainting preserves input composition and focus; only an explicit
// action (commit, cancel, navigation to another room) clears a draft.

export interface ViewState {
  readonly tabId: string;
  readonly roomId: string;
  /** Active conversation/selection within this room. */
  selection: string | null;
  /** Half-typed composer input and its history cursor. */
  composerDraft: string;
  composerHistory: string[];
  composerHistoryIndex: number;
  /** Per-surface form drafts (e.g. decide-card drafts, poll add-option). */
  drafts: Record<string, string>;
  /** Focused input key inside the current surface, if any. */
  focus: string | null;
  /** Open dialog/panel id. */
  panel: string | null;
  /** Command palette query. */
  paletteQuery: string;
  /** Focused governance group. */
  focusedGroup: string | null;
}

export type ViewPatch = Partial<Pick<ViewState,
  "selection" | "composerDraft" | "composerHistoryIndex" | "drafts" | "focus" | "panel" | "paletteQuery" | "focusedGroup"
>>;

export function createViewState(tabId: string, roomId: string): ViewState {
  return {
    tabId,
    roomId,
    selection: null,
    composerDraft: "",
    composerHistory: [],
    composerHistoryIndex: -1,
    drafts: {},
    focus: null,
    panel: null,
    paletteQuery: "",
    focusedGroup: null,
  };
}

export function updateView(view: ViewState, patch: ViewPatch): ViewState {
  return { ...view, ...patch };
}

/** Preserve composer/draft/focus fields across an unrelated state update. */
export function preserveLocal(view: ViewState, next: Partial<ViewState>): ViewState {
  return {
    ...view,
    ...next,
    tabId: view.tabId,
    roomId: view.roomId,
    composerDraft: view.composerDraft,
    composerHistory: view.composerHistory,
    composerHistoryIndex: view.composerHistoryIndex,
    drafts: view.drafts,
    focus: view.focus,
  };
}

/** Explicit commit consumes a draft. */
export function commitDraft(view: ViewState, key: string, committedText: string): ViewState {
  const drafts = { ...view.drafts };
  delete drafts[key];
  return {
    ...view,
    drafts,
    composerHistory: committedText.length > 0 ? [...view.composerHistory, committedText] : view.composerHistory,
    composerDraft: view.composerDraft === committedText ? "" : view.composerDraft,
  };
}

/** Navigation clears per-room local cells (drafts focus/panel) by contract. */
export function resetForRoom(view: ViewState, tabId: string, roomId: string): ViewState {
  return createViewState(tabId, roomId);
}
