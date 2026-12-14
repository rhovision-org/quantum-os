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

import { PACKS, TIERS, tierLabel, withPack, withShowAllCommands, withTier,
         type ExperienceState, type Tier } from "./tiers.js";
import { APPEARANCE_STYLES, COLOR_SCHEMES, effectiveStyle, schemeLabel, styleLabel,
         withFollow, withScheme, withStyle,
         type AppearanceState, type AppearanceStyle, type ColorScheme } from "./appearance.js";

export interface SettingsHost {
  button: HTMLElement | null;
  experience(): ExperienceState;
  /** Apply and persist a new state (app.ts owns the ExperienceState). */
  onChange(exp: ExperienceState): void;
  /** Current appearance (style × scheme). */
  appearance(): AppearanceState;
  /** Apply and persist a new appearance (app.ts owns the AppearanceState). */
  onAppearanceChange(a: AppearanceState): void;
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

export function mountSettings(host: SettingsHost): SettingsHandle {
  let overlay: HTMLElement | null = null;
  let card: HTMLElement | null = null;
  let open = false;
  let chooser = false;
  let chosen = false;
  let dismissedSuggestion = false;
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

  function renderExperience(parent: HTMLElement): void {
    const exp = host.experience();
    const s = section(chooser ? "Choose your experience" : "Experience");
    if (chooser) {
      s.appendChild(make("p", undefined,
        "This browser has been used before. Pick how much of the room you want on screen — "
        + "you can change it here at any time. Commands still work when typed."));
    }
    const field = make("div");
    field.setAttribute("role", "radiogroup");
    field.setAttribute("aria-label", "Experience");
    for (const tier of TIERS) {
      const on = tier === exp.tier;
      const row = make("label", "settings-radio" + (on ? " on" : ""));
      const input = document.createElement("input");
      input.type = "radio";
      input.name = "qos-experience";
      input.value = tier;
      input.checked = on;
      input.addEventListener("change", () => {
        if (!input.checked) return;
        chosen = true;
        host.onChange(withTier(host.experience(), tier));
        if (chooser) close();
        else render();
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

  function renderPacks(parent: HTMLElement): void {
    const exp = host.experience();
    if (exp.tier === "simple") {
      const s = section("More features");
      s.appendChild(make("p", undefined,
        "Advanced adds notes, governance, automation and AI agents; Expert shows everything, "
        + "including the chain and the kernel. Choose Advanced or Expert above."));
      parent.appendChild(s);
      return;
    }
    const s = section("Features");
    s.appendChild(make("p", undefined,
      exp.tier === "expert"
        ? "Expert has every feature on."
        : "Turn on only what you need. Inbound notes and groups always reach you; a pack changes the tools, not delivery."));
    const field = make("div");
    field.setAttribute("role", "group");
    field.setAttribute("aria-label", "Features");
    for (const pack of PACKS) {
      const on = exp.tier === "expert" || exp.packs.has(pack.id);
      const row = make("label", "settings-pack" + (on ? " on" : ""));
      const input = document.createElement("input");
      input.type = "checkbox";
      input.checked = on;
      input.disabled = exp.tier === "expert";
      input.addEventListener("change", () => {
        host.onChange(withPack(host.experience(), pack.id, input.checked));
        render();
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

  function renderCommands(parent: HTMLElement): void {
    const exp = host.experience();
    const s = section("Commands");
    const row = make("label", "settings-pack" + (exp.showAllCommands ? " on" : ""));
    const input = document.createElement("input");
    input.type = "checkbox";
    input.checked = exp.showAllCommands;
    input.addEventListener("change", () => {
      host.onChange(withShowAllCommands(host.experience(), input.checked));
      render();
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

  function renderRoom(parent: HTMLElement): void {
    const suggestion = host.roomSuggestion?.() ?? null;
    if (!suggestion || dismissedSuggestion || suggestion === host.experience().tier) return;
    const s = section("This room");
    const row = make("div", "settings-row");
    row.appendChild(make("span", "settings-chip",
      `This room suggests ${tierLabel(suggestion)}`));
    const use = make("button", "settings-btn-sm", "Use it");
    use.addEventListener("click", () => {
      host.onChange(withTier(host.experience(), suggestion));
      render();
    });
    const keep = make("button", "settings-btn-sm", "Keep mine");
    keep.addEventListener("click", () => { dismissedSuggestion = true; render(); });
    row.appendChild(use);
    row.appendChild(keep);
    s.appendChild(row);
    if (host.roomName?.()) s.appendChild(make("p", undefined, `Room: ${host.roomName()}`));
    parent.appendChild(s);
  }

  function renderAccount(parent: HTMLElement): void {
    const s = section("Your account");
    s.appendChild(make("p", undefined,
      "Your name is the label peers see. Saving your identity makes it portable; restoring brings it back."));
    const row = make("div", "settings-row");
    const save = make("button", "settings-btn-sm", "Save this identity");
    save.addEventListener("click", () => { close(); host.run("/password"); });
    const restore = make("button", "settings-btn-sm", "Restore identity");
    restore.addEventListener("click", () => { close(); host.run("/login"); });
    const help = make("button", "settings-btn-sm", "What can I type?");
    help.addEventListener("click", () => { close(); host.run("/help"); });
    row.appendChild(save);
    row.appendChild(restore);
    row.appendChild(help);
    s.appendChild(row);
    parent.appendChild(s);
  }

  function renderAppearance(parent: HTMLElement): void {
    const app = host.appearance();
    const tier = host.experience().tier;
    const effective = effectiveStyle(app, tier);
    const s = section("Appearance");
    s.appendChild(make("p", "appearance-lead",
      "How the room looks. Nothing here changes what you can do."));

    // Follow: the style is derived from Experience until the user picks one.
    const followRow = make("label", "settings-pack" + (app.follows ? " on" : ""));
    const follow = document.createElement("input");
    follow.type = "checkbox";
    follow.checked = app.follows;
    follow.addEventListener("change", () => {
      host.onAppearanceChange(withFollow(host.appearance(), follow.checked, host.experience().tier));
      render();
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
      const on = style === effective;
      const row = make("label", "appearance-card" + (on ? " on" : ""));
      const input = document.createElement("input");
      input.type = "radio";
      input.name = "qos-appearance-style";
      input.value = style;
      input.checked = on;
      input.addEventListener("change", () => {
        if (!input.checked) return;
        host.onAppearanceChange(withStyle(host.appearance(), style));
        render();
      });
      // A native radio does not fire change when it is already checked; clicking
      // the followed style is still an explicit choice, so freeze it.
      row.addEventListener("click", (e) => {
        const cur = host.appearance();
        if (cur.follows && effectiveStyle(cur, host.experience().tier) === style) {
          e.preventDefault();
          host.onAppearanceChange(withStyle(cur, style));
          render();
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
      const on = scheme === app.scheme;
      const row = make("label", "appearance-card" + (on ? " on" : ""));
      const input = document.createElement("input");
      input.type = "radio";
      input.name = "qos-appearance-scheme";
      input.value = scheme;
      input.checked = on;
      input.addEventListener("change", () => {
        if (!input.checked) return;
        host.onAppearanceChange(withScheme(host.appearance(), scheme));
        render();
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
    card.innerHTML = "";
    const head = make("div", "settings-head");
    head.appendChild(make("h2", undefined, chooser ? "Choose your experience" : "Settings"));
    const closeBtn = make("button", "settings-close", "✕");
    closeBtn.title = "Close settings";
    closeBtn.setAttribute("aria-label", "Close settings");
    closeBtn.addEventListener("click", close);
    head.appendChild(closeBtn);
    card.appendChild(head);

    renderExperience(card);
    if (!chooser) {
      renderAppearance(card);
      renderPacks(card);
      renderCommands(card);
      renderRoom(card);
      renderAccount(card);
    }

    if (!chooser) {
      const actions = make("div", "settings-actions");
      const save = make("button", "settings-save", "Save settings");
      save.addEventListener("click", () => {
        // Changes already apply live; re-apply so a save is an explicit commit.
        host.onChange(host.experience());
        host.onAppearanceChange(host.appearance());
        close();
      });
      actions.appendChild(save);
      card.appendChild(actions);
    }

    const foot = make("div", "settings-footer");
    const v = host.version?.();
    foot.appendChild(document.createTextNode(
      (v ? `${v} · ` : "") + "A tier changes what is on screen, never what you are allowed to do."));
    const link = document.createElement("a");
    link.href = DOCS_URL;
    link.target = "_blank";
    link.rel = "noopener";
    link.textContent = " What the tiers do ↗";
    foot.appendChild(link);
    card.appendChild(foot);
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
    if (e.key === "Escape" && open) { e.preventDefault(); close(); }
  }

  function openPanel(opts?: { chooser?: boolean }): void {
    ensure();
    if (!overlay || !card) return;
    chooser = !!opts?.chooser;
    chosen = false;
    dismissedSuggestion = false;
    open = true;
    render();
    overlay.hidden = false;
    keyHandler = onKey;
    document.addEventListener("keydown", keyHandler);
    const focusable = card.querySelector<HTMLElement>("input, button");
    focusable?.focus();
  }

  function close(): void {
    if (!open) return;
    const wasChooser = chooser;
    open = false;
    chooser = false;
    if (overlay) overlay.hidden = true;
    if (keyHandler) { document.removeEventListener("keydown", keyHandler); keyHandler = null; }
    // Dismissing the one-time chooser keeps the pre-selected view, but writes
    // the choice so the prompt cannot nag on the next visit.
    if (wasChooser && !chosen) {
      const exp = host.experience();
      host.onChange(withTier(exp, exp.tier));
    }
    host.button?.focus();
  }

  host.button?.addEventListener("click", () => { if (open) close(); else openPanel(); });

  return {
    open: openPanel,
    close,
    refresh() { if (open) render(); },
  };
}
