// manifest.ts — the state-owner / persisted-record / UI-surface manifest.
//
// Every migrated owner, versioned record and registered UI surface is listed
// here with its class, scope, storage unit, and evidence locators. Entries are
// added as domains migrate; legacy areas stay covered by the gap register until
// then. Check `state-manifest` validates internal consistency and locators.

import type { SpecManifest } from "./types.js";

const STATE_TEST = "packages/browser/test/state";

export const MANIFEST: SpecManifest = {
  stateOwners: [
    {
      id: "polls",
      file: "packages/browser/src/state/owners/poll-store.ts",
      cell: "polls",
      scope: "per-room",
      stateClass: "authoritative-domain",
      records: ["qos.polls"],
      surfaces: ["poll-card", "poll-sidebar"],
    },
    {
      id: "note-ledger",
      file: "packages/browser/src/state/persist/note-ledger.ts",
      cell: "note-ledger",
      scope: "per-room",
      stateClass: "persisted-replica",
      records: ["qos.note-ledger"],
    },
    {
      id: "signing-authority",
      file: "packages/browser/src/chain/authority.ts",
      cell: "signing-authority",
      scope: "per-browser",
      stateClass: "persisted-replica",
      records: ["qos.signing-authority"],
    },
    {
      id: "transport-outbox",
      file: "packages/browser/src/transport/outbox.ts",
      cell: "transport-outbox",
      scope: "per-browser",
      stateClass: "persisted-replica",
      records: ["qos.transport-outbox"],
    },
    {
      id: "room-collections",
      file: "packages/browser/src/state/persist/room-collections.ts",
      cell: "room-collections",
      scope: "per-room",
      stateClass: "persisted-replica",
      records: [
        "qos.lemmas", "qos.groups", "qos.retracted", "qos.chat", "qos.estimate", "qos.delegations",
        "qos.ignored-sync", "qos.channel-subs", "qos.dyncap-chains",
        "qos.library-ledger", "qos.wiki-ledger",
      ],
    },
    {
      id: "settings-preferences",
      file: "packages/browser/src/state/owners/settings-preferences.ts",
      cell: "settings-preferences",
      scope: "per-browser",
      stateClass: "persisted-replica",
      records: ["qos.experience", "qos.appearance"],
      surfaces: ["settings"],
    },
    {
      id: "settings-view",
      file: "packages/browser/src/state/domains/settings.ts",
      cell: "settings-view",
      scope: "per-browser",
      stateClass: "ephemeral-ui",
      surfaces: ["settings"],
    },
  ],
  records: [
    {
      kind: "qos.polls",
      keyPattern: "qos-polls-*",
      version: 1,
      atomicUnit: "polls: poll definitions, options, ballots, results and reorder buffers for one room",
      ownerFile: "packages/browser/src/state/owners/poll-store.ts",
      locator: {
        file: "packages/browser/src/state/domains/polls.ts",
        contains: "export function pollRecordSpec(",
      },
    },
    {
      kind: "qos.note-ledger",
      keyPattern: "qos-note-ledger-*",
      version: 1,
      atomicUnit: "notes ledger: issued currencies, held notes, receipts, redemptions, known currencies, series/accepted terms, locks for one room",
      ownerFile: "packages/browser/src/state/persist/note-ledger.ts",
      locator: {
        file: "packages/browser/src/state/persist/note-ledger.ts",
        contains: "export function noteLedgerRecordSpec(",
      },
    },
    {
      kind: "qos.signing-authority",
      keyPattern: "qos-signing-authority",
      version: 2,
      atomicUnit: "signing authority: key material and durable nonce reservations for one browser",
      ownerFile: "packages/browser/src/chain/authority.ts",
      locator: {
        file: "packages/browser/src/chain/authority.ts",
        contains: "export function authorityRecordSpec(",
      },
    },
    {
      kind: "qos.transport-outbox",
      keyPattern: "qos-transport-outbox-*",
      version: 1,
      atomicUnit: "transport outbox: accepted unsent sealed frames for one browser identity",
      ownerFile: "packages/browser/src/transport/outbox.ts",
      locator: {
        file: "packages/browser/src/transport/outbox.ts",
        contains: "export function outboxRecordSpec(",
      },
    },
    {
      kind: "qos.experience",
      keyPattern: "qos-experience",
      version: 1,
      atomicUnit: "experience preference: tier, advanced pack overrides and show-all-commands for one browser",
      ownerFile: "packages/browser/src/state/owners/settings-preferences.ts",
      locator: {
        file: "packages/browser/src/state/persist/settings-records.ts",
        contains: "export function experiencePreferenceSpec(",
      },
    },
    {
      kind: "qos.appearance",
      keyPattern: "qos-appearance",
      version: 1,
      atomicUnit: "appearance preference: style, follow-experience flag and colour scheme for one browser",
      ownerFile: "packages/browser/src/state/owners/settings-preferences.ts",
      locator: {
        file: "packages/browser/src/state/persist/settings-records.ts",
        contains: "export function appearancePreferenceSpec(",
      },
    },
    ...[
      ["qos.lemmas", "qos-lemmas-*", "export const lemmasRecordSpec", "lemmas: name → entry for one room"],
      ["qos.groups", "qos-groups-*", "export const groupsRecordSpec", "groups: groupId → group for one room"],
      ["qos.retracted", "qos-retracted-*", "export const retractedRecordSpec", "retraction tombstones for one room"],
      ["qos.chat", "qos-chat-*", "export const chatRecordSpec", "chat transcript projection for one room"],
      ["qos.estimate", "qos-estimate-*", "export const estimateRecordSpec", "estimate round for one room"],
      ["qos.delegations", "qos-delegations-*", "export const delegationsRecordSpec", "delegated tasks and decisions for one room"],
      ["qos.ignored-sync", "qos-ignored-sync-*", "export const ignoredSyncRecordSpec", "probe ignored-for-sync peers for one room"],
      ["qos.channel-subs", "qos-channel-subs-*", "export const channelSubsRecordSpec", "channel subscriptions for one room"],
      ["qos.dyncap-chains", "qos-dyncap-chains-*", "export const dyncapChainsRecordSpec", "dyncap TOFU chains for one room"],
      ["qos.library-ledger", "qos-library-ledger-*", "export function libraryRecordSpec(", "library: index, held hashes and holder-seen times for one room"],
      ["qos.wiki-ledger", "qos-wiki-ledger-*", "export function wikiRecordSpec(", "wiki: pages and merge proposals for one room"],
    ].map(([kind, keyPattern, literal, atomicUnit]) => ({
      kind,
      keyPattern,
      version: 1,
      atomicUnit,
      ownerFile: "packages/browser/src/state/persist/room-collections.ts",
      locator: { file: "packages/browser/src/state/persist/room-collections.ts", contains: literal },
    })),
  ],
  surfaces: [
    {
      id: "poll-card",
      ownerFile: "packages/browser/src/ui/polls.ts",
      projection: {
        file: "packages/browser/src/ui/polls.ts",
        contains: "export function projectPollCard(",
      },
      scenarios: [
        { file: `${STATE_TEST}/poll-surface.test.mjs`, contains: "open approval card projection carries badges" },
        { file: `${STATE_TEST}/poll-surface.test.mjs`, contains: "closed poll projects winner" },
        { file: `${STATE_TEST}/poll-surface.test.mjs`, contains: "projection is pure and renders one snapshot" },
      ],
    },
    {
      id: "poll-sidebar",
      ownerFile: "packages/browser/src/ui/polls.ts",
      projection: {
        file: "packages/browser/src/ui/polls.ts",
        contains: "export function projectPollSidebar(",
      },
      scenarios: [
        { file: `${STATE_TEST}/poll-surface.test.mjs`, contains: "sidebar projection orders newest first" },
        { file: `${STATE_TEST}/poll-surface.test.mjs`, contains: "projection is pure and renders one snapshot" },
      ],
    },
    ...[
      ["peers", "export function projectPeers("],
      ["lemmas", "export function projectLemmas("],
      ["notes", "export function projectNotes("],
      ["library", "export function projectLibrary("],
      ["groups", "export function projectGroups("],
      ["macros", "export function projectMacros("],
      ["wiki", "export function projectWiki("],
      ["tabs", "export function projectTabs("],
      ["chat", "export function projectChat("],
      ["composer", "export function projectComposer("],
      ["estimate-card", "export function projectEstimateCard("],
      ["decide-card", "export function projectDecideCard("],
      ["wiki-card", "export function projectWikiCard("],
      ["group-card", "export function projectGroupCard("],
      ["issue-card", "export function projectIssueCard("],
      ["call-bar", "export function projectCallBar("],
      ["editor", "export function projectEditor("],
      ["palette", "export function projectPalette("],
    ].map(([id, literal]) => ({
      id,
      ownerFile: "packages/browser/src/ui/surfaces.ts",
      projection: { file: "packages/browser/src/ui/surfaces.ts", contains: literal },
      scenarios: [
        { file: `${STATE_TEST}/surfaces.test.mjs`, contains: "every registered surface projects empty, populated, loading, and failed snapshots" },
        { file: `${STATE_TEST}/surfaces.test.mjs`, contains: "appearance styles/schemes affect only style hooks; tiers affect only declared visibility" },
      ],
    })),
    {
      id: "settings",
      ownerFile: "packages/browser/src/ui/surfaces.ts",
      projection: { file: "packages/browser/src/ui/surfaces.ts", contains: "export function projectSettings(" },
      scenarios: [
        { file: `${STATE_TEST}/surfaces.test.mjs`, contains: "every registered surface projects empty, populated, loading, and failed snapshots" },
        { file: "packages/browser/test/ux/settings-presentation.spec.mjs", contains: "PART-SET simple:" },
        { file: "packages/browser/test/ux/settings-presentation.spec.mjs", contains: "PART-SET advanced:" },
        { file: "packages/browser/test/ux/settings-presentation.spec.mjs", contains: "PART-SET expert:" },
      ],
    },
  ],
};
