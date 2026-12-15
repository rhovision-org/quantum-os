// ui/surfaces.ts — pure projections for every UI surface and card.
//
// Each projection takes one snapshot + view parameters and returns a plain
// view model. Projection never reads storage/DOM/ambient state and never writes
// domain state. Appearance/tier parameters affect only declared visibility and
// labels, never domain values.

import type { Poll } from "../polls.js";
import { projectPollCard, projectPollSidebar, type PollCardProjection, type PollSidebarRow } from "./polls.js";
import { needsTimeMark, timeMarkText } from "../chat-view.js";

export type Tier = "simple" | "advanced" | "expert";
export type AppearanceStyle = "consumer" | "standard" | "ide";
export type ColorScheme = "light" | "neutral" | "dark";

export interface Legend {
  tier: Tier;
  style: AppearanceStyle;
  scheme: ColorScheme;
}

export interface PeerView {
  id: string;
  label: string;
  reachable: boolean;
  agent?: string;
  unread?: boolean;
}

export interface LemmaView {
  name: string;
  text?: string;
  twists: string;
  event?: boolean;
  decision?: boolean;
}

export interface NoteRowView {
  token: string;
  currency: string;
  denomination: number;
  terms?: { text: string; accepted: boolean };
}

export interface CurrencyRowView {
  currency: string;
  token: string;
  mine: boolean;
  issuer: string;
}

export interface LibraryRowView {
  hash: string;
  name: string;
  size: number;
  availability: "held" | "here" | "known" | "gone";
  holders: number;
  atRisk: boolean;
}

export interface WikiRowView {
  key: string;
  slug: string;
  title: string;
  voices: number;
  proposals: number;
}

export interface GroupRowView {
  id: string;
  name: string;
  members: number;
  issues: number;
  focused: boolean;
}

export interface MacroRowView {
  name: string;
  kind: "command" | "rholang" | "text";
  doc?: string;
}

export interface TabRowView {
  id: string;
  name: string;
  active: boolean;
  unread: boolean;
  hidden: boolean;
}

export interface ChatLineView {
  from: string;
  label?: string;
  text: string;
  kind: "self" | "peer" | "system" | "relayed";
  at?: number;
  chat?: boolean;
  card?: { type: "poll" | "estimate" | "decide" | "wiki" | "group" | "issue"; id: string };
}

export interface EstimateSnapshot {
  id: string;
  question: string;
  creator: string;
  open: boolean;
  tally: "median" | "mean";
  values: Record<string, number>;
}

export interface DecideCardSnapshot {
  key: string;
  title: string;
  phase: string;
  ideas: Array<{ text: string; by: string }>;
  objections: Array<{ text: string; by: string }>;
  revealed: boolean;
  draft: string;
  submitted: boolean;
  error?: string;
}

export interface WikiCardSnapshot {
  slug: string;
  title: string;
  voices: number;
  items: number;
  proposals: number;
}

export interface GroupCardSnapshot {
  id: string;
  name: string;
  focused: boolean;
  uri?: string;
  locker?: string;
  members: Array<{ label: string; role: "admin" | "member"; delegate?: string; trust?: number; discredited?: boolean }>;
  issues: Array<{ id: string; title: string; result: string; canVote: boolean }>;
  vaults: number;
}

export interface IssueCardSnapshot {
  id: string;
  title: string;
  result: string;
  canVote: boolean;
}

export interface CallBarSnapshot {
  inCall: boolean;
  left: boolean;
  participants: number;
  pinned?: string;
  mediaBlocked?: boolean;
}

export interface EditorSnapshot {
  open: boolean;
  mode: "eval" | "deploy";
  lintErrors: string[];
  draftKey: string;
  dirty: boolean;
}

export interface SettingsSnapshot {
  tier: Tier;
  style: AppearanceStyle;
  scheme: ColorScheme;
  follows: boolean;
  packs: Record<string, boolean>;
  showAllCommands: boolean;
  effectiveStyle?: AppearanceStyle;
  roomSuggestion?: Tier | null;
  roomName?: string | null;
  version?: string;
}

export interface SurfaceSnapshot {
  roomId: string;
  loading?: boolean;
  failure?: string;
  peers: PeerView[];
  lemmas: LemmaView[];
  notes: NoteRowView[];
  currencies: CurrencyRowView[];
  library: LibraryRowView[];
  polls: Record<string, Poll>;
  wiki: WikiRowView[];
  groups: GroupRowView[];
  macros: MacroRowView[];
  tabs: TabRowView[];
  chat: ChatLineView[];
  estimate?: EstimateSnapshot;
  decide?: DecideCardSnapshot;
  wikiCard?: WikiCardSnapshot;
  groupCard?: GroupCardSnapshot;
  issueCard?: IssueCardSnapshot;
  call?: CallBarSnapshot;
  editor?: EditorSnapshot;
  settings?: SettingsSnapshot;
  paletteCommands?: string[];
}

export interface SurfaceView {
  viewerPeerId: string;
  legend: Legend;
  draft?: string;
  focus?: string;
  selection?: string;
  panel?: string;
  paletteQuery?: string;
  now?: number;
  decisionRecorded?: (name: string) => boolean;
  retractedPolls?: string[];
  settingsOpen?: boolean;
  settingsChooser?: boolean;
  settingsSaving?: boolean;
  settingsSaveError?: string | null;
}

// Shared empty/loading/error framing used by every surface.
export interface SurfaceFrame {
  visible: boolean;
  loading: boolean;
  error: string | null;
}

export function surfaceFrame(snapshot: SurfaceSnapshot): SurfaceFrame {
  return {
    visible: snapshot.failure === undefined,
    loading: snapshot.loading === true,
    error: snapshot.failure ?? null,
  };
}

const byString = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);

export interface PeersSurface {
  frame: SurfaceFrame;
  count: number;
  rows: Array<{ id: string; label: string; reachable: boolean; badge: string; unread: boolean }>;
}
export function projectPeers(snapshot: SurfaceSnapshot, _view: SurfaceView): PeersSurface {
  return {
    frame: surfaceFrame(snapshot),
    count: snapshot.peers.length,
    rows: snapshot.peers
      .slice()
      .sort((a, b) => byString(a.label.toLowerCase(), b.label.toLowerCase()) || byString(a.id, b.id))
      .map((p) => ({
        id: p.id,
        label: p.label,
        reachable: p.reachable,
        badge: p.agent ? `🤖 ${p.agent}` : "",
        unread: p.unread === true,
      })),
  };
}

export interface LemmasSurface {
  frame: SurfaceFrame;
  count: number;
  rows: Array<{ name: string; label: string; text: string; marker: string }>;
}
export function projectLemmas(snapshot: SurfaceSnapshot, _view: SurfaceView): LemmasSurface {
  const rows = snapshot.lemmas.slice().sort((a, b) => {
    // Events sort after authored claims; within each, alphabetical by name.
    const ae = a.event ? 1 : 0;
    const be = b.event ? 1 : 0;
    return (ae - be) || byString(a.name, b.name);
  }).map((l) => ({
    name: l.name,
    label: `@${l.name}`,
    text: l.text ?? "",
    marker: l.event ? "⌁" : l.decision ? "✓" : "",
  }));
  return { frame: surfaceFrame(snapshot), count: rows.length, rows };
}

export interface NotesSurface {
  frame: SurfaceFrame;
  showValue: boolean;
  currencies: Array<{ currency: string; token: string; label: string }>;
  notes: Array<{ token: string; label: string; termsText: string; accepted: boolean }>;
}
export function projectNotes(snapshot: SurfaceSnapshot, view: SurfaceView): NotesSurface {
  const hasContent = snapshot.notes.length > 0 || snapshot.currencies.length > 0;
  const showValue = view.legend.tier !== "simple" || hasContent;
  return {
    frame: surfaceFrame(snapshot),
    showValue,
    currencies: snapshot.currencies.map((c) => ({
      currency: c.currency,
      token: c.token,
      label: c.mine ? `✦ ${c.currency}` : `${c.currency} (by ${c.issuer})`,
    })),
    notes: snapshot.notes.map((n) => ({
      token: n.token,
      label: `${n.currency} ${n.denomination}`,
      termsText: n.terms ? `📜 ${n.terms.text}` : "",
      accepted: n.terms?.accepted === true,
    })),
  };
}

export interface LibrarySurface {
  frame: SurfaceFrame;
  count: number;
  rows: Array<{ hash: string; label: string; mark: string; atRisk: boolean }>;
}
export function projectLibrary(snapshot: SurfaceSnapshot, _view: SurfaceView): LibrarySurface {
  const rows = snapshot.library.slice().sort((a, b) => (b.hash > a.hash ? 1 : b.hash < a.hash ? -1 : 0) || byString(a.name, b.name))
    .map((l) => ({
      hash: l.hash,
      label: `${l.name} · ${l.size}`,
      mark: l.availability === "held" ? "● held" : l.availability === "here" ? "◉ here" : l.availability === "known" ? "○ known" : "⚠ gone",
      atRisk: l.atRisk,
    }));
  return { frame: surfaceFrame(snapshot), count: rows.length, rows };
}

export interface PollsSidebarSurface {
  frame: SurfaceFrame;
  count: number;
  rows: PollSidebarRow[];
}
export function projectPollsSidebar(snapshot: SurfaceSnapshot, view: SurfaceView): PollsSidebarSurface {
  const rows = projectPollSidebar(Object.values(snapshot.polls), view.viewerPeerId);
  return { frame: surfaceFrame(snapshot), count: rows.length, rows };
}

export interface PollCardSurface {
  frame: SurfaceFrame;
  pollId: string;
  card: PollCardProjection | null;
}
export function projectPollCardSurface(snapshot: SurfaceSnapshot, view: SurfaceView, pollId: string): PollCardSurface {
  const poll = snapshot.polls[pollId];
  const retracted = (view.retractedPolls ?? []).includes(pollId);
  const card = poll
    ? projectPollCard(poll, {
        viewerPeerId: view.viewerPeerId,
        decisionRecorded: view.decisionRecorded ?? (() => false),
      })
    : pollId
      ? projectPollCard(undefined, { viewerPeerId: view.viewerPeerId, decisionRecorded: () => false, retracted })
      : null;
  return { frame: surfaceFrame(snapshot), pollId, card };
}

export interface GroupsSurface {
  frame: SurfaceFrame;
  count: number;
  rows: Array<{ id: string; label: string; meta: string; focused: boolean }>;
}
export function projectGroups(snapshot: SurfaceSnapshot, _view: SurfaceView): GroupsSurface {
  return {
    frame: surfaceFrame(snapshot),
    count: snapshot.groups.length,
    rows: snapshot.groups.slice().sort((a, b) => byString(a.name, b.name) || byString(a.id, b.id)).map((g) => ({
      id: g.id,
      label: `${g.focused ? "▸ " : ""}${g.name}`,
      meta: `${g.members} members · ${g.issues} issues`,
      focused: g.focused,
    })),
  };
}

export interface MacrosSurface {
  frame: SurfaceFrame;
  count: number;
  rows: Array<{ name: string; label: string; doc: string }>;
}
export function projectMacros(snapshot: SurfaceSnapshot, _view: SurfaceView): MacrosSurface {
  return {
    frame: surfaceFrame(snapshot),
    count: snapshot.macros.length,
    rows: snapshot.macros.slice().sort((a, b) => byString(a.name, b.name)).map((m) => ({
      name: m.name,
      label: m.kind === "command" ? `+${m.name}` : m.kind === "rholang" ? `$${m.name}(…)` : m.name,
      doc: m.doc ?? "",
    })),
  };
}

export interface WikiSurface {
  frame: SurfaceFrame;
  count: number;
  rows: Array<{ key: string; label: string; meta: string }>;
}
export function projectWiki(snapshot: SurfaceSnapshot, _view: SurfaceView): WikiSurface {
  return {
    frame: surfaceFrame(snapshot),
    count: snapshot.wiki.length,
    rows: snapshot.wiki.slice().sort((a, b) => byString(a.key, b.key)).map((w) => ({
      key: w.key,
      label: `${w.slug} — ${w.title}`,
      meta: `${w.voices} voice(s) · ${w.proposals} proposal(s)`,
    })),
  };
}

export interface TabsSurface {
  frame: SurfaceFrame;
  rows: Array<{ id: string; label: string; active: boolean; unread: boolean; hidden: boolean }>;
}
export function projectTabs(snapshot: SurfaceSnapshot, _view: SurfaceView): TabsSurface {
  return {
    frame: surfaceFrame(snapshot),
    rows: snapshot.tabs.map((t) => ({
      id: t.id,
      label: `${t.unread ? "● " : ""}${t.name}${t.hidden ? " *" : ""}`,
      active: t.active,
      unread: t.unread,
      hidden: t.hidden,
    })),
  };
}

export interface ChatSurface {
  frame: SurfaceFrame;
  lines: Array<{
    from: string;
    label: string;
    text: string;
    relayed: boolean;
    mention: boolean;
    timeMark: string | null;
    card: ChatLineView["card"] | null;
  }>;
}
export function projectChat(snapshot: SurfaceSnapshot, view: SurfaceView): ChatSurface {
  const names = new Set(snapshot.peers.map((p) => p.label.toLowerCase()).filter((n) => n.length >= 3));
  const lines: ChatSurface["lines"] = [];
  let lastMark: number | null = null;
  for (const line of snapshot.chat) {
    const text = line.text;
    const mention = !!line.label && names.has(line.label.toLowerCase()) && text.toLowerCase().includes(`@${line.label.toLowerCase()}`);
    const at = line.at ?? null;
    const timeMark = at !== null && needsTimeMark(at, lastMark) ? timeMarkText(at, lastMark, view.now ?? at) : null;
    if (at !== null && (lastMark === null || needsTimeMark(at, lastMark))) lastMark = at;
    lines.push({
      from: line.from,
      label: line.label ?? line.from,
      text,
      relayed: line.kind === "relayed",
      mention,
      timeMark,
      card: line.card ?? null,
    });
  }
  return { frame: surfaceFrame(snapshot), lines };
}

export interface ComposerSurface {
  frame: SurfaceFrame;
  draft: string;
  showHistory: boolean;
  disabled: boolean;
}
export function projectComposer(snapshot: SurfaceSnapshot, view: SurfaceView): ComposerSurface {
  return {
    frame: surfaceFrame(snapshot),
    draft: view.draft ?? "",
    showHistory: (view.draft ?? "") === "" && (view.selection ?? "") !== "history-hidden",
    disabled: snapshot.failure !== undefined,
  };
}

export interface EstimateCardSurface {
  frame: SurfaceFrame;
  id: string;
  question: string;
  open: boolean;
  tally: "median" | "mean";
  count: number;
  summary: string;
  controls: { canSubmit: boolean; canClose: boolean };
}
export function projectEstimateCard(snapshot: SurfaceSnapshot, view: SurfaceView): EstimateCardSurface | null {
  const e = snapshot.estimate;
  if (!e) return null;
  const xs = Object.values(e.values).filter((x) => Number.isFinite(x)).sort((a, b) => a - b);
  const n = xs.length;
  const median = n === 0 ? null : n % 2 ? xs[(n - 1) / 2] : (xs[n / 2 - 1] + xs[n / 2]) / 2;
  const mean = n === 0 ? null : xs.reduce((s, x) => s + x, 0) / n;
  const chosen = e.tally === "mean" ? mean : median;
  return {
    frame: surfaceFrame(snapshot),
    id: e.id,
    question: e.question,
    open: e.open,
    tally: e.tally,
    count: n,
    summary: chosen === null ? "no values yet" : `${e.tally} ${chosen}`,
    controls: { canSubmit: e.open, canClose: e.open && e.creator === view.viewerPeerId },
  };
}

export interface DecideCardSurface {
  frame: SurfaceFrame;
  key: string;
  title: string;
  phase: string;
  ideas: Array<{ text: string; by: string }>;
  objections: Array<{ text: string; by: string }>;
  draft: string;
  canSubmit: boolean;
  revealed: boolean;
  error: string | null;
}
export function projectDecideCard(snapshot: SurfaceSnapshot, _view: SurfaceView): DecideCardSurface | null {
  const d = snapshot.decide;
  if (!d) return null;
  return {
    frame: surfaceFrame(snapshot),
    key: d.key,
    title: d.title,
    phase: d.phase,
    ideas: d.ideas,
    objections: d.objections,
    draft: d.draft,
    canSubmit: !d.submitted && d.draft.trim().length > 0,
    revealed: d.revealed,
    error: d.error ?? null,
  };
}

export interface WikiCardSurface {
  frame: SurfaceFrame;
  slug: string;
  title: string;
  summary: string;
  proposals: number;
}
export function projectWikiCard(snapshot: SurfaceSnapshot, _view: SurfaceView): WikiCardSurface | null {
  const w = snapshot.wikiCard;
  if (!w) return null;
  return {
    frame: surfaceFrame(snapshot),
    slug: w.slug,
    title: w.title,
    summary: `${w.voices} voice(s) · ${w.items} item(s)`,
    proposals: w.proposals,
  };
}

export interface GroupCardSurface {
  frame: SurfaceFrame;
  id: string;
  name: string;
  focused: boolean;
  annotations: { uri?: string; locker?: string; provenance: "local-annotation" };
  members: Array<{ label: string; role: string; delegate: string; trust: string; discredited: boolean }>;
  issues: Array<{ id: string; title: string; result: string; canVote: boolean }>;
  vaults: number;
}
export function projectGroupCard(snapshot: SurfaceSnapshot, _view: SurfaceView): GroupCardSurface | null {
  const g = snapshot.groupCard;
  if (!g) return null;
  return {
    frame: surfaceFrame(snapshot),
    id: g.id,
    name: g.name,
    focused: g.focused,
    annotations: {
      ...(g.uri ? { uri: g.uri } : {}),
      ...(g.locker ? { locker: g.locker } : {}),
      provenance: "local-annotation",
    },
    members: g.members.map((m) => ({
      label: m.label,
      role: m.role,
      delegate: m.delegate ?? "—",
      trust: m.trust === undefined ? "—" : `[wt ${m.trust}]`,
      discredited: m.discredited === true,
    })),
    issues: g.issues,
    vaults: g.vaults,
  };
}

export interface IssueCardSurface {
  frame: SurfaceFrame;
  id: string;
  title: string;
  result: string;
  canVote: boolean;
}
export function projectIssueCard(snapshot: SurfaceSnapshot, _view: SurfaceView): IssueCardSurface | null {
  const i = snapshot.issueCard;
  if (!i) return null;
  return { frame: surfaceFrame(snapshot), ...i };
}

export interface CallBarSurface {
  frame: SurfaceFrame;
  inCall: boolean;
  left: boolean;
  participants: number;
  pinned: string;
  warning: string;
}
export function projectCallBar(snapshot: SurfaceSnapshot, _view: SurfaceView): CallBarSurface | null {
  const c = snapshot.call;
  if (!c) return null;
  return {
    frame: surfaceFrame(snapshot),
    inCall: c.inCall,
    left: c.left,
    participants: c.participants,
    pinned: c.pinned ?? "",
    warning: c.mediaBlocked ? "media cannot reach a participant" : "",
  };
}

export interface EditorSurface {
  frame: SurfaceFrame;
  open: boolean;
  mode: "eval" | "deploy";
  draftKey: string;
  dirty: boolean;
  errors: string[];
  status: string;
}
export function projectEditor(snapshot: SurfaceSnapshot, _view: SurfaceView): EditorSurface | null {
  const e = snapshot.editor;
  if (!e) return null;
  return {
    frame: surfaceFrame(snapshot),
    open: e.open,
    mode: e.mode,
    draftKey: e.draftKey,
    dirty: e.dirty,
    errors: e.lintErrors,
    status: e.lintErrors.length ? `✗ ${e.lintErrors.length} lint error(s)` : "✓ ok",
  };
}

export interface SettingsSurface {
  frame: SurfaceFrame;
  tier: Tier;
  style: AppearanceStyle;
  scheme: ColorScheme;
  follows: boolean;
  effectiveStyle: AppearanceStyle;
  packs: Array<{ id: string; enabled: boolean }>;
  showAllCommands: boolean;
  open: boolean;
  chooser: boolean;
  saving: boolean;
  error: string | null;
  roomSuggestion: Tier | null;
  roomName: string | null;
  version: string;
  actions: { close: boolean; save: boolean; account: string[] };
}

export interface SettingsProjectionView {
  open?: boolean;
  chooser?: boolean;
  saving?: boolean;
  saveError?: string | null;
  frame?: SurfaceFrame;
}

export function projectSettingsModel(s: SettingsSnapshot, view: SettingsProjectionView = {}): SettingsSurface {
  const effectiveStyle: AppearanceStyle = s.effectiveStyle
    ?? (s.follows ? (s.tier === "simple" ? "consumer" : s.tier === "expert" ? "ide" : "standard") : s.style);
  const baseFrame: SurfaceFrame = view.frame ?? { visible: true, loading: false, error: null };
  return {
    frame: { ...baseFrame, error: view.saveError ?? baseFrame.error },
    tier: s.tier,
    style: s.style,
    scheme: s.scheme,
    follows: s.follows,
    effectiveStyle,
    packs: Object.keys(s.packs).sort().map((id) => ({ id, enabled: s.packs[id] })),
    showAllCommands: s.showAllCommands,
    open: view.open === true,
    chooser: view.chooser === true,
    saving: view.saving === true,
    error: view.saveError ?? null,
    roomSuggestion: s.roomSuggestion ?? null,
    roomName: s.roomName ?? null,
    version: s.version ?? "",
    actions: { close: true, save: true, account: ["save-identity", "restore-identity", "help"] },
  };
}

export function projectSettings(snapshot: SurfaceSnapshot, view: SurfaceView): SettingsSurface | null {
  const s = snapshot.settings;
  if (!s) return null;
  return projectSettingsModel(s, {
    open: view.settingsOpen,
    chooser: view.settingsChooser,
    saving: view.settingsSaving,
    saveError: view.settingsSaveError,
    frame: surfaceFrame(snapshot),
  });
}

export interface PaletteSurface {
  frame: SurfaceFrame;
  query: string;
  rows: Array<{ command: string; visible: boolean }>;
}
export function projectPalette(snapshot: SurfaceSnapshot, view: SurfaceView): PaletteSurface {
  const q = (view.paletteQuery ?? "").trim().toLowerCase();
  const commands = snapshot.paletteCommands ?? [];
  return {
    frame: surfaceFrame(snapshot),
    query: view.paletteQuery ?? "",
    rows: commands
      .map((c) => c.toLowerCase())
      .filter((c) => !q || c.startsWith(q) || c.includes(q))
      .sort(byString)
      .map((command) => ({ command, visible: true })),
  };
}
