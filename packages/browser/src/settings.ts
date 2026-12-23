// settings.ts — the one place to change Experience, feature packs and identity.
//
// The header used to carry a three-way "geek level" switch. It now carries a
// Settings button; this panel is where the three experiences, the Advanced
// packs, the command escape hatch, a room's suggested experience and identity
// save/restore live. It is presentation only: nothing here grants a capability.
//
// Accessibility: a modal dialog with Esc/backdrop close, focus moved in and
// restored, real radios and checkboxes. The overlay sits above the sidebar
// (z-index 100) and a full-screen call (300).
//
// State: modal view transitions come from state/domains/settings.ts, the
// preference owner commits changes, and every render captures one snapshot and
// paints the pure projectSettingsModel() projection (U-LOCAL, U-SNAPSHOT,
// L-PROJECT). Save is an explicit commit/retry whose failure is renderable.

import { PACKS, TIERS, tierLabel, withPack, withShowAllCommands, withTier,
         type ExperienceState, type Tier } from "./tiers.js";
import { APPEARANCE_STYLES, COLOR_SCHEMES, schemeLabel, styleLabel,
         withFollow, withScheme, withStyle,
         type AppearanceState, type AppearanceStyle, type ColorScheme } from "./appearance.js";
import {
  decideSettingsView, EMPTY_SETTINGS_VIEW,
  type SettingsViewState,
} from "./state/domains/settings.js";
import type { SettingsCommitResult } from "./state/owners/settings-preferences.js";
import {
  projectSettingsModel,
  type SettingsSnapshot, type SettingsSurface,
} from "./ui/surfaces.js";

export interface SettingsHostSnapshot {
  experience: ExperienceState;
  appearance: AppearanceState;
  roomSuggestion?: Tier | null;
  roomName?: string | null;
  version?: string;
  loadError?: string | null;
}

export interface SettingsHost {
  button: HTMLElement | null;
  experience(): ExperienceState;
  /** Apply a new Experience state; persistence result may be synchronous or a promise. */
  onChange(exp: ExperienceState): SettingsCommitResult | Promise<SettingsCommitResult | void> | void;
  /** Current appearance (style × scheme). */
  appearance(): AppearanceState;
  /** Apply a new appearance state; persistence result may be synchronous or a promise. */
  onAppearanceChange(a: AppearanceState): SettingsCommitResult | Promise<SettingsCommitResult | void> | void;
  /** Capture everything one render needs in one read. */
  snapshot?(): SettingsHostSnapshot;
  /** Explicitly commit/retry the current preferences; rejects as {ok:false,error}. */
  commit?(): Promise<SettingsCommitResult>;
  /** Run a command line as if typed (used by the identity buttons). */
  run(text: string): void;
  /** The tier this room's invite link suggested, if any. */
  roomSuggestion?(): Tier | null;
  /** The active room's display name, for the suggestion line. */
  roomName?(): string;
  /** App version/build for the footer. */
  version?(): string;
}

export interface SettingsHandle {
  open(opts?: { chooser?: boolean }): void;
  close(): void;
  /** Re-render if the panel is open (called after an experience change). */
  refresh(): void;
}

const TIER_COPY: Record<Tier, string> = {
  simple: "Just the room: people, chat, files, calls, polls, estimates, decisions, and the assistant when one is here.",
  advanced: "The room plus tools you can turn on: notes, groups, custom commands, AI agents, library detail, room tabs.",
  expert: "Everything, including the substrate: capabilities, signaling, QLF, chain and diagnostics.",
};

const STYLE_COPY: Record<AppearanceStyle, string> = {
  consumer: "Friendly, rounded, more space",
  standard: "The current monospace room",
  ide: "Dense, square, code-like",
};

const SCHEME_COPY: Record<ColorScheme, string> = {
  light: "White and pale surfaces, dark text",
  neutral: "Dim gray, light text",
  dark: "Slate and mint",
};

const DOCS_URL = "https://github.com/rhovision-org/quantum-os/blob/main/docs/experience-tiers.md";

function errorText(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function isPromiseLike<T>(value: unknown): value is Promise<T> {
  return !!value && typeof (value as { then?: unknown }).then === "function";
}

export function mountSettings(host: SettingsHost): SettingsHandle {
  let overlay: HTMLElement | null = null;
  let card: HTMLElement | null = null;
  let view: SettingsViewState = EMPTY_SETTINGS_VIEW;
  let keyHandler: ((e: KeyboardEvent) => void) | null = null;

  const make = (tag: string, cls?: string, text?: string): HTMLElement => {
    const el = document.createElement(tag);
    if (cls) el.className = cls;
    if (text !== undefined) el.textContent = text;
    return el;
  };

  const section = (title: string): HTMLElement => {
    const s = make("div", "settings-section");
    s.appendChild(make("h3", undefined, title));
    return s;
  };

  function captureSnapshot(): SettingsHostSnapshot {
    if (host.snapshot) return host.snapshot();
    return {
      experience: host.experience(),
      appearance: host.appearance(),
      roomSuggestion: host.roomSuggestion?.() ?? null,
      roomName: host.roomName?.() ?? null,
      version: host.version?.() ?? "",
    };
  }

  function toSurfaceSnapshot(data: SettingsHostSnapshot): SettingsSnapshot {
    const packs: Record<string, boolean> = {};
    for (const pack of PACKS) {
      packs[pack.id] = data.experience.tier === "expert" || data.experience.packs.has(pack.id);
    }
    return {
      tier: data.experience.tier,
      style: data.appearance.style,
      scheme: data.appearance.scheme,
      follows: data.appearance.follows,
      packs,
      showAllCommands: data.experience.showAllCommands,
      roomSuggestion: data.roomSuggestion ?? null,
      roomName: data.roomName ?? null,
      version: data.version ?? "",
    };
  }

  function renderExperience(parent: HTMLElement, model: SettingsSurface): void {
    const s = section(model.chooser ? "Choose your experience" : "Experience");
    if (model.chooser) {
      s.appendChild(make("p", undefined,
        "This browser has been used before. Pick how much of the room you want on screen — "
        + "you can change it here at any time. Commands still work when typed."));
    }
    const field = make("div");
    field.setAttribute("role", "radiogroup");
    field.setAttribute("aria-label", "Experience");
    for (const tier of TIERS) {
      const on = tier === model.tier;
      const row = make("label", "settings-radio" + (on ? " on" : ""));
      const input = document.createElement("input");
      input.type = "radio";
      input.name = "qos-experience";
      input.value = tier;
      input.checked = on;
      input.dataset.focusKey = `tier-${tier}`;
      input.addEventListener("change", () => {
        if (!input.checked) return;
        if (view.chooser) view = decideSettingsView(view, { type: "tier-selected" });
        const result = host.onChange(withTier(host.experience(), tier));
        if (view.chooser) { close(); return; }
        if (view.open) render();
        trackCommit(result);
      });
      const text = make("span");
      text.appendChild(make("span", "t", tierLabel(tier)));
      text.appendChild(document.createElement("br"));
      text.appendChild(make("span", "d", TIER_COPY[tier]));
      row.appendChild(input);
      row.appendChild(text);
      field.appendChild(row);
    }
    s.appendChild(field);
    parent.appendChild(s);
  }

  function renderPacks(parent: HTMLElement, model: SettingsSurface): void {
    if (model.tier === "simple") {
      const s = section("More features");
      s.appendChild(make("p", undefined,
        "Advanced adds notes, governance, automation and AI agents; Expert shows everything, "
        + "including the chain and the kernel. Choose Advanced or Expert above."));
      parent.appendChild(s);
      return;
    }
    const s = section("Features");
    s.appendChild(make("p", undefined,
      model.tier === "expert"
        ? "Expert has every feature on."
        : "Turn on only what you need. Inbound notes and groups always reach you; a pack changes the tools, not delivery."));
    const field = make("div");
    field.setAttribute("role", "group");
    field.setAttribute("aria-label", "Features");
    const byId = new Map(model.packs.map((p) => [p.id, p.enabled]));
    for (const pack of PACKS) {
      const on = model.tier === "expert" || byId.get(pack.id) === true;
      const row = make("label", "settings-pack" + (on ? " on" : ""));
      const input = document.createElement("input");
      input.type = "checkbox";
      input.checked = on;
      input.disabled = model.tier === "expert";
      input.dataset.focusKey = `pack-${pack.id}`;
      input.addEventListener("change", () => {
        const result = host.onChange(withPack(host.experience(), pack.id, input.checked));
        if (view.open) render();
        trackCommit(result);
      });
      const text = make("span");
      text.appendChild(make("span", "t", pack.label));
      text.appendChild(document.createElement("br"));
      text.appendChild(make("span", "d", pack.blurb));
      row.appendChild(input);
      row.appendChild(text);
      field.appendChild(row);
    }
    s.appendChild(field);
    parent.appendChild(s);
  }

  function renderCommands(parent: HTMLElement, model: SettingsSurface): void {
    const s = section("Commands");
    const row = make("label", "settings-pack" + (model.showAllCommands ? " on" : ""));
    const input = document.createElement("input");
    input.type = "checkbox";
    input.checked = model.showAllCommands;
    input.dataset.focusKey = "show-all";
    input.addEventListener("change", () => {
      const result = host.onChange(withShowAllCommands(host.experience(), input.checked));
      if (view.open) render();
      trackCommit(result);
    });
    const text = make("span");
    text.appendChild(make("span", "t", "Show all commands"));
    text.appendChild(document.createElement("br"));
    text.appendChild(make("span", "d",
      "Lists every command in autocomplete and /help. /help --all always works; typed commands always run."));
    row.appendChild(input);
    row.appendChild(text);
    s.appendChild(row);
    parent.appendChild(s);
  }

  function renderRoom(parent: HTMLElement, model: SettingsSurface): void {
    const suggestion = model.roomSuggestion;
    if (!suggestion || view.dismissedSuggestion || suggestion === model.tier) return;
    const s = section("This room");
    const row = make("div", "settings-row");
    row.appendChild(make("span", "settings-chip",
      `This room suggests ${tierLabel(suggestion)}`));
    const use = make("button", "settings-btn-sm", "Use it");
    use.dataset.focusKey = "room-use";
    use.addEventListener("click", () => {
      const result = host.onChange(withTier(host.experience(), suggestion));
      if (view.open) render();
      trackCommit(result);
    });
    const keep = make("button", "settings-btn-sm", "Keep mine");
    keep.dataset.focusKey = "room-keep";
    keep.addEventListener("click", () => {
      view = decideSettingsView(view, { type: "suggestion-dismissed" });
      render();
    });
    row.appendChild(use);
    row.appendChild(keep);
    s.appendChild(row);
    if (model.roomName) s.appendChild(make("p", undefined, `Room: ${model.roomName}`));
    parent.appendChild(s);
  }

  function renderAccount(parent: HTMLElement): void {
    const s = section("Your account");
    s.classList.add("settings-account");
    s.appendChild(make("p", undefined,
      "Your name is the label peers see. Saving your identity makes it portable; restoring brings it back."));
    const row = make("div", "settings-row");
    const save = make("button", "settings-btn-sm", "Save this identity");
    save.dataset.focusKey = "account-save";
    save.addEventListener("click", () => { close(); host.run("/password"); });
    const restore = make("button", "settings-btn-sm", "Restore identity");
    restore.dataset.focusKey = "account-restore";
    restore.addEventListener("click", () => { close(); host.run("/login"); });
    const help = make("button", "settings-btn-sm", "What can I type?");
    help.dataset.focusKey = "account-help";
    help.addEventListener("click", () => { close(); host.run("/help"); });
    row.appendChild(save);
    row.appendChild(restore);
    row.appendChild(help);
    s.appendChild(row);
    parent.appendChild(s);
  }

  function renderAppearance(parent: HTMLElement, model: SettingsSurface): void {
    const s = section("Appearance");
    s.appendChild(make("p", "appearance-lead",
      "How the room looks. Nothing here changes what you can do."));

    // Follow: the style is derived from Experience until the user picks one.
    const followRow = make("label", "settings-pack" + (model.follows ? " on" : ""));
    const follow = document.createElement("input");
    follow.type = "checkbox";
    follow.checked = model.follows;
    follow.dataset.focusKey = "appearance-follow";
    follow.addEventListener("change", () => {
      const result = host.onAppearanceChange(withFollow(host.appearance(), follow.checked, host.experience().tier));
      if (view.open) render();
      trackCommit(result);
    });
    const followText = make("span");
    followText.appendChild(make("span", "t", "Follow my Experience"));
    followText.appendChild(document.createElement("br"));
    followText.appendChild(make("span", "d",
      "Simple looks Consumer, Advanced Standard, Expert IDE. Choosing a style turns this off."));
    followRow.appendChild(follow);
    followRow.appendChild(followText);
    s.appendChild(followRow);

    s.appendChild(make("div", "appearance-label", "Style"));
    const styles = make("div", "appearance-grid");
    for (const style of APPEARANCE_STYLES) {
      const on = style === model.effectiveStyle;
      const row = make("label", "appearance-card" + (on ? " on" : ""));
      const input = document.createElement("input");
      input.type = "radio";
      input.name = "qos-appearance-style";
      input.value = style;
      input.checked = on;
      input.dataset.focusKey = `style-${style}`;
      const chooseStyle = (): void => {
        const result = host.onAppearanceChange(withStyle(host.appearance(), style));
        if (view.open) render();
        trackCommit(result);
      };
      input.addEventListener("change", () => {
        if (!input.checked) return;
        chooseStyle();
      });
      // A native radio does not fire change when it is already checked; clicking
      // the followed style is still an explicit choice, so freeze it.
      row.addEventListener("click", (e) => {
        const cur = host.appearance();
        if (cur.follows && model.effectiveStyle === style) {
          e.preventDefault();
          chooseStyle();
        }
      });
      const type = make("span", "appearance-type",
        style === "consumer" ? "Aa" : style === "ide" ? "=>" : ">_");
      if (style === "consumer") type.style.fontFamily = "system-ui, sans-serif";
      row.appendChild(input);
      row.appendChild(make("span", "appearance-name", styleLabel(style)));
      row.appendChild(make("span", "appearance-desc", STYLE_COPY[style]));
      row.appendChild(type);
      styles.appendChild(row);
    }
    s.appendChild(styles);

    s.appendChild(make("div", "appearance-label", "Colour scheme"));
    const schemes = make("div", "appearance-grid");
    for (const scheme of COLOR_SCHEMES) {
      const on = scheme === model.scheme;
      const row = make("label", "appearance-card" + (on ? " on" : ""));
      const input = document.createElement("input");
      input.type = "radio";
      input.name = "qos-appearance-scheme";
      input.value = scheme;
      input.checked = on;
      input.dataset.focusKey = `scheme-${scheme}`;
      input.addEventListener("change", () => {
        if (!input.checked) return;
        const result = host.onAppearanceChange(withScheme(host.appearance(), scheme));
        if (view.open) render();
        trackCommit(result);
      });
      const swatch = make("span", "appearance-swatch");
      for (const role of ["bg", "surface", "accent"]) {
        const chip = document.createElement("span");
        chip.style.background = `var(--sw-${scheme}-${role})`;
        swatch.appendChild(chip);
      }
      row.appendChild(input);
      row.appendChild(make("span", "appearance-name", schemeLabel(scheme)));
      row.appendChild(swatch);
      row.appendChild(make("span", "appearance-desc", SCHEME_COPY[scheme]));
      schemes.appendChild(row);
    }
    s.appendChild(schemes);

    const sample = make("div", "appearance-sample");
    sample.appendChild(make("span", "sample-title", "Room name"));
    sample.appendChild(make("span", "sample-text", "A message from someone here."));
    const sampleBtn = make("button", "sample-btn", "Decide");
    sample.appendChild(sampleBtn);
    s.appendChild(sample);
    parent.appendChild(s);
  }

  function render(): void {
    if (!card) return;
    const previousFocus = (document.activeElement as HTMLElement | null)?.dataset?.focusKey
      ?? view.focusKey;
    const overlayScroll = overlay?.scrollTop ?? 0;
    const cardScroll = card.scrollTop;
    const data = captureSnapshot();
    const model = projectSettingsModel(toSurfaceSnapshot(data), {
      open: view.open,
      chooser: view.chooser,
      saving: view.saving,
      saveError: view.saveError ?? data.loadError ?? null,
    });

    card.innerHTML = "";
    const head = make("div", "settings-head");
    head.appendChild(make("h2", undefined, model.chooser ? "Choose your experience" : "Settings"));
    const closeBtn = make("button", "settings-close", "✕");
    closeBtn.title = "Close settings";
    closeBtn.setAttribute("aria-label", "Close settings");
    closeBtn.dataset.focusKey = "close";
    closeBtn.addEventListener("click", close);
    head.appendChild(closeBtn);
    card.appendChild(head);

    if (model.error) {
      const error = make("div", "settings-error", `Settings storage error: ${model.error}`);
      error.setAttribute("role", "alert");
      card.appendChild(error);
    }

    renderExperience(card, model);
    if (!model.chooser) {
      renderAppearance(card, model);
      renderPacks(card, model);
      renderCommands(card, model);
      renderRoom(card, model);
      renderAccount(card);
    }

    const actions = make("div", "settings-actions");
    const save = make("button", "settings-save", model.saving ? "Saving…" : "Save settings") as HTMLButtonElement;
    save.disabled = model.saving;
    save.dataset.focusKey = "save";
    save.addEventListener("click", () => { void saveSettings(); });
    actions.appendChild(save);
    card.appendChild(actions);

    const foot = make("div", "settings-footer");
    const v = model.version;
    foot.appendChild(document.createTextNode(
      (v ? `${v} · ` : "") + "A tier changes what is on screen, never what you are allowed to do. "));
    const link = document.createElement("a");
    link.href = DOCS_URL;
    link.target = "_blank";
    link.rel = "noopener";
    link.textContent = "What the tiers do ↗";
    foot.appendChild(link);
    card.appendChild(foot);

    if (previousFocus) {
      const target = card.querySelector<HTMLElement>(`[data-focus-key="${previousFocus}"]`);
      if (target && !(target as HTMLButtonElement).disabled) target.focus();
      else {
        const first = card.querySelector<HTMLElement>("input, button");
        first?.focus();
      }
    }
    if (overlay) overlay.scrollTop = overlayScroll;
    card.scrollTop = cardScroll;
  }

  function showSaveFailure(error: unknown): void {
    view = decideSettingsView(view, { type: "save-failed", error: errorText(error) || "could not save settings" });
    if (view.open) render();
  }

  function trackCommit(result: SettingsCommitResult | Promise<SettingsCommitResult | void> | void): void {
    if (!result) return;
    if (!isPromiseLike<SettingsCommitResult | void>(result)) {
      const sync = result as SettingsCommitResult;
      if (sync.ok === false) showSaveFailure(sync.error ?? "could not save settings");
      return;
    }
    view = decideSettingsView(view, { type: "save-start" });
    if (view.open) render();
    void result.then(
      (res) => {
        if (res && res.ok === false) showSaveFailure(res.error ?? "could not save settings");
        else {
          view = decideSettingsView(view, { type: "save-succeeded" });
          if (view.open) render();
        }
      },
      (error) => showSaveFailure(error),
    );
  }

  async function saveSettings(): Promise<void> {
    if (view.saving) return;
    view = decideSettingsView(view, { type: "save-start" });
    render();
    let result: SettingsCommitResult = { ok: true };
    try {
      if (host.commit) {
        result = await host.commit();
      } else {
        const a = await host.onChange(host.experience());
        const b = await host.onAppearanceChange(host.appearance());
        if (a && a.ok === false) result = a;
        else if (b && b.ok === false) result = b;
      }
    } catch (error) {
      result = { ok: false, error: errorText(error) };
    }
    if (!result.ok) {
      view = decideSettingsView(view, { type: "save-failed", error: result.error ?? "could not save settings" });
      if (view.open) render();
      return;
    }
    view = decideSettingsView(view, { type: "save-succeeded" });
    close();
  }

  function ensure(): void {
    if (overlay) return;
    overlay = make("div", "settings-overlay");
    overlay.hidden = true;
    overlay.addEventListener("mousedown", (e) => { if (e.target === overlay) close(); });
    card = make("div", "settings-card");
    card.id = "settings-panel";
    card.setAttribute("role", "dialog");
    card.setAttribute("aria-modal", "true");
    card.setAttribute("aria-label", "Settings");
    overlay.appendChild(card);
    document.body.appendChild(overlay);
  }

  function onKey(e: KeyboardEvent): void {
    if (e.key === "Escape" && view.open) { e.preventDefault(); close(); }
  }

  function openPanel(opts?: { chooser?: boolean }): void {
    ensure();
    if (!overlay || !card) return;
    view = decideSettingsView(view, { type: "open", chooser: !!opts?.chooser });
    render();
    overlay.hidden = false;
    keyHandler = onKey;
    document.addEventListener("keydown", keyHandler);
    const focusable = card.querySelector<HTMLElement>("input, button");
    focusable?.focus();
  }

  function close(): void {
    if (!view.open) return;
    const wasChooser = view.chooser;
    const chosen = view.chosen;
    view = decideSettingsView(view, { type: "close" });
    if (overlay) overlay.hidden = true;
    if (keyHandler) { document.removeEventListener("keydown", keyHandler); keyHandler = null; }
    // Dismissing the one-time chooser keeps the pre-selected view, but writes
    // the choice so the prompt cannot nag on the next visit.
    if (wasChooser && !chosen) {
      const exp = host.experience();
      const result = host.onChange(withTier(exp, exp.tier));
      void Promise.resolve(result).catch(() => { /* displayed on next open if it failed */ });
    }
    host.button?.focus();
  }

  host.button?.addEventListener("click", () => { if (view.open) close(); else openPanel(); });

  return {
    open: openPanel,
    close,
    refresh() { if (view.open) render(); },
  };
}
