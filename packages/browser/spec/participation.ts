// participation.ts — registry for docs/participation.md.
//
// Each core participation module has design justification, normative
// requirements, and one real-browser story at each Experience level. The
// stories are part of the specification, not an afterthought test list: the
// `participation` audit check requires every module to have simple/advanced/
// expert stories, every story to locate a real UX test in packages/browser/test/ux,
// and every registered UI surface to belong to a module.

import type { ParticipationModuleSpec } from "./types.js";

const UX = "packages/browser/test/ux";

export const PARTICIPATION: ParticipationModuleSpec[] = [
  {
    id: "room-entry",
    title: "Room & entry",
    justification:
      "A room is a bearer capability with no account or server registry. A fresh browser must land in a usable room; creating/ naming another room must be discoverable at every level; the capability stays out of the address bar by default while the local browser keeps the room across reload.",
    requirements: [
      { id: "PART-ROOM-1", text: "A fresh browser opens into a usable room on first load." },
      { id: "PART-ROOM-2", text: "A Simple-visible control creates a named room via the styled dialog and opens its tab." },
      { id: "PART-ROOM-3", text: "The active room has a visible local name; unnamed rooms get a sensible default; joined rooms survive switching and reload." },
      { id: "PART-ROOM-4", text: "Room creation/switching works identically at Simple, Advanced, and Expert." },
    ],
    surfaces: ["tabs", "palette"],
    stories: [
      {
        id: "PART-ROOM-S", level: "simple", requirementIds: ["PART-ROOM-1", "PART-ROOM-2", "PART-ROOM-3"],
        statement: "As a Simple user I open the app into a named room and can create another named room from a visible control.",
        test: { file: `${UX}/room-entry.spec.mjs`, contains: "PART-ROOM simple:" },
      },
      {
        id: "PART-ROOM-A", level: "advanced", requirementIds: ["PART-ROOM-1", "PART-ROOM-4"],
        statement: "As an Advanced user I can create, name, switch to and reload rooms through the same controls.",
        test: { file: `${UX}/room-entry.spec.mjs`, contains: "PART-ROOM advanced:" },
      },
      {
        id: "PART-ROOM-E", level: "expert", requirementIds: ["PART-ROOM-1", "PART-ROOM-4"],
        statement: "As an Expert user I can create, name, switch to and reload rooms without losing the Simple path.",
        test: { file: `${UX}/room-entry.spec.mjs`, contains: "PART-ROOM expert:" },
      },
    ],
  },
  {
    id: "invitation-join",
    title: "Invitation & joining",
    justification:
      "The invite link is the whole invitation in a serverless capability room: it carries the room capability and name/tier hints. Copy must be reliable and verifiable, clipboard refusal must fall back visibly, and joining must be a styled dialog usable at every level (no native prompt/alert).",
    requirements: [
      { id: "PART-JOIN-1", text: "Copy invite link copies a working URL carrying the room capability and name, with visible success or a selectable fallback." },
      { id: "PART-JOIN-2", text: "Opening an invite URL in a fresh browser joins that exact room, adopts the name, hides the cap, and allows connection/chat with the creator." },
      { id: "PART-JOIN-3", text: "Join room is a styled dialog accepting invite URLs or raw room caps with validation and keyboard/backdrop/cancel close." },
      { id: "PART-JOIN-4", text: "Pasting/opening an invite carries its tier hint and works at Simple, Advanced, and Expert." },
      { id: "PART-JOIN-5", text: "The capability stays out of the address bar on every load: a stored reveal is ignored, a reveal lasts for the page only, the reveal/hide toggle is on screen at every tier, and a tab opened from an embed carries no capability." },
    ],
    surfaces: ["tabs", "chat"],
    stories: [
      {
        id: "PART-JOIN-S", level: "simple", requirementIds: ["PART-JOIN-1", "PART-JOIN-2", "PART-JOIN-3", "PART-JOIN-5"],
        statement: "As a Simple user I copy an invite link and a second Simple user opens it to join my room under its name; or I paste a link into Join a room.",
        test: { file: `${UX}/invitation-join.spec.mjs`, contains: "PART-JOIN simple:" },
      },
      {
        id: "PART-JOIN-A", level: "advanced", requirementIds: ["PART-JOIN-1", "PART-JOIN-3", "PART-JOIN-4"],
        statement: "As an Advanced user I can copy, paste and open invite links with a styled join dialog and visible link state.",
        test: { file: `${UX}/invitation-join.spec.mjs`, contains: "PART-JOIN advanced:" },
      },
      {
        id: "PART-JOIN-E", level: "expert", requirementIds: ["PART-JOIN-1", "PART-JOIN-3", "PART-JOIN-4"],
        statement: "As an Expert user I can reveal/copy the capability link and still join through the same dialog and link handling.",
        test: { file: `${UX}/invitation-join.spec.mjs`, contains: "PART-JOIN expert:" },
      },
    ],
  },
  {
    id: "identity-connection",
    title: "Identity & connection",
    justification:
      "There are no accounts and no trusted server: a display name is a local label, identity is local dyncap/leased peer id, and signaling is an untrusted relay. The default Connect flow must work at Simple without exposing configuration; Advanced/Expert may add detail without changing the path.",
    requirements: [
      { id: "PART-ID-1", text: "The display name is editable at every level and announced to peers." },
      { id: "PART-ID-2", text: "Connect establishes the room signaling session and surfaces status; the composer becomes usable." },
      { id: "PART-ID-3", text: "Connected peers appear in the roster with names and survive reload/reconnect without a new account." },
      { id: "PART-ID-4", text: "No tier hides the Connect control; signaling/ICE inputs are optional overrides." },
    ],
    surfaces: ["peers"],
    stories: [
      {
        id: "PART-ID-S", level: "simple", requirementIds: ["PART-ID-1", "PART-ID-2", "PART-ID-3", "PART-ID-4"],
        statement: "As a Simple user I set my name, press Connect, see the other person and can reconnect after reload.",
        test: { file: `${UX}/identity-connection.spec.mjs`, contains: "PART-ID simple:" },
      },
      {
        id: "PART-ID-A", level: "advanced", requirementIds: ["PART-ID-1", "PART-ID-2", "PART-ID-3"],
        statement: "As an Advanced user I set my name, connect and see peers/status without extra configuration.",
        test: { file: `${UX}/identity-connection.spec.mjs`, contains: "PART-ID advanced:" },
      },
      {
        id: "PART-ID-E", level: "expert", requirementIds: ["PART-ID-1", "PART-ID-2", "PART-ID-4"],
        statement: "As an Expert user I can see peer id and signaling fields while the default name/Connect flow still works.",
        test: { file: `${UX}/identity-connection.spec.mjs`, contains: "PART-ID expert:" },
      },
    ],
  },
  {
    id: "conversation",
    title: "Conversation",
    justification:
      "Typed chat is the universal participation channel at every tier. Messages are sealed on the peer transport, appended to a per-room transcript, and merged by time/author/content so reloads and late joiners do not duplicate lines; attachments/cards must not break plain conversation.",
    requirements: [
      { id: "PART-CHAT-1", text: "Composer typing/submission sends chat and renders it locally." },
      { id: "PART-CHAT-2", text: "A message from one peer renders in the other peer's transcript with the sender label, without duplicates." },
      { id: "PART-CHAT-3", text: "The transcript persists per room across reload and room switching." },
      { id: "PART-CHAT-4", text: "The composer and basic chat work identically at every level." },
    ],
    surfaces: ["chat", "composer", "call-bar", "library"],
    stories: [
      {
        id: "PART-CHAT-S", level: "simple", requirementIds: ["PART-CHAT-1", "PART-CHAT-2", "PART-CHAT-3"],
        statement: "As a Simple user I send a message to another person and see it after reload.",
        test: { file: `${UX}/conversation.spec.mjs`, contains: "PART-CHAT simple:" },
      },
      {
        id: "PART-CHAT-A", level: "advanced", requirementIds: ["PART-CHAT-1", "PART-CHAT-2", "PART-CHAT-3"],
        statement: "As an Advanced user I chat and retain the transcript across reload/room switching.",
        test: { file: `${UX}/conversation.spec.mjs`, contains: "PART-CHAT advanced:" },
      },
      {
        id: "PART-CHAT-E", level: "expert", requirementIds: ["PART-CHAT-1", "PART-CHAT-4"],
        statement: "As an Expert user the same composer and transcript work alongside diagnostics.",
        test: { file: `${UX}/conversation.spec.mjs`, contains: "PART-CHAT expert:" },
      },
    ],
  },
  {
    id: "collective-decisions",
    title: "Collective decisions",
    justification:
      "A room exists to decide together; decisions must be reachable from visible Simple controls, not only commands. Content-addressed options, signed ballots and deterministic tallying make every peer agree without a central counter, and a closed outcome can become a durable decision lemma.",
    requirements: [
      { id: "PART-DECIDE-1", text: "The toolbar exposes visible Poll/Estimate/Decision actions at every level and creates a poll from a question." },
      { id: "PART-DECIDE-2", text: "Poll cards allow adding options, voting and closing with deterministic results on connected peers." },
      { id: "PART-DECIDE-3", text: "A closed poll can be recorded as a decision lemma from a visible control and persists." },
      { id: "PART-DECIDE-4", text: "Decision flows work at Simple, Advanced and Expert; tier changes presentation only." },
    ],
    surfaces: [
      "poll-card", "poll-sidebar", "estimate-card", "decide-card", "issue-card",
      "lemmas", "groups", "group-card", "wiki", "wiki-card", "notes",
    ],
    stories: [
      {
        id: "PART-DECIDE-S", level: "simple", requirementIds: ["PART-DECIDE-1", "PART-DECIDE-2", "PART-DECIDE-3", "PART-DECIDE-4"],
        statement: "As a Simple user I create a poll, vote, close it and record the decision through visible controls.",
        test: { file: `${UX}/collective-decisions.spec.mjs`, contains: "PART-DECIDE simple:" },
      },
      {
        id: "PART-DECIDE-A", level: "advanced", requirementIds: ["PART-DECIDE-1", "PART-DECIDE-2", "PART-DECIDE-4"],
        statement: "As an Advanced user I run the poll/decision flow with extra room surfaces present.",
        test: { file: `${UX}/collective-decisions.spec.mjs`, contains: "PART-DECIDE advanced:" },
      },
      {
        id: "PART-DECIDE-E", level: "expert", requirementIds: ["PART-DECIDE-1", "PART-DECIDE-4"],
        statement: "As an Expert user the same decision controls work with substrate surfaces present.",
        test: { file: `${UX}/collective-decisions.spec.mjs`, contains: "PART-DECIDE expert:" },
      },
    ],
  },
  {
    id: "settings-presentation",
    title: "Settings & presentation",
    justification:
      "Experience and appearance are presentation controls, not capabilities. Settings is the single discoverable owner of those choices and identity actions; its modal must visibly open/close (X, Escape, backdrop, Save), Save must be an explicit commit with visible failure/retry, and preference writes must use versioned records with a cross-tab lease/LWW rule so presentation state cannot silently corrupt.",
    requirements: [
      { id: "PART-SET-1", text: "Gear opens the modal; X, Escape and backdrop hide it visibly, restore focus, and remove the keydown listener; card clicks stay open." },
      { id: "PART-SET-2", text: "A clearly labelled Save settings button commits Experience/Appearance and closes only on success; failure is visible and retryable; chooser persists." },
      { id: "PART-SET-3", text: "Every control works at its level and persists across reload: tier, appearance, packs, show-all, room suggestion, identity buttons." },
      { id: "PART-SET-4", text: "Preferences use versioned records, legacy migration/quarantine/newer policy, cross-tab lease or declared LWW, and pre-paint parity; tier/style change presentation only." },
    ],
    surfaces: ["settings", "macros", "editor"],
    stories: [
      {
        id: "PART-SET-S", level: "simple", requirementIds: ["PART-SET-1", "PART-SET-2", "PART-SET-3", "PART-SET-4"],
        statement: "As a Simple user I open Settings, change presentation, press Save and the modal closes and persists across reload; X/Escape/backdrop also close.",
        test: { file: `${UX}/settings-presentation.spec.mjs`, contains: "PART-SET simple:" },
      },
      {
        id: "PART-SET-A", level: "advanced", requirementIds: ["PART-SET-1", "PART-SET-2", "PART-SET-3"],
        statement: "As an Advanced user I toggle packs and appearance and reopen Settings with choices retained.",
        test: { file: `${UX}/settings-presentation.spec.mjs`, contains: "PART-SET advanced:" },
      },
      {
        id: "PART-SET-E", level: "expert", requirementIds: ["PART-SET-1", "PART-SET-2", "PART-SET-4"],
        statement: "As an Expert user all Experience/Appearance controls remain available with identical Save/close and persistence.",
        test: { file: `${UX}/settings-presentation.spec.mjs`, contains: "PART-SET expert:" },
      },
    ],
  },
  {
    id: "durability-recovery",
    title: "Room durability & recovery",
    justification:
      "No server holds room facts, so browser records are the durable copy: reload restores rooms, transcript, decisions and settings; corrupt values are quarantined rather than silently empty; newer records are preserved read-only; concurrent tabs follow the lease/LWW rule; reconnect resumes without ghost or duplicate state.",
    requirements: [
      { id: "PART-DUR-1", text: "Reload restores active/joined rooms, names, transcript, decision state and settings." },
      { id: "PART-DUR-2", text: "Corrupt data is quarantined beside its key; unknown-newer records are preserved read-only." },
      { id: "PART-DUR-3", text: "Preference writes use the cross-tab lease/LWW rule with visible failure." },
      { id: "PART-DUR-4", text: "Reconnect/rejoin preserves accepted content without duplicate messages or decisions." },
    ],
    surfaces: ["tabs", "chat", "settings"],
    stories: [
      {
        id: "PART-DUR-S", level: "simple", requirementIds: ["PART-DUR-1", "PART-DUR-4"],
        statement: "As a Simple user I reload and my room, name, chat, poll and settings remain and I can reconnect.",
        test: { file: `${UX}/durability-recovery.spec.mjs`, contains: "PART-DUR simple:" },
      },
      {
        id: "PART-DUR-A", level: "advanced", requirementIds: ["PART-DUR-1", "PART-DUR-2"],
        statement: "As an Advanced user room records and settings survive reload and corrupt storage is quarantined visibly.",
        test: { file: `${UX}/durability-recovery.spec.mjs`, contains: "PART-DUR advanced:" },
      },
      {
        id: "PART-DUR-E", level: "expert", requirementIds: ["PART-DUR-1", "PART-DUR-2", "PART-DUR-3"],
        statement: "As an Expert user durability applies across records and preference writes with newer schemas preserved read-only.",
        test: { file: `${UX}/durability-recovery.spec.mjs`, contains: "PART-DUR expert:" },
      },
    ],
  },
];
