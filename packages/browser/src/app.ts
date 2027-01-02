import { SyncBudget, SYNC_LIMITS, boundedSyncKind, syncBatches, syncStoreBudget } from "./sync-bounds.mjs";
import { loadZfa, generateCapability, validateCapability,
         spectralGap, achievesZfa, achievesZfaPairwise, isPauliClosed,
         classifyCoupling, isPairwiseBalanced, signedAction,
         foldsToScalar, COUPLED_BASELINE } from "./zfa.js";
import { QOSPeer, DEFAULT_ICE } from "./peer.js";
import { PosixNet, type QosSocket, type SocketType } from "./posix-net.js";
import { parseNoteLabel, denomination as noteDenomination,
         mintCurrencyToken, mintNote, mintNoteSeries, mintReceipt,
         termsHash8, seriesKey as makeSeriesKey,
         splitNote, mergeNotes } from "./notes.js";
import { newProposalId, conservationCheck,
         uniqueParticipants, shortRdvId, cyclicSwap,
         type Proposal, type Row, type CommitRow } from "./rendezvous.js";
import { newDynCapState, signEnvelope, verifyEnvelope,
         serializeState, deserializeState, serializeChain, deserializeChain,
         type DynCapState, type ChainEntry, type DyncapField, type VerifyResult } from "./dyncap.js";
import { encryptVault, decryptVault, looksLikeVault } from "./vault.js";
import { findDiscrepancies, losingPeersIn, normalizeValue,
         SAMPLE_SIZE, PROBE_WINDOW_MS,
         type Observation } from "./probe.js";
import { transpileProcess as rhoquTranspileProcess, evaluateRhoQuRuntimeCondition, RhoQuError, type RhoQuContext, type RhoQuRuntimeSnapshot, type OnHandler as RhoQuOnHandler } from "./rhoqu.js";
import { executeRhoProcessAsync, countRhoProcessCommands, type RhoFlatProcess } from "./rhoqu-process.js";
import { formatRhoQuProcess, openRhoQuPackageUI } from "./rhoqu-package-ui.js";
import { openMreProfileAPreview } from "./mre-profile-a-preview.js";
import { allowsRhoQuCommand, rhoquCommandProducesId } from "./rhoqu-dispatch.js";
import { tally, liveCounts, summarizeWinners, decisionFor, optionId, sortedOptions,
         tallyApproval, isCountedBy, resultsHiddenFor, type CountedBy, type Poll, type PollMethod, type PollOption } from "./polls.js";
import { PollStore } from "./state/owners/poll-store.js";
import { loadNoteLedger, saveNoteLedger,
         type NoteLedgerState } from "./state/persist/note-ledger.js";
import { loadCollection, saveCollection, removeCollection,
         lemmasRecordSpec, groupsRecordSpec, retractedRecordSpec, chatRecordSpec,
         estimateRecordSpec, delegationsRecordSpec, ignoredSyncRecordSpec, channelSubsRecordSpec, dyncapChainsRecordSpec,
         loadLibraryBundle, saveLibraryBundle, loadWikiBundle, saveWikiBundle,
         type LibraryBundle, type WikiBundle } from "./state/persist/room-collections.js";
import { coercePollOption, normalizeChoices,
         type PollDomainState, type PollEffect, type PollEvent } from "./state/domains/polls.js";
import type { Commit } from "./state/kernel.js";
import type { EffectRequest } from "./state/effects.js";
import { projectPollCard, projectPollListLine, projectPollSidebar } from "./ui/polls.js";
import { canonLemma, parseRefTokens, parseLemmaDecl, splitLemmaNameArg } from "./lemma-parse.js";
import { issueId, isMember, isAdmin, memberLabel, findIssue, resolveWeights, delegatorsOf,
         delegationMapFor, trustWeightsFor, trustLevels, discreditedMembers, TRUST_MAX, govCurrency,
         rekeyMember, memberKeyFor, countedByFor, voteWeightRule, pinVoteWeights, mergeVoteWeights, type VoteWeightRule,
         ruleChangeMode, delegatingStart, isDelegating, mergeDelegating, isRuleIssueKind, mayChangeRule, mergeRuleChange, opennessOf, mergeOpenness, isGroupOpenness, isGroupLink, mergeLink, connected, isRelease, releasePayload, mergeRelease, type Release, isOutsideDelegation, isAsk, mergeAsk, type Ask, linkedVoter, outsideOn, mergeOutsideDelegation, outsideDelegateFor, delegationMapWithOutside, linkRefusal, linkedBallots, mergeGroupRating, groupLevelIn, linkedOwnWeight, resolveWithLinked, shownTo, chainPublishable, type Openness, type GroupOpenness, type Shown, isRatedSubject, RATING_OPTIONS, groupRating, type RatedSubject, isRatingMethod, type RatingMethod, type GroupRating, ruleValueOf, RULE_ISSUES, isVoteWeights, isRuleChange, type RuleIssueKind, type RuleChangeMode,
         type Delegation, type Group, type Issue, type Member, type Role, type VaultRecord,
         type ChainRefs } from "./gov.js";
import { installProgram, registerProgram, bindProgram, resolveProgram,
         readProgram, grantProgram } from "./locker.js";
// The three on-chain governance contracts. `readProgram` is already taken by
// the locker's, so rgov-core's call-site builders come in under a namespace.
import * as rgov from "./rgov-core.js";
import { firstValue, errorOf, postsOf, infoOf, channelIdFrom, validName, channelLabel, authorLabel, answerError, policyFrom, cursorKey, cursorsIn, type ChannelVerb, type CursorScope } from "./chain-channel.js";
import { recountProgram, readRecount, compareRecount } from "./chain-recount.js";
import { parseDefinition, parseInvocation, expandCommand, expandCallSites,
         formatDefinition, findMacros, bodyKind, MacroError,
         MACRO_NAME_RE, MAX_BODY } from "./macro-lang.js";
import { createCalls, type Calls } from "./calls.js";
import { QosCommand } from "./qos-command.js";
import { pickAskAgent, agentAskText, liveAgentTarget, agentCommand } from "./agent-ask.js";
import { AGENT_ROLES, STANDARD_SKILLS, AGENT_PROVIDERS, AGENT_DOCS_URL, parseAgentRequest, providerOf, agentShellCommand, agentClaudePrompt, maskCap,
         parseGrantArgs, parseRevokeArgs, parseForkArgs, OWNER_TOKEN_RE, FORK_TOKEN_RE } from "./agent-invite.js";
import { personalCommitmentControls } from "./issue-commitment.js";
import { successSnapshot, renderSuccessPanel } from "./success-panel.js";
import { MAX_ROLE_GRANT_MINUTES, ROLE_ACTIONS, roleControlBytes, OWNER_TASK_MAX_TEXT, ownerTaskBytes } from "./agent-role-wire.mjs";
import { GoalStore, parseGoalAdd } from "./goal-store.js";
import { RatingStore, HeardStore, viewOf, viewLine, heardFrom, subjectFrom, subjectKey, RATING_MAX,
         type Subject, type HeardRating } from "./trust-view.js";
import { DelegationBook, MAX_ITEMS as MAX_DELEGATIONS, actionsFor, decisionText, delegationFrom, headline,
         makeDelegation, parseRequest, groupVoteFrom, plainWords, taskFromDecision, statementFrom, type Delegation as Handoff, type Person, type Statement, type Verb,
         type Action, type DelegationMode, type Start as DelegationStart, type GroupVote, looser, parseWait, waitText, DAY,
         type View as DelegationView } from "./delegation.js";
import { projectCharterInput, projectLegacySuccessCharterBody, type SuccessCharter } from "./success-charter.js";
import { buildQosCharterV2, encodeQosCharterReferenceV2 } from "./charter-v2-consumer.js";
import { parseCharterV2PreviewRule, CHARTER_V2_PREVIEW_USAGE } from "./charter-v2-preview.js";
import { evaluateCharterPollGate } from "./charter-poll-gate.js";
import { signCharterAuthorization, verifyCharterAuthorizations, charterProposalId,
         charterPreviewTarget, assertCharterPreviewTarget } from "./charter-chain.js";
import { archiveCharter } from "./charter-policy.js";
import { readStoredCharterStatus } from "./charter-stored-status.js";
import { readCharterPublicationIdentity, submitDurableCharter } from "./charter-deploy.js";
import { prepareTrialFunding, prepareTrialFundingInspection, requestInitialTrialFunding, readTrialFunding, inspectTrialFunding, inspectTrialBalance } from "./trial-funding.js";
import { readRhoGovGroup, submitCharter } from "./charter-rhogov.js";

import { applyExperienceToDocument,
         parseTier, tierLabel, commandVisible, featureVisible,
         type ExperienceState, type Tier } from "./tiers.js";
import { applyAppearanceToDocument,
         type AppearanceState } from "./appearance.js";
import { SettingsPreferences, type SettingsCommitResult } from "./state/owners/settings-preferences.js";
import { mountSettings, type SettingsHandle } from "./settings.js";
import { ANONYMOUS_NOTICE, IdeationCommand } from "./ideation-command.js";
import { utcDay } from "./decision-review.js";
import { missingCards, submitDraft } from "./decide-cards.js";
import { pollSource, proposalOpened, stepLine, type ClosedRound, type DecideStep } from "./decide-path.js";
import { DeliberationEvidence } from "./deliberation-evidence.js";
import { RoomConsent, type ConsentEvent } from "./room-consent.js";
import { ideationScope } from "./sealed-ideation.js";
import { openLinkedConsent, hasDecisionLink, readDecisionLink, buildLinkedDecisionEvidence } from "./trial-decision-link.js";
import { prepareTrialPublication, submitTrialPublication, savedTrialPublication, inspectTrialPublication } from "./trial-publication.js";
import { verifyRoomRecord, type RoomRecord } from "./room-signatures.js";
import { RoomDecisions, type OtherGroups } from "./room-decision-store.js";
import { signingSeat, type LinkedReport } from "./room-decision.js";
import { bindMembershipPeer, createSignedGroup, delegationApplies, groupFromRoot,
         MEMBERSHIP_RECEIPT, membershipScope, membershipSigner, mergeMembership, mergeMembershipSnapshot,
         nextMembershipAction, pruneDelegations, signedGroupId, type MembershipEvent } from "./group-membership.js";
import type { IdeationEvent } from "./sealed-ideation.js";
import { createRecorder, type Recorder } from "./record.js";
import { hashBlob, entryFromWire, sortEntries, findEntry, describeEntry, shortHash,
         putBytes, getBytes, dropBytes, heldHashes, availabilityOf, AVAILABILITY_MARK, atRisk,
         fmtSize as fmtFileSize,
         type LibraryEntry, type Availability } from "./library.js";
import { createLibraryFetch, FETCH_MAX, type LibraryFetch } from "./library-fetch.js";
import { LibraryProxyStore } from "./library-proxy.js";
import { createPalette, CMD_HELP, helpLines, type Palette } from "./palette.js";
import { createAttachments, renderMedia, type Attachments,
         type MediaAttachment, type MediaKind } from "./attachments.js";
import { openRholangEditor } from "./rholang-editor.js";
import { expandBareMacro, expandMacroProgram, lintRholang, macroMode,
         listMacros as listRholangMacros } from "./rholang-pipeline.js";
import { loadConfig as loadNodeConfig, saveConfig as saveNodeConfig, describeConfig as describeNodeConfig,
         migrateLegacyConfig, setDeployKey, clearDeployKey,
         generateKey as generateDeployKey, compressedPublicKeyOf, revAddressOf, nodeStatus, evalTerm, deployTerm,
         readResultsFresh, readName, deployFate, wrapProgram, powerboxNames, powerboxSpec,
         registryUriOf, powerboxUsed, DEFAULT_CONFIG as DEFAULT_NODE_CONFIG,
         readResult, readResultRecord, syncResultNonce, deployAnswer, deployVerdict,
         type NodeConfig } from "./rholang.js";
import { sha256 } from "@noble/hashes/sha2.js";
import { QosMemoryBytes, OpfsMemoryCache, RoomByteCache, objectIdentity } from "./qos-memory-bytes.js";
import { RholoRegistryMemory } from "./qos-memory-rholo.js";
import { opfsBlockDriver, zfaDriver, rholoStatusDriver, meshSocketDriver } from "./qos-device-host.js";
import { transcriptForSync, sanitizeTranscript, mergeTranscript, needsTimeMark, timeMarkText, findMentions,
         type TranscriptLine } from "./chat-view.js";
import { qucalcSearch, qucalcSolve,
         type SearchDone as QucalcSearchDone } from "./qucalc-search.js";
import * as wiki from "./wiki";
import { checkRoomName, slugify, findRoomBySlug, parseRoomHash, buildRoomHash,
         nameFromInvite, tierFromInvite, presetFromInvite, INVITE_PRESET_PARAM, INVITE_FORECAST_PARAM,
         forecastFromInvite, parseForecastMode, readRoomPreset, chooseOpeningForecast,
         type ForecastMode, type RoomPresetChoice, type RoomPreset, ROOM_NAME_MAX } from "./room-names.js";
import { decodeSetup, describeSetup, looksLikeSetup, setupLink, windowLabel, validWindow,
         DEFAULT_WINDOW, WINDOW_CHOICES, SETUP_PARAM, type RoomSetup } from "./room-setup.js";

// ---------------------------------------------------------------------------
// Room ID from URL hash: #/slug?room=cap:..., #room=cap:... (legacy), or a
// bare #/slug naming a room this browser has joined — else generate a new one.
//
// A room cap is a bearer capability: reading it IS joining. The address bar is
// therefore the leakiest surface in the app — it is in every screen share,
// every screenshot and every recording, and none of those look like handing the
// room away at the time. So the cap is taken back out of the address bar once
// the app has read it, and leaves this browser through the copy button instead.
//
// The room is not lost by hiding it: joined rooms are persisted under
// `qos-joined-rooms` and come back as tabs, and `/room ref` prints the URL.
// ---------------------------------------------------------------------------

const ACTIVE_ROOM_KEY = "qos-active-room";
/**
 * Keep the room cap out of the address bar — on every load, not only the first.
 * Hidden is the default: the address bar is in every screen share, so the
 * capability only goes back by an explicit reveal (👁 or `/room show`) and only
 * for this page. A remembered reveal would leave the cap in the address bar
 * for good — and before the reveal button was on screen at every Experience,
 * a stale "no" had no visible way back.
 */
let hideRoom = true;

// ---------------------------------------------------------------------------
// Room names — what a tab is called (room-names.ts)
//
// roomId → name, per browser (`qos-room-names`). A name is a label, never an
// authority: it rides an invite link as `name=` beside the cap so the joiner's
// tab reads the same, and its slug is what the address bar shows when the cap
// is hidden (`#/my-room`). Unique among the rooms this browser has joined.
// ---------------------------------------------------------------------------

const ROOM_NAMES_KEY = "qos-room-names";
const roomNames: Map<string, string> = (() => {
  try {
    const obj = JSON.parse(localStorage.getItem(ROOM_NAMES_KEY) || "{}");
    if (obj && typeof obj === "object") {
      return new Map(Object.entries(obj).filter((e): e is [string, string] => typeof e[1] === "string"));
    }
  } catch { /* corrupt store: start empty */ }
  return new Map<string, string>();
})();

function saveRoomNames(): void {
  try { localStorage.setItem(ROOM_NAMES_KEY, JSON.stringify(Object.fromEntries(roomNames))); }
  catch { /* storage refused: names last for this session */ }
}

function setRoomName(roomId: string, name: string | null): void {
  if (name) roomNames.set(roomId, name); else roomNames.delete(roomId);
  saveRoomNames();
}

/** Give a room that arrived without a name a sensible, unique local label. */
function ensureRoomNamed(roomId: string): void {
  if (roomNames.has(roomId)) return;
  const check = checkRoomName("My room", roomNames, roomId);
  setRoomName(roomId, check.ok ? check.name : (check.suggestion ?? "My room"));
}

// ---------------------------------------------------------------------------
// Experience tiers (tiers.ts) — Simple / Advanced / Expert.
//
// Resolved once at module load, before any other qos-* key is written, so the
// legacy-choice detection sees the browser as it was rather than as this visit
// is about to make it. A tier is presentation only; commands are never gated.
// ---------------------------------------------------------------------------

const settingsPrefs = new SettingsPreferences();
const initialExperience = settingsPrefs.loadExperience();
const initialAppearance = settingsPrefs.loadAppearance();
let experience: ExperienceState = initialExperience.experience;
// Appearance is a separate, orthogonal presentation layer (appearance.ts).
let appearance: AppearanceState = initialAppearance.appearance;
let settingsPrefsLoadError: string | null = initialExperience.error ?? initialAppearance.error ?? null;
let settings: SettingsHandle | null = null;

const ROOM_TIERS_KEY = "qos-room-tiers";
const roomTierSuggestions: Map<string, Tier> = (() => {
  try {
    const obj = JSON.parse(localStorage.getItem(ROOM_TIERS_KEY) || "{}");
    if (obj && typeof obj === "object") {
      const out = new Map<string, Tier>();
      for (const [id, v] of Object.entries(obj)) {
        const t = parseTier(v);
        if (t) out.set(id, t);
      }
      return out;
    }
  } catch { /* corrupt store: start empty */ }
  return new Map<string, Tier>();
})();

function saveRoomTierSuggestions(): void {
  try { localStorage.setItem(ROOM_TIERS_KEY, JSON.stringify(Object.fromEntries(roomTierSuggestions))); }
  catch { /* storage refused: the suggestion lasts for this session */ }
}

// Rooms an invite (or a started round) marked as "Decide together". Their
// invite links carry preset=decide, and a joiner is shown how the flow works.
const ROOM_PRESETS_KEY = "qos-room-presets";
const roomPresets: Map<string, RoomPresetChoice> = (() => {
  const out = new Map<string, RoomPresetChoice>();
  try {
    const obj = JSON.parse(localStorage.getItem(ROOM_PRESETS_KEY) || "{}");
    if (obj && typeof obj === "object" && !Array.isArray(obj)) {
      for (const [id, raw] of Object.entries(obj)) {
        const choice = readRoomPreset(raw);
        if (choice) out.set(id, choice);
      }
    }
  } catch { /* corrupt store: start empty */ }
  return out;
})();

function saveRoomPresets(): boolean {
  try {
    localStorage.setItem(ROOM_PRESETS_KEY, JSON.stringify(Object.fromEntries(roomPresets)));
    return true;
  } catch { return false; }
}

function forecastModeFor(roomId: string): ForecastMode {
  return roomPresets.get(roomId)?.forecast ?? "off";
}

/** A local opener preference; not a signed rule or a peer admission gate. */
function setRoomForecast(roomId: string, forecast: ForecastMode): boolean {
  roomPresets.set(roomId, { ...roomPresets.get(roomId), preset: "decide", forecast });
  return saveRoomPresets();
}

const DECIDE_WELCOME = "🤝 This room is set up to decide together. Click 🤝 Decide together below to pose a question: "
  + "everyone writes an idea privately, then all the ideas are revealed at once. Pick one and click propose (or ✋ Propose) "
  + "to test it: it is adopted as safe enough to try unless someone objects with a reason, and every reason stays on the record.";

/** Mark a room as Decide together; true the first time. */
function setRoomPreset(roomId: string, preset: RoomPreset): boolean {
  if (roomPresets.get(roomId)?.preset === preset) return false;
  roomPresets.set(roomId, { preset });
  saveRoomPresets();
  return true;
}

/** Adopt an invite's preset: remember it, suggest Simple, and return the welcome line once. */
function adoptInvitePreset(roomId: string, href: string): string | null {
  const preset = presetFromInvite(href);
  if (!preset) return null;
  if (!roomTierSuggestions.has(roomId)) {
    roomTierSuggestions.set(roomId, "simple");
    saveRoomTierSuggestions();
  }
  const first = setRoomPreset(roomId, preset);
  const suggested = forecastFromInvite(href, roomId);
  let note = first ? DECIDE_WELCOME : "";
  if (suggested && suggested !== forecastModeFor(roomId) &&
      confirm(`This invite suggests forecast mode "${suggested}" for rounds you open. Use this local preference for this room? It does not change anyone else's choices.`)) {
    const saved = setRoomForecast(roomId, suggested);
    note += ` Forecast preference: ${suggested}${saved ? "." : " (this session only)."}`;
  }
  return note.trim() || null;
}

function suggestedTierFor(roomId: string): Tier | null {
  return roomTierSuggestions.get(roomId) ?? null;
}

/** How long an objection window this browser opens for a proposal in this room. */
function objectionWindowFor(roomId: string): number {
  return roomPresets.get(roomId)?.objectionSeconds ?? DEFAULT_WINDOW;
}

// ---------------------------------------------------------------------------
// Room setups (room-setup.ts): how a room decides, as a link others can reuse
// ---------------------------------------------------------------------------

/** This room's setup, read from the preferences it is made of. */
function setupOf(roomId: string): RoomSetup {
  const out: RoomSetup = {};
  const name = roomNames.get(roomId);
  if (name) out.name = name;
  const tier = suggestedTierFor(roomId);
  if (tier) out.tier = tier;
  const preset = roomPresets.get(roomId);
  out.decide = !!preset;
  if (preset?.forecast) out.forecast = preset.forecast;
  if (preset?.objectionSeconds) out.objectionSeconds = preset.objectionSeconds;
  return out;
}

/**
 * Apply a setup to a room this browser has. Only local preferences change:
 * the Experience the room suggests, whether it opens on Decide together, and
 * the defaults for rounds this browser opens. The name is left alone (rename
 * is its own act). Returns true when the room has just become Decide together.
 */
function applySetupTo(roomId: string, setup: RoomSetup): boolean {
  if (setup.tier) roomTierSuggestions.set(roomId, setup.tier);
  else roomTierSuggestions.delete(roomId);
  saveRoomTierSuggestions();
  const wasDecide = roomPresets.has(roomId);
  if (setup.decide) {
    const choice: RoomPresetChoice = { preset: "decide" };
    if (setup.forecast && setup.forecast !== "off") choice.forecast = setup.forecast;
    if (setup.objectionSeconds && setup.objectionSeconds !== DEFAULT_WINDOW) choice.objectionSeconds = setup.objectionSeconds;
    roomPresets.set(roomId, choice);
  } else {
    roomPresets.delete(roomId);
  }
  saveRoomPresets();
  if (roomId === activeRoom?.roomId) updateShareLink();
  return !!setup.decide && !wasDecide;
}

function roomSetupLink(setup: RoomSetup): string {
  return setupLink(`${window.location.origin}${window.location.pathname}`, setup);
}

const SETUP_NOTE = "These are your own preferences for this room. They don't change anyone else's rules: "
  + "people who join are offered the Experience, and the objection window is written into each round you open, where everyone can see it.";

type SetupDialogMode =
  | { kind: "edit"; roomId: string }
  | { kind: "new"; setup: RoomSetup; dropped: string[] };

/**
 * The Room setup dialog: every choice a decision room has, as controls, so a
 * setup can be changed without a command. Editing saves to this room; "new"
 * (a pasted or opened setup link) creates a fresh room with whatever the form
 * says when Create is pressed. Copy setup link shares the form as it stands.
 */
function roomSetupDialog(mode: SetupDialogMode): void {
  const initial = mode.kind === "edit" ? setupOf(mode.roomId) : mode.setup;
  const overlay = document.createElement("div");
  overlay.className = "room-name-overlay";
  const card = document.createElement("div");
  card.className = "room-name-card room-setup-card";
  card.setAttribute("role", "dialog");
  card.setAttribute("aria-modal", "true");
  card.setAttribute("aria-label", "Room setup");
  const title = document.createElement("div");
  title.className = "room-name-title";
  title.textContent = mode.kind === "edit"
    ? `Room setup — ${roomDisplayName(mode.roomId)}`
    : "New room from a shared setup";
  card.appendChild(title);

  const field = (labelText: string, control: HTMLElement, id: string): HTMLElement => {
    const wrap = document.createElement("div");
    wrap.className = "room-setup-field";
    const lab = document.createElement("label");
    lab.className = "room-name-label";
    lab.textContent = labelText;
    lab.htmlFor = control.id = id;
    wrap.append(lab, control);
    card.appendChild(wrap);
    return wrap;
  };
  const select = (options: Array<[string, string]>): HTMLSelectElement => {
    const el = document.createElement("select");
    el.className = "room-name-input";
    for (const [value, text] of options) {
      const o = document.createElement("option");
      o.value = value; o.textContent = text;
      el.appendChild(o);
    }
    return el;
  };

  let nameInput: HTMLInputElement | null = null;
  if (mode.kind === "new") {
    nameInput = document.createElement("input");
    nameInput.type = "text";
    nameInput.className = "room-name-input";
    nameInput.maxLength = ROOM_NAME_MAX + 20;
    nameInput.autocomplete = "off";
    nameInput.spellcheck = false;
    const wanted = initial.name ?? "";
    const check = wanted ? checkRoomName(wanted, roomNames) : null;
    nameInput.value = check ? (check.ok ? check.name : (check.suggestion ?? "")) : "";
    nameInput.placeholder = "e.g. Design review";
    field("Room name", nameInput, "room-setup-name");
  }
  const tierSel = select([["", "Let each person choose"], ["simple", "Simple"], ["advanced", "Advanced"], ["expert", "Expert"]]);
  tierSel.value = initial.tier ?? "";
  field("Experience suggested to people who join", tierSel, "room-setup-tier");

  const decideWrap = document.createElement("label");
  decideWrap.className = "room-setup-check";
  const decideBox = document.createElement("input");
  decideBox.type = "checkbox";
  decideBox.id = "room-setup-decide";
  decideBox.checked = !!initial.decide;
  decideWrap.append(decideBox, document.createTextNode(" Open on Decide together (ideas → vote → objections → record)"));
  card.appendChild(decideWrap);

  const forecastSel = select([["off", "Don't ask for a prediction"], ["ask", "Ask for a private prediction"], ["required", "Require a private prediction"]]);
  forecastSel.value = initial.forecast ?? "off";
  field("When you open a round", forecastSel, "room-setup-forecast");

  const windowSel = select(WINDOW_CHOICES.map((c) => [String(c.seconds), c.label]));
  const startWindow = initial.objectionSeconds ?? DEFAULT_WINDOW;
  if (!WINDOW_CHOICES.some((c) => c.seconds === startWindow)) {
    const o = document.createElement("option");
    o.value = String(startWindow); o.textContent = windowLabel(startWindow);
    windowSel.appendChild(o);
  }
  windowSel.value = String(startWindow);
  field("Objection window for proposals", windowSel, "room-setup-window");

  const pasteInput = document.createElement("input");
  pasteInput.type = "text";
  pasteInput.className = "room-name-input";
  pasteInput.placeholder = "paste a setup link to fill in the choices above";
  pasteInput.autocomplete = "off";
  pasteInput.spellcheck = false;
  field("Start from someone else's setup (optional)", pasteInput, "room-setup-paste");

  const note = document.createElement("div");
  note.className = "room-name-preview room-setup-note";
  note.textContent = SETUP_NOTE;
  card.appendChild(note);
  const err = document.createElement("div");
  err.className = "room-name-error";
  err.setAttribute("role", "alert");
  if (mode.kind === "new" && mode.dropped.length) {
    err.textContent = `Some parts of the setup were not understood and were left out (${mode.dropped.join(", ")}). Reload to get the newest build if that looks wrong.`;
  }
  card.appendChild(err);

  const row = document.createElement("div");
  row.className = "room-name-row";
  const copyBtn = document.createElement("button");
  copyBtn.type = "button";
  copyBtn.className = "room-name-cancel room-setup-copy";
  copyBtn.textContent = "🔗 Copy setup link";
  const cancel = document.createElement("button");
  cancel.type = "button";
  cancel.className = "room-name-cancel";
  cancel.textContent = "Cancel";
  const ok = document.createElement("button");
  ok.type = "button";
  ok.className = "room-name-ok";
  ok.textContent = mode.kind === "edit" ? "Save" : "Create room";
  row.append(copyBtn, cancel, ok);
  card.appendChild(row);
  overlay.appendChild(card);
  document.body.appendChild(overlay);

  const readForm = (): RoomSetup => {
    const s: RoomSetup = {};
    const name = mode.kind === "edit" ? roomNames.get(mode.roomId) : nameInput?.value.trim();
    if (name) s.name = name;
    if (tierSel.value) s.tier = tierSel.value as RoomSetup["tier"];
    s.decide = decideBox.checked;
    if (s.decide) {
      if (forecastSel.value !== "off") s.forecast = forecastSel.value as RoomSetup["forecast"];
      const w = Number(windowSel.value);
      if (validWindow(w) && w !== DEFAULT_WINDOW) s.objectionSeconds = w;
    }
    return s;
  };
  const fill = (s: RoomSetup): void => {
    tierSel.value = s.tier ?? "";
    decideBox.checked = !!s.decide;
    forecastSel.value = s.forecast ?? "off";
    const w = String(s.objectionSeconds ?? DEFAULT_WINDOW);
    if (![...windowSel.options].some((o) => o.value === w)) {
      const o = document.createElement("option");
      o.value = w; o.textContent = windowLabel(Number(w));
      windowSel.appendChild(o);
    }
    windowSel.value = w;
    if (nameInput && !nameInput.value.trim() && s.name) {
      const c = checkRoomName(s.name, roomNames);
      nameInput.value = c.ok ? c.name : (c.suggestion ?? "");
    }
    sync();
  };
  const sync = (): void => {
    // A prediction and a window only mean something in a Decide-together room.
    forecastSel.disabled = windowSel.disabled = !decideBox.checked;
    if (nameInput) {
      const c = checkRoomName(nameInput.value, roomNames);
      ok.disabled = !c.ok;
      if (!c.ok && nameInput.value.trim()) err.textContent = c.error + (c.suggestion ? ` Try “${c.suggestion}”.` : "");
    }
  };

  let done = false;
  const close = (): void => {
    if (done) return;
    done = true;
    document.removeEventListener("keydown", onKey, true);
    overlay.remove();
  };
  const submit = (): void => {
    const setup = readForm();
    if (mode.kind === "edit") {
      const became = applySetupTo(mode.roomId, setup);
      close();
      addMessage("", "room setup saved: " + describeSetup(setup).filter((l) => !l.startsWith("Name:")).join(" · "), "system");
      if (became) addMessage("", DECIDE_WELCOME, "system");
      return;
    }
    const check = checkRoomName(nameInput?.value ?? "", roomNames);
    if (!check.ok) { err.textContent = check.error; nameInput?.focus(); return; }
    close();
    const roomId = createNamedRoom(check.name);
    const became = applySetupTo(roomId, setup);
    addMessage("", `created room “${check.name}” from a shared setup: `
      + describeSetup(setup).filter((l) => !l.startsWith("Name:")).join(" · ")
      + ". Change it any time from + ROOM → Room setup…, and Copy invite link to bring people in.", "system");
    if (became) addMessage("", DECIDE_WELCOME, "system");
  };
  const onKey = (e: KeyboardEvent): void => {
    if (e.key === "Escape") { e.preventDefault(); close(); }
    else if (e.key === "Enter" && e.target !== pasteInput) { e.preventDefault(); if (!ok.disabled) submit(); }
  };
  document.addEventListener("keydown", onKey, true);
  decideBox.addEventListener("change", sync);
  nameInput?.addEventListener("input", () => { err.textContent = ""; sync(); });
  const loadPasted = (): void => {
    const text = pasteInput.value.trim();
    if (!text) return;
    const d = decodeSetup(text);
    if (!d.ok) { err.textContent = d.error; return; }
    err.textContent = d.dropped.length ? `Left out what this build doesn't understand: ${d.dropped.join(", ")}.` : "";
    fill(d.setup);
    note.textContent = "Filled in from the pasted setup. Change anything, then " + (mode.kind === "edit" ? "Save." : "Create room.");
  };
  pasteInput.addEventListener("input", loadPasted);
  pasteInput.addEventListener("keydown", (e) => { if (e.key === "Enter") { e.preventDefault(); loadPasted(); } });
  copyBtn.addEventListener("click", () => {
    const url = roomSetupLink(readForm());
    void writeClipboard(url).then((copied) => {
      if (copied) {
        copyBtn.textContent = "✓ Copied — it holds no room key";
        setTimeout(() => { if (copyBtn.isConnected) copyBtn.textContent = "🔗 Copy setup link"; }, 2000);
      } else {
        err.textContent = "Copy was refused here. Select and copy this link: " + url;
      }
    });
  });
  cancel.addEventListener("click", close);
  ok.addEventListener("click", submit);
  overlay.addEventListener("click", (e) => { if (e.target === overlay) close(); });
  sync();
  setTimeout(() => { (nameInput ?? tierSel).focus(); }, 0);
}

/** A setup link or code arrived (pasted, typed or opened): offer a new room with it. */
function newRoomFromSetup(input: string): boolean {
  const d = decodeSetup(input);
  if (!d.ok) { addMessage("", `⚠ ${d.error}`, "system"); return false; }
  roomSetupDialog({ kind: "new", setup: d.setup, dropped: d.dropped });
  return true;
}

/**
 * Apply an experience everywhere: paint the DOM immediately, tell the palette,
 * refresh the empty-room welcome, and set the call layout, then commit through
 * the settings owner (versioned record + cross-tab rule). `persist` is false
 * during the one-time legacy chooser, whose dismissal/choice writes the choice.
 */
function applyExperience(exp: ExperienceState, persist = true): Promise<SettingsCommitResult> | void {
  experience = exp;
  applyExperienceToDocument(exp);
  // A tier change updates the effective style only while Follow is on; the
  // user's explicit style/scheme are never mutated here.
  applyAppearanceToDocument(appearance, exp.tier);
  const label = document.getElementById("settings-tier");
  if (label) label.textContent = tierLabel(exp.tier);
  calls?.setView(exp.tier === "simple" ? "speaker" : "grid");
  paintPending();
  palette?.refresh();
  refreshWelcome();
  if (persist) return settingsPrefs.commitExperience(exp);
}

/** Apply an appearance choice immediately, then commit through the owner. */
function applyAppearance(a: AppearanceState, persist = true): Promise<SettingsCommitResult> | void {
  appearance = a;
  applyAppearanceToDocument(a, experience.tier);
  if (persist) return settingsPrefs.commitAppearance(a);
}

/** What a tab, a list line or a message calls a room. */
function roomDisplayName(roomId: string): string {
  return roomNames.get(roomId) ?? shortId(roomId);
}

/**
 * Take the name an invite link carries for a room this browser has not named.
 * A name already used here by another room gets the suggested variant instead,
 * so names stay unique; returns a line saying so, or null.
 */
function adoptInviteName(roomId: string, invited: string | null): string | null {
  if (!invited || roomNames.has(roomId)) return null;
  const check = checkRoomName(invited, roomNames, roomId);
  if (check.ok) { setRoomName(roomId, check.name); return null; }
  if (check.suggestion) {
    setRoomName(roomId, check.suggestion);
    return `this browser already has a room named “${invited}” — calling the new one “${check.suggestion}” here (/room name to change it)`;
  }
  return null;
}

/** Said once the chat is up: the address bar named a room this browser doesn't know. */
let pendingRoomNotice: string | null = null;
/** The Decide-together welcome an invite link asked for, shown once the transcript exists. */
let presetNote: string | null = null;

function resolveRoomId(): string {
  const { slug, params } = parseRoomHash(window.location.hash);
  const existing = params.get("room");
  if (existing) return existing;
  const joined = loadJoinedRooms();
  // `#/my-room`: a room this browser has joined, by name. A slug is not a
  // capability, so one this browser doesn't know can't be opened — say so.
  if (slug) {
    const byName = findRoomBySlug(slug, roomNames);
    if (byName && joined.includes(byName)) return byName;
    pendingRoomNotice = `no room called “${slug}” in this browser — a name only opens rooms you've joined here; `
      + "to join someone else's, use their invite link (it carries the room capability)";
  }
  // No room in the URL is the ordinary case once the cap is hidden, so the
  // room you were last in has to be remembered somewhere else — otherwise a
  // reload would mint a fresh room and leave the real one as a stray tab.
  const last = localStorage.getItem(ACTIVE_ROOM_KEY);
  if (last && joined.includes(last)) return last;
  return generateCapability("room");
}

/** A setup link the page was opened with; its dialog opens once the page is up. */
let pendingSetupHref: string | null = null;

/** Resolve the room, then adopt an invite link's suggested Experience. */
function getRoomId(): string {
  const opened = parseRoomHash(window.location.hash).params;
  if (!opened.get("room") && opened.get(SETUP_PARAM)) pendingSetupHref = window.location.href;
  const id = resolveRoomId();
  const tier = tierFromInvite(window.location.hash);
  if (tier) {
    roomTierSuggestions.set(id, tier);
    saveRoomTierSuggestions();
  }
  presetNote = adoptInvitePreset(id, window.location.hash);
  return id;
}

/** The hash for a room: `#/slug` always (when named), plus name + cap unless hidden. */
function roomHash(roomId: string, withCap: boolean, suggestTier: Tier | null = null): string {
  const name = roomNames.get(roomId) ?? null;
  const params = new URLSearchParams();
  if (withCap) {
    if (name) params.set("name", name);
    params.set("room", roomId);
    if (suggestTier) params.set("tier", suggestTier);
    const preset = suggestTier ? roomPresets.get(roomId) : undefined;
    if (preset) {
      params.set(INVITE_PRESET_PARAM, preset.preset);
      if (preset.forecast) params.set(INVITE_FORECAST_PARAM, preset.forecast);
    }
  }
  return buildRoomHash(name ? slugify(name) : null, params);
}

/**
 * The address bar follows the active room — its name as a slug, and the cap
 * only when it isn't hidden. Always replaceState: switching rooms never reloads
 * the page or adds a history entry per tab click. When the cap is hidden this
 * is also the only record of which room that was.
 */
function syncRoomHash(): void {
  localStorage.setItem(ACTIVE_ROOM_KEY, activeRoom.roomId);
  const url = window.location.pathname + window.location.search + roomHash(activeRoom.roomId, !hideRoom);
  const current = window.location.pathname + window.location.search + window.location.hash;
  if (url !== current) history.replaceState(null, "", url);
}

function setHideRoom(on: boolean): void {
  hideRoom = on;
  syncRoomHash();
  updateShareLink();
}

// ---------------------------------------------------------------------------
// DOM refs
// ---------------------------------------------------------------------------

const sidebarEl       = document.getElementById("sidebar")!;
const overlayEl       = document.getElementById("sidebar-overlay")!;
const toggleBtn       = document.getElementById("sidebar-toggle") as HTMLButtonElement;
const successOpenBtn  = document.getElementById("success-open") as HTMLButtonElement;
const successDialog   = document.getElementById("success-dialog") as HTMLDialogElement;
const successContent  = document.getElementById("success-content") as HTMLDivElement;
const successCloseBtn = document.getElementById("success-close") as HTMLButtonElement;
const myNameEl        = document.getElementById("my-name") as HTMLInputElement;
const myIdEl          = document.getElementById("my-id")!;
const roomIdEl        = document.getElementById("room-id")!;
const appVersionEl    = document.getElementById("app-version");
// Build-time (vite.config.ts, QOS_SIGNAL_URL); the Render service when unset.
declare const __DEFAULT_SIGNAL__: string;
const DEFAULT_SIGNAL  = __DEFAULT_SIGNAL__;
/** `?signal=` configures the relay for this visit, including rooms created later. */
const BOOT_SIGNAL: string | null = (() => {
  try { return new URLSearchParams(window.location.search).get("signal")?.trim() || null; }
  catch { return null; }
})();
const signalUrlEl     = document.getElementById("signal-url") as HTMLInputElement;
const stunUrlEl       = document.getElementById("stun-url") as HTMLInputElement;
const connectBtn      = document.getElementById("connect-btn") as HTMLButtonElement;
const statusDot       = document.getElementById("status-dot")!;
const statusText      = document.getElementById("status-text")!;
const peerList        = document.getElementById("peer-list")!;
const peerCount       = document.getElementById("peer-count")!;
const roomProcessEl   = document.getElementById("room-process")!;
const messagesEl      = document.getElementById("messages")!;
const msgInput        = document.getElementById("msg-input") as HTMLInputElement;
const sendBtn         = document.getElementById("send-btn") as HTMLButtonElement;
const chatRow         = document.getElementById("chat-row") as HTMLDivElement;
const connectRow      = document.getElementById("connect-row") as HTMLDivElement;
const connectLineBtn  = document.getElementById("connect-line-btn") as HTMLButtonElement;
const shareLink       = document.getElementById("share-link") as HTMLAnchorElement;
const copyBtn         = document.getElementById("copy-btn") as HTMLButtonElement;
const hideBtn         = document.getElementById("hide-btn") as HTMLButtonElement;
const libraryListEl   = document.getElementById("library-list")!;
const libraryCountEl  = document.getElementById("library-count")!;
const libraryDropEl   = document.getElementById("library-drop");
const lemmaListEl     = document.getElementById("lemma-list")!;
const lemmaCountEl    = document.getElementById("lemma-count")!;
const currencyListEl  = document.getElementById("currency-list")!;
const currencyCountEl = document.getElementById("currency-count")!;
const noteListEl      = document.getElementById("note-list")!;
const noteCountEl     = document.getElementById("note-count")!;
const pollListEl      = document.getElementById("poll-list")!;
const pollCountEl     = document.getElementById("poll-count")!;
const tabListEl       = document.getElementById("tab-list")!;
const tabAddBtn       = document.getElementById("tab-add") as HTMLButtonElement;
const tabMenuEl       = document.getElementById("tab-menu") as HTMLDivElement;
const tabNewBtn       = document.getElementById("tab-new") as HTMLButtonElement;
const tabJoinBtn      = document.getElementById("tab-join") as HTMLButtonElement;
const tabEditBtn      = document.getElementById("tab-edit") as HTMLButtonElement;
const tabSetupBtn     = document.getElementById("tab-setup") as HTMLButtonElement | null;

// ---------------------------------------------------------------------------
// State
// ---------------------------------------------------------------------------

// Cross-room (per-device) state — same across every joined room.
let myName: string = localStorage.getItem("qos-name") ?? "";
type LogEntry = { who: string; cmd: string; arg: string; summary: string };
const sessionLog: LogEntry[] = [];
let dyncapState: DynCapState | null = null;            // seed + anchor + per-room seqs
// Incremented when the identity is replaced (/login). Inbound handlers capture
// it with their room context and discard results that resume after a change.
let identityEpoch = 0;
let signQueue: Promise<void> = Promise.resolve();      // serializes outbound signing

// Per-room types.
interface LemmaEntry { twists: string; who: string; cap?: string; dyncap?: DyncapField;
  /** The claim as a sentence, when the name is only a handle within it
   *  (`/lemma All men are @mortal` → name "mortal", text "All men are mortal").
   *  Absent when the name is the whole claim. Cosmetic — first-write-wins like
   *  `who`, never part of the immutability check (only `twists` is). */
  text?: string;
  /** True when this lemma is a closure discovered by `/search`, not a named claim
   *  someone wrote. Integer-named, so a re-run of the same search finds it already
   *  known rather than anonymous. Cosmetic only — otherwise a lemma like any other. */
  event?: boolean;
  /** A decision recorded with /decide or a closed poll's "Record this decision".
   *  Cosmetic like `event` — first-write-wins by name, never part of the
   *  immutability check (only `twists` is). Simple's Decisions list filters to
   *  these. */
  decision?: boolean }
interface NoteEntry { token: string; currency: string; denomination: number; receivedFrom?: string }
interface ReceiptEntry { token: string; currency: string; denomination: number; issuer: string }
interface RedemptionRecord { token: string; currency: string; denomination: number; redeemer: string; at: number }
interface KnownCurrency { currency: string; token: string; issuer: string; dyncap?: DyncapField }
interface LockedNote extends NoteEntry { proposalId: string; lockedAt: number }
// Issuer-declared terms for a note "series" (cap:note-<base>~<termsHash8>). Keyed
// by the full series id ("USD~a1b2") = a stamped note's `currency`. `dyncap`
// records the declaring issuer's anchor so a non-issuer can't rewrite the terms.
interface SeriesTerms { seriesKey: string; baseCurrency: string; termsHash: string; terms: string; issuer: string; dyncap?: DyncapField }
interface AcceptedTerms { termsHash: string; at: number }
type ProposalRole = "proposer" | "participant";
type ProposalStatus = "pending" | "accepted" | "rejected";
interface ProposalState {
  proposal: Proposal;
  role: ProposalRole;
  myStatus: ProposalStatus;
  acceptedBy: Map<string, string>;
}
interface ProbeWindow {
  open: boolean;
  observations: Observation[];
  contributors: Set<string>;
  timer: number | null;
}

// Per-room chat history so tab switching can replay the messages area.
type ChatKind = "peer" | "self" | "system";
interface ChatLine {
  from: string; text: string; kind: ChatKind; label?: string; media?: MediaAttachment; pollId?: string; groupId?: string; issueId?: string; estimateId?: string; delegationId?: string;
  /** A Federated Wiki page card: the key of the voice it opened on (wiki.ts). */
  wikiKey?: string;
  /** A decide-together card: `ideation:<round>` or `consent:<round>`. */
  decideKey?: string;
  /** When this browser saw it (epoch ms). Older saved lines have none and get no time mark. */
  at?: number;
  /** A conversation line (typed chat, ours or a peer's) — what `sync-chat` hands a joiner. */
  chat?: boolean;
  /** Merged from another peer's transcript: that peer's label, shown on hover. */
  via?: string;
}

// A persist request is an offer from another peer asking us to also store
// their lemma / currency declaration so the room's public state has more
// than one copy and survives any one peer leaving. Acceptance is explicit.
type PersistKind = "lemma" | "currency";
interface PersistRequest {
  id: string;
  kind: PersistKind;
  fromPeer: string;          // peerId of the asker
  fromName: string;          // display label for chat
  // Inline payload for the kind:
  lemmaName?: string;
  lemmaEntry?: LemmaEntry;
  currencyToken?: string;
  currencyEntry?: KnownCurrency;
}

const RDV_TIMEOUT_MS = 60_000;

// Each room is its own Markov blanket — independent state, independent
// dyncap chain trajectory (seqs tracked in dyncapState.seqByRoom), independent
// signaling/data-channel connection. RoomContext holds everything per-room.
/** A history a peer put on the table with /qlf-action. */
interface ActionProposal { twists: Uint8Array; at: number; }

interface RoomContext {
  roomId: string;
  syncBudget: SyncBudget;
  qpeer: QOSPeer | null;
  // posix-net (docs/connection.md "posix-net"): the socket macro layer for
  // this room's mesh. Live-session state only, like actionProposals/
  // rhoquHandlers below — sockets don't survive a reload, same as any other
  // open connection.
  posixNet: PosixNet | null;
  socketListeners: Map<string, { port: number; type: SocketType; unlisten: () => void }>;
  socketConns: Map<string, QosSocket>;
  // Peers + transport
  peers: Set<string>;
  peerNames: Map<string, string>;
  // Last-known display name per peer id — a sticky cache that, unlike peerNames,
  // is NEVER cleared on leave. So a flapping peer (e.g. an agent whose signaling
  // connection keeps dropping) keeps its label across reconnects even before its
  // re-sent `name` envelope arrives, instead of falling back to a raw hex id.
  lastKnownNames: Map<string, string>;
  // AI-agent role per peer id (e.g. "facilitator"), from the peer's `name`
  // envelope `agent` tag. Like lastKnownNames this is a STICKY cache — never
  // cleared on leave — so a flapping AI daemon keeps its 🤖 badge across
  // reconnect flaps, instead of decaying to an unlabelled peer while its
  // re-announced (and possibly briefly dyncap-refused) name envelope is in flight.
  peerAgents: Map<string, string>;
  pendingLeaves: Map<string, ReturnType<typeof setTimeout>>;
  pendingJoins: Map<string, ReturnType<typeof setTimeout>>;
  // Peers already reported as unreachable, so a full room says so once.
  unreachableWarned: Set<string>;
  /** peerId → when it first appeared, so "long enough to worry" is answerable. */
  peerSeenAt: Map<string, number>;
  // What the room has: the index (public, gossiped) and what this peer is
  // actually holding the bytes for (local — nobody else's business to be told
  // until they ask).
  libraryStore: Map<string, LibraryEntry>;
  /** Federated Wiki pages, every voice: `<scope>/<slug>` → entry (wiki.ts). Public, gossiped. */
  wikiStore: Map<string, wiki.WikiEntry>;
  /** Proposals to fold a fork into its canonical page, with their votes (wiki.ts). */
  wikiProposals: Map<string, wiki.WikiProposal>;
  heldFiles: Set<string>;
  /** hash → peers here who say they hold it. Live state: never persisted, and
   *  emptied of a peer the moment it leaves. */
  fileHolders: Map<string, Set<string>>;
  /** hash → when a holder was last seen, so "offline" and "gone" differ. */
  holderSeen: Map<string, number>;
  // Lemma + note stores (the public room knowledge)
  lemmaStore: Map<string, LemmaEntry>;
  currencyTokens: Map<string, string>;
  noteStore: Map<string, NoteEntry>;
  receiptStore: Map<string, ReceiptEntry>;
  redemptionsHonored: Map<string, RedemptionRecord>;
  knownCurrencies: Map<string, KnownCurrency>;
  // Note terms-series: issuer-declared terms (seriesKey -> SeriesTerms) and the
  // series this user has accepted (seriesKey -> AcceptedTerms).
  seriesTerms: Map<string, SeriesTerms>;
  acceptedTerms: Map<string, AcceptedTerms>;
  // Histories peers have proposed with /qlf-action, latest per peer. These are
  // what /coupling cuts: a peer's capability token is a random identity bearer
  // and says nothing about what that peer contributed, but a history someone
  // deliberately typed does. Live-session state, not persisted.
  actionProposals: Map<string, ActionProposal>;
  // Rendezvous
  lockedNotes: Map<string, LockedNote>;
  proposals: Map<string, ProposalState>;
  proposalTimers: Map<string, number>;
  // Dyncap chain state (receiver-side TOFU)
  dyncapChains: Map<string, ChainEntry>;
  // Discrepancy probe + losing-peers ignore set
  probe: ProbeWindow;
  ignoredForSync: Set<string>;
  // Channels this peer is subscribed to in this room — inbound channel-msg
  // envelopes on a subscribed name surface in chat; others are silently dropped.
  channelSubscriptions: Set<string>;
  // Inbound persist requests awaiting accept/reject. Each is a pending offer
  // from another peer asking us to also hold their state for cross-session
  // redundancy.
  pendingPersistRequests: Map<string, PersistRequest>;
  // RhoQu `on channel(x) { … }` handlers — fired when channel-msg envelopes
  // arrive on a matching channel name. Persisted in-memory only.
  rhoquHandlers: RhoQuOnHandler[];
  // Polls: the room's poll owner (persisted as one versioned record) and live
  // card DOM nodes (in-memory view state only).
  pollStore: PollStore;
  decisions: RoomDecisions;   // signed issues' records (#484 step 7)
  pollCards: Map<string, HTMLElement>;
  // The current group estimate (persisted per room under qos-estimate-<room>)
  // and its live card DOM node. One round at a time, like the probe window.
  estimateRound: EstimateRound | null;
  estimateCards: Map<string, HTMLElement>;
  delegations: DelegationBook;   // tasks and decisions handed to someone (#484)
  delegationCards: Map<string, HTMLElement>;
  ideation: IdeationCommand;
  consent: RoomConsent;
  evidence: DeliberationEvidence;
  // Governance: groupId -> Group (liquid-democracy groups; persisted).
  groupStore: Map<string, Group>;
  groupPeerKeys: Map<string, string>;
  // (Macros are NOT per-room — they are a per-browser store, `macroStore` below,
  //  contributed to every room the user joins. See `saveMacros`.)
  // Retraction tombstones: "<kind>:<id>" of removed gossiped items (poll/lemma)
  // so a peer's later sync-* can't heal them back. Persisted per room.
  retracted: Set<string>;
  // Chat history for this room (replayed on tab switch)
  chatLog: ChatLine[];
  // Persisted user-set name for this room's signaling connection (UI only)
  signalingUrl: string;
  // True if there's been activity since the user last viewed this tab.
  hasUnread: boolean;
  // True after the first successful signaling open for this room. Subsequent
  // reopens (reconnects) are silent so a flapping socket doesn't spam the log.
  hasJoinedOnce: boolean;
}

function createRoom(roomId: string): RoomContext {
  const ctx: RoomContext = {
    roomId,
    syncBudget: new SyncBudget(),
    qpeer: null,
    posixNet: null,
    socketListeners: new Map(),
    socketConns: new Map(),
    peers: new Set(),
    peerNames: new Map(),
    lastKnownNames: new Map(),
    peerAgents: new Map(),
    pendingLeaves: new Map(),
    pendingJoins: new Map(),
    unreachableWarned: new Set(),
    peerSeenAt: new Map(),
    libraryStore: new Map(),
    wikiStore: new Map(),
    wikiProposals: new Map(),
    heldFiles: new Set(),
    fileHolders: new Map(),
    holderSeen: new Map(),
    lemmaStore: new Map(),
    currencyTokens: new Map(),
    noteStore: new Map(),
    receiptStore: new Map(),
    redemptionsHonored: new Map(),
    knownCurrencies: new Map(),
    seriesTerms: new Map(),
    acceptedTerms: new Map(),
    actionProposals: new Map(),
    lockedNotes: new Map(),
    proposals: new Map(),
    proposalTimers: new Map(),
    dyncapChains: new Map(),
    probe: { open: false, observations: [], contributors: new Set(), timer: null },
    ignoredForSync: new Set(),
    channelSubscriptions: new Set(),
    pendingPersistRequests: new Map(),
    rhoquHandlers: [],
    pollStore: null as unknown as PollStore,
    decisions: new RoomDecisions(roomId, localStorage),
    pollCards: new Map(),
    estimateRound: loadEstimateRound(roomId),
    estimateCards: new Map(),
    delegations: loadDelegations(roomId),
    delegationCards: new Map(),
    ideation: new IdeationCommand(roomId, localStorage),
    consent: new RoomConsent(roomId, localStorage),
    evidence: new DeliberationEvidence(roomId, localStorage),
    groupStore: new Map(),
    groupPeerKeys: new Map(),
    retracted: new Set(),
    chatLog: loadChat(roomId),
    signalingUrl: BOOT_SIGNAL ?? DEFAULT_SIGNAL,
    hasUnread: false,
    hasJoinedOnce: false,
  };
  ctx.pollStore = new PollStore({
    roomId,
    storage: localStorage,
    onEffects: (effects, commit, event) => applyPollEffects(ctx, effects, commit, event),
  });
  // An anonymous round's commits and reveals go to its opener alone, never
  // broadcast: a broadcast would tell every peer whose record it is.
  ctx.ideation.direct = (peer, record) =>
    !!ctx.qpeer?.isReachable(peer) && ctx.qpeer.send(peer, { kind: "ideation-record", record });
  return ctx;
}

const rooms = new Map<string, RoomContext>();   // roomId → context (all joined rooms)
const syncThrottleNoted = new WeakMap<RoomContext, Map<string, number>>();
const syncLimitNoted = new WeakMap<RoomContext, Set<string>>();
function noteSyncLimit(ctx: RoomContext, kind: string): void {
  let seen = syncLimitNoted.get(ctx);
  if (!seen) syncLimitNoted.set(ctx, seen = new Set());
  if (seen.has(kind)) return;
  seen.add(kind);
  addMessage("", `  · local ${kind} store at sync limit — new snapshot entries refused`, "system");
}
// `activeRoom` is the room whose state is currently aliased into the module-
// level let bindings (lemmaStore, peers, …). It is set by setActiveRoom and
// temporarily swapped by inbound callbacks to point at the room that owns
// that callback's QOSPeer — so state mutations land in the right room even
// when the user is looking at a different tab.
let activeRoom!: RoomContext;
// `uiActiveRoom` is the tab the user is currently *looking at*. It only
// changes on switchToRoom. DOM-touching code checks `activeRoom ===
// uiActiveRoom` before painting; otherwise the active room is being mutated
// by a background callback and the user's screen should not flicker.
let uiActiveRoom!: RoomContext;

function isUiActive(): boolean { return activeRoom === uiActiveRoom; }

function markUnread(ctx: RoomContext): void {
  if (ctx === uiActiveRoom) return;
  if (ctx.hasUnread) return;
  ctx.hasUnread = true;
  renderTabs();
}

// Module-level aliases for the active room's state. Existing code paths read
// from these names; they are reassigned on `setActiveRoom` to point at the new
// active room. JavaScript looks up `let` bindings at call time, so all
// references see the active room's data automatically.
let qpeer: QOSPeer | null = null;
// Per-room `/qos` controller. It is created lazily once the dyncap identity is
// ready and dropped when that identity is replaced (a /login restore).
const qosCommands = new Map<string, QosCommand>();
// Capability negotiation is per connection, never inferred from a display name
// or persisted across rooms. Legacy peers ignore the extra name-envelope field.
const recoveryPeers = new WeakMap<QOSPeer, Set<string>>();
function supportsQosRecovery(peer: QOSPeer, target: string): boolean {
  return recoveryPeers.get(peer)?.has(target) === true;
}
// Personal goals belong to the dyncap identity, not the room. Recreated when
// /login replaces the identity; never written into room state.
let goalStore: GoalStore | null = null;
let goalStoreAnchor = "";
// Your own ratings (#484): per identity, one list for every room. Published
// ratings this browser has heard are kept per browser, each with its rater.
let ratingStore: RatingStore | null = null;
let ratingStoreAnchor = "";
let heardRatings: HeardStore | null = null;
let posixNet: PosixNet | null = null;
let socketListeners: Map<string, { port: number; type: SocketType; unlisten: () => void }> = new Map();
let socketConns: Map<string, QosSocket> = new Map();
let peers: Set<string> = new Set();
let peerNames: Map<string, string> = new Map();
let lastKnownNames: Map<string, string> = new Map();
// peerId -> agent role (e.g. "facilitator", "scribe") for peers that announced
// themselves as AI agents in their `name` envelope; used to flag them in the
// roster. Aliased per-room via setActiveRoom (like peerNames), and STICKY across
// leaves (see the RoomState field) so the 🤖 badge survives reconnect flaps.
let peerAgents: Map<string, string> = new Map();
let pendingLeaves: Map<string, ReturnType<typeof setTimeout>> = new Map();
let pendingJoins: Map<string, ReturnType<typeof setTimeout>> = new Map();
let unreachableWarned: Set<string> = new Set();
let peerSeenAt: Map<string, number> = new Map();
let libraryStore: Map<string, LibraryEntry> = new Map();
let wikiStore: Map<string, wiki.WikiEntry> = new Map();
let wikiProposals: Map<string, wiki.WikiProposal> = new Map();
let heldFiles: Set<string> = new Set();
let fileHolders: Map<string, Set<string>> = new Map();
let holderSeen: Map<string, number> = new Map();
let lemmaStore: Map<string, LemmaEntry> = new Map();
let currencyTokens: Map<string, string> = new Map();
let noteStore: Map<string, NoteEntry> = new Map();
let receiptStore: Map<string, ReceiptEntry> = new Map();
let redemptionsHonored: Map<string, RedemptionRecord> = new Map();
let knownCurrencies: Map<string, KnownCurrency> = new Map();
let seriesTerms: Map<string, SeriesTerms> = new Map();
let acceptedTerms: Map<string, AcceptedTerms> = new Map();
let lockedNotes: Map<string, LockedNote> = new Map();
let actionProposals: Map<string, ActionProposal> = new Map();
let proposals: Map<string, ProposalState> = new Map();
let proposalTimers: Map<string, number> = new Map();
let dyncapChains: Map<string, ChainEntry> = new Map();
let probe: ProbeWindow = { open: false, observations: [], contributors: new Set(), timer: null };
let ignoredForSync: Set<string> = new Set();
let channelSubscriptions: Set<string> = new Set();
let pendingPersistRequests: Map<string, PersistRequest> = new Map();
let rhoquHandlers: RhoQuOnHandler[] = [];
let pollStore!: PollStore;
let pollCards: Map<string, HTMLElement> = new Map();
let estimateRound: EstimateRound | null = null;
let estimateCards: Map<string, HTMLElement> = new Map();
let groupStore: Map<string, Group> = new Map();
// #291: transient, room-scoped explicit previews. Never persisted or auto-submitted.
type SuccessCharterV2 = Omit<SuccessCharter, "schema" | "version"> & {
  schema: "success-charter/2"; version: 2; charterRule: ReturnType<typeof parseCharterV2PreviewRule>;
};
type CharterPollEvidence = { yes:number; no:number; abstain:number; total:number; cast:number; eligible:number; quorumMet:boolean; ballotHash:string; electorateHash:string; weightHash:string };
type CharterV2Draft = {
  room: typeof activeRoom; charter: SuccessCharterV2; voters: string[];
  target: ReturnType<typeof charterPreviewTarget>;
  identity: Awaited<ReturnType<typeof readCharterPublicationIdentity>>;
  locator: string;
};
// A new selection invalidates any outstanding asynchronous preview.
const charterV2Selections = new Map<string, symbol>();
const charterV2Drafts = new Map<string, CharterV2Draft>();
const charterV2InFlight = new Set<string>();
// Macros are a per-BROWSER store, not per-room: a `+command` or `$name` you
// define (or pick up from a peer) follows you into every room. Loaded once at
// startup, contributed to each room via the join `sync-macros`.
const macroStore: Map<string, MacroDef> = new Map();
// Macro removal tombstones, also per-browser, so a `sync-macros` in another
// room can't heal back one you retracted.
const macroTombstones: Set<string> = new Set();
function isMacroTombstoned(name: string): boolean { return macroTombstones.has(String(name).toLowerCase()); }
function tombstoneMacro(name: string): void {
  macroTombstones.add(String(name).toLowerCase());
  try { localStorage.setItem("qos-macro-tombstones", JSON.stringify([...macroTombstones])); } catch { /* full/blocked */ }
}
function loadMacroTombstones(): void {
  try {
    const raw = localStorage.getItem("qos-macro-tombstones");
    if (raw) for (const n of JSON.parse(raw) as string[]) macroTombstones.add(String(n).toLowerCase());
  } catch { /* corrupt */ }
}
// groupId that /gov subcommands act on. Persisted per tab so it survives a
// reload (set via setFocusedGroup).
let focusedGroup: string | null = (() => { try { return sessionStorage.getItem("qos-focused-group"); } catch { return null; } })();
function setFocusedGroup(id: string): void {
  focusedGroup = id;
  try { sessionStorage.setItem("qos-focused-group", id); } catch { /* ignore */ }
}
let retracted: Set<string> = new Set();

function setActiveRoom(ctx: RoomContext): void {
  activeRoom = ctx;
  if (!rooms.has(ctx.roomId)) rooms.set(ctx.roomId, ctx);
  qpeer              = ctx.qpeer;
  posixNet           = ctx.posixNet;
  socketListeners    = ctx.socketListeners;
  socketConns        = ctx.socketConns;
  peers              = ctx.peers;
  peerNames          = ctx.peerNames;
  lastKnownNames     = ctx.lastKnownNames;
  peerAgents         = ctx.peerAgents;
  pendingLeaves      = ctx.pendingLeaves;
  pendingJoins       = ctx.pendingJoins;
  unreachableWarned  = ctx.unreachableWarned;
  peerSeenAt         = ctx.peerSeenAt;
  libraryStore       = ctx.libraryStore;
  wikiStore          = ctx.wikiStore;
  wikiProposals      = ctx.wikiProposals;
  heldFiles          = ctx.heldFiles;
  fileHolders        = ctx.fileHolders;
  holderSeen         = ctx.holderSeen;
  lemmaStore         = ctx.lemmaStore;
  currencyTokens     = ctx.currencyTokens;
  noteStore          = ctx.noteStore;
  receiptStore       = ctx.receiptStore;
  redemptionsHonored = ctx.redemptionsHonored;
  knownCurrencies    = ctx.knownCurrencies;
  seriesTerms        = ctx.seriesTerms;
  acceptedTerms      = ctx.acceptedTerms;
  lockedNotes        = ctx.lockedNotes;
  actionProposals    = ctx.actionProposals;
  proposals          = ctx.proposals;
  proposalTimers     = ctx.proposalTimers;
  dyncapChains       = ctx.dyncapChains;
  probe              = ctx.probe;
  ignoredForSync     = ctx.ignoredForSync;
  channelSubscriptions = ctx.channelSubscriptions;
  pendingPersistRequests = ctx.pendingPersistRequests;
  rhoquHandlers = ctx.rhoquHandlers;
  pollStore          = ctx.pollStore;
  pollCards          = ctx.pollCards;
  estimateRound      = ctx.estimateRound;
  estimateCards      = ctx.estimateCards;
  groupStore         = ctx.groupStore;
  // macroStore is per-browser, not aliased per room
  retracted          = ctx.retracted;
}

// Mutate both the active-room's qpeer and the module-level alias in lockstep.
// Used by connect() / disconnect to keep activeRoom.qpeer consistent.
function setQpeer(p: QOSPeer | null): void {
  qpeer = p;
  activeRoom.qpeer = p;
}

function setPosixNet(p: PosixNet | null): void {
  posixNet = p;
  activeRoom.posixNet = p;
}

function lemmaToCapToken(name: string, tw: Uint8Array): string {
  // The cap label sits between colons, so every character that could be a
  // separator — whitespace, punctuation, a colon from a decision sentence — is
  // folded to a dash. The name remains the identity; the label is cosmetic.
  const label = name.trim().replace(/[^A-Za-z0-9_-]+/g, "-").replace(/^-+|-+$/g, "") || "lemma";
  return `cap:${label}:${Array.from(tw).map(b => b.toString(16)).join("")}`;
}

// The next free integer lemma name — how a discovered closure ("event") is
// named, in discovery order. First-write-wins by name (like every lemma), so
// two peers running the same search converge (the service yields events in a
// deterministic order); two peers running different searches may briefly race a
// number, which the caller resolves by taking the next free one.
function nextEventNumber(): number {
  let max = 0;
  for (const k of lemmaStore.keys()) {
    if (/^\d+$/.test(k)) { const n = parseInt(k, 10); if (n > max) max = n; }
  }
  return max + 1;
}

/**
 * Record a decision as a room lemma. `/decide`, the Decision toolbar button and
 * a closed poll's "Record this decision" all come here.
 *
 * No twist grammar is exposed at Simple: the deterministic auto-allocation is
 * the same one `/lemma` uses, so every peer derives the same lemma from the same
 * sentence. First-write-wins by name; an existing non-decision lemma is refused.
 */
function recordDecision(
  text: string,
  explicitName?: string,
  sys: (t: string) => void = (t) => addMessage("", t, "system"),
): void {
  const statement = canonLemma(text);
  if (!statement) { sys("Give the decision a sentence."); return; }
  const name = explicitName ?? statement;
  const existing = lemmaStore.get(name);
  if (existing) {
    if (existing.decision) { sys(`already recorded: “${existing.text ?? name}”`); return; }
    sys(`a lemma named @[${name}] already exists — record this decision with different wording`);
    return;
  }
  const bytes = allocateTwists(name);
  const twistsStr = twistsToSymbolic(bytes);
  const check = resolveLemmaToBytes(twistsStr);
  if (!check) { sys("could not allocate a capability for that decision"); return; }
  const { balanced } = twistStats(check);
  const who = myName || (qpeer ? shortId(qpeer.peerId) : "local");
  const cap = balanced ? lemmaToCapToken(name, check) : undefined;
  lemmaStore.set(name, { twists: twistsStr, who, cap, text: statement, decision: true });
  sys(`decision recorded: “${statement}”`);
  signedBroadcast({ kind: "lemma", name, twists: twistsStr, cap, who, text: statement, decision: true });
  saveLemmas();
  renderLemmas();
}

function allocateTwists(name: string): Uint8Array {
  // Deterministic ZFA-balanced sequence: each char yields one pos + one neg twist.
  const result: number[] = [];
  for (const c of name) {
    const code = c.charCodeAt(0);
    result.push((code & 3) * 2);            // pos: 0, 2, 4, or 6
    result.push(((code >> 2) & 3) * 2 + 1); // neg: 1, 3, 5, or 7
  }
  return new Uint8Array(result);
}

function saveLemmas(): void {
  const data = Object.fromEntries([...lemmaStore.entries()].map(([k, v]) => [k, v]));
  saveCollection(localStorage, lemmasRecordSpec(activeRoom.roomId), data as Record<string, unknown>);
}

function loadLemmas(): void {
  const loaded = loadCollection(localStorage, lemmasRecordSpec(activeRoom.roomId), () => ({} as Record<string, unknown>));
  if (loaded.status === "ok") {
    for (const [name, entry] of Object.entries(loaded.value)) lemmaStore.set(name, entry as LemmaEntry);
    renderLemmas();
  } else if (loaded.status !== "empty") {
    console.warn(`[lemmas] record not loaded: ${loaded.status} — ${loaded.reason}`);
  }
}

function saveLibrary(): void {
  const bundle: LibraryBundle = {
    entries: Object.fromEntries(libraryStore.entries()),
    held: [...heldFiles],
    seen: Object.fromEntries(holderSeen),
  };
  saveLibraryBundle(localStorage, activeRoom.roomId, bundle);
}

function loadLibrary(): void {
  const loaded = loadLibraryBundle(localStorage, activeRoom.roomId);
  if (loaded.status === "ok") {
    for (const [hash, e] of Object.entries(loaded.value.entries)) {
      const entry = entryFromWire(e);
      if (entry && !isRetracted("library", hash)) libraryStore.set(hash, entry);
    }
    for (const h of loaded.value.held) heldFiles.add(h);
    for (const [h, t] of Object.entries(loaded.value.seen)) holderSeen.set(h, t);
  } else if (loaded.status !== "empty") {
    console.warn(`[library] record not loaded: ${loaded.status} — ${loaded.reason}`);
  }
  // What this browser holds is a claim about a disk, so ask the disk. Storage
  // can be cleared without the room being told, and claiming to hold bytes we
  // do not have is the one lie a library must not tell.
  void (async () => {
    const onDisk = new Set(await heldHashes());
    let changed = false;
    for (const h of [...heldFiles]) if (!onDisk.has(h)) { heldFiles.delete(h); changed = true; }
    if (changed) saveLibrary();
  })();
}

/**
 * How many copies of an entry are reachable, this one included.
 *
 * The number durability actually depends on: with no server, a file exists for
 * as long as somebody still has it.
 */
function copiesOf(hash: string): number {
  const others = [...(fileHolders.get(hash) ?? [])].filter((p) => peers.has(p)).length;
  return others + (heldFiles.has(hash) ? 1 : 0);
}

/** What can be had, for one entry, right now. */
function availabilityFor(hash: string): Availability {
  return availabilityOf(hash, heldFiles.has(hash),
    fileHolders.get(hash)?.size ?? 0, holderSeen.get(hash));
}

/** Tell the room what we are holding — or tell one peer, when they arrive. */
function announceHeld(to?: string): void {
  if (heldFiles.size === 0 && !to) return;
  const env = { kind: "library-have", hashes: [...heldFiles] };
  if (to) signedSend(to, env); else signedBroadcast(env);
}

/** A peer said what it holds. Availability is live state — replace, never merge. */
function noteHolder(peerId: string, hashes: unknown): void {
  const list = Array.isArray(hashes) ? hashes.filter((h): h is string => typeof h === "string") : [];
  for (const set of fileHolders.values()) set.delete(peerId);
  const now = Date.now();
  for (const hash of list.slice(0, 2000)) {
    const h = hash.toLowerCase();
    if (!/^[0-9a-f]{64}$/.test(h)) continue;
    let set = fileHolders.get(h);
    if (!set) { set = new Set(); fileHolders.set(h, set); }
    set.add(peerId);
    holderSeen.set(h, now);
  }
  saveLibrary();
  renderLibrary();
}

/** A peer left: it is holding nothing here any more. */
function forgetHolder(peerId: string): void {
  for (const set of fileHolders.values()) set.delete(peerId);
  renderLibrary();
}

/**
 * Record an entry, from wherever it came.
 *
 * First writer wins by hash, which needs no arbitration: the hash IS the
 * content, so two peers adding the same file agree by construction, and a
 * second entry for one hash can only differ in what it is called.
 */
function addLibraryEntry(raw: unknown): LibraryEntry | null {
  const entry = entryFromWire(raw);
  if (!entry || isRetracted("library", entry.hash)) return null;
  if (libraryStore.has(entry.hash)) return null;
  libraryStore.set(entry.hash, entry);
  saveLibrary();
  renderLibrary();
  return entry;
}

function saveGroups(): void {
  saveCollection(localStorage, groupsRecordSpec(activeRoom.roomId), Object.fromEntries(groupStore.entries()) as Record<string, unknown>);
  followGroupShares(activeRoom);
}

function loadGroups(): void {
  const loaded = loadCollection(localStorage, groupsRecordSpec(activeRoom.roomId), () => ({} as Record<string, unknown>));
  if (loaded.status === "empty") return;
  if (loaded.status !== "ok") { console.warn(`[groups] record not loaded: ${loaded.status} — ${loaded.reason}`); return; }
  try {
    const data = loaded.value as Record<string, Group>;
    let pinned = false;
    for (const [id, g] of Object.entries(data)) { groupStore.set(id, g); if (pinVoteWeights(g)) pinned = true; }
    if (pinned) saveGroups();
    // Ensure every group has a transcript card marker so it replays on reload —
    // groups created before card-replay shipped won't have one yet. Appended to
    // chatLog (not rendered here); applyActiveRoomToUI replays them.
    let added = false;
    for (const g of groupStore.values()) {
      if (!activeRoom.chatLog.some((l) => l.groupId === g.id && !l.issueId)) {
        activeRoom.chatLog.push({ from: g.creator, text: g.name, kind: "peer", groupId: g.id });
        added = true;
      }
      for (const iss of g.issues) {
        if (!activeRoom.chatLog.some((l) => l.groupId === g.id && l.issueId === iss.id)) {
          activeRoom.chatLog.push({ from: g.creator, text: iss.title, kind: "peer", groupId: g.id, issueId: iss.id });
          added = true;
        }
      }
    }
    if (added) { trimChatLog(activeRoom); saveChat(activeRoom); }
    renderGroups();
  } catch { /* ignore corrupt data */ }
}

// ---------------------------------------------------------------------------
// Macros — Interact2 `+commands` (macro-lang.js does the parsing and expanding)
//
// A definition is room state: signed with the author's dyncap, broadcast,
// replayed to whoever joins next, and tombstoned when retracted — the same
// shape as a lemma. That is the "group" tier of EIES's personal → group →
// system hierarchy, and it needs no node, no key and no chain to work.
// ---------------------------------------------------------------------------

interface MacroDef {
  name: string;                        // canonical, lowercased
  params: string[];                    // parameter names, without the `$`
  body: string;                        // `$param` sites unsubstituted
  doc: string;                         // the comment that followed the name
  kind: "command" | "rholang" | "text";
  author: string;                      // peerId of the definer
  authorLabel: string;
  at: number;
  // The author's dyncap ANCHOR, not their chain step. A reload mints a new
  // peerId but keeps the anchor, so this is what says "mine" after a restart —
  // and what a redefine or a retract from another peer has to match.
  anchor?: string;
}

const MACROS_KEY = "qos-macros";                 // per browser, not per room

function saveMacros(): void {
  try {
    localStorage.setItem(MACROS_KEY, JSON.stringify(Object.fromEntries(macroStore.entries())));
  } catch { /* storage full / blocked */ }
}

function loadMacros(): void {
  loadMacroTombstones();
  try {
    const raw = localStorage.getItem(MACROS_KEY);
    if (raw) {
      const data = JSON.parse(raw) as Record<string, MacroDef>;
      for (const [name, def] of Object.entries(data)) macroStore.set(name, def);
    }
    // One-time migration: earlier builds keyed macros per room. Fold every
    // `qos-macros-<roomId>` into the single store (newest `at` wins) and drop
    // the old keys.
    const legacy: string[] = [];
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i);
      if (k && k.startsWith("qos-macros-")) legacy.push(k);
    }
    for (const k of legacy) {
      try {
        const data = JSON.parse(localStorage.getItem(k) || "{}") as Record<string, MacroDef>;
        for (const [name, def] of Object.entries(data)) {
          const cur = macroStore.get(name);
          if (!cur || (def.at ?? 0) > (cur.at ?? 0)) macroStore.set(name, def);
        }
      } catch { /* skip */ }
      localStorage.removeItem(k);
    }
    if (legacy.length) saveMacros();
  } catch { /* corrupt */ }
  for (const n of [...macroStore.keys()]) if (isMacroTombstoned(n)) macroStore.delete(n);
  renderMacros();
}

/** The lookup `macro-lang` expands against — this browser's macros, by name. */
const macroLookup = (name: string): MacroDef | undefined => macroStore.get(String(name).toLowerCase());

// Retraction tombstones — "<kind>:<id>" of removed gossiped items.
function tombKey(kind: string, id: string): string { return `${kind}:${id}`; }
function isRetracted(kind: string, id: string): boolean { return retracted.has(tombKey(kind, id)); }
function markRetracted(kind: string, id: string): void { retracted.add(tombKey(kind, id)); saveRetracted(); }
function saveRetracted(): void {
  saveCollection(localStorage, retractedRecordSpec(activeRoom.roomId), [...retracted].map(String));
}
function loadRetracted(): void {
  const loaded = loadCollection(localStorage, retractedRecordSpec(activeRoom.roomId), () => [] as string[]);
  if (loaded.status === "ok") for (const k of loaded.value) retracted.add(String(k));
  else if (loaded.status !== "empty") console.warn(`[retracted] record not loaded: ${loaded.status} — ${loaded.reason}`);
}

/** Snapshot the note/obligation collections for the atomic ledger record. */
function noteLedgerSnapshot(): NoteLedgerState {
  return {
    currencies: Object.fromEntries(currencyTokens),
    notes: Object.fromEntries(noteStore),
    receipts: Object.fromEntries(receiptStore),
    redemptions: Object.fromEntries(redemptionsHonored),
    knownCurrencies: Object.fromEntries(knownCurrencies),
    seriesTerms: Object.fromEntries(seriesTerms),
    acceptedTerms: Object.fromEntries(acceptedTerms),
    lockedNotes: Object.fromEntries(lockedNotes),
  };
}

// One atomic record write for the note/obligation invariant bundle
// (`qos-note-ledger-<room>`), replacing the old eight-key sequence.
function saveNotes(): void {
  saveNoteLedger(localStorage, activeRoom.roomId, noteLedgerSnapshot());
}

// Probe state and channel subscriptions are separate cells with their own keys,
// not part of the note ledger's atomic unit.
function saveIgnoredSync(): void {
  saveCollection(localStorage, ignoredSyncRecordSpec(activeRoom.roomId), Array.from(ignoredForSync));
}

function saveChannelSubs(): void {
  saveCollection(localStorage, channelSubsRecordSpec(activeRoom.roomId), Array.from(channelSubscriptions));
}

function saveDyncap(ctx = activeRoom): void {
  if (dyncapState) localStorage.setItem("qos-dyncap-state", serializeState(dyncapState));
  saveCollection(localStorage, dyncapChainsRecordSpec(ctx.roomId), JSON.parse(serializeChain(ctx.dyncapChains)));
}

async function loadDyncap(): Promise<void> {
  const raw = localStorage.getItem("qos-dyncap-state");
  if (raw) {
    // Pass the active room id so legacy single-seq state migrates cleanly.
    const loaded = await deserializeState(raw, activeRoom.roomId);
    if (loaded) dyncapState = loaded;
  }
  if (!dyncapState) {
    dyncapState = await newDynCapState();
    localStorage.setItem("qos-dyncap-state", serializeState(dyncapState));
  }
}

// Sign-and-broadcast: enqueues the signing so seq order is preserved across
// concurrent outbound envelopes. Falls back to an unsigned send if dyncap
// hasn't been initialized yet (early-init edge cases).
function signedBroadcast(envelope: Record<string, unknown>): void {
  const ctx=activeRoom, peer=qpeer, identity=dyncapState;
  signQueue = signQueue.then(async () => {
    if(!peer||ctx.qpeer!==peer||dyncapState!==identity)return;
    if(!identity){peer.broadcast(envelope);return;}
    const dyncap=await signEnvelope(identity,ctx.roomId,envelope);
    if(ctx.qpeer!==peer||dyncapState!==identity)return;
    saveDyncap(ctx);
    peer.broadcast({...envelope,dyncap});
  }).catch(() => { /* swallow signing errors so the queue keeps moving */ });
}

function signedSend(peerId: string, envelope: Record<string, unknown>): boolean {
  // For direct sends we return synchronously (false if no peer/channel);
  // signing is queued and fires on the same channel.
  const ctx = activeRoom, peer = ctx.qpeer, identity = dyncapState;
  if (!peer) return false;
  signQueue = signQueue.then(async () => {
    if (!identity || dyncapState !== identity || ctx.qpeer !== peer) return;
    const dyncap = await signEnvelope(identity, ctx.roomId, envelope);
    if (dyncapState !== identity || ctx.qpeer !== peer) return;
    saveDyncap(ctx);
    peer.send(peerId, { ...envelope, dyncap });
  }).catch(() => { /* swallow */ });
  return true;
}

/// The per-room `/qos` controller. Its transport reads the room context's peer
/// at call time, so a reconnect does not leave it pointed at a dead socket;
/// `say` switches to the room that produced the line before writing it.
function qosCommandFor(ctx: RoomContext): QosCommand | null {
  if (!dyncapState) return null;
  const existing = qosCommands.get(ctx.roomId);
  if (existing) return existing;
  const journalAnchor=dyncapState.anchor;
  const journalScope=Array.from(sha256(new TextEncoder().encode(ctx.roomId)),b=>b.toString(16).padStart(2,"0")).join("");
  const journalKey="qos-journal-v1:"+journalAnchor+":"+journalScope;
  // The room-scoped origin-private byte cache is independent of the journal.
  const volatileCache=new RoomByteCache();
  const cmd = new QosCommand({
    loadJournal:()=>{const saved=localStorage.getItem(journalKey);return saved===null?null:JSON.parse(saved);},
    loadSnapshot:name=>{const snapKey="qos-journal-v1:"+journalAnchor+":"+journalScope+":snapshot:"+name;const raw=localStorage.getItem(snapKey);return raw===null?null:JSON.parse(raw);},
    saveSnapshot:(name,snapshot)=>{const snapKey="qos-journal-v1:"+journalAnchor+":"+journalScope+":snapshot:"+name;localStorage.setItem(snapKey,JSON.stringify(snapshot));},
    saveJournal:events=>{
      const encoded=JSON.stringify(events);
      if(encoded.length>2*1024*1024)throw new Error("local journal checkpoint limit");
      localStorage.setItem(journalKey,encoded);
    },
    memory:async()=>{
      const scope=await objectIdentity(new TextEncoder().encode(ctx.roomId));
      const cache=typeof navigator.storage?.getDirectory==="function"?new OpfsMemoryCache(scope):volatileCache;
      const config=loadNodeConfig();
      const network="node/"+await objectIdentity(new TextEncoder().encode(config.url.replace(/\/+$/,"")));
      const backend=new RholoRegistryMemory(network,config);
      return {service:new QosMemoryBytes(cache,[backend]),network};
    },
    deviceDriver:async descriptor=>{
      if(descriptor.kind==="opfs-block"&&typeof navigator.storage?.getDirectory==="function")return opfsBlockDriver(journalScope,descriptor.id);
      if(descriptor.kind==="zfa")return zfaDriver(achievesZfaPairwise,"qos-zfa-pairwise-wrapper");
      if(descriptor.kind==="rholo-status")return rholoStatusDriver(loadNodeConfig().url);
      // Never seize an active chat data channel, media track or socket.
      return null;
    },
    roomId: ctx.roomId,
    identity: dyncapState,
    transport: {
      broadcast: (data, opts) => { ctx.qpeer?.broadcast(data, opts); },
      send: (target, data, opts) => {
        const peer = ctx.qpeer;
        if (!peer) return false;
        if (typeof data === "object" && data !== null &&
            (data as {kind?: string}).kind === "qos-checkpoint" &&
            (!supportsQosRecovery(peer, target) || ctx.dyncapChains.get(target)?.contested !== false)) return false;
        return peer.send(target, data, opts);
      },
    },
    say: (text) => {
      const prev = activeRoom;
      setActiveRoom(ctx);
      try { addMessage("", text, "system"); } finally { setActiveRoom(prev); }
    },
    label: (source) => peerLabel(source),
    onSigned: () => {
      const prev = activeRoom;
      setActiveRoom(ctx);
      try { saveDyncap(); } finally { setActiveRoom(prev); }
    },
  });
  qosCommands.set(ctx.roomId, cmd);
  return cmd;
}

/// Run one QOS command through the signing queue. `/qos`, `/ps`, and `/kill`
/// share this path so they cannot race a chat broadcast for a dyncap seq.
function runQosCommand(text: string, label = "/qos", canDispatch?: () => boolean): Promise<string | void> {
  const room = activeRoom;
  if (!qpeer) { addMessage("", "not connected — connect first", "system"); return Promise.resolve(); }
  const qos = qosCommandFor(room);
  if (!qos) { addMessage("", "identity not ready yet — try again in a moment", "system"); return Promise.resolve(); }
  const run = signQueue.then(() => {
    if (canDispatch && !canDispatch()) throw new Error("RhoQu execution context changed before QOS dispatch");
    return qos.handle(text);
  });
  signQueue = run.then(() => undefined, () => undefined);
  void run.catch((e) => addMessage("", `⚠ ${label}: ${(e as Error)?.message ?? e}`, "system"));
  return run;
}

/// Lazily bind the personal goal store to the current dyncap identity. A
/// /login restore changes the anchor, so the old store is dropped, never reused.
function goalsForIdentity(): GoalStore | null {
  if (!dyncapState) return null;
  if (!goalStore || goalStoreAnchor !== dyncapState.anchor) {
    goalStore = new GoalStore(localStorage, dyncapState.anchor);
    goalStoreAnchor = dyncapState.anchor;
  }
  return goalStore;
}

/// Your own ratings, bound to this identity like goals. Ratings you already
/// gave with /gov trust in this room's groups are brought in by anchor.
function ratingsForIdentity(): RatingStore | null {
  if (!dyncapState) return null;
  if (!ratingStore || ratingStoreAnchor !== dyncapState.anchor) {
    ratingStore = new RatingStore(localStorage, dyncapState.anchor);
    ratingStoreAnchor = dyncapState.anchor;
  }
  const me = myPeerId();
  const entries: Array<{ anchor?: string; label: string; value: number; from: string }> = [];
  for (const g of groupStore.values()) {
    for (const [pid, value] of Object.entries(g.trustRatings?.[me] ?? {})) {
      const m = g.members[pid];
      if (m) entries.push({ anchor: m.anchor, label: m.label, value, from: `/gov trust in ${g.name}` });
    }
  }
  if (entries.length) ratingStore.importExisting(entries);
  return ratingStore;
}
function heardStore(): HeardStore {
  return heardRatings ??= new HeardStore(localStorage);
}
function myView() {
  const r = ratingsForIdentity();
  return viewOf(r?.list() ?? [], [...heardStore().list(), ...groupDecisionsHeard()], dyncapState?.anchor ?? "", groupMemberAnchors);
}
/** The anchors of a group's members: their ratings of the group don't set its weight (#484). */
function groupMemberAnchors(groupId: string): ReadonlySet<string> {
  const g = groupStore.get(groupId);
  return new Set(g ? Object.values(g.members).map((m) => m.anchor).filter((a): a is string => !!a) : []);
}
/**
 * Every group's decided ratings, as ratings the group gave (#484): a group is
 * rated like anyone, so what it decides counts in your view as far as your view
 * of the group earns — at most the group's own level − 1 — never more.
 */
function groupDecisionsHeard(): HeardRating[] {
  const out: HeardRating[] = [];
  for (const g of groupStore.values()) {
    const seen = new Set<string>();
    for (const i of [...g.issues].sort((a, b) => b.at - a.at)) {
      if (!i.subject) continue;
      const k = `${i.subject.kind}:${i.subject.id}`;
      if (seen.has(k)) continue;
      const d = decidedRating(g, i);
      if (!d) continue;
      seen.add(k);
      out.push({ ...i.subject, rater: g.id, raterKind: "group", raterLabel: g.name, value: d.value, at: i.at, room: activeRoom.roomId });
    }
  }
  return out;
}
/** A person to rate, by their identity. A peer whose identity isn't verified yet can't be rated. */
function personSubject(peerId: string): Subject | null {
  const anchor = dyncapChains.get(peerId)?.anchor;
  return anchor ? { kind: "person", id: anchor, label: peerLabel(peerId) } : null;
}
/**
 * What `/rate <target>` names: a person here, a file in the library, a group
 * or a lemma (`@name`). Null when nothing matches, rather than a guess.
 */
function ratingTarget(text: string): Subject | null | "unverified" {
  const t = text.trim(); if (!t) return null;
  if (t.startsWith("@")) {
    const name = t.slice(1); const e = lemmaStore.get(name);
    return e ? { kind: "claim", id: `lemma:${name}:${e.twists}`.slice(0, 200), label: `@${name}` } : null;
  }
  const pid = findPeerByName(t);
  if (pid && pid !== myPeerId()) return personSubject(pid) ?? "unverified";
  const g = [...groupStore.values()].find((x) => x.name.toLowerCase() === t.toLowerCase());
  if (g) return { kind: "group", id: g.id, label: g.name };
  const f = findEntry(libraryStore.values(), t);
  if (f) return { kind: "file", id: f.hash, label: f.name };
  return null;
}
function ratingSummary(s: Subject): string[] {
  const out = [`${s.label}: ${viewLine(myView(), s)}`];
  const mine = ratingsForIdentity()?.get(s);
  if (mine?.note) out.push(`  your note: ${mine.note}`);
  if (mine?.publishedTo?.includes(activeRoom.roomId)) out.push("  published here under your name");
  for (const h of heardStore().about(s).slice(0, 8)) {
    out.push(`  ${h.raterLabel}${h.bot ? " (bot)" : ""} published ${h.value}`);
  }
  for (const d of groupDecisionsOn(s)) {
    out.push(`  ${d.g.name} decided ${groupRatingText(d)}`);
  }
  return out;
}
function publishRating(s: Subject): boolean {
  const r = ratingsForIdentity()?.get(s); if (!r) return false;
  signedBroadcast({ kind: "rating-publish", subject: { kind: r.kind, id: r.id, label: r.label }, value: r.value, at: r.at });
  ratingsForIdentity()?.markPublished(s, activeRoom.roomId, true);
  return true;
}
function withdrawRating(s: Subject): void {
  signedBroadcast({ kind: "rating-withdraw", subject: { kind: s.kind, id: s.id, label: s.label }, at: Date.now() });
  ratingsForIdentity()?.markPublished(s, activeRoom.roomId, false);
}
/** Set (or clear) your rating; a rating published here is re-published, or withdrawn when cleared. */
function setMyRating(s: Subject, value: number, note?: string): void {
  const store = ratingsForIdentity(); if (!store) return;
  const wasHere = store.get(s)?.publishedTo?.includes(activeRoom.roomId) ?? false;
  store.set(s, value, note);
  if (wasHere) { if (value === 0) withdrawRating(s); else publishRating(s); }
}

/** Rate something from where you see it: six buttons, a private note, and publish. */
function rateDialog(s: Subject): void {
  const overlay = document.createElement("div");
  overlay.className = "qos-dialog-overlay";
  overlay.dataset.confirmDialog = "true";
  overlay.dataset.rateDialog = "true";
  const card = document.createElement("div"); card.className = "qos-dialog";
  const h = document.createElement("div"); h.className = "qos-dialog-title"; h.textContent = `Rate ${s.label}`;
  const body = document.createElement("div"); body.className = "qos-dialog-body"; body.style.whiteSpace = "pre-wrap";
  const note = document.createElement("input"); note.type = "text"; note.placeholder = "private note (only you see it)";
  note.style.cssText = "width:100%;margin-bottom:10px;padding:6px 8px;box-sizing:border-box;";
  const pub = document.createElement("label"); pub.style.cssText = "display:block;margin-bottom:10px;";
  const pubBox = document.createElement("input"); pubBox.type = "checkbox";
  pub.append(pubBox, document.createTextNode(" Publish to this room under my name"));
  const stars = document.createElement("div"); stars.className = "qos-dialog-row"; stars.style.flexWrap = "wrap";
  const close = () => { document.removeEventListener("keydown", onKey, true); overlay.remove(); };
  const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") { e.preventDefault(); close(); } };
  const paint = () => {
    const mine = ratingsForIdentity()?.get(s);
    body.textContent = ratingSummary(s).join("\n") +
      "\nYour rating is private until you publish it. It changes no vote and lets nobody in.";
    if (document.activeElement !== note) note.value = mine?.note ?? "";
    pubBox.checked = mine?.publishedTo?.includes(activeRoom.roomId) ?? false;
    pubBox.disabled = !mine;
    stars.innerHTML = "";
    for (let v = 0; v <= RATING_MAX; v++) {
      const b = document.createElement("button");
      b.textContent = v === 0 ? "Clear" : "★".repeat(v);
      b.title = v === 0 ? "clear your rating" : `rate ${v} of ${RATING_MAX}`;
      b.className = (mine?.value ?? 0) === v ? "qos-dialog-primary" : "qos-dialog-secondary";
      b.addEventListener("click", () => { setMyRating(s, v, note.value); paint(); refreshRatingMarks(); });
      stars.appendChild(b);
    }
  };
  note.addEventListener("change", () => { const r = ratingsForIdentity()?.get(s); if (r) setMyRating(s, r.value, note.value); });
  pubBox.addEventListener("change", () => {
    if (pubBox.checked) publishRating(s); else withdrawRating(s);
    paint();
  });
  const done = document.createElement("button"); done.textContent = "Done"; done.className = "qos-dialog-secondary";
  done.addEventListener("click", close);
  // Ask a group you belong to (#484 step 5): its rating is the group's only once its vote closes.
  const ask = document.createElement("div"); ask.className = "qos-dialog-row"; ask.style.flexWrap = "wrap";
  const mine = [...groupStore.values()].filter((g) => isMember(g, myPeerId(), dyncapState?.anchor) && !(s.kind === "group" && s.id === g.id));
  for (const g of mine.slice(0, 4)) {
    const b = document.createElement("button"); b.className = "qos-dialog-secondary"; b.dataset.askGroup = g.id;
    b.textContent = `Ask ${g.name} to rate this`;
    b.title = "opens a group vote with star options; when it closes, the root mean square of the stars is the group's rating";
    b.addEventListener("click", () => { govOpenRating(g, s); close(); });
    ask.appendChild(b);
  }
  const row = document.createElement("div"); row.className = "qos-dialog-row"; row.appendChild(done);
  card.append(h, body, stars, note, pub, ...(mine.length ? [ask] : []), row);
  overlay.appendChild(card);
  overlay.addEventListener("click", (e) => { if (e.target === overlay) close(); });
  document.body.appendChild(overlay);
  document.addEventListener("keydown", onKey, true);
  paint();
}
/** A small ★ that opens the rating dialog, showing your view's level when there is one. */
function rateButton(s: Subject | null, unverifiedTitle = "this person's identity isn't verified yet"): HTMLButtonElement {
  const b = document.createElement("button");
  b.className = "row-rate";
  b.dataset.rate = "true";
  const level = s ? myView().get(subjectKey(s))?.level ?? 0 : 0;
  b.textContent = level ? `★${level}` : "☆";
  b.title = s ? (level ? `your view: ${viewLine(myView(), s)} — click to rate` : `not rated yet — click to rate ${s.label}`) : unverifiedTitle;
  b.disabled = !s;
  b.addEventListener("click", (e) => { e.stopPropagation(); if (s) rateDialog(s); });
  return b;
}
function refreshRatingMarks(): void { renderPeers(); renderLibrary(); }

// This panel intentionally reads the existing GoalStore and active-room /gov
// objects only. It never signs, broadcasts, or persists a second group model.
function refreshSuccessPanel(): void {
  if (!successDialog.open) return;
  const goals = goalsForIdentity();
  if (!goals) {
    successContent.textContent = "Identity is not ready yet.";
    return;
  }
  renderSuccessPanel(successContent,
    successSnapshot(
      goals.list(), [...groupStore.values()], goals.listHabits(), goals.listReviews(),
    ), {
      addGoal(text, priority) {
        goalsForIdentity()?.add(text, priority);
        refreshSuccessPanel();
      },
      completeGoal(id) {
        goalsForIdentity()?.complete(id);
        refreshSuccessPanel();
      },
      addHabit(text, cadence) {
        goalsForIdentity()?.addHabit(text, cadence);
        refreshSuccessPanel();
      },
      tickHabit(id) {
        goalsForIdentity()?.checkInHabit(id);
        refreshSuccessPanel();
      },
      recordReview(text) {
        goalsForIdentity()?.recordReview(text);
        refreshSuccessPanel();
      },
      openGroup(id) {
        successDialog.close();
        const group = groupStore.get(id);
        if (group) showGroupCard(group);
      },
    });
}

/// Verify an inbound envelope's dyncap if present. Returns a status string for
/// chat display (empty when no dyncap was carried). On fork detection, the
/// affected peer is flagged contested and the user is notified.
async function verifyDyncapIfPresent(from: string, d: Record<string, unknown>): Promise<string> {
  const raw = d.dyncap;
  if (!raw || typeof raw !== "object") return "";
  const dyncap = raw as DyncapField;
  const prior = dyncapChains.get(from);
  const result: VerifyResult = await verifyEnvelope(prior, activeRoom.roomId, d, dyncap);
  switch (result.kind) {
    case "ok":
    case "tofu":
      dyncapChains.set(from, result.entry);
      saveDyncap();
      return result.kind === "tofu" ? "  · dyncap anchor pinned (TOFU)" : "";
    case "anchor-mismatch":
      addMessage("", `  ⚠ dyncap anchor mismatch from ${peerLabel(from)}  expected: ${prior?.anchor.slice(0,16)}…  got: ${dyncap.anchor.slice(0,16)}…`, "system");
      return "  · refused: anchor mismatch";
    case "fork": {
      const entry = prior ? { ...prior, contested: true } : prior;
      if (entry) { dyncapChains.set(from, entry); saveDyncap(); }
      addMessage("", `  ⚠ dyncap FORK detected for ${peerLabel(from)} at seq ${result.seq} — identity contested`, "system");
      return "  · refused: fork";
    }
    case "replay":
      return "  · refused: replay";
    case "invalid":
      return `  · refused: invalid dyncap (${result.reason})`;
  }
}

// ---------------------------------------------------------------------------
// Probe window — joiner-local majority resolution of state discrepancies
// ---------------------------------------------------------------------------

function openProbeWindow(): void {
  if (probe.open) return;
  probe = { open: true, observations: [], contributors: new Set(), timer: null };
  const ctx=activeRoom;
  probe.timer = setTimeout(()=>inRoom(ctx,closeProbeWindow), PROBE_WINDOW_MS) as unknown as number;
}

function recordSyncObservations(from: string, lemmas: Array<{ name?: string; twists?: string; cap?: string; who?: string }>,
                                currencies: Array<{ currency?: string; token?: string; issuer?: string }>): void {
  if (!probe.open) return;
  if (probe.contributors.size >= SAMPLE_SIZE && !probe.contributors.has(from)) return;
  probe.contributors.add(from);
  // Weight by sender's dyncap chain depth; fresh peers get the minimum.
  const weight = Math.max(1, dyncapChains.get(from)?.lastSeq ?? 1);
  for (const e of lemmas) {
    if (!e.name || !e.twists || probe.observations.length>=SYNC_LIMITS.probeEntries) continue;
    const value=normalizeValue({twists:e.twists,cap:e.cap??null},[]);
    if(probe.observations.some(o=>o.peer===from&&o.storeName==="lemmas"&&o.key===e.name&&o.value===value))continue;
    probe.observations.push({
      storeName: "lemmas",
      key: e.name,
      value,
      peer: from,
      weight,
    });
  }
  for (const e of currencies) {
    if (!e.currency || !e.token || probe.observations.length>=SYNC_LIMITS.probeEntries) continue;
    const value=normalizeValue({currency:e.currency,issuer:e.issuer??null},[]);
    if(probe.observations.some(o=>o.peer===from&&o.storeName==="currencies"&&o.key===e.token&&o.value===value))continue;
    probe.observations.push({
      storeName: "currencies",
      key: e.token,
      value,
      peer: from,
      weight,
    });
  }
  if (probe.contributors.size >= SAMPLE_SIZE) closeProbeWindow();
}

function closeProbeWindow(): void {
  if (!probe.open) return;
  probe.open = false;
  if (probe.timer !== null) { clearTimeout(probe.timer); probe.timer = null; }

  const discrepancies = findDiscrepancies(probe.observations);
  if (discrepancies.length === 0) return;

  let applied = 0;
  const lemmaBudget=syncStoreBudget(lemmaStore),currencyBudget=syncStoreBudget(knownCurrencies);
  for (const d of discrepancies) {
    const leader = d.observations[0];
    const tally = `weight ${leader.weight} vs ${d.observations.slice(1).map(o => o.weight).join(", ")} · ${leader.count} vs ${d.observations.slice(1).map(o => o.count).join(", ")} peers`;
    if (d.winner === null) {
      // No supermajority. Surface the disagreement; do not modify local state.
      signedBroadcast({
        kind: "state-discrepancy",
        storeName: d.storeName,
        key: d.key,
        observations: d.observations,
        winner: null,
        totalWeight: d.totalWeight,
      });
      addMessage("", `⚠ state discrepancy on ${d.storeName}/${d.key} — contested (no supermajority by weight); keeping local value`, "system");
      addMessage("", `  · ${tally}`, "system");
      continue;
    }
    const winner = JSON.parse(d.winner) as Record<string, unknown>;
    if (d.storeName === "lemmas") {
      const existing = lemmaStore.get(d.key);
      if(!existing||isRetracted("lemma",d.key))continue;
      const expectedValue = existing ? normalizeValue({ twists: existing.twists, cap: existing.cap ?? null }, []) : null;
      if (expectedValue !== d.winner) {
        const entry={
          twists: String(winner.twists ?? ""),
          who: existing.who,
          cap: winner.cap === null ? undefined : winner.cap as string | undefined,
          dyncap: existing.dyncap,
        };
        if(!lemmaBudget(d.key,entry,true))continue;
        lemmaStore.set(d.key,entry);
        applied++;
      }
    } else {
      const existing = knownCurrencies.get(d.key);
      if(!existing)continue;
      const expectedValue = existing ? normalizeValue({ currency: existing.currency, issuer: existing.issuer ?? null }, []) : null;
      if (expectedValue !== d.winner) {
        const entry={
          currency: String(winner.currency ?? ""),
          token: d.key,
          issuer: String(winner.issuer ?? "(majority)"),
          dyncap: existing.dyncap,
        };
        if(!currencyBudget(d.key,entry,true))continue;
        knownCurrencies.set(d.key,entry);
        applied++;
      }
    }
    signedBroadcast({
      kind: "state-discrepancy",
      storeName: d.storeName,
      key: d.key,
      observations: d.observations,
      winner: winner,
      totalWeight: d.totalWeight,
    });
    addMessage("", `⚠ state discrepancy on ${d.storeName}/${d.key} — applied majority view (${tally})`, "system");
  }

  // Losing nodes are ignored: their future sync envelopes are dropped.
  const losers = losingPeersIn(discrepancies);
  if (losers.size > 0) {
    for (const peer of losers) {
      ignoredForSync.add(peer);
      addMessage("", `  · ignoring future sync from ${peerLabel(peer)} (losing observer)`, "system");
    }
  }

  if (losers.size > 0) saveIgnoredSync();
  if (applied > 0) {
    saveLemmas();
    saveNotes();
    renderLemmas();
    renderNotes();
  }
}

function loadNotes(): void {
  const room = activeRoom.roomId;
  const loaded = loadNoteLedger(localStorage, room);
  if (loaded.status === "ok" || loaded.status === "empty") {
    const state = loaded.state;
    for (const [k, v] of Object.entries(state.currencies)) currencyTokens.set(k, v);
    for (const [k, v] of Object.entries(state.notes)) noteStore.set(k, v as NoteEntry);
    for (const [k, v] of Object.entries(state.receipts)) receiptStore.set(k, v as ReceiptEntry);
    for (const [k, v] of Object.entries(state.redemptions)) redemptionsHonored.set(k, v as RedemptionRecord);
    for (const [k, v] of Object.entries(state.knownCurrencies)) knownCurrencies.set(k, v as KnownCurrency);
    for (const [k, v] of Object.entries(state.seriesTerms)) seriesTerms.set(k, v as SeriesTerms);
    for (const [k, v] of Object.entries(state.acceptedTerms)) acceptedTerms.set(k, v as AcceptedTerms);
    for (const [k, v] of Object.entries(state.lockedNotes)) lockedNotes.set(k, v as LockedNote);
  } else {
    // Quarantined/newer/unavailable: surfaces stay empty but the failure is visible.
    console.warn(`[notes] ledger for room ${shortId(room)} not loaded: ${loaded.status} — ${loaded.reason}`);
  }
  // Dyncap chain state (per-room)
  const chainsLoaded = loadCollection(localStorage, dyncapChainsRecordSpec(room), () => ({} as Record<string, unknown>));
  if (chainsLoaded.status === "ok") {
    for (const [k, v] of deserializeChain(JSON.stringify(chainsLoaded.value))) dyncapChains.set(k, v);
  } else if (chainsLoaded.status !== "empty") {
    console.warn(`[dyncap] chain record not loaded: ${chainsLoaded.status} — ${chainsLoaded.reason}`);
  }
  // Ignored-for-sync peers (per-room): peers whose snapshots lost a vote.
  const ignored = loadCollection(localStorage, ignoredSyncRecordSpec(room), () => [] as string[]);
  if (ignored.status === "ok") for (const p of ignored.value) ignoredForSync.add(p);
  // Channel subscriptions (per-room).
  const chan = loadCollection(localStorage, channelSubsRecordSpec(room), () => [] as string[]);
  if (chan.status === "ok") for (const n of chan.value) channelSubscriptions.add(n);
  // Migration: seed knownCurrencies from currencies I issue if the registry is empty.
  if (knownCurrencies.size === 0 && currencyTokens.size > 0) {
    const me = myName || "you";
    for (const [currency, token] of currencyTokens) {
      knownCurrencies.set(token, { currency, token, issuer: me });
    }
    saveNotes();
  }
  renderNotes();
}

// ---------------------------------------------------------------------------
// UI helpers
// ---------------------------------------------------------------------------

function setStatus(state: "disconnected" | "connecting" | "connected", label: string): void {
  if (!isUiActive()) return;
  statusDot.className = `status-dot ${state === "disconnected" ? "" : state}`;
  statusText.textContent = label;
  // The colour comes from the scheme tokens; the state is the only thing set here.
  statusText.dataset.state = state;
}

// "connected · N peers" — the live count lets you watch peers drop and reconnect
// (e.g. after a tab switch) instead of a static "connected".
/**
 * The ICE servers this browser uses, per device rather than per room.
 *
 * Kept here rather than in `peer.ts` because it is a preference: whose relay a
 * connection may pass through is a decision, and the peer transport should not
 * be the thing that holds it.
 */
const ICE_KEY = "qos-ice";
/**
 * The last `/ice test` result, kept so it can be read again.
 *
 * A diagnostic is only useful once somebody else has read it, and on a phone
 * the lines are easy to lose — a scroll, a tab, a keyboard opening. Stored per
 * device rather than in the transcript so it survives whatever closed it.
 */
const ICE_TEST_KEY = "qos-ice-last";

function loadIceServers(): RTCIceServer[] {
  try {
    const raw = localStorage.getItem(ICE_KEY);
    if (!raw) return DEFAULT_ICE;
    const list = JSON.parse(raw) as RTCIceServer[];
    return Array.isArray(list) && list.length ? list : DEFAULT_ICE;
  } catch { return DEFAULT_ICE; }
}

function saveIceServers(list: RTCIceServer[] | null): void {
  if (list) localStorage.setItem(ICE_KEY, JSON.stringify(list));
  else localStorage.removeItem(ICE_KEY);
}

/** What a connection may use: what `/ice` holds, with the sidebar's STUN first. */
function iceServersFor(stun: string): RTCIceServer[] {
  const saved = loadIceServers();
  if (!stun) return saved;
  return [{ urls: stun }, ...saved.filter((s) => JSON.stringify(s.urls) !== JSON.stringify(stun))];
}

/**
 * Whether `connect()` fetches a relay from the signaling server by default.
 *
 * Chat surviving over the flood overlay used to hide that calls need this: a
 * data-channel message can flood peer-to-agent-to-peer with no direct link,
 * but a MediaStreamTrack cannot — a call between two peers who can't form a
 * direct connection (symmetric NAT, mobile CGNAT, a NAT'd container) produced
 * no video at all, silently (quantum-os#126). Default on, because that is the
 * common case this tool is actually for, not the exception. `/ice auto off`
 * opts out — the credential is short-lived and Cloudflare-minted per fetch
 * (see fetchAutoTurn), but whose machine your media passes through even
 * briefly is still a decision, same reasoning as `/ice turn` never being
 * silently defaulted before this.
 */
const ICE_AUTO_KEY = "qos-ice-auto";
function autoTurnEnabled(): boolean {
  return localStorage.getItem(ICE_AUTO_KEY) !== "off";
}

/**
 * Fetch a short-lived TURN relay from the signaling server's own `GET /turn`
 * — never from Cloudflare directly, and the master API token never reaches
 * this browser, only a credential Cloudflare itself mints and expires (see
 * `packages/signaling/src/turn.ts`). Same-origin as the room's own signaling
 * connection, so no separate config; derived by swapping the ws(s):// scheme
 * for http(s)://.
 *
 * Best-effort and bounded: any failure (offline, CORS, a signaling deploy with
 * no TURN_KEY_* set, a slow cold start) returns `[]` rather than throwing or
 * hanging `connect()` — a room with no relay configured must still connect
 * peers who don't need one, which is most peers most of the time.
 */
/** The signaling server re-mints the TURN credential hourly against a 24h
 *  Cloudflare TTL, so a value cached for ~45 min is always still valid. Caching
 *  it means a reconnect (a flaky link can produce many) does not re-hit `/turn`
 *  every time — the endpoint is cheap but on a metered signaling host every
 *  request counts. */
const TURN_CACHE_KEY = "qos-turn-cache";
const TURN_CACHE_MS = 45 * 60 * 1000;

async function fetchAutoTurn(signalingUrl: string): Promise<RTCIceServer[]> {
  if (!autoTurnEnabled()) return [];
  let base: string;
  try { base = new URL(signalingUrl.replace(/^ws/, "http")).origin; } catch { return []; }
  try {
    const raw = localStorage.getItem(TURN_CACHE_KEY);
    if (raw) {
      const c = JSON.parse(raw) as { origin: string; at: number; iceServers: RTCIceServer[] };
      if (c.origin === base && Date.now() - c.at < TURN_CACHE_MS && Array.isArray(c.iceServers)) {
        return c.iceServers;
      }
    }
  } catch { /* fall through to a fetch */ }
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 4000);
  try {
    const res = await fetch(`${base}/turn`, { signal: ctrl.signal });
    if (!res.ok) return [];
    const data = (await res.json()) as { iceServers?: RTCIceServer[] };
    const iceServers = Array.isArray(data.iceServers) ? data.iceServers : [];
    try { localStorage.setItem(TURN_CACHE_KEY, JSON.stringify({ origin: base, at: Date.now(), iceServers })); } catch { /* ignore */ }
    return iceServers;
  } catch { return []; }
  finally { clearTimeout(timer); }
}

/**
 * Put later output back where the command was typed.
 *
 * `activeRoom` is aliased state: an inbound callback swaps it while it works,
 * and an async command finishing during that window appends its lines to
 * whichever room happened to be current — where they are either invisible or
 * wiped by the next transcript repaint, which reads the *viewed* room's log.
 * Anything that answers after an await has to say which room it is answering
 * in, the way the peer callbacks already do.
 */
function inRoom<T>(ctx: RoomContext, fn: () => T): T {
  const prev = activeRoom;
  setActiveRoom(ctx);
  try { return fn(); } finally { setActiveRoom(prev); }
}

function connectedLabel(): string {
  const n = peers.size;
  const out = unreachablePeers().length;
  return `connected · ${n} peer${n === 1 ? "" : "s"}`
       + (out ? ` · ${out} unreachable` : "");
}

/**
 * How many people a room actually holds.
 *
 * Not a configured cap. It was 10 when every browser dialled every other; now
 * the room's chat and state ride the signaling socket (one connection per
 * person, whatever the room's size) and direct WebRTC links form a
 * bounded-degree overlay past five (peer.ts ringSkipNeighbors), so what a
 * browser carries no longer grows with the room. Measured with
 * scripts/qos-cli/room-scale.mjs: 15 and 25 peers joining at once all get
 * every chat line, every join frame and every overlay link. 25 is the largest
 * room measured, so past it the warning below says "full".
 *
 * A CALL is still a full mesh of media and is not covered by this: past about
 * six people on video, a call needs an SFU.
 *
 * Nothing is refused at the door. The room simply cannot connect everyone past
 * this, and what matters is that it SAYS so rather than looking like chat is
 * broken.
 */
const ROOM_HOLDS = 25;
/**
 * How long a handshake gets before we call it failed rather than slow.
 *
 * Longer than a retry cycle, deliberately: `peer.ts` sweeps every 12s and makes
 * its first attempt after 8, so a shorter grace announces a failure while the
 * repair is still in progress — and most of those repair themselves.
 */
const HANDSHAKE_GRACE_MS = 30_000;

/**
 * A peer has been in the room without a channel long enough that it is not
 * coming. Say so once, in the terms that are actually true: past ten the room
 * is full, below it something else went wrong.
 */
/**
 * What the connection's own state means, in a sentence.
 *
 * Three faults look identical from the roster and want different things done
 * about them, and nobody should have to know a diagnostic command to be told
 * which one they have.
 */
function readConnection(row: { channel: string; connection: string; ice: string }): string {
  if (row.ice === "failed" || row.connection === "failed") {
    return "no path between these two networks — that pair needs a relay (/ice turn …)";
  }
  if (row.ice === "checking") {
    // Which side is at fault is answerable from the room: whoever fails against
    // everyone remote, while peers on this machine still work, is the one whose
    // network cannot be crossed — and a relay on that side alone is enough,
    // because the other side can reach the relay's public address.
    return "candidates are arriving but not pairing — a strict NAT on one side. "
      + "If everyone remote fails for you while peers on this machine work, it is yours: "
      + "add a relay with /ice turn <url> <user> <pass>, then Disconnect and Connect. "
      + "One side having a relay is enough.";
  }
  if (row.connection === "connected" && row.channel !== "open") {
    return "connected, but the data channel never surfaced — a reload on either side clears this one";
  }
  if (row.connection === "none") return "no attempt in flight; the next retry will start one";
  return "still negotiating";
}

function reportUnreachable(id: string): void {
  // isReachable, not hasChannel: chat rides the relayed control plane, so a
  // peer the server lists gets what we type whether or not a direct WebRTC
  // link exists (that link matters for calls and files — see /conn). This
  // only fires for a peer we show that the server does not list at all.
  if (!qpeer || qpeer.isReachable(id) || !peers.has(id)) return;
  if (unreachableWarned.has(id)) return;
  // Long enough to be a problem rather than a handshake in progress. Timed from
  // when the peer appeared, whichever way it appeared: it used to be armed only
  // on a clean first join, so a peer that arrived through the flap-recovery
  // path — which is every peer during a bad spell — was never diagnosed.
  const since = peerSeenAt.get(id);
  if (since === undefined || Date.now() - since < HANDSHAKE_GRACE_MS) return;
  unreachableWarned.add(id);
  // The diagnosis, with the complaint. Asking someone to run a command to find
  // out why is asking them to already know there is a command.
  const row = qpeer.connectionReport().find((r) => r.peerId === id);
  const size = peers.size + 1;
  addMessage("", size > ROOM_HOLDS
    ? `⚠ the room is full — ${size} here, and a room has been measured to hold ${ROOM_HOLDS}. `
      + `${peerLabel(id)} is in the room but not connected to you: neither of you sees what the other types. `
      + `Split the group (five is where a room actually thinks together) or run your own signaling server.`
    : `⚠ ${peerLabel(id)} is listed here but the signaling server no longer lists them, `
      + `so nothing typed reaches them. They will clear from the room, or come back, shortly.`,
    "system");
  if (row) {
    addMessage("", `   connection ${row.connection} · ice ${row.ice} — ${readConnection(row)}`, "system");
    // "No attempt in flight" for somebody the room can see means the two
    // rosters disagree. Repair it from the side that knows, rather than
    // reporting it and waiting.
    if (row.connection === "none") {
      qpeer.ensureConnected(id);
      addMessage("", "   starting one now", "system");
    }
  }
  renderPeers();
}

/**
 * Peers we show that the relay cannot reach — not in the server's roster and
 * no direct link either. Rare now that chat rides the relay (a WebRTC
 * handshake that never completes no longer makes anyone unreachable); what
 * is left is a roster disagreement, which clears itself on the next roster.
 */
function unreachablePeers(): string[] {
  if (!qpeer) return [];
  return [...peers].filter((id) => !qpeer!.isReachable(id));
}

// The time of the last mark on screen. Reset whenever the transcript is
// repainted from empty, which renderChatLine notices for itself.
let lastTimeMarkAt: number | null = null;

function renderTimeMark(at: number): void {
  if (!messagesEl.firstChild) lastTimeMarkAt = null;
  if (!needsTimeMark(at, lastTimeMarkAt)) return;
  const mark = document.createElement("div");
  mark.className = "msg time-mark";
  mark.textContent = timeMarkText(at, lastTimeMarkAt, Date.now());
  mark.title = new Date(at).toLocaleString();
  messagesEl.appendChild(mark);
  lastTimeMarkAt = at;
}

/** Everyone this browser knows by name in the active room, us included. */
function knownNames(): string[] {
  const out = new Set<string>();
  for (const n of peerNames.values()) if (n && n.trim()) out.add(n.trim());
  for (const n of lastKnownNames.values()) if (n && n.trim()) out.add(n.trim());
  if (myName && myName.trim()) out.add(myName.trim());
  return [...out];
}

/**
 * Wrap mentions of known people in `<span class="mention">` — ours as
 * `mention me` — walking text nodes only, so markup, links and code are left
 * alone. Returns whether we were mentioned.
 */
function highlightMentions(el: HTMLElement, names: string[]): boolean {
  if (!names.length) return false;
  const me = (myName || "").trim().toLowerCase();
  let mentionedMe = false;
  const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT, {
    acceptNode: (n) => (n.parentElement?.closest("a, code, pre, .mention") ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT),
  });
  const nodes: Text[] = [];
  for (let n = walker.nextNode(); n; n = walker.nextNode()) nodes.push(n as Text);
  for (const node of nodes) {
    const text = node.data;
    const found = findMentions(text, names);
    if (!found.length) continue;
    const frag = document.createDocumentFragment();
    let pos = 0;
    for (const m of found) {
      if (m.start > pos) frag.appendChild(document.createTextNode(text.slice(pos, m.start)));
      const span = document.createElement("span");
      const isMe = me !== "" && m.name.toLowerCase() === me;
      if (isMe) mentionedMe = true;
      span.className = isMe ? "mention me" : "mention";
      span.textContent = text.slice(m.start, m.end);
      frag.appendChild(span);
      pos = m.end;
    }
    if (pos < text.length) frag.appendChild(document.createTextNode(text.slice(pos)));
    node.replaceWith(frag);
  }
  return mentionedMe;
}

function renderChatLine(line: ChatLine): void {
  if (line.at) renderTimeMark(line.at);
  const div = document.createElement("div");
  div.className = `msg${line.kind === "system" ? " system-line" : ""}`;
  if (line.pollId) {
    div.className = "msg poll-msg";
    renderPollCardInto(div, line.pollId);
    messagesEl.appendChild(div);
    return;
  }
  if (line.delegationId) {
    div.className = "msg estimate-msg";
    renderDelegationCardInto(div, line.delegationId);
    messagesEl.appendChild(div);
    return;
  }
  if (line.estimateId) {
    div.className = "msg estimate-msg";
    renderEstimateCardInto(div, line.estimateId);
    messagesEl.appendChild(div);
    return;
  }
  if (line.decideKey) {
    div.className = "msg estimate-msg";
    renderDecideCardInto(div, line.decideKey);
    messagesEl.appendChild(div);
    return;
  }
  if (line.wikiKey) {
    div.className = "msg wiki-msg";
    div.appendChild(buildWikiCard(line.wikiKey));
    messagesEl.appendChild(div);
    return;
  }
  if (line.groupId && line.issueId) {
    div.className = "msg gov-msg";
    renderIssueCardInto(div, line.groupId, line.issueId);
    messagesEl.appendChild(div);
    return;
  }
  if (line.groupId) {
    div.className = "msg gov-msg";
    renderGroupCardInto(div, line.groupId);
    messagesEl.appendChild(div);
    return;
  }
  const fromEl = document.createElement("span");
  fromEl.className = `from ${line.kind}`;
  // A system line's "·" is a gutter mark, not content: it comes from CSS
  // (.from.system::before) so that selecting a run of system lines and copying
  // them yields the text alone. It used to be textContent, which put a "·" in
  // front of every line of anything copied out of the transcript.
  fromEl.textContent = line.kind === "system" ? ""
                     : line.kind === "self"   ? (myName || "you")
                     : (line.label ?? shortId(line.from));
  const textEl = document.createElement("span");
  textEl.className = "text";
  if (line.media) {
    renderMedia(textEl, line.media);
  } else {
    textEl.innerHTML = renderMarkdown(line.text);
    if (line.kind !== "system" && highlightMentions(textEl, knownNames()) && line.kind === "peer") {
      div.classList.add("mentions-me");
    }
  }
  if (line.via) {
    div.classList.add("synced");
    div.title = `from ${line.via}'s transcript — relayed, not signed by the author`;
  }
  div.appendChild(fromEl);
  div.appendChild(textEl);
  messagesEl.appendChild(div);
}

// Private goal output is deliberately ephemeral and plain text. It is never
// a room ChatLine, and is discarded on room replay or identity restoration.
function isPrivateGoalCommand(text: string): boolean {
  return /^\/\s*(?:goal|rate)(?:\s|$)/i.test(text.trim());
}
function clearPrivateGoalOutput(): void {
  messagesEl.querySelectorAll(".private-goal-output").forEach(el => el.remove());
}
function showPrivateGoalOutput(text: string): void {
  if (!isUiActive()) return;
  const line = document.createElement("div");
  line.className = "msg system-line private-goal-output";
  const label = document.createElement("span");
  label.className = "text";
  label.textContent = text;
  line.appendChild(label);
  messagesEl.appendChild(line);
  messagesEl.scrollTop = messagesEl.scrollHeight;
  const entries = messagesEl.querySelectorAll(".private-goal-output");
  if (entries.length > 100) entries[0].remove();
}

function addMessage(from: string, text: string, kind: "peer" | "self" | "system" = "peer", label?: string): void {
  pushChatLine({ from, text, kind, label, at: Date.now() });
}

/** A conversation line — typed chat, ours or a peer's — which a joiner is handed in `sync-chat`. */
function addChat(from: string, text: string, kind: "peer" | "self", label?: string): void {
  pushChatLine({ from, text, kind, label, at: Date.now(), chat: true });
}

function pushChatLine(line: ChatLine): void {
  activeRoom.chatLog.push(line);
  trimChatLog(activeRoom);
  saveChat(activeRoom);
  if (isUiActive()) {
    renderChatLine(line);
    messagesEl.scrollTop = messagesEl.scrollHeight;
  } else {
    // Activity in a non-viewed tab — surface it via the tab unread indicator.
    markUnread(activeRoom);
  }
}

// Cap the per-room chat log so long sessions don't grow unbounded.
const CHAT_LOG_MAX = 500;
function trimChatLog(room: RoomContext): void {
  if (room.chatLog.length > CHAT_LOG_MAX) {
    room.chatLog.splice(0, room.chatLog.length - CHAT_LOG_MAX);
  }
}

function shortId(id: string): string {
  const parts = id.split(":");
  const hex = parts[2] ?? id;
  return hex.slice(0, 8) + "…";
}

function peerLabel(id: string): string {
  const n = peerNames.get(id);
  if (n && n.trim()) return n;
  // Fall back to the sticky last-known name (survives flaps) before the raw id,
  // so a reconnecting agent stays labelled instead of flashing a hex id.
  const last = lastKnownNames.get(id);
  if (last && last.trim()) return last;
  return shortId(id);
}

// Emit the "<name> joined" line once we know the peer's NAME (browsers send it
// right after the channel opens), or after a short timeout fall back to the id so a
// slow/nameless peer still shows. No-op if the peer already left or was announced.
function announceJoin(id: string): void {
  const jt = pendingJoins.get(id);
  if (jt === undefined) return;
  clearTimeout(jt);
  pendingJoins.delete(id);
  if (peers.has(id)) addMessage("", `${peerLabel(id)} joined`, "system");
}

function findPeerByName(name: string): string | null {
  const lower = name.toLowerCase();
  for (const [id, peerName] of peerNames) {
    if (peerName.toLowerCase() === lower) return id;
  }
  for (const [id, peerName] of peerNames) {
    if (peerName.toLowerCase().startsWith(lower)) return id;
  }
  return null;
}

// ---------------------------------------------------------------------------
// Tabs — multi-room substrate
// ---------------------------------------------------------------------------

/** A tab name is being edited in place: renderTabs waits until it ends. */
let tabRenaming = false;
let tabRenderPending = false;

function renderTabs(): void {
  // A repaint (an unread mark, a peer joining) would throw away a name being
  // typed into a tab; hold it until the edit ends.
  if (tabRenaming) { tabRenderPending = true; return; }
  tabListEl.innerHTML = "";
  for (const ctx of rooms.values()) {
    const tab = document.createElement("div");
    tab.dataset.roomId = ctx.roomId;
    const isActive = ctx.roomId === uiActiveRoom.roomId;
    tab.className = "tab"
      + (isActive ? " active" : "")
      + (ctx.hasUnread && !isActive ? " unread" : "");
    const named = roomNames.get(ctx.roomId);
    tab.title = (named ?? ctx.roomId) + (ctx.hasUnread && !isActive ? " (unread)" : "")
      + " — double-click to rename";
    const label = document.createElement("span");
    label.className = "tab-label";
    label.textContent = (ctx.hasUnread && !isActive ? "● " : "") + roomDisplayName(ctx.roomId);
    tab.appendChild(label);
    // Only show the close button when there's more than one tab open.
    if (rooms.size > 1) {
      const close = document.createElement("button");
      close.className = "tab-close";
      close.textContent = "×";
      close.title = "Close this room";
      close.addEventListener("click", (e) => { e.stopPropagation(); closeRoomTab(ctx.roomId); });
      tab.appendChild(close);
    }
    tab.addEventListener("click", () => { if (ctx.roomId !== uiActiveRoom.roomId) switchToRoom(ctx.roomId); });
    tabListEl.appendChild(tab);
  }
}

// Switch the active room. Re-renders the whole UI to reflect the new room's
// state. Does NOT disconnect existing connections — each tab keeps its
// per-room qpeer; only the *active* tab's qpeer drives the visible UI.
// (MVP constraint: even though qpeer is per-room in RoomContext, in practice
// only one is connected at a time today.)
function switchToRoom(roomId: string): void {
  const next = rooms.get(roomId);
  if (!next || next.roomId === uiActiveRoom.roomId) return;
  setActiveRoom(next);
  uiActiveRoom = next;
  next.hasUnread = false;        // viewing the room clears the unread flag
  applyActiveRoomToUI();
  refreshSuccessPanel();
}

/** Repaint the visible transcript from the active room's log. */
function repaintChat(): void {
  messagesEl.innerHTML = "";
  for (const line of activeRoom.chatLog) renderChatLine(line);
  messagesEl.scrollTop = messagesEl.scrollHeight;
}

/**
 * Show the composer only when connected. Disconnected, the send line is
 * replaced by a Connect button (the same action as the sidebar's), so the
 * bottom of the room never shows a dead message box.
 */
function paintComposer(connected: boolean): void {
  chatRow.hidden = !connected;
  connectRow.hidden = connected;
  msgInput.disabled = !connected;
  sendBtn.disabled = !connected;
}

function applyActiveRoomToUI(): void {
  // Sidebar identity / room display
  // Signaling URL field reflects this room's last-used URL.
  signalUrlEl.value = activeRoom.signalingUrl;
  // Connect button reflects this room's qpeer state.
  if (qpeer) {
    connectBtn.textContent = "Disconnect";
    setStatus("connected", `connected · ${activeRoom.signalingUrl}`);
    paintComposer(true);
  } else {
    connectBtn.textContent = "Connect";
    setStatus("disconnected", "Not connected");
    paintComposer(false);
  }
  repaintChat();
  // Sidebar lists
  renderPeers();
  renderLemmas();
  renderLibrary();
  renderNotes();
  renderPolls();
  renderDelegations();
  renderMacros();
  // Share link + tab highlight
  updateShareLink();
  renderTabs();
  // Update the URL to the new active room, or keep it out of the address bar
  syncRoomHash();
}

function openRoomTab(roomId: string): void {
  // Idempotent: if already joined, just switch.
  if (rooms.has(roomId)) { switchToRoom(roomId); return; }
  ensureRoomNamed(roomId);
  const ctx = createRoom(roomId);
  rooms.set(roomId, ctx);
  // Load per-room persisted state from localStorage into the new context.
  loadRoomState(ctx);
  saveJoinedRooms();
  switchToRoom(roomId);
}

const ideationTimers = new Map<string, ReturnType<typeof setTimeout>>();
function stopIdeationTimer(ctx: RoomContext): void {
  const timer = ideationTimers.get(ctx.roomId);
  if (timer !== undefined) clearTimeout(timer);
  ideationTimers.delete(ctx.roomId);
}
function scheduleIdeation(ctx: RoomContext): void {
  stopIdeationTimer(ctx);
  const identity = dyncapState, peer = ctx.qpeer;
  if (!identity || !peer || !peer.isSignalingUp()) return;
  const at = ctx.ideation.nextDeadline(identity.seed);
  if (at === undefined) return;
  ideationTimers.set(ctx.roomId, setTimeout(() => {
    ideationTimers.delete(ctx.roomId);
    if (ctx.qpeer !== peer || dyncapState !== identity || !peer.isSignalingUp()) return;
    try { ctx.ideation.advance(identity.seed, record => peer.broadcast({kind:"ideation-record",record})); }
    catch { /* Do not retry a refused phase transition in a tight loop. */ return; }
    scheduleIdeation(ctx);
  }, Math.max(0, at - Date.now())));
}

function closeRoomTab(roomId: string): void {
  if (!rooms.has(roomId)) return;
  if (rooms.size <= 1) return;   // never close the last tab
  const privateService=privateLibraries.get(roomId);
  if(privateService){privateService.fetch.cancel();privateLibraries.delete(roomId);void privateService.store.close().catch(()=>{});}
  const ctx = rooms.get(roomId)!;
  stopIdeationTimer(ctx);
  // Tear down the connection if any.
  void qosCommands.get(roomId)?.releaseDevices();
  if (ctx.qpeer) { ctx.qpeer.disconnect(); ctx.qpeer = null; }
  if (ctx.posixNet) { ctx.posixNet.close(); ctx.posixNet = null; }
  rooms.delete(roomId);
  saveJoinedRooms();
  // Leaving frees the name: uniqueness is among the rooms you're in, and a
  // name held by a room with no tab would be "taken" by something invisible.
  setRoomName(roomId, null);
  // If we closed the visible one, pick another to activate.
  if (uiActiveRoom.roomId === roomId) {
    const next = rooms.values().next().value as RoomContext;
    setActiveRoom(next);
    uiActiveRoom = next;
    applyActiveRoomToUI();
  } else {
    renderTabs();
  }
}

function saveJoinedRooms(): void {
  const ids = Array.from(rooms.keys());
  localStorage.setItem("qos-joined-rooms", JSON.stringify(ids));
}

function loadJoinedRooms(): string[] {
  const raw = localStorage.getItem("qos-joined-rooms");
  if (!raw) return [];
  try {
    const arr = JSON.parse(raw);
    return Array.isArray(arr) ? arr.filter((x): x is string => typeof x === "string") : [];
  } catch { return []; }
}

// Populate a RoomContext's stores from per-room localStorage. Re-uses the
// existing load functions, which read via the module-level aliases — so we
// briefly point them at `ctx` for the duration of the load.
function loadRoomState(ctx: RoomContext): void {
  const previousActive = activeRoom;
  setActiveRoom(ctx);
  loadLemmas();
  loadLibrary();
  renderLibrary();
  loadWiki();
  loadNotes();
  loadGroups();
  loadRetracted();
  if (previousActive) setActiveRoom(previousActive);
}

/// Try to pull a cap:room:… token out of a user-pasted string. Accepts a
/// raw token or a share URL whose hash carries room=cap:room:…
function extractRoomCap(input: string): string | null {
  const s = input.trim();
  if (s.startsWith("cap:room:")) return s;
  const m = s.match(/room=(cap:room:[0-7]+)/);
  return m ? m[1] : null;
}

/** Join a room from a pasted invite URL or raw cap:room:… token. */
function joinRoomFromInput(input: string): boolean {
  const roomId = extractRoomCap(input);
  if (!roomId) return false;
  // Same reasoning as /room join: a legacy (pre-Pauli-closure) cap is still a
  // real room — the public room is one — so warn rather than refuse.
  if (!validateCapability(roomId)) addMessage("", `⚠ room cap is not ZFA-closed (a legacy token?) — joining anyway: ${roomId}`, "system");
  const note = adoptInviteName(roomId, nameFromInvite(input));
  const suggested = tierFromInvite(input);
  if (suggested) {
    roomTierSuggestions.set(roomId, suggested);
    saveRoomTierSuggestions();
  }
  openRoomTab(roomId);
  if (note) addMessage("", note, "system");
  const welcome = adoptInvitePreset(roomId, input);
  if (welcome) addMessage("", welcome, "system");
  return true;
}

/**
 * Ask for a room invite link in the styled dialog (no native prompt/alert).
 * Works at every tier: the link is the whole invitation.
 */
function joinRoomDialog(): Promise<void> {
  return new Promise((resolve) => {
    const overlay = document.createElement("div");
    overlay.className = "room-name-overlay";
    const card = document.createElement("div");
    card.className = "room-name-card";
    card.setAttribute("role", "dialog");
    card.setAttribute("aria-modal", "true");
    card.setAttribute("aria-label", "Join a room");
    const title = document.createElement("div");
    title.className = "room-name-title";
    title.textContent = "Join a room";
    const label = document.createElement("label");
    label.className = "room-name-label";
    label.textContent = "Invite link or room code";
    label.htmlFor = "join-room-input";
    const input = document.createElement("input");
    input.type = "text";
    input.id = "join-room-input";
    input.className = "room-name-input";
    input.placeholder = "paste an invite link, a cap:room:… code, or a setup link";
    input.autocomplete = "off";
    input.spellcheck = false;
    const err = document.createElement("div");
    err.className = "room-name-error";
    err.setAttribute("role", "alert");
    const row = document.createElement("div");
    row.className = "room-name-row";
    const cancel = document.createElement("button");
    cancel.type = "button";
    cancel.className = "room-name-cancel";
    cancel.textContent = "Cancel";
    const ok = document.createElement("button");
    ok.type = "button";
    ok.className = "room-name-ok";
    ok.textContent = "Join room";
    row.append(cancel, ok);
    card.append(title, label, input, err, row);
    overlay.appendChild(card);
    document.body.appendChild(overlay);

    const refresh = (forceError = false): boolean => {
      // A setup link has no room in it: it starts a new room instead (submit).
      const roomId = extractRoomCap(input.value) || (looksLikeSetup(input.value) ? "setup" : null);
      ok.disabled = !roomId;
      err.textContent = forceError && !roomId
        ? "Paste an invite link that contains room=cap:room:…, or the cap:room:… code itself."
        : "";
      return !!roomId;
    };

    let done = false;
    const close = (): void => {
      if (done) return;
      done = true;
      document.removeEventListener("keydown", onKey, true);
      overlay.remove();
      resolve();
    };
    const submit = (): void => {
      const value = input.value;
      if (!refresh(true)) { input.focus(); return; }
      close();
      if (!extractRoomCap(value) && looksLikeSetup(value)) { newRoomFromSetup(value); return; }
      joinRoomFromInput(value);
    };
    const onKey = (e: KeyboardEvent): void => {
      if (e.key === "Escape") { e.preventDefault(); close(); }
      else if (e.key === "Enter") { e.preventDefault(); submit(); }
    };
    document.addEventListener("keydown", onKey, true);
    input.addEventListener("input", () => refresh());
    cancel.addEventListener("click", close);
    ok.addEventListener("click", submit);
    overlay.addEventListener("click", (e) => { if (e.target === overlay) close(); });
    refresh();
    setTimeout(() => { input.focus(); }, 0);
  });
}

/**
 * Ask for a room name in a modal, checking it against the names this browser
 * already uses as it's typed. A taken name keeps the dialog open with the
 * reason and a one-click alternative. Resolves to the accepted name, or null
 * if cancelled. `selfRoomId` is the room being renamed (its own name is fine).
 */
function roomNameDialog(title: string, okLabel: string, initial = "", selfRoomId?: string): Promise<string | null> {
  return new Promise((resolve) => {
    const overlay = document.createElement("div");
    overlay.className = "room-name-overlay";
    const card = document.createElement("div");
    card.className = "room-name-card";
    card.setAttribute("role", "dialog");
    card.setAttribute("aria-modal", "true");
    const h = document.createElement("div");
    h.className = "room-name-title";
    h.textContent = title;
    const lab = document.createElement("label");
    lab.className = "room-name-label";
    lab.textContent = "Room name";
    const input = document.createElement("input");
    input.type = "text";
    input.className = "room-name-input";
    input.maxLength = ROOM_NAME_MAX + 20;   // room to type past it and be told, not silently cut
    input.placeholder = "e.g. Design review";
    input.value = initial;
    input.autocomplete = "off";
    input.spellcheck = false;
    lab.htmlFor = input.id = "room-name-input";
    const preview = document.createElement("div");
    preview.className = "room-name-preview";
    const err = document.createElement("div");
    err.className = "room-name-error";
    err.setAttribute("role", "alert");
    const suggestBtn = document.createElement("button");
    suggestBtn.type = "button";
    suggestBtn.className = "room-name-suggest";
    suggestBtn.hidden = true;
    const row = document.createElement("div");
    row.className = "room-name-row";
    const cancel = document.createElement("button");
    cancel.type = "button";
    cancel.className = "room-name-cancel";
    cancel.textContent = "Cancel";
    const ok = document.createElement("button");
    ok.type = "button";
    ok.className = "room-name-ok";
    ok.textContent = okLabel;
    row.append(cancel, ok);
    card.append(h, lab, input, preview, err, suggestBtn, row);
    overlay.appendChild(card);
    document.body.appendChild(overlay);

    const base = `${window.location.host}${window.location.pathname}`;
    let shownError = false;   // only complain once they've tried, or typed a duplicate
    const refresh = (forceError = false): ReturnType<typeof checkRoomName> => {
      const check = checkRoomName(input.value, roomNames, selfRoomId);
      const slug = slugify(input.value);
      preview.textContent = slug ? `address: ${base}#/${slug}` : "";
      // A duplicate is said as soon as it's typed; anything else (empty, too
      // long) only once they've tried to submit, so the dialog doesn't open scolding.
      if (forceError) shownError = true;
      const say = !check.ok && (shownError || !!check.suggestion);
      err.textContent = !check.ok && say ? check.error : "";
      if (!check.ok && check.suggestion) {
        suggestBtn.hidden = false;
        suggestBtn.textContent = `Use “${check.suggestion}” instead`;
        suggestBtn.dataset.name = check.suggestion;
      } else {
        suggestBtn.hidden = true;
      }
      ok.disabled = !check.ok;
      return check;
    };

    let done = false;
    const close = (result: string | null): void => {
      if (done) return;
      done = true;
      document.removeEventListener("keydown", onKey, true);
      overlay.remove();
      resolve(result);
    };
    const submit = (): void => {
      const check = refresh(true);
      if (check.ok) close(check.name);
      else input.focus();
    };
    const onKey = (e: KeyboardEvent): void => {
      if (e.key === "Escape") { e.preventDefault(); close(null); }
      else if (e.key === "Enter") { e.preventDefault(); submit(); }
    };
    document.addEventListener("keydown", onKey, true);
    input.addEventListener("input", () => refresh());
    suggestBtn.addEventListener("click", () => {
      input.value = suggestBtn.dataset.name ?? input.value;
      refresh();
      input.focus();
    });
    cancel.addEventListener("click", () => close(null));
    ok.addEventListener("click", submit);
    overlay.addEventListener("click", (e) => { if (e.target === overlay) close(null); });
    refresh();
    setTimeout(() => { input.focus(); input.select(); }, 0);
  });
}

/// Mint a fresh room capability under a chosen name and open it as a tab. A
/// room is a bearer capability, so this is local generation only; inviting
/// someone still means sharing the link (which carries the name along).
function createNamedRoom(name: string): string {
  const roomId = generateCapability("room");
  setRoomName(roomId, name);     // before opening, so the first hash sync has the slug
  openRoomTab(roomId);
  return roomId;
}

async function newRoomTab(): Promise<void> {
  const name = await roomNameDialog("New room", "Create room");
  if (!name) return;
  createNamedRoom(name);
  addMessage("", `created room “${name}” — use Copy invite link to share.`, "system");
}

/** Rename a joined room (the active one by default). */
function renameRoom(roomId: string, name: string): void {
  setRoomName(roomId, name);
  renderTabs();
  if (roomId === activeRoom.roomId) { syncRoomHash(); updateShareLink(); }
}

/** Rename a room and say so — the one message for every way of renaming. */
function renameRoomAndSay(roomId: string, name: string): void {
  renameRoom(roomId, name);
  addMessage("", `this room is now called “${name}” here — invite links carry the new name`, "system");
}

/** The rename dialog for one room (Edit room… and a bare `/room rename`). */
function editRoomNameDialog(roomId: string): void {
  const current = roomNames.get(roomId) ?? "";
  void roomNameDialog(current ? "Rename room" : "Name this room", "Save", current, roomId)
    .then((name) => { if (name && name !== current) renameRoomAndSay(roomId, name); });
}

/**
 * Edit a tab's name where it is. Enter saves, Escape cancels, and clicking
 * away saves if the name is valid (otherwise it reverts). The same checks as
 * the dialog apply — non-empty, not too long, unique among joined rooms — and
 * a problem is shown on the field rather than saved.
 */
function startTabRename(roomId: string): void {
  if (tabRenaming || !rooms.has(roomId)) return;
  const tab = [...tabListEl.querySelectorAll<HTMLElement>(".tab")].find((t) => t.dataset.roomId === roomId);
  const label = tab?.querySelector<HTMLElement>(".tab-label");
  if (!tab || !label) return;
  const current = roomNames.get(roomId) ?? roomDisplayName(roomId);
  const input = document.createElement("input");
  input.type = "text";
  input.className = "tab-rename";
  input.value = current;
  input.maxLength = ROOM_NAME_MAX + 20;
  input.spellcheck = false;
  input.autocomplete = "off";
  input.setAttribute("aria-label", "Room name");
  const fit = (): void => { input.style.width = `${Math.max(6, input.value.length + 1)}ch`; };
  fit();
  label.replaceWith(input);
  tabRenaming = true;
  input.focus();
  input.select();

  let done = false;
  const finish = (name: string | null): void => {
    if (done) return;
    done = true;
    tabRenaming = false;
    tabRenderPending = false;
    if (name && name !== current) renameRoomAndSay(roomId, name);
    else renderTabs();
  };
  const check = () => checkRoomName(input.value, roomNames, roomId);
  const showCheck = (): void => {
    const c = check();
    input.setAttribute("aria-invalid", String(!c.ok));
    input.title = c.ok ? "Enter to save · Esc to cancel"
      : c.error + (c.suggestion ? ` Try “${c.suggestion}”.` : "");
  };
  showCheck();
  input.addEventListener("input", () => { fit(); showCheck(); });
  input.addEventListener("keydown", (e) => {
    e.stopPropagation();
    if (e.key === "Escape") { e.preventDefault(); finish(null); }
    else if (e.key === "Enter") {
      e.preventDefault();
      const c = check();
      if (c.ok) finish(c.name);
      else { showCheck(); addMessage("", `⚠ ${input.title} — name unchanged`, "system"); }
    }
  });
  input.addEventListener("blur", () => {
    const c = check();
    finish(c.ok ? c.name : null);
  });
  // Typing in the field must not switch tabs or start another edit.
  for (const ev of ["click", "mousedown", "dblclick"]) input.addEventListener(ev, (e) => e.stopPropagation());
}

/**
 * The address bar changed without a reload — someone typed a `#/slug`, or
 * pasted an invite link into this tab. Open or switch to that room; the hash
 * is then rewritten to the room's own form (which hides the cap again).
 */
function onRoomHashChange(): void {
  // Switching the room rewrites the address; retain the actual incoming invite.
  const incomingHref = window.location.href;
  const { slug, params } = parseRoomHash(window.location.hash);
  const cap = params.get("room");
  if (!cap && params.get(SETUP_PARAM)) {
    // A setup link opens a NEW room; it carries no capability to join one.
    newRoomFromSetup(incomingHref);
  } else if (cap && cap.startsWith("cap:room:")) {
    const note = adoptInviteName(cap, nameFromInvite(incomingHref));
    if (!validateCapability(cap)) addMessage("", `⚠ room cap is not ZFA-closed (a legacy token?) — joining anyway: ${cap}`, "system");
    openRoomTab(cap);
    const suggested = tierFromInvite(incomingHref);
    if (suggested) {
      roomTierSuggestions.set(cap, suggested);
      saveRoomTierSuggestions();
    }
    if (note) addMessage("", note, "system");
    const welcome = adoptInvitePreset(cap, incomingHref);
    updateShareLink();
    if (welcome) addMessage("", welcome, "system");
  } else if (slug) {
    const target = findRoomBySlug(slug, roomNames);
    if (target && rooms.has(target)) switchToRoom(target);
    else addMessage("", `no room called “${slug}” in this browser — an invite link carries the room capability, a name alone can't open one`, "system");
  }
  syncRoomHash();
}

function setTabMenuOpen(open: boolean): void {
  tabMenuEl.hidden = !open;
  tabAddBtn.setAttribute("aria-expanded", String(open));
  if (open) tabNewBtn.focus();
}

function renderRoomProcess(): void {
  if (!isUiActive()) return;
  const allPeers = qpeer ? [qpeer.peerId, ...[...peers]] : [...peers];
  if (allPeers.length === 0) { roomProcessEl.textContent = "—"; return; }

  let totalPos = 0, totalNeg = 0;
  const peerLines: string[] = [];
  for (const id of allPeers) {
    const tw = tokenTwists(id);
    const label = id === qpeer?.peerId
      ? (myName || shortId(id)) + " (you)"
      : peerLabel(id);
    if (tw) {
      const { pos, neg } = twistStats(tw);
      totalPos += pos; totalNeg += neg;
      peerLines.push(`  action(${label})  ${pos}+/${neg}-`);
    }
  }
  const gap = Math.abs(totalPos - totalNeg);
  const balanced = totalPos === totalNeg;
  const lines = [
    "parallel(",
    ...peerLines,
    ")",
    `ZFA: ${balanced ? "✓" : "✗"}  gap: ${gap}  total twists: ${totalPos + totalNeg}`,
  ];
  if (qpeer) {
    const ptw = tokenTwists(qpeer.peerId);
    const pLevel = ptw ? zfaFreqLevel(ptw) : null;
    if (pLevel !== null) {
      lines.push(`freq level: ${pLevel}  C(${2*pLevel},${pLevel}) = ${zfaMultiplicity(pLevel).toLocaleString()}`);
    }
  }
  roomProcessEl.textContent = lines.join("\n");
}

// Insert a reference (a lemma @name or a peer/cap id) into the composer. If the box
// is empty, start a /qucalc with it (quick-eval); otherwise insert it at the cursor
// so it *composes* with whatever command is being typed (e.g. `/forget lemma <ref>`,
// `/qucalc @a @b`) instead of clobbering the input. Clobbering was the cause of
// "clicking a lemma/peer turns my /forget into /qucalc".
function insertRef(ref: string): void {
  const cur = msgInput.value;
  if (cur.trim() === "") {
    msgInput.value = `/qucalc ${ref}`;
  } else {
    const start = msgInput.selectionStart ?? cur.length;
    const end = msgInput.selectionEnd ?? cur.length;
    const before = cur.slice(0, start);
    const after = cur.slice(end);
    const lead = before === "" || before.endsWith(" ") ? "" : " ";
    const tail = after === "" || after.startsWith(" ") ? "" : " ";
    msgInput.value = before + lead + ref + tail + after;
    const pos = (before + lead + ref).length;
    msgInput.setSelectionRange(pos, pos);
  }
  msgInput.focus();
}

function renderPeers(): void {
  if (!isUiActive()) return;
  peerCount.textContent = String(peers.size);
  // Keep the connection status' peer count live, so peers visibly drop and return
  // (only while signaling is up — don't clobber a real "reconnecting…").
  if (qpeer?.isSignalingUp()) setStatus("connected", connectedLabel());
  peerList.innerHTML = "";
  if (qpeer) {
    const li = document.createElement("li");
    li.className = "you";
    li.textContent = `${myName || shortId(qpeer.peerId)} (you)`;
    peerList.appendChild(li);
  }
  for (const id of peers) {
    const li = document.createElement("li");
    li.textContent = peerLabel(id);
    // isReachable, not hasChannel: chat reaches everyone the server lists,
    // through the relay, with or without a direct WebRTC link (which only
    // calls and file transfers need — /conn shows those). This lights up
    // only for a peer the server itself no longer lists.
    if (qpeer && !qpeer.isReachable(id)) {
      li.classList.add("unreachable");
      const warn = document.createElement("span");
      warn.textContent = " ⚠";
      warn.title = "Not reachable — the signaling server no longer lists this peer, so nothing "
        + "typed reaches them. They will clear from the room, or come back, shortly.";
      li.appendChild(warn);
    }
    const role = peerAgents.get(id);
    if (role) {
      const badge = document.createElement("span");
      badge.textContent = " 🤖 AI";
      badge.title = `AI agent (${role})`;
      badge.style.cssText = "opacity:0.7;font-size:0.8em;margin-left:0.25em;";
      li.appendChild(badge);
    }
    li.title = role ? `${id} — AI agent (${role})` : id;
    li.style.cursor = "pointer";
    li.addEventListener("click", () => insertRef(id));
    li.appendChild(rateButton(personSubject(id)));
    peerList.appendChild(li);
  }
  // Ask exists at every tier, but only while an agent is actually here. CSS
  // keys off this attribute; a sticky peerAgents entry for a departed agent is
  // filtered out by the live `peers` roster.
  const agentLive = [...peerAgents.keys()].some((id) => peers.has(id));
  document.documentElement.dataset.agentLive = agentLive ? "yes" : "no";
  palette?.refresh();
  renderRoomProcess();
}

// Append a small ✕ remove control to a sidebar list item. The button stops
// click-propagation so it never triggers the row's prefill handler.
function appendRemoveBtn(li: HTMLElement, title: string, onRemove: () => void): void {
  const x = document.createElement("button");
  x.className = "row-remove";
  x.textContent = "✕";
  x.title = title;
  x.addEventListener("click", (e) => { e.stopPropagation(); onRemove(); });
  li.appendChild(x);
}

/**
 * The library, where a person can see it.
 *
 * A row is a click on the thing you want to happen: play it if we hold it,
 * fetch it if somebody here does, and say why not if nobody does. The mark
 * carries the availability, so a row that cannot be had looks different from
 * one that can before it is clicked rather than after.
 */
function renderLibrary(): void {
  if (!isUiActive()) return;
  libraryCountEl.textContent = String(libraryStore.size);
  libraryListEl.innerHTML = "";
  for (const e of sortEntries(libraryStore.values())) {
    const avail = availabilityFor(e.hash);
    const holders = fileHolders.get(e.hash)?.size ?? 0;
    const li = document.createElement("li");
    li.className = `lib-row lib-${avail}`;

    const mark = document.createElement("span");
    mark.className = "lib-mark";
    mark.textContent = AVAILABILITY_MARK[avail];
    const name = document.createElement("span");
    name.className = "lib-name";
    name.textContent = e.name;
    const size = document.createElement("span");
    size.className = "lib-size";
    size.textContent = fmtFileSize(e.size);

    const copies = copiesOf(e.hash);
    if (atRisk(copies)) li.classList.add("lib-thin");
    li.title = avail === "held" ? `${e.name} — you hold it. Click to play or save.`
      : avail === "here" ? `${e.name} — ${holders} holder${holders === 1 ? "" : "s"} here. Click to fetch.`
      : avail === "known" ? `${e.name} — no holder is here right now.`
      : `${e.name} — no holder has been seen in a week; the entry may be all that is left.`;
    if (atRisk(copies)) {
      li.title += "\nOnly one copy exists. Another peer running /file get is what makes it survive.";
    }
    li.append(mark, name, size, rateButton({ kind: "file", id: e.hash, label: e.name }));
    li.addEventListener("click", () => openLibraryEntry(e));
    appendRemoveBtn(li, "remove this entry", () => forgetLibraryEntry(e));
    libraryListEl.appendChild(li);
  }
}

/** Clicking an entry does the next thing that makes sense for it. */
function openLibraryEntry(e: LibraryEntry): void {
  if (heldFiles.has(e.hash)) { void playLibraryEntry(e); return; }
  const holders = [...(fileHolders.get(e.hash) ?? [])].filter((p) => peers.has(p));
  if (holders.length) { libraryFetch.want(e.hash, holders[0], e.name); return; }
  addMessage("", `nobody here is holding ${e.name} — /file holders ${shortHash(e.hash)}`, "system");
}

/**
 * Play what we hold, in the transcript.
 *
 * An object URL over the file on disk, not a data: url — the bytes are not
 * copied into the page to be played, which is the difference between a 60 MB
 * recording playing and a tab dying.
 */
async function playLibraryEntry(e: LibraryEntry): Promise<void> {
  const file = await getBytes(e.hash);
  if (!file) {
    heldFiles.delete(e.hash);
    saveLibrary(); announceHeld(); renderLibrary();
    addMessage("", `⚠ the bytes for ${e.name} are gone from this browser's storage`, "system");
    return;
  }
  addMedia("", {
    mediaKind: mediaKindFor(e.mime), name: e.name, mime: e.mime, size: e.size,
    url: URL.createObjectURL(file),
  }, "self");
}

const mediaKindFor = (mime: string): MediaKind =>
  mime.startsWith("image/") ? "image" : mime.startsWith("audio/") ? "audio"
  : mime.startsWith("video/") ? "video" : "file";

/** Re-evaluate pack/content visibility after a render changed what exists. */
function syncFeatureVisibility(): void {
  applyExperienceToDocument(experience);
}

function renderLemmas(): void {
  if (!isUiActive()) return;
  // Simple calls this list "Decisions" and shows only what was recorded as a
  // decision — no @handles, twists, caps or hex. Advanced/Expert see every
  // lemma, with the technical detail in the tooltip.
  const simple = experience.tier === "simple";
  const ordered = [...lemmaStore.entries()]
    .filter(([, entry]) => !simple || entry.decision)
    .sort((a, b) => Number(!!a[1].event) - Number(!!b[1].event));
  const reviews = [...activeRoom.consent.reviewEntries()];
  lemmaCountEl.textContent = String(ordered.length + reviews.length);
  lemmaListEl.innerHTML = "";
  for (const [id] of reviews) {
    const li = document.createElement("li");
    li.appendChild(reviewSummary(id, true));
    lemmaListEl.appendChild(li);
  }
  for (const [name, entry] of ordered) {
    const li = document.createElement("li");
    li.className = "row-item";
    const label = document.createElement("span");
    if (simple) {
      const text = entry.text ?? name;
      label.textContent = text;
      label.className = "row-label";
      label.addEventListener("click", () => { msgInput.value = text; msgInput.focus(); });
      li.title = text;
    } else {
      const shortText = entry.text && entry.text.length > 40 ? entry.text.slice(0, 39) + "…" : entry.text;
      label.textContent = (entry.event ? "⌁ " : "") + lemmaRefStr(name) + (shortText ? ` — “${shortText}”` : "");
      label.className = "row-label";
      label.addEventListener("click", () => insertRef(lemmaRefStr(name)));
      li.title = `${lemmaRefStr(name)}${entry.text ? `  “${entry.text}”` : ""}${entry.event ? "  (closure discovered by /search)" : ""}\n${entry.twists}${entry.cap ? `  cap: ${entry.cap}` : ""}  (by ${entry.who})`;
    }
    li.appendChild(label);
    if (entry.decision) {
      const hand = document.createElement("button");
      hand.className = "row-hand";
      hand.textContent = "👉";
      hand.title = "Who will do this? Asks in the room, not in a group";
      hand.setAttribute("aria-label", `Who will do this? ${entry.text ?? name}`);
      hand.addEventListener("click", (e) => { e.stopPropagation(); fillDelegation(`to ${taskFromDecision(entry.text ?? name)}`); });
      li.appendChild(hand);
    }
    appendRemoveBtn(li, simple ? "forget this decision" : "forget this lemma", () => forgetLemma(name));
    lemmaListEl.appendChild(li);
  }
  const block = lemmaListEl.closest("[data-feature]");
  block?.setAttribute("data-has-content", (ordered.length + reviews.length) ? "true" : "false");
  syncFeatureVisibility();
}

function renderNotes(): void {
  if (!isUiActive()) return;
  currencyCountEl.textContent = String(knownCurrencies.size);
  currencyListEl.innerHTML = "";
  // List my own issued currencies first (with ✦), then others (with issuer label).
  const mine: KnownCurrency[]  = [];
  const others: KnownCurrency[] = [];
  for (const entry of knownCurrencies.values()) {
    if (currencyTokens.get(entry.currency) === entry.token) mine.push(entry);
    else others.push(entry);
  }
  for (const entry of mine) {
    const li = document.createElement("li");
    li.textContent = `✦ ${entry.currency}`;
    li.title = `${entry.token}  (you issue ${entry.currency})`;
    li.style.cursor = "pointer";
    li.addEventListener("click", () => { msgInput.value = `/note grant ${entry.currency} `; msgInput.focus(); });
    currencyListEl.appendChild(li);
  }
  for (const entry of others) {
    const li = document.createElement("li");
    li.textContent = `${entry.currency}  (by ${entry.issuer})`;
    li.title = `${entry.token}  (issued by ${entry.issuer})`;
    li.style.cursor = "pointer";
    li.addEventListener("click", () => {
      msgInput.value = `/note redeem ${entry.currency} `;
      msgInput.focus();
    });
    currencyListEl.appendChild(li);
  }
  noteCountEl.textContent = String(noteStore.size);
  noteListEl.innerHTML = "";
  for (const n of noteStore.values()) {
    const li = document.createElement("li");
    li.className = "row-item";
    const fromTag = n.receivedFrom ? `  (from ${n.receivedFrom})` : "";
    const st = seriesTerms.get(n.currency);     // stamped notes carry terms
    const stamp = n.currency.includes("~") ? "  📜" : "";
    const label = document.createElement("span");
    label.textContent = `${n.currency} ${n.denomination}${stamp}${fromTag}`;
    label.className = "row-label";
    label.addEventListener("click", () => {
      msgInput.value = `/note pass ${n.currency} ${n.denomination} `;
      msgInput.focus();
    });
    li.title = st
      ? `📜 terms (${st.termsHash})${acceptedTerms.has(n.currency) ? " · accepted" : ""}: ${st.terms}\n${n.token}`
      : n.token;
    li.appendChild(label);
    appendRemoveBtn(li, "delete this note (destroys its value)", () => forgetNote(n.token));
    noteListEl.appendChild(li);
  }
  // Inbound value is never hidden by an off pack: content reveals the block.
  currencyListEl.closest("[data-feature]")?.setAttribute("data-has-content", knownCurrencies.size ? "true" : "false");
  noteListEl.closest("[data-feature]")?.setAttribute("data-has-content", noteStore.size ? "true" : "false");
  syncFeatureVisibility();
}

// ---------------------------------------------------------------------------
// ZFA helpers for slash commands
// ---------------------------------------------------------------------------

function tokenTwists(token: string): Uint8Array | null {
  const parts = token.split(":");
  if (parts.length < 3 || parts[0] !== "cap") return null;
  const arr = Uint8Array.from(
    [...parts[2]].map(c => parseInt(c, 16)).filter(n => n >= 0 && n < 8)
  );
  return arr.length > 0 ? arr : null;
}

function twistStats(twists: Uint8Array): { pos: number; neg: number; gap: number; balanced: boolean } {
  const POS = new Set([0, 2, 4, 6]);
  let pos = 0;
  for (const t of twists) if (POS.has(t)) pos++;
  const neg = twists.length - pos;
  const gap = spectralGap(twists);
  return { pos, neg, gap, balanced: achievesZfa(twists) };
}

function binomial(n: number, k: number): number {
  if (k < 0 || k > n) return 0;
  if (k === 0 || k === n) return 1;
  k = Math.min(k, n - k);
  let r = 1;
  for (let i = 0; i < k; i++) r = r * (n - i) / (i + 1);
  return Math.round(r);
}

function zfaMultiplicity(n: number): number { return binomial(2 * n, n); }

function zfaFreqLevel(twists: Uint8Array): number | null {
  return twists.length % 2 === 0 ? twists.length / 2 : null;
}

// How far a history strays from ZFA balance — the max over prefixes of the total
// free action |v|+|h|+|d|+|l|. A capacity-R listener hears a closure iff this is
// ≤ R (QLF_ClosureDepthLaw); /solve reads it as the least-free-action cost of a
// path. Mirrors `max_excursion` in qucalc_search.py.
function peakExcursion(history: string): number {
  let v = 0, h = 0, d = 0, l = 0, m = 0;
  for (const t of history) {
    if (t === "^") v++; else if (t === "v") v--;
    else if (t === ">") h++; else if (t === "<") h--;
    else if (t === "/") d++; else if (t === "\\") d--;
    else if (t === "+") l++; else if (t === "-") l--;
    const e = Math.abs(v) + Math.abs(h) + Math.abs(d) + Math.abs(l);
    if (e > m) m = e;
  }
  return m;
}

// One concrete continuation supplying exactly the residual action vector
// (v, h, d, l) — count-balances the history, though its twists may not fold to a
// Pauli scalar in any order. Used by /solve's residual fallback.
function residualToTwists(r: readonly number[]): string {
  const axes: Array<[string, string]> = [["^", "v"], [">", "<"], ["/", "\\"], ["+", "-"]];
  let s = "";
  for (let i = 0; i < 4; i++) s += (r[i] >= 0 ? axes[i][0] : axes[i][1]).repeat(Math.abs(r[i]));
  return s;
}

// ---------------------------------------------------------------------------
// Form matrix math for /braket — toMatrix = [[t+z, x−iy],[x+iy, t−z]]
// ---------------------------------------------------------------------------

interface FormF { t: number; x: number; y: number; z: number }
const STATE_FORMS: Record<string, FormF> = {
  "0":  { t: 0.5, x: 0,    y: 0,    z:  0.5 },
  "1":  { t: 0.5, x: 0,    y: 0,    z: -0.5 },
  "+":  { t: 0.5, x: 0.5,  y: 0,    z:  0   },
  "-":  { t: 0.5, x: -0.5, y: 0,    z:  0   },
  "i":  { t: 0.5, x: 0,    y: 0.5,  z:  0   },
  "-i": { t: 0.5, x: 0,    y: -0.5, z:  0   },
};
const STATE_KET: Record<string, string> = {
  "0": "|0⟩", "1": "|1⟩", "+": "|+⟩", "-": "|-⟩", "i": "|i⟩", "-i": "|-i⟩",
};
const STATE_BRA: Record<string, string> = {
  "0": "⟨0|", "1": "⟨1|", "+": "⟨+|", "-": "⟨-|", "i": "⟨i|", "-i": "⟨-i|",
};

type C2 = [number, number];
type M2x2 = [[C2, C2], [C2, C2]];

function formToMatrix(f: FormF): M2x2 {
  return [
    [[f.t + f.z, 0],    [f.x, -f.y]],
    [[f.x,       f.y],  [f.t - f.z, 0]],
  ];
}

function addM(a: M2x2, b: M2x2): M2x2 {
  return [
    [[a[0][0][0]+b[0][0][0], a[0][0][1]+b[0][0][1]], [a[0][1][0]+b[0][1][0], a[0][1][1]+b[0][1][1]]],
    [[a[1][0][0]+b[1][0][0], a[1][0][1]+b[1][0][1]], [a[1][1][0]+b[1][1][0], a[1][1][1]+b[1][1][1]]],
  ];
}

function fmtC2(c: C2): string {
  const eps = 1e-10;
  const r  = Math.abs(c[0]) < eps ? 0 : c[0];
  const im = Math.abs(c[1]) < eps ? 0 : c[1];
  const fr = (v: number) =>
    Math.abs(v - Math.round(v)) < eps
      ? String(Math.round(v))
      : v.toFixed(3).replace(/\.?0+$/, "");
  if (im === 0) return fr(r);
  if (r  === 0) return Math.abs(im) === 1 ? (im > 0 ? "i" : "-i") : `${fr(im)}i`;
  const iStr = Math.abs(im) === 1
    ? (im > 0 ? "+i" : "-i")
    : `${im > 0 ? "+" : ""}${fr(im)}i`;
  return `${fr(r)}${iStr}`;
}

function fmtMatrix(m: M2x2): [string, string] {
  const a = fmtC2(m[0][0]), b = fmtC2(m[0][1]);
  const c = fmtC2(m[1][0]), d = fmtC2(m[1][1]);
  const w = Math.max(a.length, c.length);
  const pad = (s: string) => s.padStart(w);
  return [`  ⎡ ${pad(a)}  ${b} ⎤`, `  ⎣ ${pad(c)}  ${d} ⎦`];
}

// ---------------------------------------------------------------------------
// Twist helpers for /qucalc — alphabet {^=0, v=1, >=2, <=3, /=4, \=5, +=6, -=7}
// ---------------------------------------------------------------------------

const TWIST_SYM: Record<string, number> = {
  "^": 0, "v": 1, ">": 2, "<": 3, "/": 4, "\\": 5, "+": 6, "-": 7,
};
const TWIST_NAME = ["^", "v", ">", "<", "/", "\\", "+", "-"];

function twistToSymbol(t: number): string { return TWIST_NAME[t] ?? "?"; }
function twistsToSymbolic(tw: Uint8Array): string { return [...tw].map(twistToSymbol).join(""); }

function parseSymbolicTwists(s: string): Uint8Array | null {
  const result: number[] = [];
  for (const c of s.replace(/\s/g, "")) {
    if (c >= "0" && c <= "7") result.push(Number(c));
    else if (c in TWIST_SYM) result.push(TWIST_SYM[c]);
    else return null;
  }
  return result.length > 0 ? new Uint8Array(result) : null;
}

function adjointHistory(tw: Uint8Array): Uint8Array {
  const out = new Uint8Array(tw.length);
  for (let i = 0; i < tw.length; i++) out[i] = tw[tw.length - 1 - i] ^ 1;
  return out;
}

function isSelfAdjoint(tw: Uint8Array): boolean {
  const adj = adjointHistory(tw);
  for (let i = 0; i < tw.length; i++) if (tw[i] !== adj[i]) return false;
  return true;
}

function resolveLemmaToBytes(twistsStr: string): Uint8Array | null {
  if (twistsStr.startsWith("cap:")) return tokenTwists(twistsStr);
  return parseSymbolicTwists(twistsStr);
}

// canonLemma / parseRefTokens live in lemma-parse.ts (pure, unit-tested).
// Reference token for display / input prefill: @name or @[name with spaces].
function lemmaRefStr(name: string): string {
  return /\s/.test(name) ? `@[${name}]` : `@${name}`;
}
// Bare name as a command argument (e.g. after /pass): name or [name with spaces].
function lemmaArgStr(name: string): string {
  return /\s/.test(name) ? `[${name}]` : name;
}

// First @ref in `arg` not in the store, formatted for display (or null).
function firstUnknownRef(arg: string): string | null {
  for (const t of parseRefTokens(arg))
    if (t.kind === "ref" && !lemmaStore.has(t.name)) return lemmaRefStr(t.name);
  return null;
}
// Parse a lone lemma name from an argument: accepts `name`, `[name with spaces]`,
// `@name`, or `@[name with spaces]`. Returns the canonical key.
function parseLemmaNameArg(s: string): string {
  let t = s.trim();
  if (t.startsWith("@")) t = t.slice(1).trim();
  const br = t.match(/^\[([^\]]*)\]$/);
  if (br) t = br[1];
  return canonLemma(t);
}
function expandLemmaRefs(arg: string): {
  expanded: string;
  components: Array<{ label: string | null; twists: string }>;
} | null {
  const components: Array<{ label: string | null; twists: string }> = [];
  const parts: string[] = [];
  for (const t of parseRefTokens(arg)) {
    if (t.kind === "ref") {
      const entry = lemmaStore.get(t.name);
      if (!entry) return null;
      const tw = tokenTwists(entry.twists);
      const resolved = entry.twists.startsWith("cap:") && tw
        ? twistsToSymbolic(tw)
        : entry.twists;
      parts.push(resolved);
      components.push({ label: t.name, twists: resolved });
    } else {
      parts.push(t.text);
      components.push({ label: null, twists: t.text });
    }
  }
  return { expanded: parts.join(""), components };
}

// ---------------------------------------------------------------------------
// Rendezvous helpers — locking, timeouts, commit application
// ---------------------------------------------------------------------------

function pickFreeNote(currency: string, N: number): NoteEntry | null {
  let exact: NoteEntry | null = null;
  let larger: NoteEntry | null = null;
  for (const n of noteStore.values()) {
    if (n.currency !== currency) continue;
    if (n.denomination === N) { exact = n; break; }
    if (n.denomination > N && (!larger || n.denomination < larger.denomination)) larger = n;
  }
  return exact ?? larger;
}

function detachFromFree(chosen: NoteEntry, N: number): { outgoing: string; change: NoteEntry | null } | null {
  if (!validateCapability(chosen.token)) return null;
  if (chosen.denomination === N) {
    noteStore.delete(chosen.token);
    return { outgoing: chosen.token, change: null };
  }
  const split = splitNote(chosen.token, N);
  if (!split) return null;
  const [paid, changeTok] = split;
  if (noteStore.has(paid) || noteStore.has(changeTok) || lockedNotes.has(paid) || lockedNotes.has(changeTok)) return null;
  const change: NoteEntry = { token: changeTok, currency: chosen.currency, denomination: chosen.denomination - N };
  noteStore.delete(chosen.token);
  noteStore.set(changeTok, change);
  return { outgoing: paid, change };
}

function lockToken(token: string, entry: NoteEntry, proposalId: string): void {
  lockedNotes.set(token, {
    token,
    currency: entry.currency,
    denomination: entry.denomination,
    receivedFrom: entry.receivedFrom,
    proposalId,
    lockedAt: Date.now(),
  });
}

function releaseLockedFor(proposalId: string): void {
  for (const [token, lock] of lockedNotes) {
    if (lock.proposalId !== proposalId) continue;
    noteStore.set(token, {
      token: lock.token,
      currency: lock.currency,
      denomination: lock.denomination,
      receivedFrom: lock.receivedFrom,
    });
    lockedNotes.delete(token);
  }
}

function scheduleProposalTimeout(id: string, ms: number): void {
  const existing = proposalTimers.get(id);
  if (existing !== undefined) clearTimeout(existing);
  const t = setTimeout(() => proposalTimedOut(id), ms) as unknown as number;
  proposalTimers.set(id, t);
}

function clearProposalTimeout(id: string): void {
  const t = proposalTimers.get(id);
  if (t !== undefined) clearTimeout(t);
  proposalTimers.delete(id);
}

function proposalTimedOut(id: string): void {
  const state = proposals.get(id);
  if (!state) return;
  releaseLockedFor(id);
  proposals.delete(id);
  proposalTimers.delete(id);
  saveNotes();
  renderNotes();
  if (state.role === "proposer" && qpeer) {
    const self = qpeer.peerId;
    const targets = uniqueParticipants(state.proposal).filter(p => p !== self);
    for (const t of targets) qpeer.send(t, { kind: "rdv-abort", id, reason: "timeout" });
  }
  addMessage("", `· rendezvous ${shortRdvId(id)} expired`, "system");
}

/// Apply a commit on this peer: for each row that names me, remove the locked
/// gives token and register the assigned gets token. Returns false if any
/// expectation is violated (in which case caller should not finalize state).
function applyCommit(state: ProposalState, commitRows: CommitRow[]): boolean {
  const myId = qpeer?.peerId ?? "";
  const myRows = state.proposal.rows.filter(r => r.participant === myId);
  const matched: CommitRow[] = [];
  const remaining = commitRows.filter(c => c.participant === myId);
  for (const myRow of myRows) {
    const idx = remaining.findIndex(c =>
      parseNoteLabel(c.getsToken)?.currency === myRow.gets.currency &&
      noteDenomination(c.getsToken) === myRow.gets.denomination &&
      parseNoteLabel(c.getsToken)?.kind === "note" &&
      validateCapability(c.getsToken));
    if (idx < 0) return false;
    matched.push(remaining[idx]);
    remaining.splice(idx, 1);
  }
  for (const cr of matched) {
    lockedNotes.delete(cr.givesToken);
    const parsed = parseNoteLabel(cr.getsToken);
    if (!parsed) continue;
    noteStore.set(cr.getsToken, {
      token: cr.getsToken,
      currency: parsed.currency,
      denomination: noteDenomination(cr.getsToken),
      receivedFrom: state.proposal.proposerName,
    });
  }
  return true;
}

// ---------------------------------------------------------------------------
// Slash command handler — returns collected output lines for broadcast
// ---------------------------------------------------------------------------

// A minimal modal for collecting secrets (passwords, recovery strings) WITHOUT
// routing them through the chat input — so nothing sensitive lands in the chat
// log, session log, input history, or a room broadcast. Self-contained inline
// styles (no CSS-class dependency); resolves to the field values in order, or
// null if cancelled. Password fields are masked (type=password).
interface SecureField { label: string; type: "password" | "text" | "textarea" | "date"; placeholder?: string; value?: string }
/**
 * Ask yes or no without stopping the page.
 *
 * `window.confirm` is synchronous: it blocks every timer, every callback and
 * every render until it is answered, so a dialog that opens behind another
 * window — or on a phone, where it is easy to miss — is indistinguishable from
 * the app having died. It was doing that in front of a deploy, which is the
 * worst place for it: the moment someone is deciding whether to spend phlo.
 */
function confirmDialog(title: string, body: string, okLabel = "OK", buttonOnly = false): Promise<boolean> {
  return new Promise((resolve) => {
    const overlay = document.createElement("div");
    overlay.className = "qos-dialog-overlay";
    overlay.dataset.confirmDialog = "true";
    const card = document.createElement("div");
    card.className = "qos-dialog";
    const h = document.createElement("div");
    h.textContent = title;
    h.className = "qos-dialog-title";
    const p = document.createElement("div");
    p.textContent = body;
    p.className = "qos-dialog-body";
    p.style.whiteSpace = "pre-wrap";
    p.style.maxHeight = "55vh";
    p.style.overflow = "auto";
    const row = document.createElement("div");
    row.className = "qos-dialog-row";
    const cancel = document.createElement("button");
    cancel.textContent = "Cancel";
    cancel.className = "qos-dialog-secondary";
    const ok = document.createElement("button");
    ok.textContent = okLabel;
    ok.className = "qos-dialog-primary";
    row.append(cancel, ok);
    card.append(h, p, row);
    overlay.appendChild(card);
    document.body.appendChild(overlay);

    let done = false;
    const close = (answer: boolean): void => {
      if (done) return;
      done = true;
      document.removeEventListener("keydown", onKey, true);
      overlay.remove();
      resolve(answer);
    };
    const isTop = (): boolean => {
      const dialogs = document.querySelectorAll('[data-confirm-dialog="true"]');
      return dialogs[dialogs.length - 1] === overlay;
    };
    const onKey = (e: KeyboardEvent): void => {
      if (!isTop()) return;
      if (e.key === "Escape") { e.preventDefault(); close(false); }
      else if (e.key === "Enter") {
        if (buttonOnly) {
          // Let native keyboard activation of the focused button work. An
          // unrelated Enter (including in the chat input) is not approval.
          if (e.target !== ok && e.target !== cancel) {
            e.preventDefault();
            e.stopImmediatePropagation();
          }
          return;
        }
        e.preventDefault(); close(true);
      }
    };
    document.addEventListener("keydown", onKey, true);
    cancel.addEventListener("click", () => { if (isTop()) close(false); });
    ok.addEventListener("click", () => { if (isTop()) close(true); });
    overlay.addEventListener("click", (e) => { if (isTop() && e.target === overlay) close(false); });
    setTimeout(() => { if (isTop()) (buttonOnly ? cancel : ok).focus(); }, 0);
  });
}

function secureDialog(title: string, fields: SecureField[], submitLabel = "OK"): Promise<string[] | null> {
  return new Promise((resolve) => {
    const overlay = document.createElement("div");
    overlay.className = "qos-dialog-overlay";
    const card = document.createElement("div");
    card.className = "qos-dialog";
    const h = document.createElement("div");
    h.textContent = title;
    h.className = "qos-dialog-title";
    card.appendChild(h);

    const inputs: (HTMLInputElement | HTMLTextAreaElement)[] = [];
    for (const f of fields) {
      const lab = document.createElement("label");
      lab.textContent = f.label;
      lab.className = "qos-dialog-label";
      card.appendChild(lab);
      const el = document.createElement(f.type === "textarea" ? "textarea" : "input") as HTMLInputElement | HTMLTextAreaElement;
      if (f.type !== "textarea") (el as HTMLInputElement).type = f.type;
      if (f.placeholder) el.placeholder = f.placeholder;
      if (f.value) el.value = f.value;
      el.className = f.type === "textarea" ? "qos-dialog-textarea" : "qos-dialog-input";
      card.appendChild(el);
      inputs.push(el);
    }

    const btnRow = document.createElement("div");
    btnRow.className = "qos-dialog-row";
    const cancelBtn = document.createElement("button");
    cancelBtn.textContent = "Cancel";
    cancelBtn.className = "qos-dialog-secondary";
    const okBtn = document.createElement("button");
    okBtn.textContent = submitLabel;
    okBtn.className = "qos-dialog-primary";
    btnRow.appendChild(cancelBtn);
    btnRow.appendChild(okBtn);
    card.appendChild(btnRow);
    overlay.appendChild(card);
    document.body.appendChild(overlay);
    setTimeout(() => inputs[0]?.focus(), 0);

    let done = false;
    const close = (result: string[] | null) => {
      if (done) return;
      done = true;
      document.removeEventListener("keydown", onKey, true);
      overlay.remove();
      resolve(result);
    };
    const submit = () => close(inputs.map((el) => el.value));
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") { e.preventDefault(); close(null); }
      else if (e.key === "Enter" && !(e.target instanceof HTMLTextAreaElement)) { e.preventDefault(); submit(); }
    };
    document.addEventListener("keydown", onKey, true);
    cancelBtn.addEventListener("click", () => close(null));
    okBtn.addEventListener("click", submit);
    overlay.addEventListener("click", (e) => { if (e.target === overlay) close(null); });
  });
}

// ---------------------------------------------------------------------------
// /rholang — the program editor
//
// A rholang program is not a command line: it has newlines, braces and quotes,
// and a chat input takes one line at a time with Enter meaning "send". So
// `/rholang eval` and `/rholang deploy` open an editor — highlighted, linted as
// you type, with somewhere to put the indentation. A program passed inline
// (`/rholang eval return!(42)`) skips it and runs as typed.
// ---------------------------------------------------------------------------

const RHOLANG_HELP = [
  "/rholang — run rholang on rnode, an RChain node.",
  "  /rholang eval          — run a program and read the result back. Nothing is signed,",
  "                           nothing is stored, no block is produced.",
  "  /rholang deploy        — sign a program and submit it. Costs phlo, lands in a block.",
  "  /rholang echo [deploy] — show the program that would be sent, and send nothing.",
  "                           Every program is wrapped before it leaves the browser; this is that.",
  "  /rholang explain [program] — what it will do, where, what it costs; and asks an AI in the room to read it.",
  "  /rholang read [name]   — read what is on a name now; no name means the last deploy's.",
  "                           A deploy waits on consensus, which can take minutes. The value sits",
  "                           on its name until read, so nothing is lost by collecting it later.",
  "  /rholang status        — what rnode is: version, shard, height, phlo floor.",
  "  /rholang powerbox      — the names every program gets, and what each one takes.",
  "  /rholang macros        — the approved capability macro library ($name sites).",
  "  /rholang macro <n> …   — expand one macro on its own, when it is the whole program.",
  "  $name(args)            — run a chain macro straight from the room line: $balance($me),",
  "                           $transfer(10, \"1111…\"), $verify(@x), $( …inline program… ).",
  "",
  "  The locker — your names and your identity record, kept on chain:",
  "  /rholang locker        — where it is · locker <uri> · locker install",
  "  /rholang register      — create your identity record (a REV address anchors it)",
  "  /rholang bind <n> <uri>  — give a capability a name of your own",
  "  /rholang resolve <n>   — what you call that · record — your whole record",
  "  /rholang grant <n>     — a write-only capability for that one name",
  "  Each is its own deploy: your identity exists only inside one.",
  "",
  "  A program's macro call sites expand before it is linted or signed: $name(…)",
  "  from the library above, or from what this room defined with /macro (%name is a",
  "  deprecated alias — $ is illegal in rholang, so a missed expansion fails loud).",
  "  /rholang echo shows the result, which is what answers should-I-sign-this.",
  "",
  "  eval and deploy open an editor: syntax-highlighted, linted as you type,",
  "  Ctrl+Enter to run, Esc to cancel. Insert a .rho from disk at the cursor,",
  "  or drop one in, and save what you have written back out. Inserting rather",
  "  than replacing lets one program be assembled from several files.",
  "  It keeps what you last wrote,",
  "  so you can change one thing and run it again; Clear empties it.",
  "  A program written inline — /rholang eval return!(42) — runs as typed.",
  "  In the message box, Shift+Enter (or a line ending in \\) keeps writing on",
  "  the next line, and a pasted program keeps its lines. Enter sends the lot;",
  "  Esc drops the held lines.",
  "",
  "  Configuration:",
  "  /rholang config               — show all of it",
  "  /rholang rnode <url>          — rnode HTTP API (default: the testnet, https://testnet.rhobot.net · the rholang playground is https://rnodeapi.rhobot.net · a localnet is http://127.0.0.1:40403)",
  "  /rholang shard <id>           — shard the deploy is valid in (default root)",
  "  /rholang phlo <limit> [price] — what a deploy may spend",
  "  /rholang key generate|<hex>|show|forget — the secp256k1 deploy key (this browser only)",
  "",
  "  eval runs in a read-only sandbox over finalized state. Pure rholang and the",
  "  qucalc powerbox both return values there. What it cannot reach is a deploy's",
  "  own identity — rho:rchain:deployId and deployerId are unbound, since an",
  "  exploratory deploy is not a deploy. Those need deploy.",
];

/**
 * Open the editor, then run what it gives back.
 *
 * A program is not one line of chat: it needs room, indentation, and a way to
 * see its own shape. The editor owns the text; this owns lint-and-run.
 */
function editRholang(mode: "eval" | "deploy", seed: string, echoOnly = false, explainOnly = false): void {
  const cfg = loadNodeConfig();
  void (async () => {
    const written = await openRholangEditor({
      mode,
      seed,
      // Deploy's names are the superset, and the editor can end in either mode
      // now, so highlight against them: `deployId`/`deployerId` are marked in
      // scope in a program that is then evaluated, where rnode reports them
      // unbound — which is what /rholang eval's own help says it will.
      scope: ["return", ...powerboxNames("deploy")],
      nodeUrl: cfg.url,
      // Asked live rather than passed in: the editor stays open across a node
      // starting or stopping, and a status from when it opened would be a
      // statement about the past.
      status: async () => {
        try {
          const st = await nodeStatus(loadNodeConfig());
          const mismatch = st.shardId && cfg.shard && st.shardId !== cfg.shard;
          return `rnode ${st.version?.node ?? "?"} · shard ${st.shardId ?? "?"}`
            + `${mismatch ? ` ⚠ you are set to ${cfg.shard}` : ""}`
            + ` · block ${st.latestBlockNumber ?? "?"} · phlo ≥ ${st.minPhloPrice ?? "?"}`;
        } catch {
          return "not answering";
        }
      },
      // Lint what would actually be sent, not the raw buffer: `$macro(…)` and a
      // `… as (a, b) { … }` capture clause are not rholang, so linting the text
      // as typed reports a spurious error on every macro line. Expand (silently)
      // and wrap first; surface an expansion error as the lint error.
      lint: async (raw: string) => {
        // The editor also accepts a macro definition — `define name(x) <body>`
        // (or `/macro define …`) — so a fragment written here can be saved as a
        // `$name(…)` without leaving for the chat box. Lint it as a definition.
        const def = matchDefineBuffer(raw);
        if (def !== null) {
          try { parseDefinition(def); return { ok: true, errors: [] }; }
          catch (e) { return { ok: false, errors: [(e as Error)?.message ?? String(e)] }; }
        }
        // A `$macro(…) as <pat> { …` whose block is still being typed is a
        // continuation, not a broken program — reject so the editor clears the
        // status line (its `.catch` does) rather than flashing an error.
        const peek = expandMacroProgram(resolveClientTokens(raw, () => {}));
        if (peek.incomplete?.length) throw new Error(peek.incomplete[0].message);
        const notes: string[] = [];
        let program: string;
        try {
          const expanded = expandRholangMacros(raw, (t) => { if (t.startsWith("✗")) notes.push(t.replace(/^✗\s*/, "")); });
          if (notes.length) return { ok: false, errors: notes };
          const cfg2 = loadNodeConfig();
          program = mode === "deploy"
            ? wrapProgram(expanded, "deploy", cfg2.resultNonce ?? 1)
            : wrapProgram(expanded, "eval");
        } catch (e) {
          return { ok: false, errors: [(e as Error)?.message ?? String(e)] };
        }
        return lintRholang(program);
      },
      // Per device, not per room: a program is written against an rnode, and the
      // same one is usually run from whichever room you happen to be in.
      draftKey: "qos-rholang-draft",
    });
    if (written === null) { addMessage("", "cancelled — nothing run", "system"); return; }
    // The editor says which button ended it, so the verb that opened it is only
    // a default: a program written to be evaluated can be deployed on the spot.
    const { source, mode: chosen, action } = written;
    // A macro definition typed into the editor registers rather than runs — the
    // body is exactly the rholang you would otherwise deploy, now reusable as a
    // `$name(…)` site.
    const definition = matchDefineBuffer(source);
    if (definition !== null) {
      defineMacro(definition, (t) => addMessage("", t, "system"));
      return;
    }
    // The button explains without asking the room; `/rholang explain` asks. The
    // difference is who decided to publish the program, and it should stay the
    // person rather than the button.
    if (action === "explain" || explainOnly) { explainRholang(chosen, source); return; }
    if (action === "show" || echoOnly) { echoRholang(chosen, source); return; }
    runRholangProgram(chosen, source);
  })();
}

/**
 * Pick files, hash them, keep the bytes, and tell the room what exists.
 *
 * Deliberately not a broadcast of the file: a library entry is a name for
 * something, and the bytes move later, to whoever asks. Adding an entry the
 * room already has is not an error — the hash is the content, so both peers
 * are talking about the same thing, and the second one has simply become
 * another holder of it.
 */
function addFilesToLibrary(dropped?: FileList | File[]): void {
  if (dropped) { void ingestFiles([...dropped]); return; }
  const input = document.createElement("input");
  input.type = "file";
  input.multiple = true;
  input.addEventListener("change", () => { void ingestFiles([...(input.files ?? [])]); });
  input.click();
}

// Private library proxies are scoped to a room and its resource holder.
// No private bytes, targets or approvals are sent by the public sync path.
const privateLibraries = new Map<string,{store:LibraryProxyStore;fetch:LibraryFetch}>();
function privateLibrary(ctx:RoomContext){
  let service=privateLibraries.get(ctx.roomId);
  if(service)return service;
  const store=new LibraryProxyStore(ctx.roomId);
  const say=(text:string)=>{
    if(rooms.get(ctx.roomId)!==ctx)return;
    const prev=activeRoom;setActiveRoom(ctx);
    try{addMessage("",text,"system");}finally{setActiveRoom(prev);}
  };
  const fetch=createLibraryFetch({
    peer:()=>ctx.qpeer,say,label:id=>ctx.peerNames.get(id)??shortId(id),
    bytesFor:async()=>null,
    received:async()=>{throw Error("public transfer not accepted in private library");},
    proxyFor:(id,from)=>store.source(id,from),
    receivedProxy:(file)=>{
      const url=URL.createObjectURL(file),a=document.createElement("a");
      a.href=url;a.download=file.name||"file";
      document.body.append(a);a.click();a.remove();
      setTimeout(()=>URL.revokeObjectURL(url),60_000);
    },
  });
  service={store,fetch};privateLibraries.set(ctx.roomId,service);return service;
}
/** Hand a peer the invitations waiting for them. A direct link is needed, so
 * without one this asks for it; the channel opening calls back here. */
const invitesInHand=new Set<string>();   // one delivery at a time per peer, or they'd see it twice
async function deliverProxyInvites(ctx:RoomContext,peerId:string):Promise<void>{
  const key=ctx.roomId+"|"+peerId;
  if(invitesInHand.has(key))return;
  invitesInHand.add(key);
  try{await sendProxyInvites(ctx,peerId);}finally{invitesInHand.delete(key);}
}
async function sendProxyInvites(ctx:RoomContext,peerId:string):Promise<void>{
  const actor=dyncapState?.anchor;
  if(!actor||!await LibraryProxyStore.exists(ctx.roomId))return;
  const {store}=privateLibrary(ctx);
  const due=(await store.list(actor)).filter(r=>r.recipient?.peer===peerId&&r.recipient.sent===false&&r.proxy.enabled);
  if(!due.length||rooms.get(ctx.roomId)!==ctx||dyncapState?.anchor!==actor)return;
  const peer=ctx.qpeer;
  if(!peer?.directChannelIdentity(peerId)){if(ctx.peers.has(peerId))peer?.ensureConnected(peerId);return;}
  for(const row of due)
    if(peer.send(peerId,{kind:"lib-proxy-grant",id:row.proxy.id},{bulk:true}))await store.markSent(actor,row.proxy.id);
}
/** Group shares follow the group one way: whoever leaves loses access by
 * itself, and whoever joins is only pointed out. A roster here can come from
 * any peer's sync, so it may take access away but never give it. */
const shareChecks=new Map<string,ReturnType<typeof setTimeout>>();
const shareJoinersTold=new Set<string>();
function followGroupShares(ctx:RoomContext):void{
  clearTimeout(shareChecks.get(ctx.roomId));
  shareChecks.set(ctx.roomId,setTimeout(()=>{
    shareChecks.delete(ctx.roomId);
    void checkGroupShares(ctx).catch(e=>console.warn("[private library] group shares not checked",e));
  },300));
}
async function checkGroupShares(ctx:RoomContext):Promise<void>{
  const actor=dyncapState?.anchor;
  if(!actor||rooms.get(ctx.roomId)!==ctx||!await LibraryProxyStore.exists(ctx.roomId))return;
  const {store}=privateLibrary(ctx);
  const rows=await store.list(actor);
  const say=(text:string)=>{
    if(rooms.get(ctx.roomId)!==ctx)return;
    const prev=activeRoom;setActiveRoom(ctx);
    try{addMessage("",text,"system");}finally{setActiveRoom(prev);}
  };
  for(const gid of new Set(rows.flatMap(r=>r.recipient?.group??[]))){
    const g=ctx.groupStore.get(gid);
    if(!g)continue;   // not loaded, or forgotten here: no evidence anyone left
    for(const row of await store.endGroup(actor,gid,new Set(Object.keys(g.members))))
      say((row.recipient?.label||"Someone")+" is no longer in “"+g.name+"”, so their private access to "+proxyFileName(row)+" has ended.");
    const shared=rows.filter(r=>r.recipient?.group===gid);
    const have=new Set(shared.map(r=>r.recipient!.peer));
    for(const m of Object.values(g.members)){
      const told=ctx.roomId+"|"+gid+"|"+m.peerId;
      if(m.peerId===myPeerId()||have.has(m.peerId)||shareJoinersTold.has(told))continue;
      shareJoinersTold.add(told);
      say("“"+g.name+"” now lists "+memberLabel(g,m.peerId)+", who doesn't have the files you shared with it. To share "+
        proxyFileName(shared[0])+": /file proxy add "+m.peerId+" proxy:"+shared[0].proxy.id);
    }
  }
}
function proxyFileName(row:{proxy:{target:string};files?:Record<string,{name:string}>}):string{
  return "“"+(row.files?.[row.proxy.target]?.name??"file")+"”";
}
/** A peer in this room by id or unique name, linked directly or not yet. */
function roomPeer(ctx:RoomContext,name:string):string|null{
  if(ctx.peers.has(name))return name;
  const matches=[...ctx.peerNames].filter(([id,label])=>label.toLowerCase()===name.toLowerCase()&&ctx.peers.has(id));
  return matches.length===1?matches[0][0]:null;
}
function privatePeer(ctx:RoomContext,name:string):string|null{
  if(ctx.qpeer?.hasChannel(name))return name;
  const matches=[...ctx.peerNames].filter(([id,label])=>
    label.toLowerCase()===name.toLowerCase()&&ctx.qpeer?.hasChannel(id));
  return matches.length===1?matches[0][0]:null;
}
function privateLibraryCommand(ctx:RoomContext,arg:string,say:(text:string)=>void):void{
  const [op="",...args]=arg.trim().split(/\s+/);
  const actor=dyncapState?.anchor;
  const service=privateLibrary(ctx);
  const report=(text:string)=>{
    if(rooms.get(ctx.roomId)!==ctx)return;
    const prev=activeRoom;setActiveRoom(ctx);
    try{addMessage("",text,"system");}finally{setActiveRoom(prev);}
  };
  const idOf=(v:string|undefined)=>/^proxy:[0-9a-f]{64}$/.test(v??"")?v!.slice(6):null;
  const fail=()=>report("private library: operation refused or storage unavailable");
  if(op==="get"){
    const id=idOf(args.at(-1)),from=privatePeer(ctx,args.slice(0,-1).join(" "));
    const waiting=id&&!from?roomPeer(ctx,args.slice(0,-1).join(" ")):null;
    if(waiting){ctx.qpeer?.ensureConnected(waiting);say("Connecting directly to "+(ctx.peerNames.get(waiting)??shortId(waiting))+". Try again in a few seconds.");return;}
    if(!id||!from){say("usage: /file proxy get <unique peer name or id> <proxy:token> (direct peer required)");return;}
    service.fetch.wantProxy(id,from);return;
  }
  if(op==="cancel"){service.fetch.cancel();return;}
  if(!actor){say("private library: local identity not ready");return;}
  if(op==="create"){
    const from=privatePeer(ctx,args.join(" ")),peer=ctx.qpeer;
    const session=from&&peer?.directChannelIdentity(from);
    if(!from||!peer||!session){say("usage: /file proxy create <unique direct peer name or id>");return;}
    const input=document.createElement("input");input.type="file";input.multiple=true;
    input.addEventListener("change",()=>{
      const files=[...(input.files??[])];
      if(!files.length)return;
      if(dyncapState?.anchor!==actor||rooms.get(ctx.roomId)!==ctx||
         ctx.qpeer!==peer||peer.directChannelIdentity(from)!==session){
        report("private library: identity or direct peer changed; select again");return;
      }
      void service.store.create(actor,from,files,ctx.peerNames.get(from)??"").then(row=>{
        report("Private READ proxy created: proxy:"+row.proxy.id+" (local token; not room-published).");
        if(dyncapState?.anchor===actor&&ctx.qpeer===peer&&peer.directChannelIdentity(from)===session){
          void deliverProxyInvites(ctx,from).catch(fail);
        }else report("Direct recipient changed; no token was sent.");
      }).catch(e=>report("private library: "+(e instanceof Error&&e.message||"operation refused or storage unavailable")));
    });
    input.click();return;
  }
  if(op==="list"&&!args.length){
    void service.store.list(actor).then(rows=>{
      report(rows.length?"Your local private proxies:":"No private proxies owned by this identity.");
      for(const row of rows){
        const p=row.proxy,who=row.recipient;
        const state=!p.enabled?"revoked":p.expires===null?"enabled":p.expires<=Date.now()?"expired":"enabled until "+new Date(p.expires).toLocaleString();
        report("proxy:"+p.id+" · for "+(who?(who.label||shortId(who.peer)):"unknown")+
          (who?.group?" in “"+(ctx.groupStore.get(who.group)?.name??"a group")+"”":"")+(who?.sent===false?" (not invited yet)":"")+" · "+(row.files?.[p.target]?.name??"file")+" · "+state+
        " · version "+p.version+" · target "+p.target+" · allowed "+row.targets.map(h=>h+(row.files?.[h]?" ("+row.files[h].name+")":"")).join(", "));
      }
    }).catch(fail);return;
  }
  if(op==="share"||op==="unshare"){
    const g=findGroup(args.join(" "));
    if(!g){say("usage: /file proxy "+op+" <group name>");return;}
    const members=()=>{
      const now=ctx.groupStore.get(g.id);
      return now?Object.keys(now.members).filter(p=>p!==myPeerId()).map(peer=>({peer,label:memberLabel(now,peer),group:g.id})):[];
    };
    const moved=()=>dyncapState?.anchor!==actor||rooms.get(ctx.roomId)!==ctx;
    if(op==="unshare"){
      if(!window.confirm("End private access for everyone you shared files with through “"+g.name+"”?"))return;
      if(moved())return;
      void service.store.endGroup(actor,g.id,new Set()).then(rows=>
        report(rows.length?"Ended "+rows.length+" private share(s) with “"+g.name+"”. Files already downloaded can't be taken back."
          :"You have no private shares with “"+g.name+"”.")).catch(fail);
      return;
    }
    const to=members();
    if(!to.length){say("“"+g.name+"” has nobody else in it yet.");return;}
    const input=document.createElement("input");input.type="file";input.multiple=true;
    input.addEventListener("change",()=>{
      const files=[...(input.files??[])];
      if(!files.length)return;
      const same=members().map(r=>r.peer).sort().join()===to.map(r=>r.peer).sort().join();
      if(moved()||!same){report("private library: your identity or the group changed; run it again");return;}
      // The names are the check: the roster is this browser's copy.
      if(!window.confirm("Share "+files.map(f=>f.name).join(", ")+" privately with "+to.map(r=>r.label).join(", ")+"?"))return;
      if(moved())return;
      void service.store.share(actor,to,files).then(async rows=>{
        report("Shared privately with "+rows.length+" member(s) of “"+g.name+"”. Each has their own access, so you can end one alone (/file proxy list). "+
          "Anyone who leaves the group loses access. Anyone not here now is invited when they are next in the room with you.");
        for(const r of to)await deliverProxyInvites(ctx,r.peer);
      }).catch(e=>report("private library: "+(e instanceof Error&&e.message||"operation refused or storage unavailable")));
    });
    input.click();return;
  }
  if(op==="add"){
    const source=idOf(args.at(-1)),to=roomPeer(ctx,args.slice(0,-1).join(" "));
    if(!source||!to){say("usage: /file proxy add <peer name or id> <proxy:token>");return;}
    void service.store.list(actor).then(async rows=>{
      const gid=rows.find(r=>r.proxy.id===source)?.recipient?.group;
      const group=gid&&ctx.groupStore.get(gid)?.members[to]?gid:undefined;
      const label=ctx.peerNames.get(to)??shortId(to);
      const row=await service.store.add(actor,source,{peer:to,label,group});
      report("Shared "+proxyFileName(row)+" privately with "+label+".");
      await deliverProxyInvites(ctx,to);
    }).catch(e=>report("private library: "+(e instanceof Error&&e.message||"operation refused or storage unavailable")));
    return;
  }
  const id=idOf(args[0]);
  if(id&&op==="delete"&&args.length===1){
    if(!window.confirm("Delete this private file proxy and its stored copy? This can't be undone."))return;
    if(dyncapState?.anchor!==actor||rooms.get(ctx.roomId)!==ctx)return;
    void service.store.remove(actor,id).then(result=>
      report(result.ok?"Private proxy deleted; its token no longer works.":"Private proxy refused: "+result.reason)).catch(fail);
    return;
  }
  if(id&&["set","revoke","enable","expire"].includes(op)){
    const target=args[1];
    if(op==="set"&&(!/^[0-9a-f]{64}$/.test(target??"")||args.length!==2)||
       (op==="revoke"||op==="enable")&&args.length!==1||
       op==="expire"&&(args.length!==2||!/^\d+$/.test(target??"")||Number(target)<1||Number(target)>10080)){
      say("invalid proxy mutation; see /file proxy help");return;
    }
    const change=op==="set"?{target}:op==="expire"?{expires:Date.now()+Number(target)*60_000}:{enabled:op==="enable"};
    // Authority changes must be an explicit local choice, including when a
    // macro proposes the command. No remote proxy-set envelope is accepted.
    if(!window.confirm("Change this locally owned private file proxy ("+op+")?"))return;
    if(dyncapState?.anchor!==actor||rooms.get(ctx.roomId)!==ctx)return;
    void service.store.mutate(actor,id,change).then(result=>
      report(result.ok?"Private proxy updated; holder token unchanged.":"Private proxy refused: "+result.reason)).catch(fail);
    return;
  }
  say("/file proxy create <peer> · share/unshare <group> · add <peer> <proxy:token> · list · get <peer> <proxy:token> · set <proxy:token> <allowed hash> · revoke/enable/delete <proxy:token> · expire <proxy:token> <minutes> · cancel");
  say("Private bytes are not indexed or announced. Access is bound to the selected direct peer lease, not an independently verified global UID. Previously downloaded bytes cannot be unshared.");
}

function ingestFiles(files: File[]): Promise<void> {
  return (async () => {
      if (!files.length) return;
      for (const file of files) {
        const hash = await hashBlob(file);
        const kept = await putBytes(hash, file);
        if (!kept) {
          addMessage("", `⚠ could not keep ${file.name} — this browser's storage refused it, so the entry would name bytes nobody has`, "system");
          continue;
        }
        heldFiles.add(hash);
        announceHeld();
        const known = libraryStore.get(hash);
        if (known) {
          saveLibrary();
          renderLibrary();
          addMessage("", `● you are now holding ${known.name} (${shortHash(hash)}) — already in the library`, "system");
          continue;
        }
        const entry: LibraryEntry = {
          hash, name: file.name, mime: file.type || "application/octet-stream",
          size: file.size, addedBy: myPeerId(), addedLabel: myName || shortId(myPeerId()),
          at: Date.now(),
        };
        libraryStore.set(hash, entry);
        saveLibrary();
        signedBroadcast({ kind: "library-entry", entry });
        addMessage("", `● added ${entry.name}  ${fmtFileSize(entry.size)}  ${shortHash(hash)}`, "system");
      }
      renderLibrary();
  })();
}

/**
 * Retract an entry — for everyone if it is yours, from this view otherwise.
 *
 * The same rule the rest of the room's state follows (`/forget`): an owner
 * retracts, anyone else hides. Tombstoned either way, so a peer's next sync
 * does not heal it back.
 */
function forgetLibraryEntry(entry: LibraryEntry): void {
  const mine = entry.addedBy === myPeerId();
  libraryStore.delete(entry.hash);
  retracted.add(`library:${entry.hash}`);
  saveRetracted();
  if (heldFiles.has(entry.hash)) { heldFiles.delete(entry.hash); void dropBytes(entry.hash); }
  saveLibrary();
  renderLibrary();
  if (mine) {
    signedBroadcast({ kind: "retract", what: "library", id: entry.hash });
    addMessage("", `retracted ${entry.name} — removed for everyone`, "system");
  } else {
    addMessage("", `hid ${entry.name} — it is ${entry.addedLabel}'s to retract for the room`, "system");
  }
}

/**
 * The wrapper forwards `return` with a single binder (`for (@__value <- return)`),
 * so a `return!(…)` at the program's top level must send exactly one value.
 * Returns the offending arity (0, or ≥2) of the first bad `return!` — or null if
 * every `return!(…)` sends one value (nested parens / strings respected). A
 * `return!` inside another `for` binding could still legitimately be polyadic,
 * but at the top level it is almost always the mistake it looks like.
 */
function returnArityIssue(source: string): number | null {
  for (const m of source.matchAll(/(?<![A-Za-z0-9_])return\s*!\s*\(/g)) {
    const open = m.index! + m[0].length - 1;
    let depth = 0, commas = 0, i = open, inStr: string | null = null, nonEmpty = false;
    for (; i < source.length; i++) {
      const c = source[i];
      if (inStr) { if (c === "\\") i++; else if (c === inStr) inStr = null; continue; }
      if (c === '"' || c === "`") { inStr = c; nonEmpty = true; continue; }
      if (c === "(" || c === "[" || c === "{") { depth++; continue; }
      if (c === ")" || c === "]" || c === "}") { depth--; if (depth === 0) break; continue; }
      if (c === "," && depth === 1) commas++;
      if (depth === 1 && !/\s/.test(c)) nonEmpty = true;
    }
    if (i >= source.length) continue;            // unbalanced — leave it to the linter
    const arity = nonEmpty ? commas + 1 : 0;
    if (arity !== 1) return arity;
  }
  return null;
}

/**
 * Say what a program will do, before it does it.
 *
 * Not a summary of the rholang — nothing here reads the program's meaning, and
 * a tool that guessed at it would be worse than nothing. It is the account the
 * app can give truthfully: where this goes, what it costs, which of rnode's
 * powers it reaches and what each answers, whether anything comes back, and
 * what a deploy does that an evaluation does not. Show answers "what exactly
 * is sent"; this answers "what will happen if I do".
 */
function explainRholang(mode: "eval" | "deploy", source: string, ask = false): void {
  const cfg = loadNodeConfig();
  const ctx = activeRoom;
  void explainRholangAsync(mode, source, cfg, ask, ctx);
}

/** The question put to an AI that can read the program, in one place. */
const EXPLAIN_ASK = "explain this rholang program and any security concerns, briefly:";

async function explainRholangAsync(mode: "eval" | "deploy", source: string, cfg: NodeConfig, ask: boolean, ctx: RoomContext): Promise<void> {
  // Answers arrive after awaits, so each one says which room it belongs to.
  const line = (t: string): void => { inRoom(ctx, () => addMessage("", t, "system")); };
  const out: string[] = [];
  const say = (l: string) => out.push(l);

  say(mode === "deploy"
    ? `deploy → ${cfg.url}  ·  shard ${cfg.shard}`
    : `evaluate → ${cfg.url}  ·  read-only, over finalized state`);

  if (mode === "deploy") {
    say(`  costs up to ${cfg.phloLimit} phlo at ${cfg.phloPrice} — charged whether or not it succeeds, and it lands in a block`);
    if (cfg.key) {
      say(`  signed with this browser's key, as ${revAddressOf(cfg.key)}`);
      say(`  what the program sends to \`return\` is written to your registry slot at ${registryUriOf(cfg.key)}`);
      say(`     (/rholang read fetches it back; the nonce advances on every write)`);
    } else {
      say("  ⚠ no signing key on this browser — Other ▸ If you use a chain ▸ Make a signing key");
    }
  } else {
    say("  nothing is signed, nothing is stored, no block is made and nothing is charged");
    say("  `deployId` and `deployerId` are unbound here — an exploratory deploy has no identity of its own");
  }

  const used = powerboxUsed(source, mode);
  if (used.length) {
    say(`reaches ${used.length} of rnode's powers:`);
    for (const e of used) {
      say(`  ${e.sig}`);
      if (e.returns) say(`     → ${e.returns}`);
    }
  } else {
    say("reaches none of rnode's powers — it is pure rholang");
  }

  // Call sites expand before anything is linted or signed, so what runs is not
  // quite what is written. Naming them is the cue to press Show.
  const sites = [...source.matchAll(/(?<![A-Za-z0-9_])([%$])([A-Za-z][\w-]*)\s*\(/g)];
  if (sites.length) {
    const names = [...new Set(sites.map((m) => m[1] + m[2]))];
    say(`expands ${sites.length} macro call site${sites.length === 1 ? "" : "s"} before anything is signed: ${names.join(", ")}`);
    say("     Show displays the result — that is what actually runs");
  }

  // A program that never answers `return` is the commonest way to get an empty
  // result and think the node is broken.
  if (!/(\breturn\s*!|\*return\b)/.test(source)) {
    say("⚠ nothing is sent to `return`, so nothing comes back — the run will look empty");
  } else {
    // The wrapper receives it with one binder — `for (@__value <- return)` — so
    // `return!(a, b)` (polyadic) or `return!()` never matches and the run still
    // looks empty. Send one value: `return!((a, b))`.
    const bad = returnArityIssue(source);
    if (bad !== null) {
      say(bad === 0
        ? "⚠ `return!()` sends nothing — the wrapper reads `return` with one binder, so this won't report. Send one value: `return!(x)`"
        : `⚠ \`return!(…)\` sends ${bad} values — the wrapper reads \`return\` with one binder, so this won't report. Wrap them in one tuple: \`return!((…))\``);
    }
  }

  addMessage("", `📖 what this ${mode === "deploy" ? "deploy" : "evaluation"} will do`);
  for (const l of out) line("  " + l);

  // What explaining a program actually wants is somebody who can read it, and
  // that is an AI in the room — not an rnode, which only says whether the thing
  // would run. So the agent comes first and the node is a footnote.
  //
  // Offered rather than sent: asking posts the program to the room, and that is
  // the user's call, not a side effect of pressing a button.
  const advisor = [...peers].find((p) => peerAgents.has(p));
  const oneLine = source.replace(/\s+/g, " ").trim().slice(0, 400);
  if (advisor && ask) {
    // Typing the command IS the consent: the program goes to the room, where
    // the agent reads it and answers where everyone can see the answer.
    const cmd = peerAgents.get(advisor) === "facilitator" ? "facil" : peerAgents.get(advisor);
    qpeer?.broadcast({ kind: "chat", text: `/${cmd} ask ${EXPLAIN_ASK} ${oneLine}` });
    line(`  🤖 asked ${peerLabel(advisor)} to read it — the program went to the room with the question`);
  } else if (advisor) {
    line(`  🤖 ${peerLabel(advisor)} can read the program itself — press Enter to ask `
      + "(it posts the program to the room)");
    msgInput.value = `/rholang explain ${oneLine}`;
    msgInput.focus();
  } else {
    line("  🤖 no AI is in the room to read the program itself — an agent with --ai answers "
      + "“what does this do, and what should worry me”, which nothing here can");
  }

  // And whether the node it names is even there — a footnote, because it is
  // about running rather than understanding, and Explain is useful with no
  // rnode at all.
  try {
    const st = await nodeStatus(cfg);
    line(`  · ${cfg.url} answers — rnode ${st.version?.node ?? "?"}, shard ${st.shardId ?? "?"}, block ${st.latestBlockNumber ?? "?"}`);
    if (st.shardId && cfg.shard && st.shardId !== cfg.shard) {
      line(`  ⚠ it is shard ${st.shardId} and you are set to ${cfg.shard} — a deploy for the wrong shard is rejected (/rholang shard ${st.shardId})`);
    }
  } catch {
    line(`  · ${cfg.url} does not answer, so nothing would run yet`
      + (cfg.url === DEFAULT_NODE_CONFIG.url
        ? " — bash scripts/localnet/run-node.sh starts the one in this repo"
        : `, and neither would ${DEFAULT_NODE_CONFIG.url}`));
  }

  line("  nothing has been run — Show for what would be sent, or run it from the editor");
}

/**
 * Print the program as it would be sent, without sending it.
 *
 * The deploy form is shown with a placeholder result name: a real deploy mints a
 * fresh one per submission, so the name here shows the shape of the forwarder
 * rather than the name any particular deploy will use.
 */
/**
 * Expand a rholang program's macro call sites — both libraries, in one pass
 * each, before anything is linted, echoed or signed.
 *
 *   `%name(…)`  the approved capability library that ships with the app
 *               (rholang-macros.js): typed templates, arguments structurally
 *               validated, one source shared with the room agent.
 *   `$name(…)`  what this room wrote for itself (macro-lang.js).
 *
 * Built-ins expand first, so a room macro may be written in terms of one.
 *
 * Errors never abort: a site that fails is left exactly as written. A leftover
 * `$` is a hard error at rnode, `$` being illegal rholang; a leftover `%` is
 * rholang's modulo operator and will not be, which is why the report matters
 * more for that half.
 */
/**
 * `$me` — a client-side token, resolved to this browser's own REV address (a
 * quoted rholang string) before the program reaches rnode. Write it bare:
 * `$balance($me)`, `$transfer(10, $me)`. Not a macro call site (no parens); it
 * only exists here, where the deploy key is known. Run before any macro pass
 * (in `expandRholangMacros` and in `runDollarLine`'s eval/deploy peek).
 */
function resolveClientTokens(source: string, say: (t: string) => void): string {
  if (!/\$me\b/.test(source)) return source;
  const key = loadNodeConfig().key;
  if (!key) { say("✗ $me needs a deploy key — /rholang key generate, or /rholang key <hex>"); return source; }
  try {
    const addr = revAddressOf(key);
    say(`  · $me → ${addr}`);
    return source.replace(/\$me\b/g, JSON.stringify(addr));
  } catch {
    say("✗ $me: the stored key is not a valid secp256k1 key");
    return source;
  }
}

function expandRholangMacros(source: string, say: (t: string) => void): string {
  let out = resolveClientTokens(source, say);
  if (out.includes("%") || out.includes("$")) {
    const p = expandMacroProgram(out);      // built-in library — `$name(` and legacy `%name(`
    for (const err of p.errors) say(`✗ line ${err.line}: ${err.message}`);
    for (const inc of p.incomplete ?? []) say(`✗ line ${inc.line}: ${inc.message} (add the closing \`}\`)`);
    if (p.expansions.length) {
      const names = [...new Set(p.expansions.map((e) => e.name))].map((n) => "$" + n).join(", ");
      say(`  · expanded ${p.expansions.length} built-in site${p.expansions.length === 1 ? "" : "s"}: ${names}`);
    }
    out = p.source;
  }
  if (out.includes("$")) {
    const x = expandCallSites(out, macroLookup);
    for (const err of x.errors) say(`✗ line ${err.line}: ${err.message}`);
    if (x.expansions.length) {
      const names = [...new Set(x.expansions.map((e) => e.name))].map((n) => "$" + n).join(", ");
      say(`  · expanded ${x.expansions.length} room site${x.expansions.length === 1 ? "" : "s"}: ${names}`);
    }
    out = x.source;
  }
  return out;
}

function echoRholang(mode: "eval" | "deploy", body: string): void {
  const say = (t: string) => addMessage("", t, "system");
  if (!body.trim()) { say("nothing to echo"); return; }
  body = expandRholangMacros(body, say);
  const program = mode === "deploy"
    ? wrapProgram(body, "deploy", loadNodeConfig().resultNonce ?? 1)
    : wrapProgram(body, "eval");
  say(`this is what \`/rholang ${mode}\` would send — nothing has run:`);
  say("```\n" + program + "\n```");
}

/** Lint, then evaluate or sign-and-deploy. */
function runRholangProgram(mode: "eval" | "deploy", source: string): void {
  const say = (t: string) => addMessage("", t, "system");
  if (!source.trim()) { say("nothing typed — cancelled"); return; }
  // Expand before echoing: what is shown has to be what is signed.
  source = expandRholangMacros(source, say);
  // Echo the program as one fenced block, not a row per line. A row per line
  // put the system gutter's "·" in front of every line of the copy, and ran
  // each line through the markdown renderer, whose `*…*` emphasis rule eats
  // rholang's `*` dereference on any line holding two of them. What is echoed
  // has to be what you can paste back and run.
  say("```\n" + source + "\n```");

  // The wrapper receives `return` with one binder, so `return!(a, b)` /
  // `return!()` reduces to nothing and the run looks empty. Warn, don't block —
  // it is legal rholang, just not what this pipeline can report.
  const arity = returnArityIssue(source);
  if (arity !== null) {
    say(arity === 0
      ? "⚠ `return!()` sends nothing — send one value (`return!(x)`) or the result will be empty"
      : `⚠ \`return!(…)\` sends ${arity} values — wrap them in one tuple (\`return!((…))\`) or the result will be empty`);
  }

  const cfg = loadNodeConfig();
  // An https page cannot fetch plain http — except to loopback, which browsers
  // treat as trustworthy, so http://127.0.0.1 and http://localhost are allowed
  // and must not be refused here. What is genuinely blocked is http to any
  // other host, which is worth saying before the signing rather than letting it
  // arrive as a bare network error afterwards.
  if (location.protocol === "https:" && isBlockedMixedContent(cfg.url)) {
    say(`✗ this page is https and ${cfg.url} is plain http to another host — the browser blocks that before the request is made`);
    say("  a node on this machine is reachable at http://127.0.0.1:40403 (loopback is exempt),");
    say("  otherwise point at one served over https:  /rholang rnode https://…");
    return;
  }
  void (async () => {
    // Never ask anyone to sign what cannot parse. The linter checks the shape of
    // the program, not what it is permitted to reach — that is rnode's call.
    const lint = await lintRholang(source);
    if (!lint.ok) {
      say("✗ malformed rholang — not running:");
      for (const e of lint.errors) say("  • " + e);
      return;
    }

    if (mode === "eval") {
      say("evaluating on " + cfg.url + "…");
      try {
        const r = await evalTerm(cfg, source);
        if (r.values.length) for (const v of r.values) say("  → " + v);
        else say("  → (no value — a term reports by sending on a name called `return`)");
        // Order is rnode's, not the program's, and a reader will assume
        // otherwise the moment there is more than one line to read.
        if (r.values.length > 1) {
          say("  (several sends to `return` — they come back in no dependable order)");
        }
        if (r.blockNumber !== undefined) say("  read against block " + r.blockNumber);
      } catch (e) {
        const msg = String((e as Error)?.message ?? e);
        say("✗ " + msg);
        // rnode's own wording. A validator refuses explore-deploy outright —
        // only a read-only observer or --dev-mode node answers it (see the
        // header of rholang.ts) — so on such a node `eval` can never work and
        // the only way to run anything is a signed deploy from a funded key.
        if (/read-only/i.test(msg)) {
          say("  this rnode is a validator, not a read-only observer, so it refuses every `eval`.");
          say("  use `/rholang deploy` instead — it needs a REV-funded key (`/rholang key <hex>`) and costs phlo,");
          say("  or point `eval` at an observer / --dev-mode node with `/rholang rnode <url>`.");
        }
      }
      return;
    }

    if (!cfg.key) { say("✗ no deploy key — /rholang key generate, or /rholang key <hex>"); return; }
    const okToDeploy = await confirmDialog("Sign and deploy?",
      `to ${cfg.url}\nphlo limit ${cfg.phloLimit} × price ${cfg.phloPrice}, shard ${cfg.shard}`,
      "Sign and deploy");
    if (!okToDeploy) { say("cancelled — nothing deployed"); return; }
    say("signing and deploying to " + cfg.url + "…");
    try {
      const r = await deployTerm(cfg, source);
      say((r.ok ? "✓ " : "✗ ") + r.message);
      if (r.ok && r.resultNonce !== undefined) {
        // The deploy is accepted here; everything after is waiting for consensus,
        // which is not ours to hurry. Block creation can lag minutes — an hour is
        // not unheard of — so a short poll that gives up and says "nothing yet"
        // reports a normal wait as if it were a failure.
        //
        // So: name the result, take one brief look in case the block is quick,
        // and otherwise say plainly that waiting is expected and how to collect
        // it whenever. The value sits on the name until something reads it —
        // measured: readable immediately, at +90s and at +210s — so there is no
        // window to miss and nothing is lost by not watching.
        lastDeploySig = r.sig ?? "";
        lastDeployNonce = r.resultNonce ?? null;
        say("  it will answer at your record once a block carries it — /rholang read");
        const fresh = await readResultsFresh(cfg, r.resultNonce, 6);
        if (fresh != null) { say("  → " + fresh); }
        else {
          // An empty name means one of two things that look identical from here:
          // still waiting on consensus, or landed in a block and errored (a failed
          // deploy sends nothing to `return`, so its name stays empty forever).
          // The block knows which; ask it rather than leave you watching a name
          // that will never fill.
          const fate = r.sig ? await deployFate(cfg, r.sig).catch(() => null) : null;
          if (fate?.errored) {
            say(`  ✗ it ran in block ${fate.blockNumber} and errored (cost ${fate.cost ?? "?"}) — nothing was sent to return`);
            // The node records the reducer's first error against the deploy
            // (rholo#15). Older nodes leave it empty, so say so rather
            // than printing a blank line where the reason should be.
            if (fate.systemDeployError) say(`     ${fate.systemDeployError}`);
            else say(`     no reason recorded — this node predates rholo#15`);
          } else if (fate) {
            // The registry result slot is not written on every node — a
            // ProcessedWithSuccess deploy left it empty on the rebuilt
            // playground, so a program that ran perfectly reported nothing. A
            // program that also sends to `rho:rchain:deployId` (locker.js and
            // rgov-core.js both do) carries its answer inside the deploy's own
            // status, which is not subject to that. Ask there before reporting
            // silence, and only then say it has not reported.
            const direct = r.sig ? await deployAnswer(cfg, r.sig, 2).catch(() => null) : null;
            if (direct?.length) for (const v of direct) say("  → " + v);
            else say(`  it ran in block ${fate.blockNumber} but has not reported — /rholang read collects it whenever`);
          } else {
            say(`  not in a block yet — normal, this can take minutes. /rholang read collects it whenever; it waits on the name.`);
          }
        }
      }
    } catch (e) {
      say("✗ " + ((e as Error)?.message ?? e));
    }
  })();
}

/**
 * The name the last deploy will report on, so `/rholang read` can be typed with
 * no argument. A deploy's value sits on its name until something consumes it, so
 * "later" is any time at all — this just saves retyping a random-suffixed name.
 */

/** The last deploy's signature, so `/rholang read` can tell "still waiting" from "errored". */
let lastDeploySig = "";
/** The nonce that deploy wrote to, so `/rholang read` can tell a fresh answer from a stale one. */
let lastDeployNonce: number | null = null;

// ---------------------------------------------------------------------------
// Macro runtime — defining, retracting and running a `+command`
// ---------------------------------------------------------------------------

/** Is this macro mine to redefine or retract for everyone? Anchor first: a
 *  reload changes the peerId but not the identity behind it. */
/**
 * A macro definition off the wire, validated the way a lemma is: nothing is
 * trusted about it beyond the shape, and the body is re-read for its kind
 * rather than believed. Returns null if it is not a definition.
 */
function macroFromWire(d: Record<string, unknown>, from: string): MacroDef | null {
  const name = String(d.name ?? "").toLowerCase();
  if (!MACRO_NAME_RE.test(name)) return null;
  const body = String(d.body ?? "");
  if (!body.trim() || body.length > MAX_BODY) return null;
  const params = Array.isArray(d.params) ? d.params.map(String) : [];
  if (params.some((x) => !MACRO_NAME_RE.test(x))) return null;
  // The body decides the kind — never the sender's claim — so every peer
  // derives the same one for the same definition.
  return {
    name, params, body,
    doc: String(d.doc ?? "").slice(0, 200),
    kind: bodyKind(body),
    author: from,
    authorLabel: String(d.authorLabel ?? peerLabel(from)),
    at: typeof d.at === "number" ? d.at : Date.now(),
    anchor: (d.dyncap && typeof d.dyncap === "object")
      ? String((d.dyncap as DyncapField).anchor || "") || undefined
      : undefined,
  };
}

/** How a macro is called: `+name <arg>` for a command, `$name($arg)` for rholang / text. */
function macroCallForm(def: MacroDef): string {
  return def.kind === "command"
    ? `+${def.name}${def.params.map((x) => ` <${x}>`).join("")}`
    : `$${def.name}${def.params.length ? `(${def.params.map((x) => "$" + x).join(", ")})` : ""}`;
}

/** Is this macro mine to redefine or retract for everyone? Anchor first: a
 *  reload changes the peerId but not the identity behind it. */
function isMyMacro(def: MacroDef): boolean {
  const mine = dyncapState?.anchor;
  if (def.anchor && mine) return def.anchor === mine;
  return def.author === myPeerId();
}

/**
 * Define (or redefine) a macro and tell the room.
 *
 * First writer wins the name, and only that author may replace the definition —
 * the same author check the lemma retract and the note series use. That is
 * EIES's rule too: the owner of the file could edit it, and nobody else could.
 */
/**
 * A `/rholang` editor buffer that is actually a macro definition — `define
 * name(x) …` or `/macro define name(x) …`. Returns the definition text (what
 * `defineMacro` / `parseDefinition` want), or null if it is an ordinary program.
 */
function matchDefineBuffer(source: string): string | null {
  // `define` then something name-shaped — so a rholang program is not mistaken
  // for one (a bare `define` is not a rholang keyword anyway).
  const m = /^\s*(?:\/macro\s+)?define\s+([$+]?[A-Za-z][\s\S]*)$/.exec(source ?? "");
  return m ? m[1].trim() : null;
}

function defineMacro(text: string, say: (t: string) => void): void {
  let parsed;
  try { parsed = parseDefinition(text); }
  catch (e) { say(`· ${e instanceof MacroError ? e.message : String(e)}`); return; }

  const existing = macroStore.get(parsed.name);
  if (existing && !isMyMacro(existing)) {
    say(`· ${parsed.name} is defined by ${existing.authorLabel} — pick another name, or /forget macro ${parsed.name} to hide theirs`);
    return;
  }
  // Defining a name I previously retracted is me changing my mind about it.
  if (macroTombstones.delete(parsed.name)) {
    try { localStorage.setItem("qos-macro-tombstones", JSON.stringify([...macroTombstones])); } catch { /* */ }
  }

  const def: MacroDef = {
    ...parsed,
    author: myPeerId(),
    authorLabel: myName || myPeerId().slice(0, 8),
    at: Date.now(),
    anchor: dyncapState?.anchor,
  };
  macroStore.set(def.name, def);
  saveMacros();
  renderMacros();
  signedBroadcast({
    kind: "macro-define",
    name: def.name, params: def.params, body: def.body, doc: def.doc,
    macroKind: def.kind, authorLabel: def.authorLabel, at: def.at,
  });
  say(`${existing ? "redefined" : "defined"} ${macroCallForm(def)}${def.doc ? `  — ${def.doc}` : ""}`);
  if (def.kind === "rholang") say(`  rholang fragment — use it as a $${def.name}(…) site inside /rholang eval or deploy`);
  else if (def.kind === "text") say(`  text macro — $${def.name}${def.params.length ? "(…)" : ""} substitutes its body; nothing runs`);
}

/** Retract a macro — for everyone if it is mine, from my view otherwise. */
function forgetMacro(name: string): void {
  const key = String(name).toLowerCase();
  const def = macroStore.get(key);
  if (!def) { addMessage("", `no macro $${key}`, "system"); return; }
  const mine = isMyMacro(def);
  tombstoneMacro(key);
  macroStore.delete(key);
  saveMacros();
  renderMacros();
  if (mine) signedBroadcast({ kind: "retract", what: "macro", id: key });
  addMessage("", `  · $${key} ${mine ? "retracted" : "hidden from your view"}`, "system");
}

// A `+command` body may invoke another `+command`; expansion is bounded inside
// macro-lang, but a body that calls a body is runtime recursion and needs its
// own bound. Kept small deliberately: nesting this deep is a mistake, not a
// design.
const MACRO_RUN_DEPTH = 8;
let macroDepth = 0;

/**
 * Run `+name args`. Returns the lines it printed, so /script and a body can
 * carry it the way they carry a slash command.
 */
function runMacroLine(line: string): string[] {
  const out: string[] = [];
  const say = (t: string) => { addMessage("", t, "system"); out.push(t); };
  let call;
  try { call = parseInvocation(line); }
  catch (e) { say(`· ${e instanceof MacroError ? e.message : String(e)}`); return out; }

  const def = macroStore.get(call.name);
  if (!def) {
    say(`no +${call.name} command in this room — /macro list, or /macro define ${call.name}(…) <body> to write it`);
    return out;
  }
  if (def.kind !== "command") {
    say(def.kind === "text"
      ? `· $${def.name} is a text macro, not a command — use it as $${def.name}${def.params.length ? "(…)" : ""} (it substitutes its body)`
      : `· $${def.name} is rholang, not a command — use it as $${def.name}(…) inside /rholang eval`);
    return out;
  }
  if (macroDepth >= MACRO_RUN_DEPTH) {
    say(`· +${def.name}: commands nest more than ${MACRO_RUN_DEPTH} deep — stopping`);
    return out;
  }

  let expansion;
  try { expansion = expandCommand(def, call.args, macroLookup); }
  catch (e) { say(`· ${e instanceof MacroError ? e.message : String(e)}`); return out; }
  for (const err of expansion.errors) say(`· ${err.message}`);
  if (expansion.commands.length === 0) { say(`· +${def.name} expanded to nothing`); return out; }

  macroDepth++;
  let ran = 0;
  try {
    for (const cmd of expansion.commands) {
      if (cmd.trim().startsWith("//")) continue;
      try { runInput(cmd); ran++; }
      catch (e) { say(`· +${def.name} error on '${cmd.split("\n")[0]}': ${String(e)}`); }
    }
  } finally { macroDepth--; }
  say(`· +${def.name}: ${ran} command${ran === 1 ? "" : "s"}`);
  return out;
}

/** Route one line of input: `+name` runs a command macro, `$name(…)` runs a
 *  chain macro, anything else is a slash command. */
function runInput(text: string): string[] {
  const t = text.trim();
  if (t.startsWith("+")) return runMacroLine(t);
  if (t.startsWith("$")) return runDollarLine(t);
  return handleCommand(t.startsWith("/") ? t : "/" + t);
}

/**
 * A `$name(…)` line runs a chain macro. `$` is the room's macro sigil (illegal
 * in rholang, so a missed expansion is a hard error at rnode, never silent).
 *
 *   $verify(@x)                 — a local read, answered here
 *   $balance($me)              — a chain read, unsigned `/rholang eval` ($me = your address)
 *   $transfer(10, "1111…")     — a write, `/rholang deploy` (signs, opens the editor)
 *   $( new x in { $anchor(@d, "^v", "note") } )   — a full inline program
 *
 * Built-in macros are `rholang-macros.js`; a `$name` the library doesn't know
 * falls through to this room's `/macro`-defined ones.
 */
/**
 * Expand a room `$macro` call and show the result — without running it. A room
 * macro's intent is unknown (it can be plain substitution text or a rholang
 * fragment), so a `$name` line reports what it expands to and how to run it,
 * rather than silently deploying.
 */
function showRoomMacro(call: string, say: (t: string) => void, out: string[]): string[] {
  const x = expandCallSites(call, macroLookup);
  for (const err of x.errors) say(`✗ ${err.message}`);
  if (x.errors.length) return out;
  say("```\n" + x.source.trim() + "\n```");
  const def = macroLookup(call.replace(/^\$/, "").split("(")[0]);
  if (def?.kind === "rholang") {
    say(`  run it:  /rholang eval ${call}   ·   /rholang deploy ${call}`);
  } else {
    say(`  (${call.split("(")[0]} is a text macro — use it inside a command, a /rholang program, or paste it)`);
  }
  return out;
}

function runDollarLine(line: string): string[] {
  const out: string[] = [];
  const say = (t: string) => { addMessage("", t, "system"); out.push(t); };

  let body = line.trim();
  const wrapped = /^\$\s*\(([\s\S]*)\)\s*$/.exec(body);
  if (wrapped) body = wrapped[1].trim();

  // A single `$name(args)` call — the common case.
  const single = wrapped ? null : /^\$([A-Za-z][\w-]*)\s*\(([\s\S]*)\)\s*$/.exec(body);
  if (single) {
    const name = single[1].toLowerCase();
    let argStr = single[2].trim();
    const mode = macroMode(name);

    if (mode === null && !macroStore.get(name)) {
      say(`✗ no $${name} — \`/rholang macros\` lists the built-ins, \`/macro list\` this room's`);
      return out;
    }

    // A local read (verify / zfa): answer it here, no node.
    if (mode === "read-local") {
      const bareArgs = argStr.replace(/^["']|["']$/g, "").replace(/["']?\s*,\s*["']?/g, " ");
      try {
        const x = expandBareMacro(`/rholang macro ${name} ${bareArgs}`);
        if (x.kind === "result") { say(x.text); return out; }
      } catch (e) { say(`✗ ${(e as Error)?.message ?? e}`); return out; }
    }

    // `$balance(me)` — `rho:rchain:deployerId` is unbound in an exploratory
    // deploy, so resolve `me` to this browser's own REV address first.
    if (name === "balance" && /^["']?me["']?$/i.test(argStr)) {
      const key = loadNodeConfig().key;
      if (!key) { say("✗ $balance(me): no deploy key yet — `/rholang key generate`, or pass a REV address"); return out; }
      try { argStr = JSON.stringify(revAddressOf(key)); }
      catch { say("✗ $balance(me): the stored key is not a valid secp256k1 key"); return out; }
      body = `$balance(${argStr})`;
    }

    if (mode === "eval")   { runRholangProgram("eval", body); return out; }
    if (mode === "deploy") { runRholangProgram("deploy", body); return out; }
    // A room `$macro` — expand and show it. It may be plain text or a rholang
    // fragment; either way, *running* it is a separate, explicit step so a
    // stray `$x` in chat never signs a deploy.
    if (macroStore.get(name)) { return showRoomMacro(`$${name}(${single[2]})`, say, out); }
  }

  // A bare `$name` (no parens) that names a room macro — same: expand and show.
  const bare = /^\$([A-Za-z][\w-]*)\s*$/.exec(line.trim());
  if (bare && !macroMode(bare[1].toLowerCase()) && macroStore.get(bare[1].toLowerCase())) {
    return showRoomMacro(`$${bare[1].toLowerCase()}`, say, out);
  }

  // A `$( … )` inline program, or a line with several sites (or an `as … { }`
  // capture): expand once to see whether any site is a write, then run — eval
  // if every site is a read. Resolve `$me` first (silently — the real run
  // reports it) so the scanner does not read it as an unknown room macro.
  let writes = false, sites = 0;
  try {
    const p = expandMacroProgram(resolveClientTokens(body, () => {}));
    for (const err of p.errors) { say(`✗ line ${err.line}: ${err.message}`); }
    for (const inc of p.incomplete ?? []) { say(`✗ line ${inc.line}: ${inc.message} (add the closing \`}\`)`); }
    if (p.errors.length || (p.incomplete?.length ?? 0)) return out;
    for (const e of p.expansions) { sites++; if (e.write) writes = true; }
    const u = expandCallSites(p.source, macroLookup);
    for (const err of u.errors) { say(`✗ line ${err.line}: ${err.message}`); }
    if (u.errors.length) return out;
    for (const _ of u.expansions) { sites++; writes = true; }  // room fragments: treat as a write (confirmed)
  } catch (e) { say(`✗ ${(e as Error)?.message ?? e}`); return out; }
  if (sites === 0) { say(`✗ no macro call site in \`${line.trim()}\``); return out; }

  runRholangProgram(writes ? "deploy" : "eval", body);
  return out;
}

/**
 * In the `/help` list, make the leading `/command` a link to its own detail.
 * Rendered as a `[/cmd](help:cmd)` markdown link; the click handler on #messages
 * runs `/help cmd`. Only commands with a `CMD_HELP` entry are linked — the rest
 * have no detail page to open.
 */
function linkifyHelp(line: string): string {
  return line.replace(/^(\s*)(\/[a-z][a-z-]*)/i, (m, sp: string, tok: string) => {
    const key = tok.slice(1).toLowerCase();
    return CMD_HELP[key] ? `${sp}[${tok}](help:${key})` : m;
  });
}

// ── /channel chain — channels that outlive the room (quantum-os#78) ──────────
//
// The room's `/channel` lives in a RoomContext and ends with the room. This is
// the same idea on chain: rgov-core.js §4 holds the posts, chain-channel.ts reads
// its answers. One publisher per channel, named `<address>/<name>` from the
// publisher's own key; an "open" channel is read free by anyone, an "invite"
// one by a signed read from its publisher and whoever it allowed.
//
// What this browser remembers is only a cursor per channel, so a second read
// shows what is new. The posts are on chain, not here. A cursor is kept under
// the node, shard and contract as well as the channel (`cursorKey`), since the
// same `<address>/<name>` in another contract is another channel.

const CHAIN_FOLLOWS_KEY = "qos-chain-cursors";
function loadChainFollows(): Record<string, number> {
  try {
    const o = JSON.parse(localStorage.getItem(CHAIN_FOLLOWS_KEY) ?? "{}");
    return o && typeof o === "object" ? o as Record<string, number> : {};
  } catch { return {}; }
}
function saveChainFollows(m: Record<string, number>): void {
  try { localStorage.setItem(CHAIN_FOLLOWS_KEY, JSON.stringify(m)); } catch { /* storage refused: cursors just do not persist */ }
}

const CHAIN_CHANNEL_USAGE = [
  "  /channel chain                          — the contract, and the channels you follow",
  "  /channel chain install | use <uri>      — publish a Channel contract, or point at one",
  "  /channel chain open <name> [invite]     — a channel under your address (open: anyone reads)",
  "  /channel chain post <name> <text>       — publish to your channel",
  "  /channel chain post <address/name> <text> — post to a channel whose publisher made you a writer",
  "  /channel chain close <name>             — no more posts; what was posted stays readable",
  "  /channel chain allow|disallow <name> <address> — who may read an invite channel",
  "  /channel chain allow|disallow <name> <address> --write — who may post to it too",
  "  /channel chain subscribe <address/name> [--all] — follow it (--all: from the oldest kept post)",
  "  /channel chain unsubscribe <address/name>",
  "  /channel chain read <address/name> [--all] — what is new since your last read",
  "  /channel chain info <address/name> · list [address]",
];

function runChainChannel(parts: string[], rawRest: string, sys: (t: string) => void): void {
  const cfg = loadNodeConfig();
  const myAddr = cfg.key ? revAddressOf(cfg.key) : undefined;
  const verb = (parts[0] ?? "").toLowerCase();
  const uri = cfg.channels;
  const say = (t: string) => addMessage("", t, "system");
  const scope: CursorScope = { node: cfg.url, shard: cfg.shard, contract: uri ?? "" };
  const getCursor = (id: string): number | null => loadChainFollows()[cursorKey(scope, id)] ?? null;
  const setCursor = (id: string, n: number | null) => {
    const f = loadChainFollows();
    if (n === null) delete f[cursorKey(scope, id)]; else f[cursorKey(scope, id)] = n;
    saveChainFollows(f);
  };

  if (!verb) {
    sys(uri ? `channel contract ${uri}` : "no channel contract — /channel chain install, or /channel chain use <uri>");
    const follows = Object.entries(uri ? cursorsIn(loadChainFollows(), scope) : {});
    if (follows.length) {
      sys(`read here (${follows.length}), up to the post shown:`);
      for (const [id, at] of follows) sys(`  ${channelLabel(id, myAddr)}  read up to #${at}   ${id}`);
    }
    for (const l of CHAIN_CHANNEL_USAGE) sys(l);
    return;
  }

  if (verb === "use") {
    const want = (parts[1] ?? "").trim();
    if (!looksLikeRegistryUri(want)) { sys(`not a registry URI: ${want || "«none»"}`); return; }
    saveNodeConfig({ ...cfg, channels: want });
    sys(`✓ channels at ${want}`);
    return;
  }

  // Every write is its own signed deploy: `deployerId` exists only inside one,
  // and that is how the contract knows who is posting or reading.
  // `expect` names the verb whose success answer this must be: a failed deploy,
  // a refusal or any other answer is reported as a failure, never as done.
  const signed = (label: string, program: string, expect: ChannelVerb | "install", done?: (v: unknown, raw: string[]) => void) => {
    if (!cfg.key) { sys("no key — /rholang key generate first"); return; }
    sys(`${label}…`);
    void (async () => {
      try {
        const r = await deployTerm(cfg, program);
        if (!r.ok || !r.sig) { say(`✗ ${label}: ${r.message}`); return; }
        const out = await deployVerdict(cfg, r.sig);
        if (!out) { say(`✗ ${label}: deployed, but no status came back yet — it may still land, so check before repeating it`); return; }
        if (!out.ok) { say(`✗ ${label}: the deploy failed on chain — ${out.error}`); return; }
        const raw = out.values;
        if (!raw.length) { say(`✗ ${label}: deployed, but it answered nothing`); return; }
        const v = firstValue(raw);
        if (expect !== "install") {
          const err = answerError(expect, v);
          if (err) { say(`✗ ${label}: ${err}`); return; }
        } else {
          const err = errorOf(v);
          if (err) { say(`✗ ${label}: ${err}`); return; }
        }
        if (done) done(v, raw); else say(`✓ ${label}`);
      } catch (e) { say(`✗ ${label}: ${(e as Error).message}`); }
    })();
  };

  if (verb === "install") {
    // A uri renders unquoted, so the answer is read as text rather than parsed.
    signed("installing a Channel contract", rgov.installChannelProgram(), "install", (_v, raw) => {
      const got = raw.join(" ").match(/rho:id:[a-z0-9]+/)?.[0];
      if (!got) { say("✗ installed, but no uri came back"); return; }
      saveNodeConfig({ ...loadNodeConfig(), channels: got });
      say(`✓ channels at ${got} — share it, and anyone can /channel chain use ${got}`);
    });
    return;
  }

  if (!uri) { sys("no channel contract — /channel chain install, or /channel chain use <uri>"); return; }
  const idArg = (i: number): string | null => {
    const id = channelIdFrom(parts[i] ?? "", myAddr);
    if (!id) sys(`which channel? <address>/<name>${myAddr ? ", or a name of your own" : ""}`);
    return id;
  };

  switch (verb) {
    case "open": {
      const n = parts[1] ?? "";
      if (!validName(n)) { sys("usage: /channel chain open <name> [invite] — a name is one word, no slash"); return; }
      const policy = policyFrom(parts[2]);
      if (!policy) { sys(`a policy is open or invite, not "${parts[2]}" — nothing was opened`); return; }
      signed(`opening ${n} (${policy})`, rgov.channelOpenProgram(uri, n, policy), "open", (v) => {
        const id = Array.isArray(v) ? String(v[1]) : "";
        say(Array.isArray(v) && v[0] === "already" ? `· ${n} already exists: ${id}` : `✓ ${n} is open at ${id}`);
      });
      return;
    }
    case "post": {
      const n = parts[1] ?? "";
      const text = rawRest.replace(/^post\s+\S+\s*/i, "");
      // `<address>/<name>` is somebody else's channel, which takes their
      // writers row; a bare name is your own.
      if (n.includes("/")) {
        const id = channelIdFrom(n, myAddr);
        if (!id || !text) { sys("usage: /channel chain post <address/name> <text>"); return; }
        signed(`posting to ${channelLabel(id, myAddr)}`, rgov.channelPostToProgram(uri, id, text), "postTo", (v) => {
          say(`✓ posted to ${channelLabel(id, myAddr)} as #${Array.isArray(v) ? v[2] : "?"}`);
        });
        return;
      }
      if (!validName(n) || !text) { sys("usage: /channel chain post <name> <text>"); return; }
      signed(`posting to ${n}`, rgov.channelPostProgram(uri, n, text), "post", (v) => {
        say(`✓ posted to ${n} as #${Array.isArray(v) ? v[2] : "?"}`);
      });
      return;
    }
    case "close": {
      const n = parts[1] ?? "";
      if (!validName(n)) { sys("usage: /channel chain close <name>"); return; }
      signed(`closing ${n}`, rgov.channelCloseProgram(uri, n), "close", () => say(`✓ ${n} is closed — nothing more can be posted, and what was posted stays readable`));
      return;
    }
    case "allow":
    case "disallow": {
      const n = parts[1] ?? "", who = parts[2] ?? "";
      const write = parts.includes("--write");
      if (!validName(n) || !/^1111/.test(who)) { sys(`usage: /channel chain ${verb} <name> <address> [--write]`); return; }
      const allow = verb === "allow";
      if (write) {
        signed(`${allow ? "making" : "removing"} ${who.slice(0, 8)}… ${allow ? "a writer on" : "as a writer on"} ${n}`,
          allow ? rgov.channelAllowWriterProgram(uri, n, who) : rgov.channelDisallowWriterProgram(uri, n, who),
          allow ? "allowWriter" : "disallowWriter");
        return;
      }
      signed(`${allow ? "allowing" : "disallowing"} ${who.slice(0, 8)}… on ${n}`,
        allow ? rgov.channelAllowProgram(uri, n, who) : rgov.channelDisallowProgram(uri, n, who), verb);
      return;
    }
    case "subscribe": {
      const id = idArg(1); if (!id) return;
      const from = parts.includes("--all") ? "head" : "now";
      signed(`subscribing to ${channelLabel(id, myAddr)}`, rgov.channelSubscribeProgram(uri, id, from), "subscribe", (v) => {
        const start = Array.isArray(v) ? Number(v[2]) || 0 : 0, newest = Array.isArray(v) ? Number(v[3]) || 0 : 0;
        setCursor(id, start);
        say(`✓ following ${channelLabel(id, myAddr)} — ${start < newest ? `${newest - start} post(s) to read` : "new posts from here on"}: /channel chain read ${id}`);
      });
      return;
    }
    case "unsubscribe": {
      const id = idArg(1); if (!id) return;
      signed(`unsubscribing from ${channelLabel(id, myAddr)}`, rgov.channelUnsubscribeProgram(uri, id), "unsubscribe", () => {
        setCursor(id, null);
        say(`✓ no longer following ${channelLabel(id, myAddr)}`);
      });
      return;
    }
    case "read": {
      const id = idArg(1); if (!id) return;
      const cursor = parts.includes("--all") ? 0 : getCursor(id);
      const show = (v: unknown) => {
        const page = postsOf(v);
        if ("error" in page) { say(`✗ ${page.error}`); return; }
        const label = channelLabel(id, myAddr);
        if (!page.posts.length) say(`📣 ${label}: nothing new${page.closed ? " — closed by its publisher" : ""}`);
        for (const p of page.posts) {
          const who = authorLabel(p, id, myAddr);
          say(`📣 ${label} #${p.seq}${who ? ` ${who}` : ""}: ${p.text}`);
        }
        if (page.posts.length && page.closed && page.next >= page.newest) say(`  ${label} is closed — that was the last post`);
        if (page.next < page.newest) say(`  ${page.newest - page.next} more — /channel chain read ${id}`);
        setCursor(id, page.next);
      };
      // An open channel answers on the free read; an invite one needs the
      // signed read, which is the only path that carries who is asking.
      sys(`reading ${channelLabel(id, myAddr)}…`);
      void (async () => {
        let v: unknown = null;
        try { v = firstValue((await evalTerm(cfg, rgov.channelPostsProgram(uri, id, cursor))).values); }
        catch (e) { say(`✗ ${(e as Error).message}`); return; }
        if (errorOf(v)?.startsWith("invite-only channel")) {
          signed(`signed read of ${channelLabel(id, myAddr)} (invite-only)`, rgov.channelReadProgram(uri, id, cursor), "read", show);
          return;
        }
        show(v);
      })();
      return;
    }
    case "info": {
      const id = idArg(1); if (!id) return;
      void (async () => {
        try {
          const i = infoOf(firstValue((await evalTerm(cfg, rgov.channelInfoProgram(uri, id))).values));
          if ("error" in i) { say(`✗ ${i.error}`); return; }
          say(`📣 ${channelLabel(i.id, myAddr)} — ${i.policy}${i.closed ? ", closed" : ""}, ${i.seq} post(s) (${i.kept} kept), ${i.subscribers} subscriber(s)${i.writers ? `, ${i.writers} other writer(s)` : ""}`);
          say(`  ${i.id}`);
        } catch (e) { say(`✗ ${(e as Error).message}`); }
      })();
      return;
    }
    case "list": {
      const who = parts[1] || myAddr;
      if (!who) { sys("usage: /channel chain list <address>"); return; }
      void (async () => {
        try {
          const v = firstValue((await evalTerm(cfg, rgov.channelsOfProgram(uri, who))).values);
          const names = Array.isArray(v) ? v.map(String) : [];
          say(names.length ? `📣 ${who === myAddr ? "your" : `${who.slice(0, 8)}…'s`} channels: ${names.join(", ")}` : "no channels");
        } catch (e) { say(`✗ ${(e as Error).message}`); }
      })();
      return;
    }
    default:
      sys(`unknown: /channel chain ${verb}`);
      for (const l of CHAIN_CHANNEL_USAGE) sys(l);
  }
}

// ---- agent ownership and fork grants (/agent grant · grants · revoke · fork) ----
const sys = (text: string) => addMessage("", text, "system");
// One owner capability per browser: every agent added from here carries it
// (QOS_AGENT_OWNER), so this browser can ask any of them for a fork grant.
const AGENT_OWNER_KEY = "qos-agent-owner";
function agentOwnerCap(create: boolean): string | null {
  try {
    const have = localStorage.getItem(AGENT_OWNER_KEY);
    if (have && OWNER_TOKEN_RE.test(have)) return have;
    if (!create) return null;
    const fresh = generateCapability("owner");
    localStorage.setItem(AGENT_OWNER_KEY, fresh);
    return fresh;
  } catch {
    return create ? generateCapability("owner") : null;   // no storage: owner for this line only
  }
}
/** Agents we asked something, and until when an answer is expected — an unasked reply is ignored. */
const pendingAgentCtl = new Map<string, number>();
function pickAgentFor(which?: string): { peerId: string } | { error: string } {
  const present = [...peerAgents].filter(([id]) => peers.has(id));
  if (!present.length) return { error: "no AI agent is in this room right now" };
  if (which) {
    const t = liveAgentTarget(present, peerNames, which);
    return t ? { peerId: t.peerId } : { error: `no agent "${which}" here — /agent lists them` };
  }
  if (present.length > 1) return { error: `${present.length} agents here — say which: ${present.map(([id, r]) => `${r} (${peerLabel(id)})`).join(", ")}` };
  return { peerId: present[0][0] };
}
function onAgentCtlReply(from: string, d: Record<string, unknown>): void {
  const until = pendingAgentCtl.get(from);
  if (!until || until < Date.now()) return;
  pendingAgentCtl.delete(from);
  const who = peerLabel(from);
  const text = String(d.text ?? "").slice(0, d.op === "owner-task" ? 8000 : 2000);
  if (!d.ok) { sys(`✗ ${who}: ${text}`); return; }
  const token = typeof d.token === "string" && FORK_TOKEN_RE.test(d.token) ? d.token : null;
  if (d.op === "grant" && token) {
    const line = `/agent fork ${token}`;
    sys(`✓ ${who}: ${text}`);
    sys("Give this line to whoever should have a copy; they paste it in their own room:");
    sys("```\n" + (hideRoom ? maskCap(line, token) : line) + "\n```");
    navigator.clipboard?.writeText(line).then(() => sys("✓ copied to your clipboard"), () => {});
    sys(`  The copy brings ${who}'s role and skills, not this room's memory. It runs on that agent's computer and AI account. `
      + `/agent revoke ${String(d.id ?? "")} stops new copies; add stop to remove the running ones.`);
    return;
  }
  sys(`${who}:`);
  for (const l of text.split("\n")) sys(`  ${l}`);
}
let lastRoleControlAt = 0;
async function sendRoleControl(ctx: RoomContext, peer: string, owner: string,
  command: { op: string; action?: string; minutes?: number; reason?: string }): Promise<void> {
  const at = lastRoleControlAt = Math.max(Date.now(), lastRoleControlAt + 1);
  const request = { ...command, at, kind: "agent-ctl" };
  const ownerKey = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(owner));
  const key = await crypto.subtle.importKey("raw", ownerKey, { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const mac = await crypto.subtle.sign("HMAC", key, roleControlBytes(ctx.roomId, peer, request) as BufferSource);
  const proof = Array.from(new Uint8Array(mac), b => b.toString(16).padStart(2, "0")).join("");
  pendingAgentCtl.set(peer, Date.now() + 30_000);
  if (!ctx.qpeer?.send(peer, { ...request, proof })) {
    pendingAgentCtl.delete(peer);
    throw new Error("The agent could not be reached. Try again when it reconnects.");
  }
}

let lastOwnerTaskAt = 0;
/**
 * A task for your own agent (owner-tasks.mjs): sent direct, never as chat, with
 * an HMAC proof keyed by the SHA-256 of this browser's owner capability over
 * the room, the agent and the request, so the capability itself never travels
 * and nobody else in the room can make or replay one.
 */
async function sendOwnerTask(ctx: RoomContext, peer: string, owner: string, task: string, text?: string): Promise<void> {
  const at = lastOwnerTaskAt = Math.max(Date.now(), lastOwnerTaskAt + 1);
  const request = { kind: "agent-ctl", op: "owner-task", task, at, ...(text ? { text } : {}) };
  const ownerKey = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(owner));
  const key = await crypto.subtle.importKey("raw", ownerKey, { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const mac = await crypto.subtle.sign("HMAC", key, ownerTaskBytes(ctx.roomId, peer, request) as BufferSource);
  const proof = Array.from(new Uint8Array(mac), b => b.toString(16).padStart(2, "0")).join("");
  pendingAgentCtl.set(peer, Date.now() + (task === "ask" || task === "do" || task === "confirm" ? 600_000 : 30_000));
  if (!ctx.qpeer?.send(peer, { ...request, proof })) {
    pendingAgentCtl.delete(peer);
    throw new Error("The agent could not be reached. Try again when it reconnects.");
  }
}

/** Ask the agent behind a fork grant for a copy of itself in the active room. */
function forkAgentHere(token: string, name?: string): void {
  const room = activeRoom;
  const say = (t: string) => { const prev = activeRoom; setActiveRoom(room); try { sys(t); } finally { setActiveRoom(prev); } };
  let done = false;
  // The grant is a room capability: the agent listens in the room it names, so
  // joining it for a moment is how a request reaches the agent from here.
  const tp: QOSPeer = new QOSPeer({
    signalingUrl: room.signalingUrl, roomId: token, peerId: generateCapability("peer"), iceServers: [],
    onPeerReady: (id) => { tp.send(id, { kind: "fork-request", room: room.roomId, signal: room.signalingUrl, ...(name ? { name } : {}) }); },
    onMessage: (_from, data) => {
      const d = data as Record<string, unknown> | null;
      if (done || !d || d.kind !== "fork-reply") return;
      done = true; clearTimeout(timer); tp.disconnect();
      say(d.ok ? `✓ ${String(d.text ?? "")}` : `✗ ${String(d.text ?? "")}`);
    },
  });
  const timer = setTimeout(() => {
    if (done) return;
    done = true; tp.disconnect();
    say("✗ no answer from the agent behind that grant — its computer may be off, or the grant revoked.");
  }, 20_000);
  say("asking the agent behind that grant for a copy in this room… (its owner's agent will hold this room's link, like any member)");
  void tp.connect().catch(() => { if (!done) { done = true; clearTimeout(timer); say("✗ couldn't connect to ask"); } });
}

function handleCommand(raw: string, commandOptions: { directInput?: boolean; recordId?: (id: string) => void } = {}): string[] {
  const body = raw.slice(1).trim();
  const parts = body.split(/\s+/);
  const cmd = parts[0].toLowerCase();
  // A single-line argument is normalised the way it always was — whitespace
  // collapsed to single spaces. A multi-line one keeps its lines: joining them
  // would put a rholang `//` comment and the rest of the program on one line,
  // commenting out everything after it.
  // Shell quoting is semantic: do not collapse internal spaces before lexing.
  const arg = body.includes("\n") || cmd === "sh" || cmd === "spawn" || cmd === "pkg" || cmd === "svc"
    ? body.slice(cmd.length).replace(/^[^\S\n]+/, "")
    : parts.slice(1).join(" ");
  const lines: string[] = [];
  const sys = (text: string) => {
    if (cmd === "rate") { showPrivateGoalOutput(text); return; }   // your ratings stay private too (#484)
    if (cmd === "goal") {
      showPrivateGoalOutput(text);
      return; // Don't return private results to room automation callers.
    }
    addMessage("", text, "system"); lines.push(text);
  };

  switch (cmd) {
    case "bridge": {
      const action = arg.trim().toLowerCase() || "status";
      if (action !== "on" && action !== "off" && action !== "status") {
        sys("usage: /bridge on | off | status");
        break;
      }
      if (!qpeer) { sys("not connected — connect first"); break; }
      // The bridge peer is a room member: it watches for this exact line and
      // does not relay it as chat. Everyone else just sees the control line.
      qpeer.broadcast({ kind: "chat", text: `/bridge ${action}` });
      sys(action === "status"
        ? "→ asked the room's bridge for its status"
        : `→ asked the room's bridge to turn ${action}`);
      break;
    }
    case "help": {
      const rawTopic = arg.trim().replace(/^\//, "");
      const all = /^(--all|all)$/i.test(rawTopic);
      const topic = all ? "" : rawTopic.toLowerCase();
      if (topic) {
        const detail = CMD_HELP[topic];
        if (detail) {
          sys(`/${topic}:`);
          for (const l of detail) sys("  " + l);
          if (!commandVisible(topic, experience)) {
            sys(`  (not listed in ${tierLabel(experience.tier)} — available at a higher Experience; this is the escape hatch)`);
          }
        } else sys(`no help for '/${topic}' — type /help for the full list`);
        break;
      }
      sys(all ? "Every command:" : `Commands in ${tierLabel(experience.tier)}:  (click one, or type /help <command>, for details)`);
      for (const l of helpLines(experience, all)) sys(linkifyHelp(l));
      break;
    }

    case "id": {
      if (!qpeer) { sys("not connected"); break; }
      const id = qpeer.peerId;
      const tw = tokenTwists(id);
      if (tw) {
        const { pos, neg, gap, balanced } = twistStats(tw);
        sys(`peer ID: ${id}`);
        sys(`  twists: ${tw.length}  (${pos} positive, ${neg} negative)`);
        sys(`  ZFA-balanced: ${balanced ? "✓" : "✗"}  spectral gap: ${gap}`);
        sys(`  rho_process_always_zfa: ✓ (Lean-verified)`);
      } else {
        sys(`peer ID: ${id}`);
      }
      break;
    }

    case "name": {
      // Set (or show) your display name — the label peers see in chat and the
      // roster. Mirrors the name input field: persist + re-render + broadcast the
      // signed `name` envelope so peers relabel you. Agents advertise this command.
      const newName = arg.trim();
      if (!newName) { sys(myName ? `your name is "${myName}"  (change it: /name <new name>)` : "you have no name yet — set one: /name <your name>"); break; }
      myName = newName;
      myNameEl.value = myName;
      localStorage.setItem("qos-name", myName);
      renderPeers();
      if (qpeer) signedBroadcast({ kind: "name", name: myName, qosRecovery: 1 });
      sys(`✓ name set to "${myName}"`);
      break;
    }

    case "cap": {
      const label = arg || "cap";
      if (label.includes(":")) { sys("capability labels cannot contain ':'"); break; }
      const token = generateCapability(label);
      const tw = tokenTwists(token)!;
      const { pos, neg } = twistStats(tw);
      sys(`generated: ${token}`);
      sys(`  twists: ${tw.length}  (${pos} pos, ${neg} neg)  ZFA-balanced: ✓`);
      break;
    }

    case "grant": {
      const label = arg || "cap";
      if (label.includes(":")) { sys("capability labels cannot contain ':'"); break; }
      const token = generateCapability(label);
      const tw = tokenTwists(token)!;
      const { pos, neg } = twistStats(tw);
      const grantWho = myName || (qpeer ? shortId(qpeer.peerId) : "local");
      lemmaStore.set(label, { twists: token, who: grantWho, cap: token });
      saveLemmas();
      renderLemmas();
      sys(`granted: ${token}`);
      sys(`  twists: ${tw.length}  (${pos} pos, ${neg} neg)  ZFA-balanced: ✓`);
      sys(`  registered as @${label} — use /pass ${label} <peer> to transfer`);
      if (qpeer) qpeer.broadcast({ kind: "cap-grant", token, label });
      break;
    }

    case "evidence": {
      if (!dyncapState) { sys("Room identity is still loading."); break; }
      const ctx = activeRoom;
      ctx.evidence.handle(arg, dyncapState.seed,
        record => ctx.qpeer?.broadcast({ kind: "deliberation-evidence", record }), sys,
        author => {
          const lines: string[] = [];
          for (const g of ctx.groupStore.values()) {
            const m = Object.values(g.members).find(m => m.roomKey === author);
            if (!m) continue;
            const level = trustLevels(g)[m.peerId] ?? 0;
            lines.push("Current group-scoped trust attestation: " + g.name + " (" + g.id + "), level " + level + "; not evidence of truth");
            for (const [rater, ratings] of Object.entries(g.trustRatings ?? {})) {
              const rating = ratings[m.peerId];
              if (rating !== undefined) lines.push("Current rating in group " + g.id + " by " + rater + ": " + rating + "; scoped attestation, not evidence of truth");
            }
          }
          return lines;
        });
      break;
    }

    case "consent": {
      if (!dyncapState) { sys("Room identity is still loading."); break; }
      const ctx = activeRoom;
      const out = decideSay(sys);
      ctx.consent.handle(arg, dyncapState.seed,
        record => { out.published = true; ctx.qpeer?.broadcast({ kind: "consent-record", record }); }, out.say);
      out.flush();
      syncDecideCards();
      refreshDecideCards();
      break;
    }

    case "ideate": {
      if (!dyncapState) { sys("Room identity is still loading."); break; }
      const ctx = activeRoom;
      const out = decideSay(sys);
      if (/^forecast(?:\s|$)/.test(arg.trim())) {
        const raw = arg.trim().split(/\s+/).slice(1).join(" ");
        const mode = parseForecastMode(raw);
        if (!raw) {
          sys(`Forecast preference for rounds you open: ${forecastModeFor(ctx.roomId)}. Use /ideate forecast off | ask | required to change it.`);
        } else if (!mode) {
          sys("Choose forecast mode off, ask or required.");
        } else {
          const saved = setRoomForecast(ctx.roomId, mode);
          updateShareLink();
          sys(`Forecast preference for this room: ${mode}${saved ? "." : " (this session only; storage refused)."} It does not bind other participants.`);
        }
        break;
      }
      const opening = /^open(?:\s|$)/.test(arg.trim());
      let prediction: string | undefined;
      if (opening) {
        const mode = forecastModeFor(ctx.roomId);
        const choice = chooseOpeningForecast(mode, () => prompt(
          "What do you predict will happen? Saved privately before opening. " +
          (mode === "required" ? "A nonblank prediction is required by your selected preference. Cancel to stop." :
            "Optional: leave blank or cancel to open without a prediction.")));
        if (!choice.open) { sys("Round not opened: your selected forecast mode requires a prediction."); break; }
        prediction = choice.prediction;
      }
      ctx.ideation.handle(arg, dyncapState.seed,
        record => {
          // Advancing an older deadline must not hide any refused opening.
          if (!opening || record.data.kind === "open") out.published = true;
          ctx.qpeer?.broadcast({ kind: "ideation-record", record });
        },
        (question, ideas) => { createPoll(question, ideas, "approval"); }, out.say, Date.now(), prediction);
      out.flush();
      // An anonymous round's participants need to know where its opener is.
      if (opening && out.published && ctx.qpeer) {
        for (const record of ctx.ideation.routesFor(dyncapState.seed, ctx.qpeer.peerId)) {
          ctx.qpeer.broadcast({ kind: "ideation-route", record });
        }
      }
      scheduleIdeation(ctx);
      // Starting a round makes this a Decide-together room: its invite links say so.
      if (out.published && /^open\b/.test(arg.trim()) && setRoomPreset(ctx.roomId, "decide")) updateShareLink();
      syncDecideCards();
      refreshDecideCards();
      break;
    }

    case "poll": {
      const sub = (parts[1] ?? "").toLowerCase();
      if (!sub || sub === "list") {
        if (pollStore.size === 0) {
          sys("no polls yet");
          sys("  /poll new <question> [| seed1, seed2] [ranked] [blind]   — then /poll add <option> to collect ideas");
        } else {
          sys(`polls (${pollStore.size}):`);
          for (const p of [...pollStore.values()].sort((a, b) => b.createdAt - a.createdAt)) {
            sys(`  ${projectPollListLine(p)}`);
          }
        }
        break;
      }
      if (sub === "new") {
        const bl = takeBlind(parts.slice(2).join(" "));
        let rest = bl.text;
        let method: PollMethod = "approval";
        if (/\s(ranked|irv)\s*$/i.test(" " + rest)) { method = "ranked"; rest = rest.replace(/\s*(ranked|irv)\s*$/i, "").trim(); }
        else if (/\sapproval\s*$/i.test(" " + rest)) { rest = rest.replace(/\s*approval\s*$/i, "").trim(); }
        const bar = rest.indexOf("|");
        const question = (bar < 0 ? rest : rest.slice(0, bar)).trim();
        const options = bar < 0 ? [] : rest.slice(bar + 1).split(",").map((s) => s.trim()).filter(Boolean);
        if (!question) { sys("a poll needs a question: /poll new <question> [| seed options] [ranked] [blind]"); break; }
        const poll = createPoll(question, options, method, bl.blind);
        commandOptions.recordId?.(poll.id);
        sys(`poll created: "${question}" [${method}]${bl.blind ? ` (${BLIND_NOTE})` : ""}${options.length ? ` — ${options.length} seed options` : " — open for nominations (use /poll add … or the card's add box)"}`);
        break;
      }
      if (sub === "add") {
        const a = parts.slice(2);
        let id: string | undefined; let text: string;
        if (a[0] && pollStore.has(a[0])) { id = a[0]; text = a.slice(1).join(" "); }
        else { text = a.join(" "); }
        const poll = findPoll(id);
        if (!poll) { sys("no open poll — start one with /poll new …"); break; }
        if (!text.trim()) { sys("usage: /poll add <option text>"); break; }
        addOption(poll, text);
        sys(`added option "${text.trim()}" to "${poll.question}"`);
        break;
      }
      if (sub === "vote") {
        const a = parts.slice(2);
        let id: string | undefined; let choiceStr: string;
        if (a[0] && pollStore.has(a[0])) { id = a[0]; choiceStr = a.slice(1).join(" "); }
        else { choiceStr = a.join(" "); }
        const poll = findPoll(id);
        if (!poll) { sys("no open poll to vote in — start one with /poll new …"); break; }
        if (poll.status !== "open") { sys("that poll is already closed"); break; }
        if (poll.options.length === 0) { sys("no options yet — add some with /poll add <option>"); break; }
        const choices = resolveChoices(poll, choiceStr);
        if (choices.length === 0) {
          sys(`could not match your choice. options: ${sortedOptions(poll).map((o, i) => `${i + 1}. ${o.text}`).join("   ")}`);
          break;
        }
        castVote(poll, choices);
        const names = choices.map((cid) => poll.options.find((o) => o.id === cid)?.text ?? cid);
        sys(`voted in "${poll.question}": ${names.join(poll.method === "ranked" ? " > " : ", ")}`);
        break;
      }
      if (sub === "status" || sub === "close" || sub === "lock" || sub === "remove" || sub === "delete") {
        const id = parts[2] && pollStore.has(parts[2]) ? parts[2] : undefined;
        const poll = findPoll(id);
        if (!poll) { sys("no poll found"); break; }
        if (sub === "remove" || sub === "delete") { forgetPoll(poll); break; }
        if (sub === "lock") { lockNominations(poll); sys(`nominations locked for "${poll.question}"`); break; }
        if (sub === "close") {
          const closed = closePoll(poll);
          if (closed.status === "closed" && closed.result) sys(`closed "${closed.question}" — ${summarizeWinners(closed, closed.result)}`);
          break;
        }
        const counts = liveCounts(poll);
        const hidden = resultsHiddenFor(poll, myPeerId());
        sys(`"${poll.question}" [${poll.method}] — ${poll.status}${poll.nominationsLocked ? " · locked" : ""} (${poll.options.length} options · ${Object.keys(poll.ballots).length} ballots)${hidden ? ` · ${BLIND_NOTE}` : ""}`);
        for (const o of sortedOptions(poll)) sys(`  ${o.text}: ${hidden ? "?" : counts[o.id] ?? 0}`);
        if (poll.status === "closed" && poll.result) sys("  " + summarizeWinners(poll, poll.result));
        break;
      }
      sys("usage: /poll new <q> [| seeds] [ranked] [blind] · add <opt> · vote [id] <choices> · status · lock · close · remove · list");
      break;
    }

    case "gov": {
      const gParts = arg.trim().split(/\s+/);
      const gsub = (gParts[0] || "").toLowerCase();
      const grest = gParts.slice(1).join(" ").trim();
      const focused = (): Group | null =>
        focusedGroup ? (groupStore.get(focusedGroup) ?? null)
                     : (groupStore.size === 1 ? [...groupStore.values()][0] : null);

      if (!gsub || gsub === "list") {
        if (groupStore.size === 0) { sys("no groups yet — /gov new <name>"); break; }
        sys(`groups (${groupStore.size}):`);
        for (const grp of groupStore.values())
          sys(`  🏛 ${grp.name}  (${Object.keys(grp.members).length} members · ${grp.issues.length} issues)${grp.id === focusedGroup ? "  ◂ focused" : ""}`);
        sys("  /gov show <name>  to focus + view a group");
        break;
      }
      if (gsub === "new") {
        if (!grest) { sys("usage: /gov new <group name>"); break; }
        if (!dyncapState || grest.length > 240) { sys("Use a group name of up to 240 characters after your identity loads."); break; }
        if (!myPeerId()) { sys("Join a room before creating a group."); break; }
        const ng = createGroup(grest);
        sys(`🏛 created group “${ng.name}” — you are admin. /gov member invite <peer>, /gov issue <title>, /gov vote …`);
        showGroupCard(ng);
        break;
      }
      if (gsub === "show") {
        const sg = grest ? findGroup(grest) : focused();
        if (!sg) { sys("group not found — /gov list"); break; }
        showGroupCard(sg);
        sys(`focused “${sg.name}”`);
        break;
      }

      const g = focused();
      if (!g) { sys("no focused group — /gov show <name> first (or /gov new)"); break; }
      const meId = myPeerId();
      // The durable half of this identity. A peerId is per-tab and can change;
      // the anchor does not, and `memberKeyFor` falls back to it — but only if
      // it is actually passed, which none of these checks used to do.
      const meAnchor = dyncapState?.anchor;

      if (gsub === "status") {
        sys(`🏛 ${g.name} — ${Object.keys(g.members).length} members, ${g.issues.length} issues`);
        const tw = trustWeightsFor(g);
        const trusted = Object.values(tw).some((w) => w !== 1);   // votes weighted by trust?
        const discredited = new Set(discreditedMembers(g));
        sys(`  votes: ${voteRuleSummary(g)} · ${ruleChangeText(ruleChangeMode(g))}`);
        sys(`  open to non-members: ${opennessText(opennessOf(g))}`);
        for (const m of Object.values(g.members)) {
          const del = g.delegations[m.peerId]?.delegate;
          const wt = trusted ? `  [wt ${tw[m.peerId] ?? 1}]` : "";
          const flag = discredited.has(m.peerId) ? "  ⚠ discredited" : "";
          sys(`  ${m.role === "admin" ? "★" : "·"} ${m.label}${del ? `  → ${memberLabel(g, del)}` : ""}${wt}${flag}`);
        }
        if (trusted) sys(`  (wt = 1 + trust level; admins are the root at ${TRUST_MAX}, each rating confers a level below the rater's own)`);
        if (g.trustRatings && Object.keys(g.trustRatings).length) sys(`  trust levels here are ${GOV_LEVELS_ARE}. For your own view, /rate why <member>.`);
        const vr = voteWeightRule(g);
        if (!vr.decided && vr.rule === "trust") sys(`  ⚠ this group never recorded how its votes count. It keeps counting by trust until an admin runs /gov weights trust (keep it) or /gov weights equal (one member, one vote)`);
        if (discredited.size) sys("  (⚠ discredited = censured for undeserved trust; their vouchers were slashed)");
        for (const i of g.issues) sys(`  ▸ ${i.title} — ${issueResultText(g, i)}`);
        showGroupCard(g);
        break;
      }
      if (gsub === "outside") {
        // /gov outside on|off — may members delegate a vote to a connected group (#484 step 10)? Off by default.
        const v = (gParts[1] ?? "").toLowerCase();
        if (v !== "on" && v !== "off") { sys(`${g.name} ${outsideOn(g) ? "counts" : "doesn't count"} votes delegated to connected groups. Usage: /gov outside on|off`); break; }
        if (!isAdmin(g, meId, meAnchor)) { sys(`only an admin of ${g.name} sets this`); break; }
        if (ruleChangeMode(g) === "vote") { sys(`${g.name} changes its rules only by a vote`); break; }
        g.outside = { on: v === "on", at: Date.now() };
        saveGroups(); renderGroups(); refreshGroupCard(g);
        signedBroadcast({ kind: "group-meta", groupId: g.id, outside: g.outside });
        sys(v === "on"
          ? `${g.name} now counts votes its members delegate to a connected group: that group's answer is one ballot carrying their votes. A question opened with members-only stays the members' own.`
          : `${g.name} no longer counts votes delegated outside; members vote here or through another member.`);
        break;
      }
      if (gsub === "ask") {
        // /gov ask <issue> to <group> — send an open question to a connected group to decide (#484 step 10).
        const m = /^(.*?)\s+to\s+(.+)$/i.exec(grest.trim());
        if (!m) { sys("usage: /gov ask <open question> to <connected group>"); break; }
        const iss = looseIssue(g, m[1].trim());
        const other = findGroup(m[2].trim());
        if (!iss) { sys(`no question matching “${m[1].trim()}” in ${g.name}`); break; }
        if (!isMember(g, meId, meAnchor)) { sys("only members can ask"); break; }
        if (!outsideOn(g)) { sys(`${g.name} doesn't count votes delegated outside — an admin runs /gov outside on first`); break; }
        if (!other || !connected(g, other)) { sys(`${g.name} isn't connected to ${m[2].trim()}`); break; }
        if (iss.membersOnly) { sys(`“${iss.title}” is kept for members`); break; }
        if (iss.askedBy) { sys(`“${iss.title}” was asked by ${iss.askedBy.groupName}, so it can't be asked onward`); break; }
        const poll = iss.pollId ? pollStore.get(iss.pollId) : undefined;
        if (!poll || poll.status !== "open") { sys(`“${iss.title}” has no open vote to ask about`); break; }
        const ask: Ask = { from: g.id, fromName: g.name, to: other.id, issueId: iss.id, title: iss.title,
          options: sortedOptions(poll).map((o) => o.text), method: poll.method, by: govLabel(), at: Date.now() };
        mergeAsk(other, ask);
        saveGroups(); renderGroups(); refreshGroupCard(other);
        signedBroadcast({ kind: "group-ask", ask });
        sys(`📨 asked ${other.name} to decide “${iss.title}”. Their answer counts here as one ballot carrying the votes members delegated to them, once they release it.`);
        break;
      }
      if (gsub === "answer") {
        // /gov answer <question> — open a vote on a question a connected group asked (#484 step 10).
        if (!isMember(g, meId, meAnchor)) { sys("only members can open a vote"); break; }
        const { text: asked, signed } = takeSigned(grest);
        const want = asked.trim().toLowerCase();
        const ask = [...(g.asked ?? [])].reverse().find((a) => a.title.toLowerCase().includes(want) || a.issueId.startsWith(want));
        if (!want || !ask) { sys(`usage: /gov answer <question> [signed] — ${(g.asked ?? []).length ? `asked: ${(g.asked ?? []).map((a) => `“${a.title}” (${a.fromName})`).join(", ")}` : "no group has asked this one anything"}`); break; }
        const already = g.issues.find((i) => i.askedBy?.group === ask.from && i.askedBy.issueId === ask.issueId);
        if (already) { sys(`already answering “${already.title}”`); addIssueCard(g, already); break; }
        if (signed && !canSign(g)) { sys(cantSign(g)); break; }
        const title = g.issues.some((i) => i.id === issueId(ask.title)) ? `${ask.title} (asked by ${ask.fromName})` : ask.title;
        const iss = govNewIssue(g, title, undefined, undefined, undefined, { askedBy: { group: ask.from, groupName: ask.fromName, issueId: ask.issueId } });
        govOpenVote(g, iss, ask.method, ask.options, false, signed);
        if (signed) sys(SIGNED_OPENED);
        sys(`🗳 ${g.name} is deciding “${iss.title}”, asked by ${ask.fromName}. When it closes, an admin can /gov release it to ${ask.fromName}.`);
        showGroupCard(g);
        break;
      }
      if (gsub === "connect" || gsub === "disconnect") {
        // /gov connect <group> — this group's side of a connection (#484 step 9).
        // Connected only while both groups say so; an admin of each records it.
        const other = findGroup(grest.trim());
        if (!other || other.id === g.id) { sys(`usage: /gov ${gsub} <another group in this room>`); break; }
        if (!isAdmin(g, meId, meAnchor)) { sys(`only an admin of ${g.name} records its connections`); break; }
        const link = { name: other.name.slice(0, 128), on: gsub === "connect", at: Date.now() };
        mergeLink(g, other.id, link);
        saveGroups(); renderGroups(); refreshGroupCard(g);
        signedBroadcast({ kind: "group-meta", groupId: g.id, link: { to: other.id, ...link } });
        // Signed too, so a decision that counts the other group can show they were connected (#484 step 12).
        if (dyncapState) sendDecisionRecord(activeRoom.decisions.link(dyncapState.seed, g, other.id, link.on, link.at));
        if (gsub === "disconnect") { sys(`🔗 ${g.name} is no longer connected to ${other.name}. Decisions already released stay with them.`); break; }
        sys(connected(g, other)
          ? `🔗 ${g.name} and ${other.name} are connected. An admin can now /gov release <issue> to ${other.name}.`
          : `🔗 ${g.name} offers to connect with ${other.name}. They are connected once an admin of ${other.name} runs /gov connect ${g.name}.`);
        break;
      }
      if (gsub === "release") {
        // /gov release <issue> to <group> [confirm] — send one closed decision to a
        // connected group (#484 step 9). The first run is the preview.
        const m = /^(.*?)\s+to\s+(.+?)(\s+confirm)?$/i.exec(grest.trim());
        if (!m) { sys("usage: /gov release <issue> to <connected group> — shows what would be sent; add confirm to send it"); break; }
        const want = m[1].trim().toLowerCase();
        const iss = g.issues.find((i) => i.id.toLowerCase().startsWith(want) || i.title.toLowerCase().includes(want));
        const other = findGroup(m[2].trim());
        if (!iss) { sys(`no issue matching “${m[1].trim()}” in ${g.name}`); break; }
        if (!other || !connected(g, other)) { sys(`${g.name} isn't connected to ${m[2].trim()} — both groups' admins run /gov connect`); break; }
        if (!isAdmin(g, meId, meAnchor)) { sys(`a release speaks for ${g.name}, so an admin sends it`); break; }
        const poll = iss.pollId ? pollStore.get(iss.pollId) : undefined;
        if (!poll || poll.status !== "closed" || !poll.result || !poll.groupWeights) { sys(`“${iss.title}” isn't decided yet — release it once its vote closes`); break; }
        const r = releasePayload(g, iss, { winners: poll.result.winners.map((w) => poll.options.find((o) => o.id === w)?.text ?? w),
          count: poll.result.totalBallots, ballots: poll.ballots, weights: poll.groupWeights }, other, govLabel(), Date.now());
        if (!m[3]) {
          sys(`Preview — releasing “${iss.title}” from ${g.name} to ${other.name} would send:`);
          sys(`  the result: ${r.winners.join(", ") || "no winner"} · ${r.count} vote${r.count === 1 ? "" : "s"}`);
          sys(r.record ? `  the whole record: each member's ballot and the weights it was counted with (${g.name} is open once decided)`
                       : `  not the ballots: ${g.name} shows only the result and the count once decided`);
          sys(`  to everyone in ${other.name}. It can't be taken back from those who have it. To send it: /gov release ${m[1].trim()} to ${other.name} confirm`);
          break;
        }
        mergeRelease(other, r);
        saveGroups(); renderGroups(); refreshGroupCard(other);
        signedBroadcast({ kind: "group-release", release: r });
        sys(`📤 released “${iss.title}” to ${other.name}`);
        break;
      }
      if (gsub === "openness" || gsub === "open") {
        // /gov openness [while] [once] — how open the group is to non-members (#484 step 8).
        const [w, o] = grest.trim().toLowerCase().split(/\s+/).filter(Boolean);
        const cur = opennessOf(g);
        if (!w) {
          sys(`${g.name} is open to non-members: ${opennessText(cur)}`);
          sys("  /gov openness <open|partly|closed> [open|partly|closed] — while deciding, then once decided");
          sys(`  ${OPENNESS_LIMIT}`);
          break;
        }
        const ok = (x: string | undefined): x is Openness => x === "open" || x === "partly" || x === "closed";
        if (!ok(w) || (o !== undefined && !ok(o))) { sys("usage: /gov openness <open|partly|closed> [open|partly|closed]"); break; }
        if (!isAdmin(g, meId, meAnchor)) { sys("only an admin records how open the group is"); break; }
        if (ruleChangeMode(g) === "vote") { sys(`${g.name} lets only a group vote change its rules, and a vote on openness isn't built yet — so it stays ${opennessText(cur)}`); break; }
        const next: GroupOpenness = { whileDeciding: w, onceDecided: o ?? w, at: Date.now() };
        mergeOpenness(g, next);
        saveGroups(); renderGroups(); refreshGroupCard(g);
        signedBroadcast({ kind: "group-meta", groupId: g.id, openness: g.openness });
        sys(`🏛 ${g.name} is now open to non-members: ${opennessText(next)}. Questions already asked keep the setting they were asked under.`);
        sys(`  ${OPENNESS_LIMIT}`);
        break;
      }
      if (gsub === "weights") {
        // /gov weights [equal|trust] — how the group's votes count (#484).
        // A rating never changes the count by itself; this rule does. Who may
        // change it is the group's own choice: an admin (the default) or only a
        // group vote — /gov weights by admin|vote.
        const want = (gParts[1] ?? "").toLowerCase();
        const mode = ruleChangeMode(g);
        if (!want) {
          sys(`🏛 ${g.name} votes: ${voteRuleSummary(g)}`);
          sys(`  ${ruleChangeText(mode)}`);
          sys("  /gov weights equal|trust — change it  ·  /gov weights by admin|vote — who may change it");
          break;
        }
        if (want === "by") {
          const to = (gParts[2] ?? "").toLowerCase();
          if (!to) { sys(`🏛 ${g.name}: ${ruleChangeText(mode)}`); break; }
          if (to !== "admin" && to !== "vote") { sys("usage: /gov weights by admin|vote"); break; }
          if (to === mode) { sys(`🏛 ${g.name}: ${ruleChangeText(mode)} already`); break; }
          if (mayChangeRule(g, "change", to, { admin: isAdmin(g, meId, meAnchor), decidedBy: null })) {
            govSetRuleChange(g, to);
            sys(`🏛 ${g.name}: ${ruleChangeText(to)}`);
          } else if (isMember(g, meId, meAnchor)) {
            const issue = govOpenRuleVote(g, "change");
            sys(`🗳 ${mode === "vote" ? "only a group vote can change this" : "only an admin records it directly"} — opened a vote: “${issue.title}”. When it closes, its winner is the rule.`);
          } else sys("only members can change the group's rules");
          break;
        }
        if (want !== "equal" && want !== "trust") { sys("usage: /gov weights [equal|trust]  ·  /gov weights by admin|vote"); break; }
        if (mayChangeRule(g, "weights", want, { admin: isAdmin(g, meId, meAnchor), decidedBy: null })) {
          govSetVoteWeights(g, want);
          sys(`🏛 ${g.name} now counts votes: ${voteRuleText(want)}. Votes already closed keep the weights they were counted with.`);
        } else if (isMember(g, meId, meAnchor)) {
          const issue = govOpenRuleVote(g, "weights");
          sys(`🗳 ${mode === "vote" ? "in this group only a vote changes how votes count" : "only an admin records it directly"} — opened a vote: “${issue.title}”. When it closes, its winner is the rule.`);
        } else sys("only members can change the group's rules");
        break;
      }
      if (gsub === "delegating") {
        // /gov delegating [go|second|wait [time]|vote] — how /delegate starts in this group.
        const want = (gParts[1] ?? "").toLowerCase();
        if (!want) { sys(`🏛 ${g.name}: ${delegatingText(g)}`); sys("  /gov delegating go|second|wait [2h]|vote — change it"); break; }
        if (want !== "go" && want !== "second" && want !== "wait" && want !== "vote") { sys("usage: /gov delegating go|second|wait [30m|2h|3d]|vote"); break; }
        const wait = want === "wait" ? parseWait(gParts.slice(2).join(" ")) : undefined, now = delegatingStart(g);
        if (wait === null) { sys("how long? For example 30m, 2h or 3d — up to 30 days, and a day if you leave it out"); break; }
        if (want === now.mode && wait === now.wait) { sys(`🏛 ${g.name}: ${delegatingText(g)} already`); break; }
        if (mayChangeRule(g, "delegating", want, { admin: isAdmin(g, meId, meAnchor), decidedBy: null })) {
          govSetDelegating(g, want, undefined, wait);
          sys(`🏛 ${g.name}: ${delegatingText(g)}. What was already proposed keeps the setting it had.`);
        } else if (isMember(g, meId, meAnchor)) {
          const issue = govOpenRuleVote(g, "delegating");
          if (wait && wait !== DAY) sys("the vote's choice is to wait a day; an admin can record another time where the group lets one");
          sys(`🗳 ${ruleChangeMode(g) === "vote" ? "in this group only a vote changes the rules" : "only an admin records it directly"} — opened a vote: “${issue.title}”. When it closes, its winner is the rule.`);
        } else sys("only members can change the group's rules");
        break;
      }
      if (gsub === "rate") {
        // /gov rate <person|file|group|@lemma> — ask the group to rate it (#484
        // step 5). A vote with fixed star options; once it closes, the weighted
        // median of the ballots is the group's rating, recounted in every browser.
        if (!isMember(g, meId, meAnchor)) { sys("only members can ask the group"); break; }
        const bl = takeBlind(grest);
        const words = bl.text.split(/\s+/).filter(Boolean);
        const last = (words[words.length - 1] ?? "").toLowerCase();
        const method: RatingMethod = isRatingMethod(last) ? last : "rms";
        const targetText = (isRatingMethod(last) ? words.slice(0, -1) : words).join(" ");
        const s = ratingTarget(targetText);
        if (s === "unverified") { sys(`${targetText}'s identity isn't verified yet, so the group's rating can't be tied to them. Try again in a moment.`); break; }
        if (!s) { sys("usage: /gov rate <person|file|group|@lemma> [rms|median|max] [blind]"); break; }
        const issue = govOpenRating(g, s, method, bl.blind);
        sys(`🗳 asked ${g.name} to rate ${s.label}: “${issue.title}”. Members pick stars on the poll card; when it closes, the ${RATING_METHOD_TEXT[issue.ratingMethod ?? "median"]} of the ballots is the group's rating. Until then it is nobody's but the voters'.`);
        break;
      }
      if (gsub === "member") {
        handleGroupMembership(g, gParts.slice(1), sys);
        break;
      }
      if (gsub === "issue") {
        if (!grest || grest.toLowerCase() === "list") {
          if (!g.issues.length) sys("no issues yet — /gov issue <title>");
          for (const i of g.issues) sys(`  ▸ ${i.title} — ${issueResultText(g, i)}`);
          break;
        }
        if (!isMember(g, meId, meAnchor)) { sys("only members can add issues"); break; }
        const iss = govNewIssue(g, grest); sys(`▸ issue recorded: ${iss.title}`);
        break;
      }
      if (gsub === "delegate") {
        if (!isMember(g, meId, meAnchor)) { sys("only members can delegate"); break; }
        // /gov delegate <member> [on <issue title>]
        const onIdx = gParts.findIndex((t) => t.toLowerCase() === "on");
        const pid = gParts[1] ? findPeerByName(gParts[1]) : null;
        const outGroup = (!pid || !isMember(g, pid)) && gParts[1] ? findGroup(gParts[1]) : null;
        if (outGroup && outGroup.id !== g.id) { govDelegateOut(g, outGroup, gParts.slice(2), sys); break; }
        if (!pid || !isMember(g, pid)) { sys("usage: /gov delegate <member or connected group> [on <issue>] [for <days>]"); break; }
        if (pid === meId) { sys("can't delegate to yourself"); break; }
        let iss: Issue | undefined;
        if (onIdx >= 0) {
          const title = gParts.slice(onIdx + 1).join(" ").trim();
          iss = findIssue(g, title); if (!iss) { sys(`no issue matching “${title}” — /gov issue <title> first`); break; }
        }
        govSetDelegate(g, pid, iss?.id);
        sys(iss ? `for “${iss.title}” you delegate to ${peerLabel(pid)} (overrides your global delegate on this issue)`
                : `you delegate to ${peerLabel(pid)} — your vote flows to them unless you vote`);
        break;
      }
      if (gsub === "undelegate") {
        const onIdx = gParts.findIndex((t) => t.toLowerCase() === "on");
        {
          // Take back a vote delegated to a connected group, in the same scope (#484 step 10).
          const iss0 = onIdx >= 0 ? looseIssue(g, gParts.slice(onIdx + 1).join(" ").trim()) : undefined;
          const scope = iss0?.id ?? "*";
          if (g.outsideDelegations?.[meId]?.[scope]) {
            const at = Date.now();
            mergeOutsideDelegation(g, meId, scope, null, at);
            saveGroups(); renderGroups(); refreshGroupCard(g);
            signedBroadcast({ kind: "gov-delegate-out", groupId: g.id, scope, delegation: null, at });
            sys(`you took back your vote${iss0 ? ` on “${iss0.title}”` : ""} from the connected group`);
            break;
          }
        }
        if (onIdx >= 0) {
          const title = gParts.slice(onIdx + 1).join(" ").trim();
          const iss = findIssue(g, title);
          if (!iss) { sys(`no issue matching “${title}”`); break; }
          govSetDelegate(g, null, iss.id); sys(`per-issue delegation cleared for “${iss.title}” (your global delegate applies again)`);
        } else { govSetDelegate(g, null); sys("global delegation cleared — you vote directly"); }
        break;
      }
      if (gsub === "trust") {
        // /gov trust <member> <level>  — confer a trust level STRICTLY BELOW your
        // own (0 clears). Admins are the root (level TRUST_MAX); trust descends.
        if (!isMember(g, meId, meAnchor)) { sys("only members can rate trust"); break; }
        const pid = gParts[1] ? findPeerByName(gParts[1]) : null;
        const ratedGroup = (!pid || !isMember(g, pid)) && gParts[1] ? findGroup(gParts[1]) : null;
        if (ratedGroup && ratedGroup.id !== g.id) {
          // A member's rating of another group (#484 step 10): it sets what that group's
          // answers weigh here, the way members' ratings set each other's levels.
          if (isMember(ratedGroup, meId, meAnchor)) { sys(`you are in ${ratedGroup.name}, and a group is rated from outside it`); break; }
          const requested = Number(gParts[2]);
          if (gParts[2] === undefined || isNaN(requested)) { sys(`usage: /gov trust <member or group> <0-${TRUST_MAX}>`); break; }
          const cap = (trustLevels(g)[meId] ?? 0) - 1;
          if (cap < 0 && requested > 0) { sys("you have no trust to confer yet; only members trusted above level 0 can rate"); break; }
          const v = Math.max(0, Math.min(cap, Math.round(requested)));
          const at = Date.now();
          mergeGroupRating(g, meId, ratedGroup.id, v, at);
          saveGroups(); renderGroups(); refreshGroupCard(g);
          signedBroadcast({ kind: "gov-rate-group", groupId: g.id, group: ratedGroup.id, value: v, at });
          const lv = groupLevelIn(g, ratedGroup);
          sys(v ? `you rate ${ratedGroup.name} ${v}${requested > v ? " (capped below your level)" : ""}. Its level here is now ${lv}: ${voteWeightRule(g).rule === "trust" ? `an answer from it weighs ${1 + lv} plus the votes delegated to it` : "this group counts equally, so an answer from it weighs 1 plus the votes delegated to it"}`
                : `cleared your rating of ${ratedGroup.name}`);
          break;
        }
        if (!pid || !isMember(g, pid)) { sys(`usage: /gov trust <member or connected group> <0-${TRUST_MAX}>   (0 clears; confers a level below your own)`); break; }
        if (pid === meId) { sys("can't rate your own trust — trust is given by others"); break; }
        const requested = Number(gParts[2]);
        if (gParts[2] === undefined || isNaN(requested)) { sys(`usage: /gov trust <member> <0-${TRUST_MAX}>`); break; }
        const myLevel = trustLevels(g)[meId] ?? 0;
        const maxAssign = myLevel - 1;                 // strictly below your own level
        if (maxAssign < 0) { sys(`you have no trust to confer yet (your level is ${myLevel}); only members trusted above level 0 can rate others`); break; }
        const r = Math.max(0, Math.min(maxAssign, Math.round(requested)));
        if (requested > maxAssign) sys(`capped to ${maxAssign}: you can only confer a level below your own (${myLevel})`);
        govSetTrust(g, pid, r);
        sys(r === 0 ? `cleared your trust rating for ${peerLabel(pid)}`
                    : `you confer trust level ${r} on ${peerLabel(pid)} (below your level ${myLevel}; levels are ${GOV_LEVELS_ARE}) — ${voteWeightRule(g).rule === "trust"
                        ? "this group counts votes by trust, so their voting weight becomes 1+level"
                        : "your opinion only: this group counts one member, one vote, so no vote changes"}`);
        break;
      }
      if (gsub === "censure" || gsub === "uncensure") {
        // /gov censure <member> — flag a member as holding undeserved trust.
        // Credible only from equal-or-higher standing; discredits the target and
        // slashes everyone who vouched for them (accountability).
        if (!isMember(g, meId, meAnchor)) { sys("only members can censure"); break; }
        const pid = gParts[1] ? findPeerByName(gParts[1]) : null;
        if (!pid || !isMember(g, pid)) { sys(`usage: /gov ${gsub} <member>`); break; }
        if (pid === meId) { sys("can't censure yourself"); break; }
        const on = gsub === "censure";
        if (on) {
          const levels = trustLevels(g); const meLvl = levels[meId] ?? 0;
          if (meLvl <= 0) { sys("you have no standing to censure (your trust level is 0)"); break; }
          if (meLvl < (levels[pid] ?? 0)) sys(`your standing (${meLvl}) is below ${peerLabel(pid)}'s (${levels[pid] ?? 0}) — only equal-or-higher members are eligible to censure them; recorded but not counted`);
        }
        govSetCensure(g, pid, on);
        sys(on ? `you censure ${peerLabel(pid)} for undeserved trust — discredit needs a ⅔ quorum of eligible censurers (min 2); no single member, admin included, can do it alone`
               : `you withdraw your censure of ${peerLabel(pid)}`);
        break;
      }
      if (gsub === "vote") {
        if (!isMember(g, meId, meAnchor)) { sys("only members can open a vote"); break; }
        const s1 = takeSigned(grest), bl = takeBlind(s1.text), s2 = takeSigned(bl.text);
        const signed = s1.signed || s2.signed;
        let rest = s2.text; let method: PollMethod = "approval";
        if (/\branked\b/i.test(rest)) { method = "ranked"; rest = rest.replace(/\branked\b/i, "").trim(); }
        let membersOnly = false;
        if (/\bmembers-only\b/i.test(rest)) { membersOnly = true; rest = rest.replace(/\bmembers-only\b/i, "").trim(); }
        const bar = rest.indexOf("|");
        const title = (bar === -1 ? rest : rest.slice(0, bar)).trim();
        const opts = bar === -1 ? [] : rest.slice(bar + 1).split(",").map((s) => s.trim()).filter(Boolean);
        if (!title) { sys("usage: /gov vote <issue> | option1, option2 [ranked] [blind] [members-only] [signed]"); break; }
        if (opts.length < 2) { sys("provide at least two options after |"); break; }
        if (signed && !canSign(g)) { sys(cantSign(g)); break; }
        const issue = govNewIssue(g, title, undefined, undefined, undefined, membersOnly ? { membersOnly: true } : {});
        if (issue.delegation && issue.pollId) { sys("that vote is kept with the item it settles — use “Vote again” on its card"); break; }
        if (membersOnly) sys("kept for members: no vote delegated outside the group counts on it");
        govOpenVote(g, issue, method, opts, bl.blind, signed);
        if (signed) sys(SIGNED_OPENED);
        sys(`🗳 vote opened on “${issue.title}” (${method}). Members vote on the poll card; non-voters' weight flows to their delegate.`);
        showGroupCard(g);
        break;
      }
      if (gsub === "check") {
        // #484 step 7: recount a signed issue from its records, in this browser.
        const want = grest.trim().toLowerCase();
        const voted = g.issues.filter((i) => i.pollId && pollStore.get(i.pollId)?.status === "closed").sort((a, b) => b.at - a.at);
        const iss = want
          ? voted.find((i) => i.id.toLowerCase().startsWith(want) || i.title.toLowerCase().includes(want))
          : voted.find((i) => activeRoom.decisions.entryFor(pollStore.get(i.pollId!)!, g)) ?? voted[0];
        if (!iss) { sys(want ? `no closed vote matching “${grest.trim()}” in ${g.name}` : `${g.name} has no closed votes to check`); break; }
        checkDecision(g, iss, pollStore.get(iss.pollId!)!, sys);
        break;
      }
      if (gsub === "treasury") {
        // Group funds as a /note currency. Thin orchestration over /note.
        const op = (gParts[1] || "").toLowerCase();
        if (op === "declare") {
          if (!isAdmin(g, meId, meAnchor)) { sys("only an admin can set up the treasury"); break; }
          if (g.treasury) { sys(`treasury already set: ${g.treasury}`); break; }
          const cur = govCurrency(g, "");
          handleCommand(`/note declare ${cur}`);
          g.treasury = cur; saveGroups(); renderGroups(); refreshGroupCard(g);
          signedBroadcast({ kind: "group-meta", groupId: g.id, treasury: cur });
          sys(`🏦 treasury currency for ${g.name}: ${cur}  — /gov treasury grant <member> <amount>`);
          break;
        }
        if (!g.treasury) { sys("no treasury yet — an admin runs /gov treasury declare"); break; }
        if (op === "grant") {
          if (!isAdmin(g, meId, meAnchor)) { sys("only an admin can fund from the treasury"); break; }
          const pid = gParts[2] ? findPeerByName(gParts[2]) : null;
          const n = parseInt(gParts[3] ?? "", 10);
          if (!pid || !isMember(g, pid) || isNaN(n) || n < 1) { sys("usage: /gov treasury grant <member> <amount>"); break; }
          handleCommand(`/note grant ${g.treasury} ${n}`);
          handleCommand(`/note pass ${g.treasury} ${n} ${gParts[2]}`);
          sys(`🏦 funded ${peerLabel(pid)} ${n} ${g.treasury}`);
          break;
        }
        sys(`🏦 ${g.name} treasury: ${g.treasury}`);
        handleCommand(`/note balance ${g.treasury}`);
        break;
      }
      if (gsub === "kudos") {
        // Reputation as a /note currency. Members award kudos; the admin issues.
        const op = (gParts[1] || "").toLowerCase();
        if (op === "balance") { if (g.kudos) handleCommand(`/note balance ${g.kudos}`); else sys("no kudos awarded yet"); break; }
        const pid = gParts[1] ? findPeerByName(gParts[1]) : null;
        const n = parseInt(gParts[2] ?? "", 10);
        if (!pid || !isMember(g, pid) || isNaN(n) || n < 1) { sys("usage: /gov kudos <member> <amount>  ·  /gov kudos balance"); break; }
        if (pid === meId) { sys("award kudos to others, not yourself"); break; }
        if (!g.kudos) {
          if (!isAdmin(g, meId, meAnchor)) { sys("kudos isn't set up yet — an admin must award first"); break; }
          const cur = govCurrency(g, "K");
          handleCommand(`/note declare ${cur}`);
          g.kudos = cur; saveGroups(); renderGroups();
          signedBroadcast({ kind: "group-meta", groupId: g.id, kudos: cur });
        }
        const K = g.kudos!;
        const myBal = [...noteStore.values()].filter((nn) => nn.currency === K).reduce((s, nn) => s + nn.denomination, 0);
        if (currencyTokens.has(K)) { handleCommand(`/note grant ${K} ${n}`); handleCommand(`/note pass ${K} ${n} ${gParts[1]}`); }
        else if (myBal >= n) { handleCommand(`/note pass ${K} ${n} ${gParts[1]}`); }
        else { sys(`you hold ${myBal} kudos to give (need ${n}); only the issuer can mint more`); break; }
        sys(`👏 awarded ${peerLabel(pid)} ${n} kudos`);
        break;
      }
      if (gsub === "locker") {
        const want = grest.trim();
        if (!want) {
          sys(g.locker ? `${g.name} uses the locker at ${g.locker}  (local annotation — not verified on chain)`
                       : `${g.name} has no locker recorded. An admin: /gov locker rho:id:…  (/rholang locker install mints one)`);
          break;
        }
        if (!isAdmin(g, meId, meAnchor)) { sys("only an admin records the group's locker"); break; }
        if (!looksLikeRegistryUri(want)) { sys(`not a registry URI: ${want}`); break; }
        g.locker = want;
        saveGroups(); renderGroups(); refreshGroupCard(g);
        signedBroadcast({ kind: "group-meta", groupId: g.id, locker: want });
        sys(`📇 ${g.name} uses the locker at ${want} — every member's /rholang now finds it`);
        break;
      }
      if (gsub === "uri") {
        // Recorded by an admin, not derived: the deploy happened in someone's
        // browser with someone's key, and only they can say where it landed.
        const want = grest.trim();
        if (!want) {
          sys(g.uri ? `${g.name} on chain (local annotation): ${g.uri}   (/rholang read ${g.uri})`
                    : `${g.name} has no on-chain record. Deploy one, then: /gov uri rho:id:…`);
          break;
        }
        if (!isAdmin(g, meId, meAnchor)) { sys("only an admin records the group's on-chain record"); break; }
        if (!looksLikeRegistryUri(want)) { sys(`not a registry URI: ${want}   (expected rho:id:…, as /rholang register prints)`); break; }
        g.uri = want;
        saveGroups(); renderGroups(); refreshGroupCard(g);
        signedBroadcast({ kind: "group-meta", groupId: g.id, uri: want });
        sys(`📇 ${g.name} on chain: ${want}  — every member now has it; /rholang read ${want} to fetch it`);
        break;
      }
      if (gsub === "claim") {
        if (g.membership) { sys("This group uses voluntary admissions. Ask a current admin for an invitation."); break; }
        // Re-attach an orphaned group to this identity.
        //
        // A member record written before anchors were stamped carries no
        // durable identity, so a creator whose peerId moved cannot be matched
        // back to it and loses admin of their own group with no way to regain
        // it. This is the way back — and it is deliberately narrow.
        //
        // THE GATE IS THAT THE GROUP HAS AT MOST ONE MEMBER. Then there is
        // nobody a claim could take anything from: either the sole record is
        // this identity under an old peerId, or the group is empty. It is not a
        // permission check that can be argued with, it is a situation in which
        // the question does not arise. A group with two members is somebody
        // else's to grant, and `/gov member add` is how they grant it.
        if (isAdmin(g, meId, meAnchor)) { sys(`you are already an admin of “${g.name}”`); break; }
        const keys = Object.keys(g.members);
        if (keys.length > 1) {
          sys(`“${g.name}” has ${keys.length} members — an existing admin adds you: /gov member add <peer>`);
          whoIsAdmin(g, meId, meAnchor, sys);
          break;
        }
        void (async () => {
          const okClaim = await confirmDialog("Claim this group?",
            `“${g.name}” has ${keys.length === 0 ? "no members" : "one member record that does not match this identity"}.\n` +
            `Claiming makes ${govLabel()} its admin and moves that record onto this peer.`,
            "Claim");
          if (!okClaim) { sys("cancelled"); return; }
          if (keys.length === 1 && keys[0] !== meId) rekeyMember(g, keys[0], meId);
          g.creator = meId;
          g.creatorLabel = govLabel();
          g.members[meId] = { peerId: meId, role: "admin", label: govLabel(), at: Date.now(),
                              ...(meAnchor ? { anchor: meAnchor } : {}) };
          saveGroups(); renderGroups(); refreshGroupCard(g);
          signedBroadcast({ kind: "group-member", groupId: g.id, peerId: meId, role: "admin", label: govLabel() });
          sys(`🏛 claimed “${g.name}” — you are admin, and this identity is now anchored to it`);
        })();
        break;
      }
      if (gsub === "chain") {
        // The group's governance on chain (RGov_Core.md). Three contracts that
        // hold state and nothing else — the trust metric, delegation, tallying
        // and censure are node natives that compute over what they hold.
        const parts = grest.trim().split(/\s+/).filter(Boolean);
        const verb = (parts[0] ?? "").toLowerCase();
        const cfg = loadNodeConfig();
        const refs = g.chain ?? {};
        const myAddr = cfg.key ? revAddressOf(cfg.key) : undefined;

        if (!verb) {
          sys(`${g.name} on chain:`);
          for (const k of ["inbox", "group", "issue"] as const) {
            sys(`  ${k.padEnd(6)} ${refs[k] ?? "— not recorded"}`);
          }
          sys(myAddr ? `  you are ${memberLabel(g, meId, meAnchor)} — ${myAddr}`
                     : "  you have no deploy key — /rholang key generate");
          const known = Object.values(g.members).filter((m) => m.revAddr).length;
          sys(`  ${known}/${Object.keys(g.members).length} members have published a chain address`);
          sys("  /gov chain install · push · pull · check [issue] · <inbox|group|issue> <uri> · charter prepare|handoff-v2|status");
          break;
        }

        // `inbox|group|issue <uri>` records a contract. Bare `inbox` is the
        // receive verb below, so this branch requires the argument rather than
        // swallowing the word.
        if ((verb === "inbox" || verb === "group" || verb === "issue") && parts.length > 1) {
          const want = parts.slice(1).join(" ").trim();
          if (!isAdmin(g, meId, meAnchor)) { sys("only an admin records the group's contracts"); whoIsAdmin(g, meId, meAnchor, sys); break; }
          if (!looksLikeRegistryUri(want)) { sys(`not a registry URI: ${want}`); break; }
          g.chain = { ...refs, [verb]: want };
          saveGroups(); refreshGroupCard(g);
          signedBroadcast({ kind: "group-meta", groupId: g.id, chain: g.chain });
          sys(`📇 ${g.name}'s ${verb} contract: ${want}`);
          break;
        }

        // #291. Explicit human-gated charter handoff; never an automatic
        // consequence of /gov vote, /goal, /charter or agent advice.
        if (verb === "charter") {
          const op = (parts[1] ?? "status").toLowerCase();
          const roomId = activeRoom.roomId;
          const key = roomId + ":" + g.id;
          // Re-read the current UI configuration before any charged submission.
          // The captured cfg is still the one passed to the confirmed deploy.
          const currentTarget = () => {
            const latest = loadNodeConfig();
            const group = groupStore.get(g.id);
            if (activeRoom.roomId !== roomId || dyncapState?.anchor !== meAnchor ||
                !group || !isAdmin(group, myPeerId(), meAnchor) || !latest.key) {
              throw new Error("charter room, identity or admin changed; prepare again");
            }
            return charterPreviewTarget(latest, group.chain ?? {}, revAddressOf(latest.key));
          };
          const charterOrigin = activeRoom;
          const inCharterRoom = () => activeRoom === charterOrigin && dyncapState?.anchor === meAnchor;
          const requireV2Context = (target: ReturnType<typeof charterPreviewTarget>,
              issueId: string, pollId: string, evidence: CharterPollEvidence,
              rule: ReturnType<typeof parseCharterV2PreviewRule>,
              expectedMembers: Array<{anchor:string;role:"admin"|"member"}>) => {
            if (!inCharterRoom()) throw new Error("charter room or identity changed; prepare again");
            assertCharterPreviewTarget(target, currentTarget());
            const group = groupStore.get(g.id)!;
            const currentMembers = Object.values(group.members).map(m => `${m.anchor ?? ""}:${m.role}`).sort();
            const previewMembers = expectedMembers.map(m => `${m.anchor}:${m.role}`).sort();
            if (JSON.stringify(currentMembers) !== JSON.stringify(previewMembers))
              throw new Error("group membership changed since preview; prepare again");
            const peer = myPeerId();
            const own = memberKeyFor(group, peer, meAnchor);
            if (!meAnchor || !own || group.members[own]?.revAddr !== target.wallet)
              throw new Error("charter wallet binding changed; prepare again");
            const issue = group.issues.find(i => i.id === issueId);
            const poll = issue?.pollId ? pollStore.get(issue.pollId) : undefined;
            if (!issue || !poll || poll.id !== pollId || poll.status !== "closed" || poll.method !== "approval")
              throw new Error("ratification evidence changed; prepare again");
            const gate = evaluateCharterPollGate(rule, poll, group.members,
              (direct: Set<string>) => govWeights(group, issue, poll, direct));
            if (!gate.passed || gate.approve !== evidence.yes || gate.reject !== evidence.no ||
                gate.abstain !== evidence.abstain || gate.totalWeight !== evidence.total ||
                gate.cast !== evidence.cast || gate.eligible !== evidence.eligible || gate.quorumMet !== evidence.quorumMet ||
                gate.ballotHash !== evidence.ballotHash || gate.electorateHash !== evidence.electorateHash ||
                gate.weightHash !== evidence.weightHash)
              throw new Error("ratification changed since preview; prepare again");
            // Only the locally controlled, current dyncap/wallet admin is a
            // trusted signer here. Other synced rows need not have wallets.
            return [{anchor:meAnchor, revAddr:target.wallet, role:"admin" as const}];
          };
          if (op === "prepare" || op === "prepare-v2") {
            if (charterV2InFlight.has(key)) { sys("a v2 handoff is in progress; use read-only status after it finishes"); break; }
            const selection = Symbol();
            charterV2Selections.set(key, selection);
            charterV2Drafts.delete(key);
            let previewRule: ReturnType<typeof parseCharterV2PreviewRule>;
            try {
              const args = parts.slice(3);
              previewRule = parseCharterV2PreviewRule(
                op === "prepare" && !args.length ? ["--rule", "simple-majority"] : args);
            } catch (e) { sys(String(e)); break; }
            const iid = parts[2];
            const iss = g.issues.find((i) => i.id === iid);
            const poll = iss?.pollId ? pollStore.get(iss.pollId) : undefined;
            if (!isAdmin(g, meId, meAnchor)) { sys("charter handoff requires a group admin"); break; }
            if (!cfg.key || !meAnchor) { sys("a dyncap identity and /rholang deploy key are required"); break; }
            if (!refs.issue || !refs.group) { sys("install and push RhoGov contracts first: /gov chain install, then /gov chain push"); break; }
            if (!iss || !poll || poll.status !== "closed" || poll.method !== "approval") {
              sys(CHARTER_V2_PREVIEW_USAGE + "\nA linked closed approval poll is required."); break;
            }
            let gate: ReturnType<typeof evaluateCharterPollGate>;
            try {
              gate = evaluateCharterPollGate(previewRule, poll, g.members,
                (direct: Set<string>) => govWeights(g, iss, poll, direct));
            } catch (e) { sys(String(e)); break; }
            if (!gate.passed) {
              sys("no ratified approval under the selected charter rule: " + gate.reason); break;
            }
            const y = gate.approve, n = gate.reject;
            const evidence: CharterPollEvidence = { yes:y, no:n, abstain:gate.abstain,
              total:gate.totalWeight, cast:gate.cast, eligible:gate.eligible, quorumMet:gate.quorumMet,
              ballotHash:gate.ballotHash, electorateHash:gate.electorateHash, weightHash:gate.weightHash };
            const mine = memberKeyFor(g, meId, meAnchor);
            if (!mine || g.members[mine]?.revAddr !== revAddressOf(cfg.key)) {
              sys("first publish the current deploy-key's REV address with /gov chain push"); break;
            }
            const membership = Object.values(g.members);
            if (!membership.every((m) => /^[a-f0-9]{64}$/.test(m.anchor ?? ""))) {
              sys("all charter members need recorded dyncap anchors; no silent identity inference"); break;
            }
            const target = charterPreviewTarget(cfg, refs, revAddressOf(cfg.key));
            const ratifiedAtSeq = dyncapState?.seqByRoom[roomId] ?? 0;
            void (async () => {
              try {
                const input = {
                  group: { id:g.id, name:g.name, ...(g.uri ? {uri:g.uri} : {}) },
                  objectives: [{ id:iss.id, title:iss.title, keyResults:[] }],
                  decisions: [{ issueId:iss.id, pollId:poll.id, result:"adopted",
                    quorum:{...evidence, method:"approval"} }],
                  members: membership.map((m) => ({anchor:m.anchor!,role:m.role})),
                  ratifiedAtSeq,
                  proposer:meAnchor,
                };
                const identity = await readCharterPublicationIdentity(target.nodeUrl);
                assertCharterPreviewTarget(target, currentTarget());
                const legacyBody = projectCharterInput(input);
                const built = buildQosCharterV2(legacyBody, previewRule);
                const rg = await readRhoGovGroup(target.nodeUrl, target.groupUri, g.id);
                if (rg.group.members?.[target.wallet] !== true || rg.group.admins?.[target.wallet] !== true)
                  throw new Error("the current wallet is not an admin in the on-chain RhoGov Group/4");
                const checkedIdentity = await readCharterPublicationIdentity(target.nodeUrl);
                if (checkedIdentity.networkId !== identity.networkId || checkedIdentity.shardId !== identity.shardId ||
                    checkedIdentity.genesis !== identity.genesis)
                  throw new Error("chain identity changed during charter preview");
                if (charterV2Selections.get(key) !== selection || !inCharterRoom()) return;
                const trustedMembers = requireV2Context(target, iss.id, poll.id, evidence, previewRule,
                  membership.map(m => ({anchor:m.anchor!,role:m.role})));
                const signature = signCharterAuthorization(built.charterHash, meAnchor, cfg.key!);
                const charter = {...built.content, charterHash:built.charterHash, signatures:[signature]} as SuccessCharterV2;
                verifyCharterAuthorizations(charter, trustedMembers);
                const voters = Object.keys(rg.group.members).sort();
                const plan = encodeQosCharterReferenceV2(charter, voters);
                charterV2Drafts.set(key, {room:charterOrigin, charter, target, voters, identity, locator:plan.reference.locator});
                addMessage("", "V2 PREVIEW ONLY — nothing submitted.\n"
                  + "Group: " + g.name + "\nSigned rule: " + JSON.stringify(plan.reference.rule)
                  + "\nProposal ID: " + charterProposalId(charter.charterHash)
                  + "\nSHA-256: " + charter.charterHash
                  + "\nTarget node: " + target.nodeUrl + "\nIssue/4: " + target.issueUri
                  + "\nGroup/4: " + target.groupUri + "\nWallet: " + target.wallet
                  + "\nD-1 network/shard/genesis: " + identity.networkId + " / " + identity.shardId + " / " + identity.genesis
                  + "\nPoll evidence: " + iss.id + " / " + poll.id + " (approve=" + y + ", reject=" + n
                  + ", abstain=" + gate.abstain + ", cast=" + gate.cast + "/" + gate.eligible
                  + ", weighted total=" + gate.totalWeight + ", quorum="
                  + (previewRule.id === "majority-with-quorum" ? (gate.quorumMet ? "met" : "not met") : "not required") + ")"
                  + "\nOmitted ballot records: empty=" + gate.omitted.empty + ", invalid=" + gate.omitted.invalid
                  + ", ineligible=" + gate.omitted.ineligible
                  + "\nVoter-roll preview: " + voters.join(", ") + "\nPublic reference preview: " + plan.title
                  + "\nPhlo limit/price: " + target.phloLimit + "/" + target.phloPrice
                  + "\nSigned settings describe the pending proposal, not a live policy or ratification."
                  + "\nDownload the signed artifact locally: /gov chain charter export-v2 " + charter.charterHash
                  + "\nTo inspect and explicitly confirm only this v2 draft: /gov chain charter handoff-v2 " + charter.charterHash, "system");
              } catch (e) {
                if (inCharterRoom() && charterV2Selections.get(key) === selection)
                  addMessage("", "charter prepare-v2 BLOCKED: " + String(e), "system");
              }
            })();
            break;
          }
          if (op === "handoff-v2" || op === "export-v2") {
            const prepared = charterV2Drafts.get(key);
            if (parts.length !== 3 || !/^[a-f0-9]{64}$/.test(parts[2] ?? "") ||
                !prepared || prepared.room !== charterOrigin || prepared.charter.charterHash !== parts[2]) {
              sys("run prepare-v2 and use its exact hash: /gov chain charter " + op + " <64-hex-hash>"); break;
            }
            if (charterV2InFlight.has(key) || !cfg.key) { sys("v2 handoff already in progress or wallet unavailable"); break; }
            const {charter, target, voters, identity, locator} = prepared;
            const decision = charter.decisions[0];
            const evidence = decision?.quorum as CharterPollEvidence | undefined;
            if (!decision?.pollId || !evidence || charter.proposer !== meAnchor || charter.group.id !== g.id) {
              sys("signed charter context changed; prepare-v2 again"); break;
            }
            const pollId = decision.pollId;
            const check = () => requireV2Context(target, decision.issueId, pollId, evidence,
              charter.charterRule, charter.members);
            let trustedMembers: ReturnType<typeof check>;
            try { trustedMembers = check(); } catch (e) { sys(String(e)); break; }
            if (op === "export-v2") {
              try {
                verifyCharterAuthorizations(charter, trustedMembers);
                // Reuse the exact digest-checked archival wire representation.
                // A private in-memory Storage facade prevents any local or
                // remote persistence by the export command itself.
                const bytesByLocator = new Map<string, string>();
                const scratch: Storage = {
                  get length() { return bytesByLocator.size; },
                  clear: () => bytesByLocator.clear(),
                  getItem: k => bytesByLocator.get(k) ?? null,
                  key: i => Array.from(bytesByLocator.keys())[i] ?? null,
                  removeItem: k => { bytesByLocator.delete(k); },
                  setItem: (k, v) => { bytesByLocator.set(k, v); },
                };
                archiveCharter(charter, locator, scratch);
                const bytes = scratch.getItem(locator);
                if (bytes === null) throw new Error("signed charter archive unavailable");
                const href = URL.createObjectURL(new Blob([bytes], {type:"application/json"}));
                try {
                  const link = document.createElement("a");
                  link.href = href;
                  link.download = `success-charter-v2-${charter.charterHash}.json`;
                  document.body.appendChild(link);
                  try { link.click(); } finally { link.remove(); }
                } finally {
                  setTimeout(() => URL.revokeObjectURL(href), 10_000);
                }
                sys("Signed V2 artifact download requested. Nothing published; draft retained.");
              } catch {
                sys("Could not download the signed V2 artifact. Nothing published; draft retained.");
              }
              break;
            }
            const prompt = "Publish exactly this signed V2 charter reference to RhoGov Issue/4?\n"
              + "Group: " + charter.group.name + "\nSHA-256: " + charter.charterHash
              + "\nProposal ID: " + charterProposalId(charter.charterHash)
              + "\nSigned rule: " + JSON.stringify(charter.charterRule)
              + "\nSigned artifact locator: " + locator
              + "\nNode: " + target.nodeUrl + "\nGroup/4: " + target.groupUri + "\nIssue/4: " + target.issueUri
              + "\nWallet: " + target.wallet + "\nPhlo limit/price: " + target.phloLimit + "/" + target.phloPrice
              + "\nNetwork/shard/genesis: " + identity.networkId + " / " + identity.shardId + " / " + identity.genesis
              + "\nFrozen voters: " + voters.join(", ")
              + "\nThis is a charged submission of a pending proposal; it does not activate the rule."
              + "\nOne journaled submission only. No legacy fallback or automatic retry.";
            if (!window.confirm(prompt)) { sys("v2 charter handoff cancelled; no deploy"); break; }
            charterV2Drafts.delete(key);
            charterV2InFlight.add(key);
            const statusCommand = "/gov chain charter status " + charter.charterHash;
            void (async () => {
              try {
                const result = await submitCharter(target.nodeUrl, target.issueUri, charter,
                  (term: string, genesis: string) => {
                    if (genesis !== identity.genesis) throw new Error("Chain changed since preview; no send");
                    check();
                    archiveCharter(charter, locator);
                    return submitDurableCharter(cfg, term, target, identity, charter.group.id, charter.charterHash,
                      locator, () => { check(); });
                  }, {groupUri:target.groupUri, wallet:target.wallet, voters,
                    projectLegacy:projectLegacySuccessCharterBody, trustedMembers:check()});
                if (!inCharterRoom()) return;
                addMessage("", "V2 RhoGov handoff result: " + JSON.stringify(result)
                  + "\nDo not resubmit an unknown outcome. Read-only: " + statusCommand, "system");
                if ("storedHash" in result && result.storedHash === charter.charterHash) {
                  assertCharterPreviewTarget(target, currentTarget());
                  const group = groupStore.get(g.id);
                  if (!group) return;
                  group.chain = {...group.chain, charterHash:charter.charterHash,
                    charterProposalId:charterProposalId(charter.charterHash), charterIssueUri:target.issueUri};
                  saveGroups(); refreshGroupCard(group);
                  signedBroadcast({kind:"group-meta",groupId:group.id,chain:group.chain});
                  addMessage("", "Recorded a pending proposal reference; this is not a ratification verdict.", "system");
                }
              } catch (e) {
                if (inCharterRoom()) addMessage("", "V2 handoff blocked/unknown. Do not retry without status inspection: "
                  + statusCommand + "\n" + String(e), "system");
              } finally { charterV2InFlight.delete(key); }
            })();
            break;
          }
          if (op === "handoff") {
            sys("Legacy publication is disabled. Inspect the signed V2 preview and use handoff-v2 <64-hex-hash>.");
            break;
          }
          if (op === "status") {
            const h = parts[2] || refs.charterHash;
            if (!h || !/^[a-f0-9]{64}$/.test(h)) {
              sys("usage: /gov chain charter status <64-hex-hash>"); break;
            }
            const statusOrigin = activeRoom;
            const statusAnchor = dyncapState?.anchor;
            const canShowStatus = () => activeRoom === statusOrigin && dyncapState?.anchor === statusAnchor;
            // Synced room rows may contain merely claimed REV addresses. Bind
            // only the locally held dyncap and deploy keys here, and only for a
            // current admin. Historical or other wallet bindings stay unverified.
            const trustedMembers = statusAnchor && /^[a-f0-9]{64}$/.test(statusAnchor) && cfg.key &&
              isAdmin(g, meId, statusAnchor)
              ? [{ anchor: statusAnchor, revAddr: revAddressOf(cfg.key), role: "admin" as const }] : [];
            void (async () => {
              try {
                const v = await readStoredCharterStatus({
                  groupId: g.id, charterHash: h, fallbackNodeUrl: cfg.url, fallbackIssueUri: refs.issue,
                  ...(trustedMembers.length ? { projectLegacy: projectLegacySuccessCharterBody, trustedMembers } : {}),
                });
                if (!canShowStatus()) return;
                addMessage("", "READ-ONLY RhoGov charter status:\n" + JSON.stringify(v, null, 2)
                  + "\nA diagnostic at an observed block is not close-time evidence, finalized settlement or ratification.", "system");
              } catch (e) {
                if (canShowStatus()) addMessage("", "RhoGov status unavailable/mismatched: " + String(e), "system");
              }
            })();
            break;
          }
          sys("usage: /gov chain charter prepare <closed-issue-id> [--rule …] | handoff-v2 <hash> | status [64-hex-hash]");
          sys(CHARTER_V2_PREVIEW_USAGE + " | /gov chain charter export-v2 <64-hex-hash> | /gov chain charter handoff-v2 <64-hex-hash>");
          break;
        }

        if (verb === "install") {
          if (!isAdmin(g, meId, meAnchor)) { sys("only an admin installs the group's contracts"); whoIsAdmin(g, meId, meAnchor, sys); break; }
          if (!cfg.key) { sys("no key — /rholang key generate first"); break; }
          sys("installing Inbox, Group and Issue — three deploys, one each…");
          sys("  each uri is minted by the registry, so it comes back as that deploy's answer");
          void (async () => {
            const jobs: [keyof ChainRefs, string][] = [
              ["inbox", rgov.installInboxProgram()],
              ["group", rgov.installGroupProgram()],
              ["issue", rgov.installIssueProgram()],
            ];
            const found: ChainRefs = {};
            for (const [which, program] of jobs) {
              const r = await deployTerm(cfg, program);
              if (!r.ok || !r.sig) { addMessage("", `✗ ${which}: ${r.message}`, "system"); return; }
              const answer = await deployAnswer(cfg, r.sig);
              const uri = (answer ?? []).join(" ").match(/rho:id:[a-z0-9]+/)?.[0];
              if (!uri) { addMessage("", `✗ ${which}: deployed, but no uri came back`, "system"); return; }
              found[which] = uri;
              addMessage("", `✓ ${which} at ${uri}`, "system");
            }
            const gg = groupStore.get(g.id); if (!gg) return;
            gg.chain = { ...gg.chain, ...found };
            saveGroups(); refreshGroupCard(gg);
            signedBroadcast({ kind: "group-meta", groupId: gg.id, chain: gg.chain });
            addMessage("", `📇 ${gg.name}'s governance is on chain — members: /gov chain push`, "system");
          })();
          break;
        }

        if (verb === "push") {
          // What a push can and cannot do is the design showing through, not a
          // limitation: `delegate`, `rate` and `censure` are SELF verbs, so an
          // admin cannot push a member's rows and a member does not need one to
          // push their own. Everybody pushes themselves; an admin additionally
          // creates the group, because somebody has to.
          if (!refs.group) { sys("no group contract — an admin: /gov chain install"); break; }
          if (!cfg.key) { sys("no key — /rholang key generate first"); break; }
          if (!isMember(g, meId, meAnchor)) { sys("only members push"); break; }
          const mine = memberKeyFor(g, meId, meAnchor);
          if (mine && g.members[mine].revAddr !== myAddr && myAddr) {
            g.members[mine].revAddr = myAddr; saveGroups();
            signedBroadcast({ kind: "gov-chain", groupId: g.id, member: meId, revAddr: myAddr });
            sys(`published your chain address to the group: ${myAddr}`);
          }
          const addrOf = (pid: string): string | undefined => {
            const k = memberKeyFor(g, pid); return k ? g.members[k].revAddr : undefined;
          };
          void (async () => {
            const steps: [string, string][] = [];
            if (isAdmin(g, meId, meAnchor)) steps.push(["create the group", rgov.createGroupProgram(refs.group!, g.id, g.name, "open")]);
            steps.push(["join", rgov.joinGroupProgram(refs.group!, g.id, memberLabel(g, meId, meAnchor))]);
            const del = g.delegations[mine ?? meId];
            if (del) {
              const to = addrOf(del.delegate);
              if (to) steps.push([`delegate to ${peerLabel(del.delegate)}`, rgov.delegateProgram(refs.group!, g.id, to, null)]);
              else addMessage("", `  skipping your delegation — ${peerLabel(del.delegate)} has not published a chain address`, "system");
            }
            for (const [ratee, lvl] of Object.entries(g.trustRatings?.[mine ?? meId] ?? {})) {
              const to = addrOf(ratee);
              if (to) steps.push([`rate ${peerLabel(ratee)} ${lvl}`, rgov.rateProgram(refs.group!, g.id, to, lvl)]);
              else addMessage("", `  skipping your rating of ${peerLabel(ratee)} — no chain address published`, "system");
            }
            for (const target of Object.keys(g.censures?.[mine ?? meId] ?? {})) {
              const to = addrOf(target);
              if (to) steps.push([`censure ${peerLabel(target)}`, rgov.censureProgram(refs.group!, g.id, to)]);
            }
            // Issues and ballots, if the group has an Issue contract. An issue is
            // opened by whoever opened it in the room, and a ballot is cast by
            // whoever cast it — the same self-only rule as everything above, and
            // for the same reason: `open` records `by` from the derived address
            // and `cast` keys the ballot by it, so neither can be done on
            // somebody else's behalf however much an admin might want to.
            if (refs.issue) {
              const roll = Object.values(g.members).map((m) => m.revAddr).filter((a): a is string => !!a);
              for (const iss of g.issues) {
                const poll = iss.pollId ? pollStore.get(iss.pollId) : undefined;
                const opts = poll ? poll.options.map((o) => o.id) : [];
                // A public chain is open to everyone, so a question the group
                // kept less than fully open stays off it (#484 step 8).
                if (!chainPublishable(iss.openness)) {
                  addMessage("", `  skipping “${iss.title}” — it was asked while ${g.name} was not fully open, and a chain is public`, "system");
                  continue;
                }
                if (iss.by === (mine ?? meId)) {
                  steps.push([`open issue “${iss.title}”`,
                    rgov.openIssueProgram(refs.issue!, iss.id, g.id, iss.title,
                      poll?.method === "ranked" ? "ranked" : "approval", opts, roll)]);
                  // `open` is idempotent, so on a re-push it reports "already"
                  // and the roll it recorded the first time stands. Members
                  // publish their chain addresses at their own pace, so that
                  // roll is whoever happened to have one at the moment the
                  // issue was first pushed — and anyone later could never cast.
                  // Refreshing it is the opener's job and nobody else's.
                  if (iss.status !== "closed") {
                    steps.push([`refresh the roll for “${iss.title}” (${roll.length})`,
                      rgov.setRollProgram(refs.issue!, iss.id, roll)]);
                  }
                }
                const myBallot = poll?.ballots?.[mine ?? meId];
                if (myBallot?.length) {
                  steps.push([`ballot on “${iss.title}”`, rgov.castProgram(refs.issue!, iss.id, myBallot)]);
                }
              }
            }
            addMessage("", `pushing ${steps.length} row${steps.length === 1 ? "" : "s"}, one deploy each…`, "system");
            for (const [what, program] of steps) {
              const r = await deployTerm(cfg, program);
              if (!r.ok || !r.sig) { addMessage("", `✗ ${what}: ${r.message}`, "system"); return; }
              const answer = await deployAnswer(cfg, r.sig);
              addMessage("", `  ${what}: ${(answer ?? ["(no answer)"]).join(" ")}`, "system");
            }
            addMessage("", "✓ pushed — /gov chain pull to read it back", "system");
          })();
          break;
        }

        if (verb === "check") {
          // #484 step 6: check how a decision on chain was reached. One read-only
          // query has the node's own natives recount the ballots stored on chain;
          // we compare their winner with the opener's claim there and with the
          // room's closed poll. Nothing is counted here, and nothing is written.
          if (!refs.group || !refs.issue) { sys("no group or issue contract recorded — an admin: /gov chain install"); break; }
          const want = parts.slice(1).join(" ").trim().toLowerCase();
          const candidates = g.issues.filter((i) => i.pollId).sort((a, b) => b.at - a.at);
          const iss = want
            ? candidates.find((i) => i.id.toLowerCase().startsWith(want) || i.title.toLowerCase().includes(want))
            : candidates.find((i) => pollStore.get(i.pollId!)?.status === "closed") ?? candidates[0];
          if (!iss) { sys(want ? `no issue matching “${want}” in ${g.name}` : `${g.name} has no voted issues to check`); break; }
          const poll = pollStore.get(iss.pollId!);
          const rule = voteWeightRule(g).rule;
          sys(`checking “${iss.title}” on chain — the node's natives recount its ballots…`);
          void (async () => {
            const say = (l: string) => addMessage("", l, "system");
            const nameOf = new Map<string, string>();
            for (const m of Object.values(g.members)) if (m.revAddr) nameOf.set(m.revAddr, m.label || m.peerId.slice(0, 8));
            const who = (a: string) => nameOf.get(a) ?? `${a.slice(0, 8)}…${a.slice(-4)}`;
            const opt = (id: string | null) => id === null ? "no winner" : `“${poll?.options.find((o) => o.id === id)?.text ?? id}”`;
            let r;
            try { r = readRecount(firstValue((await evalTerm(cfg, recountProgram(refs.group!, refs.issue!, g.id, iss.id, rule))).values)); }
            catch (e) { say(`✗ couldn't read the chain: ${(e as Error).message}`); return; }
            if (!r) { say("✗ the chain gave no recount — is this issue pushed? (/gov chain push)"); return; }
            const closed = poll && poll.status === "closed" && poll.result;
            const v = compareRecount(r, closed ? { winners: poll!.result!.winners, ballots: poll!.result!.totalBallots } : null);
            say(`  recount on chain: ${opt(r.winner)} · ${v.chainBallots} ballot${v.chainBallots === 1 ? "" : "s"} · ${rule === "trust" ? "weighted by trust" : "one member, one vote"} (that rule is the room's; the chain doesn't record it)`);
            const ws = Object.entries(r.weights).filter(([, n]) => n > 0).map(([a, n]) => `${who(a)} ${n}`).join(", ");
            if (ws) say(`  weights: ${ws}`);
            const claimers = Object.keys(r.claims);
            say(v.claim === "none" ? "  opener's claim on chain: none recorded"
              : v.claim === "agrees" ? `  opener's claim on chain: ${opt(r.winner)} — agrees with the recount`
              : `  ⚠ opener's claim on chain: ${claimers.map((a) => `${who(a)} said ${opt(r.claims[a])}`).join("; ")} — the recount says ${opt(r.winner)}`);
            say(v.room === "none" ? "  the room's poll isn't closed, so there is no room result to compare"
              : v.room === "agrees" ? `  the room's result: ${opt(r.winner)} — agrees`
              : v.room === "tie" ? `  the room's result: a tie; the natives break it as ${opt(r.winner)}`
              : `  ⚠ the room's result: ${poll!.result!.winners.map((w) => opt(w)).join(", ") || "no winner"} — differs from the recount${v.roomBallots !== null && v.roomBallots !== v.chainBallots ? ` (room ${v.roomBallots} ballots, chain ${v.chainBallots}: not everyone has pushed — /gov chain push)` : ""}`);
            say("  (anyone can run this; it reads the chain and writes nothing)");
          })();
          break;
        }

        if (verb === "pull") {
          // Read-only, and it REPORTS rather than merges: the chain is one
          // record of what the group decided, not an authority over the room's
          // own state, and silently overwriting a live group with it would make
          // a stale contract the last word.
          if (!refs.group) { sys("no group contract recorded"); break; }
          sys(`reading ${g.name} from ${refs.group}…`);
          void (async () => {
            const say = (l: string) => addMessage("", l, "system");
            // The chain keys every row by REV address, because a derived address
            // is the only identity a contract can be sure of. A room knows
            // people by name, so translate on the way out: a report nobody can
            // read is a report nobody will check, which defeats the point of
            // pull reporting rather than merging. Anyone whose address the room
            // has not learned stays an address, shortened — never guessed at.
            const known = new Map<string, string>();
            for (const m of Object.values(g.members)) {
              if (m.revAddr) known.set(m.revAddr, m.label || m.peerId.slice(0, 8));
            }
            let sawUnknown = false;
            const humanise = (t: string) =>
              t.replace(/1111[1-9A-HJ-NP-Za-km-z]{20,60}/g, (addr) => {
                const label = known.get(addr);
                if (label) return label;
                sawUnknown = true;
                return `${addr.slice(0, 8)}…${addr.slice(-4)}`;
              });
            const one = async (label: string, program: string) => {
              const r = await evalTerm(cfg, program);
              say(`  ${label.padEnd(14)} ${r.values.length ? humanise(r.values.join(" | ")) : "—"}`);
              return r;
            };
            await one("members", rgov.readProgram(refs.group!, "membersOf", [JSON.stringify(g.id)]));
            await one("admins", rgov.adminsOfProgram(refs.group!, g.id));
            await one("delegations", rgov.delegationsOfProgram(refs.group!, g.id, null));
            await one("ratings", rgov.ratingsOfProgram(refs.group!, g.id));
            await one("censures", rgov.censuresOfProgram(refs.group!, g.id));
            if (refs.issue) {
              await one("issues", rgov.issuesOfProgram(refs.issue, g.id));
              // The ballots are the authoritative state on chain; a result is
              // only ever a claim about them (see RGov_Core.md). Show a few
              // rather than every one, so a long-lived group still prints.
              for (const iss of g.issues.slice(0, 5)) {
                await one(iss.id.slice(0, 12), rgov.ballotsOfProgram(refs.issue!, iss.id));
                // The roll stays editable until close, so say when it was
                // changed after voting began rather than leave it to a reader
                // to diff votersOf against what it was (#244).
                const log = await evalTerm(cfg, rgov.readProgram(refs.issue!, "rollLogOf", [JSON.stringify(iss.id)]));
                const before = [...log.values.join(" ").matchAll(/"ballotsBefore": (\d+)/g)].map((m) => Number(m[1]));
                const late = before.filter((n) => n > 0).length;
                if (late) say(`  ⚠ ${iss.id.slice(0, 12)} voter list updated ${late} time${late === 1 ? "" : "s"} after voting began (${Math.max(...before)} ballots in)`);
              }
            }
            say("  (a report, not a merge — the room's own state is untouched)");
            if (sawUnknown) {
              say("  names shown for members this room knows; a shortened address is somebody it does not —");
              say("  they appear once they run /gov chain push, which is what publishes the mapping");
            }
          })();
          break;
        }

        // The inbox is the one part of this that is not a mirror of room state.
        // A room message is already replicated among the peers who were there;
        // an on-chain locker is for what must reach somebody who was NOT —
        // and, because a message body may be a capability, for handing over
        // authority rather than text. Hence send/receive rather than /gov say.
        if (verb === "send" || verb === "inbox") {
          if (!refs.inbox) { sys("no inbox contract — an admin: /gov chain install"); break; }
          if (!cfg.key) { sys("no key — /rholang key generate first"); break; }
          if (verb === "inbox") {
            sys("opening your locker if needed, then receiving…");
            void (async () => {
              const seq: [string, string][] = [
                ["locker", rgov.newLockerProgram(refs.inbox!, "inbox", "open")],
                ["receive", rgov.receiveProgram(refs.inbox!, "inbox")],
              ];
              for (const [what, program] of seq) {
                const r = await deployTerm(cfg, program);
                if (!r.ok || !r.sig) { addMessage("", `✗ ${what}: ${r.message}`, "system"); return; }
                const answer = await deployAnswer(cfg, r.sig);
                addMessage("", `  ${what}: ${(answer ?? ["(no answer)"]).join(" ")}`, "system");
              }
              // `receive` CONSUMES. That is the point — a capability read twice
              // by two readers who each think they hold it is the bug an inbox
              // of capabilities must not have — but it means the lines above are
              // the only copy, so say so rather than let it surprise anyone.
              addMessage("", "  (receive consumes — what printed above is no longer in the locker)", "system");
            })();
            break;
          }
          const who = parts[1] ?? "";
          const text = parts.slice(2).join(" ");
          if (!who || !text) { sys("usage: /gov chain send <peer> <message>"); break; }
          const pid = findPeerByName(who) ?? who;
          const k = memberKeyFor(g, pid, meAnchor);
          const to = k ? g.members[k].revAddr : undefined;
          if (!to) { sys(`no chain address for ${who} — they run /gov chain push first`); break; }
          void (async () => {
            const msg = `{"type": "msg", "body": ${JSON.stringify(text)}}`;
            const r = await deployTerm(cfg, rgov.sendProgram(refs.inbox!, to, "inbox", msg));
            if (!r.ok || !r.sig) { addMessage("", `✗ ${r.message}`, "system"); return; }
            const answer = await deployAnswer(cfg, r.sig);
            addMessage("", `  ${(answer ?? ["(no answer)"]).join(" ")}`, "system");
          })();
          break;
        }

        sys("usage: /gov chain · install · push · pull · inbox · send <peer> <msg> · inbox|group|issue <uri> · charter prepare|handoff-v2|status");
        break;
      }
      if (gsub === "say") {
        if (!isMember(g, meId, meAnchor)) { sys("only members can post to the group"); break; }
        if (!grest) { sys("usage: /gov say <message>"); break; }
        signedBroadcast({ kind: "group-msg", groupId: g.id, text: grest });
        addMessage("", `🏛 ${g.name}: ${grest}`, "self");
        break;
      }
      sys("usage: /gov new <name> · show <name> · member add|remove <peer> · issue <title> · delegate <peer> [on <issue>] · undelegate [on <issue>] · vote <issue> | opts [ranked] · treasury declare|grant <m> <n>|balance · kudos <m> <n>|balance · say <msg> · chain · claim · status · list");
      break;
    }

    case "macro":
    case "macros": {
      // The verbs that manage definitions are built in, so they keep the `/`.
      // `+` is reserved for what a person wrote: a leading `/` is something the
      // app ships, a leading `+` is something somebody in this room defined.
      const sub = (parts[1] || "").toLowerCase();
      const rest = arg.slice(parts[1] ? arg.indexOf(parts[1]) + parts[1].length : 0).replace(/^[^\S\n]+/, "");

      if (sub === "define" || sub === "def") {
        if (!rest.trim()) {
          sys("usage: /macro define name body   —  or   /macro define name(arg, …) body");
          sys("  the body is the rest of the line, or the lines below (Shift+Enter for a new line):");
          sys("    /macro define greet(who) Hi $who, welcome!");
          sys("    /macro define standup(topic)  // opens a standup poll");
          sys("    /poll new $topic | yes, no, later");
          sys("  a body of slash/`+` commands → a +name command; rholang → a $name(…) fragment; plain text → $name substitutes it");
          sys("  /macro edit name(x)  — write the body in the editor instead");
          break;
        }
        // Signature but no body. `name(x)` on its own is ambiguous — a
        // forgotten body, or "open the editor to write it". Say both, and
        // catch the common slip where the parens were meant to *be* the body.
        try {
          parseDefinition(rest);
        } catch (e) {
          if (/no body/.test((e as Error)?.message ?? "")) {
            const pm = /^\s*[$+]?([A-Za-z][\w-]*)\s*\(([^)]*)\)\s*$/.exec(rest);
            if (pm && pm[2].trim() && !/[,=]/.test(pm[2])) {
              sys(`· ${pm[1]}: "(${pm[2].trim()})" reads as a parameter list, not a body.`);
              sys(`  did you mean:  /macro define ${pm[1]} ${pm[2].trim()}   (body = ${pm[2].trim()})`);
              sys(`  or, to give ${pm[1]} a parameter and write the body in the editor:  /macro edit ${rest.trim()}`);
              break;
            }
            sys(`· that is a signature with no body. Put the body after it, or on the next line — or /macro edit ${rest.trim()} to write it in the editor.`);
            break;
          }
        }
        defineMacro(rest, sys);
        break;
      }

      if (sub === "edit") {
        // Open the rholang editor to write (or rewrite) a macro body. The
        // editor registers a `define …` buffer on Ctrl+Enter.
        const spec = parts.slice(2).join(" ").trim();
        if (!spec) { sys("usage: /macro edit <name>[(args)]   — opens the editor to write the body"); break; }
        const existing = macroStore.get(spec.toLowerCase().replace(/^[$+]/, "").replace(/\(.*$/, ""));
        editRholang("eval", existing ? `define ${formatDefinition(existing)}` : `define ${spec}\n`);
        break;
      }

      if (sub === "show") {
        const def = macroStore.get((parts[2] || "").toLowerCase().replace(/^[$+]/, ""));
        if (!def) { sys("usage: /macro show <name>"); break; }
        sys(`${formatDefinition(def)}`);
        sys(`  (${def.kind}, by ${def.authorLabel})`);
        break;
      }

      if (sub === "find") {
        let found: MacroDef[];
        try { found = findMacros(macroStore.values(), parts.slice(2).join(" ")); }
        catch (e) { sys(`· ${e instanceof MacroError ? e.message : String(e)}`); break; }
        if (!found.length) { sys("nothing matches"); break; }
        for (const d of found) sys(`  ${macroCallForm(d)}${d.doc ? `  — ${d.doc}` : ""}`);
        break;
      }

      if (sub === "echo" || sub === "show") {
        // Evidence, not explanation: what the expansion actually produced,
        // before anything runs and before anything is signed.
        const def = macroStore.get((parts[2] || "").toLowerCase().replace(/^[$+]/, ""));
        if (!def) { sys("usage: /macro echo <name> [args…]"); break; }
        const args = parseInvocation(`+${def.name} ${parts.slice(3).join(" ")}`).args;
        try {
          if (def.kind === "command") {
            const x = expandCommand(def, args, macroLookup);
            for (const err of x.errors) sys(`✗ line ${err.line}: ${err.message}`);
            for (const c of x.commands) sys(`  ${c}`);
          } else {
            const x = expandCallSites(`$${def.name}(${args.join(", ")})`, macroLookup);
            for (const err of x.errors) sys(`✗ line ${err.line}: ${err.message}`);
            sys(x.source);
          }
        } catch (e) { sys(`· ${e instanceof MacroError ? e.message : String(e)}`); }
        break;
      }

      if (sub === "remove" || sub === "forget" || sub === "rm") {
        const name = (parts[2] || "").toLowerCase().replace(/^[$+]/, "");
        if (!name) { sys("usage: /macro remove <name>"); break; }
        forgetMacro(name);
        break;
      }

      if (sub === "help") {
        for (const l of CMD_HELP["macro"] ?? []) sys("  " + l);
        break;
      }

      // Bare /macro, or /macro list.
      if (macroStore.size === 0) {
        sys("no macros yet");
        sys("  /macro define name(arg) <body>  — write one; kept in this browser, shared with every room you join");
        sys("  /macro edit name(arg)           — …or write the body in the editor");
        sys("  /macro help                     — the whole verb list");
        break;
      }
      sys(`your macros (${macroStore.size}) — kept in this browser, contributed to every room:`);
      for (const d of [...macroStore.values()].sort((a, b) => a.name.localeCompare(b.name))) {
        const tag = d.kind === "command" ? "" : d.kind === "text" ? "  [text]" : "  [rholang]";
        sys(`  ${macroCallForm(d)}${tag}${d.doc ? `  — ${d.doc}` : ""}  (by ${d.authorLabel})`);
      }
      break;
    }

    case "remove":
    case "retract":
    case "rm":
    case "forget": {
      const sub = (parts[1] || "").toLowerCase();
      const rest = parts.slice(2).join(" ").trim();
      if (sub === "list") {
        if (retracted.size === 0) { sys("no retracted items in this room"); break; }
        sys(`retracted (${retracted.size}):`);
        for (const k of retracted) sys(`  ${k}`);
        break;
      }
      if (sub === "poll") {
        const poll = (rest && pollStore.get(rest)) || findPoll(rest || undefined);
        if (!poll) { sys("no poll found  (usage: /forget poll <id>; see the Polls list)"); break; }
        forgetPoll(poll);
        break;
      }
      if (sub === "lemma") {
        const name = parseLemmaNameArg(rest);
        if (!name) { sys("usage: /forget lemma <name>  (multi-word: /forget lemma [all men are mortal])"); break; }
        forgetLemma(name);
        break;
      }
      if (sub === "note") {
        if (!rest) { sys("usage: /forget note <token | currency denomination>"); break; }
        let token = rest;
        if (!noteStore.has(token)) {
          const np = rest.split(/\s+/);
          const cur = np[0]; const den = parseInt(np[1] ?? "", 10);
          const found = [...noteStore.values()].find(n => n.currency === cur && (isNaN(den) || n.denomination === den));
          if (found) token = found.token;
        }
        if (!noteStore.has(token)) { sys(`no held note matches '${rest}'`); break; }
        forgetNote(token);
        break;
      }
      if (sub === "group") {
        const g = findGroup(rest);
        if (!g) { sys("usage: /forget group <name>  (see Governance list)"); break; }
        forgetGroup(g);
        break;
      }
      if (sub === "macro" || sub === "command") {
        const name = rest.toLowerCase().replace(/^[$+]/, "");
        if (!name) { sys("usage: /forget macro <name>  (see the Commands list)"); break; }
        forgetMacro(name);
        break;
      }
      sys("usage: /forget <poll <id> | lemma <name> | note <token|currency denom> | group <name> | macro <name> | list>");
      sys("  aliases: /remove, /retract, /rm  (e.g. /remove lemma <name>; or click the ✕ next to it)");
      sys("  poll/lemma/group: creator/author retracts for everyone; otherwise hides for you. note: deletes (destroys value).");
      break;
    }

    case "lemma": {
      if (!arg) {
        if (lemmaStore.size === 0) {
          sys("no lemmas registered yet");
          sys("  usage: /lemma <statement> [| <twists>]   (mark the handle: /lemma All men are @mortal)");
        } else {
          sys(`lemmas (${lemmaStore.size}):`);
          for (const [name, entry] of lemmaStore) {
            sys(`  ${lemmaRefStr(name)}  =  ${entry.twists}${entry.text ? `  “${entry.text}”` : ""}${entry.cap ? `  [cap: ${entry.cap}]` : ""}  (by ${entry.who})`);
          }
        }
        break;
      }
      // /lemma <statement> [| <twists>] — the statement may mark one word as the
      // @handle (/lemma All men are @mortal), be a bare multi-word name, or use
      // the legacy [brackets] / `<word> <twists>` forms. See lemma-parse.ts.
      const decl = parseLemmaDecl(arg);
      if ("error" in decl) {
        sys(decl.error);
        sys("  e.g.  /lemma All men are @mortal   ·   /lemma @concl Socrates is mortal | @mortal @man");
        break;
      }
      const { name: lemmaName, twistsArg: lemmaTwistsArg, text: lemmaText } = decl;
      const isAutoAlloc = !lemmaTwistsArg;
      let resolvedTwistsStr: string;
      if (isAutoAlloc) {
        resolvedTwistsStr = twistsToSymbolic(allocateTwists(lemmaName));
      } else if (lemmaTwistsArg.includes("@")) {
        const result = expandLemmaRefs(lemmaTwistsArg);
        if (!result) {
          sys(`unknown lemma reference: ${firstUnknownRef(lemmaTwistsArg) ?? "@?"}`);
          break;
        }
        resolvedTwistsStr = result.expanded;
      } else {
        resolvedTwistsStr = lemmaTwistsArg;
      }
      const checkTw = resolveLemmaToBytes(resolvedTwistsStr);
      if (!checkTw || checkTw.length === 0) {
        sys(`cannot parse twists: '${resolvedTwistsStr}'`);
        sys("  valid: symbolic (^v<>/\\\\+-), hex digits 0-7, or cap:label:hex");
        break;
      }
      // Lemmas are content-addressed by name. Once @name is declared, it
      // binds to that value for the room's lifetime. Re-declaration with
      // different content would silently corrupt the shared vocabulary.
      const existing = lemmaStore.get(lemmaName);
      if (existing && existing.twists !== resolvedTwistsStr) {
        sys(`${lemmaRefStr(lemmaName)} already declared with different twists (${existing.twists})`);
        sys("  · refusing re-declaration; choose a new name");
        break;
      }
      if (existing && existing.twists === resolvedTwistsStr) {
        sys(`${lemmaRefStr(lemmaName)} already declared (no change)`);
        break;
      }
      const { pos: lPos, neg: lNeg, balanced: lBal } = twistStats(checkTw);
      const lemWho = myName || (qpeer ? shortId(qpeer.peerId) : "local");
      const lemCap = lBal ? lemmaToCapToken(lemmaName, checkTw) : undefined;
      // Keep `text` only when the name is a handle within a longer claim.
      const lemText = lemmaText && canonLemma(lemmaText) !== lemmaName ? canonLemma(lemmaText) : undefined;
      lemmaStore.set(lemmaName, { twists: resolvedTwistsStr, who: lemWho, cap: lemCap, text: lemText });
      sys(`lemma registered: ${lemmaRefStr(lemmaName)}  =  ${resolvedTwistsStr}${isAutoAlloc ? "  (auto-allocated)" : ""}`);
      if (lemText) sys(`  “${lemText}”`);
      sys(`  twists: ${checkTw.length}  (${lPos}+/${lNeg}-)  ZFA: ${lBal ? "✓" : "✗"}`);
      if (lemCap) sys(`  cap: ${lemCap}  (share with /zfa to verify)`);
      signedBroadcast({ kind: "lemma", name: lemmaName, twists: resolvedTwistsStr, cap: lemCap, who: lemWho, text: lemText });
      saveLemmas();
      renderLemmas();
      commandOptions.recordId?.(lemmaRefStr(lemmaName));
      break;
    }

    case "decide":
    case "decision": {
      if (!arg) { sys("usage: /decide <what the room decided>"); break; }
      recordDecision(arg, undefined, sys);
      break;
    }

    case "zfa": {
      const token = arg.trim();
      if (!token) { sys("usage: /zfa <capability-token>"); break; }
      const valid = validateCapability(token);
      const tw = tokenTwists(token);
      sys(`token: ${token}`);
      if (tw) {
        const { pos, neg, gap } = twistStats(tw);
        sys(`  valid: ${valid ? "✓" : "✗"}  spectral gap: ${gap}`);
        sys(`  twists: ${tw.length}  (${pos} positive, ${neg} negative)`);
      } else {
        sys(`  not a capability token (expected cap:label:hex)`);
      }
      break;
    }

    case "braket": {
      if (!arg) {
        sys("usage: /braket <state> [state ...]");
        sys("  states: 0  1  +  -  i  -i  (space-separated = superposition)");
        sys("  examples: /braket 0   /braket + -   /braket -i");
        break;
      }
      const rawToks = arg.trim().split(/\s+/);
      const parsed: string[] = [];
      for (let k = 0; k < rawToks.length; k++) {
        if (rawToks[k] === "-" && k + 1 < rawToks.length && rawToks[k + 1] === "i") {
          parsed.push("-i"); k++;
        } else {
          parsed.push(rawToks[k]);
        }
      }
      const unknown = parsed.find(s => !(s in STATE_FORMS));
      if (unknown) { sys(`unknown state: '${unknown}'  (valid: 0 1 + - i -i)`); break; }
      let mat = formToMatrix(STATE_FORMS[parsed[0]]);
      for (let k = 1; k < parsed.length; k++) mat = addM(mat, formToMatrix(STATE_FORMS[parsed[k]]));
      const ketLabel = parsed.map(s => STATE_KET[s]).join(" + ");
      const braLabel = parsed.map(s => STATE_BRA[s]).join(" + ");
      const procLabel = parsed.length > 1
        ? `parallel(${parsed.map(s => `action(Form_${s})`).join(", ")})`
        : `action(Form_${parsed[0]})`;
      sys(`ket: ${ketLabel}`);
      sys(`  RhoProcess: ${procLabel}`);
      sys("  eval = Form.toMatrix:");
      for (const line of fmtMatrix(mat)) sys(line);
      sys(`bra: ${braLabel}  (eval = ket†  =  ket  [Hermitian: Form.toMatrix_adjoint ✓])`);
      sys("  ZFA: action [+,−]  lift [−,+]  both balanced: ✓");
      sys("  bra_ket_always_balanced: ✓ (BraKetRhoQuCalc.lean)");
      break;
    }

    case "qucalc": {
      let qtwists: Uint8Array | null = null;
      let srcLabel = "";
      let components: Array<{ label: string | null; twists: string }> | null = null;
      if (!arg) {
        const id = qpeer?.peerId ?? null;
        if (!id) { sys("not connected (no peer ID); or pass twists as argument"); break; }
        qtwists = tokenTwists(id);
        srcLabel = `peer: ${id}`;
      } else if (arg.trim().includes("@")) {
        const result = expandLemmaRefs(arg.trim());
        if (!result) {
          const badName = firstUnknownRef(arg.trim());
          sys(`unknown lemma: ${badName ?? "@?"}  (type /lemma to list)`);
          break;
        }
        qtwists = parseSymbolicTwists(result.expanded);
        components = result.components;
        srcLabel = `composed: ${arg.trim()}`;
      } else if (arg.trim().startsWith("cap:")) {
        qtwists = tokenTwists(arg.trim());
        srcLabel = `token: ${arg.trim()}`;
      } else {
        qtwists = parseSymbolicTwists(arg.trim());
        srcLabel = `input: ${arg.trim()}`;
      }
      if (!qtwists || qtwists.length === 0) {
        sys("usage: /qucalc [twists]");
        sys("  twists: symbolic (^v<>/\\+-) or hex digits 0-7 or cap:label:hex");
        sys("  examples: /qucalc +-+-+-+-   /qucalc ^v^v   /qucalc cap:peer:…");
        sys("  @name:   /qucalc @major @minor   (use named lemmas, see /lemma)");
        sys("  (no arg: show your peer as a RhoQuCalc process)");
        break;
      }
      const { pos, neg, gap, balanced } = twistStats(qtwists);
      const symbolic = twistsToSymbolic(qtwists);
      sys("RhoQuCalc process:");
      sys(`  ${srcLabel}`);
      if (components && components.filter(c => c.label !== null).length > 1) {
        sys("  deduction composition:");
        for (const c of components) {
          const tw = parseSymbolicTwists(c.twists);
          if (!tw) continue;
          const s = twistStats(tw);
          const lbl = c.label ? lemmaRefStr(c.label) : `(${c.twists})`;
          sys(`    ${lbl}  →  ${c.twists}  (${s.pos}+/${s.neg}-)  ZFA: ${s.balanced ? "✓" : "✗"}`);
        }
        sys(`  composed: ${symbolic}  (${qtwists.length} total)`);
      } else {
        sys(`  twists: ${symbolic}  (${qtwists.length} total)`);
      }
      sys(`  action (pos): count=${pos}   lift (neg): count=${neg}`);
      sys(`  spectral gap: ${gap}  ZFA-balanced: ${balanced ? "✓" : "✗"}`);
      if (balanced) {
        const freqN = zfaFreqLevel(qtwists);
        if (freqN !== null) {
          const mult = zfaMultiplicity(freqN);
          sys(`  frequency level: ${freqN}  C(${qtwists.length},${freqN}) = ${mult.toLocaleString()} arrangements`);
          sys(`  relative frequency: ${freqN === 1 ? "fundamental (highest)" : `×1/2^${freqN-1} of fundamental`}`);
        }
        sys("  process: parallel(action(Form), lift(Form))  → ZFA stable");
        sys("  achieves_ZFA: ✓  stable under full_zeno_prune");
        sys("  rho_process_always_zfa: ✓ (Lean-verified)");
      } else {
        sys("  process: UNBALANCED  → pruned by full_zeno_prune");
        sys(`  achieves_ZFA: ✗  gap=${gap}  (not a physical process)`);
      }
      break;
    }

    case "qlf-action": {
      // Propose a QuCalc history string to the room; the local kernel evaluates
      // it (the eval is broadcast as a `qlf` envelope). The collaborative-study
      // surface over the ZFA kernel (CollaborativeLearningCaseStudy.md).
      const src = arg.trim();
      if (!src) {
        sys("usage: /qlf-action <twists>   (symbolic ^v<>/\\+- or hex 0-7)");
        sys("  proposes a history string for the room to verify; e.g. /qlf-action ^v<>/\\+-");
        break;
      }
      const tw = parseSymbolicTwists(src);
      if (!tw || tw.length === 0) { sys(`not a twist string: ${src}`); break; }
      const sym = twistsToSymbolic(tw);
      const cb = (() => { const s = twistStats(tw); return s.pos === s.neg; })();
      const pc = isPauliClosed(tw);
      if (qpeer) actionProposals.set(qpeer.peerId, { twists: tw, at: Date.now() });
      sys(`/qlf-action: ${sym}  (${tw.length} twists)  proposed by ${myName || "you"}`);
      sys(`  count-balanced: ${cb ? "✓" : "✗"}   pauli-closed: ${pc ? "✓" : "✗"}   ZFA: ${cb && pc ? "✓" : "✗"}`);
      sys("  RhoProcess: action(history)  → broadcast for /zfa-check (rho_process_always_zfa)");
      if (actionProposals.size >= 2) sys(`  ${actionProposals.size} proposals on the table — /coupling to see if they form one shared closure`);
      break;
    }

    case "zfa-check": {
      // Verify a history string locally against the kernel's two conjuncts
      // (is_zfa = is_count_balanced ∧ is_pauli_closed). Each peer runs its own.
      const src = arg.trim();
      if (!src) {
        sys("usage: /zfa-check <twists>   (verify ZFA closure locally)");
        sys("  is_zfa = is_count_balanced ∧ is_pauli_closed  (mirrors zfa-core-wasm)");
        break;
      }
      const tw = parseSymbolicTwists(src);
      if (!tw || tw.length === 0) { sys(`not a twist string: ${src}`); break; }
      const s = twistStats(tw);
      const cb = s.pos === s.neg;
      const pc = isPauliClosed(tw);
      sys(`/zfa-check: ${twistsToSymbolic(tw)}  verified by ${myName || "you"}`);
      sys(`  is_count_balanced: ${cb ? "✓" : "✗"}  (${s.pos} pos / ${s.neg} neg)`);
      sys(`  is_pauli_closed:   ${pc ? "✓" : "✗"}  (folds to {±I, ±iI})`);
      sys(`  is_zfa = ${cb} ∧ ${pc} = ${cb && pc ? "✓ closed" : "✗ not closed"}   gap=${s.gap}`);
      break;
    }

    case "coupling": {
      // Was this one shared closure, or several closures that happened side by
      // side? A room process is parallel(peer1, peer2, …) and is ZFA-balanced
      // by construction, so its balance distinguishes nothing. Cutting it into
      // one factor per contributor does: see crates/zfa-core/src/coupling.rs.
      // With no arguments the factors are the room's /qlf-action proposals — see
      // actionProposals for why peer tokens are the wrong cut.
      const src = arg.trim();
      let labels: string[] = [];
      let parts: Uint8Array[] = [];

      if (src) {
        const chunks = src.split(/[|\s]+/).filter(Boolean);
        if (chunks.length < 2) {
          sys("usage: /coupling [<twists> <twists> …]");
          sys("  with no arguments, classifies the room's /qlf-action proposals");
          sys("  e.g. /coupling ^ v      ·   /coupling +- ^v<>");
          break;
        }
        for (const c of chunks) {
          const tw = parseSymbolicTwists(c);
          if (!tw) { sys(`not a twist string: ${c}`); parts = []; break; }
          parts.push(tw);
          labels.push(twistsToSymbolic(tw));
        }
        if (parts.length === 0) break;
      } else {
        // Cut the room along what peers CONTRIBUTED, not along who they are.
        // A capability token is a random identity bearer minted against the
        // aggregate predicate; joining two of them is not a process, and the
        // verdict came back `open` for essentially every real room. A history
        // someone deliberately typed with /qlf-action is a contribution, so a
        // join of two peers' proposals closing means they built one closure
        // together — which is the question this command exists to ask.
        const entries = [...actionProposals.entries()]
          .filter(([id]) => id === qpeer?.peerId || peers.has(id))
          .sort((a, b) => a[1].at - b[1].at);
        for (const [id, p] of entries) {
          parts.push(p.twists);
          labels.push(id === qpeer?.peerId ? (myName || shortId(id)) + " (you)" : peerLabel(id));
        }
        if (parts.length < 2) {
          sys("/coupling: needs at least two /qlf-action proposals from peers in the room");
          sys("  each peer proposes a history (/qlf-action ^v), then /coupling asks whether");
          sys("  they formed one shared closure or several side by side");
          sys("  or pass histories directly: /coupling ^ v");
          break;
        }
      }

      const reading = classifyCoupling(parts);
      sys(`/coupling: parallel(${labels.join(", ")})`);
      parts.forEach((tw, i) => {
        const state = isPairwiseBalanced(tw) ? "closes alone"
                    : foldsToScalar(tw)      ? "folds to a scalar"
                    :                          "open";
        sys(`  ${labels[i]}  ${twistsToSymbolic(tw)}  — ${state}`);
      });
      sys(`  verdict: ${reading.verdict}`);
      switch (reading.verdict) {
        case "coupled":
          sys("    only the join closes — a shared closure (QLF's entanglement)");
          sys(`    census baseline: ${(COUPLED_BASELINE * 100).toFixed(1)}% of shared closures are coupled`);
          break;
        case "product":
          sys("    separable — each part folds to a scalar on its own");
          break;
        case "independent":
          sys("    each part closed alone — two closures, not one shared event");
          break;
        case "open":
          sys(`    the join is not a ZFA closure; signed action = (${signedAction(
                new Uint8Array(parts.flatMap(p => [...p]))).join(", ")})`);
          break;
      }
      break;
    }

    case "search": {
      // "What closes next" from a QuCalc position — the admissible next closures
      // (twist words you can append so the whole history is a ZFA closure),
      // shortest first. #119: computed in the browser (qucalc-enum.ts, ported
      // from quantum-logical-framework/qucalc_search.py, run in a Web Worker) —
      // no service, no endpoint. The search IS the experiment: it asks the
      // substrate which a-priori possibilities close from here, not a lookup.
      // Its result is broadcast to the room (the "meeting of minds" — peers'
      // positions co-read through one set of listeners), so /search is excluded
      // from the generic qlf rebroadcast and sends its own envelope when the
      // async enumeration completes.
      const rawArg = arg.trim();
      const tokens = rawArg ? rawArg.split(/\s+/) : [];
      const sub = (tokens[0] ?? "").toLowerCase();

      if (sub === "url" || sub === "info" || sub === "status") {
        sys("/search runs locally now — there is no endpoint to configure (qos#119)");
        sys("  the enumerator is packages/browser/src/qucalc-enum.ts, a port of");
        sys("  quantum-logical-framework/qucalc_search.py — the same algebra on every peer");
        break;
      }

      // Flags, then whatever is left is the seed position.
      let maxDepth: number | undefined;
      let limit: number | undefined;
      let mode: "possibilities" | "events" = "events";
      let full = false;
      let noSave = false;
      let saveCap: number | undefined;
      let badFlag = false;
      const seedTokens: string[] = [];
      for (let i = 0; i < tokens.length; i++) {
        const t = tokens[i];
        if (t === "--events") mode = "events";
        else if (t === "--possibilities" || t === "--poss") mode = "possibilities";
        else if (t === "--full") full = true;
        else if (t === "--no-save") noSave = true;
        else if (t === "--save-cap") saveCap = parseInt(tokens[++i] ?? "", 10);
        else if (t === "--depth" || t === "-d") maxDepth = parseInt(tokens[++i] ?? "", 10);
        else if (t === "--limit" || t === "-n") limit = parseInt(tokens[++i] ?? "", 10);
        else if (t.startsWith("--") || (t.startsWith("-") && t.length === 2 && !/[0-9]/.test(t[1]))) {
          sys(`unknown option: ${t}`); badFlag = true;
        } else seedTokens.push(t);
      }
      if (badFlag) break;
      if (maxDepth !== undefined && (!Number.isFinite(maxDepth) || maxDepth < 1)) { sys("--depth must be an integer ≥ 1"); break; }
      if (limit !== undefined && (!Number.isFinite(limit) || limit < 1)) { sys("--limit must be an integer ≥ 1"); break; }
      if (saveCap !== undefined && (!Number.isFinite(saveCap) || saveCap < 1)) { sys("--save-cap must be an integer ≥ 1"); break; }
      // Each discovered event becomes a room lemma, integer-named in discovery
      // order, so a re-run finds them already known. Only `events` (prefix-free
      // first-closures) are saved — a `possibilities` closure may just be a
      // prefix that already closed. Bounded so a deep search can't flood the
      // room's vocabulary; --no-save opts out, --save-cap raises the ceiling.
      const EVENT_LEMMA_CAP = Math.min(saveCap ?? 32, 256);
      const save = mode === "events" && !noSave;

      // Resolve the seed(s). An explicit position — symbolic twists, @lemma, or
      // a cap:token — or, with none given, the room's /qlf-action proposals as a
      // concurrent search (peers' positions, one set of listeners).
      const seeds: string[] = [];
      const seedLabels: string[] = [];
      const seedArg = seedTokens.join(" ").trim();
      if (seedArg) {
        if (seedArg.includes("@")) {
          const result = expandLemmaRefs(seedArg);
          if (!result) { sys(`unknown lemma: ${firstUnknownRef(seedArg) ?? "@?"}  (type /lemma to list)`); break; }
          const tw = parseSymbolicTwists(result.expanded);
          if (!tw) { sys(`not a twist string: ${seedArg}`); break; }
          seeds.push(twistsToSymbolic(tw)); seedLabels.push(seedArg);
        } else if (seedArg.startsWith("cap:")) {
          const tw = tokenTwists(seedArg);
          if (!tw) { sys(`not a capability token: ${seedArg}`); break; }
          seeds.push(twistsToSymbolic(tw)); seedLabels.push(seedArg.slice(0, 20) + "…");
        } else {
          const tw = parseSymbolicTwists(seedArg);
          if (!tw) { sys(`not a twist string: ${seedArg}  (symbolic ^v<>/\\+- or hex 0-7)`); break; }
          seeds.push(twistsToSymbolic(tw)); seedLabels.push(twistsToSymbolic(tw));
        }
      } else {
        const entries = [...actionProposals.entries()]
          .filter(([id]) => id === qpeer?.peerId || peers.has(id))
          .sort((a, b) => a[1].at - b[1].at);
        for (const [id, p] of entries) {
          seeds.push(twistsToSymbolic(p.twists));
          seedLabels.push(id === qpeer?.peerId ? (myName || shortId(id)) + " (you)" : peerLabel(id));
        }
        if (seeds.length === 0) {
          sys("/search: no position to search from");
          sys("  pass one:  /search ^v<>   ·   /search @lemma   ·   /search cap:…");
          sys("  or have peers propose histories with /qlf-action, then bare /search reads the room");
          break;
        }
      }

      // Drop the `head` listener when saving — the saved lemma names are the sample.
      const listeners = "phase,depth,capacity:2,capacity:3" + (full || save ? "" : ",head:20");
      const searchCtx = activeRoom;
      const out: string[] = [];
      const say = (t: string) => { inRoom(searchCtx, () => addMessage("", t, "system")); out.push(t); };
      const posDesc = seeds.length === 1
        ? seeds[0]
        : `${seeds.length} positions (${seedLabels.join(" , ")})`;
      sys(`/search ${mode} from ${posDesc} …`);

      void (async () => {
        try {
          const gen = qucalcSearch(seeds.length === 1 ? seeds[0] : seeds, {
            // Saving needs the events streamed; keep the run bounded so a deep
            // search can't stall on tens of thousands of lines.
            maxDepth,
            limit: limit ?? (save ? Math.max(EVENT_LEMMA_CAP * 6, 128) : null),
            mode, listeners,
          });
          say(`from ${posDesc} · ${mode}`);
          let shown = 0;
          const foundHistories: string[] = [];
          let step: IteratorResult<{ cont: string; history: string; depth: number; phase: string; qc?: string }, QucalcSearchDone>;
          while (!(step = await gen.next()).done) {
            const c = step.value;
            if (full && shown < 40) {
              say(`  ${c.cont.padEnd(8)} → ${c.history}  [${c.phase}]  d${c.depth}` + (c.qc ? `  <${c.qc}>` : ""));
              shown++;
            }
            if (save && foundHistories.length < EVENT_LEMMA_CAP * 4) foundHistories.push(c.history);
          }
          const done = step.value;
          say(`  ${done.found} closure${done.found === 1 ? "" : "s"} in ${done.elapsedS}s`
            + (done.truncated ? "  (hit limit — raise --limit for the rest)" : ""));

          // Turn the discovered events into room lemmas, integer-named in
          // discovery order. All state touches go through the captured room.
          if (save) {
            let firstName = "", lastName = "", saved = 0, dup = 0;
            const newEntries: Array<{ name: string; twists: string; who: string; cap?: string; event: boolean }> = [];
            inRoom(searchCtx, () => {
              const who = myName || (qpeer ? shortId(qpeer.peerId) : "local");
              const known = new Set([...lemmaStore.values()].map(e => e.twists));
              let n = nextEventNumber();
              for (const hist of foundHistories) {
                if (saved >= EVENT_LEMMA_CAP) break;
                if (known.has(hist)) { dup++; continue; }
                const tw = parseSymbolicTwists(hist);
                if (!tw || !achievesZfa(tw)) continue;   // enumerator gates on the stronger QLF predicate; be safe
                while (lemmaStore.has(String(n)) || isRetracted("lemma", String(n))) n++;
                const name = String(n);
                const cap = lemmaToCapToken(name, tw);
                lemmaStore.set(name, { twists: hist, who, cap, event: true });
                known.add(hist);
                newEntries.push({ name, twists: hist, who, cap, event: true });
                if (!firstName) firstName = name;
                lastName = name;
                saved++; n++;
              }
              if (newEntries.length) {
                saveLemmas();
                renderLemmas();
                for(const batch of syncBatches("sync-lemmas",newEntries,()=>console.warn("Oversized lemma retained locally")))signedBroadcast(batch);
              }
            });
            const overflow = foundHistories.length >= EVENT_LEMMA_CAP * 4 || (done.found > foundHistories.length && saved >= EVENT_LEMMA_CAP);
            if (saved > 0) {
              say(`  saved ${saved} new event${saved === 1 ? "" : "s"} as @${firstName}${saved > 1 ? `–@${lastName}` : ""}`
                + (dup ? `  (${dup} already known)` : "")
                + (overflow ? `  · more found — raise --save-cap or narrow --depth` : ""));
            } else {
              say(`  no new events to save${dup ? ` (${dup} already known)` : ""}`);
            }
          }
          const ph = done.listeners.phase as Record<string, number> | undefined;
          if (ph) {
            const parts = Object.entries(ph).filter(([, n]) => n > 0).map(([k, n]) => `${k}×${n}`);
            if (parts.length) say(`  phase: ${parts.join("  ")}`);
          }
          const dp = done.listeners.depth as Record<string, number> | undefined;
          if (dp && Object.keys(dp).length) {
            say(`  by depth: ${Object.entries(dp).map(([k, n]) => `+${k}:${n}`).join("  ")}`);
          }
          for (const key of Object.keys(done.listeners)) {
            if (!key.startsWith("capacity:")) continue;
            const cap = done.listeners[key] as { R: number; heard: number; missed: number };
            say(`  horizon R=${cap.R}: hears ${cap.heard} · misses ${cap.missed}`);
          }
          if (done.perSeed) {
            for (const [s, n] of Object.entries(done.perSeed)) say(`  ${s}: ${n}`);
          }
          const hd = done.listeners.head as { conts: string[] } | undefined;
          if (!full && hd && hd.conts.length) {
            say(`  next: ${hd.conts.slice(0, 20).join("  ")}`);
          }
        } catch (e) {
          say(`  ✗ ${(e as Error)?.message ?? e}`);
        } finally {
          inRoom(searchCtx, () => {
            if (qpeer && out.length) qpeer.broadcast({ kind: "qlf", cmd: "search", arg: rawArg, lines: out });
          });
        }
      })();
      break;
    }

    case "solve": {
      // The complement of /search. /search renders every way to close from a
      // position; /solve picks the one the substrate takes and hands you that
      // path. Selection is a deterministic cascade — least free action first —
      // so every peer computes the same winner (joiner-local, like /poll).
      // #119: computed locally (qucalc-enum.ts, in a worker). When nothing
      // closes within reach, it reports the residual: the exact action vector a
      // completion still owes.
      const rawArg2 = arg.trim();
      const solveTokens = rawArg2 ? rawArg2.split(/\s+/) : [];

      if (solveTokens[0]?.toLowerCase() === "url" || solveTokens[0]?.toLowerCase() === "info") {
        sys("/solve runs locally now — there is no endpoint (qos#119)");
        break;
      }

      let showAll = false;
      let solveNoSave = false;
      let solveBad = false;
      const posTokens: string[] = [];
      for (const t of solveTokens) {
        if (t === "--all") showAll = true;
        else if (t === "--no-save") solveNoSave = true;
        else if (t.startsWith("--")) { sys(`unknown option: ${t}`); solveBad = true; }
        else posTokens.push(t);
      }
      if (solveBad) break;

      const posArg = posTokens.join(" ").trim();
      let history = "";
      let label = "";
      if (posArg) {
        if (posArg.includes("@")) {
          const r = expandLemmaRefs(posArg);
          if (!r) { sys(`unknown lemma: ${firstUnknownRef(posArg) ?? "@?"}  (type /lemma to list)`); break; }
          const tw = parseSymbolicTwists(r.expanded);
          if (!tw) { sys(`not a twist string: ${posArg}`); break; }
          history = twistsToSymbolic(tw); label = posArg;
        } else if (posArg.startsWith("cap:")) {
          const tw = tokenTwists(posArg);
          if (!tw) { sys(`not a capability token: ${posArg}`); break; }
          history = twistsToSymbolic(tw); label = posArg.slice(0, 20) + "…";
        } else {
          const tw = parseSymbolicTwists(posArg);
          if (!tw) { sys(`not a twist string: ${posArg}  (symbolic ^v<>/\\+- or hex 0-7)`); break; }
          history = twistsToSymbolic(tw); label = history;
        }
      } else {
        // The room's joint position: peers' latest /qlf-action proposals, in the
        // order they were put on the table.
        const entries = [...actionProposals.entries()]
          .filter(([id]) => id === qpeer?.peerId || peers.has(id))
          .sort((a, b) => a[1].at - b[1].at);
        if (entries.length === 0) {
          sys("/solve: no position to solve");
          sys("  pass one:  /solve ^v<>   ·   /solve @lemma   ·   /solve cap:…");
          sys("  or have peers propose histories with /qlf-action, then bare /solve completes the room's joint position");
          break;
        }
        const merged: number[] = [];
        for (const [, p] of entries) merged.push(...p.twists);
        history = twistsToSymbolic(new Uint8Array(merged));
        label = `room (${entries.length} proposal${entries.length === 1 ? "" : "s"})`;
      }

      const seedTw = parseSymbolicTwists(history);
      if (!seedTw || seedTw.length === 0) { sys(`nothing to solve from '${history}'`); break; }

      const solveCtx = activeRoom;
      const sOut: string[] = [];
      const sSay = (t: string) => { inRoom(solveCtx, () => addMessage("", t, "system")); sOut.push(t); };

      const resid = signedAction(seedTw).map(x => -x);
      const floor = resid.reduce((s, x) => s + Math.abs(x), 0);
      sys(`/solve ${label}  →  ${history}  ·  residual (${resid.join(",")})  ·  floor depth ${floor} …`);

      void (async () => {
        try {
          const r = await qucalcSolve(history, { withShortlist: showAll });

          if (r.solved && r.alreadyClosed) {
            const st = twistStats(seedTw);
            sSay(`/solve ${label}: ${history} is already a ZFA closure — no path needed  (${st.pos}+/${st.neg}-)`);
            return;
          }

          if (!r.solved) {
            const reach = r.searchedDepth;
            sSay(`  ✗ no closure within depth ${reach}`);
            sSay(`  residual action (v,h,d,l) = (${r.residual.join(", ")}) — a completion must supply exactly this`);
            if (r.reason === "beyond max_depth" && r.completion) {
              sSay(`  the shortest possible completion is  ${r.completion}  (${r.completion.length} twists, depth ${r.floorDepth}) — beyond the depth-${reach} horizon`);
              sSay(`  → on a path to closure, but a deep one`);
            } else if (r.completion) {
              sSay(`  it count-balances with  ${r.completion}  (depth ${r.floorDepth}) but no ordering within depth ${reach} folds to a Pauli scalar`);
              sSay(`  → no event on a short path from here`);
            }
            return;
          }

          const bestTw = parseSymbolicTwists(r.history)!;
          const cont = r.cont;
          sSay(`  path:  ${cont}  →  ${r.history}`);
          sSay(`  depth ${r.depth} · phase ${r.phase} · peak excursion ${r.peakExcursion}`
            + ` · C(${bestTw.length},${bestTw.length / 2}) = ${r.arrangements.toLocaleString()} arrangements`);
          sSay(`  of ${r.considered} closure${r.considered === 1 ? "" : "s"} within depth ${r.searchedDepth}, the least-free-action path`
            + ` (min peak excursion, then shortest, then phase +1)`);
          if (showAll && r.shortlist && r.shortlist.length) {
            sSay(`  ranked:`);
            for (const e of r.shortlist.slice(0, 10)) {
              sSay(`    ${e.history.slice(history.length).padEnd(8)} → ${e.history}   x${peakExcursion(e.history)}  d${e.depth}  [${e.phase}]`);
            }
          }

          if (!solveNoSave) {
            inRoom(solveCtx, () => {
              const who = myName || (qpeer ? shortId(qpeer.peerId) : "local");
              const already = [...lemmaStore.entries()].find(([, en]) => en.twists === r.history);
              if (already) { sSay(`  already recorded as @${already[0]}`); return; }
              let n = nextEventNumber();
              while (lemmaStore.has(String(n)) || isRetracted("lemma", String(n))) n++;
              const name = String(n);
              const cap = lemmaToCapToken(name, bestTw);
              lemmaStore.set(name, { twists: r.history, who, cap, event: true });
              saveLemmas();
              renderLemmas();
              signedBroadcast({ kind: "sync-lemmas", entries: [{ name, twists: r.history, who, cap, event: true }] });
              sSay(`  saved @${name}  ·  /lemma @${name} to record it as the solution`);
            });
          }
        } catch (e) {
          sSay(`  ✗ ${(e as Error)?.message ?? e}`);
        } finally {
          inRoom(solveCtx, () => {
            if (qpeer && sOut.length) qpeer.broadcast({ kind: "qlf", cmd: "solve", arg: rawArg2, lines: sOut });
          });
        }
      })();
      break;
    }

    case "delegate": {
      handleDelegate(arg, sys);
      break;
    }

    case "estimate": {
      handleEstimate(arg, sys);
      break;
    }


    case "conj": {
      let ctwists: Uint8Array | null = null;
      let csrc = "";
      if (!arg) {
        sys("usage: /conj <twists>");
        sys("  twists: symbolic (^v<>/\\+-) or hex digits 0-7 or cap:label:hex or @name");
        sys("  Hermitian adjoint: reverse + parity-flip (XOR 1).  Identity: E + E† ≡ ZFA.");
        break;
      } else if (arg.trim().includes("@")) {
        const result = expandLemmaRefs(arg.trim());
        if (!result) {
          const badName = firstUnknownRef(arg.trim());
          sys(`unknown lemma: ${badName ?? "@?"}  (type /lemma to list)`);
          break;
        }
        ctwists = parseSymbolicTwists(result.expanded);
        csrc = `composed: ${arg.trim()}`;
      } else if (arg.trim().startsWith("cap:")) {
        ctwists = tokenTwists(arg.trim());
        csrc = `token: ${arg.trim()}`;
      } else {
        ctwists = parseSymbolicTwists(arg.trim());
        csrc = `input: ${arg.trim()}`;
      }
      if (!ctwists || ctwists.length === 0) {
        sys("/conj: could not parse twists");
        break;
      }
      const adj = adjointHistory(ctwists);
      const selfAdj = isSelfAdjoint(ctwists);
      const hSym = twistsToSymbolic(ctwists);
      const aSym = twistsToSymbolic(adj);
      const combined = new Uint8Array(ctwists.length + adj.length);
      combined.set(ctwists, 0);
      combined.set(adj, ctwists.length);
      const combinedStats = twistStats(combined);
      sys("Hermitian adjoint (H†):");
      sys(`  ${csrc}`);
      sys(`  H  = ${hSym}   (n=${ctwists.length})`);
      sys(`  H† = ${aSym}   (reversed + parity-flipped)`);
      sys(`  self-adjoint (H = H†): ${selfAdj ? "✓" : "✗"}`);
      sys(`  H || H† balanced: ${combinedStats.balanced ? "✓" : "✗"}  (E + E† ≡ ZFA)`);
      if (selfAdj) {
        sys(`  member of Σ_sa  → fixed locus of QLF adjoint involution`);
        sys(`  (counterpart of Re(s)=1/2 in Riemann ξ;  see ReverseMathematics §4.9)`);
      }
      break;
    }

    case "dump": {
      if (sessionLog.length === 0) { sys("no logic shared yet this session"); break; }
      sys("logic shared this session:");
      for (const e of sessionLog) {
        const argPart = e.arg ? ` ${e.arg}` : "";
        sys(`  ${e.who}: /${e.cmd}${argPart}`);
        if (e.summary) sys(`    → ${e.summary}`);
      }
      break;
    }

    case "freq": {
      let highlight: number | null = null;
      if (!arg && qpeer) {
        const tw = tokenTwists(qpeer.peerId);
        if (tw) highlight = zfaFreqLevel(tw);
      } else if (arg) {
        const trimmed = arg.trim();
        if (/^\d+$/.test(trimmed)) {
          highlight = parseInt(trimmed, 10);
        } else if (trimmed.startsWith("cap:")) {
          const tw = tokenTwists(trimmed);
          if (tw) highlight = zfaFreqLevel(tw);
        } else {
          const tw = parseSymbolicTwists(trimmed);
          if (tw) {
            if (!achievesZfa(tw)) { sys("not ZFA-balanced — frequency level undefined"); break; }
            highlight = zfaFreqLevel(tw);
          }
        }
      }
      sys("ZFA frequency spectrum:");
      sys("  level n = length 2n  |  C(2n,n) arrangements  |  relative frequency");
      sys("  each level resolves 2× before the next (2:1 harmonic)");
      sys("");
      for (let i = 1; i <= Math.max(10, highlight ?? 0) && i <= 10; i++) {
        const mult = zfaMultiplicity(i);
        const freqStr = (i === 1 ? "×1" : `×1/2^${i-1}`).padEnd(8);
        const bar = "█".repeat(Math.max(1, Math.round(Math.log2(mult + 1))));
        const marker = i === highlight ? "  ← you" : "";
        sys(`  n=${String(i).padEnd(2)} len=${String(2*i).padEnd(3)} C(${2*i},${i})=${String(mult).padStart(12)}  ${freqStr} ${bar}${marker}`);
      }
      if (highlight !== null && highlight > 10) {
        sys("  ...");
        const mult = zfaMultiplicity(highlight);
        sys(`  n=${highlight} len=${2*highlight} C(${2*highlight},${highlight})=${mult.toLocaleString()}  ×1/2^${highlight-1}  ← you`);
      }
      sys("");
      sys("  C(2n,n) ~ 4^n/√(πn)  proven: QLF_Riemann.find_stable_states_length_even");
      break;
    }

    case "request": {
      const lemmaName = parseLemmaNameArg(arg);
      if (!lemmaName) { sys("usage: /request <lemma-name>  (multi-word: /request [name with spaces])"); break; }
      if (!qpeer) { sys("not connected"); break; }
      if (lemmaStore.has(lemmaName)) { sys(`you already hold ${lemmaRefStr(lemmaName)}`); break; }
      const myLabel = myName || shortId(qpeer.peerId);
      qpeer.broadcast({ kind: "lemma-request", name: lemmaName, fromName: myLabel });
      sys(`· requested ${lemmaRefStr(lemmaName)} — waiting for holder to /pass it`);
      break;
    }

    case "pass": {
      // Name may be bracketed for multi-word: /pass [all men are mortal] Alice.
      const [passLemma, targetName] = splitLemmaNameArg(arg);
      if (!passLemma || !targetName) { sys("usage: /pass <lemma-name> <peer-name>  (multi-word: /pass [name] peer)"); break; }
      if (!qpeer) { sys("not connected"); break; }
      const passEntry = lemmaStore.get(passLemma);
      if (!passEntry) { sys(`you don't hold ${lemmaRefStr(passLemma)} — nothing to pass`); break; }
      const targetId = findPeerByName(targetName);
      if (!targetId) { sys(`unknown peer: '${targetName}'  (check Peers list for exact name)`); break; }
      const sent = qpeer.send(targetId, { kind: "lemma-pass", name: passLemma, twists: passEntry.twists, cap: passEntry.cap });
      if (!sent) { sys(`cannot reach ${targetName} — data channel not open`); break; }
      lemmaStore.delete(passLemma);
      saveLemmas();
      renderLemmas();
      sys(`· ${lemmaRefStr(passLemma)} transferred to ${targetName} — removed from your lemmas`);
      if (passEntry.cap) sys(`  cap: ${passEntry.cap}`);
      break;
    }

    case "note": {
      const nParts = arg.trim().split(/\s+/);
      const sub = (nParts[0] || "").toLowerCase();
      const a1 = nParts[1] ?? "";
      const a2 = nParts[2] ?? "";
      const aRest = nParts.slice(2).join(" ").trim();

      // Helper: pick a held note of `currency` with denomination ≥ N (prefer exact match).
      const pickNote = (currency: string, N: number): NoteEntry | null => {
        let exact: NoteEntry | null = null;
        let larger: NoteEntry | null = null;
        for (const n of noteStore.values()) {
          if (n.currency !== currency) continue;
          if (n.denomination === N) { exact = n; break; }
          if (n.denomination > N && (!larger || n.denomination < larger.denomination)) larger = n;
        }
        return exact ?? larger;
      };

      // Helper: detach a denomination-N piece from a held note. Returns the
      // outgoing token and (if split) the change note already re-registered.
      // Always undoable by re-adding `chosen` and removing `change`.
      const detach = (chosen: NoteEntry, N: number): { outgoing: string; change: NoteEntry | null } | null => {
        if (!validateCapability(chosen.token)) return null;
        if (chosen.denomination === N) {
          noteStore.delete(chosen.token);
          return { outgoing: chosen.token, change: null };
        }
        const split = splitNote(chosen.token, N);
        if (!split) return null;
        const [paid, changeTok] = split;
        if (noteStore.has(paid) || noteStore.has(changeTok) || lockedNotes.has(paid) || lockedNotes.has(changeTok)) return null;
        const change: NoteEntry = { token: changeTok, currency: chosen.currency, denomination: chosen.denomination - N };
        noteStore.delete(chosen.token);
        noteStore.set(changeTok, change);
        return { outgoing: paid, change };
      };

      const undoDetach = (chosen: NoteEntry, change: NoteEntry | null) => {
        if (change) noteStore.delete(change.token);
        noteStore.set(chosen.token, chosen);
      };

      switch (sub) {
        case "":
        case "list": {
          if (currencyTokens.size === 0 && noteStore.size === 0 && receiptStore.size === 0) {
            sys("no notes, currencies, or receipts in this room");
            sys("  /note declare <currency>            — issue a new currency");
            sys("  /note grant <currency> <N>          — mint a denomination-N note");
            sys("  /note pass <currency> <N> <peer>    — transfer to a peer (auto-splits)");
            sys("  /note redeem <currency> <N> <peer>  — redeem with issuer, get receipt");
            sys("  /note split <token> <a>             — split into (a, N-a)");
            sys("  /note merge <token1> <token2>       — combine two notes");
            sys("  /note balance [currency]            — sum denominations");
            break;
          }
          if (currencyTokens.size > 0) {
            sys(`currency authorities (${currencyTokens.size}):`);
            for (const [cur, tok] of currencyTokens) sys(`  ${cur}  ${tok}`);
          }
          if (noteStore.size > 0) {
            sys(`notes you hold (${noteStore.size}):`);
            for (const n of noteStore.values()) {
              const from = n.receivedFrom ? `  (from ${n.receivedFrom})` : "";
              sys(`  ${n.currency} ${n.denomination}${from}`);
              sys(`    ${n.token}`);
            }
          }
          if (receiptStore.size > 0) {
            sys(`receipts (${receiptStore.size}):`);
            for (const r of receiptStore.values()) {
              sys(`  ${r.currency} ${r.denomination}  honored by ${r.issuer}`);
              sys(`    ${r.token}`);
            }
          }
          if (redemptionsHonored.size > 0) {
            sys(`redemptions you honored (${redemptionsHonored.size}):`);
            for (const r of redemptionsHonored.values()) {
              sys(`  ${r.currency} ${r.denomination}  for ${r.redeemer}`);
            }
          }
          break;
        }

        case "balance": {
          const want = a1;
          const sums = new Map<string, number>();
          for (const n of noteStore.values()) {
            if (want && n.currency !== want) continue;
            sums.set(n.currency, (sums.get(n.currency) ?? 0) + n.denomination);
          }
          if (sums.size === 0) { sys(want ? `no ${want} notes` : "no notes"); break; }
          sys("balances:");
          for (const [cur, sum] of sums) sys(`  ${cur}: ${sum}`);
          break;
        }

        case "declare": {
          const currency = a1;
          if (!currency || !/^[A-Za-z0-9_]+$/.test(currency)) {
            sys("usage: /note declare <currency>   (currency: letters, digits, _)");
            break;
          }
          if (currencyTokens.has(currency)) {
            sys(`you already issue ${currency}: ${currencyTokens.get(currency)}`);
            break;
          }
          const token = mintCurrencyToken(currency);
          currencyTokens.set(currency, token);
          const who = myName || (qpeer ? shortId(qpeer.peerId) : "local");
          knownCurrencies.set(token, { currency, token, issuer: who });
          saveNotes();
          renderNotes();
          sys(`declared currency: ${currency}`);
          sys(`  authority: ${token}`);
          sys(`  you can now /note grant ${currency} <N>`);
          signedBroadcast({ kind: "note-declare", currency, token, who });
          break;
        }

        case "grant": {
          // /note grant <currency> <N> [| terms text]. With terms, mint a
          // terms-stamped note (cap:note-<cur>~<hash>) and publish the series.
          const gFull = nParts.slice(1).join(" ");
          const gPipe = gFull.indexOf("|");
          const gHead = (gPipe === -1 ? gFull : gFull.slice(0, gPipe)).trim();
          const gTerms = gPipe === -1 ? "" : gFull.slice(gPipe + 1).trim();
          const gh = gHead.split(/\s+/);
          const currency = gh[0] || "";
          const N = parseInt(gh[1] ?? "", 10);
          if (!currency || !/^[A-Za-z0-9_]+$/.test(currency) || isNaN(N) || N < 1) {
            sys("usage: /note grant <currency> <N> [| terms & conditions text]");
            break;
          }
          if (!currencyTokens.has(currency)) {
            sys(`you don't hold cap:token-${currency}: declare it first with /note declare ${currency}`);
            break;
          }
          const who = myName || (qpeer ? shortId(qpeer.peerId) : "local");
          let note: string; let unit: string; let hash8 = "";
          if (gTerms) {
            hash8 = termsHash8(gTerms);
            unit = makeSeriesKey(currency, hash8);             // "USD~a1b2c3d4"
            note = mintNoteSeries(currency, hash8, N);
            if (!seriesTerms.has(unit)) {
              seriesTerms.set(unit, { seriesKey: unit, baseCurrency: currency, termsHash: hash8, terms: gTerms, issuer: who });
            }
            signedBroadcast({ kind: "note-series", seriesKey: unit, baseCurrency: currency, termsHash: hash8, terms: gTerms, who });
          } else {
            unit = currency;
            note = mintNote(currency, N);
          }
          if (noteStore.has(note) || lockedNotes.has(note)) { sys("mint refused: token collision; no new note issued"); break; }
          noteStore.set(note, { token: note, currency: unit, denomination: N });
          saveNotes();
          renderNotes();
          sys(`minted: ${unit} ${N}${gTerms ? `  · 📜 terms ${hash8}` : ""}`);
          sys(`  ${note}`);
          if (gTerms) sys(`  terms: ${gTerms}`);
          if (qpeer) qpeer.broadcast({ kind: "note-grant", currency: unit, denomination: N, who });
          commandOptions.recordId?.(note);
          break;
        }

        case "pass": {
          const currency = a1;
          const N = parseInt(a2, 10);
          const targetName = nParts.slice(3).join(" ").trim();
          if (!currency || isNaN(N) || N < 1 || !targetName) {
            sys("usage: /note pass <currency> <N> <peer-name>");
            break;
          }
          if (!qpeer) { sys("not connected"); break; }
          const chosen = pickNote(currency, N);
          if (!chosen) { sys(`no ${currency} note of denomination ≥ ${N}`); break; }
          const targetId = findPeerByName(targetName);
          if (!targetId) { sys(`unknown peer: '${targetName}'`); break; }
          const detached = detach(chosen, N);
          if (!detached) { sys("split failed"); break; }
          const passTerms = seriesTerms.get(currency);
          const sent = qpeer.send(targetId, { kind: "note-pass", currency, denomination: N, token: detached.outgoing,
            ...(passTerms ? { terms: passTerms.terms, termsHash: passTerms.termsHash } : {}) });
          if (!sent) {
            undoDetach(chosen, detached.change);
            sys(`cannot reach ${targetName} — data channel not open`);
            break;
          }
          saveNotes();
          renderNotes();
          sys(`· ${currency} ${N} → ${targetName}`);
          sys(`  ${detached.outgoing}`);
          if (detached.change) sys(`  (change ${detached.change.denomination} returned to your wallet)`);
          break;
        }

        case "redeem": {
          const currency = a1;
          const N = parseInt(a2, 10);
          const issuerName = nParts.slice(3).join(" ").trim();
          if (!currency || isNaN(N) || N < 1 || !issuerName) {
            sys("usage: /note redeem <currency> <N> <issuer-peer>");
            break;
          }
          if (!qpeer) { sys("not connected"); break; }
          // Terms gate: redeeming a stamped note requires accepting its terms first.
          const redeemTerms = seriesTerms.get(currency);
          if (redeemTerms && !acceptedTerms.has(currency)) {
            sys(`⚠ ${currency} carries terms you have not accepted:`);
            sys(`  ${redeemTerms.terms}`);
            sys(`  review, then:  /note accept ${currency}   (then re-run redeem)`);
            break;
          }
          const chosen = pickNote(currency, N);
          if (!chosen) { sys(`no ${currency} note of denomination ≥ ${N} to redeem`); break; }
          const issuerId = findPeerByName(issuerName);
          if (!issuerId) { sys(`unknown peer: '${issuerName}'`); break; }
          const detached = detach(chosen, N);
          if (!detached) { sys("split failed"); break; }
          const sent = qpeer.send(issuerId, { kind: "note-redeem", currency, denomination: N, token: detached.outgoing });
          if (!sent) {
            undoDetach(chosen, detached.change);
            sys(`cannot reach ${issuerName} — data channel not open`);
            break;
          }
          saveNotes();
          renderNotes();
          sys(`· redeemed ${currency} ${N} → ${issuerName}`);
          sys(`  awaiting receipt…`);
          if (detached.change) sys(`  (change ${detached.change.denomination} returned to your wallet)`);
          break;
        }

        case "split": {
          const tokenArg = a1;
          const a = parseInt(a2, 10);
          if (!tokenArg || isNaN(a)) { sys("usage: /note split <token> <a>"); break; }
          const held = noteStore.get(tokenArg);
          if (!held) { sys(`you don't hold that note`); break; }
          const split = splitNote(tokenArg, a);
          if (!split) { sys("split refused: invalid amount, closure, or identical children; original retained"); break; }
          const [t1, t2] = split;
          if (noteStore.has(t1) || noteStore.has(t2) || lockedNotes.has(t1) || lockedNotes.has(t2)) { sys("split refused: token collision; original retained"); break; }
          noteStore.delete(tokenArg);
          noteStore.set(t1, { token: t1, currency: held.currency, denomination: a });
          noteStore.set(t2, { token: t2, currency: held.currency, denomination: held.denomination - a });
          saveNotes();
          renderNotes();
          sys(`split ${held.currency} ${held.denomination}:`);
          sys(`  ${a}  ${t1}`);
          sys(`  ${held.denomination - a}  ${t2}`);
          break;
        }

        case "merge": {
          const t1Arg = a1;
          const t2Arg = aRest;
          if (!t1Arg || !t2Arg) { sys("usage: /note merge <token1> <token2>"); break; }
          const h1 = noteStore.get(t1Arg);
          const h2 = noteStore.get(t2Arg);
          if (!h1 || !h2) { sys("both tokens must be notes you hold"); break; }
          if (h1.currency !== h2.currency) { sys(`currency mismatch: ${h1.currency} vs ${h2.currency}`); break; }
          const merged = mergeNotes(t1Arg, t2Arg);
          if (!merged || noteStore.has(merged) || lockedNotes.has(merged)) { sys("merge refused: invalid input or token collision; originals retained"); break; }
          noteStore.delete(t1Arg);
          noteStore.delete(t2Arg);
          noteStore.set(merged, { token: merged, currency: h1.currency, denomination: h1.denomination + h2.denomination });
          saveNotes();
          renderNotes();
          sys(`merged ${h1.currency}: ${h1.denomination} + ${h2.denomination} = ${h1.denomination + h2.denomination}`);
          sys(`  ${merged}`);
          commandOptions.recordId?.(merged);
          break;
        }

        case "terms":
        case "series": {
          const key = a1;
          if (!key) { sys("usage: /note terms <currency~hash | currency>"); break; }
          if (key.includes("~")) {
            const st = seriesTerms.get(key);
            if (!st) { sys(`no terms known for ${key} (not yet synced from its issuer)`); break; }
            sys(`terms for ${key}  (issuer ${st.issuer}):`);
            sys(`  ${st.terms}`);
            sys(`  hash ${st.termsHash}  ·  accepted: ${acceptedTerms.has(key) ? "✓" : "—  (/note accept " + key + ")"}`);
          } else {
            const list = [...seriesTerms.values()].filter(s => s.baseCurrency === key);
            if (list.length === 0) { sys(`no terms-series under ${key}`); break; }
            sys(`${key} terms-series (${list.length}):`);
            for (const s of list) sys(`  ${s.seriesKey}  — ${s.terms.slice(0, 56)}${s.terms.length > 56 ? "…" : ""}`);
          }
          break;
        }

        case "accept": {
          const key = a1;
          const st = key ? seriesTerms.get(key) : undefined;
          if (!st) { sys(`no terms known for '${key}' — cannot accept (try /note terms <currency>)`); break; }
          acceptedTerms.set(key, { termsHash: st.termsHash, at: Date.now() });
          saveNotes();
          renderNotes();
          sys(`✓ accepted terms for ${key}  (hash ${st.termsHash})`);
          break;
        }

        default:
          sys(`unknown subcommand: /note ${sub}`);
          sys("  /note [list]                        — show held notes / currencies / receipts");
          sys("  /note balance [currency]            — sum denominations");
          sys("  /note declare <currency>            — issue a new currency");
          sys("  /note grant <currency> <N> [| terms] — mint a note (with terms → a stamped series)");
          sys("  /note pass <currency> <N> <peer>    — transfer (auto-splits)");
          sys("  /note redeem <currency> <N> <peer>  — redeem with issuer, get receipt");
          sys("  /note terms <currency[~hash]>       — show a series' terms / list a currency's series");
          sys("  /note accept <currency~hash>        — accept a series' terms (required before redeem)");
          sys("  /note split <token> <a>             — split into (a, N-a)");
          sys("  /note merge <token1> <token2>       — combine two notes");
      }
      break;
    }

    case "rdv": {
      const rParts = arg.trim().split(/\s+/);
      const sub = (rParts[0] || "").toLowerCase();
      const a = rParts.slice(1);

      const findByPrefix = (prefix: string): ProposalState | null => {
        for (const [id, s] of proposals) if (id.startsWith(prefix)) return s;
        return null;
      };

      switch (sub) {
        case "":
        case "list": {
          if (proposals.size === 0 && lockedNotes.size === 0) {
            sys("no pending rendezvous proposals");
            sys("  /rdv swap <giveCur> <giveN> <getCur> <getN> <peer>  propose a 2-party swap");
            sys("  /rdv accept <id>   — accept a pending proposal");
            sys("  /rdv reject <id>   — decline");
            sys("  /rdv abort  <id>   — cancel a proposal you proposed");
            break;
          }
          if (proposals.size > 0) {
            sys(`proposals (${proposals.size}):`);
            const myId = qpeer?.peerId ?? "";
            for (const [id, s] of proposals) {
              const role = s.role === "proposer" ? "(yours)" : `from ${s.proposal.proposerName}`;
              const myRow = s.proposal.rows.find(r => r.participant === myId);
              const summary = myRow
                ? `you give ${myRow.gives.currency} ${myRow.gives.denomination}, get ${myRow.gets.currency} ${myRow.gets.denomination}`
                : "no row for you";
              sys(`  ${shortRdvId(id)}  ${role}  — ${summary}  [${s.myStatus}]`);
            }
          }
          if (lockedNotes.size > 0) {
            sys(`locked notes (${lockedNotes.size}):`);
            for (const lock of lockedNotes.values()) {
              sys(`  ${lock.currency} ${lock.denomination}  (for rdv ${shortRdvId(lock.proposalId)})`);
            }
          }
          break;
        }

        case "swap": {
          const giveCur    = a[0];
          const giveN      = parseInt(a[1] ?? "", 10);
          const getCur     = a[2];
          const getN       = parseInt(a[3] ?? "", 10);
          const targetName = a.slice(4).join(" ").trim();
          if (!giveCur || !getCur || isNaN(giveN) || isNaN(getN) || giveN < 1 || getN < 1 || !targetName) {
            sys("usage: /rdv swap <giveCur> <giveN> <getCur> <getN> <peer>");
            sys("  example: /rdv swap USD 30 EUR 20 Bob");
            break;
          }
          if (!qpeer) { sys("not connected"); break; }
          const targetId = findPeerByName(targetName);
          if (!targetId) { sys(`unknown peer: '${targetName}'`); break; }

          const chosen = pickFreeNote(giveCur, giveN);
          if (!chosen) { sys(`no ${giveCur} note of denomination ≥ ${giveN}`); break; }
          const detached = detachFromFree(chosen, giveN);
          if (!detached) { sys("split failed"); break; }

          const id = newProposalId();
          const myId = qpeer.peerId;
          const myLabel = myName || shortId(myId);
          const rows: Row[] = cyclicSwap(
            myId,    { currency: giveCur, denomination: giveN },
            targetId,{ currency: getCur,  denomination: getN  },
          );
          const proposal: Proposal = {
            id, proposer: myId, proposerName: myLabel, rows,
            expiresAt: Date.now() + RDV_TIMEOUT_MS,
          };
          const lockEntry: NoteEntry = {
            token: detached.outgoing, currency: giveCur, denomination: giveN,
            receivedFrom: chosen.receivedFrom,
          };
          lockToken(detached.outgoing, lockEntry, id);
          proposals.set(id, {
            proposal, role: "proposer", myStatus: "accepted",
            acceptedBy: new Map([[myId, detached.outgoing]]),
          });
          scheduleProposalTimeout(id, RDV_TIMEOUT_MS);
          saveNotes();
          renderNotes();

          const sent = qpeer.send(targetId, { kind: "rdv-propose", proposal });
          if (!sent) {
            releaseLockedFor(id);
            proposals.delete(id);
            clearProposalTimeout(id);
            saveNotes();
            renderNotes();
            sys(`cannot reach ${targetName} — data channel not open`);
            break;
          }
          commandOptions.recordId?.(id);
          sys(`· proposed rendezvous ${shortRdvId(id)} to ${targetName}`);
          sys(`  you give ${giveCur} ${giveN}, get ${getCur} ${getN}`);
          sys(`  expires in ${Math.round(RDV_TIMEOUT_MS / 1000)}s — /rdv abort ${shortRdvId(id)} to cancel`);
          if (detached.change) sys(`  (change ${detached.change.denomination} returned to your wallet)`);
          break;
        }

        case "accept": {
          const prefix = a[0];
          if (!prefix) { sys("usage: /rdv accept <id>"); break; }
          if (!qpeer) { sys("not connected"); break; }
          const state = findByPrefix(prefix);
          if (!state) { sys(`no proposal matching '${prefix}'`); break; }
          const myId = qpeer.peerId;
          const isProposer = state.role === "proposer";
          // Proposer-after-counter case: state.role is still "proposer" but
          // acceptedBy was cleared by the inbound counter handler, so the
          // proposer must re-accept the new terms. For a participant, the
          // myStatus flag tracks acceptance.
          const alreadyAccepted = isProposer
            ? state.acceptedBy.has(myId)
            : state.myStatus === "accepted";
          if (alreadyAccepted) { sys(`already accepted`); break; }
          const myRows = state.proposal.rows.filter(r => r.participant === myId);
          if (myRows.length === 0) { sys("you have no row in this rendezvous"); break; }
          if (myRows.length > 1) { sys("multi-row participation not yet supported"); break; }
          const row = myRows[0];

          const chosen = pickFreeNote(row.gives.currency, row.gives.denomination);
          if (!chosen) {
            sys(`cannot accept: no free ${row.gives.currency} note of denomination ≥ ${row.gives.denomination}`);
            break;
          }
          const detached = detachFromFree(chosen, row.gives.denomination);
          if (!detached) { sys("split failed"); break; }
          const lockEntry: NoteEntry = {
            token: detached.outgoing, currency: row.gives.currency, denomination: row.gives.denomination,
            receivedFrom: chosen.receivedFrom,
          };
          lockToken(detached.outgoing, lockEntry, state.proposal.id);

          if (isProposer) {
            // Local accept: record in acceptedBy and run the same
            // "all-accepted → commit" path the inbound rdv-accept handler
            // does. No envelope sent (we *are* the proposer).
            state.acceptedBy.set(myId, detached.outgoing);
            saveNotes();
            renderNotes();
            sys(`· re-accepted rendezvous ${shortRdvId(state.proposal.id)} on the new terms`);
            sys(`  locked ${row.gives.currency} ${row.gives.denomination}`);
            if (detached.change) sys(`  (change ${detached.change.denomination} returned to your wallet)`);
            const participants = uniqueParticipants(state.proposal);
            if (!participants.every(p => state.acceptedBy.has(p))) break;
            // All-accepted — build and dispatch the commit.
            const N = state.proposal.rows.length;
            const commitRows: CommitRow[] = state.proposal.rows.map((r, i) => {
              const nextRow = state.proposal.rows[(i + 1) % N];
              return {
                participant: r.participant,
                givesToken: state.acceptedBy.get(r.participant)!,
                getsToken:  state.acceptedBy.get(nextRow.participant)!,
              };
            });
            for (const p of participants) {
              if (p === myId) continue;
              qpeer.send(p, { kind: "rdv-commit", id: state.proposal.id, rows: commitRows });
            }
            const ok = applyCommit(state, commitRows);
            proposals.delete(state.proposal.id);
            clearProposalTimeout(state.proposal.id);
            saveNotes();
            renderNotes();
            sys(ok ? `  · committed rdv ${shortRdvId(state.proposal.id)}` : `  · commit application failed locally`);
            break;
          }

          // Participant path — original behavior.
          state.myStatus = "accepted";
          saveNotes();
          renderNotes();

          const sent = qpeer.send(state.proposal.proposer, {
            kind: "rdv-accept", id: state.proposal.id, token: detached.outgoing,
          });
          if (!sent) {
            releaseLockedFor(state.proposal.id);
            state.myStatus = "pending";
            saveNotes();
            renderNotes();
            sys("cannot reach proposer — try again");
            break;
          }
          sys(`· accepted rendezvous ${shortRdvId(state.proposal.id)}`);
          sys(`  locked ${row.gives.currency} ${row.gives.denomination}; awaiting commit…`);
          if (detached.change) sys(`  (change ${detached.change.denomination} returned to your wallet)`);
          break;
        }

        case "reject": {
          const prefix = a[0];
          if (!prefix) { sys("usage: /rdv reject <id>"); break; }
          const state = findByPrefix(prefix);
          if (!state) { sys(`no proposal matching '${prefix}'`); break; }
          if (state.role !== "participant") { sys("you proposed this; use /rdv abort instead"); break; }
          if (state.myStatus !== "pending") { sys(`already ${state.myStatus}`); break; }
          if (qpeer) qpeer.send(state.proposal.proposer, { kind: "rdv-reject", id: state.proposal.id });
          proposals.delete(state.proposal.id);
          clearProposalTimeout(state.proposal.id);
          saveNotes();
          renderNotes();
          sys(`· rejected rendezvous ${shortRdvId(state.proposal.id)}`);
          break;
        }

        case "abort": {
          const prefix = a[0];
          if (!prefix) { sys("usage: /rdv abort <id>"); break; }
          const state = findByPrefix(prefix);
          if (!state) { sys(`no proposal matching '${prefix}'`); break; }
          if (state.role !== "proposer") { sys("you didn't propose this; use /rdv reject instead"); break; }
          releaseLockedFor(state.proposal.id);
          if (qpeer) {
            const self = qpeer.peerId;
            const targets = uniqueParticipants(state.proposal).filter(p => p !== self);
            for (const t of targets) qpeer.send(t, { kind: "rdv-abort", id: state.proposal.id, reason: "proposer-cancel" });
          }
          proposals.delete(state.proposal.id);
          clearProposalTimeout(state.proposal.id);
          saveNotes();
          renderNotes();
          sys(`· aborted rendezvous ${shortRdvId(state.proposal.id)}`);
          break;
        }

        case "counter": {
          // /rdv counter <id> <giveCur> <giveN> <getCur> <getN>
          //
          // Propose new terms in an existing 2-party rendezvous. The current
          // round's locks (mine and theirs, if accepted) are released; the
          // proposal's rows are replaced with the new cyclic swap; my new
          // gives token is locked; an rdv-counter envelope is sent to the
          // other participant; my status is "accepted" (I just chose these
          // terms); their status is reset to "pending". Either party can
          // counter at any pending state; this round-robins until accept,
          // reject, abort, or timeout.
          if (!qpeer) { sys("not connected"); break; }
          const prefix = a[0];
          const giveCur = a[1];
          const giveN   = parseInt(a[2] ?? "", 10);
          const getCur  = a[3];
          const getN    = parseInt(a[4] ?? "", 10);
          if (!prefix || !giveCur || !getCur || isNaN(giveN) || isNaN(getN) || giveN < 1 || getN < 1) {
            sys("usage: /rdv counter <id> <giveCur> <giveN> <getCur> <getN>");
            sys("  example: /rdv counter a3f1c2 USD 25 EUR 20");
            break;
          }
          const state = findByPrefix(prefix);
          if (!state) { sys(`no proposal matching '${prefix}'`); break; }
          const myId = qpeer.peerId;
          const otherId = uniqueParticipants(state.proposal).find(p => p !== myId);
          if (!otherId) { sys("no other participant to counter to"); break; }

          // Release current locks (both my own and the other's, if any).
          releaseLockedFor(state.proposal.id);
          state.acceptedBy.clear();

          // Replace the proposal's rows with the new cyclic swap.
          const myName2 = myName || shortId(myId);
          const newRows: Row[] = cyclicSwap(
            myId,    { currency: giveCur, denomination: giveN },
            otherId, { currency: getCur,  denomination: getN  },
          );
          state.proposal.rows = newRows;
          state.proposal.proposerName = myName2;   // attribute the latest terms to the counterer
          state.proposal.expiresAt = Date.now() + RDV_TIMEOUT_MS;
          clearProposalTimeout(state.proposal.id);
          scheduleProposalTimeout(state.proposal.id, RDV_TIMEOUT_MS);

          // Lock my new gives token.
          const chosen = pickFreeNote(giveCur, giveN);
          if (!chosen) {
            sys(`cannot counter: no free ${giveCur} note of denomination ≥ ${giveN}`);
            break;
          }
          const detached = detachFromFree(chosen, giveN);
          if (!detached) { sys("split failed"); break; }
          const lockEntry: NoteEntry = {
            token: detached.outgoing, currency: giveCur, denomination: giveN,
            receivedFrom: chosen.receivedFrom,
          };
          lockToken(detached.outgoing, lockEntry, state.proposal.id);
          state.acceptedBy.set(myId, detached.outgoing);
          state.myStatus = "accepted";   // I implicitly accept my own counter
          saveNotes();
          renderNotes();

          // Send the counter envelope, including the token I just locked so
          // the recipient can record it in their acceptedBy for the eventual
          // commit construction.
          const sent = qpeer.send(otherId, {
            kind: "rdv-counter", id: state.proposal.id, rows: newRows,
            proposerName: myName2, token: detached.outgoing,
          });
          if (!sent) {
            releaseLockedFor(state.proposal.id);
            state.acceptedBy.delete(myId);
            sys("cannot reach the other participant — counter not delivered");
            break;
          }
          sys(`· counter sent for rendezvous ${shortRdvId(state.proposal.id)}`);
          sys(`  new terms: you give ${giveCur} ${giveN}, get ${getCur} ${getN}`);
          if (detached.change) sys(`  (change ${detached.change.denomination} returned to your wallet)`);
          break;
        }

        default:
          sys(`unknown subcommand: /rdv ${sub}`);
          sys("  /rdv [list]                                        — show pending proposals");
          sys("  /rdv swap <giveCur> <giveN> <getCur> <getN> <peer> — propose a 2-party swap");
          sys("  /rdv counter <id> <giveCur> <giveN> <getCur> <getN> — propose new terms in an existing rendezvous");
          sys("  /rdv accept <id>                                   — accept current terms");
          sys("  /rdv reject <id>                                   — decline");
          sys("  /rdv abort  <id>                                   — cancel your proposal");
      }
      break;
    }

    case "probe": {
      const sub = (arg.trim().split(/\s+/)[0] || "status").toLowerCase();
      if (sub === "status") {
        sys(`probe window: ${probe.open ? "open" : "closed"}`);
        if (probe.open) {
          sys(`  contributors so far: ${probe.contributors.size}/${SAMPLE_SIZE}`);
          sys(`  observations: ${probe.observations.length}`);
        }
        sys(`ignored-for-sync peers (${ignoredForSync.size}):`);
        for (const p of ignoredForSync) sys(`  ${peerLabel(p)}  (${p.slice(0, 16)}…)`);
      } else if (sub === "clear") {
        const n = ignoredForSync.size;
        ignoredForSync.clear();
        saveIgnoredSync();
        sys(`cleared ${n} ignored-for-sync entries`);
      } else {
        sys(`unknown subcommand: /probe ${sub}`);
        sys("  /probe [status]  — show probe window state and ignored peers");
        sys("  /probe clear     — clear the ignored-for-sync list");
      }
      break;
    }

    case "dyncap": {
      const sub = (arg.trim().split(/\s+/)[0] || "status").toLowerCase();
      if (sub === "whoami" || sub === "status") {
        if (!dyncapState) { sys("dyncap not initialized"); break; }
        const currentRoom = activeRoom.roomId;
        const seqHere = dyncapState.seqByRoom[currentRoom] ?? 0;
        sys(`dyncap anchor: cap:peer/dyn:${dyncapState.anchor}`);
        sys(`  seq in this room: ${seqHere}`);
        const roomCount = Object.keys(dyncapState.seqByRoom).length;
        if (roomCount > 1) sys(`  rooms with chain history: ${roomCount}`);
        sys(`  chain peers:      ${dyncapChains.size}`);
      } else if (sub === "peers") {
        if (dyncapChains.size === 0) { sys("no dyncap peers tracked yet"); break; }
        sys(`tracked peers (${dyncapChains.size}):`);
        for (const [peerId, entry] of dyncapChains) {
          const flag = entry.contested ? "  ⚠ CONTESTED" : "";
          sys(`  ${peerLabel(peerId)}  anchor: ${entry.anchor.slice(0, 16)}…  lastSeq: ${entry.lastSeq}${flag}`);
        }
      } else {
        sys(`unknown subcommand: /dyncap ${sub}`);
        sys("  /dyncap [status]  — show your anchor, current seq, tracked peer count");
        sys("  /dyncap peers     — list tracked peers with their pinned anchors");
      }
      break;
    }

    case "rate": {
      // Your own ratings (#484). Private: output is never a room line, and
      // nothing leaves this browser except what you publish.
      const store = ratingsForIdentity();
      if (!store) { sys("identity not ready yet — try again in a moment"); break; }
      const words = arg.trim().split(/\s+/).filter(Boolean);
      const sub = (words[0] ?? "list").toLowerCase();
      if (sub === "list") {
        const rows = store.list();
        if (!rows.length) { sys("you have rated nothing yet. /rate <person|file|group|@lemma> <1-5> [note], or the ☆ beside a person or file"); break; }
        const view = myView();
        for (const r of rows) sys(`${r.kind} ${r.label}: ${viewLine(view, r)}${r.publishedTo?.includes(activeRoom.roomId) ? " · published here" : ""}`);
        break;
      }
      const verb = ["why", "publish", "withdraw", "clear"].includes(sub) ? sub : "";
      const rest = verb ? words.slice(1) : words;
      // The target is everything before the number (names may have spaces).
      const numAt = verb ? -1 : rest.findIndex((w) => /^[0-5]$/.test(w));
      const targetText = (numAt >= 0 ? rest.slice(0, numAt) : rest).join(" ");
      const s = ratingTarget(targetText);
      if (s === "unverified") { sys(`${targetText}'s identity isn't verified yet, so a rating can't be tied to them. Try again in a moment.`); break; }
      if (!s) { sys("usage: /rate <person|file|group|@lemma> <0-5> [note] · /rate why|publish|withdraw|clear <target> · /rate list"); break; }
      if (verb === "why" || (!verb && numAt < 0)) { for (const l of ratingSummary(s)) sys(l); break; }
      if (verb === "publish") {
        sys(publishRating(s) ? `published your rating of ${s.label} to this room, under your name. It changes no vote.` : `rate ${s.label} first, then publish it`);
        break;
      }
      if (verb === "withdraw") { withdrawRating(s); sys(`withdrew your published rating of ${s.label} from this room`); break; }
      const value = verb === "clear" ? 0 : Number(rest[numAt]);
      const noteText = numAt >= 0 ? rest.slice(numAt + 1).join(" ") : "";
      setMyRating(s, value, noteText || undefined);
      refreshRatingMarks();
      sys(value === 0 ? `cleared your rating of ${s.label}` : `you rated ${s.label} ${value}. Private to you; /rate publish ${targetText} shares it under your name.`);
      break;
    }
    case "goal": {
      if (!dyncapState) { sys("identity not ready yet — try again in a moment"); break; }
      const body = arg.trim();
      const sp = body.indexOf(" ");
      const sub = (sp < 0 ? body : body.slice(0, sp)).toLowerCase() || "list";
      const rest = sp < 0 ? "" : body.slice(sp + 1).trim();
      const goals = goalsForIdentity();
      if (!goals) { sys("identity not ready yet — try again in a moment"); break; }

      if (sub === "add") {
        const parsed = parseGoalAdd(rest);
        if (!parsed) {
          sys("usage: /goal add <text> [| urgent-important|important|urgent|neither]");
          break;
        }
        const goal = goals.add(parsed.text, parsed.priority);
        refreshSuccessPanel();
        sys(`🎯 added **${goal.id}** — ${goal.text} · ${goal.priority}`);
        break;
      }
      if (sub === "done") {
        if (!rest) { sys("usage: /goal done <id>"); break; }
        const goal = goals.complete(rest);
        refreshSuccessPanel();
        sys(goal ? `✓ ${goal.id} done — ${goal.text}` : `no goal ${rest} — /goal list`);
        break;
      }
      if (sub === "remove") {
        if (!rest) { sys("usage: /goal remove <id>"); break; }
        const removed = goals.remove(rest);
        refreshSuccessPanel();
        sys(removed ? `removed ${rest}` : `no goal ${rest} — /goal list`);
        break;
      }
      if (sub === "share") {
        if (!commandOptions.directInput) { sys("share requires direct /goal share input; automation cannot publish private goals"); break; }
        if (!rest) { sys("usage: /goal share <id>"); break; }
        const shared = goals.share(rest);
        if (!shared) { sys(`no goal ${rest} — /goal list`); break; }
        if (!qpeer) { sys("not connected — connect first"); break; }
        // Explicit, signed, one goal only. Personal state never syncs implicitly.
        signedBroadcast({ kind: "goal-share", goal: shared, by: myName || "a peer" });
        sys(`→ shared ${shared.id} into the room — this one goal only`);
        break;
      }
      if (sub === "habit") {
        const verb = rest.split(/\s+/, 1)[0]?.toLowerCase() || "list";
        const args = rest.slice(verb.length).trim();
        if (verb === "add") {
          const split = args.lastIndexOf("|");
          const text = (split < 0 ? args : args.slice(0, split)).trim();
          const cadence = (split < 0 ? "daily" : args.slice(split + 1).trim().toLowerCase());
          if (!text || (cadence !== "daily" && cadence !== "weekly")) {
            sys("usage: /goal habit add <text> [| daily|weekly]");
            break;
          }
          const h = goals.addHabit(text, cadence);
          refreshSuccessPanel();
          sys("habit added: " + h.id + " · " + h.text + " (" + h.cadence + ")");
          break;
        }
        if (verb === "tick") {
          const h = goals.checkInHabit(args);
          refreshSuccessPanel();
          sys(h ? "✓ checked in: " + h.id : "unknown habit — /goal habit list");
          break;
        }
        if (verb === "remove") {
          const removed = goals.removeHabit(args);
          refreshSuccessPanel();
          sys(removed ? "habit removed: " + args : "unknown habit — /goal habit list");
          break;
        }
        if (verb !== "list") { sys("usage: /goal habit add|tick|remove|list"); break; }
        const habits = goals.listHabits();
        if (!habits.length) { sys("no personal habits yet"); break; }
        for (const h of habits) sys(h.id + " · " + h.text + " · " + h.cadence + " · " + h.checkIns.length + " check-ins");
        break;
      }
      if (sub === "review" && rest.startsWith("note ")) {
        const review = goals.recordReview(rest.slice(5));
        refreshSuccessPanel();
        sys("review " + review.id + " saved locally");
        break;
      }
      if (sub === "review" && rest === "history") {
        const reviews = goals.listReviews();
        if (!reviews.length) { sys("no review history yet"); break; }
        for (const r of reviews.slice(-15)) sys(r.id + " · " +
          new Date(r.at).toISOString().slice(0, 10) +
          " · " + r.open + " open · " + r.done + " done · " +
          r.habitsChecked + " habits checked" + (r.text ? " — " + r.text : ""));
        break;
      }
      if (sub === "review") {
        const r = goals.review();
        sys(`personal goals: ${r.open.length} open · ${r.done.length} done`);
        for (const g of r.open) sys(`  ○ ${g.id} · ${g.text} · ${g.priority}`);
        break;
      }

      const list = goals.list();
      if (list.length === 0) { sys("no personal goals yet — /goal add <text>"); break; }
      sys(`personal goals (${list.length}) — private to this identity:`);
      for (const g of list) sys(`  ${g.status === "done" ? "✓" : "○"} ${g.id} · ${g.text} · ${g.priority}`);
      break;
    }

    case "ask": {
      const question = arg.trim();
      if (!question) {
        sys("usage: /ask <question> — routes to the room's facilitator, or another AI agent if no facilitator is present");
        break;
      }
      if (!qpeer) { sys("not connected — connect first"); break; }
      // peerAgents is a sticky badge cache and may still hold a departed
      // agent's role; eligibility is the live `peers` roster, not the cache.
      const presentAgents = [...peerAgents].filter(([id]) => peers.has(id));
      const agent = pickAskAgent(presentAgents);
      if (!agent) {
        sys("no AI agent is in this room right now — /ask needs a facilitator, scribe, skeptic, or other agent present.");
        sys("  [/agent add](help:agent) gives you the one command that adds one, then try /ask again.");
        break;
      }
      const text = agentAskText(agent, question);
      continueInOwnTab();
      qpeer.broadcast({ kind: "chat", text });
      const role = agent.role === "facilitator" ? "facilitator" : agent.role;
      sys(`→ asked the ${role} (${peerLabel(agent.peerId)}) — ${text}`);
      break;
    }

    case "top":case "dmesg":case "trace":case "stat":case "snapshot":case "restore":case "branch":
      runQosCommand(cmd+" "+arg,"/"+cmd);
      break;

    case "pkg":case "svc":
      runQosCommand(cmd+" "+arg,"/"+cmd);
      break;

    case "dev":
      runQosCommand("dev "+arg,"/dev");
      break;

    case "fs":
      runQosCommand("fs "+arg,"/fs");
      break;

    case "whoami": case "chmod": case "chown":
      runQosCommand(cmd+" "+arg,"/"+cmd);
      break;

    case "sh": case "spawn": case "exec": case "wait": case "jobs": case "fg": case "bg":
      runQosCommand(cmd+" "+arg,"/"+cmd);
      break;

    case "agent":
    case "agents": {
      // /agent            — who's here
      // /agent add [role] [name]   — the one command that puts an agent in this room
      // /agent claude [role] [name] — the same, worded for a Claude Code session
      const [sub0, ...restWords] = arg.trim().split(/\s+/).filter(Boolean);
      const sub = (sub0 ?? "list").toLowerCase();
      if (sub === "list" || sub === "ls") {
        const present = [...peerAgents].filter(([id]) => peers.has(id));
        if (present.length === 0) {
          sys("no AI agent is in this room right now.");
        } else {
          sys(`${present.length} AI agent${present.length === 1 ? "" : "s"} here:`);
          for (const [id, role] of present) {
            sys(`  ${peerLabel(id)} — ${role} · talk to it with /${agentCommand(role)} help`);
          }
        }
        sys("  /agent add [role] [name] [--ai claude|deepseek|…] — add one. Roles: " + AGENT_ROLES.map((r) => r.role).join(", ")
          + " · AI: " + AGENT_PROVIDERS.map((p) => p.id).join(", ") + " (/agent roles for what each is)");
        break;
      }
      if (sub === "roles" || sub === "providers") {
        sys("Roles:");
        for (const r of AGENT_ROLES) sys(`  ${r.role} — ${r.what}`);
        sys("AI providers (--ai), each a plugin in scripts/qos-cli/ai-providers — or your own:");
        for (const p of AGENT_PROVIDERS) sys(`  ${p.id} — ${p.what}${p.key ? ` · needs ${p.key} on the agent's computer` : ""}`);
        sys("  Leave --ai out and the agent uses the claude CLI if it finds one, else whichever API key is set.");
        sys("Skills: rules and context an agent follows for an activity. Every agent has the standard ones: " + STANDARD_SKILLS.join(", ")
          + ". In the room, /<role> use <skill> starts one, /<role> rules shows it, /<role> play <move> plays. "
          + "--skill <name> makes one the starting activity; --skill /abs/path.md adds your own.");
        break;
      }
      if (sub === "role-grant" || sub === "role-grants" || sub === "role-revoke") {
        const owner = agentOwnerCap(false);
        if (!owner) { sys("This browser has no agent owner capability. Use /agent add to start your own agent."); break; }
        const [args, ...purpose] = restWords.join(" ").split("|");
        const values = args.trim().split(/\s+/).filter(Boolean);
        const action = sub === "role-grants" ? undefined : values.shift()?.toLowerCase();
        if (sub !== "role-grants" && (!action || !ROLE_ACTIONS.includes(action))) {
          sys("Choose a room action: " + ROLE_ACTIONS.join(", ") + ".");
          break;
        }
        const minutes = sub === "role-grant" ? Number(values.shift()) : undefined;
        const reason = purpose.join("|").trim();
        if (sub === "role-grant" && (!minutes || !Number.isInteger(minutes) ||
          minutes < 1 || minutes > MAX_ROLE_GRANT_MINUTES || !reason || reason.length > 200)) {
          sys("Use /agent role-grant <action> <minutes> [agent] | <purpose>.");
          break;
        }
        const target = pickAgentFor(values.join(" ") || undefined);
        if ("error" in target) { sys(target.error); break; }
        const ctx = activeRoom;
        void sendRoleControl(ctx, target.peerId, owner, {
          op: sub, action, minutes, reason: sub === "role-grant" ? reason : undefined,
        }).catch(error => {
          const previous = activeRoom;
          setActiveRoom(ctx);
          try { sys(String(error?.message ?? error)); } finally { setActiveRoom(previous); }
        });
        break;
      }
      if (["ask", "note", "notes", "review", "do", "drafts", "confirm", "cancel"].includes(sub)) {
        // Your own agent working for you: answered to you alone, never posted.
        // `/agent ask @jimbot …` names the agent when more than one is here.
        const owner = agentOwnerCap(false);
        if (!owner) { sys("✗ this browser isn't the owner of an agent. /agent owner on the browser that added it carries ownership here."); break; }
        let words = restWords;
        let which: string | undefined;
        if (words[0]?.startsWith("@")) { which = words[0].slice(1); words = words.slice(1); }
        const text = words.join(" ").trim();
        const need: Record<string, string> = { ask: "question", note: "text", do: "task", confirm: "draft number", cancel: "draft number" };
        if (need[sub] && !text) { sys(`usage: /agent ${sub} [@agent] <${need[sub]}>`); break; }
        if (text.length > OWNER_TASK_MAX_TEXT) { sys(`✗ keep it under ${OWNER_TASK_MAX_TEXT} characters`); break; }
        const target = pickAgentFor(which);
        if ("error" in target) { sys(`✗ ${target.error}`); break; }
        const ctx = activeRoom;
        void sendOwnerTask(ctx, target.peerId, owner, sub, text || undefined).then(
          () => { const prev = activeRoom; setActiveRoom(ctx); try { sys(`asking ${peerLabel(target.peerId)} privately…`); } finally { setActiveRoom(prev); } },
          (error) => { const prev = activeRoom; setActiveRoom(ctx); try { sys(String(error?.message ?? error)); } finally { setActiveRoom(prev); } });
        break;
      }
      if (sub === "owner") {
        // Carry ownership to another device (a phone): `/agent owner` copies this
        // browser's owner capability; `/agent owner <cap>` there adopts it. The
        // capability is a bearer secret, so it is never printed on screen.
        const given = restWords[0];
        if (given) {
          if (!OWNER_TOKEN_RE.test(given)) { sys("✗ that isn't an owner capability (cap:owner:…). Copy it with /agent owner on the browser that added the agent."); break; }
          try { localStorage.setItem(AGENT_OWNER_KEY, given); } catch { sys("✗ this browser won't store it"); break; }
          sys("✓ this browser is now the owner of the agents that capability added: /agent update, /agent restart and fork grants work from here.");
          break;
        }
        const owner = agentOwnerCap(false);
        if (!owner) { sys("✗ this browser isn't the owner of an agent. The browser that ran /agent add is."); break; }
        const line = `/agent owner ${owner}`;
        navigator.clipboard?.writeText(line).then(
          () => sys("✓ copied. Paste it into the room on your other device (send it to yourself privately, never in a shared room) and that browser becomes the owner too."),
          () => sys("✗ couldn't copy to the clipboard here."));
        break;
      }
      if (sub === "rate") {
        // /agent rate on|off [agent] — the owner turns an agent's ratings on or off (#484 step 11).
        const owner = agentOwnerCap(false);
        if (!owner) { sys("✗ only an agent's owner can turn its ratings on or off — the agent you add with /agent add is yours"); break; }
        const v = (restWords[0] ?? "").toLowerCase();
        const on = v === "on" ? true : v === "off" ? false : undefined;
        const target = pickAgentFor(on === undefined ? restWords[0] : restWords[1]);
        if ("error" in target) { sys(`✗ ${target.error}`); break; }
        const env: Record<string, unknown> = { kind: "agent-ctl", op: "rate", owner, ...(on === undefined ? {} : { on }) };
        pendingAgentCtl.set(target.peerId, Date.now() + 30_000);
        if (!qpeer?.send(target.peerId, env)) { sys(`✗ couldn't reach ${peerLabel(target.peerId)} right now`); break; }
        sys(`asking ${peerLabel(target.peerId)}…`);
        break;
      }
      if (sub === "grant" || sub === "grants" || sub === "revoke" || sub === "update" || sub === "restart") {
        // Owner commands go to the agent as a DIRECT envelope carrying this
        // browser's owner capability — never as chat, which every peer sees.
        const owner = agentOwnerCap(false);
        if (!owner) { sys("✗ this browser isn't the owner of an agent. The agent you add with /agent add is yours — its owner is whoever added it."); break; }
        const parsed = sub === "grant" ? parseGrantArgs(restWords) : sub === "revoke" ? parseRevokeArgs(restWords) : { agent: restWords[0] };
        if ("error" in parsed) { sys(`✗ ${parsed.error}`); break; }
        const target = pickAgentFor(parsed.agent);
        if ("error" in target) { sys(`✗ ${target.error}`); break; }
        const env: Record<string, unknown> = { kind: "agent-ctl", op: sub, owner };
        if (sub === "grant") { const g = parsed as { uses?: number; days?: number }; if (g.uses) env.uses = g.uses; if (g.days) env.days = g.days; }
        if (sub === "revoke") { const r = parsed as { id: string; stop: boolean }; env.id = r.id; env.stop = r.stop; }
        pendingAgentCtl.set(target.peerId, Date.now() + 30_000);
        if (!qpeer?.send(target.peerId, env)) { sys(`✗ couldn't reach ${peerLabel(target.peerId)} right now`); break; }
        sys(`asking ${peerLabel(target.peerId)}…`);
        break;
      }
      if (sub === "fork") {
        const f = parseForkArgs(restWords);
        if ("error" in f) { sys(`✗ ${f.error}`); break; }
        forkAgentHere(f.token, f.name);
        break;
      }
      if (sub !== "add" && sub !== "claude") {
        sys("usage: /agent · /agent add [role] [name] [--ai <provider>] [--model <m>] [--skill <s>] · /agent claude [role] [name] [--ai …] · /agent roles");
        break;
      }
      const req = parseAgentRequest(restWords.join(" "));
      if ("error" in req) { sys(`✗ ${req.error}`); break; }
      const cap = activeRoom.roomId;
      const sig = activeRoom.signalingUrl;
      const owner = agentOwnerCap(true)!;
      const shell = agentShellCommand(cap, req, sig, owner);
      const prompt = agentClaudePrompt(roomUrl(), req, sig, owner);
      // The owner capability never shows on screen (it is in every screen share);
      // the clipboard holds it in full.
      const show = (t: string) => maskCap(hideRoom ? maskCap(t, cap) : t, owner);
      const prov = providerOf(req);
      const who = (req.name ? `${req.role} named ${req.name}` : req.role)
        + (prov && prov.id !== "none" ? ` running on ${prov.id}${req.model ? ` (${req.model})` : ""}` : prov ? " with no AI" : "")
        + (req.skills?.length ? ` that knows ${req.skills.join(", ")}` : "");
      const copied = sub === "claude" ? prompt : shell;
      navigator.clipboard?.writeText(copied).then(
        () => sys(`✓ copied the ${sub === "claude" ? "request for Claude" : "command"} to your clipboard${hideRoom ? " (in full — the room is hidden on screen)" : ""}`),
        () => sys("couldn't reach the clipboard — copy it from above" + (hideRoom ? " after /room show" : "")),
      );
      if (sub === "claude") {
        sys(`To have Claude add a ${who} with no terminal on your side, paste this into your own Claude Code session at https://claude.ai/code :`);
        sys(prov?.key ? `  **You need your own ${prov.key}**, set in that session's environment — not in the room.`
          : "  **It runs on your own Claude plan** (the session's Claude).");
        sys("```\n" + show(prompt) + "\n```");
        // Name the signaling host this room actually uses (the default is
        // build-time: Render when SIGNAL_URL is unset, the self-hosted relay
        // when it is not).
        let sigHost = sig;
        try { sigHost = new URL(sig).host; } catch { /* keep the URL as given */ }
        sys(`  Its cloud environment must allow ${sigHost}, and an agent there lasts only minutes after the chat goes quiet — `
          + `for one that stays, use /agent add on a computer that stays on. Guide: ${AGENT_DOCS_URL}`);
      } else {
        sys(`To add a ${who} to this room, paste this into a terminal on any computer with git and Node 18+:`);
        sys("```\n" + show(shell) + "\n```");
        if (prov?.key) {
          sys(`  **You need your own ${prov.key}.** Set it on that computer first (export ${prov.key}=…). It stays there — never type it into the room.`);
        } else if (prov?.id === "claude") {
          sys("  **You need your own Claude plan:** the claude CLI installed and logged in on that computer.");
        } else if (!prov) {
          sys("  **You need your own AI account on that computer:** the claude CLI logged in (your Claude plan), or ANTHROPIC_API_KEY or DEEPSEEK_API_KEY set there. "
            + "The agent's AI runs on your account, not the room's. Without one the line stops and says how to set it up. Keys never go in the room.");
        }
        sys("  It joins within seconds and stays while that computer is on. Type /agent to see it arrive.");
        if (req.skills?.length) {
          const c = agentCommand(req.role);
          sys(`  Once it's here: /${c} rules shows the rules it follows, /${c} play <move> takes a turn.`);
        }
        sys("  No terminal? /agent claude gives the same request worded for Claude Code.");
      }
      sys("  ⚠ It carries this room's link — whoever you give it to can join the room.");
      sys("  This browser becomes the agent's owner: /agent grant lets someone in another room have a copy of it.");
      break;
    }

    case "qos":
      runQosCommand(arg);
      break;

    case "ps":
      runQosCommand("ps", "/ps");
      break;

    case "kill": {
      const ref = arg.trim();
      if (!ref) { sys("usage: /kill <name|id>"); break; }
      runQosCommand(`kill ${ref}`, "/kill");
      break;
    }

    case "persist": {
      // /persist <selector> to <peer>   — ask peer to also store this item
      // /persist accept <id>            — accept a pending inbound request
      // /persist reject <id>            — discard a pending inbound request
      // /persist list                   — show pending inbound requests
      //
      // Cross-peer redundancy of public room knowledge. The receiver
      // explicitly opts in, so persistence is "by agreement" — the asker
      // requests, the receiver consents. On future startups, the existing
      // consensus probe + supermajority resolution reconciles any drift
      // across the now-redundant copies.
      const pParts = arg.trim().split(/\s+/);
      const sub = (pParts[0] || "list").toLowerCase();
      if (sub === "list" || sub === "") {
        if (pendingPersistRequests.size === 0) {
          sys("no pending persist requests");
          sys("  /persist @<lemma> to <peer>       — ask peer to store the lemma too");
          sys("  /persist currency <name> to <peer> — ask peer to store the currency declaration");
          sys("  /persist accept <id>              — accept an incoming request");
          break;
        }
        sys(`pending persist requests (${pendingPersistRequests.size}):`);
        for (const [id, req] of pendingPersistRequests) {
          const desc = req.kind === "lemma"
            ? `@${req.lemmaName} = ${req.lemmaEntry?.twists ?? "?"}`
            : `currency ${req.currencyEntry?.currency ?? "?"}  (token ${req.currencyToken?.slice(0, 24) ?? "?"}…)`;
          sys(`  ${id.slice(0, 8)}  from ${req.fromName}  →  ${desc}`);
        }
      } else if (sub === "accept") {
        const prefix = pParts[1] ?? "";
        if (!prefix) { sys("usage: /persist accept <id>"); break; }
        let found: PersistRequest | null = null;
        let foundId = "";
        for (const [id, req] of pendingPersistRequests) {
          if (id.startsWith(prefix)) { found = req; foundId = id; break; }
        }
        if (!found) { sys(`no pending request matching '${prefix}'`); break; }
        if (found.kind === "lemma" && found.lemmaName && found.lemmaEntry) {
          const name = found.lemmaName;
          const entry = found.lemmaEntry;
          const existing = lemmaStore.get(name);
          if (existing && existing.twists !== entry.twists) {
            sys(`· refused: you already hold @${name} with different twists (${existing.twists})`);
            sys(`  (the room's consensus probe will resolve this on next join)`);
            break;
          }
          if (!existing) {
            lemmaStore.set(name, entry);
            saveLemmas();
            renderLemmas();
          }
          sys(`· accepted: now persisting @${name} (${entry.twists})`);
        } else if (found.kind === "currency" && found.currencyToken && found.currencyEntry) {
          const tok = found.currencyToken;
          if (!knownCurrencies.has(tok)) {
            knownCurrencies.set(tok, found.currencyEntry);
            saveNotes();
            renderNotes();
          }
          sys(`· accepted: now persisting currency ${found.currencyEntry.currency} (issued by ${found.currencyEntry.issuer})`);
        }
        pendingPersistRequests.delete(foundId);
      } else if (sub === "reject") {
        const prefix = pParts[1] ?? "";
        if (!prefix) { sys("usage: /persist reject <id>"); break; }
        let foundId = "";
        for (const id of pendingPersistRequests.keys()) {
          if (id.startsWith(prefix)) { foundId = id; break; }
        }
        if (!foundId) { sys(`no pending request matching '${prefix}'`); break; }
        pendingPersistRequests.delete(foundId);
        sys(`· rejected persist request ${foundId.slice(0, 8)}`);
      } else if (sub.startsWith("@") || sub === "currency") {
        // Outbound request: /persist <selector> to <peer>
        if (!qpeer) { sys("not connected"); break; }
        const toIdx = pParts.lastIndexOf("to");
        if (toIdx < 1 || toIdx >= pParts.length - 1) {
          sys("usage: /persist <@lemma | currency <name>> to <peer>");
          break;
        }
        const targetName = pParts.slice(toIdx + 1).join(" ").trim();
        const targetId = findPeerByName(targetName);
        if (!targetId) { sys(`unknown peer: '${targetName}'`); break; }

        const reqId = Array.from(crypto.getRandomValues(new Uint8Array(8)))
          .map(b => b.toString(16).padStart(2, "0")).join("");
        const myLabel = myName || (qpeer ? shortId(qpeer.peerId) : "local");
        let payload: Record<string, unknown> | null = null;

        if (sub.startsWith("@")) {
          const name = parseLemmaNameArg(sub);
          const entry = lemmaStore.get(name);
          if (!entry) { sys(`you don't hold ${lemmaRefStr(name)}`); break; }
          payload = {
            kind: "persist-request", id: reqId, persistKind: "lemma",
            fromName: myLabel,
            lemmaName: name, lemmaEntry: entry,
          };
          sys(`· requesting ${targetName} to also persist @${name}`);
        } else {
          // sub === "currency"
          const cname = pParts[1] ?? "";
          if (!cname) { sys("usage: /persist currency <name> to <peer>"); break; }
          // Find the currency entry in knownCurrencies (any token I know with this name).
          let cEntry: KnownCurrency | null = null;
          let cTok = "";
          for (const [tok, e] of knownCurrencies) {
            if (e.currency === cname) { cEntry = e; cTok = tok; break; }
          }
          if (!cEntry) { sys(`unknown currency '${cname}' in this room`); break; }
          payload = {
            kind: "persist-request", id: reqId, persistKind: "currency",
            fromName: myLabel,
            currencyToken: cTok, currencyEntry: cEntry,
          };
          sys(`· requesting ${targetName} to also persist currency ${cname}`);
        }
        if (payload) qpeer.send(targetId, payload);
      } else {
        sys(`unknown subcommand: /persist ${sub}`);
        sys("  /persist @<lemma> to <peer>        — request peer to also persist");
        sys("  /persist currency <name> to <peer> — request peer to also persist");
        sys("  /persist accept <id>               — accept a pending inbound request");
        sys("  /persist reject <id>               — discard a pending inbound request");
        sys("  /persist list                      — show pending requests");
      }
      break;
    }

    case "channel": {
      // /channel listen <name>        — subscribe in this room
      // /channel unlisten <name>      — unsubscribe
      // /channel send <name> <text>   — broadcast a tagged message
      // /channel list                 — show subscriptions
      const cParts = arg.trim().split(/\s+/);
      const sub = (cParts[0] || "list").toLowerCase();
      const name = cParts[1] ?? "";
      if (sub === "chain") { runChainChannel(cParts.slice(1), arg.trim().replace(/^chain\s*/i, ""), sys); break; }
      if (sub === "list" || sub === "") {
        if (channelSubscriptions.size === 0) {
          sys("no channel subscriptions in this room");
          sys("  /channel listen <name>      — subscribe");
          sys("  /channel send <name> <text> — broadcast");
        } else {
          sys(`channel subscriptions (${channelSubscriptions.size}):`);
          for (const n of channelSubscriptions) sys(`  ${n}`);
        }
      } else if (sub === "listen") {
        if (!name) { sys("usage: /channel listen <name>"); break; }
        if (channelSubscriptions.has(name)) { sys(`already listening on '${name}'`); break; }
        channelSubscriptions.add(name);
        saveChannelSubs();
        sys(`· listening on channel '${name}'`);
      } else if (sub === "unlisten") {
        if (!name) { sys("usage: /channel unlisten <name>"); break; }
        if (!channelSubscriptions.has(name)) { sys(`not listening on '${name}'`); break; }
        channelSubscriptions.delete(name);
        saveChannelSubs();
        sys(`· unlistened from channel '${name}'`);
      } else if (sub === "send") {
        const text = cParts.slice(2).join(" ");
        if (!name || !text) { sys("usage: /channel send <name> <text>"); break; }
        if (!qpeer) { sys("not connected"); break; }
        // Tagged broadcast. Receivers without a matching subscription drop it.
        qpeer.broadcast({ kind: "channel-msg", channel: name, payload: text });
        sys(`· sent on channel '${name}': ${text}`);
      } else {
        sys(`unknown subcommand: /channel ${sub}`);
        sys("  /channel [list]              — show subscriptions");
        sys("  /channel listen <name>       — subscribe");
        sys("  /channel unlisten <name>     — unsubscribe");
        sys("  /channel send <name> <text>  — broadcast a tagged message");
        sys("  /channel chain …             — a channel on chain, which outlives the room");
      }
      break;
    }

    case "rhoqu": {
      const src = arg.trim();
      if (src === "package") { openRhoQuPackageUI(dyncapState?.anchor); break; }
      // Subcommands for managing registered on-handlers.
      if (src === "list") {
        if (rhoquHandlers.length === 0) {
          sys("no rhoqu on-handlers registered in this room");
        } else {
          sys(`rhoqu on-handlers (${rhoquHandlers.length}):`);
          for (const h of rhoquHandlers) sys(`  on ${h.channel}(${h.binding}) { … }`);
        }
        break;
      }
      if (src === "clear") {
        if (!commandOptions.directInput) {
          sys("Enter /rhoqu clear directly to remove channel handlers.");
          break;
        }
        const n = rhoquHandlers.length;
        rhoquHandlers.length = 0;
        activeRoom.rhoquHandlers = rhoquHandlers;   // keep RoomContext field in sync
        sys(`cleared ${n} rhoqu on-handler${n === 1 ? "" : "s"}`);
        break;
      }
      if (!src) {
        sys("usage: /rhoqu <source>");
        sys("  /rhoqu list                          — show registered on-handlers");
        sys("  /rhoqu clear                         — drop all on-handlers in this room");
        sys("  /rhoqu package                       — preview, import, or export a process package");
        sys("  process P(lemma) { /qucalc $lemma; } P(@alice);");
        sys("  bind pid /qos start Decision; /qos status $pid;");
        sys("  if has(@met-bob) { /qucalc @met-bob; } else { /qucalc ^v; }");
        sys("  when peers() >= 2 { /qucalc @shared; } else { /qucalc ^v; } — runtime branch");
        sys("  concurrent { /qucalc ^v; /qucalc <>; } — concurrent local branches");
        sys("  on forks(msg) { /qucalc @msg; }      — register a channel-msg handler");
        break;
      }
      if (!commandOptions.directInput) {
        sys("Enter the RhoQu program directly to review and approve it.");
        break;
      }
      const pendingHandlers: RhoQuOnHandler[] = [];
      const rhoCtx: RhoQuContext = {
        hasLemma:  (name) => lemmaStore.has(canonLemma(name)),
        balance:   (currency) => {
          let total = 0;
          for (const n of noteStore.values()) if (n.currency === currency) total += n.denomination;
          return total;
        },
        isCurrencyDeclared: (name) => {
          for (const e of knownCurrencies.values()) if (e.currency === name) return true;
          return false;
        },
        peerCount:    () => peers.size,
        isConnected:  () => qpeer !== null,
        myCurrentSeq: () => dyncapState?.seqByRoom[activeRoom.roomId] ?? 0,
        registerOnHandler: (h) => { pendingHandlers.push(h); },
      };
      let process: RhoFlatProcess;
      try {
        process = rhoquTranspileProcess(src, rhoCtx);
      } catch (e) {
        if (e instanceof RhoQuError) sys(`· ${e.message}`);
        else sys(`· rhoqu parse error: ${String(e)}`);
        break;
      }
      const commandCount = countRhoProcessCommands(process);
      sys("RhoQu IR contains " + commandCount + " commands; runtime branches evaluate at execution.");
      const runtimeSnapshot = (): RhoQuRuntimeSnapshot => {
        const balances: Record<string, number> = Object.create(null);
        for (const note of noteStore.values()) balances[note.currency] = (balances[note.currency] ?? 0) + note.denomination;
        return {
          lemmaNames: [...lemmaStore.keys()].map(canonLemma),
          balances,
          declaredCurrencies: [...knownCurrencies.values()].map((entry) => entry.currency),
          peerCount: peers.size,
          connected: qpeer !== null,
          currentSeq: dyncapState?.seqByRoom[activeRoom.roomId] ?? 0,
        };
      };
      const executionRoom = activeRoom;
      const executionAnchor = dyncapState?.anchor;
      const executionPeer = qpeer;
      const canDispatch = () =>
        activeRoom === executionRoom && dyncapState?.anchor === executionAnchor && qpeer === executionPeer;
      const report = (text: string): void => {
        if (rooms.get(executionRoom.roomId) !== executionRoom) return;
        const visibleRoom = activeRoom;
        setActiveRoom(executionRoom);
        try { addMessage("", text, "system"); } finally { setActiveRoom(visibleRoom); }
      };
      const run = async (): Promise<void> => {
        const plan = formatRhoQuProcess(process);
        const handlerSource = pendingHandlers.length ? "\n\nChannel handler source:\n" + src : "";
        if (!(await confirmDialog("Review RhoQu program", plan + handlerSource, "Run program", true))) return;
        if (!canDispatch()) throw new Error("RhoQu execution context changed");
        rhoquHandlers.push(...pendingHandlers);
        const results = await executeRhoProcessAsync(process, async (command, { binding }) => {
          if (!canDispatch()) throw new Error("RhoQu execution context changed");
          if (!allowsRhoQuCommand(command, "approved")) {
            throw new Error("command requires direct entry outside RhoQu");
          }
          if (binding && !rhoquCommandProducesId(command)) {
            throw new Error("this command does not return a bindable ID");
          }
          if (/^\/\s*qos(?:\s|$)/i.test(command)) {
            const id = await runQosCommand(command.replace(/^\/\s*qos\s*/i, ""), "/qos", canDispatch);
            return id ? { lines: [], id } : { lines: [] };
          }
          let id: string | undefined;
          const lines = handleCommand(command.trim(), { recordId: (value) => { id = value; } });
          return id ? { lines, id } : { lines };
        }, {
          strictBindings: true,
          evaluateWhen: (condition, env) => {
            if (!canDispatch()) throw new Error("RhoQu execution context changed");
            return evaluateRhoQuRuntimeCondition(condition, env, runtimeSnapshot());
          },
        });
        const dispatched = results.filter((result) => result.ok).length;
        for (const result of results) {
          if (!result.ok) report("· RhoQu: " + result.error);
        }
        report("· RhoQu: " + dispatched + "/" + results.length + " dispatched"
          + (pendingHandlers.length ? ", " + pendingHandlers.length + " channel handlers registered" : ""));
      };
      void run().catch((error) => report("· RhoQu: " + String(error)));
      break;
    }

    case "script": {
      // /script cmd1; cmd2; cmd3
      //
      // Sequential command chain — each `;`-separated segment is run
      // through handleCommand exactly as if typed individually. Comments
      // (// prefix on a segment after trimming) are skipped. Errors in
      // one segment don't stop subsequent ones; each segment's output
      // appears in chat in order.
      const segments = arg.split(";").map(s => s.trim()).filter(s => s.length > 0);
      if (segments.length === 0) {
        sys("usage: /script <cmd1>; <cmd2>; <cmd3>");
        sys("  example: /script /grant fork-a; /lemma alice-thinking; /qucalc @alice-thinking");
        sys("  comments: //  (a segment beginning with // is skipped)");
        break;
      }
      let executed = 0;
      let skipped  = 0;
      for (const seg of segments) {
        if (seg.startsWith("//")) { skipped++; continue; }
        const cmdStr = seg.startsWith("/") || seg.startsWith("+") ? seg : "/" + seg;
        try {
          runInput(cmdStr);
          executed++;
        } catch (e) {
          sys(`· script error on '${seg}': ${String(e)}`);
        }
      }
      sys(`· script: ${executed} executed${skipped > 0 ? `, ${skipped} skipped (comments)` : ""}`);
      break;
    }

    case "share": {
      // /share <selector> to <room-prefix>
      // Selectors:
      //   @<lemma-name>            re-declare the lemma in the target room
      //   msg <text>               post a chat-text message into the target room
      //   note <currency> <N>      re-mint a note (target room must hold cap:token-<currency>)
      //
      // The bridge is application-level: we briefly swap activeRoom to the
      // target context and call the existing dispatcher commands there. The
      // target room sees the action exactly as if the user typed it locally.
      const sParts = arg.trim().split(/\s+/);
      const toIdx = sParts.lastIndexOf("to");
      if (toIdx < 1 || toIdx >= sParts.length - 1) {
        sys("usage: /share <selector> to <room-prefix>");
        sys("  selectors: @<lemma>  |  msg <text>  |  note <currency> <N>");
        break;
      }
      const selector  = sParts.slice(0, toIdx).join(" ");
      const targetArg = sParts.slice(toIdx + 1).join(" ");

      // Resolve target room by prefix-match on roomId; reject ambiguous/empty.
      let target: RoomContext | null = null;
      const matches: RoomContext[] = [];
      for (const ctx of rooms.values()) {
        if (ctx.roomId === activeRoom.roomId) continue;
        if (ctx.roomId.startsWith(targetArg) || ctx.roomId === targetArg) matches.push(ctx);
      }
      if (matches.length === 0) { sys(`no other room matches '${targetArg}'`); break; }
      if (matches.length > 1) {
        sys(`ambiguous target '${targetArg}' — matches:`);
        for (const m of matches) sys(`  ${m.roomId}`);
        break;
      }
      target = matches[0];

      // Selector dispatch. We swap activeRoom to the target for the duration
      // of the bridged action, run the same handleCommand path that a local
      // tab would use, then restore. The bridged action lands in the target
      // room with the bridge peer's dyncap chain in *that* room — no new
      // wire kinds, no infrastructure relay.
      const runIn = (ctx: RoomContext, cmd: string): string[] => {
        const prev = activeRoom; setActiveRoom(ctx);
        try { return handleCommand(cmd); } finally { setActiveRoom(prev); }
      };

      if (selector.startsWith("@")) {
        const lemmaName = parseLemmaNameArg(selector);
        const entry = lemmaStore.get(lemmaName);
        if (!entry) { sys(`you don't hold ${lemmaRefStr(lemmaName)} in this room — nothing to share`); break; }
        sys(`· sharing ${lemmaRefStr(lemmaName)} → ${shortId(target.roomId)}`);
        runIn(target, `/lemma ${lemmaArgStr(lemmaName)} ${entry.twists}`);
      } else if (selector.startsWith("msg ")) {
        const text = selector.slice(4);
        sys(`· sharing chat → ${shortId(target.roomId)}`);
        // Direct chat envelope; this is the only path that doesn't reuse a
        // dispatcher command (because chat doesn't have one). Send it raw
        // through the target room's qpeer if connected.
        if (target.qpeer) {
          target.qpeer.broadcast({ kind: "chat", text });
          // Also reflect into the target's local chat log so the bridge peer
          // sees what they sent.
          const prev = activeRoom; setActiveRoom(target);
          try { addMessage("", text, "self"); } finally { setActiveRoom(prev); }
        } else {
          sys(`  · target room not connected — message not sent`);
        }
      } else if (selector.startsWith("note ")) {
        const noteParts = selector.slice(5).trim().split(/\s+/);
        const currency = noteParts[0];
        const N = parseInt(noteParts[1] ?? "", 10);
        if (!currency || isNaN(N) || N < 1) {
          sys("usage: /share note <currency> <N> to <room-prefix>");
          break;
        }
        sys(`· minting ${currency} ${N} in ${shortId(target.roomId)} (requires target to hold cap:token-${currency})`);
        runIn(target, `/note grant ${currency} ${N}`);
      } else {
        sys(`unknown selector: '${selector}'`);
        sys("  selectors: @<lemma>  |  msg <text>  |  note <currency> <N>");
        sys("  example: /share @met-bob to 02460246");
      }
      break;
    }

    case "room": {
      const rParts = arg.trim().split(/\s+/);
      const sub = (rParts[0] || "list").toLowerCase();
      if (sub === "list" || sub === "") {
        const room = activeRoom.roomId;
        const tw = tokenTwists(room);
        // The transcript is on screen and in any recording of it, so a hidden
        // cap stays hidden here too. `/room ref` is the deliberate way to say it.
        sys(`active room: ${hideRoom ? shortId(room) + "   (hidden — /room ref to print it)" : room}`);
        if (tw) {
          const { pos, neg, gap, balanced } = twistStats(tw);
          sys(`  twists: ${tw.length}  (${pos} pos, ${neg} neg)  gap: ${gap}  ZFA: ${balanced ? "✓" : "✗"}`);
        }
        sys(`joined rooms (${rooms.size}):`);
        for (const ctx of rooms.values()) {
          const active = ctx.roomId === activeRoom.roomId ? " ←" : "";
          const connected = ctx.qpeer ? "  ●" : "";
          const full = hideRoom ? "" : `  ${ctx.roomId}`;
          const named = roomNames.has(ctx.roomId) ? `“${roomNames.get(ctx.roomId)}”  ` : "";
          sys(`  ${named}${shortId(ctx.roomId)}${full}${connected}${active}`);
        }
      } else if (sub === "join") {
        const target = rParts.slice(1).join(" ").trim();
        const roomId = extractRoomCap(target);
        if (!roomId) { sys("usage: /room join <cap:room:…> | <share-url>"); break; }
        // Warn, don't refuse: a room minted before v0.17's Pauli-closure
        // requirement (the public room, cap:room:0521…4721, is one) fails
        // validateCapability yet is exactly what the share link opens — the
        // URL-hash path and connect() both only warn, and the agents
        // "continue" past the same check. Refusing here made the documented
        // public room unjoinable by command while its link worked, which
        // read as "0 peers" with no explanation.
        if (!validateCapability(roomId)) sys(`⚠ room cap is not ZFA-closed (a legacy token?) — joining anyway: ${roomId}`);
        const note = adoptInviteName(roomId, nameFromInvite(target));
        openRoomTab(roomId);
        if (note) sys(note);
        sys(`joined room ${roomDisplayName(roomId)} (switched to new tab)`);
      } else if (sub === "new") {
        // `/room new <name>` names it inline; bare `/room new` asks, like the + ROOM menu.
        const wanted = arg.trim().slice(rParts[0].length).trim();
        const created = (name: string): void => {
          createNamedRoom(name);
          sys(`created room “${name}” (new tab — Copy invite link to bring someone in)`);
        };
        if (wanted) {
          const check = checkRoomName(wanted, roomNames);
          if (check.ok) created(check.name);
          else sys(`⚠ ${check.error}${check.suggestion ? ` Try “${check.suggestion}”.` : ""} — no room was created`);
        } else {
          void roomNameDialog("New room", "Create room").then((name) => { if (name) created(name); });
        }
      } else if (sub === "setup") {
        const verb = (rParts[1] || "").toLowerCase();
        const rest = rParts.slice(2).join(" ").trim();
        const roomId = activeRoom.roomId;
        if (!verb || verb === "edit") {
          roomSetupDialog({ kind: "edit", roomId });
        } else if (verb === "show") {
          sys(`room setup for “${roomDisplayName(roomId)}”:`);
          for (const line of describeSetup(setupOf(roomId))) sys(`  ${line}`);
          sys(`  setup link (holds no room key): ${roomSetupLink(setupOf(roomId))}`);
        } else if (verb === "copy") {
          const url = roomSetupLink(setupOf(roomId));
          void writeClipboard(url).then((copied) => addMessage("", copied
            ? "setup link copied. Anyone who opens it gets a NEW room set up like this one; it can't let them into this room."
            : `copy was refused here; the setup link is ${url}`, "system"));
        } else if (verb === "new") {
          if (!rest) sys("usage: /room setup new <setup link> — opens the new-room dialog with that setup filled in");
          else newRoomFromSetup(rest);
        } else if (verb === "apply") {
          const d = decodeSetup(rest);
          if (!d.ok) { sys(`⚠ ${d.error}`); break; }
          const became = applySetupTo(roomId, d.setup);
          sys("room setup applied: " + describeSetup(d.setup).filter((l) => !l.startsWith("Name:")).join(" · "));
          if (d.dropped.length) sys(`  left out (not understood by this build): ${d.dropped.join(", ")}`);
          if (became) sys(DECIDE_WELCOME);
        } else {
          sys("usage: /room setup [show | copy | new <link> | apply <link>] — no argument opens the setup dialog");
        }
      } else if (sub === "name" || sub === "rename") {
        const wanted = arg.trim().slice(rParts[0].length).trim();
        const roomId = activeRoom.roomId;
        if (wanted) {
          const check = checkRoomName(wanted, roomNames, roomId);
          if (check.ok) renameRoomAndSay(roomId, check.name);
          else sys(`⚠ ${check.error}${check.suggestion ? ` Try “${check.suggestion}”.` : ""} — name unchanged`);
        } else {
          editRoomNameDialog(roomId);
        }
      } else if (sub === "leave") {
        if (rooms.size <= 1) { sys("cannot leave the last room"); break; }
        const leavingId = activeRoom.roomId;
        closeRoomTab(leavingId);
        sys(`left room ${shortId(leavingId)}`);
      } else if (sub === "hide" || sub === "show") {
        setHideRoom(sub === "hide");
        sys(hideRoom
          ? "room capability hidden — out of the address bar, the share row and the sidebar. "
            + "Anyone watching your screen can no longer read it; copy (or /room ref) still shares it."
          : `room capability visible — ${activeRoom.roomId}`);
      } else if (sub === "ref") {
        const target = rParts.slice(1).join(" ").trim();
        const roomId = extractRoomCap(target) || activeRoom.roomId;
        sys(`room: ${roomId}`);
        if (roomNames.has(roomId)) sys(`  name: ${roomNames.get(roomId)}`);
        sys(`  share URL: ${roomUrl(roomId)}`);
      } else {
        sys(`unknown subcommand: /room ${sub}`);
        sys("  /room new [name]                 — mint a fresh room under a name and open it in a new tab");
        sys("  /room name [name]                — rename the active room (no name opens the dialog)");
        sys("  /room setup [show|copy|new|apply] — how this room decides; share it as a link for new rooms");
        sys("  /room list                       — list joined rooms");
        sys("  /room join <cap:room:…|url>      — open a new tab for the named room");
        sys("  /room leave                      — close the active tab");
        sys("  /room ref [cap:room:…]           — print a shareable URL for a room");
        sys("  /room hide | show                — keep the room capability off screen, or put it back");
      }
      break;
    }

    // Room-agent commands (agent.mjs roles). The browser doesn't implement any of
    // these — it relays the command into the room as chat so an agent daemon (a peer)
    // can parse and answer it. Add new role command-prefixes here when you add a role.
    case "facil":
    case "facilitator":
    case "scribe":
    case "skeptic":
    case "observer":
    case "greeter": {
      // An agent cannot know your REV address — it is derived from a key only
      // this browser holds — so anything that needs one has to carry it. A
      // bare `faucet` is the case that matters: being asked "what's your REV
      // address?" by something that could not possibly know it, when the
      // browser knows it perfectly well, is a question that should not be
      // asked. `$me` is resolved here too, so it works in any agent command.
      let relayArg = arg;
      const agentVerb = arg.trim().split(/\s+/)[0]?.toLowerCase() ?? "";
      if ((agentVerb === "faucet" || agentVerb === "testrev") && !arg.trim().slice(agentVerb.length).trim()) {
        const k = loadNodeConfig().key;
        if (k) {
          try { relayArg = `${agentVerb} ${revAddressOf(k)}`; } catch { /* keep the bare form */ }
        } else {
          sys("no deploy key yet, so there is no address to ask for — /rholang key generate first");
          break;
        }
      } else if (/\$me\b/.test(arg)) {
        relayArg = resolveClientTokens(arg, sys);
        // resolveClientTokens quotes it for rholang; an agent wants it bare.
        relayArg = relayArg.replace(/"(1111[1-9A-HJ-NP-Za-km-z]{20,60})"/g, "$1");
      }
      const out = "/" + cmd + (relayArg ? " " + relayArg : "");
      if (qpeer) { continueInOwnTab(); qpeer.broadcast({ kind: "chat", text: out }); }
      sys(`→ relayed to the room's ${cmd} agent(s) — each answers for itself (there may be several, or none). The browser doesn't vouch for any.`);
      break;
    }

    case "password": {
      // Encrypt the current identity (the dyncap seed) under a password and
      // hand back a recovery string. The password is collected via a masked
      // dialog, never inline, so it never touches the chat log or a broadcast.
      if (arg.trim().toLowerCase() === "show") {
        const saved = localStorage.getItem("qos-vault");
        if (saved) { sys("your saved recovery string (keep it private):"); sys(saved); }
        else sys("no recovery string saved yet — run /password to create one");
        break;
      }
      if (!dyncapState) { sys("identity not ready yet — try again in a moment"); break; }
      void (async () => {
        const res = await secureDialog("Set identity password", [
          { label: "Password", type: "password", placeholder: "choose a strong password" },
          { label: "Confirm password", type: "password" },
        ], "Encrypt");
        if (!res) { addMessage("", "password: cancelled", "system"); return; }
        const [pw, confirm] = res;
        if (!pw) { addMessage("", "password was empty — nothing changed", "system"); return; }
        if (pw !== confirm) { addMessage("", "passwords did not match — nothing changed", "system"); return; }
        if (!dyncapState) { addMessage("", "identity not ready", "system"); return; }
        const anchor = dyncapState.anchor;
        const plaintext = JSON.stringify({ v: 1, state: serializeState(dyncapState), name: myName });
        const vault = await encryptVault(pw, plaintext);
        localStorage.setItem("qos-vault", vault);
        addMessage("", "🔐 identity encrypted. Save this recovery string to restore your identity in another browser (re-show later with /password show):", "system");
        addMessage("", vault, "system");
        addMessage("", "⚠ anyone with this string AND your password can become you — keep it private.", "system");
        // Also replicate it into any group I'm a member of (pure p2p), so I can
        // recover with just a handle + password after rejoining — no blob to carry.
        const handle = canonHandle(myName);
        const myGroups = [...groupStore.values()].filter((g) => isMember(g, myPeerId(), anchor));
        if (myGroups.length && handle) {
          const now = Date.now();
          for (const g of myGroups) govPublishVault(g, { handle, anchor, blob: vault, at: now });
          addMessage("", `↪ published to ${myGroups.length} group(s) as handle “${handle}”. In a new browser, join the group's room and run /login ${handle}.`, "system");
        } else if (myGroups.length && !handle) {
          addMessage("", "set a display name first — it's your recovery handle — then re-run /password to publish to your group(s).", "system");
        }
      })();
      break;
    }

    case "login": {
      // Restore a former identity. Two paths, both password-gated via a dialog
      // (never inline): `/login <handle>` fetches the encrypted vault replicated
      // in a joined group (pure p2p — no blob to carry); bare `/login` takes a
      // pasted recovery string (or this browser's saved one). On success the
      // dyncap seed is replaced, group membership re-linked to the restored
      // anchor, and the identity re-announced so peers re-recognize this user.
      const handleArg = canonHandle(arg);
      void (async () => {
        let groupVault: string | null = null;
        if (handleArg) {
          const hits: VaultRecord[] = [];
          for (const g of groupStore.values()) { const v = g.vaults?.[handleArg]; if (v) hits.push(v); }
          if (hits.length === 0) {
            addMessage("", `no identity vault for handle “${handleArg}” in any joined group — join the group's room first, or paste your recovery string with a bare /login.`, "system");
            return;
          }
          hits.sort((a, b) => b.at - a.at);   // newest wins if several groups hold it
          groupVault = hits[0].blob;
        }
        const fields: SecureField[] = groupVault
          ? [{ label: "Password", type: "password" }]
          : [{ label: "Recovery string", type: "textarea", placeholder: "paste your qos-vault:v1:… string (blank = use this browser's saved one)" },
             { label: "Password", type: "password" }];
        const res = await secureDialog(groupVault ? `Restore identity “${handleArg}”` : "Restore identity", fields, "Restore");
        if (!res) { addMessage("", "login: cancelled", "system"); return; }
        const pw = groupVault ? res[0] : res[1];
        const vault = groupVault ?? (res[0].trim() || localStorage.getItem("qos-vault") || "").trim();
        if (!vault) { addMessage("", "no recovery string provided or saved on this browser", "system"); return; }
        if (!looksLikeVault(vault)) { addMessage("", "that doesn't look like a qos-vault:v1:… recovery string", "system"); return; }
        const plaintext = await decryptVault(pw, vault);
        if (!plaintext) { addMessage("", "wrong password or corrupt recovery string", "system"); return; }
        let parsed: { state?: string; name?: string };
        try { parsed = JSON.parse(plaintext) as { state?: string; name?: string }; }
        catch { addMessage("", "recovery string is corrupt", "system"); return; }
        if (!parsed.state) { addMessage("", "recovery string is missing identity data", "system"); return; }
        const restored = await deserializeState(parsed.state, activeRoom.roomId);
        if (!restored) { addMessage("", "recovery string is corrupt (bad seed)", "system"); return; }
        clearPrivateGoalOutput();
        inputHistory.length = 0;
        histIdx = -1;
        histDraft = "";
        discardPending();
        msgInput.value = "";
        palette.hide();
        dyncapState = restored;
        identityEpoch++;
        await Promise.all([...qosCommands.values()].map(q=>q.releaseDevices()));
        for (const ctx of rooms.values()) scheduleIdeation(ctx);
        qosCommands.clear();   // old controllers hold the previous identity
        goalStore = null; goalStoreAnchor = "";   // personal goals are identity-scoped
        refreshSuccessPanel();
        saveDyncap();
        if (typeof parsed.name === "string" && parsed.name.trim()) {
          myName = parsed.name.trim();
          myNameEl.value = myName;
          localStorage.setItem("qos-name", myName);
        }
        localStorage.setItem("qos-vault", vault); // keep it available on this browser too
        reconcileGroups(myPeerId(), restored.anchor);   // re-link my group membership to the restored anchor
        renderPeers();
        if (qpeer) signedBroadcast({ kind: "name", name: myName, qosRecovery: 1 });
        addMessage("", `✓ identity restored — anchor ${restored.anchor.slice(0, 16)}…${myName ? ` (${myName})` : ""}`, "system");
        addMessage("", "peers who knew this identity — and groups you belong to — will re-recognize you as it re-announces.", "system");
      })();
      break;
    }

    case "wiki": {
      handleWikiCommand(arg);
      break;
    }

    case "file":
    case "files": {
      // Verbs, not a feature. Each does one thing and answers in lines, so a
      // room composes its own workflow in a macro body rather than waiting for
      // the workflow it wants to be built. See Media_Libraries.md.
      const fParts = arg.trim().split(/\s+/);
      const fsub = (fParts[0] || "list").toLowerCase();
      const frest = fParts.slice(1).join(" ").trim();

      if(fsub==="proxy"){sys("Private proxy commands must be entered directly, not through shared macros.");break;}

      if (fsub === "list" || fsub === "") {
        const mine = /^--?mine$/i.test(frest);
        const here = /^--?here$/i.test(frest);
        const all = sortEntries(libraryStore.values()).filter((e) => {
          const a = availabilityFor(e.hash);
          if (mine) return a === "held";
          if (here) return a === "held" || a === "here";      // what can be had now
          return true;
        });
        if (all.length === 0) {
          sys(mine ? "you are holding nothing in this room"
            : here ? "nothing in the library can be had right now — no holder is present"
            : "the room's library is empty — /file add");
          break;
        }
        const reachable = all.filter((e) => availabilityFor(e.hash) !== "known"
                                         && availabilityFor(e.hash) !== "gone").length;
        sys(`library — ${all.length} entr${all.length === 1 ? "y" : "ies"}, ${reachable} available now`
          + "  (● you hold · ◉ a peer here holds · ○ no holder present · ⚠ none seen in a week)");
        const thin: LibraryEntry[] = [];
        for (const e of all) {
          const copies = copiesOf(e.hash);
          if (atRisk(copies)) thin.push(e);
          sys("  " + describeEntry(e, availabilityFor(e.hash), fileHolders.get(e.hash)?.size ?? 0)
            + (atRisk(copies) ? "  · only copy" : ""));
        }
        // Nothing here is backed up by anything but other people, so the count
        // of copies is the thing worth saying out loud.
        if (thin.length) {
          const mine = thin.filter((e) => heldFiles.has(e.hash)).length;
          sys(`⚠ ${thin.length} entr${thin.length === 1 ? "y has" : "ies have"} a single copy`
            + (mine ? ` — ${mine} of them only here, so nobody else has it` : "")
            + ". A second copy is somebody running /file get while the first is still reachable.");
        }
        break;
      }

      if (fsub === "get") {
        const target = findEntry(libraryStore.values(), frest);
        if (!target) { sys(frest ? `no single entry matches "${frest}"` : "usage: /file get <hash|name>"); break; }
        if (heldFiles.has(target.hash)) { sys(`you already hold ${target.name}`); break; }
        if (target.size > FETCH_MAX) {
          sys(`${target.name} is ${fmtFileSize(target.size)} — over the ${fmtFileSize(FETCH_MAX)} a fetch will carry today`);
          break;
        }
        // Ask one holder rather than the room: a fetch is between two peers,
        // and asking everyone would be the broadcast this is not.
        const holders = [...(fileHolders.get(target.hash) ?? [])].filter((p) => peers.has(p));
        if (!holders.length) {
          sys(`nobody here is holding ${target.name} — /file holders ${shortHash(target.hash)}`);
          break;
        }
        libraryFetch.want(target.hash, holders[0], target.name);
        break;
      }

      if (fsub === "cancel") {
        const target = frest ? findEntry(libraryStore.values(), frest) : null;
        libraryFetch.cancel(target?.hash);
        if (!frest) sys("cancelled every fetch in flight");
        break;
      }

      if (fsub === "holders") {
        const target = findEntry(libraryStore.values(), frest);
        if (!target) { sys(frest ? `no single entry matches "${frest}"` : "usage: /file holders <hash|name>"); break; }
        const who = [...(fileHolders.get(target.hash) ?? [])];
        sys(`${target.name}  ${shortHash(target.hash)}`);
        if (heldFiles.has(target.hash)) sys("  ● you");
        for (const p of who) sys(`  ◉ ${peerLabel(p)}`);
        if (!who.length && !heldFiles.has(target.hash)) {
          const seen = holderSeen.get(target.hash);
          sys(seen ? `  ○ nobody here now — last seen with a holder ${new Date(seen).toLocaleString()}`
                   : "  ⚠ no holder has ever been seen from this browser");
        }
        break;
      }

      if (fsub === "add") {
        // Pick, hash, keep the bytes, announce the entry. The hash is the name,
        // so adding the same file twice is one entry and needs no arbitration.
        void addFilesToLibrary();
        break;
      }

      if (fsub === "forget") {
        const target = findEntry(libraryStore.values(), frest);
        if (!target) { sys(frest ? `no single entry matches "${frest}"` : "usage: /file forget <hash|name>"); break; }
        forgetLibraryEntry(target);
        break;
      }

      if (fsub === "drop") {
        // Stop holding the bytes; the entry stays, because what the room has is
        // a different fact from what this browser is keeping.
        const target = findEntry(libraryStore.values(), frest);
        if (!target) { sys(frest ? `no single entry matches "${frest}"` : "usage: /file drop <hash|name>"); break; }
        if (!heldFiles.has(target.hash)) { sys(`you are not holding ${target.name}`); break; }
        heldFiles.delete(target.hash);
        saveLibrary();
        announceHeld();
        renderLibrary();
        void dropBytes(target.hash);
        sys(`dropped the bytes for ${target.name} — the entry stays (${shortHash(target.hash)})`);
        break;
      }

      sys(`unknown subcommand: /file ${fsub}`);
      sys("  /file add                  — pick files to hash, hold and index");
      sys("  /file list [--mine|--here] — what the room has; only yours, or only what can be had now");
      sys("  /file get <hash|name>      — fetch it from a holder, verified against its hash");
      sys("  /file holders <hash|name>  — who has these bytes right now");
      sys("  /file cancel [hash|name]   — give up on a fetch");
      sys("  /file drop <hash|name>     — stop holding the bytes, keep the entry");
      sys("  /file forget <hash|name>   — retract the entry (yours to retract for everyone)");
      sys("  /file proxy help           — private revocable file access");
      break;
    }

    case "conn": {
      // What each connection is actually doing. The roster says reachable or
      // not; this says why not, which is the difference between a network that
      // cannot be crossed and one that simply has not finished.
      const p = qpeer;
      if (!p) { sys("not connected to a room"); break; }
      const connArgs = arg.trim().split(/\s+/).filter(Boolean);
      if (connArgs[0]?.toLowerCase() === "connect") {
        const target = connArgs.slice(1).join(" ");
        if (!target) { sys("usage: /conn connect <peer name or id>"); break; }
        const peerId = peers.has(target) ? target : findPeerByName(target);
        if (!peerId) { sys(`peer not found: ${target}`); break; }
        if (peerId === p.peerId) { sys("cannot connect to yourself"); break; }
        p.ensureConnected(peerId);
        sys(`· direct connection requested to ${peerLabel(peerId)}; run /conn to inspect`);
        break;
      }
      const rows = p.connectionReport();
      if (!rows.length) { sys("no peer connections yet"); break; }
      sys(`connections (${rows.length}):`);
      for (const r of rows) {
        sys(`  ${peerLabel(r.peerId).padEnd(14)} channel ${r.channel.padEnd(11)} conn ${r.connection.padEnd(12)} ice ${r.ice}`);
      }
      sys("  channel open is the only one that means you can talk;");
      sys("  ice 'checking' forever = candidates that never pair · 'failed' = no path (/ice test)");
      break;
    }

    case "socket": {
      // POSIX-style sockets over the mesh (docs/connection.md "posix-net") —
      // a prototype. connect(peer, port) reaches another quantum-os peer
      // directly and only: never an arbitrary external host (no browser
      // ever can), and never through the chat flood relay (a socket is
      // point-to-point by definition — see peer.ts's SocketChannelKind).
      // No capability gating yet — anyone can /socket listen or connect.
      if (!qpeer || !posixNet) { sys("not connected to a room"); break; }
      const net = posixNet;
      // accept()/onData/onClose fire later, possibly after the user has
      // switched tabs — capture the room this command was typed in, the same
      // way connect()'s QOSPeer callbacks capture `ctx`, so a background
      // socket event lands in its own room rather than whichever is active.
      const cmdCtx = activeRoom;
      const sParts = arg.trim().split(/\s+/).filter(Boolean);
      const ssub = (sParts[0] || "list").toLowerCase();

      const resolvePeer = (token: string): string | null =>
        token && peers.has(token) ? token : findPeerByName(token);

      const wireSocket = (socket: QosSocket, label: string): void => {
        socketConns.set(socket.connId, socket);
        socket.onData = (payload) => {
          const prev = activeRoom; setActiveRoom(cmdCtx);
          try { addMessage("", `[${socket.connId}] ${label}: ${payload}`, "system"); }
          finally { setActiveRoom(prev); }
        };
        socket.onClose = () => {
          const prev = activeRoom; setActiveRoom(cmdCtx);
          try { socketConns.delete(socket.connId); addMessage("", `[${socket.connId}] closed`, "system"); }
          finally { setActiveRoom(prev); }
        };
      };

      // Explicitly surrender a socket already created by the user, not an
      // active chat transport. After adoption the legacy socket surface no
      // longer retains access to it.
      if(ssub==="device"){
        const [_,conn,process,handle,...extra]=sParts;
        const socket=socketConns.get(conn),controller=qosCommandFor(cmdCtx);
        if(!socket||!controller||!process||!handle||extra.length){sys("usage: /socket device <connection-id> <process> <open-mesh-session>");break;}
        const report=(message:string)=>{
          const prev=activeRoom;setActiveRoom(cmdCtx);
          try{addMessage("",message,"system");}finally{setActiveRoom(prev);}
        };
        const connections=socketConns;
        void controller.attachDevice(process,handle,"mesh-socket",()=>{
          if(connections.get(conn)!==socket)throw Error("socket no longer available");
          connections.delete(conn);socket.onData=null;socket.onClose=null;
          return meshSocketDriver(socket);
        }).then(adopted=>report(adopted?"socket transferred to device session":"device transfer refused"),
          ()=>report("device transfer failed"));
        break;
      }

      if (ssub === "listen") {
        const port = Number(sParts[1]);
        const type: SocketType = sParts[2] === "dgram" ? "dgram" : "stream";
        if (!Number.isInteger(port) || port < 0) { sys("usage: /socket listen <port> [stream|dgram]"); break; }
        const key = `${type}:${port}`;
        if (socketListeners.has(key)) { sys(`already listening on ${key}`); break; }
        const unlisten = net.listen(port, type, (socket, fromPeerId) => {
          const prev = activeRoom; setActiveRoom(cmdCtx);
          try {
            addMessage("", `↳ ${peerLabel(fromPeerId)} connected on ${key}  (conn ${socket.connId})`, "system");
            wireSocket(socket, peerLabel(fromPeerId));
          } finally { setActiveRoom(prev); }
        });
        socketListeners.set(key, { port, type, unlisten });
        sys(`✓ listening on ${key}`);
        break;
      }

      if (ssub === "unlisten") {
        const port = Number(sParts[1]);
        const type: SocketType = sParts[2] === "dgram" ? "dgram" : "stream";
        const key = `${type}:${port}`;
        const l = socketListeners.get(key);
        if (!l) { sys(`not listening on ${key}`); break; }
        l.unlisten();
        socketListeners.delete(key);
        sys(`✓ stopped listening on ${key}`);
        break;
      }

      if (ssub === "connect") {
        const targetToken = sParts[1] ?? "";
        const port = Number(sParts[2]);
        const type: SocketType = sParts[3] === "dgram" ? "dgram" : "stream";
        const targetId = resolvePeer(targetToken);
        if (!targetId || !Number.isInteger(port)) { sys("usage: /socket connect <peer> <port> [stream|dgram]"); break; }
        const label = peerLabel(targetId);
        sys(`connecting to ${label}:${port} (${type})…`);
        void net.connect(targetId, port, type).then((socket) => {
          const prev = activeRoom; setActiveRoom(cmdCtx);
          try {
            wireSocket(socket, label);
            addMessage("", `✓ connected to ${label}:${port} — conn ${socket.connId}`, "system");
          } finally { setActiveRoom(prev); }
        }).catch((e: Error) => {
          const prev = activeRoom; setActiveRoom(cmdCtx);
          try { addMessage("", `✗ ${label}:${port} — ${e.message}`, "system"); }
          finally { setActiveRoom(prev); }
        });
        break;
      }

      if (ssub === "send") {
        const connId = sParts[1] ?? "";
        const text = sParts.slice(2).join(" ");
        const socket = socketConns.get(connId);
        if (!socket || !text) { sys("usage: /socket send <connId> <text>"); break; }
        if (!socket.send(text)) sys("✗ send failed — channel not open");
        break;
      }

      if (ssub === "close") {
        const connId = sParts[1] ?? "";
        const socket = socketConns.get(connId);
        if (!socket) { sys(`no open socket ${connId}`); break; }
        socket.close();
        socketConns.delete(connId);
        sys(`✓ closed ${connId}`);
        break;
      }

      if (ssub === "list") {
        sys(`listening (${socketListeners.size}):`);
        for (const { port, type } of socketListeners.values()) sys(`  ${type}:${port}`);
        sys(`open sockets (${socketConns.size}):`);
        for (const s of socketConns.values()) sys(`  ${s.connId}  ${peerLabel(s.peerId)}:${s.port} (${s.type})`);
        break;
      }

      sys(`unknown subcommand: /socket ${ssub}`);
      sys("  /socket listen <port> [stream|dgram]        — accept inbound connections");
      sys("  /socket unlisten <port> [stream|dgram]      — stop accepting them");
      sys("  /socket connect <peer> <port> [stream|dgram] — open a socket to a mesh peer");
      sys("  /socket send <connId> <text>                 — send over an open socket");
      sys("  /socket close <connId>                       — close it");
      sys("  /socket list                                 — listeners + open sockets");
      break;
    }

    case "reset": {
      // A fresh start for this browser's *connection identity*, without the
      // Android-Chrome site-settings dance. The common case: after a /login
      // recovery or a half-cleared storage, this browser is on a peerId that
      // other peers TOFU-pinned to a now-stale dyncap anchor, so they show it
      // as a hex id or "contested" and refuse its signed envelopes. Minting a
      // fresh peerId and dropping this browser's own TOFU pins makes everyone
      // re-recognise it cleanly on the next join.
      //
      //   /reset            — fresh peerId + drop TOFU pins. Identity, name,
      //                       groups and vault are all kept.
      //   /reset identity   — ALSO a brand-new dyncap seed: you rejoin as a
      //                       different person. Room content is untouched.
      const hard = /^(identity|hard|all)$/i.test(arg.trim());
      void (async () => {
        const ok = await confirmDialog(
          hard ? "New identity for this browser?" : "Reset this browser's connection identity?",
          hard
            ? "This browser gets a brand-new identity (a new dyncap seed) and a new peer ID, then reloads.\n\n"
              + "You rejoin as a different person: your name, your standing, and any group membership tied to your identity are left behind. An encrypted vault you saved still matches only its original identity.\n\n"
              + "Room content — lemmas, notes, polls, macros — is NOT touched."
            : "This browser gets a fresh peer ID and forgets which dyncap anchors it has seen, then reloads.\n\n"
              + "Your identity, name, groups and vault are all kept — peers just re-recognise you cleanly. Use this when peers show you as a hex id, or as ⚠ / contested, after an identity change.",
          hard ? "New identity" : "Reset",
        );
        if (!ok) { addMessage("", "reset: cancelled", "system"); return; }
        try {
          sessionStorage.removeItem("qos-peer-id");
          for (const k of Object.keys(localStorage)) {
            if (k.startsWith("qos-peer-lease:") || k.startsWith("qos-dyncap-chains-")) localStorage.removeItem(k);
            if (hard && k === "qos-dyncap-state") localStorage.removeItem(k);
          }
        } catch { /* storage off — nothing to clear, reload still helps */ }
        addMessage("", "reset — reloading…", "system");
        setTimeout(() => location.reload(), 150);
      })();
      sys(hard ? "reset identity: confirm in the dialog…" : "reset: confirm in the dialog…");
      break;
    }

    case "version":
    case "build": {
      // Asked constantly while debugging a room, and answered until now only by
      // a line at the foot of the sidebar, below everything, behind a drawer on
      // a phone. "Which build are you on" needs an answer you can type.
      sys(`quantum-os ${__APP_VERSION__} · build ${__APP_BUILD__}`);
      sys(`  signaling  ${activeRoom.signalingUrl}`);
      sys(`  rnode      ${loadNodeConfig().url}`);
      sys(`  webrtc     ${webrtcMissing() ? "MISSING — this browser cannot connect to anyone" : "available"}`);
      sys("  https://github.com/rhovision-org/quantum-os");
      break;
    }

    case "ice": {
      // Whether two peers can connect at all is decided here, and it is the one
      // piece of the room that no amount of retrying can substitute for: two
      // peers behind symmetric NAT have no direct path, and only a relay makes
      // one.
      const iParts = arg.trim().split(/\s+/).filter(Boolean);
      const isub = (iParts[0] || "list").toLowerCase();

      if (isub === "list" || isub === "") {
        const list = iceServersFor(stunUrlEl.value.trim());
        sys(`ice servers (${list.length}):`);
        for (const srv of list) {
          const urls = Array.isArray(srv.urls) ? srv.urls.join(", ") : srv.urls;
          sys(`  ${urls}${srv.username ? "   (with credentials)" : ""}`);
        }
        sys(`  auto relay: ${autoTurnEnabled() ? "on — a short-lived Cloudflare TURN credential is fetched at every connect" : "off (/ice auto on)"}`);
        const last = (() => { try { return localStorage.getItem(ICE_TEST_KEY); } catch { return null; } })();
        if (last) { sys("last test:"); sys("```\n" + last + "\n```"); }
        if (!list.some((srv) => String(srv.urls).includes("turn:")) && !autoTurnEnabled()) {
          sys("  no relay (turn:) — two peers behind restrictive NAT cannot connect without one");
          sys("  /ice auto on   ·   /ice turn turn:host:3478 <user> <pass>   ·   /ice test  to see what your network allows");
        }
        break;
      }

      if (isub === "auto") {
        const on = (iParts[1] ?? "").toLowerCase();
        if (on !== "on" && on !== "off") { sys(`auto relay is ${autoTurnEnabled() ? "on" : "off"} — /ice auto on|off`); break; }
        if (on === "on") localStorage.removeItem(ICE_AUTO_KEY); else localStorage.setItem(ICE_AUTO_KEY, "off");
        sys(`✓ auto relay ${on} — reconnect for it to take effect (Disconnect, then Connect)`);
        if (on === "off") sys("  calls between peers who can't form a direct connection will have no video until you add your own /ice turn");
        break;
      }

      if (isub === "turn" || isub === "stun") {
        // Never broadcast (see the exclusion list in send()): a TURN entry
        // carries a username and password, and the qlf envelope would have
        // carried them to everyone in the room along with the command.
        const url = iParts[1];
        if (!url || !url.startsWith(isub + ":")) { sys(`usage: /ice ${isub} ${isub}:host:port` + (isub === "turn" ? " <user> <pass>" : "")); break; }
        const entry: RTCIceServer = isub === "turn"
          ? { urls: url, username: iParts[2] ?? "", credential: iParts[3] ?? "" }
          : { urls: url };
        const list = loadIceServers().filter((srv) => srv.urls !== url);
        saveIceServers([...list, entry]);
        sys(`✓ added ${url} — reconnect for it to take effect (Disconnect, then Connect)`);
        if (isub === "turn") sys("  a relay carries your traffic; DTLS keeps it unreadable, but it passes through that machine");
        break;
      }

      if (isub === "last") {
        const last = (() => { try { return localStorage.getItem(ICE_TEST_KEY); } catch { return null; } })();
        if (last) sys("```\n" + last + "\n```");
        else sys("no test on this device yet — /ice test");
        break;
      }

      if (isub === "reset") { saveIceServers(null); sys("ice servers back to the default (stun only) — reconnect to apply"); break; }

      if (isub === "test") {
        // Ask the network what it will give us. Only a relay candidate answers
        // "can I reach somebody whose network is as awkward as mine". Probed
        // with the SAME servers a real connect would use — including the
        // auto-fetched relay, if on — so "relay ✓/✗" answers "will MY next
        // call actually cross a hard NAT", not just "is a STUN server up".
        sys("gathering candidates… (5 seconds)");
        const iceCtx = activeRoom;
        void (async () => {
          const seen = new Set<string>();
          let pc: RTCPeerConnection | null = null;
          try {
            const autoTurn = await fetchAutoTurn(signalUrlEl.value.trim() || DEFAULT_SIGNAL);
            pc = new RTCPeerConnection({ iceServers: [...iceServersFor(stunUrlEl.value.trim()), ...autoTurn] });
            pc.createDataChannel("probe");
            pc.onicecandidate = (e) => {
              if (!e.candidate) return;
              const type = /\btyp (\w+)/.exec(e.candidate.candidate)?.[1];
              if (type) seen.add(type);
            };
            await pc.setLocalDescription(await pc.createOffer());
            // Stop as soon as the browser says it has finished, rather than
            // always waiting the full five seconds.
            const done = new Promise<void>((r) => {
              const t = setTimeout(r, 5000);
              pc!.onicegatheringstatechange = () => {
                if (pc!.iceGatheringState === "complete") { clearTimeout(t); r(); }
              };
            });
            await done;
          } catch (e) {
            // Never end without an answer: a test that fails silently is worse
            // than no test, because it looks like the network is the problem.
            inRoom(iceCtx, () => {
              addMessage("", `✗ the test itself failed: ${(e as Error)?.message ?? String(e)}`, "system");
              addMessage("", "  this browser refused to open a connection at all — which is itself the answer", "system");
            });
            return;
          } finally {
            pc?.close();
          }
          const kinds = [...seen];
          // One message, not five: a single block survives a scroll, copies in
          // one gesture, and cannot be half-lost.
          const report = [
            `candidates: ${kinds.join(", ") || "none"}`,
            kinds.includes("host") ? "host ✓ same machine or same LAN" : "host ✗ no host candidate, which is unusual",
            kinds.includes("srflx") ? "srflx ✓ STUN answered: reachable from outside this NAT"
                                    : "srflx ✗ STUN did not answer; a firewall may be blocking UDP",
            kinds.includes("relay") ? "relay ✓ a TURN server is available, so even a hard NAT can be crossed"
                                    : "relay ✗ no TURN, so a peer behind a restrictive NAT cannot be reached (/ice turn …)",
          ].join("\n");
          try { localStorage.setItem(ICE_TEST_KEY, report); } catch { /* not worth failing over */ }
          inRoom(iceCtx, () => {
            addMessage("", "```\n" + report + "\n```", "system");
            addMessage("", "  /ice last  shows this again — paste it to whoever is helping", "system");
          });
        })();
        break;
      }

      sys(`unknown subcommand: /ice ${isub}`);
      sys("  /ice list                          — what a connection may use");
      sys("  /ice auto on|off                   — the default relay, fetched fresh per connect (on by default)");
      sys("  /ice stun stun:host:3478           — add a STUN server");
      sys("  /ice turn turn:host:3478 <u> <p>   — add your own relay instead, for networks direct connection cannot cross");
      sys("  /ice test                          — what your network actually allows");
      sys("  /ice last                          — show the last test again");
      sys("  /ice reset                         — back to the default");
      break;
    }

    case "record": {
      // Local, and deliberately not a broadcast of its own output: the recorder
      // tells the room itself, on start and on stop.
      recorder.toggle();
      break;
    }

    case "render":
    case "animate": {
      // Open an animation of THIS room: its perspectives (peers, you included)
      // bound to the shared room closure, their closures (lemmas), and groups —
      // the QLF / ER=EPR picture applied to the live room. Snapshot at open time.
      const roomLabel = activeRoom.roomId.replace(/^cap:room:/, "").slice(0, 8);
      const trim = (s: string) => s.slice(0, 24);
      const selfLabel = trim(myName || "me");
      const peerLabels = [...peers]
        .map((p) => trim(peerNames.get(p) || p.replace(/^cap:peer:/, "").slice(0, 8)))
        .slice(0, 48);
      const lemmaLabels = [...lemmaStore.keys()].map(trim).slice(0, 64);
      const chanLabels = [...channelSubscriptions].map(trim).slice(0, 24);
      const url = new URL("render.html", location.href);
      url.searchParams.set("room", roomLabel);
      url.searchParams.set("self", selfLabel);
      if (peerLabels.length) url.searchParams.set("peers", peerLabels.join("\n"));
      if (lemmaLabels.length) url.searchParams.set("lemmas", lemmaLabels.join("\n"));
      if (chanLabels.length) url.searchParams.set("channels", chanLabels.join("\n"));
      url.searchParams.set("groups", String(groupStore.size));
      const win = window.open(url.href, "_blank", "noopener");
      if (!win) {
        sys("couldn't open the animation — allow pop-ups for this site, then retry /render");
      } else {
        sys(`rendering room ${roomLabel} — ${peerLabels.length + 1} perspective(s), ` +
            `${lemmaLabels.length} closure(s), ${groupStore.size} group(s). Snapshot; re-run to refresh.`);
      }
      break;
    }

    case "rholang": {
      // Talk to an RChain node: run a program, or sign and submit one. A room is
      // ephemeral; a deploy is not. `eval` and `deploy` take their program from
      // the lines that follow, so a multi-line program needs no escaping.
      const parts2 = arg.trim().split(/\s+/);
      const sub = (parts2[0] ?? "").toLowerCase();
      const rest = arg.trim().slice(sub.length).trim();
      const cfg = loadNodeConfig();

      switch (sub) {
        case "":
        case "help": {
          for (const l of RHOLANG_HELP) sys(l);
          break;
        }

        case "status": {
          sys(`asking ${cfg.url}…`);
          void (async () => {
            try {
              const st = await nodeStatus(cfg);
              sys(`✓ rnode ${st.version?.node ?? "?"} (api ${st.version?.api ?? "?"})`);
              sys(`  network ${st.networkId ?? "?"} · shard ${st.shardId ?? "?"} · peers ${st.peers ?? 0}`);
              sys(`  latest block ${st.latestBlockNumber ?? "?"} · min phlo price ${st.minPhloPrice ?? "?"}`);
              if (st.shardId && st.shardId !== cfg.shard) {
                sys(`  ⚠ your shard is "${cfg.shard}" but rnode is "${st.shardId}" — deploys will be rejected`);
                sys(`    fix with /rholang shard ${st.shardId}`);
              }
            } catch (e) {
              sys(`✗ cannot reach ${cfg.url} — ${(e as Error)?.message ?? e}`);
              sys("  is rnode running, and is --api-host set so it listens for the browser?");
            }
          })();
          break;
        }

        case "explain": {
          // One verb for the question, wherever it is asked from: the button and
          // the command reach the same place, and the phrasing of the question
          // lives in one spot rather than in a prefill.
          const body = rest.trim().replace(/^(eval|deploy)\b\s*/, "");
          const mode2: "eval" | "deploy" = /^deploy\b/.test(rest.trim()) ? "deploy" : "eval";
          if (body) explainRholang(mode2, body, true);
          else editRholang(mode2, "", false, true);
          break;
        }

        case "show":
        case "echo": {
          // Show what would actually be sent, and run nothing. A program is
          // rewritten before it leaves the browser — wrapped so `return` and the
          // powerbox are in scope, and for a deploy also forwarded onto a public
          // name — and until now none of that was visible. What you sign should
          // not be something you have never seen.
          const mode: "eval" | "deploy" = /^deploy\b/.test(rest.trim()) ? "deploy" : "eval";
          const body = rest.trim().replace(/^(eval|deploy)\b\s*/, "");
          if (body) echoRholang(mode, body);
          else editRholang(mode === "deploy" ? "deploy" : "eval", "", true);
          break;
        }

        case "eval":
        case "deploy": {
          // A program given inline runs as typed — that keeps `/rholang eval
          // return!(42)` scriptable. With nothing after the verb, open the
          // editor rather than printing help at someone who asked to write code.
          if (rest) runRholangProgram(sub, rest);
          else editRholang(sub, "");
          break;
        }

        case "locker": {
          // Where the locker is. Installing publishes it to the uri derived
          // from your own key, so the address is known before the deploy is
          // sent and nothing has to be read back to learn it.
          if (rest === "install") {
            if (!cfg.key) { sys("no key — /rholang key generate first"); break; }
            sys("installing the locker…");
            sys("  its uri is minted by the registry, so it comes back as the deploy's answer");
            void (async () => {
              const r = await deployTerm(cfg, installProgram());
              addMessage("", (r.ok ? "✓ " : "✗ ") + r.message, "system");
              if (!r.ok || r.resultNonce === undefined) return;
              const fresh = await readResultsFresh(cfg, r.resultNonce, 40);
              const uri = fresh && fresh.startsWith("rho:id:") ? fresh : undefined;
              if (!uri) { addMessage("", "  deployed, but no uri came back yet — /rholang read, then /rholang locker <uri>", "system"); return; }
              saveNodeConfig({ ...loadNodeConfig(), locker: uri });
              addMessage("", `✓ locker at ${uri}`, "system");
            })();
            break;
          }
          if (rest) { saveNodeConfig({ ...cfg, locker: rest }); sys(`✓ locker set to ${rest}`); break; }
          if (cfg.locker) sys(`locker ${cfg.locker}`);
          else {
            const fromGroup = lockerFromGroups();
            sys(fromGroup ? `no locker of your own — using ${fromGroup.group}'s (local annotation): ${fromGroup.uri}`
                          : "no locker set");
          }
          sys("  /rholang locker <uri>    — point at one somebody installed");
          sys("  /rholang locker install  — publish one at the uri your key derives");
          break;
        }

        case "register":
        case "bind":
        case "resolve":
        case "record":
        case "grant": {
          // Being in a group is enough to reach the group's locker. A member
          // should not have to be handed a uri out of band that the group
          // already knows, so an unset local locker falls back to one a group
          // you belong to has recorded — named, so it is never a silent
          // substitution of somebody else's directory for your own.
          const groupLocker = lockerFromGroups();
          // Every locker verb is its own deploy. `deployerId` exists only
          // inside one, and a facet reached through the registry answers the
          // first call in a program and nothing after it (rholo#21) — so
          // one verb per program is the shape either way.
          const locker = cfg.locker ?? groupLocker?.uri;
          if (!locker) {
            sys("no locker — /rholang locker <uri>, or /rholang locker install");
            sys("  a group can carry one for its members: /gov locker rho:id:…");
            break;
          }
          if (!cfg.locker && groupLocker) sys(`using ${groupLocker.group}'s locker (local annotation)  ${groupLocker.uri}`);
          if (!cfg.key)    { sys("no key — /rholang key generate first"); break; }
          const a = rest.split(/\s+/).filter(Boolean);
          let program: string | null = null;
          if (sub === "register") {
            program = registerProgram(locker, revAddressOf(cfg.key));
            sys(`registering ${revAddressOf(cfg.key)}`);
          } else if (sub === "bind") {
            if (a.length < 2) sys("usage: /rholang bind <name> <uri>");
            else program = bindProgram(locker, a[0], a.slice(1).join(" "));
          } else if (sub === "resolve") {
            if (!a[0]) sys("usage: /rholang resolve <name>");
            else program = resolveProgram(locker, a[0]);
          } else if (sub === "record") {
            program = readProgram(locker);
          } else if (sub === "grant") {
            if (!a[0]) sys("usage: /rholang grant <name>  — a write-only cap for that one name");
            else program = grantProgram(locker, a[0]);
          }
          if (program) runRholangProgram("deploy", program);
          break;
        }

        case "macros": {
          for (const l of listRholangMacros().split("\n")) sys(l);
          sys("  use one in a program: /rholang eval  with $name(…) call sites in it");
          sys("  or on its own:        /rholang macro <name> <args…>");
          break;
        }

        case "macro": {
          // The bare form: the whole program is one macro. A `term`-typed
          // argument (the rho:gov:* maps) needs the program form instead,
          // because this form splits on whitespace.
          if (!rest) { sys("usage: /rholang macro <name> <args…>   ·   /rholang macros to list them"); break; }
          try {
            const x = expandBareMacro(`/rholang macro ${rest}`);
            if (x.kind === "help") { for (const l of RHOLANG_HELP) sys(l); break; }
            if (x.kind === "list") { for (const l of listRholangMacros().split("\n")) sys(l); break; }
            if (x.kind === "result") { sys(x.text); break; }   // a local read: answered here
            runRholangProgram(x.kind === "rholang" && x.mode === "eval" ? "eval" : "deploy", x.source);
          } catch (e) { sys(`✗ ${(e as Error)?.message ?? e}`); }
          break;
        }

        case "powerbox":
        case "names": {
          sys("declared for you in every program — send to these, read the answer on return:");
          sys("");
          sys("```\n" + powerboxSpec("deploy").join("\n") + "\n```");
          sys("");
          sys("These answer under eval too. What eval cannot give you is a deploy's own");
          sys("identity — rho:rchain:deployId and deployerId are unbound there.");
          break;
        }

        case "read": {
          // Answers "my deploy has not reported yet". The value stays where it
          // was written until something reads it, so there is no window to miss
          // and nothing is lost by collecting it later.
          if (!cfg.key) { sys("no key — /rholang key generate first"); break; }
          const target = rest.trim().replace(/^@/, "").replace(/^"|"$/g, "");
          void (async () => {
            try {
              if (target) {
                const values = await readName(cfg, target);
                if (values.length) { for (const v of values) addMessage("", "  → " + v, "system"); return; }
                addMessage("", `  nothing at @"${target}" yet — no block carries that deploy so far, which can take minutes`, "system");
                return;
              }
              // No target: the deployer's own record. It carries its nonce, so a
              // value from an earlier deploy can be told apart from this one's.
              const rec = await readResultRecord(cfg);
              // What nonce the record should be at if the last deploy reported:
              // the tracked one, else the local counter's last write.
              const expected = lastDeployNonce ?? ((cfg.resultNonce ?? 1) - 1);
              if (rec.value != null) {
                addMessage("", "  → " + rec.value, "system");
                if (rec.nonce != null && rec.nonce < expected) {
                  addMessage("", `  ⚠ that is from an earlier deploy — the record is at nonce ${rec.nonce}, your last deploy wrote ${expected}`, "system");
                  const fate = lastDeploySig ? await deployFate(cfg, lastDeploySig).catch(() => null) : null;
                  if (fate?.errored) {
                    addMessage("", `  ✗ your last deploy ran in block ${fate.blockNumber} and errored (cost ${fate.cost ?? "?"}) — it sent nothing to \`return\``, "system");
                    if (fate.systemDeployError) addMessage("", `     ${fate.systemDeployError}`, "system");
                  } else if (fate) {
                    addMessage("", `  it ran in block ${fate.blockNumber} without sending to \`return\` — check the program actually \`return!\`s`, "system");
                  } else {
                    addMessage("", `  its block may not be in yet (can take minutes) — /rholang read again later`, "system");
                  }
                }
                return;
              }
              // Empty is ambiguous — waiting, or errored and never coming. Ask the block.
              const fate = lastDeploySig ? await deployFate(cfg, lastDeploySig).catch(() => null) : null;
              if (fate?.errored) addMessage("", `  ✗ that deploy ran in block ${fate.blockNumber} and errored (cost ${fate.cost ?? "?"}) — it sent nothing to return`, "system");
              else if (fate) addMessage("", `  nothing at your record — it ran in block ${fate.blockNumber} without sending to return`, "system");
              else addMessage("", `  nothing at your record yet — no block carries that deploy so far, which can take minutes`, "system");
            } catch (e) {
              addMessage("", "✗ " + ((e as Error)?.message ?? e), "system");
            }
          })();
          break;
        }

        case "nonce": {
          // The counter beside the key is a convenience; the slot is the truth.
          // They part company when the same key deploys from a second browser.
          void (async () => {
            const n = await syncResultNonce(cfg).catch(() => null);
            addMessage("", n === null ? "  no record yet — /rholang register, or deploy once"
                                      : `  record is at nonce ${n}; next write uses ${n + 1}`, "system");
          })();
          break;
        }

        case "config": {
          for (const l of describeNodeConfig(cfg)) sys("  " + l);
          break;
        }

        case "rnode":
        case "node": {           // `node` still answers; everything says rnode
          if (!rest) { sys(`rnode ${cfg.url}`); break; }
          saveNodeConfig({ ...cfg, url: rest });
          sys(`✓ rnode set to ${rest}`);
          break;
        }

        case "shard": {
          if (!rest) { sys(`shard ${cfg.shard}`); break; }
          saveNodeConfig({ ...cfg, shard: rest });
          sys(`✓ shard set to ${rest}`);
          break;
        }

        case "phlo": {
          const [limitTxt, priceTxt] = rest.split(/\s+/);
          const limit = Number(limitTxt);
          if (!limitTxt || !Number.isFinite(limit) || limit <= 0) {
            sys(`phlo limit ${cfg.phloLimit}, price ${cfg.phloPrice}   (set with /rholang phlo <limit> [price])`);
            break;
          }
          const price = priceTxt ? Number(priceTxt) : cfg.phloPrice;
          if (!Number.isFinite(price) || price <= 0) { sys("✗ phlo price must be a positive number"); break; }
          saveNodeConfig({ ...cfg, phloLimit: limit, phloPrice: price });
          sys(`✓ phlo limit ${limit}, price ${price}`);
          break;
        }

        case "key": {
          if (!rest || rest.toLowerCase() === "show") {
            // The REV address, not the public key: the address is what a wallet
            // funds and what a deploy is pre-charged against, so it is the one
            // you can act on. The public key answers no question you have here.
            sys(cfg.key ? `address ${revAddressOf(cfg.key)}` : "no deploy key — /rholang key generate, or /rholang key <hex>");
            break;
          }
          if (rest.toLowerCase() === "generate") {
            // handleCommand answers in lines, so the question is asked without
            // blocking it: the dialog resolves later and finishes the work.
            void (async () => {
              if (cfg.key && !(await confirmDialog("Replace the deploy key?",
                  "The existing one is not recoverable, and anything registered under it stays there.",
                  "Replace it"))) {
                addMessage("", "cancelled — key unchanged", "system");
                return;
              }
              const k = generateDeployKey();
              try {
                await setDeployKey(k);
                saveNodeConfig(loadNodeConfig());
              } catch (e) {
                addMessage("", `✗ could not store the deploy key: ${(e as Error)?.message ?? e}`, "system");
                return;
              }
              addMessage("", "✓ deploy key generated (stored in this browser only)", "system");
              addMessage("", `  address ${revAddressOf(k)}`, "system");
              addMessage("", "  it holds no REV until a wallet funds it — a deploy from an unfunded key fails at pre-charge", "system");
            })();
            break;
          }
          if (rest.toLowerCase() === "forget") {
            void (async () => {
              try {
                await clearDeployKey();
                saveNodeConfig(loadNodeConfig());
                addMessage("", "✓ deploy key removed from this browser", "system");
              } catch (e) {
                addMessage("", `✗ could not remove the deploy key: ${(e as Error)?.message ?? e}`, "system");
              }
            })();
            break;
          }
          try {
            const addr = revAddressOf(rest);
            void (async () => {
              try {
                await setDeployKey(rest.trim().replace(/^0x/, ""));
                saveNodeConfig(loadNodeConfig());
                sys("✓ deploy key set (stored in this browser only)");
                sys(`  address ${addr}`);
                sys("  it holds no REV until a wallet funds it — a deploy from an unfunded key fails at pre-charge");
              } catch (e) {
                sys(`✗ could not store the deploy key: ${(e as Error)?.message ?? e}`);
              }
            })();
          } catch {
            sys("✗ not a secp256k1 secret key — expected 32 bytes of base16");
          }
          break;
        }

        default:
          sys(`unknown: /rholang ${sub}  — try /rholang help`);
      }
      break;
    }

    default: {
      // A custom agent may announce a role the browser has no dedicated case
      // for (e.g. heckler). `/ask` already routes to it; direct `/<role>` does
      // too, as long as that peer is in the live roster — never a stale cache.
      const presentAgents = [...peerAgents].filter(([id]) => peers.has(id));
      const target = liveAgentTarget(presentAgents, peerNames, cmd);
      if (target) {
        if (!qpeer) { sys("not connected — connect first"); break; }
        const out = `/${target.command}${arg.trim() ? " " + arg.trim() : ""}`;
        continueInOwnTab();
        qpeer.broadcast({ kind: "chat", text: out });
        const who = target.name && target.name.toLowerCase() !== target.role
          ? `${target.name} (${target.role})`
          : `the room's ${target.role} agent(s)`;
        sys(`→ relayed to ${who} — each answers for itself (there may be several, or none). The browser doesn't vouch for any.`);
        break;
      }
      sys(`unknown command: /${cmd}  (type /help for list)`);
    }
  }

  return lines;
}

// ---------------------------------------------------------------------------
// Connect
// ---------------------------------------------------------------------------

/**
 * Can this browser peer at all?
 *
 * `RTCPeerConnection` missing is not a network problem and no relay, retry or
 * reload touches it: a browser without WebRTC cannot reach anybody, ever. It is
 * usually a privacy extension, a disabled setting, or an in-app browser — a
 * link opened inside a chat app rather than in a browser — and each of those
 * has a different fix, so the message names all three.
 */
function webrtcMissing(): boolean {
  return typeof RTCPeerConnection === "undefined";
}

async function connect(): Promise<void> {
  if (webrtcMissing()) {
    addMessage("", "✗ this browser has no WebRTC (RTCPeerConnection is missing), so it cannot connect to anybody here.", "system");
    addMessage("", "  · a privacy extension or shield blocking WebRTC — allow it for this site", "system");
    addMessage("", "  · WebRTC disabled in the browser's own settings", "system");
    addMessage("", "  · an in-app browser (a link opened inside a chat or mail app) — open it in Chrome, Firefox or Safari instead", "system");
    setStatus("disconnected", "no WebRTC in this browser");
    return;
  }
  if (qpeer) {
    await qosCommands.get(activeRoom.roomId)?.releaseDevices();
    qpeer.disconnect();
    setQpeer(null);
    posixNet?.close();
    setPosixNet(null);
    socketListeners.clear();
    socketConns.clear();
    peers.clear();
    peerNames.clear();
    renderPeers();
    if (isUiActive()) {
      paintComposer(false);
      connectBtn.textContent = "Connect";
    }
    setStatus("disconnected", "Not connected");
    return;
  }

  // Capture the room being connected. All this QOSPeer's callbacks
  // operate against this context regardless of which tab the user is
  // looking at when the callback fires; setActiveRoom(ctx) at callback
  // entry temporarily redirects the module-level state aliases so
  // mutations land in this room, and DOM-touching code further guards
  // with isUiActive() so the visible tab isn't disturbed.
  const ctx = activeRoom;
  const roomId = ctx.roomId;
  const signalingUrl = signalUrlEl.value.trim() || DEFAULT_SIGNAL;
  ctx.signalingUrl = signalingUrl;
  const stunUrl = stunUrlEl.value.trim();

  setStatus("connecting", "connecting… (first connect may take ~30s to wake server)");
  connectBtn.textContent = "Disconnect";
  // Guard the gap below: fetchAutoTurn awaits an HTTP round trip, and qpeer
  // stays null (the `if (qpeer)` guard above is the only re-entrancy check)
  // until setQpeer(newPeer) at the very end of this function — a second click
  // during that window would pass the guard and start a duplicate connection.
  connectBtn.disabled = true;
  connectLineBtn.disabled = true;
  const autoTurn = await fetchAutoTurn(signalingUrl);
  connectBtn.disabled = false;
  connectLineBtn.disabled = false;

  // Forward-declared: the QOSPeer config below references `net` from its
  // onSocketChannelOpen/onSocketMessage callbacks, but those only ever fire
  // after connect() returns — by which point `net` (built just below, from
  // `newPeer` itself) is assigned. See docs/connection.md "posix-net".
  let net: PosixNet;
  // Silent signaling resumes do not repeat the fresh-join handshake. Reuse
  // its negotiated ready envelope as a bounded request to replay author history.
  // v1 peers that only offer once still understand it (no unknown chat kind).
  const JOURNAL_REPAIR_INTERVAL = 5_000;
  const receivedJournal = new Map<string, number>();
  let repairTimer: ReturnType<typeof setTimeout> | undefined;
  const negotiatedRecovery = new Set<string>();
  const offeredJournal = new Map<string, number>();
  const offeringJournal = new Set<string>();
  const remoteRecoveryReady = new Set<string>();
  const confirmedRecovery = new Set<string>();
  const offerJournal = (peerId: string) => {
    if (!negotiatedRecovery.has(peerId) || !remoteRecoveryReady.has(peerId)) return;
    confirmedRecovery.add(peerId);
    const now = Date.now();
    if (offeringJournal.has(peerId) || now - (offeredJournal.get(peerId) ?? -Infinity) < JOURNAL_REPAIR_INTERVAL) return;
    const author = ctx.dyncapChains.get(peerId);
    if (!author || author.contested) return;
    const identity = dyncapState;
    const qos = qosCommandFor(ctx);
    if (!qos) return;
    offeredJournal.set(peerId, now);
    offeringJournal.add(peerId);
    void Promise.all([signQueue, qos.ownJournalForPeer()]).then(([, events]) => {
      const current = ctx.dyncapChains.get(peerId);
      if (ctx.qpeer !== newPeer || dyncapState !== identity ||
          !confirmedRecovery.has(peerId) || !current || current.contested ||
          current.anchor !== author.anchor || events?.length === 0) return;
      newPeer.send(peerId, { kind: "qos-journal-sync", events });
    }).catch(() => { /* An unreadable local journal cannot supply history. */ })
      .finally(() => offeringJournal.delete(peerId));
  };
  const newPeer = new QOSPeer({
    signalingUrl,
    roomId,
    iceServers: [...iceServersFor(stunUrl), ...autoTurn],
    onSignalingOpen() {
      const prev = activeRoom; setActiveRoom(ctx);
      try {
        setStatus("connected", connectedLabel());
        if (isUiActive()) {
          paintComposer(true);
          toggleSidebar(false);
        }
        renderPeers();
        // Log the join only once per room. onSignalingOpen also fires on every
        // signaling reconnect (e.g. a backgrounded tab dropped by the server's
        // heartbeat), so logging here unconditionally floods the room with
        // "joined room" lines. The persistent connected status already reflects
        // reconnects.
        if (!ctx.hasJoinedOnce) {
          addMessage("", `joined room ${shortId(roomId)}`, "system");
          ctx.hasJoinedOnce = true;
        }
        openProbeWindow();
        // Wait one interval so the original pairing's offer/receive budget
        // has expired. One repair round per reconnect, no periodic flooding.
        if (repairTimer !== undefined) clearTimeout(repairTimer);
        if (confirmedRecovery.size > 0) {
          repairTimer = setTimeout(() => {
            repairTimer = undefined;
            if (ctx.qpeer !== newPeer) return;
            for (const id of confirmedRecovery) {
              if (ctx.dyncapChains.get(id)?.contested !== false || !newPeer.isReachable(id)) continue;
              newPeer.send(id, {kind: "qos-recovery-ready", version: 1});
              offerJournal(id);
            }
          }, JOURNAL_REPAIR_INTERVAL + 250);
        }
        scheduleIdeation(ctx);
      } finally { setActiveRoom(prev); }
    },
    onSignalingClose() {
      if (repairTimer !== undefined) { clearTimeout(repairTimer); repairTimer = undefined; }
      stopIdeationTimer(ctx);
      const prev = activeRoom; setActiveRoom(ctx);
      try {
        setStatus("connecting", "reconnecting…");
        if (isUiActive()) {
          msgInput.disabled = true;
          sendBtn.disabled = true;
        }
      } finally { setActiveRoom(prev); }
    },
    onSignalingError(message) {
      // The server refused something. Into the room, not only the console —
      // "rate limit exceeded" or "older build" is a thing to read, not argue about.
      const prev = activeRoom; setActiveRoom(ctx);
      try { addMessage("", `⚠ signaling: ${message}`, "system"); }
      finally { setActiveRoom(prev); }
    },
    async onMessage(from, data, direct=false) {
      const prev = activeRoom; setActiveRoom(ctx);
      const scopeEpoch = identityEpoch;
      const scopeCurrent = (): boolean => rooms.get(ctx.roomId) === ctx && identityEpoch === scopeEpoch;
      try {
      if (!ctx.syncBudget.admit(from, data)) {
        if (boundedSyncKind((data as { kind?: string } | null)?.kind)) {
          const now = Date.now();
          let byPeer = syncThrottleNoted.get(ctx);
          if (!byPeer) syncThrottleNoted.set(ctx, byPeer = new Map());
          if (now - (byPeer.get(from) ?? 0) >= 60_000) {
            byPeer.set(from, now);
            if (isUiActive()) addMessage("", `  · sync throttled from ${peerLabel(from)} (rate or size limit reached)`, "system");
          }
        }
        return;
      }
      // Hearing from a peer is proof it is present. A peer reached only over
      // the flood relay (no direct channel — common for an agent that is a
      // ring neighbor of someone else) never fires onChannelOpen, and if a
      // flap removed it from the roster nothing re-adds it: onPeerJoined only
      // fires on a signaling join/list, which does not repeat while signaling
      // stays up. Result: "the agent replies but is not listed." So a message
      // from an untracked peer puts it (back) on the roster. renderPeers marks
      // it ⚠ only if isReachable is also false, so a relay-reachable agent
      // shows normally.
      if (from && from !== qpeer?.peerId && !peers.has(from)) {
        const pend = pendingLeaves.get(from);
        if (pend !== undefined) { clearTimeout(pend); pendingLeaves.delete(from); }
        peers.add(from);
        if (!peerSeenAt.has(from)) peerSeenAt.set(from, Date.now());
        renderPeers();
      }
      if (typeof data === "object" && data !== null) {
        const d = data as Record<string, unknown>;
        // The overlay's own liveness beacon (peer.ts's periodic flood, kept
        // for isReachable) — nothing to do here, receiving it at all is the
        // point (it updates lastHeardVia inside peer.ts before this fires).
        if (d.kind === "presence") return;
        if (d.kind === "agent-ctl-reply") { onAgentCtlReply(from, d); return; }
        if (d.kind === "name") {
          const status = await verifyDyncapIfPresent(from, d); if (!scopeCurrent()) return; setActiveRoom(ctx);
          const nm = String(d.name ?? "");
          if (status.startsWith("  · refused")) {
            // A display name is cosmetic — anyone can `/name` anything, and the
            // dyncap chain never owned it. Refusing to *show* a name because the
            // chain is contested (a /login recovery, a reused peerId) just left
            // the peer as a permanent hex id and the room unusable with them.
            // So apply the label and flag it — but skip the parts that DO trust
            // the chain: the agent pin, and reconcileGroups (which would move
            // group membership / delegations onto this peerId).
            if (nm.trim()) {
              peerNames.set(from, `${nm} ⚠`);
              lastKnownNames.set(from, `${nm} ⚠`);
              renderPeers();
              announceJoin(from);
            }
            addMessage("", `${peerLabel(from)} ${status.trim()} — showing its claimed name with ⚠; treat its identity as unverified`, "system");
            return;
          }
          // A legacy or unsigned name is never an opt-in to recovery traffic.
          if (d.qosRecovery === 1 && d.dyncap && ctx.qpeer === newPeer &&
              ctx.dyncapChains.get(from)?.contested === false) {
            if (!negotiatedRecovery.has(from)) {
              negotiatedRecovery.add(from);
              // Acknowledge only after verification. The remote must have seen
              // our name before it can acknowledge us; do not race the async
              // name verifier with a journal on the other transport path.
              // Unsigned by design: a compatibility signal, not authorization.
              // Journal and checkpoint contents are verified independently.
              newPeer.send(from, {kind: "qos-recovery-ready", version: 1});
            }
            offerJournal(from);
          }
          peerNames.set(from, nm);
          if (nm.trim()) lastKnownNames.set(from, nm);   // sticky cache — survives flaps so the label persists across reconnects
          if (typeof d.agent === "string" && d.agent.trim()) {
            peerAgents.set(from, d.agent.trim());
            qpeer?.dataOnly.add(from);
            // Always keep a direct link to an AI agent regardless of ring
            // position — pins every agent-tagged peer in the room, not
            // specifically "yours"; there's no way from this envelope alone
            // to tell whose agent it is.
            qpeer?.pinNeighbor(from);
          } else {
            peerAgents.delete(from);
            qpeer?.dataOnly.delete(from);
            qpeer?.unpinNeighbor(from);
          }
          // Stamp/reconcile this identity's anchor onto any group membership, so a
          // member returning on a new browser (same anchor, new peerId) is re-linked.
          reconcileGroups(from, (d.dyncap as DyncapField | undefined)?.anchor);
          renderPeers();
          if (nm.trim()) announceJoin(from);   // real name → show "<name> joined" now (else the timeout shows the id)
          if (status) addMessage("", `${peerLabel(from)} ${status.trim()}`, "system");
          return;
        }
        if (d.kind === "qlf") {
          const cmdStr = String(d.cmd ?? "");
          const argStr = String(d.arg ?? "");
          const pLines = d.lines as string[];
          addMessage(from, `/${cmdStr}${argStr ? " " + argStr : ""}`, "peer", peerLabel(from));
          for (const line of pLines) addMessage("", line, "system");
          sessionLog.push({ who: peerLabel(from), cmd: cmdStr, arg: argStr, summary: pLines[0] ?? "" });
          // Keep each peer's latest proposed history so /coupling can cut the room
          // along what people actually contributed (see actionProposals).
          if (cmdStr === "qlf-action") {
            const ptw = parseSymbolicTwists(argStr.trim());
            if (ptw && ptw.length) actionProposals.set(from, { twists: ptw, at: Date.now() });
          }
          return;
        }
        if (d.kind === "cap-grant") {
          const who = peerLabel(from);
          addMessage(from, `/grant ${String(d.label ?? "")}`, "peer", who);
          addMessage("", `  ${String(d.token ?? "")}`, "system");
          addMessage("", `  run /zfa ${String(d.token ?? "")} to verify`, "system");
          return;
        }
        if (d.kind === "lemma") {
          const status = await verifyDyncapIfPresent(from, d); if (!scopeCurrent()) return; setActiveRoom(ctx);
          if (status.startsWith("  · refused")) {
            addMessage(from, `/lemma ${String(d.name ?? "")}`, "peer", peerLabel(from));
            addMessage("", status, "system");
            return;
          }
          const name = canonLemma(String(d.name ?? ""));
          if (isRetracted("lemma", name)) return;                  // tombstoned — don't heal back
          const twists = String(d.twists ?? "").trim();
          const cap = d.cap ? String(d.cap) : undefined;
          const text = d.text ? canonLemma(String(d.text)) : undefined;
          const decision = d.decision === true;
          const who = peerLabel(from);
          const dyncap = (d.dyncap as DyncapField | undefined);
          // Lemmas are content-addressed by name. First-write-wins: if we
          // already have @name with different twists, refuse the new claim
          // and surface the disagreement; the consensus probe will catch up.
          // `text` is cosmetic — first-write-wins, not part of this check.
          const existing = lemmaStore.get(name);
          if (existing && existing.twists !== twists) {
            addMessage(from, `/lemma ${lemmaArgStr(name)} ${twists}`, "peer", who);
            addMessage("", `  ⚠ refused: ${lemmaRefStr(name)} already declared with different twists (${existing.twists})`, "system");
            return;
          }
          if (existing && existing.twists === twists) {
            // Idempotent re-broadcast, silent — but a later decision flag on an
            // existing name is worth keeping (cosmetic, first-write-wins by name).
            if (decision && !existing.decision) {
              existing.decision = true;
              saveLemmas();
              renderLemmas();
            }
            return;
          }
          if (name && twists) {
            lemmaStore.set(name, { twists, who, cap, dyncap, decision: decision || undefined,
              text: text && text !== name ? text : undefined });
            if (decision) {
              // A decision is a plain act in the transcript; the lemma and its
              // capability are the Expert view of the same thing.
              addMessage(from, `recorded a decision: “${text ?? name}”`, "peer", who);
              addMessage("", `  ✓ decision saved for the room${dyncap ? `  [signed seq=${dyncap.seq}]` : ""}`, "system");
            } else {
              addMessage(from, `/lemma ${text ?? lemmaArgStr(name)}${text ? "" : ` ${twists}`}`, "peer", who);
              addMessage("", `  ${lemmaRefStr(name)} registered from ${who}${text ? `  “${text}”` : ""}${cap ? `  [cap: ${cap}]` : ""}${dyncap ? `  [signed seq=${dyncap.seq}]` : ""}`, "system");
            }
            saveLemmas();
            renderLemmas();
          }
          return;
        }
        if (d.kind === "lemma-request") {
          const name = canonLemma(String(d.name ?? ""));
          const fromName = String(d.fromName ?? peerLabel(from));
          addMessage(from, `requests ${lemmaRefStr(name)}`, "peer", fromName);
          if (lemmaStore.has(name)) {
            addMessage("", `  · you hold ${lemmaRefStr(name)} — type /pass ${lemmaArgStr(name)} ${fromName} to transfer`, "system");
          }
          return;
        }
        if (d.kind === "lemma-pass") {
          const name = canonLemma(String(d.name ?? ""));
          const twists = String(d.twists ?? "").trim();
          const cap = d.cap ? String(d.cap) : undefined;
          const who = peerLabel(from);
          if (name && twists) {
            lemmaStore.set(name, { twists, who, cap });
            saveLemmas();
            renderLemmas();
            addMessage(from, `passes ${lemmaRefStr(name)}`, "peer", who);
            addMessage("", `  · ${lemmaRefStr(name)} received from ${who}${cap ? `  [cap: ${cap}]` : ""}`, "system");
            if (cap) addMessage("", `  · run /zfa ${cap} to verify`, "system");
          }
          return;
        }
        if (d.kind === "note-declare") {
          const status = await verifyDyncapIfPresent(from, d); if (!scopeCurrent()) return; setActiveRoom(ctx);
          if (status.startsWith("  · refused")) {
            addMessage(from, `/note declare ${String(d.currency ?? "")}`, "peer", peerLabel(from));
            addMessage("", status, "system");
            return;
          }
          const currency = String(d.currency ?? "");
          const token    = String(d.token ?? "");
          const who      = peerLabel(from);
          const dyncap   = (d.dyncap as DyncapField | undefined);
          addMessage(from, `/note declare ${currency}`, "peer", who);
          const parsed = parseNoteLabel(token);
          const valid  = parsed?.kind === "token" && parsed.currency === currency && validateCapability(token);
          if (!valid) {
            addMessage("", `  · refused: malformed currency authority token`, "system");
            return;
          }
          if (!knownCurrencies.has(token)) {
            knownCurrencies.set(token, { currency, token, issuer: who, dyncap });
            saveNotes();
            renderNotes();
          }
          addMessage("", `  · ${who} issues ${currency}  authority: ${token}${dyncap ? `  [signed seq=${dyncap.seq}]` : ""}`, "system");
          return;
        }
        if (d.kind === "note-grant") {
          const currency = String(d.currency ?? "");
          const N        = Number(d.denomination ?? 0);
          const who      = peerLabel(from);
          addMessage(from, `/note grant ${currency} ${N}`, "peer", who);
          addMessage("", `  · ${who} minted ${currency} ${N}`, "system");
          return;
        }
        if (d.kind === "note-pass") {
          const currency = String(d.currency ?? "");
          const N        = Number(d.denomination ?? 0);
          const token    = String(d.token ?? "");
          const who      = peerLabel(from);
          // Validate format and balance before accepting.
          const parsed = parseNoteLabel(token);
          const valid  = parsed?.kind === "note" && parsed.currency === currency
                       && noteDenomination(token) === N && validateCapability(token);
          if (!valid) {
            addMessage(from, `passes ${currency} ${N}`, "peer", who);
            addMessage("", `  · refused: malformed or unbalanced note token`, "system");
            return;
          }
          noteStore.set(token, { token, currency, denomination: N, receivedFrom: who });
          // Absorb a terms cache if the note is stamped: the passed text must
          // hash to the stamp baked in the token (self-verifying). The issuer's
          // dyncap-signed note-series, when present/synced, is authoritative and
          // overrides this. We don't overwrite an already-known series.
          if (parsed.series && typeof d.terms === "string" && !seriesTerms.has(currency)) {
            const t = String(d.terms);
            if (termsHash8(t) === parsed.series) {
              seriesTerms.set(currency, { seriesKey: currency, baseCurrency: parsed.baseCurrency, termsHash: parsed.series, terms: t, issuer: "(unconfirmed)" });
            }
          }
          saveNotes();
          renderNotes();
          addMessage(from, `passes ${currency} ${N}`, "peer", who);
          addMessage("", `  · received ${currency} ${N} from ${who}${parsed.series ? "  · 📜 terms " + parsed.series : ""}`, "system");
          if (parsed.series && seriesTerms.has(currency)) addMessage("", `    terms: ${seriesTerms.get(currency)!.terms}  (/note accept ${currency} to agree)`, "system");
          addMessage("", `    ${token}`, "system");
          return;
        }
        if (d.kind === "note-redeem") {
          const currency = String(d.currency ?? "");
          const N        = Number(d.denomination ?? 0);
          const token    = String(d.token ?? "");
          const who      = peerLabel(from);
          addMessage(from, `redeems ${currency} ${N}`, "peer", who);
          const parsed = parseNoteLabel(token);
          const valid  = parsed?.kind === "note" && parsed.currency === currency
                       && noteDenomination(token) === N && validateCapability(token);
          if (!valid) {
            addMessage("", `  · refused: malformed or unbalanced note token`, "system");
            return;
          }
          // Issuance is on the BASE currency; a stamped note (USD~hash) is still
          // issued by whoever issues USD.
          if (!currencyTokens.has(parsed.baseCurrency)) {
            addMessage("", `  · refused: you don't issue ${parsed.baseCurrency}`, "system");
            return;
          }
          const receipt = mintReceipt(currency, N);
          const myLabel = myName || (qpeer ? shortId(qpeer.peerId) : "local");
          redemptionsHonored.set(token, { token, currency, denomination: N, redeemer: who, at: Date.now() });
          saveNotes();
          renderNotes();
          const ok = qpeer?.send(from, { kind: "note-receipt", currency, denomination: N, token: receipt, original: token, issuer: myLabel });
          if (!ok) {
            addMessage("", `  · receipt minted but could not deliver — peer unreachable`, "system");
            return;
          }
          addMessage("", `  · honored: ${currency} ${N} for ${who}`, "system");
          addMessage("", `    receipt: ${receipt}`, "system");
          return;
        }
        if (d.kind === "note-receipt") {
          const currency = String(d.currency ?? "");
          const N        = Number(d.denomination ?? 0);
          const token    = String(d.token ?? "");
          const issuer   = String(d.issuer ?? peerLabel(from));
          const parsed = parseNoteLabel(token);
          const valid  = parsed?.kind === "receipt" && parsed.currency === currency
                       && noteDenomination(token) === N && validateCapability(token);
          if (!valid) {
            addMessage(from, `sends receipt`, "peer", issuer);
            addMessage("", `  · refused: malformed receipt token`, "system");
            return;
          }
          receiptStore.set(token, { token, currency, denomination: N, issuer });
          saveNotes();
          renderNotes();
          addMessage(from, `issues receipt for ${currency} ${N}`, "peer", issuer);
          addMessage("", `  · ${currency} ${N} redemption honored by ${issuer}`, "system");
          addMessage("", `    ${token}`, "system");
          return;
        }
        if (d.kind === "note-series") {
          const status = await verifyDyncapIfPresent(from, d); if (!scopeCurrent()) return; setActiveRoom(ctx);
          if (status.startsWith("  · refused")) return;
          const seriesKey    = String(d.seriesKey ?? "");
          const baseCurrency = String(d.baseCurrency ?? "");
          const termsHash    = String(d.termsHash ?? "");
          const terms        = String(d.terms ?? "");
          // Self-consistency: the series id must be base~hash and the stamp must
          // commit to exactly these terms.
          if (!seriesKey || !baseCurrency || !termsHash || !terms) return;
          if (termsHash8(terms) !== termsHash || seriesKey !== `${baseCurrency}~${termsHash}`) return;
          // Issuer authority: if we know who issues baseCurrency, the sender's
          // verified anchor must match (like the lemma-retract author check).
          const senderAnchor = dyncapChains.get(from)?.anchor;
          const known = [...knownCurrencies.values()].find((c) => c.currency === baseCurrency);
          if (known?.dyncap && senderAnchor && known.dyncap.anchor !== senderAnchor) return;
          const dyncap = d.dyncap as DyncapField | undefined;
          const prev = seriesTerms.get(seriesKey);
          // A signed declaration is authoritative; overwrite an unconfirmed cache.
          if (!prev || prev.issuer === "(unconfirmed)") {
            seriesTerms.set(seriesKey, { seriesKey, baseCurrency, termsHash, terms, issuer: peerLabel(from), dyncap });
            saveNotes();
            renderNotes();
            addMessage(from, `📜 terms for ${seriesKey}`, "peer", peerLabel(from));
            addMessage("", `  · ${terms}`, "system");
          }
          return;
        }
        if (d.kind === "sync-series") {
          const raw = d.entries;
          if (!Array.isArray(raw)) return;
          let added = 0;
          for (const e of raw as Array<Record<string, unknown>>) {
            const seriesKey    = String(e.seriesKey ?? "");
            const baseCurrency = String(e.baseCurrency ?? "");
            const termsHash    = String(e.termsHash ?? "");
            const terms        = String(e.terms ?? "");
            if (!seriesKey || !terms) continue;
            if (termsHash8(terms) !== termsHash || seriesKey !== `${baseCurrency}~${termsHash}`) continue;
            const prev = seriesTerms.get(seriesKey);
            if (prev && prev.issuer !== "(unconfirmed)") continue;
            seriesTerms.set(seriesKey, { seriesKey, baseCurrency, termsHash, terms, issuer: String(e.issuer ?? peerLabel(from)), dyncap: e.dyncap as DyncapField | undefined });
            added++;
          }
          if (added > 0) { saveNotes(); renderNotes(); }
          return;
        }
        if (d.kind === "sync-lemmas") {
          const raw = d.entries;
          if (!Array.isArray(raw)) return;
          if (ignoredForSync.has(from)) {
            addMessage("", `  · dropped sync-lemmas from ${peerLabel(from)} (ignored: losing observer)`, "system");
            return;
          }
          const entries = raw as Array<{ name?: string; twists?: string; who?: string; cap?: string; dyncap?: DyncapField; event?: boolean; decision?: boolean; text?: string }>;
          const who = peerLabel(from);
          // Record observations for the probe window even when we also apply.
          // Pair with sync-currencies if it arrives in the same handshake.
          const observed: typeof entries=[];
          const canAdd=syncStoreBudget(lemmaStore);
          let added = 0;
          let addedEvents = 0;
          let limited = false;
          for (const e of entries) {
            const name   = canonLemma(String(e.name ?? ""));
            const twists = String(e.twists ?? "").trim();
            if (!name || !twists) continue;
            if (isRetracted("lemma", name)) continue;
            const tw = resolveLemmaToBytes(twists);
            if (!tw || !achievesZfa(tw)) continue;
            if(lemmaStore.has(name)){observed.push({...e,name,twists});continue;}
            const text = e.text ? canonLemma(String(e.text)) : undefined;
            const entry={ twists, who: e.who || who.slice(0,256), cap: e.cap, dyncap: e.dyncap,
              event: e.event, decision: e.decision || undefined,
              text: text && text !== name ? text : undefined };
            if(!canAdd(name,entry)){limited=true;continue;}
            lemmaStore.set(name,entry);
            observed.push({...e,name,twists});
            added++;
            if (e.event) addedEvents++;
          }
          if(probe.open&&observed.length)recordSyncObservations(from,observed,[]);
          if(limited)noteSyncLimit(ctx,"lemma");
          if (added > 0) {
            saveLemmas();
            renderLemmas();
            addMessage(from, `sync`, "peer", who);
            const evNote = addedEvents === added ? " (discovered events)" : addedEvents ? ` (${addedEvents} events)` : "";
            addMessage("", `  · synced ${added} lemma${added === 1 ? "" : "s"} from ${who}${evNote}`, "system");
          }
          return;
        }
        if (d.kind === "sync-currencies") {
          const raw = d.entries;
          if (!Array.isArray(raw)) return;
          if (ignoredForSync.has(from)) {
            addMessage("", `  · dropped sync-currencies from ${peerLabel(from)} (ignored: losing observer)`, "system");
            return;
          }
          const entries = raw as Array<{ currency?: string; token?: string; issuer?: string; dyncap?: DyncapField }>;
          const who = peerLabel(from);
          const observed: typeof entries=[];
          const canAdd=syncStoreBudget(knownCurrencies);
          let added = 0;
          let limited = false;
          for (const e of entries) {
            const currency = String(e.currency ?? "").trim();
            const token    = String(e.token    ?? "").trim();
            if (!currency || !token) continue;
            const parsed = parseNoteLabel(token);
            if (!parsed || parsed.kind !== "token" || parsed.currency !== currency) continue;
            if (!validateCapability(token)) continue;
            if(knownCurrencies.has(token)){observed.push({...e,currency,token});continue;}
            const entry={currency,token,issuer:e.issuer||who.slice(0,256),dyncap:e.dyncap};
            if(!canAdd(token,entry)){limited=true;continue;}
            knownCurrencies.set(token,entry);
            observed.push({...e,currency,token});
            added++;
          }
          if(probe.open&&observed.length)recordSyncObservations(from,[],observed);
          if(limited)noteSyncLimit(ctx,"currency");
          if (added > 0) {
            saveNotes();
            renderNotes();
            addMessage(from, `sync`, "peer", who);
            addMessage("", `  · synced ${added} currenc${added === 1 ? "y" : "ies"} from ${who}`, "system");
          }
          return;
        }
        if (d.kind === "state-discrepancy") {
          await verifyDyncapIfPresent(from, d); if (!scopeCurrent()) return; setActiveRoom(ctx);
          const storeName = String(d.storeName ?? "");
          const key       = String(d.key       ?? "");
          const obsRaw    = d.observations;
          const observations = Array.isArray(obsRaw) ? obsRaw as Array<{ peers: string[]; count: number; weight: number }> : [];
          const winnerLeader = observations[0];
          const tally = winnerLeader
            ? `weight ${winnerLeader.weight} vs ${observations.slice(1).map(o => o.weight).join(", ")} · ${winnerLeader.count} vs ${observations.slice(1).map(o => o.count).join(", ")} peers`
            : "no observations";
          addMessage(from, `⚠ discrepancy on ${storeName}/${key}`, "peer", peerLabel(from));
          if (d.winner === null || d.winner === undefined) {
            addMessage("", `  · contested by ${peerLabel(from)} (no supermajority); ${tally}`, "system");
          } else {
            addMessage("", `  · supermajority winner declared by ${peerLabel(from)}; ${tally}`, "system");
          }
          return;
        }
        if (d.kind === "rdv-propose") {
          const proposalRaw = d.proposal;
          if (!proposalRaw || typeof proposalRaw !== "object") return;
          const proposal = proposalRaw as Proposal;
          if (!proposal.id || !Array.isArray(proposal.rows) || typeof proposal.expiresAt !== "number") return;
          if (proposal.expiresAt < Date.now()) return;
          if (!conservationCheck(proposal.rows)) {
            addMessage(from, `proposes rendezvous`, "peer", peerLabel(from));
            addMessage("", `  · refused: conservation violation`, "system");
            return;
          }
          if (proposals.has(proposal.id)) return;
          const myId = qpeer?.peerId ?? "";
          const myRow = proposal.rows.find(r => r.participant === myId);
          if (!myRow) return;
          proposals.set(proposal.id, {
            proposal, role: "participant", myStatus: "pending",
            acceptedBy: new Map(),
          });
          scheduleProposalTimeout(proposal.id, proposal.expiresAt - Date.now());
          saveNotes();
          renderNotes();
          addMessage(from, `proposes rendezvous ${shortRdvId(proposal.id)}`, "peer", peerLabel(from));
          addMessage("", `  · you give ${myRow.gives.currency} ${myRow.gives.denomination}, get ${myRow.gets.currency} ${myRow.gets.denomination}`, "system");
          addMessage("", `  · /rdv accept ${shortRdvId(proposal.id)}   or   /rdv reject ${shortRdvId(proposal.id)}`, "system");
          return;
        }
        if (d.kind === "rdv-accept") {
          const id = String(d.id ?? "");
          const token = String(d.token ?? "");
          const state = proposals.get(id);
          if (!state || state.role !== "proposer") return;
          const senderRow = state.proposal.rows.find(r => r.participant === from);
          if (!senderRow) return;
          const parsed = parseNoteLabel(token);
          if (!parsed || parsed.kind !== "note"
              || parsed.currency !== senderRow.gives.currency
              || noteDenomination(token) !== senderRow.gives.denomination
              || !validateCapability(token)) {
            addMessage(from, `accepts rdv ${shortRdvId(id)}`, "peer", peerLabel(from));
            addMessage("", `  · refused: token mismatch or invalid`, "system");
            return;
          }
          state.acceptedBy.set(from, token);
          addMessage(from, `accepts rdv ${shortRdvId(id)}`, "peer", peerLabel(from));
          const participants = uniqueParticipants(state.proposal);
          if (!participants.every(p => state.acceptedBy.has(p))) return;

          // All accepted — build commit (cyclic: row[i].gets = next row's gives)
          const N = state.proposal.rows.length;
          const commitRows: CommitRow[] = state.proposal.rows.map((r, i) => {
            const nextRow = state.proposal.rows[(i + 1) % N];
            return {
              participant: r.participant,
              givesToken: state.acceptedBy.get(r.participant)!,
              getsToken:  state.acceptedBy.get(nextRow.participant)!,
            };
          });
          const self = qpeer?.peerId ?? "";
          if (qpeer) {
            for (const p of participants) {
              if (p === self) continue;
              qpeer.send(p, { kind: "rdv-commit", id, rows: commitRows });
            }
          }
          const ok = applyCommit(state, commitRows);
          proposals.delete(id);
          clearProposalTimeout(id);
          saveNotes();
          renderNotes();
          addMessage("", ok ? `  · committed rdv ${shortRdvId(id)}` : `  · commit application failed locally`, "system");
          return;
        }
        if (d.kind === "rdv-reject") {
          const id = String(d.id ?? "");
          const state = proposals.get(id);
          if (!state || state.role !== "proposer") return;
          addMessage(from, `rejects rdv ${shortRdvId(id)}`, "peer", peerLabel(from));
          releaseLockedFor(id);
          if (qpeer) {
            const self = qpeer.peerId;
            const targets = uniqueParticipants(state.proposal).filter(p => p !== self && p !== from);
            for (const t of targets) qpeer.send(t, { kind: "rdv-abort", id, reason: "peer-rejected" });
          }
          proposals.delete(id);
          clearProposalTimeout(id);
          saveNotes();
          renderNotes();
          addMessage("", `  · rdv ${shortRdvId(id)} aborted`, "system");
          return;
        }
        if (d.kind === "rdv-commit") {
          const id = String(d.id ?? "");
          const rowsRaw = d.rows;
          if (!Array.isArray(rowsRaw)) return;
          const commitRows = rowsRaw as CommitRow[];
          const state = proposals.get(id);
          if (!state || state.role !== "participant") return;
          if (state.myStatus !== "accepted") return;
          const ok = applyCommit(state, commitRows);
          proposals.delete(id);
          clearProposalTimeout(id);
          saveNotes();
          renderNotes();
          addMessage(from, `commits rdv ${shortRdvId(id)}`, "peer", peerLabel(from));
          addMessage("", ok ? `  · rdv ${shortRdvId(id)} settled` : `  · commit application failed`, "system");
          return;
        }
        if (d.kind === "rdv-abort") {
          const id = String(d.id ?? "");
          const reason = String(d.reason ?? "");
          const state = proposals.get(id);
          if (!state) return;
          releaseLockedFor(id);
          proposals.delete(id);
          clearProposalTimeout(id);
          saveNotes();
          renderNotes();
          addMessage(from, `aborts rdv ${shortRdvId(id)}`, "peer", peerLabel(from));
          addMessage("", `  · rdv ${shortRdvId(id)} cancelled${reason ? ` (${reason})` : ""}`, "system");
          return;
        }
        if (d.kind === "rdv-counter") {
          // The other participant proposed new terms for an in-flight rdv.
          // Validate, release any locks we hold for it (terms changed —
          // any token we had reserved is no longer the right one), and
          // replace the proposal's rows. Our status resets to pending; the
          // counterer's status is "accepted" (acceptedBy tracks them).
          const id = String(d.id ?? "");
          const rowsRaw = d.rows;
          if (!Array.isArray(rowsRaw)) return;
          const newRows = rowsRaw as Row[];
          const state = proposals.get(id);
          if (!state) {
            addMessage(from, `counters rdv ${shortRdvId(id)}`, "peer", peerLabel(from));
            addMessage("", `  · refused: no matching proposal`, "system");
            return;
          }
          if (!conservationCheck(newRows)) {
            addMessage(from, `counters rdv ${shortRdvId(id)}`, "peer", peerLabel(from));
            addMessage("", `  · refused: conservation violation`, "system");
            return;
          }
          const myId = qpeer?.peerId ?? "";
          const myNewRow = newRows.find(r => r.participant === myId);
          if (!myNewRow) {
            addMessage(from, `counters rdv ${shortRdvId(id)}`, "peer", peerLabel(from));
            addMessage("", `  · refused: I have no row in the new terms`, "system");
            return;
          }

          // Validate the counterer's committed token: must be a real note
          // matching their new row's gives spec, and ZFA-balanced.
          const counterToken = String(d.token ?? "");
          const senderRow = newRows.find(r => r.participant === from);
          if (!senderRow) {
            addMessage(from, `counters rdv ${shortRdvId(id)}`, "peer", peerLabel(from));
            addMessage("", `  · refused: counterer has no row in new terms`, "system");
            return;
          }
          const parsedTok = parseNoteLabel(counterToken);
          if (!parsedTok || parsedTok.kind !== "note"
              || parsedTok.currency !== senderRow.gives.currency
              || noteDenomination(counterToken) !== senderRow.gives.denomination
              || !validateCapability(counterToken)) {
            addMessage(from, `counters rdv ${shortRdvId(id)}`, "peer", peerLabel(from));
            addMessage("", `  · refused: counterer's token doesn't match new terms`, "system");
            return;
          }

          // Release any locks held for the previous round.
          releaseLockedFor(id);
          state.acceptedBy.clear();
          state.acceptedBy.set(from, counterToken);   // counterer implicitly accepted with this token
          state.proposal.rows = newRows;
          state.proposal.proposerName = String(d.proposerName ?? peerLabel(from));
          state.proposal.expiresAt = Date.now() + RDV_TIMEOUT_MS;
          state.myStatus = "pending";
          clearProposalTimeout(id);
          scheduleProposalTimeout(id, RDV_TIMEOUT_MS);
          saveNotes();
          renderNotes();

          addMessage(from, `counters rdv ${shortRdvId(id)}`, "peer", peerLabel(from));
          addMessage("", `  · new terms: you give ${myNewRow.gives.currency} ${myNewRow.gives.denomination}, get ${myNewRow.gets.currency} ${myNewRow.gets.denomination}`, "system");
          addMessage("", `  · /rdv accept ${shortRdvId(id)}  |  /rdv reject ${shortRdvId(id)}  |  /rdv counter ${shortRdvId(id)} <giveCur> <giveN> <getCur> <getN>`, "system");
          return;
        }
        if (d.kind === "persist-request") {
          const id = String(d.id ?? "");
          const persistKind = String(d.persistKind ?? "");
          const fromName = String(d.fromName ?? peerLabel(from));
          if (!id || (persistKind !== "lemma" && persistKind !== "currency")) return;
          const req: PersistRequest = {
            id, kind: persistKind as PersistKind,
            fromPeer: from, fromName,
          };
          if (persistKind === "lemma") {
            req.lemmaName = String(d.lemmaName ?? "");
            req.lemmaEntry = d.lemmaEntry as LemmaEntry | undefined;
            if (!req.lemmaName || !req.lemmaEntry?.twists) return;
            addMessage(from, `requests you persist @${req.lemmaName}`, "peer", fromName);
            addMessage("", `  · twists: ${req.lemmaEntry.twists}${req.lemmaEntry.cap ? `  [cap: ${req.lemmaEntry.cap}]` : ""}`, "system");
          } else {
            req.currencyToken = String(d.currencyToken ?? "");
            req.currencyEntry = d.currencyEntry as KnownCurrency | undefined;
            if (!req.currencyToken || !req.currencyEntry?.currency) return;
            addMessage(from, `requests you persist currency ${req.currencyEntry.currency}`, "peer", fromName);
            addMessage("", `  · authority: ${req.currencyToken.slice(0, 24)}…  (issued by ${req.currencyEntry.issuer})`, "system");
          }
          pendingPersistRequests.set(id, req);
          addMessage("", `  · /persist accept ${id.slice(0, 8)}  or  /persist reject ${id.slice(0, 8)}`, "system");
          return;
        }
        if (d.kind === "channel-msg") {
          const ch = String(d.channel ?? "");
          const payload = String(d.payload ?? "");
          // Subscribed channels surface in chat; unsubscribed channels are
          // silently dropped — the tagged broadcast is a public envelope but
          // the filter is per-receiver.
          if (channelSubscriptions.has(ch)) {
            addMessage(from, `[#${ch}] ${payload}`, "peer", peerLabel(from));
          }
          // RhoQu `on channel(x) { … }` handlers fire on every matching
          // channel-msg regardless of subscription. Each fires once per
          // delivery; the body runs with `x` bound to the payload.
          for (const h of [...rhoquHandlers]) {
            if (h.channel !== ch) continue;
            try {
              const cmds = h.trigger(payload);
              if (cmds.length === 0) continue;
              addMessage("", `  · rhoqu on ${ch}(${h.binding}=${payload}) → ${cmds.length} cmd${cmds.length === 1 ? "" : "s"}`, "system");
              for (const c of cmds) {
                // Channel handlers are automatic/asynchronous and have no approval
                // UI context. Never let inbound messages trigger approval-gated
                // operations (deploys, key changes, claims, resets, sockets).
                if (!allowsRhoQuCommand(c, "channel")) {
                  addMessage("", `  · rhoqu on-handler blocked '${c}': requires approved local execution`, "system");
                  continue;
                }
                try { handleCommand(c); }
                catch (err) { addMessage("", `  · rhoqu trigger error: ${String(err)}`, "system"); }
              }
            } catch (err) {
              addMessage("", `  · rhoqu on-handler error for ${ch}: ${String(err)}`, "system");
            }
          }
          return;
        }
        if (d.kind === "wiki-page" || d.kind === "sync-wiki") {
          // Signed only: who may write a key is decided by the sender's anchor.
          if (!d.dyncap) return;
          const status = await verifyDyncapIfPresent(from, d); if (!scopeCurrent()) return; setActiveRoom(ctx);
          if (status.startsWith("  · refused")) return;
          const raws = d.kind === "wiki-page" ? [d.entry] : (Array.isArray(d.entries) ? d.entries as unknown[] : []);
          receiveWikiEntries(from, raws, d.kind === "wiki-page");
          return;
        }
        if (d.kind === "wiki-propose" || d.kind === "wiki-vote" || d.kind === "wiki-proposal-status" || d.kind === "sync-wiki-proposals") {
          if (!d.dyncap) return;
          const status = await verifyDyncapIfPresent(from, d); if (!scopeCurrent()) return; setActiveRoom(ctx);
          if (status.startsWith("  · refused")) return;
          receiveWikiProposalEnvelope(from, d);
          return;
        }
        if (d.kind === "deliberation-evidence") {
          if (ctx.evidence.receive(d.record) && !d.sync) {
            addMessage("", "Signed deliberation evidence received. Use /evidence list.", "system");
          }
          return;
        }
        if (d.kind === "decision-review") {
          if (d.sync && ignoredForSync.has(from)) return;
          if (typeof d.id === "string" && ctx.consent.acceptReview(d.id, d.review)) {
            renderLemmas();
            refreshDecideCards();
          }
          return;
        }
        if (d.kind === "consent-record") {
          const accepted = ctx.consent.receive(d.record, d.sync === true);
          // A poll's "check the winner for objections" turns into "started".
          if (accepted && isUiActive()) for (const p of pollStore.values()) if (p.status === "closed") refreshPollCard(p);
          if (accepted) renderLemmas();
          if (accepted && !d.sync) {
            const { data } = d.record as RoomRecord<ConsentEvent>;
            if (experience.tier === "expert" && (data.kind === "open" || data.kind === "close")) {
              addMessage("", `Consent round ${data.kind === "open" ? "opened" : "closed"}. Use /consent status ${data.id}.`, "system");
            }
          }
          // Live or synced: a joiner is handed open rounds with sync:true, and
          // must get the same card a peer who was here saw open.
          if (accepted) syncDecideCards();
          refreshDecideCards();
          return;
        }
        if (d.kind === "decision-records") {
          // Each record is checked by its own signature, whoever passed it on.
          if (!Array.isArray(d.records)) return;
          const records = d.records.slice(0, 1000).filter((r) => !isRetracted("poll", RoomDecisions.pollOf(r)));
          for (const id of ctx.decisions.receive(records)) {
            const poll = ctx.pollStore.get(id);
            if (poll && isUiActive()) refreshPollCard(poll);
          }
          return;
        }
        if (d.kind === "ideation-route") {
          // Honored only from the peer it names, signed by the round's opener.
          ctx.ideation.acceptRoute(d.record, from);
          return;
        }
        if (d.kind === "ideation-record") {
          // Standalone record signatures, not the forwarding envelope, are
          // this candidate's authorship model. Do not accept sync from peers
          // excluded by the local probe. A generic retract cannot erase a
          // signed round: its own withdrawal/closure records govern replay.
          if (d.sync && ignoredForSync.has(from)) return;
          const accepted = ctx.ideation.receive(d.record);
          if (accepted) scheduleIdeation(ctx);
          // Live or synced, like consent above: a late joiner gets the card too.
          if (accepted) syncDecideCards();
          if (accepted && !d.sync) {
            const { data } = d.record as RoomRecord<IdeationEvent>;
            // The card carries the round and re-reads its phase on every record;
            // Expert also keeps the terse transcript lines.
            if (experience.tier === "expert") {
              if (data.kind === "open") addMessage("", `Sealed ideation opened. View it with /ideate status ${data.id}.`, "system");
              if (data.kind === "lock") addMessage("", `Reveal phase opened. Use /ideate reveal ${data.id} to share your idea.`, "system");
              if (data.kind === "close") addMessage("", `Sealed ideation ${data.id} closed.`, "system");
            }
          }
          refreshDecideCards();
          return;
        }
        if (d.kind === "poll-open") {
          const status = await verifyDyncapIfPresent(from, d); if (!scopeCurrent()) return; setActiveRoom(ctx);
          if (status.startsWith("  · refused")) return;
          const id = String(d.id ?? "");
          if (!id || ctx.pollStore.has(id)) return;                    // idempotent
          if (isRetracted("poll", id)) return;                         // tombstoned — don't heal back
          const options: PollOption[] = [];
          if (Array.isArray(d.options)) {
            for (const o of d.options as unknown[]) {
              const opt = coercePollOption(o);
              if (opt) options.push(opt);
            }
          }
          dispatchPoll({
            type: "open", source: "remote", id,
            question: String(d.question ?? ""),
            method: d.method === "ranked" ? "ranked" : "approval",
            options,
            creator: from,
            creatorLabel: String(d.creatorLabel ?? peerLabel(from)),
            createdAt: typeof d.createdAt === "number" ? d.createdAt : Date.now(),
            ...(d.hideUntilVoted === true ? { hideUntilVoted: true } : {}),
          }, { id: dyncapEventId(d) }, ctx);
          return;
        }
        if (d.kind === "poll-option") {
          const status = await verifyDyncapIfPresent(from, d); if (!scopeCurrent()) return; setActiveRoom(ctx);
          if (status.startsWith("  · refused")) return;
          const pollId = String(d.pollId ?? "");
          if (isRetracted("poll", pollId)) return;                     // tombstoned
          const opt = coercePollOption({
            id: d.id, text: d.text,
            by: String(d.by ?? peerLabel(from)),
            at: typeof d.at === "number" ? d.at : Date.now(),
          });
          if (!opt) return;
          dispatchPoll({ type: "option", source: "remote", pollId, opt }, { id: dyncapEventId(d) }, ctx);
          return;
        }
        if (d.kind === "poll-lock") {
          const status = await verifyDyncapIfPresent(from, d); if (!scopeCurrent()) return; setActiveRoom(ctx);
          if (status.startsWith("  · refused")) return;
          const pollId = String(d.pollId ?? "");
          dispatchPoll({ type: "lock", source: "remote", pollId, actor: from }, { id: dyncapEventId(d) }, ctx);
          return;
        }
        if (d.kind === "poll-ballot") {
          const status = await verifyDyncapIfPresent(from, d); if (!scopeCurrent()) return; setActiveRoom(ctx);
          if (status.startsWith("  · refused")) return;
          const pollId = String(d.pollId ?? "");
          if (isRetracted("poll", pollId)) return;                     // tombstoned
          const choices = Array.isArray(d.choices) ? normalizeChoices(d.choices) : [];
          const admission = membershipReceipt(d.admission);
          const poll = ctx.pollStore.get(pollId);
          if (poll) {
            if (poll.status === "closed") return;
            const linked = groupPoll(poll);
            if (linked && (!linked.group.members[from] || linked.group.members[from].admission !== admission)) return;
          }
          const seq = dyncapSeq(d);
          dispatchPoll({
            type: "ballot", source: "remote", pollId, peer: from, choices,
            ...(admission ? { admission } : {}),
            ...(seq === undefined ? {} : { seq }),
          }, { id: dyncapEventId(d) }, ctx);
          return;
        }
        if (d.kind === "poll-close") {
          const status = await verifyDyncapIfPresent(from, d); if (!scopeCurrent()) return; setActiveRoom(ctx);
          if (status.startsWith("  · refused")) return;
          const pollId = String(d.pollId ?? "");
          const poll = ctx.pollStore.get(pollId);
          if (!poll || poll.status === "closed") return;               // idempotent
          if (from !== poll.creator) return;                           // only creator closes
          const weights = syncedGroupWeights(d.groupWeights) ?? currentGroupWeights(poll);
          const countedBy = isCountedBy(d.countedBy) ? d.countedBy : currentCountedBy(poll);
          dispatchPoll({
            type: "close", source: "remote", pollId, actor: from,
            ...(weights !== undefined ? { groupWeights: weights } : {}),
            ...(weights !== undefined && countedBy ? { countedBy } : {}),
            ...(typeof d.closedAt === "number" ? { closedAt: d.closedAt } : {}),
            ...(d.linkedBallots && typeof d.linkedBallots === "object" ? { linkedBallots: d.linkedBallots as Record<string, string[]> } : {}),
          }, { id: dyncapEventId(d) }, ctx);
          return;
        }
        if (d.kind === "delegation" || d.kind === "sync-delegations") {
          const status = await verifyDyncapIfPresent(from, d); if (!scopeCurrent()) return; setActiveRoom(ctx);
          if (!d.dyncap || status.startsWith("  · refused")) return;
          receiveDelegations(from, d);
          return;
        }
        if (d.kind === "estimate-open") {
          const status = await verifyDyncapIfPresent(from, d); if (!scopeCurrent()) return; setActiveRoom(ctx);
          if (status.startsWith("  · refused")) return;
          const id = String(d.id ?? "");
          if (!id || ctx.estimateRound?.id === id) return;             // idempotent
          const round: EstimateRound = {
            id, question: String(d.question ?? ""), creator: from,
            values: new Map(), open: true,
            tally: d.tally === "mean" ? "mean" : "median",
          };
          // Values / a close that arrived before the open are applied here.
          const buffered = estimateValueBuffer.get(id);
          if (buffered) {
            for (const [p, v] of buffered) round.values.set(p, v);
            estimateValueBuffer.delete(id);
          }
          const closeFrom = estimateCloseBuffer.get(id);
          if (closeFrom && closeFrom === round.creator) {
            round.open = false;
            estimateCloseBuffer.delete(id);
          }
          ctx.estimateRound = round;
          estimateRound = round;
          saveEstimateRound(ctx);
          addEstimateCard(round);
          addMessage("", `📊 estimate round opened by ${peerLabel(from)} — “${round.question}” (submit with /estimate <number>)`, "system");
          return;
        }
        if (d.kind === "estimate-value") {
          const status = await verifyDyncapIfPresent(from, d); if (!scopeCurrent()) return; setActiveRoom(ctx);
          if (status.startsWith("  · refused")) return;
          const id = String(d.id ?? "");
          const v = Number(d.value);
          if (isNaN(v)) return;
          const round = ctx.estimateRound;
          if (!round || round.id !== id || !round.open) {              // arrived before its open
            const m = estimateValueBuffer.get(id) ?? new Map<string, number>();
            m.set(from, v);
            estimateValueBuffer.set(id, m);
            return;
          }
          round.values.set(from, v);                                   // latest wins
          saveEstimateRound(ctx);
          refreshEstimateCard(round);
          return;
        }
        if (d.kind === "estimate-close") {
          const status = await verifyDyncapIfPresent(from, d); if (!scopeCurrent()) return; setActiveRoom(ctx);
          if (status.startsWith("  · refused")) return;
          const id = String(d.id ?? "");
          const round = ctx.estimateRound;
          if (!round || round.id !== id) { estimateCloseBuffer.set(id, from); return; }
          if (from !== round.creator) return;                          // only opener closes
          round.open = false;
          saveEstimateRound(ctx);
          refreshEstimateCard(round);
          addMessage("", `📊 estimate round closed by ${peerLabel(from)} — “${round.question}” (type /estimate status)`, "system");
          return;
        }
        if (d.kind === "sync-chat") {
          const status = await verifyDyncapIfPresent(from, d); if (!scopeCurrent()) return; setActiveRoom(ctx);
          if (status.startsWith("  · refused")) return;
          if (ignoredForSync.has(from)) return;
          mergeChatFromPeer(from, d.lines);
          return;
        }
        if (d.kind === "sync-polls") {
          const status = await verifyDyncapIfPresent(from, d); if (!scopeCurrent()) return; setActiveRoom(ctx);
          if (status.startsWith("  · refused")) return;
          if (!Array.isArray(d.polls)) return;
          const envelopeId = dyncapEventId(d);
          let added = 0, updated = 0;
          for (const raw of d.polls as unknown[]) {
            const rawId = raw && typeof raw === "object"
              ? String((raw as Record<string, unknown>).id ?? "") : "";
            if (!rawId || isRetracted("poll", rawId)) continue;
            const existing = ctx.pollStore.get(rawId);
            const fallbackWeights = existing ? currentGroupWeights(existing) : undefined;
            const commit = dispatchPoll({
              type: "sync", source: "sync", raw,
              ...(fallbackWeights !== undefined ? { fallbackWeights } : {}),
            }, { id: envelopeId ? `${envelopeId}:sync:${rawId}` : undefined }, ctx);
            const outcome = commit.outcome as { status?: string } | undefined;
            if (commit.changed && outcome?.status === "added") added++;
            else if (commit.changed && outcome?.status === "updated") updated++;
          }
          if (added > 0 || updated > 0) {
            renderDelegations();   // an item may be waiting on one of these votes
            if (added > 0) addMessage("", `  · synced ${added} poll${added === 1 ? "" : "s"} from ${peerLabel(from)}`, "system");
          }
          return;
        }
        if (d.kind === "retract") {
          const status = await verifyDyncapIfPresent(from, d); if (!scopeCurrent()) return; setActiveRoom(ctx);
          if (status.startsWith("  · refused")) return;
          const what = String(d.what ?? "");
          const id = String(d.id ?? "");
          if (!id) return;
          if (what === "library") {
            // Only whoever added it, as with a poll's creator: an entry names
            // content by its hash, so a retract from anyone else would be one
            // peer deciding what a room may remember.
            const entry = libraryStore.get(id.toLowerCase());
            if (!entry || entry.addedBy !== from) return;
            markRetracted("library", entry.hash);
            libraryStore.delete(entry.hash);
            if (heldFiles.has(entry.hash)) { heldFiles.delete(entry.hash); void dropBytes(entry.hash); }
            saveLibrary();
            addMessage("", `${peerLabel(from)} retracted ${entry.name} from the library`, "system");
            return;
          }
          if (what === "poll") {
            const poll = ctx.pollStore.get(id);
            if (!poll || from !== poll.creator) return;   // only the creator can retract a poll for everyone
            if (settledBy(poll)) return;
            markRetracted("poll", id);
            removePollLocal(poll);
            addMessage("", `🗳 poll retracted by ${peerLabel(from)} — “${poll.question}”`, "system");
          } else if (what === "lemma") {
            const name = canonLemma(id);
            const entry = lemmaStore.get(name);
            // Honor only the author: the sender's verified anchor must match the
            // anchor we recorded when the lemma was declared. Unverifiable
            // retracts (we don't hold it, or it carried no dyncap) are ignored,
            // so a peer can't tombstone lemmas it doesn't own.
            const senderAnchor = dyncapChains.get(from)?.anchor;
            if (!entry || !entry.dyncap || !senderAnchor || entry.dyncap.anchor !== senderAnchor) return;
            markRetracted("lemma", name);
            lemmaStore.delete(name);
            saveLemmas();
            renderLemmas();
            addMessage("", `  · ${lemmaRefStr(name)} retracted by ${peerLabel(from)}`, "system");
          } else if (what === "macro") {
            const def = macroStore.get(id.toLowerCase());
            // Author only, by anchor — same check as a lemma retract.
            const senderAnchor = dyncapChains.get(from)?.anchor;
            if (!def || !def.anchor || !senderAnchor || def.anchor !== senderAnchor) return;
            tombstoneMacro(id.toLowerCase());
            macroStore.delete(id.toLowerCase());
            saveMacros();
            renderMacros();
            addMessage("", `  · $${id.toLowerCase()} retracted by ${peerLabel(from)}`, "system");
          } else if (what === "group") {
            const g = groupStore.get(id);
            if (!g || from !== g.creator || !isAdmin(g, from)) return;
            markRetracted("group", id);
            groupStore.delete(id);
            const node = govCards.get(id); if (node?.isConnected) node.remove();
            govCards.delete(id);
            saveGroups();
            renderGroups();
            addMessage("", `🏛 group “${g.name}” disbanded by ${peerLabel(from)}`, "system");
          }
          return;
        }
        if (d.kind === "macro-define") {
          const status = await verifyDyncapIfPresent(from, d); if (!scopeCurrent()) return; setActiveRoom(ctx);
          if (status.startsWith("  · refused")) return;
          const def = macroFromWire(d, from);
          if (!def) return;
          if (isMacroTombstoned(def.name)) return;             // I removed it; don't heal it back
          const existing = macroStore.get(def.name);
          // First writer wins the name, and only that author may replace the
          // definition. Without the anchor check any peer could redefine
          // somebody's `+command` under them, which is the one thing a shared
          // command library cannot survive.
          if (existing) {
            if (!existing.anchor || !def.anchor || existing.anchor !== def.anchor) return;
            if (def.at <= existing.at) return;                    // stale or replayed
          }
          macroStore.set(def.name, def);
          saveMacros();
          renderMacros();
          addMessage(from, `${existing ? "redefined" : "defined"} ${macroCallForm(def)}${def.doc ? `  — ${def.doc}` : ""}`,
                     "peer", def.authorLabel);
          return;
        }
        if (d.kind === "sync-macros") {
          const status = await verifyDyncapIfPresent(from, d); if (!scopeCurrent()) return; setActiveRoom(ctx);
          if (status.startsWith("  · refused")) return;
          if (ignoredForSync.has(from)) return;
          const raws = Array.isArray(d.macros) ? d.macros : [];
          let added = 0;
          for (const raw of raws) {
            if (!raw || typeof raw !== "object") continue;
            const def = macroFromWire(raw as Record<string, unknown>, from);
            if (!def) continue;
            if (isMacroTombstoned(def.name)) continue;
            const existing = macroStore.get(def.name);
            // A forwarded definition carries its original author's chain step,
            // so a later edit still only lands under the same anchor.
            if (existing) {
              if (!existing.anchor || !def.anchor || existing.anchor !== def.anchor || def.at <= existing.at) continue;
            }
            macroStore.set(def.name, def);
            added++;
          }
          if (added > 0) {
            saveMacros();
            renderMacros();
            addMessage("", `  · ${added} command${added === 1 ? "" : "s"} from ${peerLabel(from)}`, "system");
          }
          return;
        }
        if (d.kind === "gov-identity") {
          const record = d.record;
          if (!verifyRoomRecord<{ kind: "peer"; peer: string }>(membershipScope(ctx.roomId), record) ||
              record.data?.kind !== "peer" || record.data.peer !== from) return;
          const known = ctx.groupPeerKeys.get(from);
          if (known && known !== record.author) return;
          ctx.groupPeerKeys.set(from, record.author);
          for (const g of groupStore.values()) {
            const prior = Object.values(g.members).find(m => m.roomKey === record.author);
            if (prior && prior.peerId !== from && !g.members[from]) {
              rekeyMember(g, prior.peerId, from);
              refreshMembership(g);
            } else if (bindMembershipPeer(g, from, record.author)) refreshMembership(g);
          }
          return;
        }
        if (d.kind === "group-membership") {
          const id = String(d.groupId ?? "");
          if (isRetracted("group", id) || !Array.isArray(d.records)) return;
          const existing = groupStore.get(id);
          const g = existing ?? groupFromRoot(ctx.roomId, id, d.root);
          if (!g || !mergeMembership(g, ctx.roomId, d.records)) return;
          if (!existing) { groupStore.set(id, g); addGroupCard(g); }
          refreshMembership(g);
          if (dyncapState) {
            const me = membershipSigner(ctx.roomId, dyncapState.seed).author;
            if (nextMembershipAction(g, me).pending.some(offer => (d.records as RoomRecord<unknown>[])
              .some(record => record?.signature === offer.signature))) {
              addMessage("", "Group invitation for “" + g.name + "”. Use /gov show and /gov member list.", "system");
            }
          }
          return;
        }
        if (d.kind === "group-open") {
          const status = await verifyDyncapIfPresent(from, d); if (!scopeCurrent()) return; setActiveRoom(ctx);
          if (status.startsWith("  · refused")) return;
          const id = String(d.id ?? "");
          if (!id || groupStore.has(id) || isRetracted("group", id)) return;
          const creatorLabel = String(d.creatorLabel ?? peerLabel(from));
          const rootGroup = signedGroupId(id) ? groupFromRoot(ctx.roomId, id, d.root) : null;
          if (signedGroupId(id) && rootGroup?.creator !== from) return;
          const g: Group = rootGroup ?? {
            id, name: String(d.name ?? ""), creator: from, creatorLabel,
            createdAt: typeof d.createdAt === "number" ? d.createdAt : Date.now(),
            members: { [from]: { peerId: from, role: "admin", label: creatorLabel, at: Date.now() } },
            delegations: {}, issues: [],
          };
          if (rootGroup) {
            const member = g.members[from];
            member.anchor = dyncapChains.get(from)?.anchor;
            const known = ctx.groupPeerKeys.get(from);
            if (known && known !== member.roomKey) return;
            ctx.groupPeerKeys.set(from, member.roomKey!);
          } else {
            const key = ctx.groupPeerKeys.get(from);
            if (key) bindMembershipPeer(g, from, key);
          }
          if (!mergeVoteWeights(g, d.voteWeights)) pinVoteWeights(g);
          groupStore.set(id, g);
          saveGroups(); renderGroups();
          addMessage(from, `created group “${g.name}”`, "peer", creatorLabel);
          addGroupCard(g);
          return;
        }
        if (d.kind === "group-member") {
          const status = await verifyDyncapIfPresent(from, d); if (!scopeCurrent()) return; setActiveRoom(ctx);
          if (status.startsWith("  · refused")) return;
          const g = groupStore.get(String(d.groupId ?? ""));
          if (!g || g.membership || !isAdmin(g, from, dyncapChains.get(from)?.anchor)) return;
          const peerId = String(d.peerId ?? ""); if (!peerId) return;
          if (d.remove === true) { delete g.members[peerId]; delete g.delegations[peerId]; }
          else g.members[peerId] = { peerId, role: d.role === "admin" ? "admin" : "member", label: String(d.label ?? peerLabel(peerId)), at: Date.now() };
          saveGroups(); renderGroups(); refreshGroupCard(g);
          return;
        }
        if (d.kind === "group-meta") {
          const status = await verifyDyncapIfPresent(from, d); if (!scopeCurrent()) return; setActiveRoom(ctx);
          if (status.startsWith("  · refused")) return;
          const g = groupStore.get(String(d.groupId ?? ""));
          if (!g) return;
          const senderAdmin = isAdmin(g, from, dyncapChains.get(from)?.anchor);
          // The group's own rules (#484): an admin's word or a closed group vote,
          // whichever the group allows — checked here against what this browser holds.
          let ruled = false;
          if (isMember(g, from) && isRuleChange(d.ruleChange) &&
              mayChangeRule(g, "change", d.ruleChange.mode, { admin: senderAdmin, decidedBy: ruleDecision(g, "change", d.ruleChange.byIssue) }) &&
              mergeRuleChange(g, d.ruleChange)) {
            addMessage("", `🏛 ${g.name}: ${ruleChangeText(ruleChangeMode(g))}${d.ruleChange.byIssue ? " (decided by a group vote)" : ` (recorded by ${peerLabel(from)})`}`, "system");
            ruled = true;
          }
          if (isMember(g, from) && isVoteWeights(d.voteWeights) &&
              mayChangeRule(g, "weights", d.voteWeights.rule, { admin: senderAdmin, decidedBy: ruleDecision(g, "weights", d.voteWeights.byIssue) }) &&
              mergeVoteWeights(g, d.voteWeights)) {
            const { rule } = voteWeightRule(g);
            addMessage("", `🏛 ${g.name}: votes now count ${voteRuleText(rule)}${d.voteWeights.byIssue ? " (decided by a group vote)" : ` (recorded by ${peerLabel(from)})`}`, "system");
            ruled = true;
          }
          if (isMember(g, from) && isDelegating(d.delegating) &&
              mayChangeRule(g, "delegating", d.delegating.mode, { admin: senderAdmin, decidedBy: ruleDecision(g, "delegating", d.delegating.byIssue) }) &&
              mergeDelegating(g, d.delegating)) {
            addMessage("", `🏛 ${g.name}: ${delegatingText(g)}${d.delegating.byIssue ? " (decided by a group vote)" : ` (recorded by ${peerLabel(from)})`}`, "system");
            ruled = true;
          }
          if (!senderAdmin) { if (ruled) { saveGroups(); renderGroups(); refreshGroupCard(g); } return; }    // only admins set the rest
          if (typeof d.treasury === "string") g.treasury = d.treasury;
          if (typeof d.kudos === "string") g.kudos = d.kudos;
          const ou = d.outside as { on?: unknown; at?: unknown } | undefined;
          if (ou && typeof ou.on === "boolean" && typeof ou.at === "number" && ruleChangeMode(g) === "admin" && (!g.outside || g.outside.at < ou.at)) {
            g.outside = { on: ou.on, at: ou.at };
            addMessage("", `🔗 ${g.name} ${ou.on ? "now counts" : "no longer counts"} votes delegated to connected groups`, "system");
          }
          const lk = d.link as Record<string, unknown> | undefined;
          if (lk && typeof lk.to === "string" && isGroupLink(lk) && lk.to !== g.id && mergeLink(g, lk.to, lk)) {
            const other = groupStore.get(lk.to);
            addMessage("", `🔗 ${g.name} ${lk.on ? (other && connected(g, other) ? `and ${other.name} are connected` : `offers to connect with ${lk.name}`) : `is no longer connected to ${lk.name}`}`, "system");
            if (other) refreshGroupCard(other);
          }
          if (isGroupOpenness(d.openness) && ruleChangeMode(g) === "admin" && mergeOpenness(g, d.openness)) {
            addMessage("", `🏛 ${g.name} is now open to non-members: ${opennessText(opennessOf(g))} (recorded by ${peerLabel(from)})`, "system");
          }
          if (typeof d.uri === "string" && looksLikeRegistryUri(d.uri)) g.uri = d.uri;
          if (typeof d.locker === "string" && looksLikeRegistryUri(d.locker)) g.locker = d.locker;
          if (d.chain && typeof d.chain === "object") g.chain = { ...g.chain, ...sanitizeChain(d.chain as Record<string, unknown>) };
          saveGroups(); renderGroups(); refreshGroupCard(g);
          return;
        }
        // A member's own REV address — the id the on-chain contracts key by.
        // Self-signed only: nobody publishes somebody else's chain identity,
        // and a wrong one would silently misdirect a delegation.
        // A question a member of a connected group asks this one to decide (#484 step 10).
        if (d.kind === "group-ask") {
          const status = await verifyDyncapIfPresent(from, d); if (!scopeCurrent()) return; setActiveRoom(ctx);
          if (status.startsWith("  · refused")) return;
          const a = d.ask;
          if (!isAsk(a)) return;
          const src = groupStore.get(a.from), dst = groupStore.get(a.to);
          if (!src || !dst || !connected(src, dst) || !outsideOn(src) || !isMember(src, from, dyncapChains.get(from)?.anchor)) return;
          if (mergeAsk(dst, a)) {
            saveGroups(); renderGroups(); refreshGroupCard(dst);
            if (isMember(dst, myPeerId(), dyncapState?.anchor)) addMessage("", `📨 ${src.name} asks ${dst.name} to decide “${a.title}” — /gov answer ${a.title}`, "system");
          }
          return;
        }
        // A member's rating of another group (#484 step 10). Self-signed only; a member of the rated group is ignored.
        if (d.kind === "gov-rate-group") {
          const status = await verifyDyncapIfPresent(from, d); if (!scopeCurrent()) return; setActiveRoom(ctx);
          if (status.startsWith("  · refused")) return;
          const g = groupStore.get(String(d.groupId ?? ""));
          const gid = String(d.group ?? "");
          if (!g || !isMember(g, from) || !gid || gid === g.id || typeof d.value !== "number" || typeof d.at !== "number") return;
          if (mergeGroupRating(g, from, gid, d.value, d.at)) { saveGroups(); renderGroups(); refreshGroupCard(g); }
          return;
        }
        // A member's vote delegated to a connected group, or taken back (#484 step 10). Self-signed only.
        if (d.kind === "gov-delegate-out") {
          const status = await verifyDyncapIfPresent(from, d); if (!scopeCurrent()) return; setActiveRoom(ctx);
          if (status.startsWith("  · refused")) return;
          const g = groupStore.get(String(d.groupId ?? ""));
          const scope = String(d.scope ?? "");
          const at = typeof d.at === "number" && Number.isFinite(d.at) ? d.at : NaN;
          if (!g || !isMember(g, from) || !scope || scope.length > 200 || !Number.isFinite(at)) return;
          const del = d.delegation === null ? null : isOutsideDelegation(d.delegation) ? d.delegation : undefined;
          if (del === undefined) return;
          if (mergeOutsideDelegation(g, from, scope, del, at)) { saveGroups(); renderGroups(); refreshGroupCard(g); }
          return;
        }
        // A decision released by an admin of a group to a group it is connected to (#484 step 9).
        if (d.kind === "group-release") {
          const status = await verifyDyncapIfPresent(from, d); if (!scopeCurrent()) return; setActiveRoom(ctx);
          if (status.startsWith("  · refused")) return;
          const r = d.release;
          if (!isRelease(r)) return;
          const src = groupStore.get(r.from), dst = groupStore.get(r.to);
          if (!src || !dst || !connected(src, dst) || !isAdmin(src, from, dyncapChains.get(from)?.anchor)) return;
          if (mergeRelease(dst, r)) {
            saveGroups(); renderGroups(); refreshGroupCard(dst);
            if (isMember(dst, myPeerId(), dyncapState?.anchor)) addMessage("", `📥 ${src.name} released “${r.title}” to ${dst.name}: ${r.winners.join(", ") || "no winner"} (${r.count} vote${r.count === 1 ? "" : "s"})`, "system");
          }
          return;
        }
        if (d.kind === "gov-chain") {
          const status = await verifyDyncapIfPresent(from, d); if (!scopeCurrent()) return; setActiveRoom(ctx);
          if (status.startsWith("  · refused")) return;
          const g = groupStore.get(String(d.groupId ?? ""));
          const who = String(d.member ?? from);
          if (!g || from !== who || !isMember(g, who)) return;
          const addr = String(d.revAddr ?? "");
          const key = memberKeyFor(g, who);
          if (!key || !/^1111[1-9A-HJ-NP-Za-km-z]{20,60}$/.test(addr)) return;
          g.members[key].revAddr = addr;
          saveGroups(); refreshGroupCard(g);
          return;
        }
        if (d.kind === "gov-delegate") {
          const status = await verifyDyncapIfPresent(from, d); if (!scopeCurrent()) return; setActiveRoom(ctx);
          if (status.startsWith("  · refused")) return;
          const g = groupStore.get(String(d.groupId ?? ""));
          const delegator = String(d.delegator ?? from);
          if (!g || from !== delegator || !isMember(g, delegator)) return;   // self-signed only
          const delegate = d.delegate == null ? null : String(d.delegate);
          const issueId2 = d.issueId ? String(d.issueId) : null;
          const fromAdmission = typeof d.fromAdmission === "string" ? d.fromAdmission : undefined;
          const toAdmission = typeof d.toAdmission === "string" ? d.toAdmission : undefined;
          const entry = delegate ? { delegate, at: Date.now(), fromAdmission, toAdmission } : null;
          if (g.members[delegator]?.admission !== fromAdmission || (entry && !delegationApplies(g, delegator, entry))) return;
          if (issueId2) {                                                    // per-issue delegate
            g.topicDelegations ??= {};
            const m = (g.topicDelegations[issueId2] ??= {});
            if (!entry) delete m[delegator]; else m[delegator] = entry;
            if (Object.keys(m).length === 0) delete g.topicDelegations[issueId2];
          } else if (!entry) delete g.delegations[delegator];
          else g.delegations[delegator] = entry;
          saveGroups(); renderGroups(); refreshGroupCard(g);
          return;
        }
        // Published ratings (#484): always the rater's own, so the rater is
        // the sender's verified identity, never a field in the body.
        if (d.kind === "rating-publish" || d.kind === "rating-withdraw" || d.kind === "rating-sync") {
          if (!d.dyncap) return;
          const status = await verifyDyncapIfPresent(from, d); if (!scopeCurrent()) return; setActiveRoom(ctx);
          if (status.startsWith("  · refused")) return;
          const rater = dyncapChains.get(from)?.anchor ?? "";
          if (!rater || rater === dyncapState?.anchor) return;
          const label = peerLabel(from); const bot = peerAgents.has(from);
          const store = heardStore();
          let changed = false;
          if (d.kind === "rating-withdraw") {
            const s = subjectFrom(d.subject);
            if (s) changed = store.withdraw(rater, s, typeof d.at === "number" ? d.at : Date.now());
          } else {
            const list = d.kind === "rating-sync" ? (Array.isArray(d.ratings) ? d.ratings.slice(0, 200) : []) : [d];
            for (const one of list) {
              const h: HeardRating | null = heardFrom(one as Record<string, unknown>, rater, label, ctx.roomId, bot);
              if (h && store.add(h)) changed = true;
            }
          }
          if (changed) refreshRatingMarks();
          return;
        }
        if (d.kind === "gov-trust") {
          const status = await verifyDyncapIfPresent(from, d); if (!scopeCurrent()) return; setActiveRoom(ctx);
          if (status.startsWith("  · refused")) return;
          const g = groupStore.get(String(d.groupId ?? ""));
          const rater = String(d.rater ?? from);
          const ratee = String(d.ratee ?? "");
          if (!g || from !== rater || !isMember(g, rater)) return;   // self-signed only
          if (!ratee || ratee === rater || !isMember(g, ratee)) return;
          const rating = Math.max(0, Math.min(TRUST_MAX, Math.round(Number(d.rating))));
          if (isNaN(rating)) return;
          g.trustRatings ??= {};
          const row = (g.trustRatings[rater] ??= {});
          if (rating === 0) delete row[ratee]; else row[ratee] = rating;
          if (Object.keys(row).length === 0) delete g.trustRatings[rater];
          saveGroups(); renderGroups(); refreshGroupCard(g);
          return;
        }
        if (d.kind === "gov-censure") {
          const status = await verifyDyncapIfPresent(from, d); if (!scopeCurrent()) return; setActiveRoom(ctx);
          if (status.startsWith("  · refused")) return;
          const g = groupStore.get(String(d.groupId ?? ""));
          const censurer = String(d.censurer ?? from);
          const target = String(d.target ?? "");
          if (!g || from !== censurer || !isMember(g, censurer)) return;   // self-signed only
          if (!target || target === censurer || !isMember(g, target)) return;
          g.censures ??= {};
          const row = (g.censures[censurer] ??= {});
          if (d.on === false) delete row[target]; else row[target] = 1;
          if (Object.keys(row).length === 0) delete g.censures[censurer];
          saveGroups(); renderGroups(); refreshGroupCard(g);
          return;
        }
        if (d.kind === "gov-vault") {
          // A member publishes their own password-encrypted identity into the
          // group so they can recover it in a new browser. Self-signed: the
          // publisher's verified anchor must equal the vault's anchor. FWW by
          // handle; only the same anchor may overwrite (with a newer `at`).
          const status = await verifyDyncapIfPresent(from, d); if (!scopeCurrent()) return; setActiveRoom(ctx);
          if (status.startsWith("  · refused")) return;
          const g = groupStore.get(String(d.groupId ?? ""));
          const fromAnchor = (d.dyncap as DyncapField | undefined)?.anchor;
          if (!g || !isMember(g, from, fromAnchor)) return;
          const handle = canonHandle(String(d.handle ?? ""));
          const blob = String(d.blob ?? "");
          const anchor = String(d.anchor ?? "");
          const at = typeof d.at === "number" ? d.at : Date.now();
          if (!handle || anchor.length !== 64 || !looksLikeVault(blob) || fromAnchor !== anchor) return;
          g.vaults ??= {};
          const cur = g.vaults[handle];
          if (cur && (cur.anchor !== anchor || at <= cur.at)) return;   // squat-proof: same-anchor, newer-only
          g.vaults[handle] = { handle, anchor, blob, at };
          saveGroups(); renderGroups(); refreshGroupCard(g);
          return;
        }
        if (d.kind === "group-issue") {
          const status = await verifyDyncapIfPresent(from, d); if (!scopeCurrent()) return; setActiveRoom(ctx);
          if (status.startsWith("  · refused")) return;
          const g = groupStore.get(String(d.groupId ?? ""));
          if (!g || !isMember(g, from)) return;
          const r = d.issue as Record<string, unknown> | undefined;
          const title = r ? String(r.title ?? "").trim() : "";
          if (!title) return;
          const iid = String(r!.id ?? issueId(title));
          if (!g.issues.find((i) => i.id === iid)) {
            const iss: Issue = { id: iid, title, by: String(r!.by ?? peerLabel(from)), at: typeof r!.at === "number" ? r!.at as number : Date.now(), status: "open",
              ...(isRuleIssueKind(r!.rule) ? { rule: r!.rule } : {}),
              ...(isRatedSubject(r!.subject) ? { subject: { kind: r!.subject.kind, id: r!.subject.id, label: r!.subject.label } } : {}),
              ...(isRatingMethod(r!.ratingMethod) ? { ratingMethod: r!.ratingMethod } : {}),
              ...(isGroupOpenness(r!.openness) ? { openness: r!.openness } : {}), ...issueExtras(r!) };
            g.issues.push(iss);
            saveGroups(); renderGroups(); refreshGroupCard(g);
            addIssueCard(g, iss);
          }
          return;
        }
        if (d.kind === "group-vote") {
          const status = await verifyDyncapIfPresent(from, d); if (!scopeCurrent()) return; setActiveRoom(ctx);
          if (status.startsWith("  · refused")) return;
          const g = groupStore.get(String(d.groupId ?? ""));
          if (!g || !isMember(g, from)) return;
          const issue = g.issues.find((i) => i.id === String(d.issueId ?? ""));
          // A delegation's vote is kept: asking again is a new issue with a vote of its own.
          if (issue?.delegation && issue.pollId) return;
          if (issue) { issue.pollId = String(d.pollId ?? ""); issue.status = "open"; saveGroups(); renderGroups(); refreshGroupCard(g); refreshIssueCard(g, issue); if (issue.delegation) delegationVoteChanged(issue.delegation); }
          return;
        }
        if (d.kind === "group-msg") {
          // Per-group inbox: a member's message, surfaced only to fellow members.
          const status = await verifyDyncapIfPresent(from, d); if (!scopeCurrent()) return; setActiveRoom(ctx);
          if (status.startsWith("  · refused")) return;
          const g = groupStore.get(String(d.groupId ?? ""));
          const text = String(d.text ?? "");
          if (!g || !isMember(g, from) || !isMember(g, myPeerId()) || !text) return;
          addMessage(from, `🏛 ${g.name}: ${text}`, "peer", peerLabel(from));
          return;
        }
        if (d.kind === "sync-gov") {
          const status = await verifyDyncapIfPresent(from, d); if (!scopeCurrent()) return; setActiveRoom(ctx);
          if (status.startsWith("  · refused")) return;
          if (!Array.isArray(d.groups)) return;
          let changed = 0;
          for (const raw of d.groups as unknown[]) {
            if (!raw || typeof raw !== "object") continue;
            const gid = String((raw as Record<string, unknown>).id ?? "");
            const had = groupStore.has(gid);
            if (mergeGroupFromSync(raw)) {
              changed++;
              const g = groupStore.get(gid);
              if (g) { if (!had) addGroupCard(g); else refreshGroupCard(g); }
            }
          }
          if (changed) { saveGroups(); renderGroups(); retryHeldDelegations(); }
          return;
        }
        if (d.kind === "qos-recovery-ready") {
          if (ctx.qpeer === newPeer && d.version === 1) {
            remoteRecoveryReady.add(from);
            offerJournal(from);
          }
          return;
        }
        if (d.kind === "qos-checkpoint") {
          if (ctx.qpeer === newPeer && negotiatedRecovery.has(from) &&
              ctx.dyncapChains.get(from)?.contested === false) qosCommandFor(ctx)?.receiveCheckpoint(from, d.snapshot);
          return;
        }
        if (d.kind === "qos-journal-sync") {
          if (ctx.qpeer !== newPeer || !negotiatedRecovery.has(from)) return;
          const now = Date.now();
          if (now - (receivedJournal.get(from) ?? -Infinity) < JOURNAL_REPAIR_INTERVAL) return;
          const author = ctx.dyncapChains.get(from);
          if (!author || author.contested) return;
          const qos = qosCommandFor(ctx);
          if (!qos) return;
          receivedJournal.set(from, now);
          const report = (message: string) => {
            if (ctx.qpeer !== newPeer) return;
            const previousRoom = activeRoom;
            setActiveRoom(ctx);
            try { addMessage("", message, "system"); } finally { setActiveRoom(previousRoom); }
          };
          if (d.events === null) {
            report("Peer QOS journal exceeds the automatic recovery limit");
            return;
          }
          void qos.recoverPeerJournal(from, author.anchor, d.events).then(added => {
            if (added === null) report("Refused part or all of a peer QOS journal");
            else if (added > 0) report(`Recovered ${added} QOS events from a peer`);
          }).catch(() => report("Peer QOS journal recovery failed"));
          return;
        }
        if (d.kind === "qos-event") {
          const qos = qosCommandFor(ctx);
          if (!qos) return;
          const accepted = await qos.ingest(from, d);
          if (!accepted) addMessage("", `⚠ refused a QOS event from ${peerLabel(from)}`, "system");
          return;
        }
        if (d.kind === "file-start") { attachments.fileStart(d); return; }
        if (d.kind === "file-chunk") { attachments.fileChunk(from, d); return; }
        if (d.kind === "call-start") {
          if (isUiActive()) calls.peerStarted(from);
          addMessage("", `📞 ${peerLabel(from)} started a call — click Join Call to join`, "system");
          return;
        }
        if (d.kind === "call-end") {
          calls.peerGone(from);
          addMessage("", `📵 ${peerLabel(from)} left the call`, "system");
          return;
        }
        if (d.kind === "library-entry") {
          const status = await verifyDyncapIfPresent(from, d); if (!scopeCurrent()) return; setActiveRoom(ctx);
          if (status.startsWith("  · refused")) return;
          const entry = addLibraryEntry(d.entry);
          if (entry) {
            addMessage("", `○ ${peerLabel(from)} added ${entry.name}  ${fmtFileSize(entry.size)}  `
              + `${shortHash(entry.hash)}  — /file list`, "system");
          }
          return;
        }
        // The lib-* transfer envelopes are the fetch module's, and are not
        // dyncap-signed: the hash is what makes an arrival trustworthy, so a
        // signature would prove only who sent bytes that are checked anyway.
        if(d.kind==="lib-proxy-grant"){
          if(direct&&ctx.qpeer?.directChannelIdentity(from)&&typeof d.id==="string"&&/^[0-9a-f]{64}$/.test(d.id)){
            addMessage("", "Private file invitation: /file proxy get "+from+" proxy:"+d.id+" (local only)", "system");
          }
          return;
        }
        if(String(d.kind??"").startsWith("lib-")&&d.proxy===true){
          if(direct)privateLibrary(ctx).fetch.inbound(from,d,true);
          return;
        }
        if (String(d.kind ?? "").startsWith("lib-")) { libraryFetch.inbound(from, d); return; }
        if (d.kind === "library-have") {
          const status = await verifyDyncapIfPresent(from, d); if (!scopeCurrent()) return; setActiveRoom(ctx);
          if (status.startsWith("  · refused")) return;
          noteHolder(from, d.hashes);
          return;
        }
        if (d.kind === "sync-library") {
          const status = await verifyDyncapIfPresent(from, d); if (!scopeCurrent()) return; setActiveRoom(ctx);
          if (status.startsWith("  · refused")) return;
          const list = Array.isArray(d.entries) ? d.entries : [];
          let added = 0;
          for (const raw of list.slice(0, 500)) if (addLibraryEntry(raw)) added++;
          if (added) addMessage("", `+${added} librar${added === 1 ? "y entry" : "y entries"} via sync`, "system");
          return;
        }
        if (d.kind === "goal-share") {
          if (!d.dyncap || typeof d.dyncap !== "object") return;   // share is signed by construction
          const status = await verifyDyncapIfPresent(from, d); if (!scopeCurrent()) return; setActiveRoom(ctx);
          if (status.startsWith("  · refused")) return;
          const g = d.goal as Record<string, unknown> | undefined;
          const text = g && typeof g.text === "string" ? g.text.trim() : "";
          if (!text) return;
          const priority = g && typeof g.priority === "string" ? ` · ${g.priority}` : "";
          addMessage(from, `🎯 shared goal: ${text}${priority}`, "peer", peerLabel(from));
          return;
        }
        if (d.kind === "record") {
          addMessage("", `${d.on ? "⏺" : "⏹"} ${peerLabel(from)} ${d.on ? "is recording their screen" : "stopped recording"}`, "system");
          return;
        }
        if (d.kind === "chat" || "text" in d) {
          const text = "text" in d ? String(d.text) : String(d.message ?? JSON.stringify(d));
          addChat(from, text, "peer", peerLabel(from));
          return;
        }
      }
      addMessage(from, JSON.stringify(data), "peer", peerLabel(from));
      } finally { setActiveRoom(prev); }
    },
    onChannelOpen(peerId) {
      const prev = activeRoom; setActiveRoom(ctx);
      try {
        // A direct WebRTC link — what a call or a file transfer needs. The
        // handshake (name, sync-*) no longer hangs off this: it rides the
        // relayed control plane in onPeerReady below, so a peer we never get
        // a direct path to still gets it. Here: the roster (a remote-
        // initiated link is proof of presence too) and the ⚠ that this
        // link resolves.
        peers.add(peerId);
        // If we said this peer was unreachable, say that it worked out — a
        // warning left standing after the thing it warned about has fixed
        // itself teaches people to ignore warnings.
        if (unreachableWarned.delete(peerId)) {
          addMessage("", `✓ connected to ${peerLabel(peerId)} after all`, "system");
        }
        void deliverProxyInvites(ctx, peerId).catch(() => {});
        renderPeers();
      } finally { setActiveRoom(prev); }
    },
    onPeerReady(peerId) {
      const prev = activeRoom; setActiveRoom(ctx);
      try {
        // This peer can be sent to (fresh in the room, or we are): the
        // handshake — who we are and everything the room has agreed so far.
        // Fires once per session pairing, never on a silent resume, so a
        // socket blip does not re-serve the room's whole state.
        peers.add(peerId);
        renderPeers();
        announceGroupIdentity(ctx, peerId);
        signedSend(peerId, { kind: "name", name: myName, qosRecovery: 1 });
        void deliverProxyInvites(ctx, peerId).catch(() => {});
        // Ratings you published to this room, so a joiner sees them too. Only
        // your own: nobody relays someone else's.
        const pubHere = ratingsForIdentity()?.list().filter((r) => r.publishedTo?.includes(ctx.roomId)) ?? [];
        if (pubHere.length) signedSend(peerId, { kind: "rating-sync", ratings: pubHere.slice(0, 200).map((r) => ({
          subject: { kind: r.kind, id: r.id, label: r.label }, value: r.value, at: r.at })) });
        // Recovery payloads are sent only after the remote name handshake
        // explicitly advertises support; live events and chat are unchanged.
        // The conversation so far, as this browser saw it, so a joiner reads
        // the room from where it is rather than from an empty screen.
        const said = transcriptForSync(chatLinesForSync());
        if (said.length > 0) signedSend(peerId, { kind: "sync-chat", lines: said });
        if (lemmaStore.size > 0) {
          const entries = Array.from(lemmaStore.entries()).map(([name, e]) => ({
            name, twists: e.twists, who: e.who, cap: e.cap, dyncap: e.dyncap,
            event: e.event, decision: e.decision, text: e.text,
          }));
          for(const batch of syncBatches("sync-lemmas",entries,()=>console.warn("Oversized sync record retained locally")))signedSend(peerId,batch);
        }
        if (knownCurrencies.size > 0) {
          const entries = Array.from(knownCurrencies.values());
          for(const batch of syncBatches("sync-currencies",entries,()=>console.warn("Oversized sync record retained locally")))signedSend(peerId,batch);
        }
        if (seriesTerms.size > 0) {
          const entries = Array.from(seriesTerms.values());
          signedSend(peerId, { kind: "sync-series", entries });
        }
        if (pollStore.size > 0) {
          const polls = Array.from(pollStore.values());
          signedSend(peerId, { kind: "sync-polls", polls });
        }
        for (const record of ctx.evidence.records()) ctx.qpeer?.send(peerId, { kind: "deliberation-evidence", record, sync: true });
        for (const record of ctx.consent.records()) ctx.qpeer?.send(peerId, { kind: "consent-record", record, sync: true });
        for (const [id, review] of ctx.consent.reviewEntries()) {
          ctx.qpeer?.send(peerId, { kind: "decision-review", id, review, sync: true });
        }
        for (const record of ctx.ideation.records()) ctx.qpeer?.send(peerId, { kind: "ideation-record", record, sync: true });
        if (dyncapState && ctx.qpeer) {
          for (const record of ctx.ideation.routesFor(dyncapState.seed, ctx.qpeer.peerId)) ctx.qpeer.send(peerId, { kind: "ideation-route", record });
        }
        // Every voice of every wiki page, in envelopes kept well under the
        // relay's frame cap (a page alone may be up to wiki.MAX_PAGE_BYTES).
        for (const batch of wikiSyncBatches()) signedSend(peerId, { kind: "sync-wiki", entries: batch });
        for (const batch of wikiProposalBatches()) signedSend(peerId, { kind: "sync-wiki-proposals", proposals: batch });
        if (libraryStore.size > 0) {
          // The index, never the bytes: a joiner learns what the room has and
          // asks for what it wants.
          signedSend(peerId, { kind: "sync-library", entries: Array.from(libraryStore.values()) });
        }
        // And what we are holding, so their list says what can be had rather
        // than only what once existed.
        announceHeld(peerId);
        for (const group of groupStore.values()) signedSend(peerId, { kind: "sync-gov", groups: [group] });
        for (const batch of delegationBatches(ctx.delegations)) signedSend(peerId, { kind: "sync-delegations", ...batch });
        for (const records of ctx.decisions.batches()) ctx.qpeer?.send(peerId, { kind: "decision-records", records });
        if (macroStore.size > 0) {
          const macros = Array.from(macroStore.values());
          signedSend(peerId, { kind: "sync-macros", macros });
        }
      } finally { setActiveRoom(prev); }
    },
    onPeerJoined(id) {
      const prev = activeRoom; setActiveRoom(ctx);
      try {
        // A call in progress has no invite list — it's for whoever's in the
        // room — so a peer who joins mid-call needs the same guaranteed
        // direct connection start() gives everyone already present (media
        // can't be relayed the way a data-channel message can under the
        // bounded-degree overlay). Harmless no-op when no call is active.
        if (calls.inCall()) qpeer?.pinNeighbor(id);
        const pending = pendingLeaves.get(id);
        if (pending !== undefined) {
          clearTimeout(pending);
          pendingLeaves.delete(id);
          peers.add(id);
          if (!peerSeenAt.has(id)) peerSeenAt.set(id, Date.now());
          renderPeers();
          return;
        }
        if (peers.has(id)) return;
        peers.add(id);
        peerSeenAt.set(id, Date.now());
        renderPeers();
        // Wait for the peer's name before announcing — browsers send it right after
        // the channel opens — so the line shows a name, not a raw id; fall back to the
        // id after a timeout. Fired early by the name handler; cleared on leave.
        if (!pendingJoins.has(id)) {
          pendingJoins.set(id, setTimeout(() => {
            const p2 = activeRoom; setActiveRoom(ctx);
            try { announceJoin(id); } finally { setActiveRoom(p2); }
          }, 5000));
        }
      } finally { setActiveRoom(prev); }
    },
    onPeerLeft(id) {
      // Idempotent: the data-channel close, a connection "failed"/"closed", and
      // the signaling "left" broadcast can all report the same departure. Don't
      // stack grace timers — one pending leave per peer.
      if (pendingLeaves.has(id)) return;
      // The setTimeout fires later — capture ctx in the closure so the
      // delayed work runs against the right room even if activeRoom has
      // changed in the meantime.
      const timer = setTimeout(() => {
        const prev = activeRoom; setActiveRoom(ctx);
        try {
          pendingLeaves.delete(id);
          peers.delete(id);
          receivedJournal.delete(id);
          negotiatedRecovery.delete(id);
          offeredJournal.delete(id);
          remoteRecoveryReady.delete(id);
          confirmedRecovery.delete(id);
          // Their bytes left with them: availability is about who is here, and
          // a departed holder listed as one is the broken link this design is
          // built to avoid.
          forgetHolder(id);
          peerSeenAt.delete(id);
          // A peer that has left and comes back is announced as joining, so the
          // "connected after all" line would be a second announcement of the
          // same event, out of order with it. That line is for a peer that was
          // flagged and then connected without ever leaving.
          unreachableWarned.delete(id);
          renderPeers();
          // If their join was never announced (no name arrived / a quick refresh),
          // stay silent on the leave too — no "<id> joined"/"left" noise.
          const pj = pendingJoins.get(id);
          if (pj !== undefined) { clearTimeout(pj); pendingJoins.delete(id); }
          else addMessage("", `${peerLabel(id)} left`, "system");
          peerNames.delete(id);
          // NOTE: peerAgents is deliberately NOT cleared here — it is a sticky
          // cache (like lastKnownNames). A flapping AI daemon whose signaling
          // drops keeps its 🤖 badge across the reconnect instead of flashing an
          // unlabelled peer; a genuinely-departed peer's stale role never renders
          // (renderPeers only badges ids still in `peers`). It is only reset if
          // the peer re-announces itself as a non-agent (see the `name` handler).
          calls.peerGone(id);
        } finally { setActiveRoom(prev); }
        // 15s grace (was 6s): a flaky free-tier signaling server can take >6s to
        // reconnect a dropped agent, so a shorter window logs a spurious left/join
        // pair on every hiccup. 15s absorbs the common reconnect cycle silently;
        // a genuinely-departed peer just lingers in the roster a few extra seconds.
      }, 15_000);
      // The pendingLeaves mutation happens synchronously; wrap it too.
      const prev = activeRoom; setActiveRoom(ctx);
      try { pendingLeaves.set(id, timer); } finally { setActiveRoom(prev); }
    },
    onRemoteTrack(peerId, stream) {
      const prev = activeRoom; setActiveRoom(ctx);
      try {
        if (isUiActive()) calls.remoteStream(peerId, stream);
        // A peer who arrives mid-recording still belongs on it.
        recorder.addAudio(stream);
      }
      finally { setActiveRoom(prev); }
    },
    // posix-net's socket channels — see docs/connection.md "posix-net".
    // Distinct from onChannelOpen/onMessage above: this traffic never rides
    // the chat flood relay, so it gets its own dispatch straight into `net`.
    onSocketChannelOpen(peerId, kind) {
      const prev = activeRoom; setActiveRoom(ctx);
      try { net.onTransportChannelOpen(peerId, kind); } finally { setActiveRoom(prev); }
    },
    onSocketMessage(peerId, kind, data) {
      const prev = activeRoom; setActiveRoom(ctx);
      try { net.onTransportMessage(peerId, kind, data); } finally { setActiveRoom(prev); }
    },
  });
  // Built from newPeer, which now exists — see the forward-declaration note
  // above. posix-net.ts never touches QOSPeer directly; these three methods
  // are its entire surface (SocketTransport in posix-net.ts).
  net = new PosixNet({
    selfId: newPeer.peerId,
    pinNeighbor: (peerId) => newPeer.pinNeighbor(peerId),
    hasSocketChannel: (peerId, kind) => newPeer.hasSocketChannel(peerId, kind),
    sendSocketFrame: (peerId, kind, data) => newPeer.sendSocketFrame(peerId, kind, data),
  });
  recoveryPeers.set(newPeer, confirmedRecovery);
  setQpeer(newPeer);
  setPosixNet(net);
  newPeer.connect();
}

// ---------------------------------------------------------------------------
// Send
// ---------------------------------------------------------------------------

/**
 * Lines held back from a `\`-continued entry or a multi-line paste, waiting for
 * the line that finishes the message. The composer is a single-line <input> —
 * it cannot show a newline, let alone hold one — so this is where a message's
 * earlier lines live until it is sent.
 */
let pendingLines: string[] = [];
const MSG_PLACEHOLDER_FULL = msgInput.placeholder;
/** What the empty composer says — plainer in the Simple experience. */
const msgPlaceholder = (): string =>
  experience.tier === "simple" ? "Message the room…" : MSG_PLACEHOLDER_FULL;

/** Show how many lines are held, so a half-entered message is never invisible. */
function paintPending(): void {
  const n = pendingLines.length;
  msgInput.placeholder = n
    ? `${n} line${n === 1 ? "" : "s"} held · Shift+Enter for another · Enter sends · Esc discards`
    : msgPlaceholder();
  msgInput.classList.toggle("continued", n > 0);
}

function discardPending(): void { pendingLines = []; paintPending(); }

/**
 * Hold the line in the box and start a new one. Two ways to ask for it: end the
 * line with `\`, or press Shift+Enter. The backslash is the join itself, so it
 * is dropped; Shift+Enter adds no character, so the line is held as typed —
 * including an empty one, which is how a blank line gets into a message.
 */
function holdLine(dropTrailingBackslash: boolean): void {
  const line = msgInput.value;
  pendingLines.push(dropTrailingBackslash ? line.trimEnd().slice(0, -1) : line);
  msgInput.value = "";
  // The box is empty now, so any open completion menu is stale. Assigning
  // .value fires no "input" event, so it will not close itself.
  palette.hide();
  paintPending();
}

/**
 * A page that embeds this room (jimscarver.com/talk/) puts its own header above
 * the iframe, and on a phone that squeezes the transcript. After the visitor's
 * first prompt, continue in the room's own tab. Nothing happens when the app is
 * already the top-level page, or if the browser blocks the pop-up.
 *
 * The tab is opened at the capability-free URL — what the address bar itself
 * shows while hidden — never `window.location.href`, which carries
 * `room=cap:room:…` whenever the visitor had revealed it. `qos-active-room`
 * brings the room back in the new tab.
 */
let ownTabOpened = false;
function continueInOwnTab(): void {
  if (ownTabOpened) return;
  ownTabOpened = true;
  if (window.self === window.top) return;
  const here = window.location.pathname + window.location.search + roomHash(activeRoom.roomId, false);
  try { window.open(here, "_blank", "noopener"); } catch { /* pop-up blocked: stay here */ }
}

function send(): void {
  const line = msgInput.value;
  if (/\\$/.test(line.trimEnd())) { holdLine(true); return; }
  // With lines held, drop only surrounding blank lines — trimming the whole
  // block would eat the first line's indentation, and a pasted program is
  // usually indented.
  const text = pendingLines.length
    ? pendingLines.concat(line).join("\n").replace(/^\n+/, "").replace(/\s+$/, "")
    : line.trim();
  // Nothing to send: let go of any held lines too, or Enter on an empty box
  // would sit there doing nothing with the box still marked as holding some.
  if (!text) { discardPending(); return; }
  if (!qpeer) return;
  // Private proxy commands exit before the shared input pipeline.
  // Never echo their raw arguments into history, qlf or the session dump.
  const privateFile=/^\/files?\s+proxy(?:\s+([\s\S]*))?$/i.exec(text.trim());
  if(privateFile){
    discardPending();
    msgInput.value="";
    palette.hide();
    addMessage("","/file proxy (local)","self");
    privateLibraryCommand(activeRoom,privateFile[1]??"",t=>addMessage("",t,"system"));
    return;
  }
  discardPending();
  if (isPrivateGoalCommand(text)) {
    msgInput.value = "";
    palette.hide();
    try { handleCommand(text, { directInput: true }); }
    catch { showPrivateGoalOutput("Personal goal operation failed; inspect the private overview."); }
    return;
  }
  // Sealed ideas must stay out of chat, the command history and /dump.
  const ideationCommand = /^\/ideate(?:\s|$)/i.test(text);
  if (!ideationCommand) pushHistory(text);
  msgInput.value = "";
  // The box is empty now, so any open completion/usage menu is stale.
  // Assigning .value fires no "input" event, so it will not close itself —
  // same fix as holdLine() above, applied here too: without it, a usage hint
  // painted while typing a command (e.g. "/facil ") is left on screen after
  // Enter sends the line, sitting over the transcript until something else
  // happens to touch the palette.
  palette.hide();
  if (ideationCommand) { handleCommand(text); return; }
  if (text.startsWith("//")) {
    const escaped = text.slice(1);
    qpeer.broadcast({ kind: "chat", text: escaped });
    addChat("", escaped, "self");
    return;
  }
  // `++text` escapes a literal `+` line into chat, the way `//` does for `/`.
  if (text.startsWith("++")) {
    const escaped = text.slice(1);
    qpeer.broadcast({ kind: "chat", text: escaped });
    addChat("", escaped, "self");
    return;
  }
  // `+name` is a user-defined command. Only an identifier-shaped name is taken
  // as one: "+1" is agreement, not a call, and goes to chat like any other
  // message. The commands a macro runs broadcast on their own terms, so the
  // room sees what happened without the invocation needing its own envelope.
  if (/^\+[A-Za-z][A-Za-z0-9_-]*/.test(text)) {
    addMessage("", text, "self");
    runMacroLine(text);
    return;
  }
  // `$name(…)` runs a chain macro (see runDollarLine); `$( … )` is an inline
  // program. `$1`, `$5 agreed`, a bare `$` — all chat.
  if (/^\$[A-Za-z][A-Za-z0-9_-]*/.test(text) || /^\$\s*\(/.test(text)) {
    addMessage("", text, "self");
    runDollarLine(text);
    return;
  }
  if (text.startsWith("/")) {
    const parts = text.slice(1).trim().split(/\s+/);
    const cmd = parts[0].toLowerCase();
    const arg = parts.slice(1).join(" ");
    addMessage("", text, "self");
    const lines = handleCommand(text, { directInput: true });
    if (cmd !== "help" && cmd !== "dump") {
      sessionLog.push({ who: myName || "you", cmd, arg, summary: lines[0] ?? "" });
    }
    if (lines.length > 0 && cmd !== "help" && cmd !== "grant" && cmd !== "lemma" && cmd !== "wiki" && cmd !== "decide" && cmd !== "decision" && cmd !== "note" && cmd !== "rdv" && cmd !== "forget" && cmd !== "remove" && cmd !== "retract" && cmd !== "rm" && cmd !== "gov" && cmd !== "dyncap" && cmd !== "qos" && cmd !== "ask" && cmd !== "agent" && cmd !== "agents" && cmd !== "goal" && cmd !== "rate" && cmd !== "ps" && cmd !== "kill" && cmd !== "probe" && cmd !== "room" && cmd !== "share" && cmd !== "channel" && cmd !== "script" && cmd !== "persist" && cmd !== "rhoqu" && cmd !== "macro" && cmd !== "macros" && cmd !== "rholang" && cmd !== "estimate" && cmd !== "delegate" && cmd !== "facil" && cmd !== "facilitator" && cmd !== "scribe" && cmd !== "skeptic" && cmd !== "observer" && cmd !== "greeter" && cmd !== "password" && cmd !== "login" && cmd !== "name" && cmd !== "render" && cmd !== "animate" && cmd !== "record" && cmd !== "ice" && cmd !== "conn" && cmd !== "socket" && cmd !== "search" && cmd !== "solve" && cmd !== "reset") {
      qpeer.broadcast({ kind: "qlf", cmd, arg, lines });
    }
    return;
  }
  continueInOwnTab();
  qpeer.broadcast({ kind: "chat", text });
  addChat("", text, "self");
}

// ---------------------------------------------------------------------------
// Share link
// ---------------------------------------------------------------------------

/**
 * The URL that lets someone else in. Built from the active room rather than
 * read off the address bar, which may deliberately no longer carry it.
 */
function roomUrl(roomId: string = activeRoom.roomId): string {
  // An invite carries the room's suggested Experience (an advisory hint the
  // joiner's Settings offers, never applies). The address bar does not.
  const suggested = suggestedTierFor(roomId) ?? experience.tier;
  return `${window.location.origin}${window.location.pathname}${roomHash(roomId, true, suggested)}`;
}

function updateShareLink(): void {
  const url = roomUrl();
  // The sidebar's room line is on screen the whole time, so it is the same
  // surface as the address bar and is masked with it.
  roomIdEl.textContent = hideRoom ? shortId(activeRoom.roomId) : activeRoom.roomId;
  if (hideRoom) {
    // No href either: the real URL shows in the status bar on hover, which is
    // the same screen the point of hiding it was to keep it off.
    shareLink.removeAttribute("href");
    shareLink.className = "hidden-cap";
    shareLink.textContent = "hidden — copy to share it";
    shareLink.title = "The room capability is hidden. Copy puts it on your clipboard; 👁 reveals it.";
  } else {
    shareLink.href = url;
    shareLink.className = "";
    shareLink.textContent = url;
    shareLink.title = url;
  }
  hideBtn.textContent = hideRoom ? "👁" : "🙈";
  hideBtn.title = hideRoom
    ? "Reveal the room capability (it goes back into the address bar)"
    : "Hide the room capability — keep it off screen shares and recordings";
}

// Simple and Advanced show one invite button in place of the share row's raw
// link, copy and reveal controls. It copies the same URL the copy button does.
const inviteBtn = document.getElementById("invite-btn") as HTMLButtonElement | null;

async function writeClipboard(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard && typeof navigator.clipboard.writeText === "function") {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch { /* fall through to the selection fallback */ }
  try {
    const ta = document.createElement("textarea");
    ta.value = text;
    ta.setAttribute("readonly", "");
    ta.style.position = "fixed";
    ta.style.top = "-1000px";
    ta.style.opacity = "0";
    document.body.appendChild(ta);
    ta.select();
    const exec = (document as Document & { execCommand?: (cmd: string) => boolean }).execCommand;
    const ok = typeof exec === "function" ? exec.call(document, "copy") : false;
    ta.remove();
    return ok;
  } catch { return false; }
}

function showInviteFallback(url: string): void {
  const overlay = document.createElement("div");
  overlay.className = "room-name-overlay";
  const card = document.createElement("div");
  card.className = "room-name-card";
  card.setAttribute("role", "dialog");
  card.setAttribute("aria-modal", "true");
  card.setAttribute("aria-label", "Invite link");
  const title = document.createElement("div");
  title.className = "room-name-title";
  title.textContent = "Copy this invite link";
  const label = document.createElement("label");
  label.className = "room-name-label";
  label.textContent = "Clipboard was unavailable — select and copy the link";
  label.htmlFor = "invite-fallback-link";
  const input = document.createElement("input");
  input.type = "text";
  input.id = "invite-fallback-link";
  input.className = "room-name-input";
  input.readOnly = true;
  input.value = url;
  const row = document.createElement("div");
  row.className = "room-name-row";
  const closeBtn = document.createElement("button");
  closeBtn.type = "button";
  closeBtn.className = "room-name-ok";
  closeBtn.textContent = "Close";
  row.append(closeBtn);
  card.append(title, label, input, row);
  overlay.appendChild(card);
  document.body.appendChild(overlay);
  const close = (): void => {
    document.removeEventListener("keydown", onKey, true);
    overlay.remove();
  };
  const onKey = (e: KeyboardEvent): void => {
    if (e.key === "Escape") { e.preventDefault(); close(); }
  };
  document.addEventListener("keydown", onKey, true);
  closeBtn.addEventListener("click", close);
  overlay.addEventListener("click", (e) => { if (e.target === overlay) close(); });
  setTimeout(() => { input.focus(); input.select(); }, 0);
}

async function copyInviteLink(button: HTMLButtonElement | null, copiedLabel = "✓ Link copied — send it to someone"): Promise<boolean> {
  const url = roomUrl();
  const ok = await writeClipboard(url);
  if (!ok) {
    showInviteFallback(url);
    return false;
  }
  if (button) {
    if (!button.dataset.copyLabel) button.dataset.copyLabel = button.textContent ?? "";
    button.textContent = copiedLabel;
    const timer = setTimeout(() => {
      if (button.isConnected) button.textContent = button.dataset.copyLabel ?? "";
    }, 2000);
    // Keep only the latest timer per button.
    const prior = (button as HTMLButtonElement & { _copyTimer?: ReturnType<typeof setTimeout> })._copyTimer;
    if (prior) clearTimeout(prior);
    (button as HTMLButtonElement & { _copyTimer?: ReturnType<typeof setTimeout> })._copyTimer = timer;
  }
  return true;
}

inviteBtn?.addEventListener("click", () => { void copyInviteLink(inviteBtn); });
copyBtn.addEventListener("click", () => { void copyInviteLink(copyBtn, "copied!"); });

hideBtn.addEventListener("click", () => setHideRoom(!hideRoom));

// A `[label](help:cmd)` link anywhere in the transcript (the /help list, mostly)
// opens that command's detail — same as typing `/help cmd`. Delegated, so it
// works for lines replayed on a room switch too.
messagesEl.addEventListener("click", (e) => {
  const a = (e.target as HTMLElement | null)?.closest?.("a.cmd-link") as HTMLElement | null;
  if (!a) return;
  e.preventDefault();
  const cmd = a.dataset.help;
  if (!cmd) return;
  // Straight to handleCommand (not send()) so it works before a connection too —
  // /help is local and broadcasts nothing.
  addMessage("", `/help ${cmd}`, "self");
  handleCommand(`/help ${cmd}`);
});

function toggleSidebar(open?: boolean): void {
  const isOpen = open ?? !sidebarEl.classList.contains("open");
  sidebarEl.classList.toggle("open", isOpen);
  overlayEl.classList.toggle("open", isOpen);
}
toggleBtn.addEventListener("click", () => toggleSidebar());
overlayEl.addEventListener("click", () => toggleSidebar(false));
successOpenBtn.addEventListener("click", () => {
  if (!successDialog.open) successDialog.showModal();
  refreshSuccessPanel();
  toggleSidebar(false);
});
successCloseBtn.addEventListener("click", () => successDialog.close());

// ---------------------------------------------------------------------------
// Rich text (safe Markdown subset) + persistent chat transcript
// ---------------------------------------------------------------------------

function escapeHtml(s: string): string {
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

/** A deliberately small, XSS-safe Markdown renderer: everything is HTML-escaped
 *  first, then a fixed set of tags is re-introduced. No raw peer HTML is ever
 *  inserted, and link hrefs are constrained to http(s). */
function renderMarkdown(src: string): string {
  const codes: string[] = [];
  let s = escapeHtml(src);
  // fenced code blocks ``` … ``` (protect from further formatting)
  s = s.replace(/```([\s\S]*?)```/g, (_m, c: string) => {
    codes.push(`<pre class="code">${c.replace(/^\n/, "").replace(/\n$/, "")}</pre>`);
    return `@@@${codes.length - 1}@@@`;
  });
  // inline code `…`
  s = s.replace(/`([^`\n]+)`/g, (_m, c: string) => {
    codes.push(`<code>${c}</code>`);
    return `@@@${codes.length - 1}@@@`;
  });
  s = s.replace(/\*\*([^*\n]+)\*\*/g, "<strong>$1</strong>");
  s = s.replace(/(^|[^*])\*([^*\n]+)\*(?!\*)/g, "$1<em>$2</em>");
  // `[label](help:command)` — an in-app link to a command's detailed help.
  // The delegated click handler on #messages turns it into `/help command`.
  s = s.replace(/\[([^\]\n]+)\]\(help:([a-z][a-z-]*)\)/gi,
    '<a href="#" class="cmd-link" data-help="$2">$1</a>');
  s = s.replace(/\[([^\]\n]+)\]\((https?:\/\/[^\s)]+)\)/g,
    '<a href="$2" target="_blank" rel="noopener noreferrer">$1</a>');
  s = s.replace(/(^|\s)(https?:\/\/[^\s<]+)/g,
    '$1<a href="$2" target="_blank" rel="noopener noreferrer">$2</a>');
  s = s.replace(/\n/g, "<br>");
  s = s.replace(/@@@(\d+)@@@/g, (_m, i: string) => codes[Number(i)]);
  return s;
}

function loadChat(roomId: string): ChatLine[] {
  const loaded = loadCollection(localStorage, chatRecordSpec(roomId), () => [] as unknown[]);
  return loaded.status === "ok" ? (loaded.value as ChatLine[]) : [];
}

function saveChat(room: RoomContext): void {
  try {
    // Persist the transcript, but drop large media data-URLs (they'd blow the
    // localStorage quota). A media line reloads as a labelled placeholder.
    const slim = room.chatLog.slice(-200).map((l) =>
      l.media ? { ...l, media: { ...l.media, url: "" } } : l);
    saveCollection(localStorage, chatRecordSpec(room.roomId), slim as unknown[]);
  } catch { /* storage quota — drop silently */ }
}

/** This room's conversation lines as `sync-chat` carries them — ours under our own peer id. */
function chatLinesForSync(): TranscriptLine[] {
  const me = myPeerId();
  const out: TranscriptLine[] = [];
  for (const l of activeRoom.chatLog) {
    if (!l.chat || !l.at || !l.text) continue;
    const self = l.kind === "self";
    out.push({ from: self ? me : l.from, label: self ? (myName || undefined) : l.label, text: l.text, at: l.at });
  }
  return out;
}

/**
 * Merge a peer's transcript (`sync-chat`) into this room's log: lines we
 * already have are skipped, the rest go in at their time and are marked as
 * relayed by that peer, since a line in their transcript is their account of
 * who said it.
 */
function mergeChatFromPeer(relayer: string, raw: unknown): void {
  const incoming = sanitizeTranscript(raw, Date.now());
  if (!incoming.length) return;
  const me = myPeerId();
  const via = peerLabel(relayer);
  const { log, added } = mergeTranscript(activeRoom.chatLog, incoming, (l): ChatLine => {
    const self = l.from === me;
    // A name we already know for that id beats the one we were handed.
    const known = peerNames.get(l.from) || lastKnownNames.get(l.from);
    return {
      from: self ? "" : l.from, text: l.text, kind: self ? "self" : "peer",
      label: self ? undefined : (known || l.label || shortId(l.from)),
      at: l.at, chat: true, via,
    };
  }, me);
  if (!added) return;
  activeRoom.chatLog.splice(0, activeRoom.chatLog.length, ...log);
  trimChatLog(activeRoom);
  saveChat(activeRoom);
  if (isUiActive()) repaintChat(); else markUnread(activeRoom);
  addMessage("", `  · ${added} earlier message${added === 1 ? "" : "s"} from ${via}'s transcript`, "system");
}

function addMedia(from: string, media: MediaAttachment, kind: "peer" | "self", label?: string): void {
  const line: ChatLine = { from, text: "", kind, label, media, at: Date.now() };
  activeRoom.chatLog.push(line);
  trimChatLog(activeRoom);
  saveChat(activeRoom);
  if (isUiActive()) {
    renderChatLine(line);
    messagesEl.scrollTop = messagesEl.scrollHeight;
  } else {
    markUnread(activeRoom);
  }
}

// Shell-style input history: ArrowUp recalls previous submissions to edit and
// resend (handy after a command errors), ArrowDown walks forward and restores
// the in-progress draft at the end.
const inputHistory: string[] = [];
let histIdx = -1;     // -1 = editing the live draft; else an index into inputHistory
let histDraft = "";   // draft stashed when history navigation begins

function pushHistory(text: string): void {
  if (!text) return;
  if (inputHistory[inputHistory.length - 1] !== text) inputHistory.push(text);
  if (inputHistory.length > 200) inputHistory.shift();
  histIdx = -1;
  histDraft = "";
}

function setComposer(v: string): void {
  msgInput.value = v;
  const p = v.length;
  msgInput.setSelectionRange(p, p);
  palette.hide();      // don't pop the command menu while recalling history
}

// delta: -1 = older (ArrowUp), +1 = newer (ArrowDown). Returns true if handled.
function navHistory(delta: number): boolean {
  if (inputHistory.length === 0) return false;
  if (histIdx === -1) {
    if (delta > 0) return false;                 // ArrowDown while editing draft: ignore
    histDraft = msgInput.value;
    histIdx = inputHistory.length - 1;
  } else {
    const next = histIdx + delta;
    if (next >= inputHistory.length) {           // moved past newest → restore the draft
      histIdx = -1;
      setComposer(histDraft);
      return true;
    }
    histIdx = next < 0 ? 0 : next;               // clamp at oldest
  }
  setComposer(inputHistory[histIdx]);
  return true;
}

function showWelcome(): void {
  const div = document.createElement("div");
  div.className = "welcome";
  div.id = "welcome";
  // Relative, so it resolves under the /quantum-os/ base in production and
  // at the root in dev (the page is always the app root; rooms are the hash).
  const icon = "<h3><img class=\"welcome-icon\" src=\"qos-icon.svg\" alt=\"\">";
  if (experience.tier === "simple") {
    div.innerHTML =
      icon + "Welcome</h3>" +
      "<p>This is a private room – nothing is stored on a server.</p>" +
      "<ol>" +
      "<li>Type <strong>your name</strong> on the left.</li>" +
      "<li>Press <strong>Connect</strong>.</li>" +
      "<li>Click <strong>Copy invite link</strong> above to share your room access.</li>" +
      "<li>Chat below, or press <strong>Call</strong> to talk face to face.</li>" +
      "<li>To decide something together, use <strong>Poll</strong>, <strong>Estimate</strong> or <strong>Decision</strong> above.</li>" +
      "</ol>" +
      "<div class=\"tip\">More of the room is in Settings: Advanced adds notes, groups and automation; Expert shows everything. Typed commands always work.</div>";
  } else if (experience.tier === "advanced") {
    div.innerHTML =
      icon + "Welcome to QuantumOS</h3>" +
      "<p>A peer-to-peer room — no server holds your data.</p>" +
      "<ol>" +
      "<li>Set a <strong>display name</strong> in the left sidebar.</li>" +
      "<li>Click <strong>Connect</strong>, then copy the <strong>invite link</strong> and send it to a peer.</li>" +
      "<li>Use <strong>Poll</strong>, <strong>Estimate</strong> or <strong>Decision</strong> to decide together; <strong>Files</strong> shares documents.</li>" +
      "<li>Settings turns on notes, governance, custom commands and AI agents.</li>" +
      "</ol>" +
      "<div class=\"tip\"><strong>Markdown</strong> works: <code>**bold**</code>, <code>*italic*</code>, <code>`code`</code>, links. Type <code>/</code> for the commands this Experience offers.</div>";
  } else {
    div.innerHTML =
      icon + "Welcome to QuantumOS</h3>" +
      "<p>A peer-to-peer room — no server holds your data.</p>" +
      "<ol>" +
      "<li>Set a <strong>display name</strong> in the left sidebar.</li>" +
      "<li>Click <strong>Connect</strong>, then copy the <strong>share link</strong> and send it to a peer.</li>" +
      "<li>Type a message — <strong>Markdown</strong> works: <code>**bold**</code>, <code>*italic*</code>, <code>`code`</code>, links.</li>" +
      "<li>Use the <strong>action buttons</strong> above, or type <code>/</code> to browse every command.</li>" +
      "</ol>" +
      "<div class=\"tip\">Capabilities, lemmas, promissory notes and atomic swaps are all one click — or one slash — away.</div>";
  }
  const actions = document.createElement("div");
  actions.className = "welcome-actions";
  const action = (kind: string, label: string): HTMLButtonElement => {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "welcome-action";
    btn.dataset.welcomeAction = kind;
    btn.textContent = label;
    return btn;
  };
  const copyBtn = action("invite", "🔗 Copy invite link");
  const newBtn = action("new", "＋ New room");
  const joinBtn = action("join", "Join with a link");
  copyBtn.addEventListener("click", () => { void copyInviteLink(copyBtn); });
  newBtn.addEventListener("click", () => { void newRoomTab(); });
  joinBtn.addEventListener("click", () => { void joinRoomDialog(); });
  actions.append(copyBtn, newBtn, joinBtn);
  div.appendChild(actions);
  // A tier change may already have painted one; never show two.
  document.getElementById("welcome")?.remove();
  messagesEl.appendChild(div);
}

/** Replace the empty-room welcome when the Experience changes. */
function refreshWelcome(): void {
  if (!activeRoom || activeRoom.chatLog.length > 0) return;
  document.getElementById("welcome")?.remove();
  showWelcome();
}

function initUx(): void {
  palette = createPalette(
    {
      input: msgInput,
      say: (t) => addMessage("", t, "system"),
      // The Call action belongs to calls.ts; the palette only offers it.
      toggleCall: () => calls.toggle(),
      toggleRecord: () => recorder.toggle(),
      // A built line goes through the box, so it echoes, logs and reaches the
      // history exactly like one that was typed.
      run: (text) => { msgInput.value = text; send(); },
    },
    document.getElementById("cmd-menu"),
    { experience: () => experience },
  );
  palette.mountActions(document.getElementById("actions-row"));

  // Autocomplete: surface matching commands while the user types the command word.
  msgInput.addEventListener("input", () => {
    histIdx = -1;   // manual typing exits history recall; the text is now the draft
    palette.onInput(msgInput.value);
  });
  // Losing focus closes the panel — unless the panel is what took the focus.
  // Touching it to read it is not asking for it to go away.
  msgInput.addEventListener("blur", () => setTimeout(() => {
    if (!palette.justTouched()) palette.hide();
  }, 120));

  // Attachments: picker button, drag-and-drop, clipboard paste.
  const attachBtn = document.getElementById("attach-btn");
  const fileInput = document.getElementById("file-input") as HTMLInputElement | null;
  if (attachBtn && fileInput) {
    attachBtn.addEventListener("click", () => fileInput.click());
    fileInput.addEventListener("change", () => {
      if (fileInput.files && fileInput.files.length) attachments.send(fileInput.files);
      fileInput.value = "";
    });
  }
  const dropTarget = (messagesEl.closest(".main") as HTMLElement | null) ?? messagesEl;
  dropTarget.addEventListener("dragover", (e) => { e.preventDefault(); dropTarget.classList.add("dragover"); });
  dropTarget.addEventListener("dragleave", () => dropTarget.classList.remove("dragover"));
  dropTarget.addEventListener("drop", (e) => {
    e.preventDefault();
    dropTarget.classList.remove("dragover");
    if (e.dataTransfer?.files?.length) attachments.send(e.dataTransfer.files);
  });
  // Dropping on the library adds to the library; dropping on the chat sends an
  // attachment. Two drop targets because they are two different intentions —
  // one is "keep this and tell the room it exists", the other is "look at this".
  if (libraryDropEl) {
    const over = (on: boolean) => libraryDropEl.classList.toggle("over", on);
    libraryDropEl.addEventListener("dragover", (e) => { e.preventDefault(); over(true); });
    libraryDropEl.addEventListener("dragleave", () => over(false));
    libraryDropEl.addEventListener("drop", (e) => {
      e.preventDefault();
      // Stop it reaching the chat's drop target underneath, or one drop would
      // both index the file and broadcast it.
      e.stopPropagation();
      over(false);
      if (e.dataTransfer?.files?.length) addFilesToLibrary(e.dataTransfer.files);
    });
    libraryDropEl.addEventListener("click", () => addFilesToLibrary());
  }

  msgInput.addEventListener("paste", (e) => {
    const items = e.clipboardData?.items;
    if (!items) return;
    const files: File[] = [];
    for (const it of Array.from(items)) {
      if (it.kind === "file") { const f = it.getAsFile(); if (f) files.push(f); }
    }
    if (files.length) { e.preventDefault(); attachments.send(files); return; }
    // Multi-line text. An <input> cannot hold a newline: the browser flattens
    // the paste, so a pasted program silently arrived as one line — which for
    // rholang means a `//` comment swallowing everything after it. Hold every
    // line but the last, and leave the last in the box, so what you see is
    // where you are and Enter sends the whole paste.
    const pasted = e.clipboardData?.getData("text") ?? "";
    if (!pasted.includes("\n")) return;
    e.preventDefault();
    const lines = pasted.replace(/\r\n?/g, "\n").split("\n");
    const last = lines.pop() ?? "";
    const caret = msgInput.selectionStart ?? msgInput.value.length;
    const end = msgInput.selectionEnd ?? msgInput.value.length;
    // Paste at the caret, the same as a single-line paste would.
    lines[0] = msgInput.value.slice(0, caret) + lines[0];
    const after = msgInput.value.slice(end);
    pendingLines.push(...lines);
    msgInput.value = last + after;
    msgInput.setSelectionRange(last.length, last.length);
    paintPending();
  });

  // Live-call controls.
  calls = createCalls(
    {
      // Asked for rather than held: which peer is current changes as the user
      // switches room tabs.
      peer: () => qpeer,
      say: (t) => addMessage("", t, "system"),
      label: (id) => peerLabel(id),
      isAgent: (id) => peerAgents.has(id),
      roomPeers: () => [...peers],
      mediaBlocked: (strict) => {
        const p = qpeer;
        if (!p) return [];
        const stuck = strict
          ? new Set(["failed", "disconnected", "checking", "connecting", "new", "none"])
          : new Set(["failed", "disconnected"]);
        return p.connectionReport()
          .filter((r) => peers.has(r.peerId) && !peerAgents.has(r.peerId)
            && (stuck.has(r.connection) || r.ice === "failed"))
          .map((r) => r.peerId);
      },
      changed: () => paintCallButton(),
    },
    {
      bar:   document.getElementById("call-bar"),
      tiles: document.getElementById("call-tiles"),
      mute:  document.getElementById("call-mute")  as HTMLButtonElement | null,
      cam:   document.getElementById("call-cam")   as HTMLButtonElement | null,
      share: document.getElementById("call-share") as HTMLButtonElement | null,
      view:  document.getElementById("call-view")  as HTMLButtonElement | null,
      full:  document.getElementById("call-full")  as HTMLButtonElement | null,
    },
  );
  recorder = createRecorder(
    {
      say: (t) => addMessage("", t, "system"),
      // Nobody should be recorded silently, and the room cannot see the
      // browser's own recording indicator.
      announce: (on) => qpeer?.broadcast({ kind: "record", on }),
      // The room's voices, taken from the call rather than from whatever
      // surface was captured — a window share carries no audio at all.
      callAudio: () => calls.audioTracks(),
    },
    document.querySelector('#actions-row [data-action="record"]'),
  );
  libraryFetch = createLibraryFetch({
    peer: () => qpeer,
    say: (t) => addMessage("", t, "system"),
    label: (id) => peerLabel(id),
    // Serving only what we actually hold — the index is public, the bytes are
    // not, and a hash we never kept is not ours to answer for.
    bytesFor: (hash) => (heldFiles.has(hash) ? getBytes(hash) : Promise.resolve(null)),
    received: async (hash, file, name, mime) => {
      await putBytes(hash, file);
      heldFiles.add(hash);
      // An entry for something fetched from a peer who had it but never
      // indexed it: keep the name it arrived under.
      if (!libraryStore.has(hash) && !isRetracted("library", hash)) {
        const entry: LibraryEntry = {
          hash, name, mime, size: file.size,
          addedBy: myPeerId(), addedLabel: myName || shortId(myPeerId()), at: Date.now(),
        };
        libraryStore.set(hash, entry);
        signedBroadcast({ kind: "library-entry", entry });
      }
      saveLibrary();
      announceHeld();
      renderLibrary();
    },
  });
  attachments = createAttachments({
    peer: () => qpeer,
    say: (t) => addMessage("", t, "system"),
    label: (id) => peerLabel(id),
    // The transcript is app.ts's to keep, so appending to it stays here.
    addMedia,
  });
  document.getElementById("call-hangup")?.addEventListener("click", () => calls.end());
  document.getElementById("call-mute")?.addEventListener("click", () => calls.toggleMute());
  document.getElementById("call-cam")?.addEventListener("click", () => calls.toggleCam());
  document.getElementById("call-share")?.addEventListener("click", () => calls.toggleScreen());
  document.getElementById("call-view")?.addEventListener("click", () => calls.toggleView());
  document.getElementById("call-full")?.addEventListener("click", () => calls.toggleFull());

  // Experience: Settings owns the selector; applyExperience paints the DOM and
  // tells the palette, calls and welcome. A browser with pre-tier state gets the
  // one-time chooser, pre-selected per resolveExperience.
  settings = mountSettings({
    button: document.getElementById("settings-btn"),
    experience: () => experience,
    onChange: (exp) => applyExperience(exp),
    appearance: () => appearance,
    onAppearanceChange: (a) => applyAppearance(a),
    snapshot: () => ({
      experience,
      appearance,
      roomSuggestion: suggestedTierFor(activeRoom.roomId),
      roomName: roomDisplayName(activeRoom.roomId),
      version: appVersionEl?.textContent ?? "",
      loadError: settingsPrefsLoadError,
    }),
    commit: async () => {
      const expResult = await settingsPrefs.commitExperience(experience);
      if (!expResult.ok) return expResult;
      const appResult = await settingsPrefs.commitAppearance(appearance);
      if (!appResult.ok) return appResult;
      settingsPrefsLoadError = null;
      return { ok: true, revision: expResult.revision, mode: expResult.mode };
    },
    run: (text) => {
      msgInput.value = text;
      if (qpeer) { send(); return; }
      // Settings identity/help actions must work before Connect (msgInput is
      // disabled until signaling opens, so send() would drop the line).
      msgInput.value = "";
      addMessage("", text, "self");
      for (const line of handleCommand(text)) addMessage("", line, "system");
    },
  });
  // Paint the resolved Experience. Persist a fresh browser's explicit initial
  // choice (so a later qos-name does not make it look like a pre-tier browser
  // and re-open the chooser on reload), or migrate legacy flat keys once.
  applyExperience(experience, false);
  if (experience.legacyChoicePending) settings.open({ chooser: true });
  if (!experience.legacyChoicePending && initialExperience.status === "empty") {
    if (initialExperience.source === "legacy") void settingsPrefs.migrateLegacy();
    else void settingsPrefs.commitExperience(experience);
  }
}

// ---------------------------------------------------------------------------
// Polls: group decisions (approval / ranked-choice), dyncap-signed ballots,
// deterministic joiner-local tally
// ---------------------------------------------------------------------------

function myPeerId(): string { return qpeer?.peerId ?? "self"; }

function defaultOpenPoll(): Poll | null {
  let best: Poll | null = null;
  for (const p of pollStore.values()) {
    if (p.status === "open" && (!best || p.createdAt > best.createdAt)) best = p;
  }
  return best;
}
function findPoll(id?: string): Poll | null {
  return id ? (pollStore.get(id) ?? null) : defaultOpenPoll();
}

// Merge a Group received in a join handshake (sync-gov): adopt an unknown group
// whole; for a known group, union members / delegations / issues by latest `at`.
// Tombstoned groups are skipped. Returns whether anything changed.
/**
 * A registry URI, as `/rholang` writes and reads them: `rho:id:` + zbase32 of
 * the deployer key's hash. Checked rather than trusted because it arrives over
 * the wire — a group's durable name should not become a place to park text.
 */
/**
 * A locker a group you belong to has recorded.
 *
 * The focused group first, because that is the one you are working in; then any
 * other you are a member of, so a single group with a locker just works. Only
 * groups you are actually a member of — a locker is a directory somebody else
 * installed, and adopting one from a group you merely see would be adopting a
 * stranger's.
 */
function lockerFromGroups(): { group: string; uri: string } | null {
  const me = myPeerId();
  const focused = focusedGroup ? groupStore.get(focusedGroup) : undefined;
  const ordered = [focused, ...groupStore.values()].filter((g): g is Group => !!g);
  for (const g of ordered) {
    if (g.locker && isMember(g, me, dyncapState?.anchor)) return { group: g.name, uri: g.locker };
  }
  return null;
}

/**
 * Would the browser refuse this URL as mixed content?
 *
 * Only for http to a host that is not loopback. Loopback is "potentially
 * trustworthy" by the spec every browser implements, so an https page reaching
 * http://127.0.0.1 is allowed and refusing it here would block a node that
 * works. Note 127.0.0.1 is the loopback of whichever machine the *browser* runs
 * on — a node on another box needs that box's address, and then this rule bites
 * for real.
 */
function isBlockedMixedContent(url: string): boolean {
  if (!url.startsWith("http://")) return false;
  try {
    const h = new URL(url).hostname;
    const loopback = h === "localhost" || h.endsWith(".localhost") || h === "::1"
      || h === "[::1]" || /^127\./.test(h);
    return !loopback;
  } catch { return false; }
}

function looksLikeRegistryUri(s: string): boolean {
  return /^rho:id:[a-z0-9]{40,60}$/.test(s.trim());
}

/**
 * The three contract uris a group may carry, keeping only what is actually a
 * registry uri. Everything here arrives from a peer, so every field is checked
 * on the way in — a bad uri would send a member's delegation to a contract that
 * is not the group's, and nothing downstream would notice.
 */
function sanitizeChain(raw: Record<string, unknown>): ChainRefs {
  const out: ChainRefs = {};
  for (const k of ["inbox", "group", "issue"] as const) {
    const v = raw[k];
    if (typeof v === "string" && looksLikeRegistryUri(v)) out[k] = v.trim();
  }
  const hash = raw.charterHash;
  const id = raw.charterProposalId;
  const uri = raw.charterIssueUri;
  if (typeof hash === "string" && /^[a-f0-9]{64}$/.test(hash)
      && id === "success-charter-" + hash
      && typeof uri === "string" && looksLikeRegistryUri(uri)) {
    out.charterHash = hash;
    out.charterProposalId = id;
    out.charterIssueUri = uri;
  }
  return out;
}

function syncedMembers(raw: unknown): Group["members"] {
  const members: Group["members"] = Object.create(null);
  if (!raw || typeof raw !== "object") return members;
  for (const [peerId, m] of Object.entries(raw as Record<string, Partial<Member>>)) {
    if (!m || typeof m !== "object" || !peerId || ["__proto__", "constructor", "prototype"].includes(peerId)) continue;
    const validKey = typeof m.roomKey === "string" && /^[0-9a-f]{64}$/.test(m.roomKey);
    members[peerId] = {
      peerId, label: String(m.label ?? peerId.slice(0, 8)), role: m.role === "admin" ? "admin" : "member",
      at: typeof m.at === "number" ? m.at : 0, roomKey: validKey ? m.roomKey : undefined,
      anchor: typeof m.anchor === "string" && /^[0-9a-f]{64}$/.test(m.anchor) ? m.anchor : undefined,
      revAddr: typeof m.revAddr === "string" && /^1111[1-9A-HJ-NP-Za-km-z]{20,60}$/.test(m.revAddr) ? m.revAddr : undefined,
    };
  }
  return members;
}

function syncedDelegation(group: Group, from: string, raw?: Partial<Delegation>): Delegation | null {
  if (!raw || typeof raw.delegate !== "string") return null;
  const delegation = { delegate: raw.delegate, at: typeof raw.at === "number" ? raw.at : 0,
    fromAdmission: membershipReceipt(raw.fromAdmission), toAdmission: membershipReceipt(raw.toAdmission) };
  return delegationApplies(group, from, delegation) ? delegation : null;
}

function membershipReceipt(value: unknown): string | undefined {
  return typeof value === "string" && MEMBERSHIP_RECEIPT.test(value) ? value : undefined;
}

function mergeGroupFromSync(raw: unknown): boolean {
  if (!raw || typeof raw !== "object") return false;
  const r = raw as Record<string, unknown>;
  const id = String(r.id ?? "");
  if (!id || isRetracted("group", id)) return false;
  const inMembers = syncedMembers(r.members);
  const membership = r.membership as { root?: unknown; baseline?: unknown; records?: unknown; deferred?: unknown } | undefined;
  const inVaults = (r.vaults && typeof r.vaults === "object") ? r.vaults as Record<string, { handle?: string; anchor?: string; blob?: string; at?: number }> : {};
  const inDeleg = (r.delegations && typeof r.delegations === "object") ? r.delegations as Record<string, Partial<Delegation>> : {};
  const inTopic = (r.topicDelegations && typeof r.topicDelegations === "object") ? r.topicDelegations as Record<string, Record<string, Partial<Delegation>>> : {};
  const inIssues = Array.isArray(r.issues) ? r.issues as Array<Record<string, unknown>> : [];

  let existing = groupStore.get(id);
  const isNew = !existing;
  if (!existing) {
    if (signedGroupId(id)) {
      existing = groupFromRoot(activeRoom.roomId, id, membership?.root) ?? undefined;
      if (!existing) return false;
    } else {
      existing = {
        id, name: String(r.name ?? ""), creator: String(r.creator ?? ""), creatorLabel: String(r.creatorLabel ?? "?"),
        createdAt: typeof r.createdAt === "number" ? r.createdAt : 0,
        members: membership?.baseline ? syncedMembers(membership.baseline) : inMembers, delegations: {}, issues: [],
      };
    }
    groupStore.set(id, existing);
  }

  for (const [peer, key] of activeRoom.groupPeerKeys) bindMembershipPeer(existing, peer, key);
  const membershipEvidence = [
    ...(Array.isArray(membership?.records) ? membership.records : []),
    ...(Array.isArray(membership?.deferred) ? membership.deferred.slice(0,64) : []),
  ];
  let changed = mergeMembershipSnapshot(existing, activeRoom.roomId, membershipEvidence) || isNew;
  for (const [peer, key] of activeRoom.groupPeerKeys) {
    const member = Object.values(existing.members).find(m => m.roomKey === key);
    if (member && member.peerId !== peer && !existing.members[peer]) {
      rekeyMember(existing, member.peerId, peer);
      changed = true;
    }
  }
  pruneDelegations(existing);
  if (typeof r.treasury === "string" && !existing.treasury) { existing.treasury = r.treasury; changed = true; }
  if (typeof r.kudos === "string" && !existing.kudos) { existing.kudos = r.kudos; changed = true; }
  if (typeof r.uri === "string" && looksLikeRegistryUri(r.uri) && !existing.uri) { existing.uri = r.uri; changed = true; }
  if (typeof r.locker === "string" && looksLikeRegistryUri(r.locker) && !existing.locker) { existing.locker = r.locker; changed = true; }
  if (r.chain && typeof r.chain === "object") {
    const inc = sanitizeChain(r.chain as Record<string, unknown>);
    for (const k of ["inbox", "group", "issue"] as const) {
      if (inc[k] && !existing.chain?.[k]) { existing.chain = { ...existing.chain, [k]: inc[k] }; changed = true; }
    }
    if (inc.charterHash && inc.charterIssueUri === (existing.chain?.issue ?? inc.issue)) {
      if (existing.chain?.charterHash !== inc.charterHash) {
        existing.chain = { ...existing.chain, charterHash:inc.charterHash,
          charterProposalId:inc.charterProposalId, charterIssueUri:inc.charterIssueUri };
        changed=true;
      }
    }
  }
  for (const [pid, m] of Object.entries(inMembers)) {
    const current = existing.members[pid];
    if (!existing.membership && (!current || m.at > current.at)) {
      existing.members[pid] = { ...m, anchor: m.anchor ?? current?.anchor, revAddr: m.revAddr ?? current?.revAddr,
        roomKey: current?.roomKey ?? m.roomKey };
      changed = true;
    } else if (current && current.roomKey === m.roomKey) {
      if (m.anchor && !current.anchor) { current.anchor = m.anchor; changed = true; }
      if (m.revAddr && !current.revAddr) { current.revAddr = m.revAddr; changed = true; }
    }
  }
  // Union vaults (LWW by `at`; same-anchor overwrite only — squat-proof).
  for (const [h, v] of Object.entries(inVaults)) {
    const handle = canonHandle(String(v.handle ?? h));
    if (!handle || typeof v.blob !== "string" || !looksLikeVault(v.blob) || typeof v.anchor !== "string" || v.anchor.length !== 64) continue;
    const at = typeof v.at === "number" ? v.at : 0;
    existing.vaults ??= {};
    const cur = existing.vaults[handle];
    if (cur && (cur.anchor !== v.anchor || at <= cur.at)) continue;
    existing.vaults[handle] = { handle, anchor: v.anchor, blob: v.blob, at };
    changed = true;
  }
  for (const [pid, row] of Object.entries(inDeleg)) {
    const delegation = syncedDelegation(existing, pid, row);
    if (delegation && (!existing.delegations[pid] || delegation.at > existing.delegations[pid].at)) {
      existing.delegations[pid] = delegation;
      changed = true;
    }
  }
  for (const [iid, mp] of Object.entries(inTopic)) {
    if (!mp || typeof mp !== "object") continue;
    for (const [pid, row] of Object.entries(mp)) {
      const cur = existing.topicDelegations?.[iid]?.[pid];
      const delegation = syncedDelegation(existing, pid, row);
      if (!delegation || (cur && delegation.at <= cur.at)) continue;
      existing.topicDelegations ??= {};
      (existing.topicDelegations[iid] ??= {})[pid] = delegation;
      changed = true;
    }
  }
  for (const i of inIssues) {
    const iid = String(i.id ?? issueId(String(i.title ?? "")));
    const title = String(i.title ?? "");
    if (!title) continue;
    const cur = existing.issues.find((x) => x.id === iid);
    if (!cur) { existing.issues.push({ id: iid, title, by: String(i.by ?? "?"), at: typeof i.at === "number" ? i.at as number : 0, status: i.status === "closed" ? "closed" : "open", pollId: i.pollId ? String(i.pollId) : undefined,
      ...(isRuleIssueKind(i.rule) ? { rule: i.rule } : {}),
      ...(isRatedSubject(i.subject) ? { subject: { kind: i.subject.kind, id: i.subject.id, label: i.subject.label } } : {}),
      ...(isRatingMethod(i.ratingMethod) ? { ratingMethod: i.ratingMethod } : {}),
      ...(isGroupOpenness(i.openness) ? { openness: i.openness } : {}), ...issueExtras(i) }); changed = true; }
    else if (i.pollId && !cur.pollId) { cur.pollId = String(i.pollId); changed = true; }
  }
  // How votes count (#484): a newer recorded rule wins; a group that carries
  // none is pinned to what it counts by now, so a later rating can't flip it.
  // Once a group lets only a vote change its rules, a snapshot can change them
  // only with the closed vote that decided it (held here); a new group's first
  // snapshot is taken as it comes, like the rest of it.
  const rc = r.ruleChange;
  if (isRuleChange(rc) && (isNew || rc.mode === "vote" || ruleChangeMode(existing) === "admin" ||
      ruleDecision(existing, "change", rc.byIssue) === rc.mode) && mergeRuleChange(existing, rc)) changed = true;
  const vw = r.voteWeights;
  if (isVoteWeights(vw) && (isNew || ruleChangeMode(existing) === "admin" ||
      ruleDecision(existing, "weights", vw.byIssue) === vw.rule) && mergeVoteWeights(existing, vw)) changed = true;
  const dg = r.delegating;
  if (isDelegating(dg) && (isNew || ruleChangeMode(existing) === "admin" ||
      ruleDecision(existing, "delegating", dg.byIssue) === dg.mode) && mergeDelegating(existing, dg)) changed = true;
  if (isGroupOpenness(r.openness) && (isNew || ruleChangeMode(existing) === "admin") && mergeOpenness(existing, r.openness)) changed = true;
  if (r.links && typeof r.links === "object") {
    for (const [to, l] of Object.entries(r.links as Record<string, unknown>)) if (to !== existing.id && isGroupLink(l) && mergeLink(existing, to, l)) changed = true;
  }
  if (Array.isArray(r.received)) for (const rel of r.received) if (isRelease(rel) && rel.to === existing.id && mergeRelease(existing, rel)) changed = true;
  // Step 10: the outside setting, members' outside delegations, questions asked of this group.
  const ou = r.outside as { on?: unknown; at?: unknown } | undefined;
  if (ou && typeof ou.on === "boolean" && typeof ou.at === "number" && (isNew || ruleChangeMode(existing) === "admin") && (!existing.outside || existing.outside.at < ou.at)) {
    existing.outside = { on: ou.on, at: ou.at }; changed = true;
  }
  if (r.outsideDelegations && typeof r.outsideDelegations === "object") {
    for (const [m, rows] of Object.entries(r.outsideDelegations as Record<string, unknown>)) {
      if (!existing.members[m] || !rows || typeof rows !== "object") continue;
      for (const [scope, od] of Object.entries(rows as Record<string, unknown>)) {
        if (isOutsideDelegation(od) && mergeOutsideDelegation(existing, m, scope, od, od.at)) changed = true;
      }
    }
  }
  if (Array.isArray(r.asked)) for (const a of r.asked) if (isAsk(a) && a.to === existing.id && mergeAsk(existing, a)) changed = true;
  if (r.groupRatings && typeof r.groupRatings === "object") {
    for (const [rater, row] of Object.entries(r.groupRatings as Record<string, unknown>)) {
      if (!existing.members[rater] || !row || typeof row !== "object") continue;
      for (const [gid, x] of Object.entries(row as Record<string, { value?: unknown; at?: unknown }>)) {
        if (gid !== existing.id && x && typeof x.value === "number" && typeof x.at === "number" && mergeGroupRating(existing, rater, gid, x.value, x.at)) changed = true;
      }
    }
  }
  if (pinVoteWeights(existing)) changed = true;
  return changed;
}

// Resolve a free-text choice list to option ids: option text (exact then prefix)
// or 1-based number into the displayed order. Ranked uses ">".
function resolveChoices(poll: Poll, raw: string): string[] {
  const opts = sortedOptions(poll);
  const parts = (poll.method === "ranked" ? raw.split(">") : raw.split(/[\s,]+/))
    .map((s) => s.trim()).filter(Boolean);
  const out: string[] = [];
  for (const tok of parts) {
    let opt: PollOption | undefined;
    if (/^\d+$/.test(tok)) {
      opt = opts[parseInt(tok, 10) - 1];
    } else {
      const low = tok.toLowerCase();
      opt = opts.find((o) => o.text.toLowerCase() === low) ?? opts.find((o) => o.text.toLowerCase().startsWith(low));
    }
    if (opt && !out.includes(opt.id)) out.push(opt.id);
  }
  return out;
}

// ---------------------------------------------------------------------------
// /estimate — robust group numeric estimate (median by default, whale-resistant)
// One round at a time (like the probe window). Each peer submits one value;
// the round computes a median + quartiles. Used by gov-9stage (Evaluate & size)
// and colab-study (group impact). See RhoQuCalc_Macros.md.
// ---------------------------------------------------------------------------

interface EstimateRound {
  id: string;
  question: string;
  creator: string;        // peer id of the opener
  values: Map<string, number>;   // peerId → latest value
  open: boolean;
  tally: "median" | "mean";
}

const estimateKey = (roomId: string): string => `qos-estimate-${roomId}`;

/** The per-room estimate round survived a reload? (Values are a Map on the wire.) */
function loadEstimateRound(roomId: string): EstimateRound | null {
  try {
    const loaded = loadCollection(localStorage, estimateRecordSpec(roomId), () => ({} as Record<string, unknown>));
    if (loaded.status === "empty" || loaded.status !== "ok") return null;
    const o = loaded.value;
    if (typeof o.id !== "string" || typeof o.question !== "string" || typeof o.creator !== "string") return null;
    const values = new Map<string, number>();
    if (Array.isArray(o.values)) {
      for (const pair of o.values) {
        if (Array.isArray(pair) && typeof pair[0] === "string" && typeof pair[1] === "number") {
          values.set(pair[0], pair[1]);
        }
      }
    }
    return {
      id: o.id,
      question: o.question,
      creator: o.creator,
      values,
      open: o.open !== false,
      tally: o.tally === "mean" ? "mean" : "median",
    };
  } catch {
    return null;
  }
}

function saveEstimateRound(room: RoomContext): void {
  try {
    const r = room.estimateRound;
    if (!r) { removeCollection(localStorage, estimateKey(room.roomId)); return; }
    saveCollection(localStorage, estimateRecordSpec(room.roomId), {
      id: r.id, question: r.question, creator: r.creator, open: r.open, tally: r.tally,
      values: [...r.values.entries()],
    } as Record<string, unknown>);
  } catch { /* storage refused: the round lasts for this session */ }
}

// Out-of-order estimates: values and a close that arrive before their open.
const estimateValueBuffer = new Map<string, Map<string, number>>();
const estimateCloseBuffer = new Map<string, string>();

function estimateStats(round: EstimateRound): { n: number; median: number; mean: number; lo: number; hi: number; q1: number; q3: number } | null {
  const xs = [...round.values.values()].sort((a, b) => a - b);
  const n = xs.length;
  if (!n) return null;
  return {
    n,
    median: quantileOf(xs, 0.5),
    mean: xs.reduce((a, b) => a + b, 0) / n,
    lo: xs[0],
    hi: xs[n - 1],
    q1: quantileOf(xs, 0.25),
    q3: quantileOf(xs, 0.75),
  };
}

/** The click-through group estimate: question, median/IQR, a number box, close. */
function buildEstimateCard(round: EstimateRound): HTMLElement {
  const card = document.createElement("div");
  card.className = "estimate-card";
  const q = document.createElement("div");
  q.className = "estimate-q";
  q.textContent = `📊 ${round.question}`;
  card.appendChild(q);

  const stats = estimateStats(round);
  const stat = document.createElement("div");
  stat.className = "estimate-stat";
  const f = (x: number) => x.toLocaleString(undefined, { maximumFractionDigits: 4 });
  if (!stats) {
    stat.textContent = "no estimates yet — add yours below";
  } else {
    const headline = round.tally === "mean" ? stats.mean : stats.median;
    stat.innerHTML = `${stats.n} estimate${stats.n === 1 ? "" : "s"} · <b>${round.tally}: ${f(headline)}</b>`
      + ` · median ${f(stats.median)} · range [${f(stats.lo)}, ${f(stats.hi)}]`
      + ` · IQR [${f(stats.q1)}, ${f(stats.q3)}]`;
  }
  card.appendChild(stat);

  if (__MRE_PROFILE_A_AVAILABLE__) {
    const profilePreview = document.createElement("button");
    profilePreview.type = "button";
    profilePreview.className = "poll-ctlbtn";
    profilePreview.textContent = "Profile A preview (local)";
    profilePreview.addEventListener("click", () => openMreProfileAPreview());
    card.appendChild(profilePreview);
  }

  if (round.open) {
    const row = document.createElement("div");
    row.className = "estimate-row";
    const input = document.createElement("input");
    input.type = "number";
    input.className = "estimate-input";
    input.placeholder = "your estimate…";
    input.setAttribute("aria-label", "Your estimate");
    const submit = document.createElement("button");
    submit.className = "poll-ctlbtn";
    submit.textContent = "submit";
    const doSubmit = () => {
      if (input.value.trim() === "") return;
      const v = Number(input.value);
      if (!Number.isFinite(v)) return;
      handleEstimate(String(v), (t) => addMessage("", t, "system"));
      input.value = "";
    };
    submit.addEventListener("click", doSubmit);
    input.addEventListener("keydown", (e) => {
      if (e.key === "Enter") { e.preventDefault(); doSubmit(); }
    });
    row.appendChild(input);
    row.appendChild(submit);
    card.appendChild(row);
  }

  const ctrls = document.createElement("div");
  ctrls.style.marginTop = "0.4rem";
  if (round.open && round.creator === myPeerId()) {
    const close = document.createElement("button");
    close.className = "poll-ctlbtn poll-close";
    close.textContent = "close estimate";
    close.addEventListener("click", () => handleEstimate("close", (t) => addMessage("", t, "system")));
    ctrls.appendChild(close);
  }
  if (ctrls.childElementCount) card.appendChild(ctrls);
  return card;
}

function renderEstimateCardInto(host: HTMLElement, id: string): void {
  const round = activeRoom.estimateRound;
  if (!round || round.id !== id) {
    const ph = document.createElement("span");
    ph.className = "poll-you";
    ph.textContent = "📊 estimate unavailable";
    host.appendChild(ph);
    return;
  }
  const card = buildEstimateCard(round);
  estimateCards.set(id, card);
  host.appendChild(card);
}

function refreshEstimateCard(round: EstimateRound | null): void {
  if (!round || !isUiActive()) return;
  const node = estimateCards.get(round.id);
  if (!node || !node.isConnected) return;
  // Preserve a half-typed number across an inbound refresh, as the poll card
  // does for its option box.
  const active = document.activeElement;
  const editing = active instanceof HTMLInputElement && node.contains(active) && active.classList.contains("estimate-input");
  const draft = editing ? active.value : null;
  const fresh = buildEstimateCard(round);
  node.replaceWith(fresh);
  estimateCards.set(round.id, fresh);
  if (draft !== null) {
    const inp = fresh.querySelector(".estimate-input") as HTMLInputElement | null;
    if (inp) { inp.value = draft; inp.focus(); }
  }
}

function addEstimateCard(round: EstimateRound): void {
  if (activeRoom.chatLog.some((l) => l.estimateId === round.id)) { refreshEstimateCard(round); return; }
  const line: ChatLine = { from: round.creator, text: round.question, kind: "peer", estimateId: round.id };
  activeRoom.chatLog.push(line);
  trimChatLog(activeRoom);
  saveChat(activeRoom);
  if (isUiActive()) {
    renderChatLine(line);
    messagesEl.scrollTop = messagesEl.scrollHeight;
  } else {
    markUnread(activeRoom);
  }
}

// ---------------------------------------------------------------------------
// /delegate — hand a task or a decision to someone (#484, docs/delegation.md)
// ---------------------------------------------------------------------------
//
// delegation.ts holds the rules. This is the room's half: who somebody is, who
// may speak in a group's item, the card, the sidebar list and the envelopes.

function loadDelegations(roomId: string): DelegationBook {
  try {
    const loaded = loadCollection(localStorage, delegationsRecordSpec(roomId), () => ({} as Record<string, unknown>));
    return withVotes(DelegationBook.from(loaded.status === "ok" ? loaded.value : null));
  } catch { return withVotes(new DelegationBook()); }
}

function withVotes(book: DelegationBook): DelegationBook {
  book.votes = delegationVote;
  return book;
}

function saveDelegations(): void {
  try {
    saveCollection(localStorage, delegationsRecordSpec(activeRoom.roomId), activeRoom.delegations.toJSON() as unknown as Record<string, unknown>);
  } catch { /* storage refused: the items last for this session */ }
}

const myPerson = (): Person | null =>
  dyncapState ? { anchor: dyncapState.anchor, label: myName || shortId(myPeerId()) } : null;

/** The peer here with this identity, ourselves included. */
function peerOfAnchor(anchor: string): string | undefined {
  if (anchor === dyncapState?.anchor) return myPeerId();
  for (const id of peers) if (dyncapChains.get(id)?.anchor === anchor) return id;
  return undefined;
}

/** What to call someone now: their current name if they are here, else the recorded one. */
function personName(p: Person): string {
  if (p.anchor === dyncapState?.anchor) return "you";
  const peer = peerOfAnchor(p.anchor);
  return peer ? peerLabel(peer) : p.label;
}

/** Whether this person takes part in the item: anyone in a room's, members in a group's. */
function inDelegation(group: string | undefined, anchor: string): boolean {
  if (!group) return true;
  const g = groupStore.get(group);
  return !!g && isMember(g, peerOfAnchor(anchor) ?? "", anchor);
}

/** A name to a person whose identity we know, or the reason there isn't one. */
function findPerson(name: string, group?: string): Person | string {
  const wanted = name.replace(/^@/, "").trim().toLowerCase();
  const me = myPerson();
  const known = new Map<string, string>();
  for (const id of peers) { const a = dyncapChains.get(id)?.anchor; if (a) known.set(a, peerLabel(id)); }
  const g = group ? groupStore.get(group) : undefined;
  for (const m of Object.values(g?.members ?? {})) if (m.anchor && !known.has(m.anchor)) known.set(m.anchor, m.label);
  if (me) known.set(me.anchor, me.label);
  if (me && (wanted === "me" || wanted === "myself")) return me;
  const all = [...known].map(([anchor, label]) => ({ anchor, label })).filter((p) => !group || inDelegation(group, p.anchor));
  const exact = all.filter((p) => p.label.toLowerCase() === wanted);
  const hits = exact.length ? exact : all.filter((p) => p.label.toLowerCase().startsWith(wanted));
  if (hits.length === 1) return hits[0];
  if (hits.length > 1) return `more than one person is called “${name}” — ask one of them to change their name, then try again`;
  return `no one called “${name}” is ${g ? `in ${g.name}` : "here"}${all.length ? ` — there is ${all.map((p) => p.label).join(", ")}` : ""}`;
}

function delegationsChanged(id: string): void {
  saveDelegations();
  renderDelegations();
  refreshDelegationFamily(id);
}

/** A change to one version can settle every other version of the same item. */
function refreshDelegationFamily(id: string): void {
  const { items } = activeRoom.delegations;
  const root = (at: string): string => { for (let up = items.get(at)?.from; up && items.has(up); up = items.get(at)?.from) at = up; return at; };
  const mine = root(id);
  for (const other of [...activeRoom.delegationCards.keys()]) if (root(other) === mine) refreshDelegationCard(other);
}

/** Put a delegation in the box with only the name left to type. */
function fillDelegation(rest: string, group?: Group): void {
  // A colon ends the group's part of the line, so a name holding one goes by id.
  const before = `/delegate ${group ? `in ${group.name.includes(":") ? group.id : group.name}: ` : ""}`;
  msgInput.value = `${before} ${rest}`;
  msgInput.focus();
  msgInput.setSelectionRange(before.length, before.length);
}

function proposeDelegation(text: string, sys: (t: string) => void, from?: Handoff): void {
  const me = myPerson();
  if (!me) { sys("your identity is not ready yet — try again in a moment"); return; }
  const req = parseRequest(text);
  if (!req) { sys("say who and what: /delegate Ana to book the hall · /delegate Ana decides the hall | Oak Room, Library"); return; }
  let group = from?.group;
  if (req.group && !from) {
    const wanted = req.group.toLowerCase();
    const g = [...groupStore.values()].find((x) => x.name.toLowerCase() === wanted || x.id === req.group);
    if (!g) { sys(`there is no group called “${req.group}” here — /gov list shows them`); return; }
    group = g.id;
  }
  if (!inDelegation(group, me.anchor)) { sys("only the group's members can delegate in it"); return; }
  if (req.vote && !group) { sys("only a group can vote on it — /delegate in <group>: … --vote"); return; }
  const setting: DelegationStart = group ? delegatingStart(groupStore.get(group)!) : { mode: "second" };
  if (group && req.go && setting.mode !== "go") { sys(setting.mode === "vote" ? "this group votes on each one — leave out --go" : "in this group, someone else has to agree first — leave out --go"); return; }
  // One item can be stricter than the group's setting, never looser.
  let start: DelegationStart = req.vote ? { mode: "vote" } : req.wait ? { mode: "wait", wait: req.wait } : req.go ? { mode: "go" } : setting;
  if (group && looser(start, setting)) {
    sys(setting.mode === "vote" ? "this group votes on each one — leave out --wait" : `this group waits ${waitText(setting.wait!)} — give at least that long, or leave out --wait`);
    return;
  }
  // Changing it or passing it on doesn't drop a wait or a vote it was given.
  if (from && (from.mode === "wait" || from.mode === "vote") && looser(start, from)) start = { mode: from.mode, ...(from.wait ? { wait: from.wait } : {}) };
  const who = findPerson(req.who, group);
  if (typeof who === "string") { sys(who); return; }
  const item = makeDelegation({
    kind: req.kind, who, what: req.what, ...start, by: me, at: Date.now(),
    ...(req.options ? { options: req.options } : {}), ...(group ? { group } : {}), ...(from ? { from: from.id } : {}),
  });
  if (!item || !activeRoom.delegations.add(item)) {
    sys(activeRoom.delegations.items.size >= MAX_DELEGATIONS ? "this room has too many of these — remove some from “Who's doing what” first" : "that could not be proposed");
    return;
  }
  addDelegationCard(item);
  delegationsChanged(item.id);
  signedBroadcast({ kind: "delegation", item });
  if (item.mode === "vote") { openDelegationVote(item); sys(`proposed: ${headline(item)} — the group votes on it`); return; }
  sys(item.mode === "go" ? `started: ${headline(item)}` : `proposed: ${headline(item)} — ${item.wait ? `once someone else agrees, it starts after ${waitText(item.wait)} unless someone objects` : "it starts when someone else agrees"}`);
}

function sayDelegation(item: Handoff, verb: Verb, text: string, sys: (t: string) => void, on = true): void {
  const me = myPerson();
  if (!me) { sys("your identity is not ready yet — try again in a moment"); return; }
  const held = activeRoom.delegations.heldFrom(item.id, me.anchor, verb);
  const s = statementFrom({ item: item.id, verb, by: me, at: Math.max(Date.now(), (held?.at ?? 0) + 1), on, text });
  if (!s || !activeRoom.delegations.state(s)) {
    sys(verb === "done" && item.kind === "decision"
      ? (item.options ? `pick one of: ${item.options.join(", ")}` : "say what you decided")
      : "nothing changed");
    return;
  }
  delegationsChanged(item.id);
  signedBroadcast({ kind: "delegation", statement: s });
  sys(delegationNews(s, item));
}

/** The group's votes on an item: is one running, and what did the finished ones say? */
function delegationVote(item: Handoff): GroupVote | undefined {
  const g = item.group ? groupStore.get(item.group) : undefined;
  const votes = [];
  for (const issue of g?.issues ?? []) {
    if (issue.delegation !== item.id || !issue.pollId) continue;
    const poll = pollStore.get(issue.pollId);
    // Closed, but not yet with the group's weights, or not heard of yet: no answer from it so far.
    const counted = poll?.status === "closed" && poll.groupWeights ? poll.result ?? tally(poll, poll.groupWeights) : undefined;
    votes.push({ open: poll?.status === "open", closedAt: poll?.closedAt ?? issue.at,
      winners: (counted?.winners ?? []).map((id) => poll!.options.find((o) => o.id === id)?.text ?? "") });
  }
  return groupVoteFrom(votes);
}

/** The item a closed vote settled. That vote is why it was agreed or refused, so it stays while the item does. */
function settledBy(poll: Poll): Handoff | undefined {
  const id = poll.status === "closed" ? groupPoll(poll)?.issue.delegation : undefined;
  return id ? activeRoom.delegations.items.get(id) : undefined;
}

function openDelegationVote(item: Handoff): void {
  const g = item.group ? groupStore.get(item.group) : undefined;
  if (!g || delegationVote(item)?.open) return;
  const when = new Date().toISOString().slice(0, 19).replace("T", " ");
  const issue = govNewIssue(g, `Go ahead: ${headline(item)}? (${when})`, undefined, undefined, undefined,
    // Its own id, so asking again in the same second can't take an earlier vote's place.
    { id: issueId(crypto.randomUUID()), delegation: item.id });
  govOpenVote(g, issue, "approval", ["Yes", "No"]);
  delegationVoteChanged(item.id);
}

function delegationVoteChanged(id: string): void {
  renderDelegations();
  refreshDelegationFamily(id);
}

/** One line for the transcript about what somebody just said. */
function delegationNews(s: Statement, item: Handoff): string {
  const who = s.by.anchor === dyncapState?.anchor ? "You" : personName(s.by);
  const what = headline(item), why = s.text ? `: ${s.text}` : "";
  switch (s.verb) {
    case "second": return `👉 ${who} agreed — ${what}`;
    case "accept": return `👉 ${who} said yes — ${what}`;
    case "decline": return `👉 ${who} handed it back${why} — ${what}`;
    case "done": return `👉 ${who} ${item.kind === "decision" ? "decided" : "finished"}${why} — ${what}`;
    case "objection": return s.on ? `👉 ${who} objected${why} — ${what}` : `👉 ${who} withdrew the objection — ${what}`;
  }
}

/** Statements that arrived before the item they are about: [sender's anchor, statement]. */
const earlyDelegations = new Map<string, Statement[]>();

/** Synced items whose group, or whose people in it, this browser hasn't heard of yet, by room and item. */
const heldDelegations = new Map<string, { room: string; sender: string; d: Record<string, unknown> }>();
function retryHeldDelegations(): void {
  for (const [key, held] of [...heldDelegations]) if (held.room === activeRoom.roomId) {
    heldDelegations.delete(key);
    receiveDelegationsFrom(held.sender, held.d);   // holds it again if it still can't be placed
  }
}

/**
 * Live, a person proposes and speaks only as themselves. On joining, a browser
 * passes on what it holds; that counts only for people who aren't here to say
 * it themselves, and never for us.
 */
function receiveDelegations(from: string, d: Record<string, unknown>): void {
  const sender = dyncapChains.get(from)?.anchor;
  if (sender) receiveDelegationsFrom(sender, d);
}

function receiveDelegationsFrom(sender: string, d: Record<string, unknown>): void {
  const book = activeRoom.delegations, live = d.kind === "delegation";
  const items = live ? [d.item] : Array.isArray(d.items) ? d.items.slice(0, MAX_DELEGATIONS) : [];
  const said = live ? [d.statement] : Array.isArray(d.statements) ? d.statements.slice(0, 5000) : [];
  const speaksFor = (anchor: string): boolean => anchor === sender
    || (!live && anchor !== dyncapState?.anchor && peerOfAnchor(anchor) === undefined);
  const touched = new Set<string>();

  for (const raw of items) {
    const item = delegationFrom(raw);
    if (!item || (isRetracted("delegation", item.id) && !item.from) || !speaksFor(item.by.anchor)) continue;
    if (!inDelegation(item.group, item.by.anchor) || !inDelegation(item.group, item.who.anchor)) {
      // Envelopes are checked side by side, so a joiner can get here before the group does.
      const key = `${activeRoom.roomId}|${sender}|${item.id}`;
      if (!live && (heldDelegations.size < 500 || heldDelegations.has(key))) heldDelegations.set(key, {
        room: activeRoom.roomId, sender, d: { kind: d.kind, items: [raw],
          statements: said.filter((s) => (s as { item?: unknown } | null)?.item === item.id) } });
      continue;
    }
    // The group's setting is the loosest an item may be. One proposed before the
    // setting changed keeps what it had, so a relayed older item still counts.
    const g = item.group ? groupStore.get(item.group) : undefined;
    if (g && looser(item, delegatingStart(g)) && (live || item.at >= (g.delegating?.at ?? 0))) continue;
    if (!book.add(item)) continue;
    touched.add(item.id);
    if (live) addDelegationCard(item);
    for (const s of earlyDelegations.get(item.id) ?? []) if (inDelegation(item.group, s.by.anchor)) book.state(s);
    earlyDelegations.delete(item.id);
  }
  for (const raw of said) {
    const s = statementFrom(raw);
    if (!s || !speaksFor(s.by.anchor)) continue;
    if (s.by.anchor === sender) delete s.relayed; else s.relayed = true;
    const item = book.items.get(s.item);
    if (!item) {
      if (!live || (earlyDelegations.size >= 200 && !earlyDelegations.has(s.item))) continue;
      const waiting = earlyDelegations.get(s.item) ?? [];
      if (waiting.length < 50) earlyDelegations.set(s.item, [...waiting, s]);
      continue;
    }
    if (!inDelegation(item.group, s.by.anchor) || !book.state(s)) continue;
    touched.add(item.id);
    if (live) addMessage("", delegationNews(s, item), "system");
  }
  for (const id of touched) delegationsChanged(id);
}

/** Everything held, in envelopes well under the relay's frame cap. */
function delegationBatches(book: DelegationBook): Array<{ items: Handoff[]; statements: Statement[] }> {
  const out: Array<{ items: Handoff[]; statements: Statement[] }> = [];
  let cur = { items: [] as Handoff[], statements: [] as Statement[] }, size = 0;
  for (const item of book.items.values()) {
    const statements = book.statements(item.id);
    const n = JSON.stringify([item, statements]).length;
    if (size && size + n > 100_000) { out.push(cur); cur = { items: [], statements: [] }; size = 0; }
    cur.items.push(item); cur.statements.push(...statements); size += n;
  }
  if (size) out.push(cur);
  return out;
}

const DELEGATION_STATUS: Record<DelegationView["status"], string> = {
  proposed: "waiting for someone to agree", assigned: "under way", stopped: "stopped by an objection",
  open: "handed back — open for someone else", refused: "the group voted no", done: "done", replaced: "replaced by a newer one", lapsed: "another version of this stands",
};

/** "at 14:05", or with the day when that isn't today. */
function startsText(at: number): string {
  const d = new Date(at), time = d.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
  return d.toDateString() === new Date().toDateString() ? `at ${time}` : `${d.toLocaleDateString([], { weekday: "short", day: "numeric", month: "short" })} at ${time}`;
}

/** Repaint when the next waiting item is due; nothing is sent, every browser works it out. */
let delegationTimer: ReturnType<typeof setTimeout> | undefined;
function watchWaiting(open: DelegationView[]): void {
  clearTimeout(delegationTimer);
  const next = Math.min(...open.map((v) => v.startsAt ?? Infinity));
  if (next === Infinity) return;
  delegationTimer = setTimeout(() => {
    renderDelegations();
    for (const id of [...activeRoom.delegationCards.keys()]) refreshDelegationCard(id);
  }, Math.min(Math.max(next - Date.now(), 0) + 50, 2 ** 31 - 1));
}

/** Cards showing who an item can be passed to. */
const passingOn = new Set<string>();

function buildDelegationCard(v: DelegationView): HTMLElement {
  const { item } = v;
  const card = document.createElement("div");
  card.className = "estimate-card delegation-card";
  card.dataset.status = v.status;
  const line = (text: string, cls = "estimate-stat"): void => {
    const el = document.createElement("div");
    el.className = cls;
    el.textContent = text;
    card.appendChild(el);
  };
  const names = (list: Statement[]): string => list.map((s) =>
    `${personName(s.by)}${s.relayed ? " (passed on by others)" : ""}`).join(", ");
  line(`👉 ${headline(item)}`, "estimate-q");
  const group = item.group ? groupStore.get(item.group)?.name : undefined;
  const starts = v.startsAt ? `agreed — starts ${startsText(v.startsAt)} unless someone objects` : "";
  const status = v.vote?.open && v.status !== "done" && v.status !== "replaced"
    ? v.status === "proposed" && !starts ? "waiting for the group's vote" : `${starts || DELEGATION_STATUS[v.status]}; the group is voting on it`
    : v.status === "proposed" && item.mode === "vote" ? "waiting for a group vote"
    : starts || DELEGATION_STATUS[v.status];
  line(`${status}${group ? ` · ${group}` : ""}`);
  line(`proposed by ${personName(item.by)}${v.seconds.length ? ` · agreed by ${names(v.seconds)}` : ""}${v.vote?.answers.at(-1)?.yes ? " · the group voted yes" : ""}`);
  if (item.wait && v.status === "proposed" && !v.startsAt) line(`once agreed, it waits ${waitText(item.wait)} for objections`);
  if (item.options) line(`choices: ${item.options.join(" · ")}`);
  if (v.status === "assigned" && !v.accepted) line(`${personName(item.who)} ${item.who.anchor === dyncapState?.anchor ? "haven't" : "hasn't"} said yes yet`);
  for (const o of v.objections) line(`${names([o])} objected${o.text ? `: ${o.text}` : ""}`);
  for (const n of v.status === "replaced" ? [] : v.next) if (n.by.anchor === item.who.anchor && n.who.anchor !== item.who.anchor
    && activeRoom.delegations.view(n.id)?.status === "proposed") line(`${personName(item.who)} asked ${personName(n.who)} to take it on, and it isn't agreed yet`);
  if (v.decline?.text) line(`${names([v.decline])}: ${v.decline.text}`);
  if (v.done) line(item.kind === "decision" ? `✓ ${decisionText(v)}` : `✓ ${v.done.text ?? "done"}`);

  const say = (t: string): void => addMessage("", t, "system");
  const actions = dyncapState && inDelegation(item.group, dyncapState.anchor) ? actionsFor(v, dyncapState.anchor) : [];
  const ctrls = document.createElement("div");
  ctrls.className = "delegation-actions";
  const button = (label: string, title: string, run: () => void): void => {
    const b = document.createElement("button");
    b.className = "poll-ctlbtn";
    b.textContent = label;
    b.title = title;
    b.addEventListener("click", run);
    ctrls.appendChild(b);
  };
  // A note, a reason or a free answer is typed where the button is.
  const input = document.createElement("input");
  input.className = "estimate-input";
  input.type = "text";
  const finishing = actions.includes("done");
  const freeAnswer = finishing && item.kind === "decision" && !item.options;
  input.placeholder = freeAnswer ? "your decision…" : finishing && item.kind === "task" ? "a note or link, if you like…" : "a reason, if you like…";
  input.setAttribute("aria-label", freeAnswer ? "Your decision" : "Note or reason");
  if (actions.includes("objection") || actions.includes("decline") || finishing) card.appendChild(input);
  const typed = (): string => input.value;

  for (const a of actions) {
    if (a === "second") button(item.who.anchor === dyncapState?.anchor ? "I'll do it" : "Agree", "Once someone other than the proposer agrees, it is theirs", () => sayDelegation(item, "second", "", say));
    if (a === "accept") button("Yes, I'll do it", "Say you have taken it on", () => sayDelegation(item, "accept", "", say));
    if (a === "done" && item.options) for (const o of item.options) button(o, `Decide: ${o}`, () => sayDelegation(item, "done", o, say));
    if (a === "done" && !item.options) button(item.kind === "decision" ? "Decide" : "Done", item.kind === "decision" ? "Your answer becomes the decision" : "Say it is finished", () => sayDelegation(item, "done", typed(), say));
    if (a === "objection") button("Object", "Stops it until you withdraw the objection or someone changes the proposal", () => sayDelegation(item, "objection", typed(), say));
    if (a === "withdraw") button("Withdraw my objection", "It goes back to where it was", () => sayDelegation(item, "objection", "", say, false));
    if (a === "vote") button(v.vote?.answers.length || (v.vote && item.mode === "vote") ? "Vote again" : "Put it to a vote", "The group's vote settles it, objections included", () => openDelegationVote(item));
    if (a === "decline") button(v.accepted ? "Hand it back" : "No thanks", "Leaves it open for someone else", () => sayDelegation(item, "decline", typed(), say));
    if (a === "pass") button("Pass it on", "Ask someone else to do it. It stays yours until they, or another person, agree", () => {
      if (!passingOn.delete(item.id)) passingOn.add(item.id);
      refreshDelegationCard(item.id);
    });
    if (a === "take") button("I'll do it", "Offer to take it on; someone else then agrees", () => takeDelegation(item, say));
    if (a === "change") button("Change", "Propose a changed version, or someone else to do it", () => {
      msgInput.value = `/delegate change ${item.id.slice(0, 6)} ${item.who.label} ${item.kind === "decision" ? "decides" : "to"} ${item.what}${item.options ? ` | ${item.options.join(", ")}` : ""}`;
      msgInput.focus();
    });
  }
  if (v.done && item.kind === "decision") {
    const text = decisionText(v);
    if (lemmaStore.get(canonLemma(text))?.decision) line("✓ recorded as a decision");
    else button("✓ Record this decision", "Everyone sees it in Decisions", () => { recordDecision(text); refreshDelegationCard(item.id); });
  }
  if (ctrls.childElementCount) card.appendChild(ctrls);
  if (actions.includes("pass") && passingOn.has(item.id)) {
    const to = document.createElement("div");
    to.className = "delegation-actions";
    to.setAttribute("role", "group");
    to.setAttribute("aria-label", "Pass it on to");
    const choices = passChoices(item);
    for (const c of choices) {
      const b = document.createElement("button");
      b.className = "poll-ctlbtn";
      b.textContent = c.label;
      b.addEventListener("click", () => { passingOn.delete(item.id); passDelegation(item, c.name, say); refreshDelegationCard(item.id); });
      to.appendChild(b);
    }
    if (!choices.length) to.textContent = "There is no one else here to pass it to.";
    card.appendChild(to);
  }
  return card;
}

/** Who it can be passed to: whoever asked, then the person who votes for them, then everyone else. */
function passChoices(item: Handoff): Array<{ name: string; label: string }> {
  const g = item.group ? groupStore.get(item.group) : undefined;
  const people = new Map<string, string>();
  for (const id of peers) { const a = dyncapChains.get(id)?.anchor; if (a && inDelegation(item.group, a)) people.set(a, peerLabel(id)); }
  for (const m of Object.values(g?.members ?? {})) if (m.anchor && !people.has(m.anchor)) people.set(m.anchor, m.label);
  for (const a of [dyncapState?.anchor ?? "", item.who.anchor]) people.delete(a);
  const asker = g ? memberKeyFor(g, peerOfAnchor(item.by.anchor) ?? "", item.by.anchor) : undefined;
  const votesFor = asker ? g!.members[g!.delegations[asker]?.delegate ?? ""]?.anchor : undefined;
  const order = [item.by.anchor, votesFor, ...people.keys()].filter((a): a is string => !!a && people.has(a));
  return [...new Set(order)].map((a) => ({ name: people.get(a)!,
    label: a === item.by.anchor ? `${people.get(a)} (asked you)` : a === votesFor ? `${people.get(a)} (votes for ${personName(item.by)})` : people.get(a)! }));
}

function takeDelegation(item: Handoff, sys: (t: string) => void): void { passDelegation(item, "me", sys); }

/** The same item for someone else. It is theirs once they, or another person, agree. */
function passDelegation(item: Handoff, name: string, sys: (t: string) => void): void {
  proposeDelegation(`${name} ${item.kind === "decision" ? "decides" : "to"} ${item.what}${item.options ? ` | ${item.options.join(", ")}` : ""}`, sys, item);
}

function renderDelegationCardInto(container: HTMLElement, id: string): void {
  const v = activeRoom.delegations.view(id);
  if (!v) {
    container.textContent = "👉 removed";
    return;
  }
  const card = buildDelegationCard(v);
  activeRoom.delegationCards.set(id, card);
  container.appendChild(card);
}

function refreshDelegationCard(id: string): void {
  if (!isUiActive()) return;
  const node = activeRoom.delegationCards.get(id), v = activeRoom.delegations.view(id);
  if (!node?.isConnected || !v) return;
  // Keep a half-typed note across somebody else's update.
  const old = node.querySelector<HTMLInputElement>(".estimate-input");
  const fresh = buildDelegationCard(v), input = fresh.querySelector<HTMLInputElement>(".estimate-input");
  const focused = !!old && document.activeElement === old;
  if (old && input) input.value = old.value;
  node.replaceWith(fresh);
  if (focused) input?.focus();
  activeRoom.delegationCards.set(id, fresh);
}

function addDelegationCard(item: Handoff): void {
  if (!activeRoom.chatLog.some((l) => l.delegationId === item.id)) {
    const line: ChatLine = { from: "", text: headline(item), kind: "peer", delegationId: item.id };
    activeRoom.chatLog.push(line);
    trimChatLog(activeRoom);
    saveChat(activeRoom);
    if (isUiActive()) { renderChatLine(line); messagesEl.scrollTop = messagesEl.scrollHeight; } else markUnread(activeRoom);
  }
}

/** The sidebar list: yours, then waiting, then stopped. Finished ones stay in the chat. */
function renderDelegations(): void {
  if (!isUiActive()) return;
  const list = document.getElementById("handoff-list"), count = document.getElementById("handoff-count");
  if (!list || !count) return;
  const open = activeRoom.delegations.openList(dyncapState?.anchor ?? "").filter((v) => !isRetracted("delegation", v.item.id));
  count.textContent = String(open.length);
  watchWaiting(open);
  list.replaceChildren(...open.map((v) => {
    const li = document.createElement("li");
    li.className = "row-item list-row";
    const label = document.createElement("span");
    const mark = { proposed: "○", assigned: "●", stopped: "⏸", open: "↩", refused: "✗", done: "✓", replaced: "→", lapsed: "→" }[v.status];
    label.textContent = `${v.startsAt ? "⏳" : mark} ${headline(v.item)}`;
    label.style.cursor = "pointer";
    label.style.flex = "1";
    label.addEventListener("click", () => showDelegation(v.item));
    li.title = `${v.startsAt ? `starts ${startsText(v.startsAt)} unless someone objects` : DELEGATION_STATUS[v.status]} — click to open`;
    li.appendChild(label);
    appendRemoveBtn(li, "Hide from your list — others still have it", () => {
      markRetracted("delegation", v.item.id);
      activeRoom.delegations.remove(v.item.id);   // or it stays, unseen, to tell which version stands
      saveDelegations();
      renderDelegations();
    });
    return li;
  }));
}

/** Bring an item's card to the end of the chat, or to view if it is there. */
function showDelegation(item: Handoff): void {
  const node = activeRoom.delegationCards.get(item.id);
  if (node?.isConnected) { node.scrollIntoView({ block: "center" }); return; }
  addDelegationCard(item);
}

const DELEGATE_VERBS: Record<string, Exclude<Action, "change">> = {
  second: "second", agree: "second", object: "objection", withdraw: "withdraw",
  accept: "accept", decline: "decline", done: "done", take: "take", pass: "pass", vote: "vote",
};

function handleDelegate(arg: string, sys: (t: string) => void): void {
  const book = activeRoom.delegations, me = dyncapState?.anchor ?? "";
  const [first = "", ...restWords] = arg.trim().split(/\s+/);
  const word = first.toLowerCase();
  const byId = (s = ""): Handoff | undefined => {
    if (!/^[0-9a-f]{4,32}$/i.test(s)) return undefined;
    const hits = [...book.items.values()].filter((i) => i.id.startsWith(s.toLowerCase()));
    return hits.length === 1 ? hits[0] : undefined;
  };
  if (word === "" || word === "list") {
    const open = book.openList(me);
    if (!open.length) { sys("nothing is delegated here yet — /delegate Ana to book the hall"); return; }
    for (const v of open) sys(`${v.item.id.slice(0, 6)}  ${headline(v.item)} — ${DELEGATION_STATUS[v.status]}`);
    return;
  }
  if (word === "change") {
    const item = byId(restWords[0]);
    if (!item) { sys("usage: /delegate change <id> <name> to <task> — /delegate list shows the ids"); return; }
    if (!actionsFor(book.view(item.id)!, me).some((a) => a === "change" || a === "take")) {
      sys("only whoever proposed it, or the person it is for, can change it now — you can object to it, or propose your own");
      return;
    }
    proposeDelegation(restWords.slice(1).join(" "), sys, item);
    return;
  }
  const verb = Object.hasOwn(DELEGATE_VERBS, word) ? DELEGATE_VERBS[word] : undefined;
  if (!verb) { proposeDelegation(arg, sys); return; }
  const named = byId(restWords[0]);
  const text = (named ? restWords.slice(1) : restWords).join(" ");
  const can = [...book.items.keys()].map((id) => book.view(id)!).filter((v) => inDelegation(v.item.group, me) && actionsFor(v, me).includes(verb));
  const hits = named ? can.filter((v) => v.item.id === named.id) : can;
  if (hits.length !== 1) {
    sys(hits.length ? "which one? Add its id:" : named ? "you can't do that to this one now" : "there is nothing here for you to do that to");
    for (const v of hits) sys(`  /delegate ${word} ${v.item.id.slice(0, 6)}  — ${headline(v.item)}`);
    return;
  }
  const item = hits[0].item;
  if (verb === "take") takeDelegation(item, sys);
  else if (verb === "vote") { openDelegationVote(item); sys(`the group is voting on it: ${headline(item)}`); }
  else if (verb === "pass") { if (text) passDelegation(item, text, sys); else sys("to whom? /delegate pass [id] <name>"); }
  else if (verb === "withdraw") sayDelegation(item, "objection", "", sys, false);
  else sayDelegation(item, verb, text, sys);
}

// ---------------------------------------------------------------------------
// Decide together — click-through cards for sealed ideas and objections
// ---------------------------------------------------------------------------
//
// The Simple tier's trial flow (quantum-os#420 A2): pose a question, everyone
// seals an idea before seeing anyone else's, reveal and discuss, then test a
// proposal for reasoned objections. The engines are ideation-command.ts and
// room-consent.ts; these cards only read their views and run the same /ideate
// and /consent lines a person could type, so the signed records are identical.

const decideCards = new Map<string, HTMLElement>();   // "ideation:<id>" | "consent:<id>" -> card
/**
 * Half-typed ideas and objections, by room and round. A card is rebuilt every
 * few seconds and on every record, so its box cannot be the only copy of what
 * someone is writing — focused or not.
 */
const decideDrafts = new Map<string, string>();
const draftKey = (key: string) => `${activeRoom.roomId}|${key}`;

function decideCountdown(deadline: number): string {
  const s = Math.max(0, Math.ceil((deadline - Date.now()) / 1000));
  if (s >= 3600) return `${Math.floor(s / 3600)}h ${Math.floor((s % 3600) / 60)}m`;
  return s >= 60 ? `${Math.floor(s / 60)}m ${s % 60}s` : `${s}s`;
}

function decideButton(label: string, onClick: () => void, cls = ""): HTMLButtonElement {
  const b = document.createElement("button");
  b.type = "button";
  b.className = `poll-ctlbtn${cls ? " " + cls : ""}`;
  b.textContent = label;
  b.addEventListener("click", onClick);
  return b;
}

/** The "Step N of 4" line that ties the Decide-together cards into one path. */
function decideStepEl(step: DecideStep, done = false): HTMLElement {
  const el = document.createElement("div");
  el.className = "decide-step";
  el.textContent = stepLine(step, done);
  return el;
}

/** This room's closed ideation rounds, for finding the round a poll came from. */
function closedIdeationRounds(): ClosedRound[] {
  if (!dyncapState) return [];
  const out: ClosedRound[] = [];
  for (const r of activeRoom.ideation.records()) {
    if (r.data.kind !== "open") continue;
    const v = activeRoom.ideation.view(r.data.id, dyncapState.seed);
    if (v && v.phase === "closed") out.push({ id: v.id, question: v.question, phase: v.phase, ideas: v.ideas });
  }
  return out;
}

/**
 * A text box with one button; Enter submits. Returns the row. Its text survives
 * a rebuild, and a refused submission: `onSubmit` says whether the action was
 * taken, and only then is the draft dropped.
 */
function decideInputRow(cardKey: string, placeholder: string, label: string, onSubmit: (text: string) => boolean): HTMLElement {
  const dk = draftKey(cardKey);
  const row = document.createElement("div");
  row.className = "estimate-row";
  const input = document.createElement("input");
  input.type = "text";
  input.className = "estimate-input decide-input";
  input.placeholder = placeholder;
  input.setAttribute("aria-label", placeholder);
  input.maxLength = 500;
  input.value = decideDrafts.get(dk) ?? "";
  input.addEventListener("input", () => {
    if (input.value) decideDrafts.set(dk, input.value); else decideDrafts.delete(dk);
  });
  const go = () => { if (submitDraft(decideDrafts, dk, input.value, onSubmit)) refreshDecideCards(); };
  input.addEventListener("keydown", (e) => { if (e.key === "Enter") { e.preventDefault(); go(); } });
  row.appendChild(input);
  row.appendChild(decideButton(label, go));
  return row;
}

/**
 * Open an objection round on a revealed idea, signing exactly its text. Not
 * routed through `/consent open`, whose `|` would split the idea from a window.
 */
function proposeIdea(sourceId: string, idea: string): void {
  if (!dyncapState) { addMessage("", "Room identity is still loading.", "system"); return; }
  const ctx = activeRoom;
  try {
    const { id, message } = openLinkedConsent(ctx.consent, ideationScope(ctx.roomId),
      ctx.ideation.records(), sourceId, idea, objectionWindowFor(ctx.roomId), dyncapState.seed, localStorage,
      record => ctx.qpeer?.broadcast({ kind: "consent-record", record }));
    if (!id || experience.tier === "expert") addMessage("", message, "system");
    syncDecideCards();
    refreshDecideCards();
  } catch(e) { addMessage("", "Proposal link unavailable: " + String(e), "system"); }
}

async function exportLinkedDecision(id: string): Promise<void> {
  const ctx=activeRoom;
  try {
    const link=readDecisionLink(ctx.consent.scope,id,localStorage);
    if(!link) throw Error("The original proposer browser has the source link");
    const registration=ctx.ideation.registration(link.records[0].data.id);
    const include=registration!==null && await confirmDialog("Include the verified prediction?",
      "The file will contain the question, revealed ideas, signed consent records and objections. Include the private forecast disclosure too?",
      "Include forecast");
    if(activeRoom!==ctx || !isUiActive()) return;
    const evidence=buildLinkedDecisionEvidence(ctx.consent,id,localStorage,
      include ? JSON.parse(registration!) : null);
    if(!await confirmDialog("Export decision evidence?",
      "This file contains the revealed ideas and objection reasons. Share it only with the intended readers.",
      "Download")) return;
    if(activeRoom!==ctx || !isUiActive())return;
    const current=buildLinkedDecisionEvidence(ctx.consent,id,localStorage,evidence.forecast);
    if(current.recordHash!==evidence.recordHash) throw Error("Decision evidence changed");
    const url=URL.createObjectURL(new Blob([JSON.stringify(current,null,2)],{type:"application/json"}));
    const a=document.createElement("a");a.href=url;a.download="decision-"+id+".json";
    a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
  } catch(e) { if(activeRoom===ctx && isUiActive()) addMessage("", "Decision export unavailable: "+String(e),"system"); }
}

function runDecide(line: string): void {
  handleCommand(line);   // prints its own lines
  refreshDecideCards();
}

/**
 * Below Expert, a successful /ideate or /consent action is shown by its card,
 * so its terse confirmation (round ids, slash hints) is dropped. A refusal,
 * status or help still prints. Expert sees every line, as before.
 */
function decideSay(sys: (t: string) => void): { say: (t: string) => void; published: boolean; flush: () => void } {
  const held: string[] = [];
  const out = {
    published: false,
    say: (t: string) => { held.push(t); },
    flush: () => {
      if (out.published && experience.tier !== "expert") return;
      for (const t of held) sys(t);
    },
  };
  return out;
}

const IDEATION_PHASE_TEXT: Record<string, string> = {
  commit: "Everyone writes an idea privately. Nobody sees anyone else's until the reveal.",
  waiting: "Writing time is over. Waiting for the reveal to start.",
  reveal: "Reveal time: share the idea you sealed.",
  closed: "Ideas are revealed. Discuss, then vote on them, or propose one straight to the objection round.",
  expired: "This round ran out of time before it was closed.",
  contested: "Peers hold conflicting records for this round.",
};

function buildIdeationCard(id: string): HTMLElement | null {
  const v = dyncapState ? activeRoom.ideation.view(id, dyncapState.seed) : null;
  if (!v) return null;
  const card = document.createElement("div");
  card.className = "estimate-card decide-card";
  const q = document.createElement("div");
  q.className = "estimate-q";
  q.textContent = `🤝 ${v.question}`;
  card.appendChild(decideStepEl(1, v.phase === "closed"));
  card.appendChild(q);

  const rounds = activeRoom.ideation;
  if (v.opener && rounds.registration(id)) {
    card.appendChild(decideButton("export pre-registration", () => {
      const file = rounds.registration(id);
      if (!file) { alert("Pre-registration missing or changed. Export stopped."); return; }
      const url = URL.createObjectURL(new Blob([file], { type: "application/json" }));
      const link = document.createElement("a");
      link.href = url;
      link.download = "trial-" + id + ".json";
      link.click();
      setTimeout(() => URL.revokeObjectURL(url), 30000);
    }));
  }

  const stat = document.createElement("div");
  stat.className = "estimate-stat";
  const live = v.phase === "commit" || v.phase === "reveal";
  stat.textContent = `${IDEATION_PHASE_TEXT[v.phase] ?? v.phase} · ${v.commits} sealed`
    + (v.ideas.length ? ` · ${v.ideas.length} revealed` : "")
    + (live ? ` · ${decideCountdown(v.deadline)} left` : "");
  card.appendChild(stat);
  if (v.anonymous) {
    const note = document.createElement("div");
    note.className = "estimate-stat";
    note.textContent = "🕶 " + ANONYMOUS_NOTICE;
    card.appendChild(note);
  }

  if (v.canCommit) {
    card.appendChild(decideInputRow(`ideation:${id}`, "your idea, kept private until the reveal…", "seal",
      (text) => {
        runDecide(`/ideate commit ${id} ${text}`);
        return !!(dyncapState && activeRoom.ideation.view(id, dyncapState.seed)?.sealed);
      }));
  } else if (v.sealed && !v.revealed && v.phase === "commit") {
    const you = document.createElement("div");
    you.className = "estimate-stat";
    you.textContent = "✓ Your idea is sealed in this browser.";
    card.appendChild(you);
  }

  if (v.ideas.length) {
    const list = document.createElement("ul");
    list.className = "decide-ideas";
    for (const idea of v.ideas) {
      const li = document.createElement("li");
      const span = document.createElement("span");
      span.textContent = idea;
      li.appendChild(span);
      if (v.phase === "closed") {
        li.appendChild(decideButton("propose", () => proposeIdea(id, idea)));
      }
      list.appendChild(li);
    }
    card.appendChild(list);
  }

  const ctrls = document.createElement("div");
  ctrls.className = "decide-ctrls";
  if (v.canReveal) ctrls.appendChild(decideButton("reveal my idea", () => runDecide(`/ideate reveal ${id}`)));
  if (v.canWithdraw && !v.revealed) ctrls.appendChild(decideButton("withdraw my idea", () => runDecide(`/ideate withdraw ${id}`)));
  if (v.opener && (v.phase === "commit" || v.phase === "waiting")) {
    ctrls.appendChild(decideButton("start the reveal", () => runDecide(`/ideate lock ${id}`)));
  }
  if (v.opener && v.phase === "reveal") ctrls.appendChild(decideButton("finish the reveal", () => runDecide(`/ideate close ${id}`), "poll-close"));
  if (v.opener && v.phase === "closed" && v.ideas.length > 1) {
    ctrls.appendChild(decideButton("vote on these ideas", () => runDecide(`/ideate poll ${id}`)));
  }
  if (ctrls.childElementCount) card.appendChild(ctrls);
  return card;
}

const CONSENT_STATUS_TEXT: Record<string, string> = {
  "open": "Anyone may object, with a reason, before the window closes.",
  "awaiting close": "The objection window has ended. Waiting for the proposer to close it.",
  "safe enough to try": "✓ Safe enough to try: no objection is standing.",
  "objection outstanding": "Not adopted: an objection is standing.",
  "contested": "Peers hold conflicting records for this proposal.",
};

function reviewSummary(id: string, showProposal: boolean): HTMLElement {
  const consent = activeRoom.consent;
  const review = consent.review(id)!;
  const view = dyncapState && consent.view(id, dyncapState.seed);
  const { prediction, date } = review.plan.data;
  const due = utcDay() >= date;
  const box = document.createElement("div");
  box.style.overflowWrap = "anywhere";
  const line = (text: string) => {
    const row = document.createElement("div");
    row.textContent = text;
    box.appendChild(row);
  };
  if (showProposal && view) line(view.proposal);
  if (view && view.status !== "safe enough to try") line("Consent contested — review paused");
  line("Prediction: " + prediction);
  line("Review: " + date + " UTC");
  line("Outcome: " + (review.result?.data.outcome ?? (due ? "due now" : "pending")));
  if (due && !review.result && view?.opener && view.status === "safe enough to try") {
    box.appendChild(decideButton("record outcome", () => void editReview(id, true)));
  }
  return box;
}

async function editReview(id: string, reporting: boolean): Promise<void> {
  const ctx = activeRoom;
  let text = "", date = utcDay(Date.now() + 86400000);
  let title = reporting ? "What happened?" : "Record decision with a prediction";
  while (true) {
    const fields: SecureField[] = [
      { label: reporting ? "Observed outcome" : "What do you expect to happen?", type: "text", value: text },
    ];
    if (!reporting) fields.push({ label: "Future review date (UTC)", type: "date", value: date });
    const values = await secureDialog(title, fields, "Sign and share with room");
    if (!values || ctx !== activeRoom || !isUiActive() || !dyncapState) return;
    text = values[0];
    if (!reporting) date = values[1];
    if (!text.trim() || new TextEncoder().encode(text).length > 512 || (!reporting && (!date || date <= utcDay()))) {
      title = "Use 1–512 UTF-8 bytes" + (reporting ? "" : " and a future date");
      continue;
    }
    const seed = dyncapState.seed;
    const saved = reporting ? ctx.consent.report(id, seed, text)
      : ctx.consent.predict(id, seed, text, date);
    if (!saved) {
      title = "Could not save. Check room status and browser storage.";
      continue;
    }
    ctx.qpeer?.broadcast({ kind: "decision-review", id, review: ctx.consent.review(id) });
    renderLemmas();
    refreshDecideCards();
    return;
  }
}

let lastReviewDay = utcDay();
setInterval(() => {
  const today = utcDay();
  if (today !== lastReviewDay && isUiActive()) {
    lastReviewDay = today;
    renderLemmas();
  }
}, 30000);

// Funding is browser-local, not a room vote or a signed decision record.
let trialFundingBusy = false;
async function openTrialFunding(): Promise<void> {
  if (trialFundingBusy || !isUiActive() || experience.tier !== "simple") return;
  const room = activeRoom;
  const stillHere = () => activeRoom === room && isUiActive() && experience.tier === "simple";
  const tell = (line: string) => { if (stillHere()) addMessage("", line, "system"); };
  trialFundingBusy = true;
  try {
    let key = loadNodeConfig().key;
    if (!key) {
      if (!(await confirmDialog("Create a browser wallet?",
        "A local deploy key is needed to request test REV. It stays in this browser. No funds or decision will be sent by creating it.",
        "Create wallet")) || !stillHere()) return;
      if (!navigator.locks?.request) throw new Error("Web Locks unavailable; no wallet created");
      key = await navigator.locks.request("qos-trial-wallet-creation/1", async () => {
        if (!stillHere()) throw new Error("Room changed; wallet creation cancelled");
        const cfg = loadNodeConfig();
        if (cfg.key) return cfg.key;
        const created = generateDeployKey();
        await setDeployKey(created);
        saveNodeConfig(loadNodeConfig());
        if (loadNodeConfig().key !== created) throw new Error("Wallet could not be saved");
        return created;
      });
    }
    const pub = compressedPublicKeyOf(key);
    const sameWallet = () => stillHere() && loadNodeConfig().key === key;
    const target = await prepareTrialFundingInspection(pub);
    if (!sameWallet()) return;
    const receipt = readTrialFunding(target);
    if (receipt) {
      const observed = await inspectTrialFunding(target,pub);
      const balance = await inspectTrialBalance(target,pub);
      if (!sameWallet()) return;
      tell("Test REV status — " + observed.state + ". " +
        (receipt.deployId ? "Deploy ID: " + receipt.deployId + ". " : "No deploy ID was recovered. ") +
        (balance.dust === null ? "Balance unavailable. " : "Node-reported balance: " + balance.dust + " dust. ") +
        "Neither observation proves faucet delivery or finality. No second request was sent.");
      return;
    }
    const preview = await prepareTrialFunding(pub);
    if (!sameWallet()) return;
    const accepted = await confirmDialog("Request Playground test REV?",
      "Network: " + preview.networkId + "\nShard: " + preview.shardId +
      "\nGenesis: " + preview.genesis + "\nWallet: " + preview.wallet +
      "\nOne initial request only. Playground-only test REV, not mainnet funds. A response does not prove delivery.",
      "Request test REV");
    if (!accepted || !sameWallet()) return;
    const result = await requestInitialTrialFunding(preview,pub,() => sameWallet());
    tell("Test REV request — " + result.state + ". " +
      "Use the same button to check status. No decision has been published.");
  } catch (e) {
    tell("Test REV unavailable: " + String(e) + ". No automatic retry.");
  } finally {
    trialFundingBusy = false;
    if (stillHere()) refreshDecideCards();
  }
}

let trialPublicationBusy=false;
async function publishTrialDecision(id:string):Promise<void>{
  if(trialPublicationBusy||!isUiActive()||experience.tier!=="simple")return;
  const room=activeRoom;
  const here=()=>activeRoom===room&&isUiActive()&&experience.tier==="simple";
  const tell=(line:string)=>{if(here())addMessage("",line,"system");};
  trialPublicationBusy=true;
  try{
    const saved=savedTrialPublication(room.consent.scope,id);
    if(saved){
      const observed=await inspectTrialPublication(saved);
      tell("Publication recovery: "+observed.state+". Deploy: "+saved.sig+
        (observed.state==="node-reported-finalized-readback" ? ". Block: "+observed.blockHash+
          ". Exact public record read back; independent finality and registry binding remain unverified." :
          ". Execution or finality not established.")+" Do not resend.");
      return;
    }
    const link=readDecisionLink(room.consent.scope,id,localStorage);
    if(!link)throw Error("Source link missing");
    const registration=room.ideation.registration(link.records[0].data.id);
    const include=registration!==null&&await confirmDialog("Include verified forecast?",
      "Publication is public. Include the private forecast disclosure? Cancel omits it.","Include forecast");
    if(!here())return;
    const evidence=buildLinkedDecisionEvidence(room.consent,id,localStorage,include?JSON.parse(registration!):null);
    const cfg=loadNodeConfig();
    const preview=await prepareTrialPublication(evidence,cfg);
    if(!here())return;
    const ok=await confirmDialog("Publish this public trial record?",
      "Only proceed if the group agrees to public disclosure. Revealed ideas, objection reasons and room signatures will be public, not just the selected decision.\n"+
      "Node: "+preview.nodeUrl+"\nGenesis: "+preview.genesis+"\nChannel/2: "+preview.channelUri+
      "\nPublisher: "+preview.wallet+"\nRecord hash: "+preview.recordHash+
      "\nMaximum precharge: "+preview.phloLimit*preview.phloPrice+" dust"+
      "\nExact record:\n"+JSON.stringify(evidence,null,2),"Sign and publish");
    if(!ok||!here())return;
    const receipt=await submitTrialPublication(preview,evidence,cfg,()=>{
      if(!here())return false;
      const latest=loadNodeConfig();
      return latest.key===cfg.key&&latest.channels===cfg.channels&&latest.phloLimit===cfg.phloLimit&&
        latest.phloPrice===cfg.phloPrice&&
        buildLinkedDecisionEvidence(room.consent,id,localStorage,evidence.forecast).recordHash===evidence.recordHash;
    });
    tell("Deploy accepted: "+receipt.sig+". Not yet verified on chain. Do not resend.");
  }catch(e){tell("Publication unavailable: "+String(e)+". No automatic retry.");}
  finally{trialPublicationBusy=false;if(here())refreshDecideCards();}
}

function buildConsentCard(id: string): HTMLElement | null {
  const v = dyncapState ? activeRoom.consent.view(id, dyncapState.seed) : null;
  if (!v) return null;
  const card = document.createElement("div");
  card.className = "estimate-card decide-card";
  const q = document.createElement("div");
  q.className = "estimate-q";
  q.textContent = `✋ Proposal: ${v.proposal}`;
  const recorded = lemmaStore.get(canonLemma(v.proposal))?.decision === true || !!activeRoom.consent.review(id);
  card.appendChild(v.status === "safe enough to try" ? decideStepEl(4, recorded) : decideStepEl(3));
  card.appendChild(q);

  const stat = document.createElement("div");
  stat.className = "estimate-stat";
  stat.textContent = `${CONSENT_STATUS_TEXT[v.status] ?? v.status}`
    + (v.status === "open" ? ` · ${decideCountdown(v.deadline)} left` : "")
    + (v.abstentions ? ` · ${v.abstentions} stood aside` : "");
  card.appendChild(stat);

  // Reasons are the point of the record: they stay on the card after the
  // decision, withdrawn ones included.
  if (v.objections.length || v.withdrawn.length) {
    const list = document.createElement("ul");
    list.className = "decide-ideas";
    for (const o of v.objections) {
      const li = document.createElement("li");
      li.textContent = `Objection: ${o.reason}`;
      list.appendChild(li);
    }
    for (const o of v.withdrawn) {
      const li = document.createElement("li");
      li.className = "decide-withdrawn";
      li.textContent = `Withdrawn objection: ${o.reason}`;
      list.appendChild(li);
    }
    card.appendChild(list);
  }

  if (v.canRespond) {
    card.appendChild(decideInputRow(`consent:${id}`, "your reason for objecting…", "object",
      (reason) => {
        runDecide(`/consent object ${id} ${reason}`);
        return !!(dyncapState && activeRoom.consent.view(id, dyncapState.seed)?.responded);
      }));
  }
  const ctrls = document.createElement("div");
  ctrls.className = "decide-ctrls";
  if (v.canRespond) ctrls.appendChild(decideButton("stand aside", () => runDecide(`/consent abstain ${id}`)));
  if (v.canWithdraw) ctrls.appendChild(decideButton("withdraw my objection", () => runDecide(`/consent withdraw ${id}`)));
  if (v.canClose) ctrls.appendChild(decideButton("close and record", () => runDecide(`/consent close ${id}`), "poll-close"));
  if (v.status === "safe enough to try" || v.status === "objection outstanding") {
    // The original proposer holds the persisted source link. Do not infer it
    // for an old, manually opened or remotely received consent round.
    try {
      if (hasDecisionLink(activeRoom.consent.scope,id,localStorage)) {
        ctrls.appendChild(decideButton("export decision evidence",()=>{void exportLinkedDecision(id);}));
        if(experience.tier==="simple"){
          const publish=decideButton("publish / recover decision",()=>{void publishTrialDecision(id);});
          publish.disabled=trialPublicationBusy;
          ctrls.appendChild(publish);
        }
      }
    } catch { /* an unreadable link is not a publication candidate */ }
  }
  if (v.status === "safe enough to try") {
    if (activeRoom.consent.review(id)) card.appendChild(reviewSummary(id, false));
    else {
      if (recorded) {
        const done = document.createElement("span");
        done.className = "poll-you";
        done.textContent = "✓ recorded as a decision";
        ctrls.appendChild(done);
      } else {
        if (v.opener) ctrls.appendChild(decideButton("record with prediction", () => void editReview(id, false)));
        ctrls.appendChild(decideButton("record as decision", () => runDecide(`/decide ${v.proposal}`)));
      }
    }
    if (experience.tier === "simple") {
      const fund = decideButton("Test REV / funding status", () => { void openTrialFunding(); });
      fund.disabled = trialFundingBusy;
      ctrls.appendChild(fund);
    }
  }
  if (ctrls.childElementCount) card.appendChild(ctrls);
  return card;
}

function buildDecideCard(key: string): HTMLElement | null {
  const [kind, id] = key.split(":", 2);
  return kind === "ideation" ? buildIdeationCard(id) : kind === "consent" ? buildConsentCard(id) : null;
}

function renderDecideCardInto(host: HTMLElement, key: string): void {
  const card = buildDecideCard(key);
  if (!card) {
    const ph = document.createElement("span");
    ph.className = "poll-you";
    ph.textContent = "🤝 round unavailable in this browser";
    host.appendChild(ph);
    return;
  }
  decideCards.set(key, card);
  host.appendChild(card);
}

/** Re-render visible decide cards; drafts come back from `decideDrafts`, focus is kept. */
function refreshDecideCards(): void {
  if (!isUiActive()) return;
  for (const [key, node] of decideCards) {
    if (!node.isConnected) { decideCards.delete(key); continue; }
    const active = document.activeElement;
    const focused = active instanceof HTMLInputElement && node.contains(active);
    const caret = focused ? active.selectionStart : null;
    const fresh = buildDecideCard(key);
    if (!fresh) continue;
    node.replaceWith(fresh);
    decideCards.set(key, fresh);
    if (focused) {
      const inp = fresh.querySelector(".decide-input") as HTMLInputElement | null;
      if (inp) { inp.focus(); if (caret !== null) inp.setSelectionRange(caret, caret); }
    }
  }
}

/** Put a card for a round in the active room's transcript, once. */
function addDecideCard(key: string): void {
  if (activeRoom.chatLog.some((l) => l.decideKey === key)) { refreshDecideCards(); return; }
  pushChatLine({ from: "", text: key, kind: "peer", decideKey: key, at: Date.now() });
}

/** Cards for every live round the active room knows that has none yet. */
function syncDecideCards(): void {
  if (!dyncapState) return;
  const existing = activeRoom.chatLog.flatMap(l => l.decideKey ? [l.decideKey] : []);
  for (const key of missingCards(activeRoom, dyncapState.seed, existing)) addDecideCard(key);
}

// Phases move on with the clock, so a live card re-reads its view every few seconds.
setInterval(() => { if (decideCards.size) refreshDecideCards(); }, 3000);

function quantileOf(sorted: number[], q: number): number {
  if (sorted.length === 0) return NaN;
  if (sorted.length === 1) return sorted[0];
  const pos = (sorted.length - 1) * q;
  const lo = Math.floor(pos), hi = Math.ceil(pos);
  if (lo === hi) return sorted[lo];
  return sorted[lo] + (sorted[hi] - sorted[lo]) * (pos - lo);
}

function estimateSummary(round: EstimateRound, sys: (t: string) => void): void {
  const xs = [...round.values.values()].sort((a, b) => a - b);
  const n = xs.length;
  sys(`/estimate "${round.question}"  [${round.open ? "open" : "closed"}]  — ${n} estimate${n === 1 ? "" : "s"}`);
  if (n === 0) { sys("  no estimates yet — submit one with /estimate <number>"); return; }
  const med = quantileOf(xs, 0.5);
  const mean = xs.reduce((a, b) => a + b, 0) / n;
  const headline = round.tally === "mean" ? mean : med;
  sys(`  ${round.tally}: ${headline.toLocaleString(undefined, { maximumFractionDigits: 4 })}   (whale/outlier-resistant: median)`);
  sys(`  median: ${med.toLocaleString(undefined, { maximumFractionDigits: 4 })}   mean: ${mean.toLocaleString(undefined, { maximumFractionDigits: 4 })}`);
  sys(`  range: [${xs[0]}, ${xs[n - 1]}]   IQR: [${quantileOf(xs, 0.25).toLocaleString(undefined, { maximumFractionDigits: 4 })}, ${quantileOf(xs, 0.75).toLocaleString(undefined, { maximumFractionDigits: 4 })}]`);
}

function handleEstimate(arg: string, sys: (t: string) => void): void {
  // Strip a leading/trailing --median | --mean flag (median is the default).
  let tally: "median" | "mean" = "median";
  let rest = arg.replace(/--mean\b/g, () => { tally = "mean"; return ""; })
                .replace(/--median\b/g, "").trim();
  const parts = rest.length ? rest.split(/\s+/) : [];
  const sub = (parts[0] ?? "").toLowerCase();

  if (sub === "status" || (sub === "" && estimateRound)) {
    if (!estimateRound) { sys("no estimate round open — start one with /estimate new <question>"); return; }
    estimateSummary(estimateRound, sys);
    return;
  }
  if (sub === "close") {
    if (!estimateRound) { sys("no estimate round to close"); return; }
    if (estimateRound.creator !== myPeerId()) { sys("only the round's opener can close it"); return; }
    estimateRound.open = false;
    activeRoom.estimateRound = estimateRound;
    saveEstimateRound(activeRoom);
    refreshEstimateCard(estimateRound);
    estimateSummary(estimateRound, sys);
    signedBroadcast({ kind: "estimate-close", id: estimateRound.id });
    return;
  }
  if (sub === "new" || (sub !== "" && isNaN(Number(parts[0])))) {
    // Open a new round. "/estimate new <q>" or "/estimate <non-numeric question>".
    const question = (sub === "new" ? parts.slice(1).join(" ") : rest).trim();
    if (!question) { sys("usage: /estimate new <question>   then /estimate <number>"); return; }
    const id = `est-${Date.now().toString(36)}-${Math.floor(Math.random() * 1e4).toString(36)}`;
    estimateRound = { id, question, creator: myPeerId(), values: new Map(), open: true, tally };
    activeRoom.estimateRound = estimateRound;
    saveEstimateRound(activeRoom);
    addEstimateCard(estimateRound);
    sys(`estimate round open: "${question}"  [${tally}]  — submit with /estimate <number>`);
    signedBroadcast({ kind: "estimate-open", id, question, tally });
    return;
  }
  // A bare number = submit your estimate into the open round.
  const v = Number(parts[0]);
  if (isNaN(v)) {
    sys("usage: /estimate new <question> · <number> · status · close   (--median default, --mean opt)");
    return;
  }
  if (!estimateRound || !estimateRound.open) { sys("no open estimate round — start one with /estimate new <question>"); return; }
  estimateRound.values.set(myPeerId(), v);
  activeRoom.estimateRound = estimateRound;
  saveEstimateRound(activeRoom);
  refreshEstimateCard(estimateRound);
  sys(`estimate recorded: ${v}  ("${estimateRound.question}")`);
  estimateSummary(estimateRound, sys);
  signedBroadcast({ kind: "estimate-value", id: estimateRound.id, value: v });
}

function dyncapSeq(d: Record<string, unknown>): number | undefined {
  const dc = d.dyncap as { seq?: unknown } | undefined;
  return dc && typeof dc.seq === "number" && Number.isFinite(dc.seq) ? dc.seq : undefined;
}

function dyncapEventId(d: Record<string, unknown>): string | undefined {
  const dc = d.dyncap as { anchor?: unknown; seq?: unknown } | undefined;
  if (!dc || typeof dc.anchor !== "string" || typeof dc.seq !== "number" || !Number.isFinite(dc.seq)) return undefined;
  return `dyncap:${dc.anchor}:${dc.seq}`;
}

/** Submit one poll event to this room's owner; persistence failures are visible. */
function dispatchPoll(event: PollEvent, opts: { id?: string } = {}, ctx: RoomContext = activeRoom): Commit<PollDomainState> {
  const commit = ctx.pollStore.dispatch(event, opts);
  if (!commit.changed && (commit.reason?.startsWith("persist-failed") || commit.reason?.startsWith("decider-error"))) {
    addMessage("", `⚠ poll change not saved: ${commit.reason}`, "system");
  }
  return commit;
}

/** Apply the poll owner's declared effects after a commit, scoped to its room. */
function applyPollEffects(
  ctx: RoomContext,
  effects: readonly EffectRequest[],
  _commit: Commit<PollDomainState>,
  _event: PollEvent,
): void {
  const previous = activeRoom;
  const switched = previous !== ctx;
  if (switched) setActiveRoom(ctx);
  try {
    for (const fx of effects) {
      if (fx.kind === "broadcast") {
        signedBroadcast(fx.payload as Record<string, unknown>);
      } else if (fx.kind === "card-added") {
        const pollId = (fx.payload as { pollId?: string } | undefined)?.pollId ?? "";
        const poll = ctx.pollStore.get(pollId);
        if (poll) addPollCard(poll);
      } else if (fx.kind === "repaint") {
        const pollId = (fx.payload as { pollId?: string } | undefined)?.pollId;
        renderPolls();
        if (pollId) {
          const poll = ctx.pollStore.get(pollId);
          if (poll) refreshPollCard(poll);
        }
      } else if (fx.kind === "closed-message") {
        const pollId = (fx.payload as { pollId?: string } | undefined)?.pollId ?? "";
        const poll = ctx.pollStore.get(pollId);
        if (poll) postPollClosedMessage(poll);
      }
    }
  } finally {
    if (switched) setActiveRoom(previous);
  }
}

function addOption(poll: Poll, text: string): void {
  const t = text.trim();
  if (!t) return;
  const current = pollStore.get(poll.id) ?? poll;
  if (current.status !== "open" || current.nominationsLocked) { addMessage("", "nominations are closed for this poll", "system"); return; }
  const opt: PollOption = { id: optionId(t), text: t, by: myName || shortId(myPeerId()), at: Date.now() };
  dispatchPoll({ type: "option", source: "local", pollId: current.id, opt });
}

function castVote(poll: Poll, choices: string[]): void {
  const current = pollStore.get(poll.id) ?? poll;
  if (current.status !== "open") return;
  const peer = myPeerId();
  const linked = groupPoll(current);
  const member = linked?.group.members[peer];
  if (linked && !member) { addMessage("", "Only current group members can vote here.", "system"); return; }
  const admission = member?.admission;
  // On a signed issue the vote is signed too; the card said so (#484 step 7).
  if (linked && dyncapState) sendDecisionRecord(activeRoom.decisions.vote(dyncapState.seed, linked.group, current, choices));
  dispatchPoll({
    type: "ballot", source: "local", pollId: current.id, peer, choices,
    ...(admission ? { admission } : {}),
  });
}

function lockNominations(poll: Poll): void {
  const current = pollStore.get(poll.id) ?? poll;
  if (current.creator !== myPeerId() || current.nominationsLocked) return;
  dispatchPoll({ type: "lock", source: "local", pollId: current.id, actor: myPeerId() });
}

// Append a permanent, human-readable result line to the transcript so the
// outcome survives independently of the interactive card (chat scroll-back,
// the 500-line card cap, export). Idempotent callers ensure it logs once.
function postPollClosedMessage(poll: Poll): void {
  const result = poll.result ?? tally(poll);
  const how = poll.countedBy ? ` · ${countedByText(poll.countedBy)}` : "";
  addMessage("", `🗳 poll closed — “${poll.question}” · ${summarizeWinners(poll, result)} (${result.totalBallots} vote${result.totalBallots === 1 ? "" : "s"})${how}`, "system");
}

function closePoll(poll: Poll): Poll {
  const current = pollStore.get(poll.id) ?? poll;
  if (current.status !== "open") return current;
  if (current.creator !== myPeerId()) { addMessage("", "only the poll creator can close it", "system"); return current; }
  const weights = currentGroupWeights(current);
  const countedBy = currentCountedBy(current);
  const linkedBallots = closingLinkedBallots(current, weights);
  dispatchPoll({
    type: "close", source: "local", pollId: current.id, actor: myPeerId(), closedAt: Date.now(),
    ...(weights !== undefined ? { groupWeights: weights } : {}),
    ...(weights !== undefined && countedBy ? { countedBy } : {}),
    ...(Object.keys(linkedBallots).length ? { linkedBallots } : {}),
  });
  const closed = pollStore.get(current.id) ?? current;
  if (closed.status === "closed") { signClosing(closed); applyRuleVote(closed); }
  return closed;
}

/** Send one of this browser's own signed decision records to the room. */
function sendDecisionRecord(record: unknown): void {
  if (!record) return;
  qpeer?.broadcast({ kind: "decision-records", records: [record] });
  if (!activeRoom.decisions.saved) addMessage("", "⚠ this browser refused to store the signed record; it lasts until you close the page", "system");
}
/** The asker of a signed issue signs its closing, once it checks. */
function signClosing(poll: Poll): void {
  const linked = groupPoll(poll);
  if (!linked || !dyncapState) return;
  const { record, reason } = activeRoom.decisions.close(dyncapState.seed, linked.group, poll, otherGroups());
  if (reason) addMessage("", `⚠ the vote closed, but its closing couldn't be signed: ${reason}. It stands as an ordinary vote and can't be checked later.`, "system");
  sendDecisionRecord(record);
  if (record) refreshPollCard(poll);
}
/** Other groups for a check: a group that doesn't show its votes to outsiders isn't checked for one. */
function otherGroups(): OtherGroups {
  const get = (id: string) => groupStore.get(id);
  return { get, shows: (id, pollId) => {
    const g = get(id), issue = g?.issues.find((i) => i.pollId === pollId);
    return !!g && !!issue && shownTo(issue.openness, true, isMember(g, myPeerId(), dyncapState?.anchor)) === "all";
  } };
}
/** One line for how far another group's counted answer could be checked. */
function linkedLine(id: string, l: LinkedReport, named: (id: string) => string): string {
  const name = groupStore.get(id)?.name ?? `${id.slice(0, 12)}…`;
  const why = l.why.length ? `: ${l.why.join("; ")}` : "";
  const how = {
    verified: "proved by its own signed decision",
    partly: `only partly proved. On its asker's word${why}`,
    contested: `contested${why}`,
    reported: "the group's word: it wasn't a signed issue",
    private: "not checked: the group keeps its votes private",
    missing: `not checked${why}`,
  }[l.status];
  const link = l.status === "private" ? "" : l.connected ? "" : ". That the groups were connected is on the asker's word";
  const since = l.disconnected ? ". The groups have since disconnected, or had by then: this browser can't tell which came first" : "";
  return `  ${l.status === "verified" ? "✓" : l.status === "contested" ? "⚠" : "·"} ${name} answered ${l.choices.map((c) => `“${named(c)}”`).join(" and ")}, ${how}${link}${since}`;
}
/** Recount a closed signed issue from its records alone, and say what is and isn't proved. */
function checkDecision(g: Group, issue: Issue, poll: Poll, say: (s: string) => void): void {
  const title = `“${issue.title}”`;
  const checked = activeRoom.decisions.check(poll, g, otherGroups());
  if (!checked) {
    say(activeRoom.decisions.entryFor(poll, g)
      ? `${title} is a signed issue, but this browser has no signed closing for it, so there is nothing to recount yet.`
      : `${title} wasn't a signed issue: its result is what this browser saw, and can't be checked. Add “signed” to /gov vote to ask one that can.`);
    return;
  }
  const { report: r, question } = checked;
  if (r.status === "invalid") { say(`✗ ${title} doesn't check: ${r.reason}.`); return; }
  const named = (id: string) => poll.options.find((o) => o.id === id)?.text ?? id;
  const outcome = (ids: string[]) => ids.length ? ids.map((id) => `“${named(id)}”`).join(" and ") : "no winner";
  const who = (key: string) => { const m = Object.values(g.members).find((x) => x.roomKey === key); return m ? memberLabel(g, m.peerId) : `${key.slice(0, 8)}…`; };
  const votes = `${r.signed} signed vote${r.signed === 1 ? "" : "s"}`;
  if (r.verified) say(`✓ ${title} checks: ${votes} ${Object.keys(r.linked).length ? `and ${Object.keys(r.linked).length} group answer${Object.keys(r.linked).length === 1 ? "" : "s"} ` : ""}recounted to ${outcome(r.verified)}, each vote from a member admitted by a signed record.`);
  else {
    say(r.status === "contested" ? `⚠ ${title} is contested:` : `◐ ${title} adds up, but only part of it is proved.`);
    for (const c of r.conflicts) say(`  · ${c}`);
    const counts = Object.entries(r.signedCounts).filter(([, n]) => n > 0).map(([id, n]) => `“${named(id)}” ${n}`).join(", ");
    say(`  proved: ${votes}${counts ? ` (${counts}; one each)` : ""}`);
    if (r.stated.length) say(`  on the asker's word: ${r.stated.join("; ")}`);
    if (r.reported) say(`  result the asker reported: ${outcome(r.reported.winners)}`);
  }
  for (const [id, l] of Object.entries(r.linked)) say(linkedLine(id, l, named));
  const answered = activeRoom.decisions.entryFor(poll, g)?.question.signature ?? "";
  for (const id of activeRoom.decisions.answeredBy(answered)) {
    const other = groupStore.get(id);
    if (other && connected(g, other) && !Object.hasOwn(r.linked, id)) say(`  a signed answer from ${other.name} wasn't counted: it came late, wasn't released, or was left out`);
  }
  if (r.uncounted.length) say(`  a signed vote by ${r.uncounted.map(who).join(", ")} isn't among the signed votes counted: it came late, was changed, or was left out`);
  const winners = r.verified ?? r.reported?.winners ?? [];
  if (question !== poll.question || [...winners].sort().join() !== [...(poll.result?.winners ?? [])].sort().join())
    say("  ⚠ the signed record differs from what the vote's card shows here");
  say("  This covers the records held here. It can't show that no vote was left out.");
}

// Drop a poll from local state and replace its live card with a "removed" note.
// The chat marker line is left in place; on reload renderPollCardInto sees the
// missing-but-tombstoned poll and shows the same placeholder.
function removePollLocal(poll: Poll): void {
  const commit = dispatchPoll({ type: "remove", source: "local", pollId: poll.id });
  if (!commit.changed) return;
  activeRoom.decisions.forget(poll.id);
  const node = pollCards.get(poll.id);
  if (node && node.isConnected && isUiActive()) {
    const ph = document.createElement("span");
    ph.className = "poll-you";
    ph.textContent = `🗳 poll removed — “${poll.question}”`;
    node.replaceWith(ph);
  }
  pollCards.delete(poll.id);
}

// Forget a poll. The creator broadcasts a retraction everyone honors (so it
// can't re-sync back); anyone else removes it from their own view only. Either
// way it is tombstoned locally so a peer's sync can't heal it back here.
function forgetPoll(poll: Poll): void {
  const settled = settledBy(poll);
  if (settled) { addMessage("", `this vote settled “${headline(settled)}”, so it stays as long as that does`, "system"); return; }
  const mine = poll.creator === myPeerId();
  markRetracted("poll", poll.id);
  removePollLocal(poll);
  if (mine) {
    signedBroadcast({ kind: "retract", what: "poll", id: poll.id });
    addMessage("", `🗳 poll retracted — “${poll.question}”`, "system");
  } else {
    addMessage("", `🗳 poll hidden for you — “${poll.question}” (only the creator can retract it for everyone)`, "system");
  }
}

// Forget a lemma. If we authored it (it carries our anchor, or none — locally
// declared lemmas store no dyncap), broadcast a retraction peers honor; either
// way tombstone + drop it locally so sync can't heal it back.
function forgetLemma(name: string): void {
  const entry = lemmaStore.get(name);
  if (!entry) { addMessage("", `no lemma ${lemmaRefStr(name)} to forget`, "system"); return; }
  const myAnchor = dyncapState?.anchor;
  const mine = !entry.dyncap || (!!myAnchor && entry.dyncap.anchor === myAnchor);
  markRetracted("lemma", name);
  lemmaStore.delete(name);
  saveLemmas();
  renderLemmas();
  if (mine) {
    signedBroadcast({ kind: "retract", what: "lemma", id: name });
    addMessage("", `· ${lemmaRefStr(name)} retracted`, "system");
  } else {
    addMessage("", `· ${lemmaRefStr(name)} hidden for you (only its author can retract it for everyone)`, "system");
  }
}

// Forget a held note. Private bearer value — local only, no broadcast, no
// tombstone (the same token can legitimately be received again later).
function forgetNote(token: string): void {
  const n = noteStore.get(token);
  if (!n) { addMessage("", "no such note to forget", "system"); return; }
  if (!confirm(`Delete your ${n.currency} ${n.denomination} note? This destroys its value and cannot be undone.`)) return;
  noteStore.delete(token);
  saveNotes();
  renderNotes();
  addMessage("", `· deleted ${n.currency} ${n.denomination} note (value destroyed)`, "system");
}

/** Strip a trailing `blind` word: the asker wants counts hidden until each person votes. */
function takeBlind(text: string): { text: string; blind: boolean } {
  const m = /\s+blind\s*$/i.exec(" " + text);
  return m ? { text: (" " + text).slice(0, m.index).trim(), blind: true } : { text, blind: false };
}
/** Strip a trailing `signed` word (#484 step 7). Not after a comma or bar: there it is an option. */
function takeSigned(text: string): { text: string; signed: boolean } {
  const m = /[^\s,|]\s+signed\s*$/i.exec(text);
  return m ? { text: text.slice(0, m.index + 1).trim(), signed: true } : { text, signed: false };
}
const SIGNED_NOTE = "signed issue: if you vote here your vote is signed, and anyone who has it can prove how you voted, for good";
const BLIND_NOTE = "counts hidden until you vote — on screen only; ballots are not secret";
function createPoll(question: string, optionTexts: string[], method: PollMethod, hideUntilVoted = false): Poll {
  const now = Date.now();
  const id = `poll-${myPeerId().slice(-4)}-${now.toString(36)}`;
  const by = myName || shortId(myPeerId());
  const options: PollOption[] = optionTexts.map((t, k) => ({ id: optionId(t), text: t, by, at: now + k }));
  const poll: Poll = {
    id, question, options, method,
    creator: myPeerId(), creatorLabel: by,
    createdAt: now, status: "open", ballots: {},
  };
  dispatchPoll({
    type: "open", source: "local", id, question, method, options,
    creator: poll.creator, creatorLabel: poll.creatorLabel, createdAt: poll.createdAt,
    ...(hideUntilVoted ? { hideUntilVoted: true } : {}),
  });
  return pollStore.get(id) ?? poll;
}

function buildPollCard(poll: Poll): HTMLElement {
  const linkedPoll = groupPoll(poll), linkedIssue = linkedPoll?.issue;
  const signedEntry = linkedPoll && activeRoom.decisions.entryFor(poll, linkedPoll.group);
  const view = projectPollCard(poll, {
    viewerPeerId: myPeerId(),
    decisionRecorded: (name) => lemmaStore.has(name),
    shown: pollShownHere(poll),
    // Said on a group's poll before anyone votes, when it isn't fully open (#484 step 8).
    ...(linkedIssue?.openness && !chainPublishable(linkedIssue.openness)
      ? { opennessNote: `non-members see ${OPENNESS_WORDS[linkedIssue.openness.whileDeciding][0]}, then ${OPENNESS_WORDS[linkedIssue.openness.onceDecided][1]} (on screen only)` } : {}),
  });
  const card = document.createElement("div");
  card.className = "poll-card";
  card.dataset.poll = poll.id;
  if (view.kind !== "card") return card;
  // A poll made from a sealed-ideas round is step 2 of the Decide-together path.
  const source = pollSource(poll, closedIdeationRounds());
  if (source) card.appendChild(decideStepEl(2, poll.status === "closed"));

  const q = document.createElement("div");
  q.className = "poll-q";
  q.textContent = view.question + " ";
  for (const badgeText of view.badges) {
    const badge = document.createElement("span");
    badge.className = "poll-badge";
    badge.textContent = badgeText;
    q.appendChild(badge);
  }
  if (signedEntry) {
    const badge = document.createElement("span");
    badge.className = "poll-badge";
    badge.textContent = "✍ signed";
    q.appendChild(badge);
  }
  card.appendChild(q);
  if (signedEntry && poll.status === "open" && isMember(linkedPoll!.group, myPeerId(), dyncapState?.anchor)) {
    const note = document.createElement("div");
    note.className = "poll-you";
    note.textContent = SIGNED_NOTE;
    card.appendChild(note);
  }

  const mine = poll.ballots[myPeerId()] ?? [];
  for (const opt of view.options) {
    const row = document.createElement("div");
    row.className = "poll-opt";
    if (opt.winner) row.classList.add("winner");
    if (opt.voted) row.classList.add("voted");

    const bar = document.createElement("div");
    bar.className = "poll-bar";
    bar.style.width = `${Math.round(opt.fraction * 100)}%`;
    row.appendChild(bar);

    if (view.method === "ranked") {
      const rk = document.createElement("span");
      rk.className = "poll-rank";
      rk.textContent = opt.rankLabel;
      row.appendChild(rk);
    }

    const label = document.createElement("span");
    label.style.flex = "1";
    label.textContent = opt.text;
    label.title = `suggested by ${opt.by}`;
    row.appendChild(label);

    const count = document.createElement("span");
    count.className = "poll-count";
    count.textContent = opt.countText;
    row.appendChild(count);

    if (opt.voteLabel !== null) {
      const btn = document.createElement("button");
      btn.textContent = opt.voteLabel;
      btn.addEventListener("click", () => {
        const next = opt.voted ? mine.filter((x) => x !== opt.id) : [...mine, opt.id];
        castVote(poll, next);
      });
      row.appendChild(btn);
    }
    card.appendChild(row);
  }

  if (view.canAddOption) {
    const addRow = document.createElement("div");
    addRow.className = "poll-add";
    const input = document.createElement("input");
    input.type = "text"; input.placeholder = "add an option…"; input.className = "poll-add-input";
    const go = document.createElement("button");
    go.className = "poll-ctlbtn"; go.textContent = "+ add";
    const submit = () => { if (input.value.trim()) { addOption(poll, input.value); input.value = ""; } };
    go.addEventListener("click", submit);
    input.addEventListener("keydown", (e) => { if (e.key === "Enter") { e.preventDefault(); submit(); } });
    addRow.appendChild(input);
    addRow.appendChild(go);
    card.appendChild(addRow);
  }

  const foot = document.createElement("div");
  foot.className = "poll-you";
  foot.textContent = view.footer;
  card.appendChild(foot);

  if (view.roundsText !== null) {
    const rd = document.createElement("div");
    rd.className = "poll-rounds";
    rd.textContent = view.roundsText;
    card.appendChild(rd);
  }

  const ctrls = document.createElement("div");
  ctrls.style.marginTop = "0.4rem";
  if (view.canClearRanking) {
    const clear = document.createElement("button");
    clear.className = "poll-ctlbtn"; clear.textContent = "clear ranking";
    clear.addEventListener("click", () => castVote(poll, []));
    ctrls.appendChild(clear);
  }
  if (view.canLockNominations) {
    const lk = document.createElement("button");
    lk.className = "poll-ctlbtn"; lk.textContent = "lock nominations";
    lk.addEventListener("click", () => lockNominations(poll));
    ctrls.appendChild(lk);
  }
  if (view.canClose) {
    const cl = document.createElement("button");
    cl.className = "poll-ctlbtn poll-close"; cl.textContent = "close poll";
    cl.addEventListener("click", () => closePoll(poll));
    ctrls.appendChild(cl);
  }
  // Once the winner is in an objection round, the record comes from that card.
  let objectionStarted = false;
  if (source && poll.status === "closed") {
    if (source.winner === null) {
      const why = document.createElement("span");
      why.className = "poll-you";
      why.textContent = `No objection round yet: ${source.reason}.`;
      ctrls.appendChild(why);
    } else if (proposalOpened(activeRoom.consent.records(), source.winner)) {
      objectionStarted = true;
      const started = document.createElement("span");
      started.className = "poll-you";
      started.textContent = "✓ objection round started — see the proposal card";
      ctrls.appendChild(started);
    } else {
      const winner = source.winner;
      const go = document.createElement("button");
      go.className = "poll-ctlbtn poll-close";
      go.textContent = "Next: check the winner for objections";
      go.title = `Anyone may object to “${winner}”, with a reason, before it is recorded`;
      go.addEventListener("click", () => { proposeIdea(source.roundId, winner); refreshPollCard(poll); });
      ctrls.appendChild(go);
    }
  }
  if (view.decision && !objectionStarted) {
    const decision = view.decision;
    if (decision.recorded) {
      const done = document.createElement("span");
      done.className = "poll-you";
      done.textContent = "✓ recorded as a decision";
      ctrls.appendChild(done);
    } else {
      const rec = document.createElement("button");
      rec.className = "poll-ctlbtn";
      rec.textContent = "✓ Record this decision";
      rec.title = "Record the outcome as a room decision — everyone sees it in Decisions";
      rec.addEventListener("click", () => { recordDecision(decision.text, decision.name); refreshPollCard(poll); });
      ctrls.appendChild(rec);
    }
  }
  // A decision nobody is named for tends not to happen. Only one clear winner is
  // something to do, and a vote on a rule, a rating or a hand-over isn't.
  const winners = view.decision ? (poll.result ?? tally(poll, poll.groupWeights)).winners : [];
  const winner = winners.length === 1 ? poll.options.find((o) => o.id === winners[0])?.text : undefined;
  if (view.decision && winner && !/^no$/i.test(winner)
    && !(linkedIssue && (linkedIssue.rule || linkedIssue.subject || linkedIssue.delegation))
    && (!linkedPoll || isMember(linkedPoll.group, myPeerId(), dyncapState?.anchor))) {
    const text = view.decision.text;
    const who = document.createElement("button");
    who.className = "poll-ctlbtn";
    who.textContent = "Who will do this?";
    who.title = "Name someone to carry it out";
    who.addEventListener("click", () => fillDelegation(`to ${taskFromDecision(text)}`, linkedPoll?.group));
    ctrls.appendChild(who);
  }
  if (signedEntry?.closes.size && linkedPoll && pollShownHere(poll) === "all") {
    const ck = document.createElement("button");
    ck.className = "poll-ctlbtn";
    ck.textContent = "Check this decision";
    ck.title = "Recount it in this browser from the signed votes, and say what is and isn't proved";
    ck.addEventListener("click", () => checkDecision(linkedPoll.group, linkedPoll.issue, poll, (t) => addMessage("", t, "system")));
    ctrls.appendChild(ck);
  }
  const rm = document.createElement("button");
  rm.className = "poll-ctlbtn poll-remove";
  rm.textContent = view.removeLabel;
  rm.title = poll.creator === myPeerId() ? "retract this poll for everyone" : "hide this poll from your view";
  rm.addEventListener("click", () => forgetPoll(poll));
  ctrls.appendChild(rm);
  card.appendChild(ctrls);
  return card;
}

function renderPollCardInto(host: HTMLElement, pollId: string): void {
  const poll = pollStore.get(pollId);
  if (!poll) {
    const missing = projectPollCard(undefined, {
      viewerPeerId: myPeerId(), decisionRecorded: () => false, retracted: isRetracted("poll", pollId),
    });
    const ph = document.createElement("span");
    ph.className = "poll-you";
    ph.textContent = missing.kind === "missing" ? missing.text : "🗳 poll unavailable";
    host.appendChild(ph);
    return;
  }
  const card = buildPollCard(poll);
  pollCards.set(pollId, card);
  host.appendChild(card);
}

function refreshPollCard(poll: Poll): void {
  if (!isUiActive()) return;
  const node = pollCards.get(poll.id);
  if (!node || !node.isConnected) return;
  // Preserve a half-typed "add an option" draft + focus across the re-render
  // that an inbound ballot/option would otherwise wipe out.
  const active = document.activeElement;
  const editing = active instanceof HTMLInputElement && node.contains(active) && active.classList.contains("poll-add-input");
  const draft = editing ? active.value : null;
  const current = pollStore.get(poll.id) ?? poll;
  const fresh = buildPollCard(current);
  node.replaceWith(fresh);
  pollCards.set(poll.id, fresh);
  if (draft !== null) {
    const inp = fresh.querySelector(".poll-add-input") as HTMLInputElement | null;
    if (inp) { inp.value = draft; inp.focus(); }
  }
  refreshIssueCardsForPoll(poll.id);   // keep a governance issue card's result in sync
}

// ---------------------------------------------------------------------------
// Federated Wiki pages (`/wiki` — wiki.ts; quantum-os#358 Gate 1)
//
// A page is fedWiki's own JSON, kept losslessly. Every voice on a slug lives
// side by side — the canonical page, each peer's fork, each import — and
// editing a page you do not own forks it into your own scope first, so
// nobody's version is ever overwritten. Who may write a key is wiki.acceptEntry:
// a peer scope only by the anchor it names, anything else by its first writer.
// Merger rules (how a fork is promoted to canonical) are Gate 2.
// ---------------------------------------------------------------------------

function wikiBundleSnapshot(): WikiBundle {
  return {
    pages: Object.fromEntries(wikiStore.entries()),
    proposals: [...wikiProposals.values()],
  };
}

function saveWiki(): void {
  try {
    saveWikiBundle(localStorage, activeRoom.roomId, wikiBundleSnapshot());
  } catch { addMessage("", "  ⚠ wiki: this browser refused to save the room's pages (storage full?)", "system"); }
}

function saveWikiProposals(): void {
  try {
    saveWikiBundle(localStorage, activeRoom.roomId, wikiBundleSnapshot());
  } catch { addMessage("", "  ⚠ wiki: this browser refused to save the room's proposals (storage full?)", "system"); }
}

function loadWiki(): void {
  const loaded = loadWikiBundle(localStorage, activeRoom.roomId);
  if (loaded.status === "empty") return;
  if (loaded.status !== "ok") { console.warn(`[wiki] record not loaded: ${loaded.status} — ${loaded.reason}`); return; }
  for (const v of loaded.value.proposals) {
    const p = wiki.proposalFromWire(v, true);
    if (p) wikiProposals.set(p.id, p);
  }
  for (const v of Object.values(loaded.value.pages)) {
    const e = wiki.entryFromWire(v);
    if (e) wikiStore.set(e.key, e);
  }
}

/** This browser's own wiki scope (`<name>.<anchor8>`), or null before the identity exists. */
function myWikiScope(): string | null {
  return dyncapState ? wiki.peerScope(myName || "peer", dyncapState.anchor) : null;
}

/** The store as sync-wiki batches, each comfortably inside one relay frame. */
function wikiSyncBatches(): wiki.WikiEntry[][] {
  const out: wiki.WikiEntry[][] = [];
  let cur: wiki.WikiEntry[] = [], size = 0;
  for (const e of wikiStore.values()) {
    const n = JSON.stringify(e).length;
    if (cur.length && size + n > 150_000) { out.push(cur); cur = []; size = 0; }
    cur.push(e); size += n;
  }
  if (cur.length) out.push(cur);
  return out;
}

/** Store a version of a page that this browser wrote, and tell the room. */
function wikiPut(key: string, page: wiki.WikiPage, source?: string, approvals?: number): string | null {
  if (!dyncapState) return "your identity is not ready yet";
  const entry: wiki.WikiEntry = {
    key, page, by: qpeer?.peerId ?? "", byLabel: myName || "", anchor: dyncapState.anchor,
    at: Math.max(Date.now(), (wikiStore.get(key)?.at ?? 0) + 1),
  };
  if (source) entry.source = source;
  else if (wikiStore.get(key)?.source) entry.source = wikiStore.get(key)!.source;
  const keepApprovals = approvals ?? wikiStore.get(key)?.approvals;
  if (keepApprovals !== undefined && keepApprovals !== wiki.DEFAULT_APPROVALS) entry.approvals = keepApprovals;
  if (!wiki.entryFromWire(entry)) {
    return wiki.serializePage(page).length > wiki.MAX_PAGE_BYTES
      ? `the page is over ${Math.round(wiki.MAX_PAGE_BYTES / 1000)} KB, the most one room message carries`
      : "that is not a page this room can hold";
  }
  const verdict = wiki.acceptEntry(wikiStore.get(key), entry, dyncapState.anchor);
  if (verdict === "refused") return `${wiki.refOf(key)} belongs to someone else`;
  wikiStore.set(key, entry);
  saveWiki();
  signedBroadcast({ kind: "wiki-page", entry });
  refreshWikiCards(wiki.splitKey(key)!.slug);
  return null;
}

function receiveWikiEntries(from: string, raws: unknown[], live: boolean): void {
  const senderAnchor = dyncapChains.get(from)?.anchor;
  for (const raw of raws) {
    const e = wiki.entryFromWire(raw);
    if (!e) continue;
    const before = wikiStore.get(e.key);
    const verdict = wiki.acceptEntry(before, e, senderAnchor);
    if (verdict !== "added" && verdict !== "updated") continue;
    wikiStore.set(e.key, e);
    const k = wiki.splitKey(e.key)!;
    refreshWikiCards(k.slug);
    if (live && verdict === "added") {
      const kind = wiki.scopeKind(k.scope);
      if (kind === "peer") addMessage("", `  📄 ${e.byLabel || peerLabel(from)} forked ${k.slug} — /wiki show ${wiki.refOf(e.key)}`, "system");
      else addWikiCard(e.key);
    }
  }
  saveWiki();
}

/** Where an edit to `key` lands: the page itself when it is mine, else my fork of it (made now if need be). */
function wikiEditTarget(key: string): { key: string; page: wiki.WikiPage; forked: boolean } | { error: string } {
  const src = wikiStore.get(key);
  if (!src) return { error: `no page ${wiki.refOf(key)}` };
  if (!dyncapState) return { error: "your identity is not ready yet" };
  if (src.anchor === dyncapState.anchor) return { key, page: src.page, forked: false };
  const scope = myWikiScope()!;
  const slug = wiki.splitKey(key)!.slug;
  const mine = wiki.wikiKey(scope, slug);
  const existing = wikiStore.get(mine);
  if (existing) return { key: mine, page: existing.page, forked: false };
  const k = wiki.splitKey(key)!;
  const site = wiki.scopeKind(k.scope) === "ext" ? k.scope.slice(4) : undefined;
  return { key: mine, page: wiki.forkPage(src.page, { site, key }, { author: wikiAuthor() }), forked: true };
}

function wikiAuthor(): wiki.Author {
  return { by: myName || shortId(qpeer?.peerId ?? ""), anchor: dyncapState?.anchor };
}

/** Apply an edit to `key` (forking first if it is not mine). Returns the key written, or an error. */
function wikiEdit(key: string, edit: (page: wiki.WikiPage) => wiki.WikiPage): { key: string; forked: boolean } | { error: string } {
  const t = wikiEditTarget(key);
  if ("error" in t) return t;
  let next: wiki.WikiPage;
  try { next = edit(t.page); } catch (err) { return { error: (err as Error).message }; }
  const fail = wikiPut(t.key, next);
  return fail ? { error: fail } : { key: t.key, forked: t.forked };
}

// --- Proposals: how a fork becomes the canonical page (wiki.ts tallyProposal) ---

function wikiProposalBatches(): wiki.WikiProposal[][] {
  const out: wiki.WikiProposal[][] = [];
  let cur: wiki.WikiProposal[] = [], size = 0;
  for (const p of wikiProposals.values()) {
    const n = JSON.stringify(p).length;
    if (cur.length && size + n > 150_000) { out.push(cur); cur = []; size = 0; }
    cur.push(p); size += n;
  }
  if (cur.length) out.push(cur);
  return out;
}

/** `directOnly`: count others' approvals only as heard from the voters themselves (what the owner merges on). */
function proposalTallyOf(p: wiki.WikiProposal, directOnly = false): wiki.Tally | null {
  const canon = wikiStore.get(wiki.wikiKey("canonical", p.slug));
  return canon ? wiki.tallyProposal(p, canon.anchor, wiki.requiredApprovals(canon), directOnly) : null;
}

/** The page's rule in words, for the card, `/wiki rule` and the docs. */
function wikiRuleText(need: number): string {
  const owner = need > 1 ? `the owner's approval and ${need} approvals in all` : "the owner's approval";
  return `${owner}, or ${wiki.othersRequired(need)} approvals from others`;
}

function openProposalsFor(slug: string): wiki.WikiProposal[] {
  return [...wikiProposals.values()].filter((p) => p.slug === slug && p.status === "open")
    .sort((a, b) => a.at - b.at);
}

function receiveWikiProposalEnvelope(from: string, d: Record<string, unknown>): void {
  const senderAnchor = dyncapChains.get(from)?.anchor;
  if (!senderAnchor) return;
  const touched = new Set<string>();
  if (d.kind === "wiki-propose" || d.kind === "sync-wiki-proposals") {
    const raws = d.kind === "wiki-propose" ? [d.proposal] : (Array.isArray(d.proposals) ? d.proposals as unknown[] : []);
    for (const raw of raws) {
      const p = wiki.proposalFromWire(raw);
      if (!p) continue;
      // A live proposal comes from its author; a synced one is relayed (like poll ballots).
      if (d.kind === "wiki-propose" && p.anchor !== senderAnchor) continue;
      const cur = wikiProposals.get(p.id);
      if (!cur) {
        const own = p.votes[senderAnchor];
        if (own) own.direct = true;
        wikiProposals.set(p.id, p);
        touched.add(p.slug);
        if (d.kind === "wiki-propose") addMessage("", `  📄 ${p.byLabel || peerLabel(from)} proposed their version of ${p.slug} — /wiki show ${p.slug} to approve or reject`, "system");
      } else if (wiki.mergeProposal(cur, p, senderAnchor)) touched.add(p.slug);
    }
  } else if (d.kind === "wiki-vote") {
    const p = wikiProposals.get(String(d.id ?? ""));
    const vote = d.vote === "approve" || d.vote === "reject" ? d.vote : null;
    const at = typeof d.at === "number" ? d.at : 0;
    if (!p || !vote || !at) return;
    if (wiki.castVote(p, senderAnchor, vote, at, String(d.label ?? peerLabel(from)).slice(0, 80), true)) touched.add(p.slug);
  } else if (d.kind === "wiki-proposal-status") {
    const p = wikiProposals.get(String(d.id ?? ""));
    if (!p || p.status !== "open") return;
    const canon = wikiStore.get(wiki.wikiKey("canonical", p.slug));
    if (d.status === "merged" && canon && canon.anchor === senderAnchor) p.status = "merged";
    else if (d.status === "withdrawn" && p.anchor === senderAnchor) p.status = "withdrawn";
    else return;
    p.closedAt = typeof d.at === "number" ? d.at : Date.now();
    addMessage("", `  📄 ${p.byLabel}'s version of ${p.slug} was ${p.status === "merged" ? "merged into the page" : "withdrawn"}`, "system");
    touched.add(p.slug);
  }
  if (!touched.size) return;
  saveWikiProposals();
  for (const slug of touched) { settleWikiProposals(slug); refreshWikiCards(slug); }
}

/**
 * If I own the canonical page and a proposal on it has been accepted, merge it
 * now. Only the owner can write the canonical page, so only the owner's
 * browser does this — on its own vote, or when the vote that tips it arrives.
 */
function settleWikiProposals(slug: string): void {
  const canonKey = wiki.wikiKey("canonical", slug);
  const canon = wikiStore.get(canonKey);
  if (!canon || !dyncapState || canon.anchor !== dyncapState.anchor) return;
  for (const p of openProposalsFor(slug)) {
    if (proposalTallyOf(p, true)?.state !== "accepted") continue;
    const cur = wikiStore.get(canonKey)!;
    const r = wiki.mergeProposalInto(cur.page, canonKey, p, { author: wikiAuthor() });
    const fail = wikiPut(canonKey, r.page);
    if (fail) { addMessage("", `  ✗ wiki: couldn't merge ${p.byLabel}'s version: ${fail}`, "system"); continue; }
    if (r.conflicts.length) archiveWikiDissent(slug, p, r.conflicts);
    p.status = "merged";
    p.closedAt = Date.now();
    saveWikiProposals();
    signedBroadcast({ kind: "wiki-proposal-status", id: p.id, status: "merged", at: p.closedAt });
    addMessage("", `  📄 merged ${p.byLabel}'s version into ${wiki.refOf(canonKey)}${r.conflicts.length ? ` — ${r.conflicts.length} conflicting paragraph${r.conflicts.length === 1 ? "" : "s"} kept as they were; theirs saved in ${wiki.refOf(wiki.wikiKey("dissent", slug))}` : ""}`, "system");
  }
}

/** Keep the proposed side of each conflict, with who wrote it, in `dissent/<slug>`. */
function archiveWikiDissent(slug: string, p: wiki.WikiProposal, conflicts: wiki.MergeConflict[]): void {
  const key = wiki.wikiKey("dissent", slug);
  const existing = wikiStore.get(key);
  let page = existing?.page ?? wiki.createPage(`${wikiStore.get(wiki.wikiKey("canonical", slug))?.page.title ?? slug} — dissent`, [], { author: wikiAuthor() });
  for (const c of conflicts) {
    if (!c.theirs) continue;
    const item = { ...c.theirs, id: wiki.newItemId(), dissent: { from: p.forkKey, by: p.byLabel, proposal: p.id, item: c.id } } as wiki.WikiItem;
    page = wiki.addItem(page, item, undefined, { author: wikiAuthor() });
  }
  const fail = wikiPut(key, page);
  if (fail) addMessage("", `  ⚠ wiki: couldn't record the dissent: ${fail}`, "system");
}

function proposeWikiFork(forkKey: string): string | null {
  const e = wikiStore.get(forkKey);
  const k = wiki.splitKey(forkKey);
  if (!e || !k || !dyncapState) return `no page ${wiki.refOf(forkKey)}`;
  if (wiki.scopeKind(k.scope) !== "peer" || e.anchor !== dyncapState.anchor) return "you can propose only your own fork — edit the page to make one";
  const canon = wikiStore.get(wiki.wikiKey("canonical", k.slug));
  if (!canon) return `${k.slug} has no canonical page to propose to`;
  if (canon.anchor === dyncapState.anchor) return "it's your page — edit it directly";
  if (openProposalsFor(k.slug).some((p) => p.anchor === dyncapState!.anchor && p.at === e.at)) return "this version is already proposed";
  for (const old of openProposalsFor(k.slug).filter((p) => p.anchor === dyncapState!.anchor)) withdrawWikiProposal(old, true);
  const p: wiki.WikiProposal = {
    id: wiki.proposalId(forkKey, e.at), slug: k.slug, forkKey, page: e.page,
    by: qpeer?.peerId ?? "", byLabel: myName || "", anchor: dyncapState.anchor, at: e.at, votes: {}, status: "open",
  };
  wikiProposals.set(p.id, p);
  saveWikiProposals();
  signedBroadcast({ kind: "wiki-propose", proposal: p });
  refreshWikiCards(k.slug);
  return null;
}

function voteWikiProposal(p: wiki.WikiProposal, vote: wiki.Vote): string | null {
  if (!dyncapState) return "your identity is not ready yet";
  if (p.status !== "open") return `that proposal is ${p.status}`;
  if (p.anchor === dyncapState.anchor) return "you can't vote on your own proposal — withdraw it instead";
  const at = Date.now();
  wiki.castVote(p, dyncapState.anchor, vote, at, myName || "", true);
  saveWikiProposals();
  signedBroadcast({ kind: "wiki-vote", id: p.id, vote, at, label: myName || "" });
  settleWikiProposals(p.slug);
  refreshWikiCards(p.slug);
  return null;
}

function withdrawWikiProposal(p: wiki.WikiProposal, quiet = false): string | null {
  if (!dyncapState || p.anchor !== dyncapState.anchor) return "only its author can withdraw a proposal";
  if (p.status !== "open") return `that proposal is ${p.status}`;
  p.status = "withdrawn";
  p.closedAt = Date.now();
  saveWikiProposals();
  signedBroadcast({ kind: "wiki-proposal-status", id: p.id, status: "withdrawn", at: p.closedAt });
  if (!quiet) refreshWikiCards(p.slug);
  return null;
}

/** The proposals block on a page card: one row per open proposal on this slug. */
function buildWikiProposals(slug: string, onChange: () => void): HTMLElement | null {
  const open = openProposalsFor(slug);
  const canon = wikiStore.get(wiki.wikiKey("canonical", slug));
  if (!open.length || !canon) return null;
  const box = document.createElement("div");
  box.className = "wiki-proposals";
  const head = document.createElement("div");
  head.className = "wiki-prop-head";
  const need = wiki.requiredApprovals(canon);
  head.textContent = `Proposed changes · needs ${wikiRuleText(need)}`;
  box.appendChild(head);
  for (const p of open) {
    const t = proposalTallyOf(p)!;
    const row = document.createElement("div");
    row.className = "wiki-prop";
    const label = document.createElement("span");
    label.className = "wiki-prop-label";
    label.textContent = `${p.byLabel || "someone"}'s version · ✓${t.approvals} ✗${t.rejections} · ${t.state === "dropped" ? "dropped: " : ""}${t.why}`;
    row.appendChild(label);
    const btn = (text: string, title: string, on: () => string | null): void => {
      const b = document.createElement("button");
      b.className = "wiki-btn"; b.textContent = text; b.title = title;
      b.addEventListener("click", (ev) => {
        ev.preventDefault();
        const fail = on();
        if (fail) addMessage("", `  ✗ wiki: ${fail}`, "system");
        onChange();
      });
      row.appendChild(b);
    };
    btn("view", "Open this version", () => { addWikiCard(p.forkKey); return null; });
    const mine = dyncapState?.anchor === p.anchor;
    if (mine) btn("withdraw", "Withdraw your proposal", () => withdrawWikiProposal(p));
    else if (t.state !== "dropped") {
      const my = dyncapState ? p.votes[dyncapState.anchor]?.vote : undefined;
      btn(my === "approve" ? "✓ approved" : "approve", "Approve this version", () => voteWikiProposal(p, "approve"));
      btn(my === "reject" ? "✗ rejected" : "reject", "Reject this version", () => voteWikiProposal(p, "reject"));
    }
    box.appendChild(row);
  }
  return box;
}

function addWikiCard(key: string): void {
  const line: ChatLine = { from: "", text: wiki.refOf(key), kind: "peer", wikiKey: key, at: Date.now() };
  activeRoom.chatLog.push(line);
  trimChatLog(activeRoom);
  saveChat(activeRoom);
  if (isUiActive()) { renderChatLine(line); messagesEl.scrollTop = messagesEl.scrollHeight; }
  else markUnread(activeRoom);
}

function refreshWikiCards(slug: string): void {
  if (!isUiActive()) return;
  for (const node of Array.from(document.querySelectorAll<HTMLElement>(`.wiki-card[data-wiki-slug="${CSS.escape(slug)}"]`))) {
    node.replaceWith(buildWikiCard(node.dataset.wikiKey || "", node.dataset.wikiSlug, node.dataset.wikiCard));
  }
}

/** fedWiki markup on top of the room's Markdown: `[[Page]]` links, `[url label]` links. */
function renderWikiText(text: string): string {
  let h = renderMarkdown(text);
  h = h.replace(/\[\[([^\]]+)\]\]/g, (_m, t: string) =>
    `<a href="#" class="wiki-link" data-wiki-goto="${wiki.asSlug(t.replace(/&amp;/g, "&"))}">${t}</a>`);
  h = h.replace(/\[(https?:\/\/[^\s\]"<]+) ([^\]]+)\]/g, (_m, u: string, label: string) =>
    `<a href="${u}" target="_blank" rel="noopener noreferrer">${label}</a>`);
  return h;
}

function downloadWikiJson(e: wiki.WikiEntry): void {
  const slug = wiki.splitKey(e.key)!.slug;
  const blob = new Blob([wiki.serializePage(e.page)], { type: "application/json" });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = `${slug}.json`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 10_000);
}

/**
 * A page card: the title, a Voices bar (every version of this slug in the
 * room — one click switches), the story, and per-paragraph edit/remove that
 * fork the page into your own scope when it is not yours. `key` is the voice
 * it opens on; if that voice is gone the card falls back to the slug's first.
 */
let wikiCardSeq = 0;
function buildWikiCard(key: string, slugHint?: string, cardId = String(++wikiCardSeq)): HTMLElement {
  const card = document.createElement("div");
  card.className = "wiki-card";
  // A stable id across re-renders: a write refreshes every card on its slug,
  // so the node a click handler closed over may already have been replaced.
  card.dataset.wikiCard = cardId;
  const slug = wiki.splitKey(key)?.slug ?? slugHint ?? "";
  card.dataset.wikiSlug = slug;
  const voices = wiki.voicesOf(wikiStore.values(), slug);
  const entry = wikiStore.get(key) ?? voices[0];
  if (!entry) {
    card.textContent = `📄 ${wiki.refOf(key)} is no longer in this room`;
    card.dataset.wikiKey = key;
    return card;
  }
  card.dataset.wikiKey = entry.key;
  const mine = !!dyncapState && entry.anchor === dyncapState.anchor;
  const button = (label: string, title: string, on: () => void, cls = "wiki-btn"): HTMLButtonElement => {
    const b = document.createElement("button");
    b.className = cls; b.textContent = label; b.title = title;
    b.addEventListener("click", (ev) => { ev.preventDefault(); on(); });
    return b;
  };
  const say = (t: string): void => addMessage("", t, "system");
  const reopen = (k: string): void => {
    const live = document.querySelector<HTMLElement>(`.wiki-card[data-wiki-card="${cardId}"]`) ?? card;
    live.replaceWith(buildWikiCard(k, slug, cardId));
  };
  const doEdit = (fn: (p: wiki.WikiPage) => wiki.WikiPage): void => {
    const r = wikiEdit(entry.key, fn);
    if ("error" in r) { say(`  ✗ wiki: ${r.error}`); return; }
    if (r.forked) say(`  📄 forked ${slug} into your own voice (${wiki.refOf(r.key)}) — the original is unchanged`);
    reopen(r.key);
  };

  const head = document.createElement("div");
  head.className = "wiki-title";
  head.textContent = `📄 ${entry.page.title}`;
  const ref = document.createElement("span");
  ref.className = "wiki-ref";
  ref.textContent = wiki.refOf(entry.key) + (entry.source ? ` · from ${entry.source}` : "");
  head.appendChild(ref);
  card.appendChild(head);

  if (voices.length > 1) {
    const bar = document.createElement("div");
    bar.className = "wiki-voices";
    for (const v of voices) {
      const label = wiki.voiceLabel(v) + (dyncapState && v.anchor === dyncapState.anchor && wiki.scopeKind(wiki.splitKey(v.key)!.scope) === "peer" ? " (you)" : "");
      bar.appendChild(button(label, wiki.refOf(v.key), () => reopen(v.key), v.key === entry.key ? "wiki-voice active" : "wiki-voice"));
    }
    card.appendChild(bar);
  }

  const body = document.createElement("div");
  body.className = "wiki-story";
  for (const item of entry.page.story) {
    const row = document.createElement("div");
    row.className = `wiki-item wiki-${item.type.replace(/[^a-z0-9-]/gi, "")}`;
    const text = document.createElement("div");
    text.className = "wiki-text";
    text.innerHTML = renderWikiText(wiki.itemText(item));
    row.appendChild(text);
    const tools = document.createElement("span");
    tools.className = "wiki-tools";
    if (typeof item.text === "string") {
      tools.appendChild(button("✎", mine ? "Edit" : "Edit (makes your own fork)", () => {
        void secureDialog(`Edit — ${entry.page.title}`, [{ label: mine ? "Paragraph" : "Paragraph (saved to your own fork)", type: "textarea", value: item.text }], "Save").then((v) => {
          if (v && v[0].trim() && v[0] !== item.text) doEdit((p) => wiki.editItem(p, item.id, v[0], { author: wikiAuthor() }));
        });
      }));
    }
    tools.appendChild(button("✕", mine ? "Remove" : "Remove (in your own fork)", () => doEdit((p) => wiki.removeItem(p, item.id, { author: wikiAuthor() }))));
    row.appendChild(tools);
    body.appendChild(row);
  }
  if (!entry.page.story.length) {
    const empty = document.createElement("div");
    empty.className = "wiki-empty";
    empty.textContent = "(empty page)";
    body.appendChild(empty);
  }
  card.appendChild(body);
  const props = buildWikiProposals(slug, () => reopen(entry.key));
  if (props) card.appendChild(props);

  const foot = document.createElement("div");
  foot.className = "wiki-foot";
  foot.appendChild(button("+ paragraph", mine ? "Add a paragraph" : "Add a paragraph (makes your own fork)", () => {
    void secureDialog(`Add to ${entry.page.title}`, [{ label: "Paragraph", type: "textarea" }], "Add").then((v) => {
      if (v && v[0].trim()) doEdit((p) => wiki.addItem(p, wiki.paragraph(v[0]), undefined, { author: wikiAuthor() }));
    });
  }));
  const canon = wikiStore.get(wiki.wikiKey("canonical", slug));
  if (canon && canon.key !== entry.key) {
    foot.appendChild(button("diff", "What this voice changes from the canonical page", () => {
      for (const l of wikiDiffLines(canon.key, entry.key)) say(l);
    }));
  }
  if (canon && mine && wiki.scopeKind(wiki.splitKey(entry.key)!.scope) === "peer"
      && !openProposalsFor(slug).some((p) => p.anchor === entry.anchor && p.at === entry.at)) {
    foot.appendChild(button("propose", "Propose this version for the page: the owner, or others, can approve it", () => {
      const fail = proposeWikiFork(entry.key);
      say(fail ? `  ✗ wiki: ${fail}` : `  📄 proposed your version of ${slug} — it needs ${wikiRuleText(wiki.requiredApprovals(canon))}`);
      reopen(entry.key);
    }));
  }
  foot.appendChild(button("export", "Download as fedWiki JSON", () => downloadWikiJson(entry)));
  foot.appendChild(button("copy", "Copy the fedWiki JSON", () => {
    void navigator.clipboard?.writeText(wiki.serializePage(entry.page)).then(
      () => say(`  📋 copied ${wiki.refOf(entry.key)} as fedWiki JSON`),
      () => say("  ✗ this browser refused the clipboard — use export"));
  }));
  const meta = document.createElement("span");
  meta.className = "wiki-meta";
  meta.textContent = `${entry.page.journal.length} journal · ${entry.byLabel || shortId(entry.by)}`;
  foot.appendChild(meta);
  card.appendChild(foot);

  card.addEventListener("click", (ev) => {
    const a = (ev.target as HTMLElement).closest<HTMLElement>("[data-wiki-goto]");
    if (!a) return;
    ev.preventDefault();
    const r = wiki.resolveRef(wikiStore, a.dataset.wikiGoto || "", myWikiScope() ?? undefined);
    if ("key" in r) addWikiCard(r.key);
    else say(`  · no page ${a.dataset.wikiGoto} in this room yet — /wiki new ${a.textContent}`);
  });
  return card;
}

/** What `b` changes relative to `a`, as chat lines — and, when `b` was forked from `a`, what merging it would do. */
function wikiDiffLines(aKey: string, bKey: string): string[] {
  const A = wikiStore.get(aKey), B = wikiStore.get(bKey);
  if (!A || !B) return [`  ✗ wiki: no page ${wiki.refOf(A ? bKey : aKey)}`];
  const d = wiki.diffStories(A.page.story, B.page.story);
  const out = [`📄 ${wiki.refOf(bKey)} vs ${wiki.refOf(aKey)}:`];
  if (d.same) { out.push("  identical stories"); return out; }
  const text = (p: wiki.WikiPage, id: string): string => {
    const it = p.story.find((i) => i.id === id);
    const t = it ? wiki.itemText(it) : id;
    return t.length > 70 ? t.slice(0, 67) + "…" : t;
  };
  for (const id of d.added) out.push(`  + ${text(B.page, id)}`);
  for (const id of d.removed) out.push(`  − ${text(A.page, id)}`);
  for (const id of d.edited) out.push(`  ✎ ${text(A.page, id)}  →  ${text(B.page, id)}`);
  if (d.moved.length) out.push(`  ↕ ${d.moved.length} moved`);
  // The ancestor is what B held when it was forked from A — its own journal says.
  const fi = B.page.journal.findIndex((j) => j.type === "fork" && (j.qos as Record<string, unknown> | undefined)?.from === aKey);
  if (fi !== -1) {
    const base = wiki.replayJournal(B.page.journal, fi + 1).story;
    const m = wiki.mergeStories(base, A.page.story, B.page.story);
    out.push(m.clean
      ? "  merges cleanly with the current canonical page"
      : `  ⚠ ${m.conflicts.length} conflict${m.conflicts.length === 1 ? "" : "s"} with changes made to the canonical page since the fork`);
  }
  return out;
}

async function importWikiUrl(input: string): Promise<void> {
  const say = (t: string): void => addMessage("", t, "system");
  const target = wiki.parseFedwikiUrl(input);
  if (!target) { say(`  ✗ wiki: ${input} is not a fedWiki page address (site/slug.json, or a /view/… lineup)`); return; }
  let text: string;
  try {
    const res = await fetch(target.jsonUrl, { headers: { Accept: "application/json" } });
    if (!res.ok) { say(`  ✗ wiki: ${target.jsonUrl} answered ${res.status}`); return; }
    text = await res.text();
  } catch (err) {
    say(`  ✗ wiki: couldn't fetch ${target.jsonUrl} (${String(err)}) — a site that sends no CORS header can't be read from a browser; download the JSON and use /wiki import with no address to pick the file`);
    return;
  }
  importWikiText(text, wiki.extScope(target.site), target.jsonUrl);
}

/** Import every page a fedWiki site's `system/sitemap.json` lists. */
async function importWikiSite(input: string): Promise<void> {
  const say = (t: string): void => addMessage("", t, "system");
  const url = wiki.sitemapUrl(input);
  if (!url) { say(`  ✗ wiki: ${input} is not a site or sitemap address`); return; }
  let entries: wiki.SitemapEntry[];
  try {
    const res = await fetch(url, { headers: { Accept: "application/json" } });
    if (!res.ok) { say(`  ✗ wiki: ${url} answered ${res.status}`); return; }
    const parsed = wiki.parseSitemap(await res.text());
    if (!parsed.ok) { say(`  ✗ wiki: ${parsed.error}`); return; }
    entries = parsed.entries;
  } catch (err) {
    say(`  ✗ wiki: couldn't fetch ${url} (${String(err)}) — a site that sends no CORS header can't be read from a browser; download the pages and use /wiki import with no address`);
    return;
  }

  const root = url.replace(/\/system\/sitemap\.json$/i, "/");
  const site = root.replace(/^https?:\/\//i, "").replace(/\/+$/, "");
  const scope = wiki.extScope(site);
  let ok = 0;
  const failures: string[] = [];
  say(`  · importing ${entries.length} pages from ${site} as ${scope}/…`);
  for (const [i, entry] of entries.entries()) {
    const pageUrl = new URL(`${entry.slug}.json`, root).href;
    try {
      const res = await fetch(pageUrl, { headers: { Accept: "application/json" } });
      if (!res.ok) { failures.push(`${entry.slug}: HTTP ${res.status}`); continue; }
      const parsed = wiki.parsePage(await res.text());
      if (!parsed.ok) { failures.push(`${entry.slug}: ${parsed.error}`); continue; }
      const fail = wikiPut(wiki.wikiKey(scope, entry.slug), parsed.page, pageUrl);
      if (fail) { failures.push(`${entry.slug}: ${fail}`); continue; }
      ok++;
      if (i % 5 === 0 || i === entries.length - 1) say(`  … ${i + 1}/${entries.length}`);
    } catch (err) {
      failures.push(`${entry.slug}: ${String(err)}`);
    }
  }

  const hub = entries.find((e) => e.slug === "welcome-visitors") ?? entries[0];
  const hubKey = wiki.wikiKey(scope, hub.slug);
  say(`  📄 imported ${ok}/${entries.length} pages from ${site} as ${wiki.refOf(hubKey)}${ok ? ` — start with /wiki show ${hub.slug}` : ""}`);
  if (failures.length) say(`  · ${failures.length} not imported: ${failures.slice(0, 5).join("; ")}${failures.length > 5 ? " …" : ""}`);
  if (wikiStore.has(hubKey)) addWikiCard(hubKey);
}


/** Import fedWiki JSON into `scope` (an `ext-` site scope, or by default your own). */
function importWikiText(text: string, scope?: string, source?: string): void {
  const say = (t: string): void => addMessage("", t, "system");
  const p = wiki.parsePage(text);
  if (!p.ok) { say(`  ✗ wiki: ${p.error}`); return; }
  const sc = scope ?? myWikiScope();
  if (!sc) { say("  ✗ wiki: your identity is not ready yet"); return; }
  const key = wiki.wikiKey(sc, wiki.asSlug(p.page.title) || "untitled");
  const fail = wikiPut(key, p.page, source);
  if (fail) { say(`  ✗ wiki: ${fail}`); return; }
  say(`  📄 imported "${p.page.title}" as ${wiki.refOf(key)} — ${p.page.story.length} items, ${p.page.journal.length} journal entries${wiki.journalConsistent(p.page) ? "" : " (its journal does not replay to its story — kept as it came)"}`);
  addWikiCard(key);
}

function pickWikiFile(): void {
  const input = document.createElement("input");
  input.type = "file";
  input.accept = ".json,application/json";
  input.addEventListener("change", () => {
    const f = input.files?.[0];
    if (f) void f.text().then((t) => importWikiText(t));
  });
  input.click();
}

/** `/wiki …` — returns nothing to broadcast: pages travel in their own signed envelopes. */
function handleWikiCommand(arg: string): void {
  const say = (t: string): void => addMessage("", t, "system");
  const parts = arg.trim().split(/\s+/).filter(Boolean);
  const sub = (parts[0] ?? "list").toLowerCase();
  const rest = arg.trim().slice(parts[0]?.length ?? 0).trim();
  const resolve = (ref: string): string | null => {
    const r = wiki.resolveRef(wikiStore, ref, myWikiScope() ?? undefined);
    if ("error" in r) { say(`  ✗ wiki: ${r.error}`); return null; }
    return r.key;
  };
  const nth = (key: string, n: string): string | null => {
    const page = wikiStore.get(key)!.page;
    const i = Number(n);
    if (!Number.isInteger(i) || i < 1 || i > page.story.length) { say(`  ✗ wiki: ${wiki.refOf(key)} has items 1–${page.story.length}`); return null; }
    return page.story[i - 1].id;
  };
  const done = (r: { key: string; forked: boolean } | { error: string }, what: string): void => {
    if ("error" in r) { say(`  ✗ wiki: ${r.error}`); return; }
    say(`  📄 ${what} ${wiki.refOf(r.key)}${r.forked ? " (forked into your own voice — the original is unchanged)" : ""}`);
  };
  switch (sub) {
    case "list": case "ls": {
      if (!wikiStore.size) { say("no wiki pages in this room — /wiki new <title> or /wiki import <url>"); return; }
      const slugs = [...new Set([...wikiStore.keys()].map((k) => wiki.splitKey(k)!.slug))].sort();
      say(`wiki pages (${slugs.length}):`);
      for (const slug of slugs) {
        const vs = wiki.voicesOf(wikiStore.values(), slug);
        say(`  ${vs[0].page.title} — ${vs.map((v) => wiki.voiceLabel(v)).join(" · ")}   /wiki show ${slug}`);
      }
      return;
    }
    case "new": case "create": {
      const [title, ...paras] = rest.split("|").map((s) => s.trim());
      if (!title) { say("usage: /wiki new <title> [| first paragraph | second …]"); return; }
      const slug = wiki.asSlug(title);
      if (!slug) { say("  ✗ wiki: that title has no letters or digits to make a page name from"); return; }
      const key = wiki.wikiKey("canonical", slug);
      if (wikiStore.has(key)) { say(`  ✗ wiki: ${wiki.refOf(key)} already exists — open it with /wiki show ${slug}, and edit to add your voice`); return; }
      const fail = wikiPut(key, wiki.createPage(title, paras.filter(Boolean), { author: wikiAuthor() }));
      if (fail) { say(`  ✗ wiki: ${fail}`); return; }
      addWikiCard(key);
      return;
    }
    case "show": case "open": {
      if (!rest) { say("usage: /wiki show <page>"); return; }
      const key = resolve(rest);
      if (key) addWikiCard(key);
      return;
    }
    case "voices": {
      const r = wiki.parseWikiRef(rest);
      const vs = r ? wiki.voicesOf(wikiStore.values(), r.slug) : [];
      if (!vs.length) { say(`  ✗ wiki: no page ${rest}`); return; }
      say(`voices on ${r!.slug}:`);
      for (const v of vs) say(`  ${wiki.voiceLabel(v)} — ${wiki.refOf(v.key)} · ${v.page.story.length} items · ${new Date(v.at).toLocaleString()}`);
      return;
    }
    case "add": {
      const [ref, ...words] = rest.split(/\s+/);
      const key = ref ? resolve(ref) : null;
      if (!key) { if (!ref) say("usage: /wiki add <page> <text>"); return; }
      if (!words.length) { say("usage: /wiki add <page> <text>"); return; }
      done(wikiEdit(key, (p) => wiki.addItem(p, wiki.paragraph(words.join(" ")), undefined, { author: wikiAuthor() })), "added to");
      return;
    }
    case "edit": {
      const [ref, n, ...words] = rest.split(/\s+/);
      const key = ref ? resolve(ref) : null;
      if (!key || !n || !words.length) { if (!ref || !n || !words.length) say("usage: /wiki edit <page> <item #> <new text>"); return; }
      const id = nth(key, n);
      if (id) done(wikiEdit(key, (p) => wiki.editItem(p, id, words.join(" "), { author: wikiAuthor() })), "edited");
      return;
    }
    case "remove": case "rm": {
      const [ref, n] = rest.split(/\s+/);
      const key = ref ? resolve(ref) : null;
      if (!key || !n) { if (!ref || !n) say("usage: /wiki remove <page> <item #>"); return; }
      const id = nth(key, n);
      if (id) done(wikiEdit(key, (p) => wiki.removeItem(p, id, { author: wikiAuthor() })), "removed from");
      return;
    }
    case "move": case "mv": {
      const [ref, n, to] = rest.split(/\s+/);
      const key = ref ? resolve(ref) : null;
      if (!key || !n || !to) { if (!ref || !n || !to) say("usage: /wiki move <page> <item #> <to #>"); return; }
      const id = nth(key, n);
      if (id) done(wikiEdit(key, (p) => wiki.moveItem(p, id, Number(to) - 1, { author: wikiAuthor() })), "reordered");
      return;
    }
    case "fork": {
      const key = rest ? resolve(rest) : null;
      if (!key) { if (!rest) say("usage: /wiki fork <page>"); return; }
      const t = wikiEditTarget(key);
      if ("error" in t) { say(`  ✗ wiki: ${t.error}`); return; }
      if (!t.forked) { say(`  · ${wiki.refOf(t.key)} is already yours`); addWikiCard(t.key); return; }
      const fail = wikiPut(t.key, t.page);
      if (fail) { say(`  ✗ wiki: ${fail}`); return; }
      addWikiCard(t.key);
      return;
    }
    case "diff": {
      const [x, y] = rest.split(/\s+/);
      if (!x) { say("usage: /wiki diff <page> [other]  (one page: compared with its canonical version)"); return; }
      const bKey = resolve(x);
      if (!bKey) return;
      const aKey = y ? resolve(y) : wiki.wikiKey("canonical", wiki.splitKey(bKey)!.slug);
      if (!aKey) return;
      if (aKey === bKey) { say("  · that is the same page — name a fork, e.g. /wiki diff mine/<slug>"); return; }
      for (const l of wikiDiffLines(aKey, bKey)) say(l);
      return;
    }
    case "propose": {
      const key = resolve(rest ? (rest.includes("/") ? rest : `mine/${rest}`) : "");
      if (!key) { if (!rest) say("usage: /wiki propose <page>  (proposes your own fork of it)"); return; }
      const fail = proposeWikiFork(key);
      say(fail ? `  ✗ wiki: ${fail}` : `  📄 proposed ${wiki.refOf(key)} — it needs ${wikiRuleText(wiki.requiredApprovals(wikiStore.get(wiki.wikiKey("canonical", wiki.splitKey(key)!.slug))))}`);
      return;
    }
    case "proposals": {
      const slug = rest ? wiki.parseWikiRef(rest)?.slug : undefined;
      const ps = [...wikiProposals.values()].filter((p) => !slug || p.slug === slug).sort((a, b) => b.at - a.at);
      if (!ps.length) { say(slug ? `no proposals on ${slug}` : "no wiki proposals in this room"); return; }
      for (const p of ps.slice(0, 30)) {
        const t = proposalTallyOf(p);
        say(`  ${p.slug} — ${p.byLabel || "someone"}'s version · ✓${t?.approvals ?? 0} ✗${t?.rejections ?? 0} · ${t?.state ?? p.status}${t && t.state === "open" ? ` (${t.why})` : ""}`);
      }
      return;
    }
    case "approve": case "reject": case "withdraw": {
      const r = wiki.parseWikiRef(rest);
      if (!r) { say(`usage: /wiki ${sub} <page> [<name>]  — the proposal on that page (by <name> when there are several)`); return; }
      const ps = openProposalsFor(r.slug).filter((p) => !r.scope || p.forkKey.startsWith(r.scope) || wiki.asSlug(p.byLabel) === wiki.asSlug(r.scope));
      const mineOnly = sub === "withdraw" ? ps.filter((p) => p.anchor === dyncapState?.anchor) : ps.filter((p) => p.anchor !== dyncapState?.anchor);
      if (!mineOnly.length) { say(`  ✗ wiki: no open proposal on ${r.slug}${sub === "withdraw" ? " of yours" : ""}`); return; }
      if (mineOnly.length > 1) { say(`  ✗ wiki: ${mineOnly.length} proposals on ${r.slug} — name one: ${mineOnly.map((p) => `/wiki ${sub} ${p.forkKey}`).join(" · ")}`); return; }
      const p = mineOnly[0];
      const fail = sub === "withdraw" ? withdrawWikiProposal(p) : voteWikiProposal(p, sub);
      say(fail ? `  ✗ wiki: ${fail}` : `  📄 ${sub === "withdraw" ? "withdrew" : sub === "approve" ? "approved" : "rejected"} ${p.byLabel ? `${p.byLabel}'s` : "the proposed"} version of ${p.slug} — ${proposalTallyOf(p)?.why ?? p.status}`);
      return;
    }
    case "rule": case "approvals": {
      const [ref, n] = rest.split(/\s+/);
      const slug = ref ? wiki.parseWikiRef(ref)?.slug : undefined;
      const canonKey = slug ? wiki.wikiKey("canonical", slug) : "";
      const canon = canonKey ? wikiStore.get(canonKey) : undefined;
      if (!canon) { say("usage: /wiki rule <page> [approvals]  — how many approvals (yours included) a proposed change needs"); return; }
      if (!n) { say(`${slug}: a proposed change needs ${wikiRuleText(wiki.requiredApprovals(canon))}; the owner rejecting it, or ${wiki.DROP_MARGIN} more rejections than approvals, drops it`); return; }
      const k = Number(n);
      if (!Number.isInteger(k) || k < 1 || k > wiki.MAX_APPROVALS) { say(`  ✗ wiki: approvals is a whole number 1–${wiki.MAX_APPROVALS}`); return; }
      if (!dyncapState || canon.anchor !== dyncapState.anchor) { say("  ✗ wiki: only the page's owner sets its rule"); return; }
      const fail = wikiPut(canonKey, canon.page, undefined, k);
      if (fail) { say(`  ✗ wiki: ${fail}`); return; }
      say(`  📄 ${slug}: proposed changes now need ${k === 1 ? "only your approval" : `your approval and ${k} approvals in all`}, or ${wiki.othersRequired(k)} approvals from others`);
      settleWikiProposals(slug!);
      return;
    }
    case "import-site": {
      if (!rest) { say("usage: /wiki import-site <site-or-sitemap-url>  — import every page the site's system/sitemap.json lists"); return; }
      void importWikiSite(rest);
      return;
    }
    case "import": {
      if (!rest) { pickWikiFile(); return; }
      if (rest.startsWith("{")) importWikiText(rest);
      else void importWikiUrl(rest);
      return;
    }
    case "export": {
      const [ref, how] = rest.split(/\s+/);
      const key = ref ? resolve(ref) : null;
      if (!key) { if (!ref) say("usage: /wiki export <page> [copy]"); return; }
      const e = wikiStore.get(key)!;
      if (how === "copy") {
        void navigator.clipboard?.writeText(wiki.serializePage(e.page)).then(
          () => say(`  📋 copied ${wiki.refOf(key)} as fedWiki JSON`),
          () => say("  ✗ this browser refused the clipboard — /wiki export without copy downloads it"));
      } else {
        downloadWikiJson(e);
        say(`  📄 downloading ${wiki.splitKey(key)!.slug}.json — drop it on any fedWiki page to fork it there`);
      }
      return;
    }
    default:
      say(`unknown /wiki subcommand '${sub}' — /help wiki`);
  }
}

function addPollCard(poll: Poll): void {
  const line: ChatLine = { from: poll.creator, text: poll.question, kind: "peer", pollId: poll.id };
  activeRoom.chatLog.push(line);
  trimChatLog(activeRoom);
  saveChat(activeRoom);
  if (isUiActive()) {
    renderChatLine(line);
    messagesEl.scrollTop = messagesEl.scrollHeight;
  } else {
    markUnread(activeRoom);
  }
}

function renderPolls(): void {
  if (!isUiActive()) return;
  pollCountEl.textContent = String(pollStore.size);
  pollListEl.innerHTML = "";
  for (const row of projectPollSidebar(pollStore.values(), myPeerId())) {
    const li = document.createElement("li");
    li.className = "row-item list-row";
    const label = document.createElement("span");
    label.textContent = row.label;
    label.style.cursor = "pointer";
    label.style.flex = "1";
    label.addEventListener("click", () => { msgInput.value = `/poll vote ${row.id} `; msgInput.focus(); });
    li.title = row.title;
    li.appendChild(label);
    appendRemoveBtn(li, row.removeTitle, () => {
      const poll = pollStore.get(row.id);
      if (poll) forgetPoll(poll);
    });
    pollListEl.appendChild(li);
  }
}

// ---------------------------------------------------------------------------
// Governance — liquid-democracy groups (gov.ts)
// ---------------------------------------------------------------------------

const macroListEl  = document.getElementById("macro-list");
const macroCountEl = document.getElementById("macro-count");
const govListEl  = document.getElementById("gov-list");
const govCountEl = document.getElementById("gov-count");
const govCards = new Map<string, HTMLElement>();   // groupId -> live card node
const issueCards = new Map<string, HTMLElement>(); // "groupId::issueId" -> live card node
const issueCardKey = (groupId: string, issueId: string): string => `${groupId}::${issueId}`;

function govLabel(): string { return myName || shortId(myPeerId()); }

function findGroup(arg: string): Group | null {
  if (!arg) return null;
  if (groupStore.has(arg)) return groupStore.get(arg)!;
  const low = arg.trim().toLowerCase();
  let pfx: Group | null = null;
  for (const g of groupStore.values()) {
    if (g.name.toLowerCase() === low) return g;
    if (!pfx && g.name.toLowerCase().startsWith(low)) pfx = g;
  }
  return pfx;
}

// Delegation-resolved effective weights for a group's issue poll (members only).
// Uses the per-issue delegation map (topic overrides global) for `issue`.
function groupPoll(poll: Poll): { group: Group; issue: Issue } | undefined {
  for (const group of groupStore.values()) {
    const issue = group.issues.find(i => i.pollId === poll.id);
    if (issue) return { group, issue };
  }
}

function currentGroupWeights(poll: Poll): Record<string, number> | undefined {
  const linked = groupPoll(poll);
  return linked ? govWeights(linked.group, linked.issue, poll) : undefined;
}

function syncedGroupWeights(value: unknown): Record<string, number> | undefined {
  if (!value || typeof value !== "object" || Array.isArray(value)) return undefined;
  return Object.fromEntries(Object.entries(value).filter(([, weight]) =>
    typeof weight === "number" && Number.isFinite(weight) && weight >= 0));
}

function govResolution(g: Group, issue: Issue, poll: Poll) {
  const { direct, own, deleg } = govDirect(g, issue, poll);
  return resolveWithLinked(Object.keys(g.members), deleg, direct, trustWeightsFor(g), own);
}
/** How this group poll's votes are counted right now (frozen into the record on close). */
function currentCountedBy(poll: Poll): CountedBy | undefined {
  const linked = groupPoll(poll);
  if (!linked) return undefined;
  const res = govResolution(linked.group, linked.issue, poll);
  if (Object.entries(res.weightByVoter).some(([v, w]) => v.startsWith("group:") && w > 0)) return "delegated";
  return countedByFor(linked.group, res);
}
/** The linked ballots a closure freezes: only those that carry someone's vote. */
function closingLinkedBallots(poll: Poll, weights: Record<string, number> | undefined): Record<string, string[]> {
  const linked = groupPoll(poll);
  if (!linked || !weights) return {};
  return Object.fromEntries(Object.entries(govLinked(linked.group, linked.issue, poll)).filter(([v]) => (weights[v] ?? 0) > 0));
}
/**
 * How a record shows the way its votes were counted: a letter, its plain word,
 * and what it means. One letter each (Jim: plain words, no two sharing a
 * letter). The wire keeps the stable ids; only this table changes the wording.
 */
const COUNTED_BY_LABEL: Record<CountedBy, { letter: string; word: string; means: string }> = {
  democratic: { letter: "E", word: "Equal", means: "one member, one vote" },
  trust: { letter: "T", word: "Trust", means: "weighted by trust ratings" },
  assigned: { letter: "A", word: "Assigned", means: "some votes assigned to another member" },
  // A linked ballot from a connected group carried some members' votes (#484 step 10).
  delegated: { letter: "D", word: "Delegated", means: "some votes delegated outside the group" },
};
function countedByText(c: CountedBy): string {
  const l = COUNTED_BY_LABEL[c];
  return `[${l.letter}] ${l.word}: ${l.means}`;
}
/** Linked ballots for a group's question (#484 step 10): one per connected group that answered it. */
function govLinked(g: Group, issue: Issue, poll: Poll): Record<string, string[]> {
  return linkedBallots(g, issue, poll.options, (id) => groupStore.get(id));
}
function govDirect(g: Group, issue: Issue, poll: Poll): { direct: Set<string>; own: Record<string, number>; deleg: Record<string, string> } {
  const members = Object.keys(g.members);
  const linked = Object.keys(govLinked(g, issue, poll));
  const direct = new Set([...members.filter(p =>
    (poll.ballots[p]?.length ?? 0) > 0 && g.members[p].admission === poll.ballotAdmissions?.[p]), ...linked]);
  // Each linked ballot's own weight: the answering group counted once, like a member (#484 step 10).
  const own = Object.fromEntries(linked.map((v) => [v, linkedOwnWeight(g, groupStore.get(v.slice("group:".length)))]));
  return { direct, own, deleg: delegationMapWithOutside(g, issue.id, Date.now()) };
}
function govWeights(g: Group, issue: Issue, poll: Poll, acceptedDirect?: Set<string>): Record<string, number> {
  const members = Object.keys(g.members);
  // Trust-weighted liquid democracy: a member carries 1 + the affirmative trust
  // others place in them (flat 1 each when no ratings exist → plain one-vote).
  const trust = trustWeightsFor(g);
  // A root-mean-square rating squares each member's trust weight (#484, 25 Dec):
  // a crowd of low-trust raters counts for little, a zero-trust rater still
  // counts 1, and votes assigned to someone still add one member at a time.
  // An equal group is unchanged (1² = 1), so it gets the plain RMS.
  const base = issue.subject && issue.ratingMethod === "rms" && trust
    ? Object.fromEntries(Object.entries(trust).map(([m, w]) => [m, w * w])) : trust;
  // Charter ratification supplies its validated current-member ballot set.
  // Keep this electorate local; ordinary group votes may include linked ballots.
  if (acceptedDirect !== undefined)
    return resolveWeights(members, delegationMapFor(g, issue.id), acceptedDirect, base).weightByVoter;
  const { direct, own, deleg } = govDirect(g, issue, poll);
  const sq = base !== trust;
  return resolveWithLinked(members, deleg, direct, base, sq ? Object.fromEntries(Object.entries(own).map(([v, w]) => [v, w * w])) : own).weightByVoter;
}

function createGroup(name: string): Group {
  const me = myPeerId();
  const g = createSignedGroup(activeRoom.roomId, dyncapState!.seed, me, govLabel().slice(0, 128), name);
  g.members[me].anchor = dyncapState!.anchor;
  g.voteWeights = { rule: "equal", at: 0 };       // one member, one vote until the group decides (#484)
  groupStore.set(g.id, g); saveGroups(); renderGroups();
  signedBroadcast({ kind: "group-open", id: g.id, name: g.name, creatorLabel: g.creatorLabel,
    createdAt: g.createdAt, root: g.membership!.root, voteWeights: g.voteWeights });
  return g;
}

/**
 * Why a permission was refused, in the one case that is almost never the
 * obvious one: your identity moved.
 *
 * A peerId is per-tab and can change — a new lease, cleared storage, a /login
 * in another browser. The anchor is durable and a member record carries it, so
 * a moved identity is normally re-attached. A record written before anchors
 * were stamped has none, and then the only symptom is a flat refusal on a group
 * you created. Say enough to recognise that, without printing a wall.
 */
function whoIsAdmin(g: Group, meId: string, meAnchor: string | undefined,
                    say: (t: string) => void): void {
  const admins = Object.values(g.members).filter((m) => m.role === "admin" || m.peerId === g.creator);
  say(`  admins of “${g.name}”: ${admins.map((m) => `${m.label} (${m.peerId.slice(0, 8)}…)`).join(", ") || "none recorded"}`);
  say(`  you are ${meId.slice(0, 8)}…${meAnchor ? ` · anchor ${meAnchor.slice(0, 8)}…` : " · no dyncap anchor"}`);
  const anchorless = admins.filter((m) => !m.anchor);
  if (anchorless.length && !admins.some((m) => m.peerId === meId)) {
    say("  those admin records carry no durable anchor, so an identity that moved cannot be");
    say("  matched back to them. If that group was yours: /gov claim — it only works while you");
    say("  are the sole member, which is the one case where it cannot take anything from anyone.");
  }
}

function announceGroupIdentity(ctx: RoomContext, to?: string): void {
  if (!dyncapState || !ctx.qpeer) return;
  const who = ctx.qpeer.peerId;
  const signer = membershipSigner(ctx.roomId, dyncapState.seed);
  ctx.groupPeerKeys.set(who, signer.author);
  for (const group of ctx.groupStore.values()) {
    const slot = Object.values(group.members).find(member => member.roomKey === signer.author);
    if (slot && slot.peerId !== who && !group.members[who]) {
      rekeyMember(group, slot.peerId, who);
      refreshMembership(group);
    } else if (bindMembershipPeer(group, who, signer.author)) refreshMembership(group);
  }
  const message = { kind: "gov-identity", record: signer.sign({ kind: "peer", peer: who }) };
  if (to) ctx.qpeer.send(to, message);
  else ctx.qpeer.broadcast(message);
}

function refreshMembership(g: Group): void {
  saveGroups(); renderGroups(); refreshGroupCard(g);
  for (const issue of g.issues) refreshIssueCard(g, issue);
}

function handleGroupMembership(g: Group, args: string[], say: (s: string) => void): void {
  if (!dyncapState) { say("Wait for your room identity to load."); return; }
  const ctx = activeRoom;
  const me = myPeerId();
  const signer = membershipSigner(ctx.roomId, dyncapState.seed);
  const oldSeat = memberKeyFor(g, me, dyncapState.anchor);
  if (oldSeat) bindMembershipPeer(g, oldSeat, signer.author);
  const state = nextMembershipAction(g, signer.author);
  const common = { group: g.id, seq: state.seq };
  const apply = (event: MembershipEvent, result: string) => {
    const record = signer.sign(event);
    if (!mergeMembership(g, ctx.roomId, [record])) { say("This membership action is no longer available."); return; }
    if (!g.membership?.records.some(r => r.signature === record.signature)) {
      refreshMembership(g);
      say("Membership evidence retained, but this action has not been admitted."); return;
    }
    if (event.op === "accept") {
      const current = Object.values(g.members).find(m => m.roomKey === signer.author);
      if (current && !g.members[me]) rekeyMember(g, current.peerId, me);
      if (g.members[me]) g.members[me].anchor = dyncapState?.anchor;
    }
    ctx.qpeer?.broadcast({ kind: "group-membership", groupId: g.id,
      ...(g.membership?.root ? { root: g.membership.root } : {}), records: [record] });
    refreshMembership(g);
    say(result);
  };
  const op = (args[0] ?? "list").toLowerCase();
  if (op === "invite" || op === "add" || op === "remove") {
    if (!isAdmin(g, me, dyncapState.anchor)) { say("Only a current admin can manage invitations or remove a member."); return; }
    const target = args[1] && (g.members[args[1]] ? args[1] : findPeerByName(args[1]));
    const key = target ? ctx.groupPeerKeys.get(target) ?? g.members[target]?.roomKey : undefined;
    if (!target || !key || target === me) { say("Choose another peer whose room identity has connected."); return; }
    if (op === "remove") {
      if (target === g.creator) { say("The group creator can leave under their own signature."); return; }
      apply({ ...common, op, target: key }, "Removed " + peerLabel(target) + ".");
    } else {
      const role: Role = args[2]?.toLowerCase() === "admin" ? "admin" : "member";
      apply({ ...common, op: "invite", target: key, peer: target, label: peerLabel(target).slice(0, 128),
        role, after: state.departed(key) }, "Invited " + peerLabel(target) + " as " + role + ". They choose whether to join.");
    }
    return;
  }
  if (op === "accept" || op === "decline") {
    const token = args[1];
    const offers = token ? state.pending.filter(offer => offer.signature.startsWith(token.toLowerCase())) : state.pending;
    if (offers.length !== 1) { say("Use /gov member list and choose a pending invitation by its displayed ID."); return; }
    apply({ ...common, op, invite: offers[0].signature },
      op === "accept" ? "Joined as " + offers[0].data.role + "." : "Declined the invitation.");
    if (op === "accept") announceGroupIdentity(ctx);
    return;
  }
  if (op === "succeed") {
    const policy = state.succession;
    if (!policy || !oldSeat || g.members[oldSeat]?.roomKey !== signer.author) {
      say("Succession requires an admin-free group with at least two signed active seats."); return;
    }
    const target = args[1] && (g.members[args[1]] ? args[1] : findPeerByName(args[1]));
    const key = target ? g.members[target]?.roomKey : undefined;
    if (!key) { say("Choose an active signed member (the nominee must also vote)."); return; }
    apply({...common,op:"succeed",target:key,snapshot:policy.snapshot},
      "Recorded succession vote. Promotion requires " + policy.threshold + " distinct active members, including the nominee.");
    return;
  }
  if (op === "leave" || op === "exit") {
    if (!oldSeat || g.members[oldSeat]?.roomKey !== signer.author) { say("You have no active seat in this group."); return; }
    const lastAdmin = isAdmin(g, me, dyncapState.anchor) && !Object.values(g.members)
      .some(m => m.roomKey !== signer.author && isAdmin(g, m.peerId));
    apply({ ...common, op: "exit" }, lastAdmin
      ? "Left the group and withdrew its live delegations. Admissions are paused; active signed members can vote with /gov member succeed <peer>."
      : "Left the group and withdrew its live delegations.");
    return;
  }
  for (const m of Object.values(g.members)) say((m.role === "admin" ? "Admin: " : "Member: ") + m.label);
  for (const offer of state.pending) say("Invitation " + offer.signature.slice(0, 12) + " as " + offer.data.role);
  say("/gov member invite <peer> [admin] | accept [invitation] | decline [invitation] | leave | succeed <peer>");
}
// Set/clear your delegate. With `issueId`, it's a per-issue delegate that
// overrides your global one for that issue only; without, it's the global one.
function govSetDelegate(g: Group, delegate: string | null, issueId?: string): void {
  const me = myPeerId();
  const fromAdmission = g.members[me]?.admission;
  const toAdmission = delegate ? g.members[delegate]?.admission : undefined;
  const entry = delegate ? { delegate, at: Date.now(), fromAdmission, toAdmission } : null;
  if (issueId) {
    g.topicDelegations ??= {};
    const m = (g.topicDelegations[issueId] ??= {});
    if (!entry) delete m[me]; else m[me] = entry;
    if (Object.keys(m).length === 0) delete g.topicDelegations[issueId];
  } else {
    if (!entry) delete g.delegations[me];
    else g.delegations[me] = entry;
  }
  saveGroups(); renderGroups(); refreshGroupCard(g);
  signedBroadcast({ kind: "gov-delegate", groupId: g.id, delegator: me, delegate,
    ...(fromAdmission ? { fromAdmission } : {}), ...(toAdmission ? { toAdmission } : {}), ...(issueId ? { issueId } : {}) });
}
// Set/clear your affirmative-trust rating for another member (the RGOV liquid-
// trust extension). rating 0 clears. Self-signed — you set only your own row.
/** What a /gov trust level is (#484 step 2): a computation, not the group's view. */
const GOV_LEVELS_ARE = "worked out from the admins' ratings, not decided by the group";
const OPENNESS_WORDS: Record<Openness, [string, string]> = {
  open: ["each answer as it comes in", "the whole record"],
  partly: ["the question and how many have answered", "the result and the count"],
  closed: ["nothing", "nothing, until released"],
};
/** "while deciding: …; once decided: …" */
function opennessText(o: GroupOpenness): string {
  return `while deciding, ${OPENNESS_WORDS[o.whileDeciding][0]}; once decided, ${OPENNESS_WORDS[o.onceDecided][1]}`;
}
/** An issue by id, title, or a part of its title (the newest that matches). */
function looseIssue(g: Group, text: string): Issue | undefined {
  const t = text.trim().toLowerCase();
  return t ? findIssue(g, text) ?? findIssue(g, issueId(text)) ?? [...g.issues].reverse().find((i) => i.title.toLowerCase().includes(t)) : undefined;
}
/**
 * /gov delegate <connected group> [on <issue>] [for <days>] — your vote goes to
 * that group's own decision (#484 step 10), until the end date or until you
 * take it back with /gov undelegate. Voting here yourself always overrides it.
 */
function govDelegateOut(g: Group, other: Group, args: string[], sys: (t: string) => void): void {
  const me = myPeerId();
  if (!isMember(g, me, dyncapState?.anchor)) { sys("only members can delegate"); return; }
  if (!outsideOn(g)) { sys(`${g.name} doesn't count votes delegated outside — an admin can turn it on with /gov outside on`); return; }
  if (!connected(g, other)) { sys(`${g.name} isn't connected to ${other.name} — both groups' admins run /gov connect`); return; }
  const text = args.join(" ");
  const forM = /\bfor\s+(\d+)\s*(?:days?|d)?\s*$/i.exec(text);
  const days = forM ? Number(forM[1]) : undefined;
  if (days !== undefined && (days < 1 || days > 366)) { sys("for <days> is 1 to 366"); return; }
  const onM = /^on\s+(.+?)$/i.exec((forM ? text.slice(0, forM.index) : text).trim());
  let iss: Issue | undefined;
  if (onM) { iss = looseIssue(g, onM[1].trim()); if (!iss) { sys(`no issue matching “${onM[1].trim()}”`); return; } }
  if (iss?.membersOnly) { sys(`“${iss.title}” is kept for members — no vote delegated outside counts on it`); return; }
  const at = Date.now();
  const d = { group: other.id, groupName: other.name.slice(0, 128), at, ...(days ? { until: at + days * 86_400_000 } : {}),
    ...(g.members[me]?.admission ? { fromAdmission: g.members[me].admission } : {}) };
  const scope = iss?.id ?? "*";
  mergeOutsideDelegation(g, me, scope, d, at);
  saveGroups(); renderGroups(); refreshGroupCard(g);
  signedBroadcast({ kind: "gov-delegate-out", groupId: g.id, scope, delegation: d, at });
  sys(`your vote${iss ? ` on “${iss.title}”` : " in " + g.name} goes to ${other.name}'s decision${days ? ` for ${days} day${days === 1 ? "" : "s"}` : ""}. Vote here yourself to override it; /gov undelegate${iss ? ` on ${iss.title}` : ""} takes it back.`);
}
/** "connected with A, B · offered to C · C offers to connect" */
function connectionsText(g: Group): string {
  const conn: string[] = [], offered: string[] = [], asking: string[] = [];
  for (const [id, l] of Object.entries(g.links ?? {})) {
    const o = groupStore.get(id);
    if (!l.on) continue;
    if (o && connected(g, o)) conn.push(o.name); else offered.push(l.name);
  }
  for (const o of groupStore.values()) if (o.id !== g.id && o.links?.[g.id]?.on && !g.links?.[o.id]?.on) asking.push(o.name);
  return [conn.length ? `connected with ${conn.join(", ")}` : "", offered.length ? `offered to ${offered.join(", ")}` : "",
    asking.length ? `${asking.join(", ")} offer${asking.length === 1 ? "s" : ""} to connect (/gov connect <name>)` : ""].filter(Boolean).join(" · ");
}
/**
 * A received decision, with what it would weigh here (#484, Jim: a group is
 * rated like anyone, by people outside it). Your view of the sending group —
 * which leaves out its own members' ratings — gives its level L; where this
 * group counts by trust that decision would weigh 1 + L, otherwise 1. Shown,
 * not counted: a released decision is information, not a ballot (step 10).
 */
function releaseLine(g: Group, r: Release): string {
  if (r.forIssue) {
    const iss = g.issues.find((i) => i.id === r.forIssue);
    const why = linkRefusal(g, iss, r, groupStore.get(r.from));
    const src = groupStore.get(r.from);
    const own = linkedOwnWeight(g, src);
    const lvl = src ? groupLevelIn(g, src) : 0;
    return `${r.fromName} answered “${iss?.title ?? r.title}”: ${r.winners.join(", ") || "no winner"} · ${why
      ? `not counted: ${why}`
      : `one ballot here, weighing ${voteWeightRule(g).rule === "trust" ? `1 + ${lvl} = ${own} (its level here, from members outside it)` : "1 (this group counts equally)"} plus the votes members delegated to it`}`;
  }
  const level = myView().get(subjectKey({ kind: "group", id: r.from }))?.level ?? 0;
  const weigh = voteWeightRule(g).rule === "trust" ? `would weigh 1 + ${level} = ${1 + level} here (by trust; your view of ${r.fromName})` : "would weigh 1 here (one member, one vote)";
  return `${r.fromName}: “${r.title}” — ${r.winners.join(", ") || "no winner"} · ${r.count} vote${r.count === 1 ? "" : "s"}${r.record ? " · whole record" : ""} · ${weigh}`;
}
/** What the setting does and doesn't do — said wherever it is set or shown. */
const OPENNESS_LIMIT = "Members always see everything. This decides what non-members are shown and what goes on a public chain; every browser in this room still receives the votes, so for votes nobody else can read use sealed ballots.";
/** How much of a group poll this viewer is shown (#484 step 8). */
function pollShownHere(poll: Poll): Shown {
  const linked = groupPoll(poll);
  if (!linked) return "all";
  return shownTo(linked.issue.openness, poll.status === "closed", isMember(linked.group, myPeerId(), dyncapState?.anchor));
}
function voteRuleText(rule: VoteWeightRule): string {
  return rule === "trust" ? "by trust (1 + trust level)" : "one member, one vote";
}
/** One line for the card and /gov status: the rule, and whether the group chose it. */
function voteRuleSummary(g: Group): string {
  const { rule, decided } = voteWeightRule(g);
  if (decided) return `${voteRuleText(rule)} (the group's rule)`;
  return rule === "trust"
    ? `${voteRuleText(rule)} — an older rule this group never confirmed`
    : `${voteRuleText(rule)} (the default; ratings don't change it)`;
}
// Record how the group's votes count. Admin-only, carried on group-meta and
// sync-gov; latest `at` wins.
function govSetVoteWeights(g: Group, rule: VoteWeightRule, byIssue?: string): void {
  g.voteWeights = { rule, at: Date.now(), ...(byIssue ? { byIssue } : {}) };
  saveGroups(); renderGroups(); refreshGroupCard(g);
  signedBroadcast({ kind: "group-meta", groupId: g.id, voteWeights: g.voteWeights });
}
// Who may change how votes count (#484). An admin may hand it to the group's
// vote; only a closed group vote hands it back.
function govSetRuleChange(g: Group, mode: RuleChangeMode, byIssue?: string): void {
  g.ruleChange = { mode, at: Date.now(), ...(byIssue ? { byIssue } : {}) };
  saveGroups(); renderGroups(); refreshGroupCard(g);
  signedBroadcast({ kind: "group-meta", groupId: g.id, ruleChange: g.ruleChange });
}
/** How handing over a task or decision starts in this group. */
function govSetDelegating(g: Group, mode: DelegationMode, byIssue?: string, wait = DAY): void {
  g.delegating = { mode, at: Date.now(), ...(mode === "wait" ? { wait } : {}), ...(byIssue ? { byIssue } : {}) };
  saveGroups(); renderGroups(); refreshGroupCard(g);
  signedBroadcast({ kind: "group-meta", groupId: g.id, delegating: g.delegating });
}
function delegatingText(g: Group): string {
  const { mode, wait } = delegatingStart(g);
  return { go: "handing over a task or decision starts at once", second: "one other member agrees before a task or decision is handed over",
    wait: `one other member agrees, then ${waitText(wait ?? DAY)} without an objection, before a task or decision is handed over`,
    vote: "the group votes before a task or decision is handed over" }[mode];
}
function ruleChangeText(mode: RuleChangeMode): string {
  return mode === "vote" ? "only a group vote changes how votes count" : "an admin records how votes count, or a group vote decides it";
}
/** Open a group vote on one of the group's rules, with the fixed options every peer reads the same way. */
function govOpenRuleVote(g: Group, kind: RuleIssueKind): Issue {
  const open = g.issues.find((i) => i.rule === kind && i.pollId && pollStore.get(i.pollId)?.status === "open");
  if (open) { addIssueCard(g, open); return open; }
  const when = new Date().toISOString().slice(0, 16).replace("T", " ");
  const issue = govNewIssue(g, `${RULE_ISSUES[kind].title} (${when})`, kind);
  govOpenVote(g, issue, "approval", Object.values(RULE_ISSUES[kind].options));
  showGroupCard(g);
  return issue;
}
/** Ask the group to rate something: one open question per subject at a time. */
function govOpenRating(g: Group, s: RatedSubject, method: RatingMethod = "rms", hideUntilVoted = false): Issue {
  const open = g.issues.find((i) => i.subject && i.subject.kind === s.kind && i.subject.id === s.id &&
    i.pollId && pollStore.get(i.pollId)?.status === "open");
  if (open) { addIssueCard(g, open); return open; }
  const when = new Date().toISOString().slice(0, 16).replace("T", " ");
  const issue = govNewIssue(g, `How would we rate ${s.label}? (${when})`, undefined, { kind: s.kind, id: s.id, label: s.label }, method);
  govOpenVote(g, issue, "approval", [...RATING_OPTIONS], hideUntilVoted);
  showGroupCard(g);
  return issue;
}
/** A group's rating from one closed question, or null while it is open or had no votes. */
function decidedRating(g: Group, issue: Issue): (GroupRating & { countedBy?: CountedBy }) | null {
  if (!issue.subject || !issue.pollId) return null;
  const poll = pollStore.get(issue.pollId);
  if (!poll || poll.status !== "closed" || !poll.groupWeights) return null;
  const r = groupRating(poll, poll.groupWeights, issueRatingMethod(issue));
  return r ? { ...r, ...(poll.countedBy ? { countedBy: poll.countedBy } : {}) } : null;
}
/** A question's method; one asked before the choice existed closed as a weighted median. */
function issueRatingMethod(issue: Issue): RatingMethod { return issue.ratingMethod ?? "median"; }
const RATING_METHOD_TEXT: Record<RatingMethod, string> = {
  rms: "root mean square", median: "weighted median", max: "highest rating",
};
/** "4.2 of 5 (root mean square of 3 votes, ratings 3–5, E Equal)" */
function groupRatingText(r: GroupRating & { countedBy?: CountedBy }): string {
  const range = r.min === r.max ? `all ${r.min}` : `ratings ${r.min}–${r.max}`;
  const how = r.countedBy ? `, ${COUNTED_BY_LABEL[r.countedBy].letter} ${COUNTED_BY_LABEL[r.countedBy].word}` : "";
  return `${r.value} of ${RATING_MAX} (${RATING_METHOD_TEXT[r.method]} of ${r.voters} vote${r.voters === 1 ? "" : "s"}, ${range}${how})`;
}
/** Every group's decided rating of a subject: the latest closed question in each group. */
function groupDecisionsOn(s: RatedSubject): Array<{ g: Group } & GroupRating & { countedBy?: CountedBy }> {
  const out: Array<{ g: Group } & GroupRating & { countedBy?: CountedBy }> = [];
  for (const g of groupStore.values()) {
    const issues = g.issues.filter((i) => i.subject?.kind === s.kind && i.subject.id === s.id).sort((a, b) => b.at - a.at);
    for (const i of issues) { const d = decidedRating(g, i); if (d) { out.push({ g, ...d }); break; } }
  }
  return out;
}
/**
 * What a closed vote on one of the group's rules decided: the value of its one
 * winner, counted with the group's weights. Null if there is no such closed
 * vote here, or it ended in a tie or with no votes.
 */
function ruleDecision(g: Group, kind: RuleIssueKind, byIssue: string | undefined): string | null {
  if (!byIssue) return null;
  const issue = g.issues.find((i) => i.id === byIssue);
  if (!issue || issue.rule !== kind || !issue.pollId) return null;
  const poll = pollStore.get(issue.pollId);
  if (!poll || poll.status !== "closed" || !poll.groupWeights) return null;
  const res = poll.result ?? tally(poll, poll.groupWeights);
  if (res.winners.length !== 1) return null;
  const opt = poll.options.find((o) => o.id === res.winners[0]);
  return opt ? ruleValueOf(kind, opt.text) : null;
}
// When this browser closes a vote on a group rule, it records the winner as
// the rule, naming the vote so every peer can check it against its own copy.
function applyRuleVote(poll: Poll): void {
  const linked = groupPoll(poll);
  const kind = linked?.issue.rule;
  if (!linked || !kind) return;
  const { group: g, issue } = linked;
  const value = ruleDecision(g, kind, issue.id);
  if (value === null) { addMessage("", `🏛 ${g.name}: “${issue.title}” closed with no single winner, so the rule is unchanged`, "system"); return; }
  if (kind === "weights") {
    if (voteWeightRule(g).rule === value && voteWeightRule(g).decided) return;
    govSetVoteWeights(g, value as VoteWeightRule, issue.id);
    addMessage("", `🏛 ${g.name}: the group voted — votes now count ${voteRuleText(value as VoteWeightRule)}`, "system");
  } else if (kind === "delegating") {
    const cur = delegatingStart(g);
    if (cur.mode === value && (cur.wait ?? DAY) === DAY) return;
    govSetDelegating(g, value as DelegationMode, issue.id);
    addMessage("", `🏛 ${g.name}: the group voted — ${delegatingText(g)}`, "system");
  } else {
    if (ruleChangeMode(g) === value) return;
    govSetRuleChange(g, value as RuleChangeMode, issue.id);
    addMessage("", `🏛 ${g.name}: the group voted — ${ruleChangeText(value as RuleChangeMode)}`, "system");
  }
}
function govSetTrust(g: Group, ratee: string, rating: number): void {
  const me = myPeerId();
  const r = Math.max(0, Math.min(TRUST_MAX, Math.round(rating)));
  g.trustRatings ??= {};
  const row = (g.trustRatings[me] ??= {});
  if (r === 0) delete row[ratee]; else row[ratee] = r;
  if (Object.keys(row).length === 0) delete g.trustRatings[me];
  saveGroups(); renderGroups(); refreshGroupCard(g);
  signedBroadcast({ kind: "gov-trust", groupId: g.id, rater: me, ratee, rating: r });
}
// Set/clear your accountability censure of another member. Self-signed.
function govSetCensure(g: Group, target: string, on: boolean): void {
  const me = myPeerId();
  g.censures ??= {};
  const row = (g.censures[me] ??= {});
  if (on) row[target] = 1; else delete row[target];
  if (Object.keys(row).length === 0) delete g.censures[me];
  saveGroups(); renderGroups(); refreshGroupCard(g);
  signedBroadcast({ kind: "gov-censure", groupId: g.id, censurer: me, target, on });
}
// Normalize a recovery handle (the public label a user types to recover their
// identity): trim, lowercase, collapse internal whitespace. Matches the memorable
// display-name style so `/login <handle>` is forgiving.
function canonHandle(s: string): string { return s.trim().toLowerCase().replace(/\s+/g, " "); }

// Bind a verified identity (peerId + its durable dyncap anchor) to group
// membership: stamp the anchor onto the member record, and if the anchor is
// already a member under a DIFFERENT (stale) peerId — e.g. they recovered their
// identity in a new browser — move that membership onto the live peerId so their
// standing follows their identity. Only ever driven by a dyncap-verified anchor,
// so it cannot hijack a membership without control of the seed. Returns true if
// anything changed.
function reconcileGroups(peerId: string, anchor?: string): boolean {
  if (!anchor || !peerId) return false;
  let changed = false;
  for (const g of groupStore.values()) {
    const cur = g.members[peerId];
    if (cur) { if (cur.anchor !== anchor) { cur.anchor = anchor; changed = true; } continue; }
    const oldKey = Object.keys(g.members).find((k) => g.members[k].anchor === anchor);
    if (oldKey && (!g.members[oldKey].roomKey || activeRoom.groupPeerKeys.get(peerId) === g.members[oldKey].roomKey)) { rekeyMember(g, oldKey, peerId); g.members[peerId].anchor = anchor; changed = true; }
  }
  if (changed) { saveGroups(); renderGroups(); retryHeldDelegations(); }
  return changed;
}

// Publish (or update) my password-encrypted identity into a group I'm a member
// of, so I can recover it by rejoining. Self-signed; FWW-by-handle enforced on
// receipt. Replicated via `gov-vault` + carried in `sync-gov`.
function govPublishVault(g: Group, rec: VaultRecord): void {
  g.vaults ??= {};
  g.vaults[rec.handle] = rec;
  saveGroups(); renderGroups(); refreshGroupCard(g);
  signedBroadcast({ kind: "gov-vault", groupId: g.id, handle: rec.handle, anchor: rec.anchor, blob: rec.blob, at: rec.at });
}

/** The step-10 fields of an issue that arrived from a peer, validated. */
function issueExtras(r: Record<string, unknown>): Partial<Issue> {
  const a = r.askedBy as Record<string, unknown> | undefined;
  return {
    ...(r.membersOnly === true ? { membersOnly: true as const } : {}),
    ...(typeof r.delegation === "string" && /^[0-9a-f]{32}$/.test(r.delegation) ? { delegation: r.delegation } : {}),
    ...(a && typeof a.group === "string" && typeof a.groupName === "string" && typeof a.issueId === "string"
      ? { askedBy: { group: a.group, groupName: a.groupName.slice(0, 128), issueId: a.issueId } } : {}),
  };
}
function govNewIssue(g: Group, title: string, rule?: RuleIssueKind, subject?: RatedSubject, ratingMethod?: RatingMethod, extra: Partial<Issue> = {}): Issue {
  const iid = extra.id ?? issueId(title);
  let iss = g.issues.find((i) => i.id === iid);
  if (!iss) {
    iss = { id: iid, title, by: govLabel(), at: Date.now(), status: "open", ...(rule ? { rule } : {}), ...(subject ? { subject } : {}), ...(ratingMethod ? { ratingMethod } : {}),
      ...(isGroupOpenness(g.openness) ? { openness: { ...g.openness } } : {}), ...extra };
    g.issues.push(iss); saveGroups(); renderGroups(); refreshGroupCard(g);
    addIssueCard(g, iss);
    signedBroadcast({ kind: "group-issue", groupId: g.id, issue: iss });
  } else {
    addIssueCard(g, iss);   // surface the existing issue's card
  }
  return iss;
}
const canSign = (g: Group): boolean => !!dyncapState && !!signingSeat(activeRoom.roomId, dyncapState.seed, g);
const cantSign = (g: Group): string => `✗ ${g.name} can't hold a signed vote here: its members joined before membership was signed, or your seat isn't tied to this browser's identity. Open it without “signed”, or start a new group.`;
const SIGNED_OPENED = "✍ signed issue: each vote cast on it is signed, so anyone who has it can prove how that person voted, for good. The card says so before anyone votes.";
/** The signature of the signed question this issue answers for another group, if there is one. */
function askedQuestion(issue: Issue): string | undefined {
  const from = issue.askedBy && groupStore.get(issue.askedBy.group);
  const poll = from && pollStore.get(from.issues.find((i) => i.id === issue.askedBy!.issueId)?.pollId ?? "");
  return poll && activeRoom.decisions.entryFor(poll, from)?.question.signature;
}
function govOpenVote(g: Group, issue: Issue, method: PollMethod, optionTexts: string[], hideUntilVoted = false, signed = false): void {
  const poll = createPoll(`[${g.name}] ${issue.title}`, optionTexts, method, hideUntilVoted);
  issue.pollId = poll.id; issue.status = "open";
  if (signed && dyncapState) sendDecisionRecord(activeRoom.decisions.ask(dyncapState.seed, g, poll, askedQuestion(issue)));
  saveGroups(); renderGroups(); refreshGroupCard(g); refreshIssueCard(g, issue);
  refreshPollCard(poll);   // now linked to the issue, the card can say who sees what
  signedBroadcast({ kind: "group-vote", groupId: g.id, issueId: issue.id, pollId: poll.id });
}
function forgetGroup(g: Group): void {
  const mine = g.creator === myPeerId() && isAdmin(g, myPeerId());
  markRetracted("group", g.id);
  groupStore.delete(g.id);
  saveGroups(); renderGroups();
  const node = govCards.get(g.id); if (node?.isConnected) node.remove();
  govCards.delete(g.id);
  if (mine) { signedBroadcast({ kind: "retract", what: "group", id: g.id }); addMessage("", `🏛 group “${g.name}” disbanded`, "system"); }
  else addMessage("", `🏛 group “${g.name}” hidden for you`, "system");
}

// One issue's weighted result line: leader (open) / winner (closed) + total weight.
function issueResultText(g: Group, issue: Issue): string {
  if (!issue.pollId) return "no vote yet";
  const poll = pollStore.get(issue.pollId);
  if (!poll) return "vote pending sync";
  const shown = shownTo(issue.openness, poll.status === "closed", isMember(g, myPeerId(), dyncapState?.anchor));
  if (shown === "nothing") return poll.status === "closed" ? "decided — kept within the group" : "being decided — kept within the group";
  if (shown === "count" && poll.status !== "closed") { const n = Object.keys(poll.ballots).length; return `${n} answer${n === 1 ? "" : "s"} so far — the group shows non-members only the count`; }
  if (resultsHiddenFor(poll, myPeerId())) {
    const n = Object.keys(poll.ballots).length;
    return `${n} vote${n === 1 ? "" : "s"} so far · ${BLIND_NOTE}`;
  }
  const weights = govWeights(g, issue, poll);
  if (issue.subject) {
    // A rating question: worked out by the question's method, the group's only once closed.
    const closed = poll.status === "closed" && poll.groupWeights;
    const r = groupRating(poll, closed ? poll.groupWeights! : weights, issueRatingMethod(issue));
    if (!r) return closed ? "closed with no votes — no group rating" : "no votes yet";
    const how = closed ? poll.countedBy : countedByFor(g, govResolution(g, issue, poll));
    return closed ? `the group rated it ${groupRatingText({ ...r, ...(how ? { countedBy: how } : {}) })}`
      : `${r.value} so far — not the group's until it closes · ${RATING_METHOD_TEXT[r.method]} of ${r.voters} vote${r.voters === 1 ? "" : "s"}`;
  }
  const res = poll.status === "closed" && poll.groupWeights && poll.result ? poll.result : tally(poll, weights);
  const verb = poll.status === "closed" ? "winner" : "leading";
  const how = poll.status === "closed" ? poll.countedBy : countedByFor(g, govResolution(g, issue, poll));
  return `${verb}: ${summarizeWinners(poll, res).replace(/^.*?: /, "")} · ${res.totalBallots} weight${how ? ` · ${countedByText(how)}` : ""}`;
}

function buildGroupCard(g: Group): HTMLElement {
  const me = myPeerId();
  const admin = isAdmin(g, me, dyncapState?.anchor);
  const member = isMember(g, me, dyncapState?.anchor);
  const card = document.createElement("div");
  card.className = "gov-card";

  const h = document.createElement("div");
  h.className = "gov-title";
  h.textContent = `🏛 ${g.name} `;
  const badge = document.createElement("span");
  badge.className = "poll-badge";
  badge.textContent = `${Object.keys(g.members).length} member${Object.keys(g.members).length === 1 ? "" : "s"}`;
  h.appendChild(badge);
  if (admin) { const a = document.createElement("span"); a.className = "poll-badge"; a.textContent = "you: admin"; h.appendChild(a); }
  card.appendChild(h);

  // Members + delegation + liquid trust
  const myDelegate = g.delegations[me]?.delegate;
  const tw = trustWeightsFor(g);
  const levels = trustLevels(g);
  const discredited = new Set(discreditedMembers(g));
  const anyTrust = Object.values(tw).some((w) => w !== 1);
  const myLevel = levels[me] ?? 0;
  const maxAssign = myLevel - 1;                 // highest trust level I may confer (strictly below my own)
  for (const m of Object.values(g.members).sort((a, b) => a.at - b.at)) {
    const row = document.createElement("div"); row.className = "gov-row";
    const del = g.delegations[m.peerId]?.delegate;
    const wt = anyTrust ? `  [wt ${tw[m.peerId] ?? 1}]` : "";
    const flag = discredited.has(m.peerId) ? "  ⚠" : "";
    const tag = `${m.role === "admin" ? "★" : "·"} ${m.label}${del ? `  → ${memberLabel(g, del)}` : ""}${m.peerId === me ? "  (you)" : ""}${wt}${flag}`;
    const lab = document.createElement("span"); lab.style.flex = "1"; lab.textContent = tag; row.appendChild(lab);
    // delegate-to-this-member control (members only; not yourself)
    if (member && m.peerId !== me) {
      const b = document.createElement("button"); b.className = "poll-ctlbtn";
      b.textContent = myDelegate === m.peerId ? "↩ undelegate" : "delegate →";
      b.addEventListener("click", () => govSetDelegate(g, myDelegate === m.peerId ? null : m.peerId));
      row.appendChild(b);
    }
    // trust-level selector — confer a level strictly below your own (members with standing)
    if (member && m.peerId !== me && maxAssign >= 0) {
      const sel = document.createElement("select"); sel.className = "poll-ctlbtn";
      sel.title = `confer a trust level below your own (you are level ${myLevel}, ${GOV_LEVELS_ARE})`;
      const cur = Math.min(g.trustRatings?.[me]?.[m.peerId] ?? 0, maxAssign);
      for (let lvl = 0; lvl <= maxAssign; lvl++) {
        const opt = document.createElement("option"); opt.value = String(lvl);
        opt.textContent = lvl === 0 ? "trust ·" : `trust ${lvl}`;
        if (lvl === cur) opt.selected = true;
        sel.appendChild(opt);
      }
      sel.addEventListener("change", () => govSetTrust(g, m.peerId, Number(sel.value)));
      row.appendChild(sel);
    }
    // censure toggle — flag undeserved trust (needs standing; a ⅔ quorum discredits)
    if (member && m.peerId !== me && myLevel >= 1) {
      const censured = !!g.censures?.[me]?.[m.peerId];
      const c = document.createElement("button");
      c.className = censured ? "poll-ctlbtn poll-remove" : "poll-ctlbtn";
      c.textContent = censured ? "✓ censured" : "censure";
      c.title = "flag undeserved trust — a ⅔ quorum of eligible peers discredits them and slashes their vouchers";
      c.addEventListener("click", () => govSetCensure(g, m.peerId, !censured));
      row.appendChild(c);
    }
    if (admin && m.peerId !== g.creator && m.peerId !== me && m.roomKey) {
      appendRemoveBtn(row, "remove member", () => {
        setFocusedGroup(g.id);
        handleGroupMembership(g, ["remove", m.peerId], text => addMessage("", text, "system"));
      });
    }
    card.appendChild(row);
  }
  if (member) {
    const leave = document.createElement("button");
    leave.className = "poll-ctlbtn";
    leave.textContent = "Leave group";
    leave.addEventListener("click", () => {
      setFocusedGroup(g.id);
      handleGroupMembership(g, ["leave"], text => addMessage("", text, "system"));
    });
    card.appendChild(leave);
    const note = document.createElement("div"); note.className = "poll-you";
    const myOut = outsideOn(g) ? g.outsideDelegations?.[myPeerId()]?.["*"] : undefined;
    note.textContent = myOut && (myOut.until === undefined || myOut.until > Date.now())
      ? `your vote goes to ${myOut.groupName}'s decision${myOut.until ? ` until ${new Date(myOut.until).toLocaleDateString()}` : ""} unless you vote`
      : myDelegate ? `your vote flows to ${memberLabel(g, myDelegate)} unless you vote` : "you vote directly (no delegate set)";
    card.appendChild(note);
  }
  if (member && anyTrust) {
    const tn = document.createElement("div"); tn.className = "poll-you";
    tn.textContent = `liquid trust: vote weight = 1 + level (admins root at ${TRUST_MAX}); ⚠ = discredited by a ⅔ censure quorum`;
    card.appendChild(tn);
  }
  if (member && g.trustRatings && Object.keys(g.trustRatings).length) {
    const ln = document.createElement("div"); ln.className = "poll-you";
    ln.textContent = `trust levels here are ${GOV_LEVELS_ARE}`;
    card.appendChild(ln);
  }
  // How votes count (#484): shown to everyone; an admin can record the rule.
  {
    const vr = voteWeightRule(g);
    const vn = document.createElement("div"); vn.className = "poll-you";
    const mode = ruleChangeMode(g);
    vn.textContent = `votes count ${voteRuleSummary(g)} · ${ruleChangeText(mode)} · ${delegatingText(g)} · non-members see: ${opennessText(opennessOf(g))}`;
    card.appendChild(vn);
    const links = connectionsText(g);
    if (links) { const ln = document.createElement("div"); ln.className = "poll-you"; ln.textContent = links; card.appendChild(ln); }
    for (const a of [...(g.asked ?? [])].reverse().slice(0, 5)) {
      const answering = g.issues.some((i) => i.askedBy?.group === a.from && i.askedBy.issueId === a.issueId);
      const an = document.createElement("div"); an.className = "poll-you";
      an.textContent = `📨 ${a.fromName} asks: “${a.title}” — ${answering ? "being answered" : `/gov answer ${a.title}`}`;
      card.appendChild(an);
    }
    if (outsideOn(g)) {
      const od = document.createElement("div"); od.className = "poll-you";
      const n = Object.keys(g.outsideDelegations ?? {}).filter((m) => g.members[m]).length;
      od.textContent = `counts votes delegated to connected groups${n ? ` · ${n} member${n === 1 ? "" : "s"} delegated outside` : ""}`;
      card.appendChild(od);
    }
    for (const r of [...(g.received ?? [])].reverse().slice(0, 5)) {
      const rn = document.createElement("div"); rn.className = "poll-you";
      rn.textContent = `📥 ${releaseLine(g, r)}`;
      card.appendChild(rn);
    }
    const direct = admin && mode === "admin";
    if (!direct && member) {
      const b = document.createElement("button"); b.className = "poll-ctlbtn";
      b.textContent = "Vote on how votes count";
      b.title = "opens a group vote; its winner becomes the rule";
      b.addEventListener("click", () => { setFocusedGroup(g.id); handleCommand(`/gov weights ${vr.rule === "trust" ? "equal" : "trust"}`); });
      card.appendChild(b);
    }
    if (admin && mode === "admin") {
      const b = document.createElement("button"); b.className = "poll-ctlbtn";
      b.textContent = "Let only a group vote change this";
      b.title = "after this, no admin can change how votes count alone; only a group vote can switch it back";
      b.addEventListener("click", () => { setFocusedGroup(g.id); handleCommand("/gov weights by vote"); });
      card.appendChild(b);
    }
    if (direct) {
      const choices: VoteWeightRule[] = !vr.decided && vr.rule === "trust" ? ["trust", "equal"] : [vr.rule === "trust" ? "equal" : "trust"];
      for (const rule of choices) {
        const b = document.createElement("button"); b.className = "poll-ctlbtn";
        b.textContent = rule === vr.rule ? "Keep counting by trust" : rule === "equal" ? "Count one member, one vote" : "Count votes by trust";
        b.title = "record the rule the group chose — closed votes keep the weights they were counted with";
        b.addEventListener("click", () => { setFocusedGroup(g.id); handleCommand(`/gov weights ${rule}`); });
        card.appendChild(b);
      }
    }
  }

  // Issues
  for (const issue of g.issues) {
    const row = document.createElement("div"); row.className = "gov-row";
    const lab = document.createElement("span"); lab.style.flex = "1";
    lab.textContent = `▸ ${issue.title} — ${issueResultText(g, issue)}`;
    row.appendChild(lab);
    if (issue.pollId && pollStore.has(issue.pollId)) {
      const v = document.createElement("button"); v.className = "poll-ctlbtn"; v.textContent = "vote";
      v.addEventListener("click", () => { msgInput.value = `/poll vote ${issue.pollId} `; msgInput.focus(); });
      row.appendChild(v);
    } else if (member) {
      const o = document.createElement("button"); o.className = "poll-ctlbtn"; o.textContent = "open vote";
      o.addEventListener("click", () => { setFocusedGroup(g.id); msgInput.value = `/gov vote ${issue.title} | `; msgInput.focus(); });
      row.appendChild(o);
    }
    card.appendChild(row);
  }

  // Treasury / kudos readout (balances are bearer-private, so this shows yours)
  if (g.treasury || g.kudos) {
    const myBal = (cur?: string) => cur ? [...noteStore.values()].filter((n) => n.currency === cur).reduce((s, n) => s + n.denomination, 0) : 0;
    const fin = document.createElement("div"); fin.className = "poll-you";
    const parts: string[] = [];
    if (g.treasury) parts.push(`🏦 treasury: you hold ${myBal(g.treasury)} ${g.treasury}`);
    if (g.kudos) parts.push(`👏 kudos: you hold ${myBal(g.kudos)}`);
    fin.textContent = parts.join("  ·  ");
    card.appendChild(fin);
  }

  // The group's durable name, when it has one. Clicking reads it back, which is
  // the only way to tell a recorded URI from a remembered one.
  if (g.uri) {
    const u = document.createElement("div");
    u.className = "poll-you";
    u.textContent = `📇 on chain (local annotation): ${g.uri}`;
    u.title = "click to read the record back from the node";
    u.style.cursor = "pointer";
    u.addEventListener("click", () => { prefill(`/rholang read ${g.uri}`); });
    card.appendChild(u);
  }

  // Admin / member controls
  const ctrls = document.createElement("div"); ctrls.style.marginTop = "0.4rem";
  // Card-button clicks set the focused group, so the prefilled command targets
  // THIS group (after a reload the typed-command focus would otherwise be unset).
  const prefill = (text: string) => { setFocusedGroup(g.id); msgInput.value = text; msgInput.focus(); };
  if (member) {
    const s = document.createElement("button"); s.className = "poll-ctlbtn"; s.textContent = "💬 say";
    s.addEventListener("click", () => prefill("/gov say "));
    ctrls.appendChild(s);
    const k = document.createElement("button"); k.className = "poll-ctlbtn"; k.textContent = "👏 kudos";
    k.addEventListener("click", () => prefill("/gov kudos "));
    ctrls.appendChild(k);
  }
  if (admin && !g.treasury) {
    const t = document.createElement("button"); t.className = "poll-ctlbtn"; t.textContent = "🏦 set up treasury";
    t.addEventListener("click", () => { setFocusedGroup(g.id); handleCommand("/gov treasury declare"); });
    ctrls.appendChild(t);
  } else if (admin && g.treasury) {
    const t = document.createElement("button"); t.className = "poll-ctlbtn"; t.textContent = "🏦 fund member";
    t.addEventListener("click", () => prefill("/gov treasury grant "));
    ctrls.appendChild(t);
  }
  if (admin) {
    const am = document.createElement("button"); am.className = "poll-ctlbtn"; am.textContent = "Invite member";
    am.addEventListener("click", () => prefill("/gov member invite "));
    ctrls.appendChild(am);
  }
  if (member) {
    const ni = document.createElement("button"); ni.className = "poll-ctlbtn"; ni.textContent = "+ issue";
    ni.addEventListener("click", () => prefill("/gov issue "));
    ctrls.appendChild(ni);
  }
  if (g.creator === me) {
    const rm = document.createElement("button"); rm.className = "poll-ctlbtn poll-remove"; rm.textContent = "disband";
    rm.addEventListener("click", () => forgetGroup(g));
    ctrls.appendChild(rm);
  }
  if (ctrls.childElementCount) card.appendChild(ctrls);
  return card;
}

function renderGroupCardInto(host: HTMLElement, groupId: string): void {
  const g = groupStore.get(groupId);
  if (!g) {
    const ph = document.createElement("span");
    ph.className = "poll-you";
    ph.textContent = isRetracted("group", groupId) ? "🏛 group disbanded" : "🏛 group unavailable";
    host.appendChild(ph);
    return;
  }
  const card = buildGroupCard(g);
  govCards.set(groupId, card);
  host.appendChild(card);
}

// Add a persistent group-card marker to the transcript (one per group, like a
// poll card) so it replays on reload / tab switch instead of vanishing.
function addGroupCard(g: Group): void {
  if (activeRoom.chatLog.some((l) => l.groupId === g.id)) { refreshGroupCard(g); return; }
  const line: ChatLine = { from: g.creator, text: g.name, kind: "peer", groupId: g.id };
  activeRoom.chatLog.push(line);
  trimChatLog(activeRoom);
  saveChat(activeRoom);
  if (isUiActive()) { renderChatLine(line); messagesEl.scrollTop = messagesEl.scrollHeight; }
  else markUnread(activeRoom);
}

function showGroupCard(g: Group): void {
  setFocusedGroup(g.id);
  if (!isUiActive()) return;
  const existing = govCards.get(g.id);
  if (existing?.isConnected) { refreshGroupCard(g); existing.scrollIntoView?.({ block: "nearest" }); return; }
  addGroupCard(g);
}
function refreshGroupCard(g: Group): void {
  if (!isUiActive()) return;
  const node = govCards.get(g.id);
  if (!node || !node.isConnected) return;
  const fresh = buildGroupCard(g);
  node.replaceWith(fresh);
  govCards.set(g.id, fresh);
}

// A standalone card for one issue: title, group, delegation-weighted result, and
// an open-vote / vote control. Like a poll card, it persists in the transcript.
function buildIssueCard(g: Group, issue: Issue): HTMLElement {
  const me = myPeerId();
  const member = isMember(g, me, dyncapState?.anchor);
  const card = document.createElement("div"); card.className = "gov-card";
  const h = document.createElement("div"); h.className = "gov-title";
  h.textContent = `▸ ${issue.title} `;
  const badge = document.createElement("span"); badge.className = "poll-badge"; badge.textContent = `🏛 ${g.name}`; h.appendChild(badge);
  card.appendChild(h);

  const res = document.createElement("div"); res.className = "poll-you"; res.textContent = issueResultText(g, issue); card.appendChild(res);

  if (member) {
    const myDelegate = g.topicDelegations?.[issue.id]?.[me]?.delegate ?? g.delegations[me]?.delegate;
    const dn = document.createElement("div"); dn.className = "poll-you";
    dn.textContent = myDelegate ? `your vote flows to ${memberLabel(g, myDelegate)} unless you vote` : "you vote directly";
    card.appendChild(dn);
  }

  const ctrls = document.createElement("div"); ctrls.style.marginTop = "0.4rem";
  if (issue.pollId && pollStore.has(issue.pollId)) {
    const v = document.createElement("button"); v.className = "poll-ctlbtn"; v.textContent = "vote";
    v.addEventListener("click", () => { msgInput.value = `/poll vote ${issue.pollId} `; msgInput.focus(); });
    ctrls.appendChild(v);
    const g2 = document.createElement("button"); g2.className = "poll-ctlbtn"; g2.textContent = "🏛 group";
    g2.addEventListener("click", () => showGroupCard(g));
    ctrls.appendChild(g2);
  } else if (member) {
    const o = document.createElement("button"); o.className = "poll-ctlbtn"; o.textContent = "open vote";
    o.addEventListener("click", () => { setFocusedGroup(g.id); msgInput.value = `/gov vote ${issue.title} | `; msgInput.focus(); });
    ctrls.appendChild(o);
    const f = document.createElement("button"); f.className = "poll-ctlbtn"; f.textContent = "open signed vote";
    f.title = "for a formal issue: each vote is signed, so the decision can be checked later by someone who wasn't here";
    f.addEventListener("click", () => {
      setFocusedGroup(g.id);
      const before = `/gov vote ${issue.title} | `;
      msgInput.value = `${before} signed`; msgInput.focus(); msgInput.setSelectionRange(before.length, before.length);
    });
    ctrls.appendChild(f);
    if (!issue.rule && !issue.subject && !issue.delegation) {
      const d = document.createElement("button"); d.className = "poll-ctlbtn"; d.textContent = "Let someone decide";
      d.title = "Ask one person to decide it. The issue stays open, and the group can still vote on it";
      d.addEventListener("click", () => fillDelegation(`decides ${plainWords(issue.title)}`, g));
      ctrls.appendChild(d);
    }
  }
  if (ctrls.childElementCount) card.appendChild(ctrls);
  const anchor = dyncapState?.anchor;
  if (anchor) {
    const room = activeRoom;
    card.append(personalCommitmentControls(
      [room.roomId, g.id, issue.id, anchor], issue.title,
      () => uiActiveRoom === room && dyncapState?.anchor === anchor,
      () => room.groupStore.get(g.id) === g && isMember(g, room.qpeer?.peerId ?? "self", anchor),
    ));
  }
  return card;
}

function renderIssueCardInto(host: HTMLElement, groupId: string, issueId: string): void {
  const g = groupStore.get(groupId);
  const issue = g?.issues.find((i) => i.id === issueId);
  if (!g || !issue) {
    const ph = document.createElement("span"); ph.className = "poll-you"; ph.textContent = "▸ issue unavailable";
    host.appendChild(ph); return;
  }
  const card = buildIssueCard(g, issue);
  issueCards.set(issueCardKey(groupId, issueId), card);
  host.appendChild(card);
}

function refreshIssueCard(g: Group, issue: Issue): void {
  if (!isUiActive()) return;
  const node = issueCards.get(issueCardKey(g.id, issue.id));
  if (!node || !node.isConnected) return;
  const fresh = buildIssueCard(g, issue);
  node.replaceWith(fresh);
  issueCards.set(issueCardKey(g.id, issue.id), fresh);
}

// Update any issue card whose vote is this poll (called when the poll changes).
function refreshIssueCardsForPoll(pollId: string): void {
  for (const g of groupStore.values())
    for (const issue of g.issues)
      if (issue.pollId === pollId) { refreshIssueCard(g, issue); if (issue.delegation) delegationVoteChanged(issue.delegation); }
}

// Add a persistent issue-card marker to the transcript (one per issue).
function addIssueCard(g: Group, issue: Issue): void {
  if (issue.delegation) return;   // the item's own card and the poll say it all
  if (activeRoom.chatLog.some((l) => l.groupId === g.id && l.issueId === issue.id)) { refreshIssueCard(g, issue); return; }
  const line: ChatLine = { from: g.creator, text: issue.title, kind: "peer", groupId: g.id, issueId: issue.id };
  activeRoom.chatLog.push(line);
  trimChatLog(activeRoom);
  saveChat(activeRoom);
  if (isUiActive()) { renderChatLine(line); messagesEl.scrollTop = messagesEl.scrollHeight; }
  else markUnread(activeRoom);
}

function renderMacros(): void {
  if (!isUiActive() || !macroListEl || !macroCountEl) return;
  macroCountEl.textContent = String(macroStore.size);
  macroListEl.innerHTML = "";
  for (const def of [...macroStore.values()].sort((a, b) => a.name.localeCompare(b.name))) {
    const li = document.createElement("li");
    li.className = "row-item";
    const label = document.createElement("span");
    label.className = "row-label";
    // A rholang macro is not invokable on its own, so it is shown the way it is
    // used — as a `$name(…)` call site inside a program — rather than as `+name`.
    label.textContent = macroCallForm(def);
    label.addEventListener("click", () => {
      msgInput.value = def.kind === "command" ? `+${def.name} ` : `/macro show ${def.name}`;
      msgInput.focus();
    });
    const kindWord = def.kind === "command" ? "a command" : def.kind === "text" ? "a text macro" : "a rholang fragment";
    li.title = `${def.doc || kindWord}\n(by ${def.authorLabel})\n\n${def.body}`;
    li.appendChild(label);
    appendRemoveBtn(li, def.author === myPeerId() ? "retract this command" : "hide from your view", () => forgetMacro(def.name));
    macroListEl.appendChild(li);
  }
  macroListEl.closest("[data-feature]")?.setAttribute("data-has-content", macroStore.size ? "true" : "false");
  syncFeatureVisibility();
}

/**
 * The focused group's delegated-vote summary. A delegation is a real capability
 * arrangement, not a UI setting — the pack only makes it visible.
 */
function renderDelegationSummary(): void {
  const el = document.getElementById("delegation-summary");
  if (!el) return;
  const g = focusedGroup ? groupStore.get(focusedGroup) : null;
  if (!g) { el.textContent = ""; return; }
  const me = myPeerId();
  const delegatesTo = g.delegations[me]?.delegate;
  const delegators = Object.entries(g.delegations)
    .filter(([, d]) => d.delegate === me)
    .map(([id]) => memberLabel(g, id));
  const parts: string[] = [];
  if (delegators.length) parts.push(`Delegated to you: ${delegators.join(", ")}`);
  if (delegatesTo) parts.push(`You delegate to ${memberLabel(g, delegatesTo)}`);
  el.textContent = parts.join(" · ");
}

function renderGroups(): void {
  renderDelegations();   // who may act, and any vote on an item, come from the group
  if (!isUiActive() || !govListEl || !govCountEl) return;
  refreshSuccessPanel();
  govCountEl.textContent = String(groupStore.size);
  govListEl.innerHTML = "";
  for (const g of [...groupStore.values()].sort((a, b) => b.createdAt - a.createdAt)) {
    const li = document.createElement("li");
    li.className = "row-item list-row";
    const label = document.createElement("span");
    label.style.cursor = "pointer"; label.style.flex = "1";
    const open = g.issues.filter((i) => i.status === "open" && i.pollId).length;
    label.textContent = `🏛 ${g.name.slice(0, 22)} (${Object.keys(g.members).length}● ${open}🗳)`;
    label.addEventListener("click", () => showGroupCard(g));
    li.title = `${Object.keys(g.members).length} members · ${g.issues.length} issues`;
    li.appendChild(label);
    appendRemoveBtn(li, g.creator === myPeerId() ? "disband this group" : "hide from your view", () => forgetGroup(g));
    govListEl.appendChild(li);
  }
  govListEl.closest("[data-feature]")?.setAttribute("data-has-content", groupStore.size ? "true" : "false");
  renderDelegationSummary();
  syncFeatureVisibility();
}

// ---------------------------------------------------------------------------
// Init
// ---------------------------------------------------------------------------

/** Live calls. Built in init, once the toolbar elements exist. */
let calls: Calls;

/**
 * The toolbar's Call button reads "Join Call" while someone else is in a call
 * and you are not (including after you left one that is still going), and
 * "Call" otherwise. The button is found by its data-action, which is fixed at
 * mount ("call"), so relabelling it does not lose it.
 */
function paintCallButton(): void {
  const btn = document.querySelector<HTMLButtonElement>('#actions-row [data-action="call"]');
  const label = btn?.querySelector(".act-label");
  if (!btn || !label) return;
  const join = calls?.joinable() ?? false;
  label.textContent = join ? "Join Call" : "Call";
  btn.title = join ? "join the call that is already running" : "start or leave a call";
}

/** Screen recording. Built in init, once the toolbar button exists. */
let recorder: Recorder;

/** Fetching a library file from whoever holds it. */
let libraryFetch: LibraryFetch;

/** Attachments over the data channel. Built in init alongside calls. */
let attachments: Attachments;

/** The command menu and quick-action toolbar. Built in initUx. */
let palette: Palette;

/** Injected by vite from package.json — see vite.config.ts. */
declare const __MRE_PROFILE_A_AVAILABLE__: boolean;
declare const __APP_VERSION__: string;
/** The commit this bundle was built from, so "are you on the new build?" has an answer. */
declare const __APP_BUILD__: string;

async function init(): Promise<void> {
  // Move any legacy plaintext deploy key into the locked signing authority
  // before commands can read the config.
  await migrateLegacyConfig();
  // Which build you are looking at, in the corner where nothing else wants the
  // space. A bug report that names a version is worth several that do not.
  if (appVersionEl) appVersionEl.textContent = `version ${__APP_VERSION__} · build ${__APP_BUILD__}`;
  const roomId = getRoomId();
  // An invite link names the room it opens; take that before the hash is
  // rewritten (and the cap hidden) below.
  const inviteNote = adoptInviteName(roomId, nameFromInvite(window.location.href));
  ensureRoomNamed(roomId);

  // The URL-hash room is the first joined room and becomes the active one.
  const firstRoom = createRoom(roomId);
  rooms.set(roomId, firstRoom);
  setActiveRoom(firstRoom);
  // A share link has just been read: take the cap back out of the address bar
  // before anything else can be looking at the screen.
  syncRoomHash();
  updateShareLink();
  uiActiveRoom = firstRoom;

  // Look over the room every so often rather than arming a timer per join: a
  // peer can enter the roster by several paths (a clean join, a rejoin inside
  // the leave grace, a channel opening from their side) and only one of them
  // used to schedule the check — so exactly the peers that were flapping went
  // undiagnosed.
  setInterval(() => {
    for (const ctx of rooms.values()) {
      inRoom(ctx, () => { for (const id of peers) reportUnreachable(id); });
    }
  }, 10_000);

  // Background tabs get throttled/frozen by the browser, which starves WebRTC's
  // keepalive (peers drop) and clamps our reconnect timer (they return only slowly).
  // Kick every room's signaling the instant the tab is visible / focused / back
  // online, so peers reconnect immediately instead of "eventually".
  const wakeAllRooms = (): void => {
    for (const ctx of rooms.values()) ctx.qpeer?.wake();
    // Flash "reconnecting…" so the recovery is visible; renderPeers / onSignalingOpen
    // restore "connected · N peers" as channels reopen (guarded so a real signaling
    // drop isn't masked, and the fallback only clears once signaling is actually up).
    if (qpeer?.isSignalingUp()) {
      setStatus("connecting", "reconnecting…");
      setTimeout(() => { if (qpeer?.isSignalingUp()) setStatus("connected", connectedLabel()); }, 2500);
    }
  };
  document.addEventListener("visibilitychange", () => { if (document.visibilityState === "visible") wakeAllRooms(); });
  window.addEventListener("pageshow", wakeAllRooms);
  window.addEventListener("focus", wakeAllRooms);
  window.addEventListener("online", wakeAllRooms);
  // Page Lifecycle: a backgrounded tab on a phone is frozen after a while and
  // resumed on return — a distinct event from visibility on some builds.
  document.addEventListener("resume", wakeAllRooms);
  // Closing the tab is a departure; the server must not hold the seat for a
  // person who has gone. Only a socket that *vanishes* (a phone switching
  // apps, a wifi handoff, a lid) is grace-held and resumed — that case fires
  // no pagehide, or one with `persisted` (the page is kept for a return).
  // Send the leave on the live socket; there is no time to do more.
  window.addEventListener("pagehide", (e) => {
    if (e.persisted) return;
    for (const ctx of rooms.values()) ctx.qpeer?.leave();
  });

  // Restore saved name
  myNameEl.value = myName;
  myNameEl.addEventListener("input", () => {
    myName = myNameEl.value.trim();
    localStorage.setItem("qos-name", myName);
    renderPeers();
    if (qpeer) signedBroadcast({ kind: "name", name: myName, qosRecovery: 1 });
  });

  await loadZfa();
  await loadDyncap();
  loadLemmas();
  loadLibrary();
  renderLibrary();
  loadNotes();
  loadGroups();
  loadMacros();

  // Restore any rooms the user had joined in previous sessions (besides the
  // URL-hash one we already initialised). State for each is loaded from
  // per-room localStorage. The hash-room remains active.
  for (const otherRoomId of loadJoinedRooms()) {
    if (otherRoomId === roomId) continue;
    if (!validateCapability(otherRoomId)) continue;     // skip malformed
    const ctx = createRoom(otherRoomId);
    rooms.set(otherRoomId, ctx);
    loadRoomState(ctx);
  }
  saveJoinedRooms();
  // loadRoomState briefly switched aliases per room during restore; force the
  // UI back to the hash-room's view so the sidebar reflects the active room.
  setActiveRoom(firstRoom);
  renderTabs();
  renderPeers();
  renderLemmas();
  renderLibrary();
  renderNotes();
  renderPolls();
  renderDelegations();

  // The tab-add button opens the add-room menu: mint a fresh room or join one.
  tabAddBtn.addEventListener("click", (e) => {
    e.stopPropagation();
    setTabMenuOpen(tabMenuEl.hidden);
  });
  tabNewBtn.addEventListener("click", () => { setTabMenuOpen(false); void newRoomTab(); });
  // Editing the address bar's #/slug, or pasting an invite link into this tab,
  // changes only the hash — no reload — so the switch has to be done here.
  window.addEventListener("hashchange", onRoomHashChange);
  if (inviteNote) addMessage("", inviteNote, "system");
  if (pendingRoomNotice) { addMessage("", pendingRoomNotice, "system"); pendingRoomNotice = null; }
  tabJoinBtn.addEventListener("click", () => { setTabMenuOpen(false); void joinRoomDialog(); });
  tabEditBtn.addEventListener("click", () => { setTabMenuOpen(false); editRoomNameDialog(uiActiveRoom.roomId); });
  tabSetupBtn?.addEventListener("click", () => { setTabMenuOpen(false); roomSetupDialog({ kind: "edit", roomId: uiActiveRoom.roomId }); });
  // Double-click a tab to rename it. Listened for on the list, not each tab:
  // the first click of a double-click on another tab switches to it, which
  // repaints the tabs, so the element first clicked is gone by the second.
  tabListEl.addEventListener("dblclick", (e) => {
    const tab = (e.target as Element | null)?.closest?.<HTMLElement>(".tab");
    if (!tab?.dataset.roomId || (e.target as Element).closest(".tab-close")) return;
    e.preventDefault();
    startTabRename(tab.dataset.roomId);
  });
  document.addEventListener("click", (e) => {
    if (tabMenuEl.hidden) return;
    const target = e.target as Element | null;
    if (target?.closest?.(".tab-add-wrap")) return;
    setTabMenuOpen(false);
  });
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && !tabMenuEl.hidden) setTabMenuOpen(false);
  });

  const cap = generateCapability("peer");
  myIdEl.textContent = cap;

  connectBtn.addEventListener("click", connect);
  connectLineBtn.addEventListener("click", connect);
  sendBtn.addEventListener("click", send);
  msgInput.addEventListener("keydown", (e) => {
    // A quick action collecting its arguments owns Enter and Esc: the box holds
    // an answer, not a message.
    //
    // Except a command. Somebody who types "/facil help" while a prompt is open
    // is not answering the prompt, and binding it as an argument means their
    // command silently does not run — which reads as the app ignoring Enter.
    // The collection is abandoned and the command goes through.
    if (palette.guiding()) {
      const typedCommand = msgInput.value.trimStart().startsWith("/");
      if (e.key === "Escape") { e.preventDefault(); palette.cancel(); return; }
      if (e.key === "Enter" && !e.shiftKey && typedCommand) {
        palette.cancel();
        // fall through to send(), below
      } else if (e.key === "Enter" && !e.shiftKey) {
        e.preventDefault(); palette.submitArg(); return;
      }
    }
    // Only when there is something to pick. A usage hint is not a menu: Enter
    // has to send the line it is a hint about.
    if (palette.isPicking()) {
      if (e.key === "ArrowDown") { e.preventDefault(); palette.move(1); return; }
      if (e.key === "ArrowUp")   { e.preventDefault(); palette.move(-1); return; }
      // Shift+Enter is a continuation, not a completion: let it fall through.
      if ((e.key === "Enter" && !e.shiftKey) || e.key === "Tab") { e.preventDefault(); palette.accept(); return; }
    }
    if (palette.isOpen() && e.key === "Escape") { e.preventDefault(); palette.hide(); return; }
    // Esc drops held lines. The line in the box is left alone — you may well
    // want to keep typing it; it is the earlier lines you are taking back.
    if (e.key === "Escape" && pendingLines.length) { e.preventDefault(); discardPending(); return; }
    // Command menu closed: ArrowUp/Down recall input history (shell-style).
    if (e.key === "ArrowUp"   && navHistory(-1)) { e.preventDefault(); return; }
    if (e.key === "ArrowDown" && navHistory(+1)) { e.preventDefault(); return; }
    // Shift+Enter continues the message on a new line. An <input> cannot hold a
    // newline, so nothing would happen otherwise — the keystroke is ours to use.
    if (e.key === "Enter" && e.shiftKey) { e.preventDefault(); holdLine(false); return; }
    if (e.key === "Enter") send();
  });
  // Mobile keyboard fallback: when input gains focus, scroll it into view.
  // For browsers that honor `interactive-widget=resizes-content` (modern
  // Chrome/Firefox/Safari) this is a no-op; for the rest it ensures the
  // input doesn't end up underneath the soft keyboard.
  msgInput.addEventListener("focus", () => {
    // Defer to next tick so the keyboard has begun to open before we scroll.
    setTimeout(() => msgInput.scrollIntoView({ block: "end", behavior: "smooth" }), 200);
  });
  // Some browsers expose the visualViewport API. When the keyboard opens,
  // visualViewport's height shrinks; re-scroll the input to stay visible.
  if (typeof window !== "undefined" && window.visualViewport) {
    window.visualViewport.addEventListener("resize", () => {
      if (document.activeElement === msgInput) {
        msgInput.scrollIntoView({ block: "end" });
      }
    });
  }

  const qp = new URLSearchParams(window.location.search);
  const sig = qp.get("signal");
  if (sig) {
    signalUrlEl.value = sig;
    activeRoom.signalingUrl = sig;
  } else {
    signalUrlEl.value = activeRoom.signalingUrl;
  }
  signalUrlEl.addEventListener("change", () => {
    activeRoom.signalingUrl = signalUrlEl.value.trim() || DEFAULT_SIGNAL;
  });

  // Keep the sidebar visible on narrow screens until the user connects, so
  // the Connect button is reachable without finding the hamburger toggle.
  toggleSidebar(true);

  // Self-evident UI: quick-action toolbar + command palette.
  initUx();

  // Restore the saved transcript, or show the onboarding welcome on a fresh room.
  if (activeRoom.chatLog.length > 0) {
    for (const line of activeRoom.chatLog) renderChatLine(line);
    messagesEl.scrollTop = messagesEl.scrollHeight;
  } else {
    showWelcome();
  }
  // After the restore, so the line is painted once: a Decide-together invite
  // explains the flow in place of the general welcome.
  if (presetNote) { addMessage("", presetNote, "system"); presetNote = null; }
  // Opened from a setup link: offer the new room it describes, ready to change.
  if (pendingSetupHref) { const href = pendingSetupHref; pendingSetupHref = null; newRoomFromSetup(href); }
}

/**
 * A startup failure used to be invisible: `init` is async, nothing awaited it,
 * so a throw became an unhandled rejection and every line after the throw —
 * including the `connectBtn` listener — simply never ran. The button rendered
 * and did nothing, with no clue anywhere but a devtools console nobody had open.
 *
 * Report it in the page instead. This deliberately touches the DOM directly
 * rather than going through `addMessage`/`renderChatLine`: init may have died
 * before the state those depend on exists.
 */
init().catch((err: unknown) => {
  const detail = err instanceof Error ? err.message : String(err);
  console.error("[quantum-os] startup failed:", err);
  try {
    setStatus("disconnected", "startup failed");
  } catch { /* status bar may not be wired yet */ }
  try {
    const box = document.createElement("div");
    box.className = "msg system-line";
    const who = document.createElement("span");
    who.className = "from system";
    who.textContent = "·";
    const what = document.createElement("span");
    what.className = "text";
    what.textContent = `quantum-os failed to start: ${detail}`;
    box.appendChild(who);
    box.appendChild(what);
    messagesEl.appendChild(box);
  } catch {
    // Even the chat pane is unavailable — the console line above is all we have.
  }
});
