// domains/settings.ts — pure view-transition decisions for the Settings modal.
//
// The Settings panel's ephemeral state (open, one-time chooser, dismissed room
// suggestion, save status/error) is declared here as a value with explicit
// reset/preserve rules and pure transitions (U-LOCAL, L-PURE). The DOM
// controller in settings.ts paints from a projection of this state and commits
// preference changes through the settings owner; it holds no undeclared modal
// state of its own.

export interface SettingsViewState {
  readonly open: boolean;
  readonly chooser: boolean;
  readonly chosen: boolean;
  readonly dismissedSuggestion: boolean;
  readonly saving: boolean;
  readonly saveError: string | null;
  /** Stable key of the control that had focus before a repaint. */
  readonly focusKey: string | null;
}

export const EMPTY_SETTINGS_VIEW: SettingsViewState = {
  open: false,
  chooser: false,
  chosen: false,
  dismissedSuggestion: false,
  saving: false,
  saveError: null,
  focusKey: null,
};

export type SettingsViewEvent =
  | { type: "open"; chooser?: boolean }
  | { type: "close" }
  | { type: "tier-selected" }
  | { type: "suggestion-dismissed" }
  | { type: "save-start" }
  | { type: "save-succeeded" }
  | { type: "save-failed"; error: string }
  | { type: "focus"; key: string | null };

/**
 * Decide the next modal view state. Opening resets the per-open fields
 * (chooser/chosen/dismissed/error); closing clears open/chooser and transient
 * save status while preserving nothing that could leak into the next open.
 */
export function decideSettingsView(state: SettingsViewState, event: SettingsViewEvent): SettingsViewState {
  switch (event.type) {
    case "open":
      return {
        ...EMPTY_SETTINGS_VIEW,
        open: true,
        chooser: event.chooser === true,
        focusKey: state.focusKey,
      };
    case "close":
      return {
        ...state,
        open: false,
        chooser: false,
        saving: false,
        saveError: null,
      };
    case "tier-selected":
      return state.open && state.chooser ? { ...state, chosen: true } : state;
    case "suggestion-dismissed":
      return state.dismissedSuggestion ? state : { ...state, dismissedSuggestion: true };
    case "save-start":
      if (state.saving) return state;
      return { ...state, saving: true, saveError: null };
    case "save-succeeded":
      return { ...state, saving: false, saveError: null };
    case "save-failed":
      return { ...state, saving: false, saveError: event.error };
    case "focus":
      return state.focusKey === event.key ? state : { ...state, focusKey: event.key };
  }
}

/** True when a failed save should be shown to the user while the panel is open. */
export function settingsSaveFailed(state: SettingsViewState): boolean {
  return state.open && !state.saving && state.saveError !== null;
}
