#!/usr/bin/env node
// QuantumOS room-agent daemon — a generalized, trust-governable member.
//
// A persistent peer that joins a room as a FULL MEMBER (stable cap:peer + dyncap
// identity), watches presence + the message stream, and posts *measured* nudges
// according to its --role. The facilitator is one role; `scribe` and `greeter`
// show the generality. It has NO special authority: it only posts `chat`; the
// group decides. Because it is an ordinary trust-weighted peer, the room can
// `/gov trust` it up or `/gov censure` it down (full trust integration: see PR B).
//
// MULTIPLE AGENTS IN ONE ROOM: agents tag their `name` envelope with their role,
// so they recognize each other and (a) elect a single LEAD for each shared
// proactive duty — only the lowest-peerId agent that performs a duty acts, so N
// agents don't all greet — and (b) count their posts COLLECTIVELY against the
// human fair-share, so adding agents can't inflate the budget.
//
// MEASURED DISRUPTION is the whole point: a global post budget per window, a
// minimum gap between posts, per-behaviour cooldowns, a collective fair-share vs
// the humans, and "quiet by default — only speak on a clear signal".
//
// Reuses the qos-cli transport/identity exactly like qos-daemon.mjs.
// State (stable identity + who-we've-greeted) lives under --state.

import fs from "node:fs";
import path from "node:path";
import { realpathSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { QOSPeer } from "./qospeer.mjs";
import { openRoomMemory, MEMORY_SIGNED_KINDS } from "./room-memory.mjs";
import { createFileOutbox } from "./outbox.mjs";
import { historyForSync, loadPersistedChat } from "./chat-history.mjs";
import { generateCapability, validateCapability, parseTwists,
         achievesZfa, achievesZfaPairwise, signedAction, CENSUS_ADMITTED } from "./zfa.mjs";
import { newDynCapState, signEnvelope, serializeState, deserializeState } from "./dyncap.mjs";
import { makeAdvisor } from "./facilitator-advisor.mjs";
import { lemmaRating, RatingSwitch, ratingEnvelope } from "./bot-ratings.mjs";
import { loadProvider } from "./ai-providers/index.mjs";
import { loadSkill, listSkills, standardSkills } from "./skills.mjs";
import { answerFromKnowledge, VOLUNTARY_CHARTER_NOTICE } from "./facilitator-faq.mjs";
import { createGameRecorder, compactForPrompt, trustWeightsFromGroups } from "./game-log.mjs";
import { ROLES, DEFAULT_ROLE, PERSON_ROLE, resolveRole, personRole, dutiesOf, attendOf } from "./agent-roles.mjs";
import { mentionContext } from "./mentions.mjs";
import { loadPersonaSource, personaWithSource } from "./persona-source.mjs";
import { VisitorMemory, splitRemember, withApprovedMemories } from "./visitor-memory.mjs";
import { trustLevels, discreditedMembers, isMember, groupHasRatings, countsByTrust, normalizeGroup, TRUST_MAX } from "./gov.mjs";
import { MACROS } from "./rholang-macros.mjs";
import { DEFAULT_CONFIG as REV_DEFAULT_CONFIG, revAddressOf, deployTerm as revDeployTerm } from "./rholang-client.mjs";
import { createFaucetServer } from "./faucet-http.mjs";
import { createForkHost } from "./fork-host.mjs";
import { createAgentRoleGrants } from "./agent-role-grants.mjs";
import { ROLE_OPERATIONS } from "../../packages/browser/src/agent-role-wire.mjs";
import { createOwnerTasks } from "./owner-tasks.mjs";
import { spawn, spawnSync } from "node:child_process";

const DEFAULT_SIGNAL = "wss://quantum-os-signaling.onrender.com";
// "name" is always signed. When this agent carries the room's memory
// (--persist), the state it re-serves must be signed too or receiving peers
// will not trust it — see MEMORY_SIGNED_KINDS in room-memory.mjs.
const SIGNED_KINDS = new Set(["name", "sync-chat", "rating-publish"]);
const PERSIST_SIGNED_KINDS = new Set(["name", "sync-chat", "rating-publish", ...MEMORY_SIGNED_KINDS]);

const USAGE = `qos agent — measured, trust-governable room-agent daemon

Usage:
  node agent.mjs --room <cap:room:… | room-URL> [--role facilitator] [options]

Options:
  --room <cap|url>   Room capability token or a quantum-os URL (#room=…).
  --room-fd <n>      Read one capability from a pipe fd instead (no bearer cap in argv).
  --role <r>         Agent role: ${[...Object.keys(ROLES), PERSON_ROLE].join(", ")} (default: ${DEFAULT_ROLE}).
                     \`observer\` records live games: \`/observer start <label> [payoffs a,b,c,d]
                     [stag=…] [hare=…] [predict: …]\` … \`/observer stop\` → games/<ts>-<label>.json
                     (+ .events.jsonl raw); \`/observer summarize\` writes the AI summary (--ai).
  --name <s>         Display name (default: the role name).
  --person <name>    With --role person: whose bot this is ("Ann Smith"). It speaks
                     only from its --source files, answers to /<first name>
                     (or --cmd), and is named <first name>bot unless --name.
                     How to write the story it speaks from: MyBot.md in
                     rhovision-org/quantum-logical-framework.
  --cmd <c>          With --role person: the command it answers to.
  --signal <url>     Signaling server (default: ${DEFAULT_SIGNAL}).
  --state <dir>      State directory (default: ./.qos-agent).
  --no-rate          Don't publish ratings (#484 step 11). Ratings are on by
                     default: a bot rates as freely as a person unless its owner
                     says otherwise, here or with
                     /agent rate off (--rate turns it back on). Today it rates
                     each lemma against QLF's closure, saying why.
  --persist [dir]    Carry the room's memory: persist lemmas/currencies/series/
                     gov/transcript and re-serve them to every joiner, the duty
                     qos-daemon.mjs performs standalone. Costs one fewer peer
                     against the signaling room-size ceiling. Defaults to --state.
  --budget <n>       Max posts per 5-min window (default: 4).
  --silent-min <m>   Minutes of silence before soliciting a quiet member (default: 6).
  --quiet            Less assertive (halves budget, longer cooldowns).
  --active           More assertive (raises budget, shorter cooldowns).
  --ai               Enable the AI advisor (stimulate + disagreement-synthesis + ask).
  --ai-backend <b>   The AI provider plugin (ai-providers/README.md):
                     openai (OPENAI_API_KEY), ollama (OLLAMA_BASE_URL), or
                     custom (QOS_AI_BASE_URL and optional QOS_AI_API_KEY).
                     anthropic (default; alias api) — ANTHROPIC_API_KEY, pay as you go;
                     claude-code (alias claude) — the local \`claude\` CLI, your Claude
                       plan, no API key (must be installed + logged in);
                     deepseek — DEEPSEEK_API_KEY;
                     or a path to your own provider plugin (.mjs).
                     Keys are read from this machine's environment only.
  --about <url>      Link to the room's about page, shown in intro/help
                     (default: the QuantumOS MyRoom page).
  --turn             Fetch a TURN relay (GET /turn). Off by default — the agent
                     is data-only and reaches peers over the flood relay, so a
                     relay only adds ICE-candidate traffic through signaling.
                     Turn on only if this agent must span a NAT boundary itself.
  --skill <s>        An activity skill (a game, a format): the rules and context the
                     AI follows, as a Markdown file — a built-in name (${listSkills().join(", ") || "none"})
                     or a path to your own .md (skills/README.md). Repeatable or
                     comma-separated. Players use \`/<cmd> play <move>\`. Needs --ai.
  --source <s>       A file path or http(s) URL whose text grounds the role's
                     persona; repeatable (the jim role defaults to Jim's
                     MyStory.md and his website's pages; a person bot has none).
                     Read at startup and cached in --state for when it can't
                     be. A source in a private GitHub repo is read with the
                     token in QOS_SOURCE_TOKEN (sent to GitHub hosts only).
  --add-source <s>   Like --source, but added to the role's default sources
  --addressed-only   For a role that answers everyone (jim), answer only when addressed
                     instead of replacing them; repeatable.
  --fork-of <id>     Set by a fork grant when this agent is a copy started for
                     another room (fork-host.mjs). A copy gives no grants itself.
                     The owner capability comes from QOS_AGENT_OWNER (env), set by
                     the line /agent add copies — never on the command line.
                     Under a supervisor (systemd) also set QOS_AGENT_SUPERVISED=1:
                     /agent update and /agent restart then exit non-zero so the
                     unit restarts the agent with the new code.
  --ai-model <m>     Model. Defaults: anthropic claude-haiku-4-5-20251001;
                     claude-code the CLI's configured model; deepseek deepseek-chat.
  --key <hex>        TEST-SYSTEM ONLY: a secp256k1 REV deploy key (64 hex
                     chars). Activates \`/<role> faucet [address]\`, which
                     sends a fixed amount of TEST REV to a REV address on
                     request. This agent then HOLDS A SIGNING KEY IN MEMORY —
                     a deliberate exception to "an agent never holds a key"
                     (see rholang-agent.mjs). Never use a key with real value.
  --faucet-http <port>
                     Also serve the faucet over HTTP (needs --key):
                     POST /faucet {"address"} or GET /faucet?address=… →
                     the same transfer. For a wallet that cannot join the
                     room. Rate-limited — one grant per address per day,
                     5 per client per hour — because unlike the room command
                     a port is reachable by anyone. Behind a TLS proxy
                     (X-Forwarded-For is honoured); a wallet calls
                     https://<host>/faucet.
  --rnode <url>      The rnode the faucet deploys to (default: rholang-
                     client.mjs's — https://testnet.rhobot.net). The same
                     key holds REV separately on every chain, so a faucet
                     for the playground and one for testnet are two
                     facilitators with two --rnode values. On the node's
                     own host, http://127.0.0.1:40403 skips the proxy.
  --verbose          Log every inbound message + suppressed nudges.
  --help, -h         Show this help.

Run several with different --role (and distinct --state dirs) in one room; they
de-conflict shared duties automatically. Say \`/<role>\` (e.g. \`/facil\`, \`/scribe\`)
or "anyone here?" and the agent replies. It is a full trust-weighted member: the room
governs its voice via \`/gov trust\` / \`/gov censure\` (it posts up to its trust level
per window, one rung below a same-rated human; \`/<role> trust\` shows its standing, \`/<role> health\` its diagnostics).
Runs until Ctrl-C.`;

export function parseArgs(argv) {
  const a = { signal: DEFAULT_SIGNAL, verbose: false };
  for (let i = 0; i < argv.length; i++) {
    const x = argv[i];
    if (x === "--room") a.room = argv[++i];
    else if (x === "--room-fd") a.roomFd = Number(argv[++i]);
    else if (x === "--role") a.role = argv[++i];
    else if (x === "--name") a.name = argv[++i];
    else if (x === "--signal") a.signal = argv[++i];
    else if (x === "--state") a.state = argv[++i];
    else if (x === "--persist") a.persist = argv[++i] ?? "";
    else if (x === "--rate") a.rate = true;
    else if (x === "--no-rate") a.rate = false;
    else if (x === "--budget") a.budget = Number(argv[++i]);
    else if (x === "--silent-min") a.silentMin = Number(argv[++i]);
    else if (x === "--quiet") a.quiet = true;
    else if (x === "--active") a.active = true;
    else if (x === "--ai") a.ai = true;
    else if (x === "--ai-backend") a.aiBackend = argv[++i];
    else if (x === "--ai-model") a.aiModel = argv[++i];
    else if (x === "--skill") (a.skills ??= []).push(...String(argv[++i] ?? "").split(",").map((v) => v.trim()).filter(Boolean));
    else if (x === "--about") a.about = argv[++i];
    else if (x === "--source") (a.sources ??= []).push(argv[++i]);
    else if (x === "--add-source") (a.addSources ??= []).push(argv[++i]);
    else if (x === "--addressed-only") a.addressedOnly = true;
    else if (x === "--workdir") a.workdir = argv[++i];
    else if (x === "--person") a.person = argv[++i];
    else if (x === "--cmd") a.cmd = argv[++i];
    else if (x === "--turn") a.turn = true;
    else if (x === "--key") a.key = argv[++i];
    else if (x === "--faucet-http") a.faucetHttp = Number(argv[++i]);
    else if (x === "--rnode") a.rnode = argv[++i];
    else if (x === "--fork-of") a.forkOf = argv[++i];
    else if (x === "--verbose") a.verbose = true;
    else if (x === "--help" || x === "-h") a.help = true;
  }
  return a;
}

/** Split the model's play reply into what is posted and its private NOTE: lines. */
export function splitNotes(text) {
  const said = [], notes = [];
  for (const line of String(text ?? "").split("\n")) {
    const m = /^\s*\**NOTE\**\s*:\s*\**\s*(.*)$/i.exec(line);
    if (m) { if (m[1].trim()) notes.push(m[1].trim().slice(0, 400)); } else said.push(line);
  }
  return { said: said.join("\n").trim(), notes };
}

function extractRoomCap(s) {
  if (!s) return null;
  if (s.startsWith("cap:room:")) return s;
  const frag = s.includes("#") ? s.slice(s.indexOf("#") + 1) : s;
  const m = /room=([^&]+)/.exec(frag);
  if (m) { try { return decodeURIComponent(m[1]); } catch { return m[1]; } }
  return s.startsWith("cap:") ? s : null;
}

const readJSON = (p, fb) => { try { return JSON.parse(fs.readFileSync(p, "utf8")); } catch { return fb; } };
// Atomic: write a temp file in the same directory, then rename over the target.
// identity.json holds the dyncap seed — a crash mid-write leaves it truncated,
// readJSON falls back to null, and the daemon mints a FRESH identity: a forked
// dyncap chain against every peer's TOFU pin, and its `/gov trust` standing
// (keyed by peerId) silently gone.
const writeJSON = (p, o) => {
  const dir = path.dirname(p);
  fs.mkdirSync(dir, { recursive: true });
  const tmp = path.join(dir, `.${path.basename(p)}.${process.pid}.tmp`);
  fs.writeFileSync(tmp, JSON.stringify(o, null, 2));
  fs.renameSync(tmp, p);
};
const short = (id) => String(id ?? "").slice(0, 8);
const escapeRe = (s) => String(s).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

export async function run(args) {
  if (!args.help && args.roomFd !== undefined) {
    if (args.room || !Number.isInteger(args.roomFd) || args.roomFd < 3) {
      throw new Error("use either --room or a valid --room-fd (>= 3), not both");
    }
    // Pipe contents never enter argv or persistent room state. The parent closes its
    // write end immediately; readFileSync sees EOF and does not wait indefinitely.
    args.room = fs.readFileSync(args.roomFd, "utf8").trim();
  }
  if (args.help || !args.room) { console.log(USAGE); if (typeof process !== "undefined") process.exit(args.help ? 0 : 1); return; }

  let roleKey = (args.role ?? DEFAULT_ROLE).toLowerCase();
  let role;
  if (roleKey === PERSON_ROLE) {
    // A bot for one person: built from --person, grounded only in --source.
    try { role = personRole({ person: args.person, cmd: args.cmd, name: args.name }); }
    catch (e) { console.error(`[agent] ${e.message}`); process.exit(1); return; }
    if (!args.sources?.length) { console.error(`[agent] --role person needs at least one --source: the story the bot speaks from`); process.exit(1); return; }
    roleKey = role.cmd;   // announced as its own command, so /<cmd> reaches it from a browser
  } else role = resolveRole(roleKey);
  if (!role) { console.error(`[agent] unknown --role "${args.role}". Known: ${[...Object.keys(ROLES), PERSON_ROLE].join(", ")}`); process.exit(1); return; }
  const CMD = role.cmd;                                   // command prefix, e.g. "facil"
  // Answer every visitor's message, not only when addressed (role.answerAll; --addressed-only turns it off).
  const answerAll = !!role.answerAll && !args.addressedOnly;
  const ABOUT_URL = args.about ?? "https://github.com/rhovision-org/quantum-os/blob/main/MyRoom.md";
  const TAG = `[${CMD}]`;                                 // log tag
  const aliases = [...new Set([CMD, role.name])];         // command spellings, e.g. facil|facilitator
  const aliasAlt = aliases.map(escapeRe).join("|");
  // Accept one or two leading slashes: `//facil` is how a user escapes a
  // leading `/` in some clients, and it can reach the room as literal text.
  const cmdRe = new RegExp(`^/{1,2}(?:${aliasAlt})\\b\\s*(\\w+)?`, "i");
  const askStripRe = new RegExp(`^/{1,2}(?:${aliasAlt})\\s+ask\\b\\s*`, "i");
  const rememberStripRe = new RegExp(`^/{1,2}(?:${aliasAlt})\\s+(?:remember|tell)\\b\\s*`, "i");
  const optStripRe = new RegExp(`^/{1,2}(?:${aliasAlt})\\s+(?:optimize|opt)\\b\\s*`, "i");
  const chairStripRe = new RegExp(`^/{1,2}(?:${aliasAlt})\\s+(?:chair|deliberate)\\b\\s*`, "i");
  const gameStartStripRe = new RegExp(`^/{1,2}(?:${aliasAlt})\\s+(?:start|record|begin)\\b\\s*`, "i");
  const playStripRe = new RegExp(`^/{1,2}(?:${aliasAlt})\\s+(?:play|move)\\b\\s*`, "i");
  const useStripRe = new RegExp(`^/{1,2}(?:${aliasAlt})\\s+(?:use|activity)\\b\\s*`, "i");
  const rulesStripRe = new RegExp(`^/{1,2}(?:${aliasAlt})\\s+rules\\b\\s*`, "i");
  const faucetStripRe = new RegExp(`^/{1,2}(?:${aliasAlt})\\s+faucet\\b\\s*`, "i");
  const bareNameRe = new RegExp(`^(?:${aliasAlt})\\??$`, "i");
  const anyoneHereRe = new RegExp(`\\b(any\\s?(one|body)|${aliasAlt})\\b[^?]*\\b(here|there|around|online|present|listening)\\b\\??`, "i");
  const greetingRe = /^(hi|hello|hey|hiya|yo|howdy|gm|good\s+(morning|afternoon|evening))[\s!,.]*(all|everyone|folks|there|y'?all)?[\s!,.]*$/;

  const roomId = extractRoomCap(args.room);
  if (!roomId || !roomId.startsWith("cap:room:")) { console.error(`${TAG} could not parse cap:room: from --room`); process.exit(1); return; }
  if (!validateCapability(roomId)) console.warn(`${TAG} warning: room token failed ZFA validation (continuing)`);

  // ---- measured-disruption policy (tunable; --quiet / --active shift it) ----
  // A bad or valueless numeric flag (`--budget abc`, or `--budget` as the last argv)
  // parses to NaN, and NaN silently disables whatever it gates rather than erroring:
  // `postLog.length < NaN` is false, so the agent would hold EVERY nudge forever while
  // looking healthy. Reject it at startup instead.
  const numOpt = (v, flag, min) => {
    if (v === undefined) return undefined;
    if (!Number.isFinite(v) || v < min) { console.error(`${TAG} --${flag} needs a number >= ${min} (got "${v}")`); process.exit(1); }
    return v;
  };
  const budgetOpt = numOpt(args.budget, "budget", 1);
  const silentOpt = numOpt(args.silentMin, "silent-min", 1);
  const scale = args.quiet ? 1.6 : args.active ? 0.6 : 1.0;     // cooldown multiplier
  const WINDOW_MS   = 5 * 60_000;
  const MAX_POSTS   = Math.max(1, Math.round((budgetOpt ?? (args.quiet ? 2 : args.active ? 6 : 4))));
  const MIN_GAP_MS  = Math.round(20_000 * scale);
  const SILENT_MS   = Math.max(60_000, Math.round((silentOpt ?? 6) * 60_000));
  const GREET_DELAY_MS = 4_000;
  const ACTIVE_MS   = 4 * 60_000;
  const DOMINATE_FRAC = 0.6, DOMINATE_MIN = 6;
  const CD = { greet: 0, name: 0, silent: Math.round(10 * 60_000 * scale), dominate: Math.round(8 * 60_000 * scale), discrepancy: Math.round(5 * 60_000 * scale), verify: Math.round(3 * 60_000 * scale), stimulate: Math.round(12 * 60_000 * scale), synthesize: Math.round(9 * 60_000 * scale) };
  const TICK_MS = 30_000;
  const LULL_MS = Math.round(2 * 60_000 * scale);
  const CHAT_RETAIN_MS = 15 * 60_000;

  // ---- TEST REV faucet (opt-in via --key; see rholang-client.mjs's TRUST NOTE) ----
  // A fixed amount, no rate limit (test systems only, by design — see CLAUDE.md).
  // Bad hex is rejected loudly at startup (like numOpt above): a faucet that
  // silently never sends because the key never parsed would just look broken.
  // The vault counts in dust (1 REV = 10^8 dust — wallet.txt, the node's own
  // faucet and r-wallet all use it); the macro's `amount` is dust too. This
  // used to pass 10n straight through, i.e. 10 dust while saying "10 REV".
  const FAUCET_REV = 10n;
  const DUST_PER_REV = 100_000_000n;
  const FAUCET_AMOUNT = FAUCET_REV * DUST_PER_REV;   // what actually moves
  let facilKey = null, facilAddr = null;
  if (args.key) {
    const k = String(args.key).trim().replace(/^0x/, "");
    if (!/^[0-9a-fA-F]{64}$/.test(k)) { console.error(`${TAG} --key needs 64 hex chars (a secp256k1 private key), got ${k.length}`); process.exit(1); }
    try { facilAddr = revAddressOf(k); } catch (e) { console.error(`${TAG} --key is not a valid secp256k1 key: ${e?.message ?? e}`); process.exit(1); }
    facilKey = k;
    console.log(`${TAG} TEST REV FAUCET ACTIVE — funding address ${facilAddr}. Fund it via scripts/localnet's genesis wallet, or a transfer; never point --key at a key holding real value.`);
  }
  const rnodeUrl = (args.rnode ?? REV_DEFAULT_CONFIG.url).replace(/\/+$/, "");
  if (args.rnode !== undefined && !/^https?:\/\//.test(rnodeUrl)) { console.error(`${TAG} --rnode needs an http(s) URL, got ${args.rnode}`); process.exit(1); }
  if (facilKey) console.log(`${TAG} faucet deploys to ${rnodeUrl} — the key's REV on THAT chain is what it hands out`);
  const revCfg = () => ({ ...REV_DEFAULT_CONFIG, url: rnodeUrl, key: facilKey });
  // ONE function moves REV, for the room command and the HTTP endpoint alike.
  // A deterministic action — never the advisor's call (see handleFaucet).
  /** A REV balance, read without deploying. null when the node will not say. */
  async function revBalance(addr) {
    const term = `new return, revVault(\`rho:rchain:revVault\`), ret in {
  revVault!("getBalance", ${JSON.stringify(addr)}, *ret) | for (@r <- ret) { return!(r) }
}`;
    try {
      const res = await fetch(`${rnodeUrl}/api/explore-deploy`, {
        method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(term),
      });
      const j = JSON.parse(await res.text());
      if (typeof j === "string") return null;              // rnode reports an error as a bare string
      const e = (j.expr ?? [])[0];
      return e && typeof e.ExprInt === "number" ? e.ExprInt : null;
    } catch { return null; }
  }

  /** Did the deploy run, and did it error? Read from its own status, by signature. */
  async function deployRan(sig, tries = 12) {
    for (let i = 0; i < tries; i++) {
      await new Promise((r) => setTimeout(r, 4000));
      try {
        const j = await (await fetch(`${rnodeUrl}/api/v1/deploy-status/${sig}`)).json();
        if (j?.ProcessedWithError) {
          const e = j.ProcessedWithError.deployError ?? j.ProcessedWithError;
          return { ran: true, errored: true, why: JSON.stringify(e).slice(0, 200) };
        }
        if (j?.ProcessedWithSuccess) return { ran: true, errored: false };
      } catch { /* keep waiting */ }
    }
    return { ran: false, errored: false };
  }

  async function faucetSend(addr, grant = roleGrants.permit("faucet")) {
    if (!roleGrants.allows("faucet", grant)) return { ok: false, message: "No active sponsored faucet grant in this room." };
    // CONFIRM BY THE BALANCE, not by the deploy's return value.
    //
    // This used to read `out.value`, which rholang-client fetches from the
    // deployer key's REGISTRY RESULT SLOT — and that slot is not written on
    // every node (measured: a ProcessedWithSuccess deploy left it empty on the
    // rebuilt playground). `$transfer` answers on `return`, not on
    // `rho:rchain:deployId`, so there was nothing to read either way and
    // `confirmed` could never be true however long it waited. Every successful
    // transfer was reported as "couldn't confirm", which reads like failure and
    // invites a retry — and the retries are what actually happened.
    //
    // So: ask the chain the question the user is really asking. Did the
    // recipient's balance go up?
    const before = await revBalance(addr);
    const term = MACROS.transfer.expand({ amount: FAUCET_AMOUNT, to: addr });
    if (!roleGrants.allows("faucet", grant)) return { ok: false, message: "The faucet grant expired or was revoked." };
    const out = await revDeployTerm(revCfg(), term, { waitAttempts: 0, canSubmit: () => roleGrants.allows("faucet", grant) });
    if (!out.ok) return { ok: false, message: String(out.message ?? "") };

    const fate = await deployRan(out.sig);
    if (fate.errored) return { ok: false, message: `it ran and errored: ${fate.why}` };

    if (before !== null) {
      for (let i = 0; i < 8; i++) {
        const now = await revBalance(addr);
        if (now !== null && now > before) {
          return { ok: true, confirmed: true, balance: now, deployId: out.sig };
        }
        await new Promise((r) => setTimeout(r, 4000));
      }
    }
    // The deploy is in a block and did not error, so the REV is on its way even
    // if the read has not caught up. Say which of those two things we know.
    return { ok: true, confirmed: false, ran: fate.ran, deployId: out.sig };
  }
  if (args.faucetHttp !== undefined) {
    if (!Number.isInteger(args.faucetHttp) || args.faucetHttp <= 0) { console.error(`${TAG} --faucet-http needs a port number`); process.exit(1); }
    if (!facilKey) { console.error(`${TAG} --faucet-http needs --key — there is no faucet to serve without one`); process.exit(1); }
  }

  let aiProvider = null;
  if (args.ai) {
    try { aiProvider = await loadProvider(args.aiBackend || "anthropic"); }
    catch (e) { console.error(`${TAG} ${e?.message ?? e}`); process.exit(1); return; }
  }
  // Skills: every agent has the standard set (skills/*.md) available; --skill
  // adds your own and makes it the active activity. Only active skills' rules
  // ride in the prompt — the rest are named, so the room can pick one with
  // `/<cmd> use <name>`. Both arrays are mutated in place (the advisor reads them live).
  const availableSkills = standardSkills();
  const skills = [];   // active
  for (const spec of args.skills ?? []) {
    let k;
    try { k = loadSkill(spec); }
    catch (e) { console.error(`${TAG} ${e?.message ?? e}`); process.exit(1); return; }
    const at = availableSkills.findIndex((x) => x.name === k.name);
    if (at >= 0) availableSkills[at] = k; else availableSkills.push(k);
    if (!skills.some((x) => x.name === k.name)) skills.push(k);
  }
  if (skills.length && !args.ai) console.log(`${TAG} --skill ${skills.map((k) => k.name).join(",")} loaded, but without --ai I can only post the rules (\`/${CMD} rules\`), not play.`);
  // A role that speaks for a real person grounds its persona in that person's own
  // writing (persona-source.mjs). No readable source → it says so rather than guess.
  let persona = role.persona;
  const sourceSpecs = [...(args.sources?.length ? args.sources : [].concat(role.source ?? [])), ...(args.addSources ?? [])];
  if (sourceSpecs.length) {
    const label = role.sourceLabel ?? "source";
    let found = 0;
    for (const [i, spec] of sourceSpecs.entries()) {
      const src = await loadPersonaSource(spec, { cacheFile: path.join(args.state ?? "./.qos-agent", `persona-source-${i}.md`), log: console.log });
      if (!src) { console.log(`${TAG} persona source ${spec} unavailable — answering without it`); continue; }
      persona = personaWithSource(persona, src, label);
      found++;
      console.log(`${TAG} persona source: ${spec} (${src.from}, ${src.text.length} chars${src.truncated ? ", cut" : ""})`);
    }
    if (!found) persona = `${role.persona}\n\nYour source text could not be loaded this run, so you know nothing specific about the person's life: say so, and do not guess.`;
  }
  // What visitors tell a person-bot about the person waits on a review list;
  // only what the person approves (visitor-memory.mjs, on this machine) is read
  // into the persona, on every answer, so approving needs no restart.
  const visitorMem = role.visitorMemory ? new VisitorMemory(args.state ?? "./.qos-agent") : null;
  const basePersona = persona;
  if (visitorMem) persona = () => withApprovedMemories(basePersona, visitorMem);
  const advisor = makeAdvisor({ ai: args.ai, backend: args.aiBackend, provider: aiProvider, skills, skillIndex: availableSkills, model: args.aiModel, persona, roleName: role.name, cmd: CMD, faucetActive: !!facilKey, log: console.log });
  const aiFailure = () => advisor.lastError
    ? `The AI backend did not answer — ${advisor.lastError.slice(0, 240)}.`
    : "The AI backend did not answer.";

  // ---- identity (stable across restarts), mirroring qos-daemon.mjs ----
  const stateDir = args.state ?? "./.qos-agent";
  const roomHex = roomId.replace(/^cap:room:/, "");
  // ---- game recorder (the observer's instrument; available to every role) ----
  // Records every inbound envelope between `/<cmd> start` and `/<cmd> stop` to its own
  // events file — independent of whether any agent carries the room's memory — then
  // materializes the structured record. See game-log.mjs.
  let games = null;   // created once identity/peerNames exist (below)
  const identityPath = path.join(stateDir, "identity.json");
  const peersPath = path.join(stateDir, "rooms", roomHex, "peers.json");
  let identity = readJSON(identityPath, null);
  let dyncapState;
  if (identity?.peerId && identity?.dyncap) dyncapState = await deserializeState(JSON.stringify(identity.dyncap));
  if (!identity?.peerId || !dyncapState) {
    identity = { peerId: generateCapability("peer"), name: args.name ?? role.name, dyncap: null };
    dyncapState = await newDynCapState();
    identity.dyncap = JSON.parse(serializeState(dyncapState));
    writeJSON(identityPath, identity);
    console.log(`${TAG} new identity ${identity.peerId.slice(0, 18)}…`);
  } else console.log(`${TAG} loaded identity ${identity.peerId.slice(0, 18)}…`);
  const myName = args.name ?? identity.name ?? role.name;
  identity.name = myName;
  const saveIdentity = () => { identity.dyncap = JSON.parse(serializeState(dyncapState)); writeJSON(identityPath, identity); };

  const known = readJSON(peersPath, {});
  const saveKnown = () => writeJSON(peersPath, known);

  // ---- live room model (in-memory) ----
  const peerNames = new Map();     // peerId -> name
  const agents = new Map();        // peerId -> roleKey (other agents that announced themselves)
  const introduced = new Set();    // human peerIds we've self-introduced to this run (re-intro on reconnect)
  const present = new Set();       // peerIds with an open channel
  const spokeAt = new Map();
  const joinedAt = new Map();
  const chatLog = [];              // {peer, at} for all chats (rolling)
  const recentMsgs = [];           // {name, text, at, mentions?} for AI context (rolling)
  const invitedAt = new Map();     // peerId -> when somebody @named that person (#341)
  // Screen history for `/<cmd> list [n]` — every chat line and command result the
  // agent saw, oldest first, bounded by count (NOT time, unlike recentMsgs). A
  // scribe's whole job is the record; this is the room's scrollback for a peer
  // whose own browser can't scroll far enough (or joined late).
  const TRANSCRIPT_MAX = 600;
  const LIST_DEFAULT = 25, LIST_MAX = 500;
  const transcript = [];           // {name, text, at}
  const remember = (name, text) => {
    const t = String(text ?? "").replace(/\s+/g, " ").trim();
    if (!t) return;
    // Control commands addressed to this agent (`/<cmd> …`) and its replies to
    // them are lookup chatter, not room record — keep them out of the history.
    if (cmdRe.test(t)) return;
    transcript.push({ name, text: t.slice(0, 400), at: Date.now() });
    if (transcript.length > TRANSCRIPT_MAX) transcript.shift();
  };
  // The room's conversation as this agent heard it, verbatim, for a joiner
  // (`sync-chat`, the browser's own join handshake kind). A browser hands a
  // joiner only what it saw while it was there; an agent that has been in the
  // room longer — or that carries the room's memory on disk (--persist) — holds
  // what no browser present still has. The browser merges by author, text and
  // time, so this overlapping a browser's copy adds nothing twice.
  const HISTORY_MAX = 300;
  const chatHistory = [];          // {from, label, text, at}
  const heard = (from, label, text, at = Date.now()) => {
    if (typeof text !== "string" || !text || text.length > 8000) return;
    chatHistory.push({ from, label: label || undefined, text, at });
    if (chatHistory.length > HISTORY_MAX) chatHistory.shift();
  };
  const realName = (n) => (typeof n === "string" && n.trim()) ? n.trim() : null;   // "" / blank ⇒ no name
  const nameOf = (id) => realName(peerNames.get(id)) ?? realName(known[id]?.name) ?? short(id);
  const hasName = (id) => !!(realName(peerNames.get(id)) ?? realName(known[id]?.name));
  games = createGameRecorder({
    stateDir, roomHex, observer: { peerId: identity.peerId, name: myName }, nameOf,
    // trust weights from the persisted groups.json if this agent (or a co-located
    // memory carrier under the same state dir) holds one with ratings; else null
    weightsProvider: () => trustWeightsFromGroups(path.join(args.persist === "" ? stateDir : (args.persist ?? stateDir), "rooms", roomHex, "groups.json"), trustLevels, countsByTrust),
    log: (m) => console.log(`${TAG} ${m}`),
  });

  // ---- chaired deliberation (the single-leader `/<cmd> chair` mode) ----
  // The agent becomes the ONE neutral chair of a structured deliberation and walks the
  // room through six phases, recording a decision of record at closure. Best practice
  // (Jim's EIES finding): exactly one leader — a computer chair *or* a human leader,
  // never both (the two compete and stymie consensus). So when chairing, the agent IS
  // the single leader; `/<cmd> next` is a participant *readiness signal* the chair acts
  // on, not a second leader. Phase prompts/syntheses ride the un-throttled reply() path.
  const PHASES = ["define", "alternatives", "evaluate", "disagreements", "agreements", "closure"];
  const COLLECT_PHASES = PHASES.slice(0, 5);   // define..agreements gather input; closure finalizes
  const cap = (s) => String(s).charAt(0).toUpperCase() + String(s).slice(1);
  const PHASE_PROMPT = {
    define: (topic) => `🪑 **Deliberation: ${topic}**\nPhase 1 — *define*: what exactly are we deciding, and what's in scope? I'll chair (one leader, best practice); you all deliberate. Anyone: \`/${CMD} next\` when ready · \`/${CMD} cancel\` to stop.`,
    alternatives: () => `Phase 2 — *alternatives*: what are the options? Put candidates on the table — no judging yet. \`/${CMD} next\` when ready.`,
    evaluate: () => `Phase 3 — *evaluate*: weigh the options — pros, cons, and the criteria that matter. \`/${CMD} next\` when ready.`,
    disagreements: () => `Phase 4 — *disagreements*: where do we genuinely disagree? Name the cruxes. \`/${CMD} next\` when ready.`,
    agreements: () => `Phase 5 — *agreements*: what do we agree on? Let's converge. \`/${CMD} next\` to close and record the decision.`,
  };
  let chair = null;   // { topic, phaseIdx, phase, startedAt, phaseStartedAt, collected:{phase:[{name,text}]}, synthesis:{phase:str} }
  const chairStatusSuffix = () => chair ? ` · 🪑 deliberation in progress: **${chair.topic}** (phase *${chair.phase}*, ${(chair.collected[chair.phase]?.length ?? 0)} notes) — \`/${CMD} next\` / \`/${CMD} close\` / \`/${CMD} cancel\`.` : "";

  // ---- trust-governed membership (PR B) ----
  // The agent is an ordinary trust-weighted member: the room governs its voice via
  // the SAME liquid-trust primitives as humans. It ingests gov envelopes, computes
  // its own standing, and applies Jim's rule — operate at ONE LEVEL BELOW its actual
  // rating, at full power for that capped level. Concretely a rated agent posts up to
  // `min(configured budget, trustLevel)` per window (= a same-rated human's weight
  // 1+level, minus the one-level dock), 0 if censure-discredited (stand down). With no
  // ratings in its groups it runs at the configured budget (back-compat). Ingesting
  // unverified gov envelopes only ever throttles the agent's OWN voice (never exceeds
  // the operator's --budget ceiling), and the ⅔ censure quorum blocks lone griefers.
  const groups = new Map();    // groupId -> Group model (from gov envelopes / sync-gov)
  let standing = { governed: false, budget: MAX_POSTS, level: null, discredited: false };
  function computeStanding() {
    let governed = false, level = null, discredited = false;
    for (const g of groups.values()) {
      if (!isMember(g, identity.peerId) || !groupHasRatings(g)) continue;
      governed = true;
      const lv = trustLevels(g)[identity.peerId] ?? 0;
      if (level === null || lv > level) level = lv;
      if (discreditedMembers(g).includes(identity.peerId)) discredited = true;
    }
    if (!governed) return { governed: false, budget: MAX_POSTS, level: null, discredited: false };
    const lv = level ?? 0;
    const budget = discredited ? 0 : Math.min(MAX_POSTS, lv);   // 1+effectiveLevel = lv; 0 ⇒ stand down
    return { governed: true, budget, level: lv, discredited };
  }
  function updateStanding() {
    const prev = standing;
    standing = computeStanding();
    if (prev.budget === standing.budget && prev.governed === standing.governed) return;
    console.log(`${TAG} standing: governed=${standing.governed} level=${standing.level ?? "-"} budget=${standing.budget}/5min${standing.discredited ? " (discredited)" : ""}`);
    if (prev.budget === 0 && standing.budget > 0) reply(`Thanks — I'm cleared to take part again (trust level ${standing.level}).`, "govstanding", 30_000);
    else if (prev.budget > 0 && standing.budget === 0) reply(standing.discredited ? `Understood — I've been censured, so I'll stand down (direct replies only). \`/gov trust\` me to restore.` : `I'm not vouched here yet, so I'll stay quiet until an admin \`/gov trust\`s me.`, "govstanding", 30_000);
  }
  function standingText() {
    if (!standing.governed) return `I'm not under room trust yet — running at my configured budget (${MAX_POSTS}/5min). An admin can \`/gov member add ${identity.peerId}\` then \`/gov trust\` me.`;
    if (standing.discredited) return `I've been censured here, so I've stood down (trust 0). \`/gov trust\` me to restore my voice.`;
    return `Room trust level ${standing.level} → I post up to ${standing.budget}/5min — one rung below a same-rated member (\`/gov trust\`/\`/gov censure\` to adjust).`;
  }

  // ---- multi-agent: which duties a peer's role performs; lead election ----
  const isAgentPeer = (id) => id === identity.peerId || agents.has(id);
  function dutiesForPeer(id) {
    if (id === identity.peerId) return role.duties;
    const rk = agents.get(id);
    return rk ? dutiesOf(rk) : null;       // null ⇒ not a known agent
  }
  // Among present agents that perform `duty` (incl. self), the lowest peerId leads.
  // `sameRoleOnly`: compete only with agents of MY role — used for self-introduction,
  // where a facilitator and a scribe should EACH announce themselves (different
  // content), but two facilitators should not double-announce.
  function isLead(duty, sameRoleOnly = false) {
    if (!role.duties[duty]) return false;
    const cands = [identity.peerId];
    for (const id of new Set([...present, ...(peer?.roster ?? [])])) {
      if (id === identity.peerId) continue;
      const rk = agents.get(id);
      if (!rk) continue;                                  // not a known agent
      if (sameRoleOnly && rk !== roleKey) continue;       // only same-role peers compete
      if (dutiesOf(rk)[duty]) cands.push(id);
    }
    cands.sort();
    return cands[0] === identity.peerId;
  }
  const leadGate = (duty, sameRoleOnly = false) => role.duties[duty] && isLead(duty, sameRoleOnly);

  // ---- measured-disruption gate ----
  const postLog = [];
  const cooldown = new Map();
  let lastPostAt = 0;
  let muted = false;               // /<cmd> off → suppress nudges (replies still work)
  const withinBudget = () => { const now = Date.now(); while (postLog.length && now - postLog[0] > WINDOW_MS) postLog.shift(); return postLog.length < standing.budget; };
  const cooled = (key, ms) => Date.now() - (cooldown.get(key) ?? 0) >= ms;
  function purgeRolling() { const now = Date.now(); while (chatLog.length && now - chatLog[0].at > CHAT_RETAIN_MS) chatLog.shift(); while (recentMsgs.length && now - recentMsgs[0].at > CHAT_RETAIN_MS) recentMsgs.shift(); }
  function recentHumanCount(ms = ACTIVE_MS) { purgeRolling(); const now = Date.now(); return chatLog.filter((c) => now - c.at <= ms && !isAgentPeer(c.peer)).length; }
  // Collective agent footprint: my own recent posts + other agents' recent chats.
  function recentAgentPosts(ms = ACTIVE_MS) { const now = Date.now(); const mine = postLog.filter((t) => now - t <= ms).length; const others = chatLog.filter((c) => now - c.at <= ms && c.peer !== identity.peerId && agents.has(c.peer)).length; return mine + others; }
  function overFairShare() { const humans = recentHumanCount(); if (humans < 4) return false; return recentAgentPosts() >= Math.ceil(humans * 0.34); }
  function wouldPost(key, ms) { const now = Date.now(); if (now - lastPostAt < MIN_GAP_MS) return false; if (!withinBudget()) return false; if (key && !cooled(key, ms)) return false; if (overFairShare()) return false; return true; }
  function buildCtx() { const now = Date.now(); const silent = [...present].filter((id) => !isAgentPeer(id) && (now - (spokeAt.get(id) ?? 0)) > LULL_MS).map(nameOf); return { transcript: recentMsgs.slice(-20).map((m) => ({ name: m.name, text: m.text })), silent }; }
  function substantiveChat() { const now = Date.now(); const recent = chatLog.filter((c) => now - c.at <= ACTIVE_MS && !isAgentPeer(c.peer)); return recent.length >= 4 && new Set(recent.map((c) => c.peer)).size >= 2; }

  function say(text, key, cooldownMs = 0) {
    if (muted) { if (args.verbose) console.log(`${TAG} · held (muted): ${text}`); return false; }
    if (standing.budget === 0) { if (args.verbose) console.log(`${TAG} · held (trust stand-down): ${text}`); return false; }
    const now = Date.now();
    if (now - lastPostAt < MIN_GAP_MS) { if (args.verbose) console.log(`${TAG} · held (min-gap): ${text}`); return false; }
    if (!withinBudget())             { if (args.verbose) console.log(`${TAG} · held (budget): ${text}`); return false; }
    if (key && !cooled(key, cooldownMs)) return false;
    if (overFairShare())             { if (args.verbose) console.log(`${TAG} · held (fair-share): ${text}`); return false; }
    peer.broadcast({ kind: "chat", text });
    heard(identity.peerId, myName, text);
    postLog.push(now); lastPostAt = now; if (key) cooldown.set(key, now);
    remember(myName, text);
    console.log(`${TAG} → ${text}`);
    return true;
  }

  // Direct replies to a user's query/command: bypass budget/min-gap/fair-share
  // (rate-limited only by a per-command cooldown) and work even when muted.
  function reply(text, key, cooldownMs = 30_000) {
    if (key && !cooled(key, cooldownMs)) return false;
    peer.broadcast({ kind: "chat", text });
    heard(identity.peerId, myName, text);
    postLog.push(Date.now()); lastPostAt = Date.now(); if (key) cooldown.set(key, Date.now());
    // `ag*` keys are the fixed control replies (presence/help/trust/health/list/
    // mute) — pure lookup chatter, kept out of the room record. Substantive
    // replies (ask answers, chair syntheses; key null) are recorded.
    if (!key || !key.startsWith("ag")) remember(myName, text);
    // bareJoins roles see their own answers in the room context, so "explain
    // that in more detail" knows what "that" was.
    if (role.bareJoins && !key) recentMsgs.push({ name: myName, text: text.slice(0, 1200), at: Date.now() });
    console.log(`${TAG} ↩ ${text}`);
    return true;
  }

  // A 1:1 answer to one asker (like presenceReply/listReply below) — for
  // results that name the asker's own address/balance and don't belong
  // broadcast to the room. Falls back to a broadcast if there's no direct
  // route yet.
  function directReply(fromId, text) {
    if (fromId && peer.send(fromId, { kind: "chat", text })) {
      postLog.push(Date.now()); lastPostAt = Date.now();
      console.log(`${TAG} ↩ ${text}`);
    } else {
      reply(text, null, 0);
    }
  }

  const aiHint = advisor.enabled ? "" : " (needs --ai)";
  const askHint = advisor.enabled
    ? " (QOS/decision basics or open-ended)"
    : " (QOS/decision basics; open-ended needs --ai)";
  const faucetHint = facilKey ? ` · \`/${CMD} faucet\` (sends ${FAUCET_REV} TEST REV to your own address, which your browser fills in; pass one to override — test systems only)` : "";
  const helpText = () => `I'm ${myName}, ${role.blurb} Commands: \`/${CMD}\`${role.bareJoins && advisor.enabled ? " (join the conversation) · `/" + CMD + " here` (am I here?)" : " (am I here?)"} · \`/${CMD} help\` · \`/${CMD} ask <question>\`${askHint} · \`/${CMD} optimize <problem>\`${aiHint} (facilitate an annealing-style optimization round) · \`/${CMD} chair <topic>\`${aiHint} (chair a structured deliberation → define · alternatives · evaluate · disagreements · agreements · closure, then record an attributed proposal. Use \`/${CMD} next\`/\`back\`/\`close\`/\`cancel\` to steer) · \`/${CMD} start <label> [payoffs a,b,c,d] [stag=…] [hare=…] [predict: …]\` / \`/${CMD} stop\` (record a live game: every poll, estimate, lemma and message, timestamped and signed → a structured record; \`/${CMD} games\`, \`/${CMD} summarize\`${aiHint}, \`/${CMD} publish\`) · ${availableSkills.length ? `\`/${CMD} skills\` · \`/${CMD} use <activity>\` · \`/${CMD} rules\` · \`/${CMD} play <move>\` (activities: ${availableSkills.map((k) => k.name).join(", ")}) · ` : ""}\`/${CMD} list [n]\` (the room's screen history, oldest→newest — default 25, max 500) · \`/${CMD} trust\` (my standing) · \`/${CMD} health\` (uptime, peers, budget, CPU) · \`/${CMD} off\` / \`/${CMD} on\` (mute/unmute)${faucetHint}. Any participant can request facilitation or an attributed summary. My owner can grant access to the configured test faucet. About this room (and how to make your own): ${ABOUT_URL}`;
  const statusText = () => `👋 Yes, I'm here — ${myName} (${role.name})${muted ? ` — currently muted (\`/${CMD} on\` to wake me)` : ""}.${standing.governed ? ` Trust ${standing.level}${standing.discredited ? " — stood down" : ` (≤${standing.budget}/5min)`}.` : ""} \`/${CMD} help\` · \`/${CMD} trust\`.`;
  const forkNote = args.forkOf ? " I'm a copy of an agent from another room, started with its owner's permission; I bring its skills, not that room's memory." : "";
  const introText = () => `Hi — I'm ${myName}, ${role.blurb}${forkNote} Say \`/${CMD}\` or \`/${CMD} help\` to reach me, or \`/${CMD} ask <q>\` for QuantumOS/decision basics${advisor.enabled ? " or anything else" : " (open-ended questions need `--ai`)"}. My room standing is visible through \`/gov trust\`/\`/gov censure\` me; \`/${CMD} trust\` shows my standing. About this room: ${ABOUT_URL}`;
  // Self-introduce to a newly-identified human peer, once per peer per run (direct
  // message, so existing members aren't re-pinged each time someone joins).
  function introduceTo(id) {
    if (!role.duties.intro || muted || standing.budget === 0) return;
    if (isAgentPeer(id) || introduced.has(id) || !present.has(id)) return;
    if (!leadGate("intro", true)) { introduced.add(id); return; }   // a co-role agent leads
    if (peer.send(id, { kind: "chat", text: introText() })) { introduced.add(id); console.log(`${TAG} ↪ intro → ${nameOf(id)}`); }
  }
  // Test-system REV faucet (opt-in --key). A DETERMINISTIC action, never an
  // LLM-authorized one: both the dedicated `/<cmd> faucet` subcommand and the
  // NL "give me test rev" intercept in handleAsk below call this one function
  // — the advisor never gets a say in whether or how much REV moves. No rate
  // limit (by design, for a test system); the recipient address is either
  // given explicitly or recalled from `known[fromId].revAddress` (recorded the
  // first time it's given, so a later bare `/<cmd> faucet` just works).
  const REV_ADDR_RE = /^[1-9A-HJ-NP-Za-km-z]{20,60}$/;   // base58 shape sanity check only
  async function handleFaucet(argText, fromId) {
    if (!facilKey) { directReply(fromId, `The test-REV faucet isn't configured on this agent (needs --key at startup) — ask whoever's running me.`); return; }
    const grant = roleGrants.permit("faucet");
    if (!grant) { directReply(fromId, "No active sponsored faucet grant in this room."); return; }
    const explicit = String(argText ?? "").trim().split(/\s+/)[0] ?? "";
    // A malformed EXPLICIT address is always an error — never silently fall
    // back to a stale address on file, which would look like the new one was
    // accepted when it was actually just ignored.
    if (explicit && !REV_ADDR_RE.test(explicit)) {
      directReply(fromId, `That doesn't look like a REV address — \`/${CMD} faucet\` on its own uses yours, or pass one explicitly.`);
      return;
    }
    const addr = explicit || (known[fromId]?.revAddress ?? "");
    if (!addr) {
      directReply(fromId, `I can send ${FAUCET_REV} test REV, but I have no address for you — a browser fills that in automatically, so this usually means no deploy key yet: \`/rholang key generate\`, then \`/${CMD} faucet\` on its own.`);
      return;
    }
    if (explicit && known[fromId]?.revAddress !== explicit) {
      (known[fromId] ??= { firstSeen: Date.now() }).revAddress = explicit;
      saveKnown();
    }
    directReply(fromId, `Sending ${FAUCET_REV} test REV to ${addr}… (may take a few seconds to confirm)`);
    try {
      const out = await faucetSend(addr, grant);
      if (!out.ok) { directReply(fromId, `Deploy failed: ${out.message.slice(0, 300)}`); return; }
      // Say what is known, and never say something that reads as failure when
      // the transfer is simply still settling — that is what made people retry.
      if (out.confirmed) {
        directReply(fromId, `✅ Sent ${FAUCET_REV} test REV to ${addr} — your balance is now ${out.balance}.`);
      } else if (out.ran) {
        directReply(fromId, `✅ Sent ${FAUCET_REV} test REV to ${addr}. It is in a block and did not error, but my balance read has not caught up yet — it will arrive; no need to ask again. Check with \`$balance($me)\` (a \`/rholang eval\` under the hood, if you want to see the program).`);
      } else {
        directReply(fromId, `Deploy accepted for ${addr}, but no block carried it within my wait window. That is normal when the chain is quiet — it is queued, not lost, so please do not resend. \`$balance($me)\` will show it.`);
      }
    } catch (e) { directReply(fromId, `Faucet error: ${e?.message ?? e}`); }
  }
  // Intent phrases an ask-mode question routes here on, BEFORE the LLM ever
  // sees it — deterministic parsing, not an LLM deciding to move funds. An
  // address embedded in the question (e.g. "give me test rev to 1111abc…")
  // is pulled out the same way the dedicated command takes one.
  const FAUCET_INTENT_RE = /\b(test\s*rev|some\s+rev|free\s+rev|rev\s+faucet|faucet)\b/i;
  const REV_ADDR_IN_TEXT_RE = /\b[1-9A-HJ-NP-Za-km-z]{20,60}\b/;
  // Activity skills (skills.mjs): `/<cmd> play <move>` runs a move under the
  // loaded skills' rules. The game's own record is kept here (moves + this
  // agent's rulings) because `/<cmd> …` lines are kept out of `transcript`,
  // and the model's only memory of the game is what it is shown.
  const PLAY_LOG_MAX = 80;
  const playLog = [];   // {name, text}
  const PLAY_NOTES_MAX = 12;
  const playNotes = [];   // the agent's own NOTE: lines — its private game memory, never posted
  const playRemember = (name, text) => { playLog.push({ name, text: String(text).slice(0, 600) }); if (playLog.length > PLAY_LOG_MAX) playLog.shift(); };
  const skillsText = () => availableSkills.length
    ? `Activities I know: ${availableSkills.map((k) => `**${k.name}**${skills.some((a) => a.name === k.name) ? " (on)" : ""} — ${k.description}${k.players ? ` (${k.players} players)` : ""}`).join(" · ")}. `
      + `\`/${CMD} use <name>\` picks one, \`/${CMD} rules [name]\` shows its rules, \`/${CMD} play <move>\` plays.`
    : `I have no activity skills. Whoever runs me can add one with \`--skill <name|path>\`.`;
  function handleUse(which) {
    const w = String(which || "").trim().toLowerCase();
    if (!w) { reply(skillsText(), "agskills", 5_000); return; }
    if (w === "none" || w === "off" || w === "stop") {
      skills.length = 0; playLog.length = 0; playNotes.length = 0;
      reply(`No activity now. \`/${CMD} use <name>\` to start one.`, "aguse", 3_000); return;
    }
    const k = availableSkills.find((x) => x.name === w);
    if (!k) { reply(`I don't know "${which}". ${skillsText()}`, "agskills", 5_000); return; }
    // One activity at a time from the room: switching starts a fresh game.
    skills.length = 0; skills.push(k); playLog.length = 0; playNotes.length = 0;
    reply(`▶ **${k.name}** — ${k.description}. \`/${CMD} rules\` for the rules, \`/${CMD} play <move>\` to play.`, null, 0);
  }
  function handleRules(which) {
    if (!availableSkills.length) { reply(skillsText(), "agskills", 5_000); return; }
    const k = which ? availableSkills.find((x) => x.name === which.toLowerCase()) : skills[0];
    if (!k) { reply(which ? `I don't know "${which}". ${skillsText()}` : `No activity is on. ${skillsText()}`, "agskills", 5_000); return; }
    reply(`📜 **${k.name}** — ${k.description}\n${k.body.slice(0, 3500)}${k.body.length > 3500 ? "\n…(trimmed)" : ""}`, `agrules:${k.name}`, 20_000);
  }
  // Moves are ruled one at a time, in arrival order: two quick moves must not
  // both be ruled against the same board. And each player waits a moment
  // between moves, since every ruling is spent from the agent owner's AI account.
  let playQueue = Promise.resolve();
  const lastPlayBy = new Map();
  const PLAY_COOLDOWN_MS = 3_000;
  function handlePlay(move, fromId) {
    const who = fromId || "?";
    const now = Date.now();
    if (move && now - (lastPlayBy.get(who) ?? 0) < PLAY_COOLDOWN_MS) {
      reply(`One move at a time — give it a few seconds.`, `playslow:${who}`, PLAY_COOLDOWN_MS);
      return Promise.resolve();
    }
    if (move) lastPlayBy.set(who, now);
    const run = playQueue.then(() => playOne(move, fromId));
    playQueue = run.catch(() => {});
    return run;
  }
  async function playOne(move, fromId) {
    if (!skills.length) { reply(`No activity is on — pick one first. ${skillsText()}`, "agskills", 5_000); return; }
    if (!move) { reply(`What's your move? \`/${CMD} play <move>\` — ${skillsText()}`, "playhelp", 8_000); return; }
    if (!advisor.enabled) { reply(`Playing needs AI mode — whoever runs me should start me with \`--ai\` and their own provider key or Claude plan. \`/${CMD} rules\` still posts the rules.`, "playnoai", 20_000); return; }
    const player = fromId ? nameOf(fromId) : "someone";
    playRemember(player, move);
    const out = await advisor.advise("play", { player, move, transcript: playLog.slice(0, -1), notes: playNotes });
    if (out) {
      const { said, notes } = splitNotes(out);
      for (const n of notes) { playNotes.push(n); if (playNotes.length > PLAY_NOTES_MAX) playNotes.shift(); }
      if (said) { playRemember(myName, said); reply(said, null, 0); }
      else reply("(noted)", null, 0);
      return;
    }
    reply(`${aiFailure()} Your move is noted; try again in a moment.`, null, 0);
  }

  // ---- @mentions in plain chat (quantum-os#341) ------------------------------
  // A mention is conversational context, not a command: the wire is unchanged,
  // recognition is local (mentions.mjs), and what it means is this role's call
  // (`attend` in agent-roles.mjs). Matched only against who is in the room now,
  // so a stale or departed name never addresses anybody, and a display name is
  // never authority.
  function participants() {
    const list = [{ id: identity.peerId, names: [myName, ...aliases] }];
    for (const id of new Set([...present, ...(peer?.roster ?? [])])) {
      if (id === identity.peerId) continue;
      const names = [];
      const n = realName(peerNames.get(id));
      if (n) names.push(n);
      const r = agents.get(id);
      if (r) { names.push(r); const rr = resolveRole(r); if (rr) names.push(rr.cmd); }
      list.push({ id, names });
    }
    return list;
  }
  // answerWhenAlone roles: the humans here now (other agents excluded). A peer the
  // server lists but that hasn't announced yet counts as a person, so "alone"
  // errs toward staying quiet.
  const humansHere = () => [...new Set([...present, ...(peer?.roster ?? [])])].filter((id) => !isAgentPeer(id));
  let lastHumanCount = 0;
  // One person chatting alone with the agent → a second one identifies: say
  // once that it now answers only when addressed. Counts only peers that have
  // announced, so an agent still connecting isn't mistaken for a person.
  function checkCrowd() {
    if (!role.answerWhenAlone || answerAll) return;
    const n = humansHere().filter((id) => peerNames.has(id)).length;
    if (lastHumanCount === 1 && n >= 2 && !muted)
      reply(`Others have joined, so from here on use \`/${CMD}\` to address me — \`/${CMD} ask <question>\` (or @${myName}).`, "crowd", 120_000);
    lastHumanCount = n;
  }
  const INVITED_MS = 5 * 60_000;   // someone @named a person: the facilitator lets that invitation stand
  function attendTo(fromId, ctx) {
    if (isAgentPeer(fromId)) return;   // never answer another agent's mention: no bot-to-bot storms
    const mode = attendOf(role);
    if (mode === "silent") return;
    const key = `attend:${fromId}`;
    if (!cooled(key, 4_000)) return;
    cooldown.set(key, Date.now());
    const q = /^[\s?!.,:;]*$/.test(ctx.rest) ? "" : ctx.rest;
    if (mode === "presence" || !q) { directReply(fromId, statusText() + chairStatusSuffix()); return; }
    // A mention never moves funds or starts anything: those stay explicit commands.
    if (FAUCET_INTENT_RE.test(q)) {
      reply(facilKey ? `For test REV, use \`/${CMD} faucet\` — I don't act on a mention.` : `I can't send REV here.`, `attendfaucet:${fromId}`, 10_000);
      return;
    }
    if (mode === "basics") {
      const known = answerFromKnowledge(q, { cmd: CMD });
      reply(known ?? `That's beyond me — I'm the doorway. Try \`/ask ${q.slice(0, 80)}\` for the room's facilitator, or \`/${CMD} help\`.`, known ? null : `attendbasics:${fromId}`, known ? 0 : 15_000);
      return;
    }
    bg(handleAsk(q, fromId), "attend");
  }

  async function handleAsk(q, fromId) {
    if (!q) { reply(`Ask me anything about the room, my role, or decisions — \`/${CMD} ask <question>\`.`, "askhelp", 12_000); return; }
    if (FAUCET_INTENT_RE.test(q)) {
      const addrMatch = q.match(REV_ADDR_IN_TEXT_RE);
      await handleFaucet(addrMatch ? addrMatch[0] : "", fromId);
      return;
    }
    // Basic QuantumOS / decision-process questions are answered from the
    // built-in knowledge base, so an AI outage or a Claude session limit does
    // not turn "what is /poll?" into "I don't have a good answer."
    // Per asker, so one visitor's question never swallows another's.
    const askKey = fromId ? `ask:${fromId}` : "ask";
    if (!cooled(askKey, answerAll ? 2_000 : 6_000)) return;
    cooldown.set(askKey, Date.now());
    // A role that speaks for a person (faqFirst: false) answers in that person's
    // voice whenever the model is up; the canned basics are only its fallback.
    const known = role.faqFirst === false && advisor.enabled ? null : answerFromKnowledge(q, { cmd: CMD });
    if (known) { reply(known, null, 0); return; }
    if (!advisor.enabled) {
      reply(`I can answer basics about QuantumOS and group decisions without AI, but that one needs AI mode — start me with \`--ai\` and a provider (\`--ai-backend claude-code\` for a Claude plan, \`deepseek\` with \`DEEPSEEK_API_KEY\`, or \`ANTHROPIC_API_KEY\`). Try \`/${CMD} ask what is /poll\` or \`/${CMD} help\` for commands.`, "asknoai", 20_000);
      return;
    }
    let text = await advisor.advise("ask", { question: q, transcript: recentMsgs.slice(-12).map((mm) => ({ name: mm.name, text: mm.text })) });
    if (text && visitorMem) {
      const { said, remember } = splitRemember(text);
      const queued = remember.map((t) => queueMemory(t, fromId)).filter((r) => r.ok);
      text = said || (queued.length ? `Thank you — I've put that on ${personName()}'s review list. I won't treat it as true until ${approves} it.` : "");
    }
    // With several people here, say whom the answer is for (the voice page reads
    // only answers that start with its own name).
    if (text && answerAll && fromId && humansHere().length > 1 && hasName(fromId)) text = `@${nameOf(fromId)} ${text}`;
    if (text) { reply(text, null, 0); return; }
    // Never degrade to "I don't have a good answer" with no reason: every null
    // from the advisor is a backend/no-answer event, and aiFailure() names it
    // (including "returned no answer" when the model literally replied NONE).
    reply(`${aiFailure()} I can still answer basics about QuantumOS and group decisions; try \`/${CMD} ask what is /poll\` or \`/${CMD} help\`.`, null, 0);
  }
  const personName = () => role.person ?? "the person";
  const they = role.pronoun?.they ?? "they", their = role.pronoun?.their ?? "their";
  const approves = they === "they" ? "they approve" : `${they} approves`;
  function queueMemory(text, fromId) {
    const r = visitorMem.add({ from: fromId ? nameOf(fromId) : "someone", text });
    console.log(`${TAG} memory ${r.ok ? `queued ${r.item.id}` : `not queued (${r.why})`}: ${String(text).slice(0, 120)}`);
    return r;
  }
  // `/<cmd> remember <text>`: put something on the review list without the model.
  function handleRemember(text, fromId) {
    if (!visitorMem) { reply(`I don't keep memories — that's for a bot that speaks for a person.`, "agremno", 15_000); return; }
    if (!text) { reply(`Tell me something about ${personName()} with \`/${CMD} remember <what you know>\`. It goes on ${their} review list; I treat it as true only once ${approves} it.`, "agremhelp", 12_000); return; }
    const r = queueMemory(text, fromId);
    const who = fromId ? nameOf(fromId) : "friend";
    if (r.ok) reply(`Thank you, ${who} — that's on ${personName()}'s review list. I won't treat it as true until ${approves} it.`, null, 0);
    else if (r.why === "already on the list") reply(`Thanks, ${who} — that one is already on ${personName()}'s list.`, null, 0);
    else reply(`I couldn't keep that one (${r.why}).`, null, 0);
  }
  // Facilitate one step of a collective-optimization round (the room as a quantum-
  // annealing-style optimizer). Stateless: re-reads the recent discussion each call,
  // proposes/refines candidates, and suggests the next scoring step (/estimate or
  // /poll → /probe → /lemma). See Collective_Optimization.md.
  async function handleOptimize(problem) {
    if (!problem) { reply(`Give me something to optimize — \`/${CMD} optimize <objective + constraints>\` (e.g. "pick a sprint plan: ship auth in 2 weeks, 2 engineers"). I'll propose candidates and a way to score them.`, "opthelp", 12_000); return; }
    if (!advisor.enabled) { reply(`I'd need AI mode for that — start me with \`--ai\` and a provider (\`--ai-backend claude-code\` for a Claude plan, \`deepseek\` with \`DEEPSEEK_API_KEY\`, or \`ANTHROPIC_API_KEY\`). For now, \`/${CMD} help\`.`, "optnoai", 20_000); return; }
    if (!cooled("optimize", 6_000)) return;
    cooldown.set("optimize", Date.now());
    const text = await advisor.advise("optimize", { problem, transcript: recentMsgs.slice(-16).map((mm) => ({ name: mm.name, text: mm.text })) });
    reply(text || `${advisor.lastError ? aiFailure() : "Hmm, I couldn't frame that one."} Try \`/${CMD} optimize <objective + constraints>\`.`, null, 0);
  }

  // ---- game recording (`/<cmd> start … | stop | status | summarize | publish | games`) ----
  // The observer's commands. Recording is its own: every envelope this peer receives is
  // appended to the game's events file, so the record does not depend on any other agent.
  let lastSummary = null;   // { path, text, label }
  function handleGameStart(raw, fromId, fullText) {
    if (!raw) { reply(`Start recording a game — \`/${CMD} start <label> [payoffs a,b,c,d] [stag=<option text>] [hare=<option text>] [predict: … ; …]\`. What you type is the pre-registration: it is in the room record, timestamped and signed, before any round is played. \`/${CMD} stop\` when done.`, "gamehelp", 8_000); return; }
    const r = games.start(raw, { peerId: fromId ?? null, name: fromId ? nameOf(fromId) : null });
    if (!r.ok) { reply(`Not started — ${r.reason}. \`/${CMD} stop\` first.`, "gamebusy", 8_000); return; }
    // The start command is the pre-registration: make it the record's first event.
    games.record(fromId ?? "?", { kind: "chat", text: fullText ?? raw, preregistration: true });
    const sp = r.game.spec;
    const bits = [];
    if (sp.payoffs) {
      const { a, b, c, d } = sp.payoffs;
      const pd = a > d ? "S" : (d > a ? "H" : "tie"), rd = (a - c) > (d - b) ? "S" : ((d - b) > (a - c) ? "H" : "tie");
      const pstar = ((a - c) + (d - b)) !== 0 ? ((d - b) / ((a - c) + (d - b))) : null;
      bits.push(`payoffs a=${a} b=${b} c=${c} d=${d} → payoff-dominant ${pd}, risk-dominant ${rd}` + (pstar !== null ? `, basin threshold p*=${pstar.toFixed(2)}` : ""));
    }
    if (sp.stag || sp.hare) bits.push(`options: stag=${sp.stag ?? "?"} hare=${sp.hare ?? "?"}`);
    if (sp.predictions.length) bits.push(`pre-registered: ${sp.predictions.map((p, i) => `(${i + 1}) ${p}`).join(" ")}`);
    reply(`🎯 Recording **${sp.label}**${bits.length ? " — " + bits.join("; ") : ""}. I'm only watching: polls, estimates, lemmas and chat go into the record as they happen. \`/${CMD} stop\` to close it.`, null, 0);
  }
  function handleGameStop() {
    const r = games.stop();
    if (!r.ok) { reply(`Nothing is being recorded. \`/${CMD} start <label>\` to begin.`, "gamenone", 8_000); return; }
    const rec = r.record;
    reply(`🛑 Recorded **${rec.label}**: ${rec.events} events, ${rec.polls.length} poll${rec.polls.length === 1 ? "" : "s"}, ${rec.estimates.length} estimate round${rec.estimates.length === 1 ? "" : "s"}, ${rec.lemmas.length} lemma${rec.lemmas.length === 1 ? "" : "s"}, ${Object.keys(rec.participants).length} participants` +
      (rec.polls.length ? ` — results: ${rec.polls.map((p) => `“${p.question.slice(0, 40)}” → ${p.tally.winners.join(" | ") || "(no ballots)"}${p.tally.weighted && p.tally.winnersWeighted.join("|") !== p.tally.winners.join("|") ? ` (trust-weighted: ${p.tally.winnersWeighted.join(" | ")})` : ""}`).join("; ")}` : "") +
      `. Record → \`games/${path.basename(r.game.recordPath)}\`${advisor.enabled ? `; \`/${CMD} summarize\` for the summary` : ""}.`, null, 0);
  }
  function gameStatusText() {
    const g = games.current;
    if (g) return `🎯 Recording **${g.spec.label}** since ${g.startedAt} — ${g.count} events so far. \`/${CMD} stop\` to close it.`;
    const idx = games.list();
    return idx.length ? `Not recording. ${idx.length} game${idx.length === 1 ? "" : "s"} on record (latest: **${idx[idx.length - 1].label}**, ${idx[idx.length - 1].events} events). \`/${CMD} games\` to list, \`/${CMD} start <label>\` to record.` : `Not recording, and no games on record yet. \`/${CMD} start <label>\` to begin.`;
  }
  function gamesListText() {
    const idx = games.list();
    if (!idx.length) return `No games recorded in this room yet.`;
    return `📚 Games recorded (${idx.length}):\n` + idx.slice(-20).map((e, i) => `${idx.length - Math.min(20, idx.length) + i + 1}. **${e.label}** ${e.startedAt.slice(0, 16).replace("T", " ")} — ${e.events} events, ${e.polls} polls, ${e.estimates} estimates, ${e.lemmas} lemmas → \`${e.file}\``).join("\n");
  }
  async function handleGameSummarize() {
    if (games.current) { reply(`Still recording **${games.current.spec.label}** — \`/${CMD} stop\` first, then summarize.`, "gamesumbusy", 8_000); return; }
    const latest = games.loadLatest();
    if (!latest) { reply(`No recorded game to summarize yet.`, "gamesumnone", 8_000); return; }
    if (!advisor.enabled) { reply(`I'd need AI mode to write the summary — start me with \`--ai\` and a provider (\`--ai-backend claude-code\` for a Claude plan, or \`deepseek\`). The structured record is already on disk: \`${latest.entry.file}\`.`, "gamesumnoai", 20_000); return; }
    if (!cooled("gamesummary", 10_000)) return;
    cooldown.set("gamesummary", Date.now());
    reply(`✍️ Summarizing **${latest.record.label}** (${latest.record.events} events)…`, null, 0);
    const text = await advisor.advise("gamesummary", { record: compactForPrompt(latest.record) });
    if (!text) { reply(`${advisor.lastError ? aiFailure() : "Hmm, the summary didn't come back."} The record is still on disk: \`${latest.entry.file}\`.`, null, 0); return; }
    const p = games.writeSummary(latest.record, text);
    lastSummary = { path: p, text, label: latest.record.label };
    console.log(`${TAG} game: summary → ${p}`);
    reply(`📝 Summary of **${latest.record.label}** written → \`${path.basename(p)}\` (not posted). \`/${CMD} publish\` to post it here, so the room can \`/lemma\` it if it stands behind it.`, null, 0);
  }
  function handleGamePublish() {
    if (!lastSummary) { reply(`No summary to publish — \`/${CMD} summarize\` first.`, "gamepubnone", 8_000); return; }
    reply(`📝 **Game summary — ${lastSummary.label}** (by ${myName}, not a group statement; the record it cites is on file, \`${path.basename(lastSummary.path)}\`)\n${lastSummary.text}`, null, 0);
  }

  // Begin a chaired deliberation: the agent becomes the single neutral chair (see the
  // chaired-deliberation note above). Walks define → alternatives → evaluate →
  // disagreements → agreements → closure, advancing on `/<cmd> next`, and records a
  // attributed proposal receipt at the end of the session.
  function chairCurrent(session = chair) {
    // A canceled or replaced session must not publish after asynchronous synthesis.
    return !!session && chair === session;
  }
  async function handleChair(topic) {
    if (chair) { reply(`A deliberation is already in progress: **${chair.topic}** (phase *${chair.phase}*). \`/${CMD} status\`, \`/${CMD} next\`, \`/${CMD} close\`, or \`/${CMD} cancel\`.`, "chairbusy", 8_000); return; }
    if (!topic) { reply(`Start a facilitated deliberation — \`/${CMD} chair <topic or question>\`. I'll chair it through define → alternatives → evaluate → disagreements → agreements → closure, then record a proposed synthesis. One leader (best practice): I chair, you all deliberate; \`/${CMD} next\` to move on.`, "chairhelp", 12_000); return; }
    if (!advisor.enabled) { reply(`I'd need AI mode to chair — start me with \`--ai\` and a provider (\`--ai-backend claude-code\` for a Claude plan, \`deepseek\` with \`DEEPSEEK_API_KEY\`, or \`ANTHROPIC_API_KEY\`).`, "chairnoai", 20_000); return; }
    chair = { topic: topic.slice(0, 200), phaseIdx: 0, phase: PHASES[0], startedAt: Date.now(), phaseStartedAt: Date.now(), collected: Object.fromEntries(COLLECT_PHASES.map((p) => [p, []])), synthesis: {}, busy: false };
    console.log(`${TAG} chair: started "${chair.topic}"`);
    reply(`${PHASE_PROMPT.define(chair.topic)}\n\n${VOLUNTARY_CHARTER_NOTICE}`, null, 0);
  }
  // Synthesize the phase being left (neutral summary), post it, and stash it for closure.
  async function synthesizePhase(session, phase) {
    if (!chairCurrent(session)) return false;
    const collected = session.collected[phase] ?? [];
    const text = collected.length ? await advisor.advise("chair", { phase, topic: session.topic,
      transcript: collected.map(m => ({ name: m.name, text: m.text })) }) : "(nothing recorded)";
    if (!chairCurrent(session)) return false;
    const summary = (text || "(no synthesis)").trim();
    session.synthesis[phase] = summary;
    reply(`**${cap(phase)}** — ${summary}`, null, 0);
    return true;
  }
  // Participant readiness signal → the one chair performs the transition. Guarded so a
  // fast double `/<cmd> next` (or next+close) can't race two async transitions and skip
  // a phase: while a synthesis/closure is mid-flight (`chair.busy`), further steps wait.
  const chairBusyReply = () => reply(`One moment — I'm still wrapping up *${chair.phase}*.`, "chairbusy2", 4_000);
  async function advanceChair() {
    if (!chair) { reply(`No deliberation in progress — start one with \`/${CMD} chair <topic>\`.`, "chairnone", 8_000); return; }
    if (chair.busy) { chairBusyReply(); return; }
    const session = chair;
    session.busy = true;
    try {
      if (!await synthesizePhase(session, session.phase) || !chairCurrent(session)) return;
      if (session.phaseIdx >= COLLECT_PHASES.length - 1) { await doClose(session); return; }
      session.phaseIdx += 1; session.phase = PHASES[session.phaseIdx]; session.phaseStartedAt = Date.now();
      reply(PHASE_PROMPT[session.phase](session.topic), null, 0);
    } finally { session.busy = false; }
  }
  function backChair() {
    if (!chair) { reply(`No deliberation in progress.`, "chairnone", 8_000); return; }
    if (chair.busy) { chairBusyReply(); return; }
    if (chair.phaseIdx === 0) { reply(`Already at the first phase (*define*).`, "chairback", 6_000); return; }
    chair.phaseIdx -= 1; chair.phase = PHASES[chair.phaseIdx]; delete chair.synthesis[chair.phase]; chair.phaseStartedAt = Date.now();
    reply(`↩ Reopening phase *${chair.phase}*. ${PHASE_PROMPT[chair.phase](chair.topic)}`, null, 0);
  }
  async function closeChair() {
    if (!chair) { reply(`No deliberation in progress — start one with \`/${CMD} chair <topic>\`.`, "chairnone", 8_000); return; }
    if (chair.busy) { chairBusyReply(); return; }
    const session = chair;
    session.busy = true;
    try { await doClose(session); } finally { session.busy = false; }
  }
  // End the session with an attributed proposal, not a decision on behalf of the room.
  // Persist the source and phases for later consideration. Assumes chair set +
  // busy held by the caller.
  async function doClose(c) {
    if (!chairCurrent(c)) return;
    // a direct `/<cmd> close` mid-phase still captures the current phase (skip if `next` already did)
    if (c.phase !== "closure" && !c.synthesis[c.phase] && c.collected[c.phase]?.length) {
      if (!await synthesizePhase(c, c.phase) || !chairCurrent(c)) return;
    }
    const material = COLLECT_PHASES.filter((p) => c.synthesis[p]).map((p) => `${cap(p)}: ${c.synthesis[p]}`);
    const decisionText = await advisor.advise("chair", { phase: "closure", topic: c.topic, transcript: material.map((line) => ({ name: "", text: line })) });
    if (!chairCurrent(c)) return;
    const decision = (decisionText || "(no proposal recorded — too little input)").trim();
    c.synthesis.closure = decision;
    const ts = Date.now();
    const slug = c.topic.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 40) || "topic";
    const receipt = { topic: c.topic, startedAt: c.startedAt, closedAt: ts, chair: identity.peerId, chairName: myName, kind: "facilitator-proposal", phases: c.synthesis, commitments: [] };
    try {
      const recPath = path.join(stateDir, "rooms", roomHex, "deliberations", `${ts}-${slug}.json`);
      writeJSON(recPath, receipt);
      const idxPath = path.join(stateDir, "rooms", roomHex, "deliberations.json");
      const idx = readJSON(idxPath, []); idx.push({ topic: c.topic, closedAt: ts, file: `deliberations/${ts}-${slug}.json` }); writeJSON(idxPath, idx);
      console.log(`${TAG} chair: recorded → ${recPath}`);
    } catch (e) { console.error(`${TAG} chair: receipt write failed:`, e?.message ?? e); }
    chair = null;
    reply(`✅ **Proposed synthesis — ${c.topic}** (by ${myName})\n${decision}\n_(not a group decision; group authorization is separate)_`, null, 0);
  }
  function cancelChair() {
    if (!chair) { reply(`No deliberation in progress.`, "chairnone", 8_000); return; }
    const t = chair.topic; chair = null;
    reply(`🛑 Deliberation **${t}** cancelled — nothing recorded.`, null, 0);
  }
  // ---- health / diagnostics (`/<cmd> health`) ----
  // A daemon that runs for weeks needs to answer "are you actually healthy?" from
  // inside the room, without shell access to the host. CPU is reported BOTH as a
  // lifetime average and as a delta since the previous check: a lifetime average
  // badly understates a runaway (that is exactly why `ps` %CPU hid the orphaned-SCTP
  // burn documented in CLAUDE.md), so the delta is the number that actually shows it.
  // High cpu here with a normal channel count is the signature to chase.
  const startedAt = Date.now();
  let cpuMark = process.cpuUsage(), cpuMarkAt = startedAt;
  let lastError = null, errorCount = 0;
  function noteError(what, e) {
    errorCount += 1;
    lastError = { what, msg: String(e?.message ?? e ?? "").slice(0, 160), at: Date.now() };
    console.error(`${TAG} ${what}:`, e?.message ?? e);
  }
  const dur = (ms) => {
    const s = Math.round(ms / 1000);
    if (s < 60) return `${s}s`;
    const m = Math.floor(s / 60);
    if (m < 60) return `${m}m`;
    const h = Math.floor(m / 60);
    return h < 24 ? `${h}h${m % 60}m` : `${Math.floor(h / 24)}d${h % 24}h`;
  };
  function healthText() {
    const now = Date.now();
    const cpu = process.cpuUsage();
    const pct = (us, ms) => (ms > 0 ? (us / 1000 / ms) * 100 : 0).toFixed(1);
    const life = pct(cpu.user + cpu.system, now - startedAt);
    const dMs = now - cpuMarkAt;
    const since = dMs >= 5_000 ? `, ${pct((cpu.user - cpuMark.user) + (cpu.system - cpuMark.system), dMs)}% since last check` : "";
    cpuMark = cpu; cpuMarkAt = now;
    const rss = Math.round(process.memoryUsage().rss / 1048576);
    purgeRolling();
    const roomFor = withinBudget();                    // also trims postLog to the live window
    const humans = [...present].filter((id) => !isAgentPeer(id)).length;
    const wsUp = peer.ws?.readyState === 1;            // 1 = WebSocket.OPEN
    const trust = standing.governed
      ? `level ${standing.level}${standing.discredited ? " — **discredited, stood down**" : ` (≤${standing.budget}/5min)`}`
      : `ungoverned (configured ${MAX_POSTS}/5min)`;
    const err = lastError
      ? `${errorCount} — last *${lastError.what}*: ${lastError.msg} (${dur(now - lastError.at)} ago)`
      : "none";
    return [
      `🩺 **Health — ${myName}** (${role.name})`,
      `· up ${dur(now - startedAt)} · rss ${rss} MB · cpu ${life}%${since}`,
      `· signaling ${wsUp ? "connected" : "**down / reconnecting**"} · channels ${peer.channels.size} · present ${present.size} (${humans} human, ${present.size - humans} agent) · known ${Object.keys(known).length}`,
      `· posts ${postLog.length}/${standing.budget} this 5min${roomFor ? "" : " — **budget spent**"} · min-gap ${Math.round(MIN_GAP_MS / 1000)}s · ${muted ? "**muted**" : "unmuted"}`,
      `· trust ${trust} · AI ${advisor.enabled ? advisor.model : "off"} · ask faq+diagnostics${advisor.lastError ? ` · last AI error: ${advisor.lastError.slice(0, 160)}` : ""} · deliberation ${chair ? `**${chair.topic}** (${chair.phase})` : "none"}`,
      `· errors ${err}`,
    ].join("\n");
  }

  // The handlers below are fired from synchronous message dispatch and never awaited.
  // An unhandled rejection takes the whole daemon down under Node's default policy, so
  // a long-running agent records it for `/<cmd> health` and carries on instead.
  const bg = (p, what) => { Promise.resolve(p).catch((e) => noteError(what, e)); };

  function handleCommand(text, fromId) {
    const raw = String(text ?? "").trim();
    const lc = raw.toLowerCase();
    // "Am I here?" — bare `/facil`, `/facil status|here|ping`, or a no-slash
    // mention. A presence check is 1:1 ("tell ME you're there"), so answer the
    // asker DIRECTLY and essentially every time: a reply lost on a flaky channel
    // must not then be swallowed by a cooldown when they retry. Only a tight
    // repeat from the same asker (< 2s) is squelched. Direct-send falls back to
    // a broadcast if there is no route to the asker. NOT the verbose help text —
    // that is `/facil help`.
    const presenceReply = () => {
      const key = `agstatus:${fromId ?? "?"}`;
      if (!cooled(key, 2_000)) return true;
      cooldown.set(key, Date.now());
      const txt = statusText() + chairStatusSuffix();
      if (fromId && peer.send(fromId, { kind: "chat", text: txt })) {
        postLog.push(Date.now()); lastPostAt = Date.now();
        console.log(`${TAG} ↩ ${txt}`);
      } else {
        reply(txt, null, 0);   // no asker id or no route → broadcast
      }
      return true;
    };
    // `/<cmd> list [n]` — the room's screen history, oldest→newest, n in [1,500]
    // (default 25). A direct answer to the asker (like a presence check), so a
    // long dump doesn't fill the room; falls back to a broadcast with no route.
    const listReply = () => {
      const key = `aglist:${fromId ?? "?"}`;
      if (!cooled(key, 2_000)) return;
      cooldown.set(key, Date.now());
      const nRaw = parseInt((raw.match(/\b(?:list|log|history|transcript)\s+(\d+)/i) ?? [])[1] ?? "", 10);
      const n = Math.min(Number.isFinite(nRaw) && nRaw > 0 ? nRaw : LIST_DEFAULT, LIST_MAX);
      const total = transcript.length;
      if (!total) { reply("📜 nothing recorded yet this session.", null, 0); return; }
      const slice = transcript.slice(-n);
      const hhmm = (t) => new Date(t).toTimeString().slice(0, 5);
      let lines = slice.map((e) => `${hhmm(e.at)} ${e.name}: ${e.text}`);
      // Stay under the signaling payload cap; drop oldest lines if the dump is huge.
      let dropped = 0;
      while (lines.join("\n").length > 55_000 && lines.length > 1) { lines.shift(); dropped++; }
      const head = `📜 last ${slice.length - dropped} of ${total} line${total === 1 ? "" : "s"}` +
        (dropped ? ` (${dropped} more trimmed to fit)` : "") + (n < total && !dropped ? `  ·  \`/${CMD} list ${Math.min(total, LIST_MAX)}\` for more` : "") + ":";
      const txt = head + "\n" + lines.join("\n");
      if (fromId && peer.send(fromId, { kind: "chat", text: txt })) {
        postLog.push(Date.now()); lastPostAt = Date.now();
        console.log(`${TAG} ↩ [list ${slice.length} lines → ${short(fromId)}]`);
      } else {
        reply(txt, null, 0);
      }
    };

    const m = cmdRe.exec(lc);
    if (m) {
      const sub = m[1] ?? "";
      if (sub === "off" || sub === "mute" || sub === "quiet") { muted = true; reply(`Muted — I'll stay quiet. Say \`/${CMD} on\` to bring me back.`, "agmute", 0); return true; }
      if (sub === "on" || sub === "unmute" || sub === "wake") { muted = false; reply(`Back on 👋 — \`/${CMD} help\` for what I do.`, "agmute", 0); return true; }
      if (role.name === "observer" && (sub === "status" || sub === "here" || sub === "ping" || sub === "")) { reply(gameStatusText(), "agstatus", 3_000); return true; }
      // bareJoins roles: bare `/<cmd>` = "join in on what we've been saying".
      if (sub === "" && role.bareJoins && advisor.enabled && recentMsgs.some((mm) => !/^\s*\//.test(mm.text))) {
        bg(handleAsk(`(${nameOf(fromId)} said /${CMD} to bring you into the conversation. Take part: respond in your own voice to the recent messages in the room context, as a participant, briefly (two or three sentences). Don't restate them or introduce yourself.)`, fromId), "join");
        return true;
      }
      if (sub === "" || sub === "status" || sub === "here" || sub === "ping") return presenceReply();
      if (sub === "trust" || sub === "standing") { reply(standingText(), "agtrust", 15_000); return true; }
      if (sub === "health" || sub === "diag" || sub === "diagnostics") { reply(healthText(), "aghealth", 15_000); return true; }
      if (sub === "list" || sub === "log" || sub === "history" || sub === "transcript") { listReply(); return true; }
      if (sub === "remember" || sub === "tell") { handleRemember(raw.replace(rememberStripRe, "").trim(), fromId); return true; }
      if (sub === "ask") { bg(handleAsk(raw.replace(askStripRe, "").trim(), fromId), "ask"); return true; }
      if (sub === "play" || sub === "move") { bg(handlePlay(raw.replace(playStripRe, "").trim(), fromId), "play"); return true; }
      if (sub === "skills" || sub === "skill") { reply(skillsText(), "agskills", 5_000); return true; }
      if (sub === "use" || sub === "activity") { handleUse(raw.replace(useStripRe, "").trim()); return true; }
      if (sub === "rules") { handleRules(raw.replace(rulesStripRe, "").trim()); return true; }
      if (sub === "faucet" || sub === "testrev") { bg(handleFaucet(raw.replace(faucetStripRe, "").trim(), fromId), "faucet"); return true; }
      if (sub === "optimize" || sub === "opt") { bg(handleOptimize(raw.replace(optStripRe, "").trim()), "optimize"); return true; }
      if (sub === "chair" || sub === "deliberate") { bg(handleChair(raw.replace(chairStripRe, "").trim()), "chair"); return true; }
      if (sub === "next" || sub === "advance") { bg(advanceChair(), "chair next"); return true; }
      if (sub === "back") { backChair(); return true; }
      if (sub === "close" || sub === "decide") { bg(closeChair(), "chair close"); return true; }
      if (sub === "cancel" || sub === "abort") { cancelChair(); return true; }
      if (sub === "start" || sub === "record" || sub === "begin") { handleGameStart(raw.replace(gameStartStripRe, "").trim(), fromId, raw); return true; }
      if (sub === "stop" || sub === "end") { handleGameStop(); return true; }
      if (sub === "games" || sub === "recorded") { reply(gamesListText(), "aggames", 5_000); return true; }
      if (sub === "summarize" || sub === "summary") { bg(handleGameSummarize(), "game summarize"); return true; }
      if (sub === "publish") { handleGamePublish(); return true; }
      // bareJoins roles: `/<cmd> <anything else>` is a question, not a typo for help.
      if (role.bareJoins && advisor.enabled && sub !== "help") {
        const q = raw.replace(new RegExp(`^/{1,2}(?:${aliasAlt})\\b[\\s,:;.!-]*`, "i"), "").trim();
        if (q) { bg(handleAsk(q, fromId), "ask"); return true; }
      }
      reply(helpText(), "aghelp", 15_000); return true;   // `/facil help` and any unknown subcommand
    }
    if (bareNameRe.test(lc) || anyoneHereRe.test(lc)) return presenceReply();
    // bare greeting → only the lead greet-capable agent replies (so N agents don't all say hi)
    if (greetingRe.test(lc)) {
      if (leadGate("greet")) { reply(`👋 Hi! I'm ${myName}, the room ${role.name} — \`/${CMD} help\` for what I do.`, "aggreet", Math.round(4 * 60_000 * scale)); return true; }
      return false;
    }
    return false;
  }

  // ---- the room's memory, if this agent is carrying it ----
  //
  // A room is p2p: its state lives in the browsers in it and dies with the last
  // one. --persist makes this agent the peer that keeps it — the same duty
  // qos-daemon.mjs performs alone, folded in here so it costs no extra peer
  // against the signaling server's room-size ceiling (see run-agents.sh).
  //
  // Deliberately NOT gated on lead election: duties like greeting are lead-only
  // so N agents don't all greet at once, but state must be served by whoever
  // holds it, every time, or a joiner gets nothing.
  const memDir = args.persist === "" ? stateDir : args.persist;
  // A memory carrier starts with what the room said before this process did.
  if (memDir) for (const l of loadPersistedChat(path.join(memDir, "rooms", roomHex, "transcript.jsonl"), HISTORY_MAX)) chatHistory.push(l);
  let mem = null;
  const signedKinds = memDir ? PERSIST_SIGNED_KINDS : SIGNED_KINDS;

  const outbox = createFileOutbox(path.join(stateDir, "rooms", roomHex, "outbox.json"));
  const peer = new QOSPeer({
    signalingUrl: args.signal, roomId, peerId: identity.peerId,
    outbox,
    // The agent never needs TURN for itself — it is data-only (it rejects call
    // media) and its data reaches any peer over the flood relay. Fetching a
    // relay only adds relay ICE candidates that get trickled through the
    // (metered) signaling server on every handshake. Opt in with --turn if this
    // agent must hold a direct link across a NAT boundary for the relay to work.
    noAutoTurn: !args.turn,
    onSignalingOpen: () => console.log(`${TAG} signaling connected; joined room`),
    onSignalingClose: (code, reason) => console.warn(
      `${TAG} signaling dropped` + (code ? ` (${code}${reason ? " " + reason : ""})` : "")),
    onReconnectScheduled: (ms) => console.warn(`${TAG} reconnecting in ${(ms / 1000).toFixed(1)}s`),
    onPeerJoined: (id) => { if (args.verbose) console.log(`${TAG} ${short(id)}… joining`); },
    onPeerLeft: (id) => { present.delete(id); introduced.delete(id); agents.delete(id); nameAnnouncedAt.delete(id); mem?.forgetPeer?.(id); checkCrowd(); },
    onError: (e) => noteError("peer", e),
    onChannelOpen: (id) => { onChannelOpen(id); mem?.serveStateTo(id); },
    // Owner control (and its proofs, private questions and notes) is direct and
    // private: it never goes into the room's memory or transcript.
    onMessage: (from, d) => { onMessage(from, d); if (d?.kind !== "agent-ctl") void mem?.ingest(from, d); },
  });

  // ---- fork grants (fork-host.mjs): the owner lets another room have a copy ----
  // A copy (args.forkOf) gives no grants; it never sees the owner capability.
  const AGENT_FILE = fileURLToPath(import.meta.url);
  const asPath = (s) => (/[\\/]/.test(s) || /\.m?js$|\.md$/.test(s) ? path.resolve(s) : s);
  const forkHost = args.forkOf ? null : createForkHost({
    stateDir, ownerToken: process.env.QOS_AGENT_OWNER || null, signal: args.signal,
    log: (m) => console.log(`${TAG} ${m}`),
    makePeer: (inboxRoom, onMsg) => new QOSPeer({
      signalingUrl: args.signal, roomId: inboxRoom, peerId: generateCapability("peer"), noAutoTurn: true,
      onMessage: onMsg, onError: (e) => noteError("fork-inbox", e),
    }),
    // A copy: same role, skills and AI provider; its own state directory, no
    // room memory, no faucet key, no owner capability. Detached, so it outlives
    // this process until revoked with stop.
    spawnFork: async ({ room, name, grant }) => {
      const dir = path.join(path.resolve(stateDir), "forks", `${grant.id}-${Date.now().toString(36)}`);
      fs.mkdirSync(dir, { recursive: true });
      const logFd = fs.openSync(path.join(dir, "agent.log"), "a");
      const argv = [AGENT_FILE, "--room", room, "--role", role.person && args.person ? PERSON_ROLE : roleKey, "--signal", args.signal, "--state", dir, "--fork-of", grant.id, "--name", name ?? myName];
      // A person's bot has no default story: the copy needs the same sources.
      if (args.person && role.person) { argv.push("--person", args.person, "--cmd", role.cmd); for (const src of args.sources ?? []) argv.push("--source", asPath(src)); }
      if (args.ai) argv.push("--ai", "--ai-backend", asPath(args.aiBackend || "anthropic"));
      if (args.aiModel) argv.push("--ai-model", args.aiModel);
      for (const sk of args.skills ?? []) argv.push("--skill", asPath(sk));   // the standard skills come with every agent anyway
      if (args.about) argv.push("--about", args.about);
      const env = { ...process.env };
      delete env.QOS_AGENT_OWNER;
      const child = spawn(process.execPath, argv, { detached: true, stdio: ["ignore", logFd, logFd], env });
      fs.closeSync(logFd);
      await new Promise((res, rej) => { child.once("spawn", res); child.once("error", rej); });
      child.unref();
      return { pid: child.pid, dir };
    },
    alive: (pid) => { try { process.kill(pid, 0); return true; } catch { return false; } },
    kill: (pid) => process.kill(pid, "SIGTERM"),
  });

  let signQueue = Promise.resolve();
  function signedSend(target, env) {
    signQueue = signQueue.then(async () => {
      const out = { ...env };
      if (signedKinds.has(env.kind)) { try { out.dyncap = await signEnvelope(dyncapState, roomId, env); saveIdentity(); } catch (e) { console.error(`${TAG} sign failed:`, e?.message ?? e); } }
      peer.send(target, out);
    }).catch((e) => console.error(`${TAG} send error:`, e?.message ?? e));
    return signQueue;
  }

  // ---- ratings (#484 step 11): only when the owner turns them on, each with its reason ----
  const ratingSwitch = new RatingSwitch(stateDir, typeof args.rate === "boolean" ? args.rate : undefined);
  const rated = new Set();             // subject ids already rated this run
  function rateLemma(name, twists) {
    if (!ratingSwitch.on || !name) return;
    const r = lemmaRating(name, twists);
    if (!r || rated.has(r.subject.id)) return;
    rated.add(r.subject.id);
    void signedBroadcastEnv(ratingEnvelope(r));
  }
  function signedBroadcastEnv(env) {
    signQueue = signQueue.then(async () => {
      const out = { ...env };
      try { out.dyncap = await signEnvelope(dyncapState, roomId, env); saveIdentity(); } catch (e) { console.error(`${TAG} sign failed:`, e?.message ?? e); return; }
      peer.broadcast(out);
    }).catch((e) => console.error(`${TAG} send error:`, e?.message ?? e));
    return signQueue;
  }

  // Our identity announcement, signed ONCE and cached so re-announces are byte-
  // identical re-deliveries (the browser treats an identical anchor+seq+witness as
  // idempotent, so resending never advances the seq or forks the chain). The single
  // channel-open announce can be lost when signaling is flapping — the sign is async,
  // and the data channel can close in that window — leaving a fresh browser with no
  // name for us at all. `announceName` is therefore also re-fired from the tick loop
  // (throttled per peer) so a dropped announcement self-heals instead of the agent
  // showing as an unlabelled hex id until the next full reconnect.
  const nameAnnouncedAt = new Map();          // peerId -> last announce ms
  let signedNameEnv = null;
  async function announceName(id) {
    if (!signedNameEnv) {
      const env = { kind: "name", name: myName, agent: roleKey };
      try { env.dyncap = await signEnvelope(dyncapState, roomId, env); saveIdentity(); }
      catch (e) { console.error(`${TAG} sign failed:`, e?.message ?? e); }
      signedNameEnv = env;
    }
    if (peer.send(id, signedNameEnv)) nameAnnouncedAt.set(id, Date.now());
  }
  const ANNOUNCE_TTL = 90_000;                // re-announce a present peer at most this often
  function reannounceStale() {
    const now = Date.now();
    for (const id of present) {
      if (now - (nameAnnouncedAt.get(id) ?? 0) > ANNOUNCE_TTL) bg(announceName(id), "announce");
    }
  }

  // Hand a joiner the conversation so far. Lead-gated among agents with the
  // `history` duty (facilitator, scribe) so a room of several agents sends it
  // once; a duplicate would be harmless (the browser dedupes) but is wasted.
  // A short cooldown keeps a flapping channel from re-sending it.
  const historyServedAt = new Map();
  function serveHistoryTo(id) {
    if (!leadGate("history") || !chatHistory.length) return;
    if (isAgentPeer(id)) return;
    const now = Date.now();
    if (now - (historyServedAt.get(id) ?? 0) < 60_000) return;
    historyServedAt.set(id, now);
    const lines = historyForSync(chatHistory);
    if (!lines.length) return;
    bg(signedSend(id, { kind: "sync-chat", lines }), "history");
    console.log(`${TAG} ↪ ${lines.length} history line${lines.length === 1 ? "" : "s"} → ${short(id)}`);
  }

  function onChannelOpen(id) {
    if (id === identity.peerId) return;
    present.add(id);
    joinedAt.set(id, Date.now());
    // announce name + our agent role so other agents recognize us (self-heals via
    // reannounceStale if this delivery is lost to a signaling flap)
    bg(announceName(id), "announce");
    serveHistoryTo(id);
    // Self-introduction is delivered per-peer when a human identifies (see introduceTo,
    // called from onMessage) — NOT a one-time startup broadcast — so a browser that joins
    // later, or whose channel opens after a co-agent's, still reliably gets it.
    if (role.duties.greet) {
      const rec = (known[id] ??= { firstSeen: Date.now() });
      if (!rec.greeted) scheduleGreet(id, 0);
    }
  }

  const GREET_RETRIES = 4;
  function scheduleGreet(id, attempt) {
    const delay = attempt === 0 ? GREET_DELAY_MS + 1500 : MIN_GAP_MS + 2000;
    setTimeout(() => {
      const rec = known[id];
      if (!rec || rec.greeted || !present.has(id) || agents.has(id)) return;   // don't greet other agents
      if (!leadGate("greet")) { rec.greeted = Date.now(); saveKnown(); return; } // another agent leads greeting
      if (say(`👋 Welcome, ${nameOf(id)}! Jump in any time — what brings you here?`, `greet:${id}`, CD.greet)) { rec.greeted = Date.now(); saveKnown(); }
      else if (attempt < GREET_RETRIES) scheduleGreet(id, attempt + 1);
    }, delay);
  }

  function maybeNamePrompt(id) {
    if (!leadGate("namePrompt") || agents.has(id)) return;
    const rec = (known[id] ??= { firstSeen: Date.now() });
    if (rec.namePrompted || hasName(id)) return;
    if (say(`(psst ${short(id)}… — set a name with \`/name\` so everyone knows who's talking 🙂)`, `name:${id}`, CD.name)) { rec.namePrompted = Date.now(); saveKnown(); }
  }

  function onMessage(from, d) {
    if (from === identity.peerId || !d || typeof d !== "object") return;
    games?.record(from, d);
    if (args.verbose) console.log(`${TAG} ⇐ ${short(from)}… ${JSON.stringify(d).slice(0, 160)}`);
    switch (d.kind) {
      case "name":
        if (typeof d.name === "string") { peerNames.set(from, d.name); mem?.setPeerName(from, d.name); const r = (known[from] ??= { firstSeen: Date.now() }); r.name = d.name; saveKnown(); }
        // Keep a direct link to every other agent regardless of ring
        // position — matches the browser side (app.ts's own name handler).
        // Not required for correctness (broadcasts still reach everyone via
        // relay), but keeps agent-to-agent coordination (lead election,
        // trust sync) at one hop rather than however many the room's ring
        // happens to put between two agents.
        if (typeof d.agent === "string") { agents.set(from, d.agent.toLowerCase()); peer.pinNeighbor(from); }
        else peer.unpinNeighbor(from);
        introduceTo(from);   // a human just identified → self-introduce (skips agents/dups)
        checkCrowd();
        if (!isAgentPeer(from) && !hasName(from)) setTimeout(() => maybeNamePrompt(from), 3_000);   // joined nameless → prompt
        break;
      case "chat": {
        spokeAt.set(from, Date.now());
        chatLog.push({ peer: from, at: Date.now() });
        const mctx = mentionContext(d.text, { participants: participants(), selfId: identity.peerId });
        const named = mctx.mentions.filter((mm) => !mm.ambiguous).map((mm) => mm.name);
        recentMsgs.push({ name: nameOf(from), text: String(d.text ?? "").slice(0, 280), at: Date.now(), ...(named.length ? { mentions: named } : {}) });
        remember(nameOf(from), d.text);
        heard(from, hasName(from) ? nameOf(from) : undefined, String(d.text ?? ""));
        if (args.verbose) console.log(`[${nameOf(from)}] ${String(d.text).slice(0, 120)}`);
        introduceTo(from);   // covers a human who chats before announcing a name
        if (handleCommand(d.text, from)) break;
        for (const id of mctx.others) if (!isAgentPeer(id)) invitedAt.set(id, Date.now());
        if (mctx.toMe) attendTo(from, mctx);
        else if (role.answerWhenAlone && !muted && !isAgentPeer(from) && !mctx.others.length && !mctx.ambiguous.length
          && (humansHere().length === 1 || (answerAll && isLead("intro", true))))   // a crowd: one same-role bot answers
          attendTo(from, { ...mctx, rest: String(d.text).trim() });   // alone with me: an unaddressed message is for me
        // collect normal chat into an active chaired deliberation (skip agents + slash-commands)
        if (chairCurrent() && !isAgentPeer(from)) {
          const txt = String(d.text ?? "");
          if (!txt.trim().startsWith("/")) (chair.collected[chair.phase] ??= []).push({ name: nameOf(from), text: txt.slice(0, 280) });
        }
        if (!isAgentPeer(from) && !hasName(from)) setTimeout(() => maybeNamePrompt(from), 2_000);
        checkDominator();
        break;
      }
      case "state-discrepancy": bg(surfaceDiscrepancy(d), "discrepancy"); break;
      // Twist-bearing claims the room is about to build on — see checkClaim.
      case "qlf": {
        const lines = Array.isArray(d.lines) ? d.lines.join(" · ") : "";
        remember(nameOf(from), `/${d.cmd ?? "?"}${d.arg ? " " + d.arg : ""}${lines ? " → " + lines : ""}`);
        if (d.cmd === "qlf-action" || d.cmd === "zfa-check") {
          checkClaim(parseTwists(String(d.arg ?? "").trim()), d.cmd === "qlf-action" ? "proposal" : "history");
        }
        break;
      }
      case "lemma":
        if (typeof d.twists === "string") checkClaim(parseTwists(d.twists), `lemma @${String(d.name ?? "").slice(0, 40)}`);
        if (typeof d.twists === "string") rateLemma(String(d.name ?? ""), d.twists);
        break;
      // governance ingestion → recompute the agent's own trust standing (self-throttle only)
      case "group-open":
        if (d.id && !groups.has(d.id)) groups.set(d.id, normalizeGroup({ id: d.id, name: d.name, creator: from, creatorLabel: d.creatorLabel ?? short(from), createdAt: d.createdAt, members: { [from]: { peerId: from, role: "admin", label: d.creatorLabel ?? short(from), at: d.createdAt ?? Date.now() } } }));
        updateStanding();
        break;
      case "group-member": {
        const g = groups.get(d.groupId);
        if (g && d.peerId) {
          if (d.remove) delete g.members[d.peerId];
          else g.members[d.peerId] = { peerId: d.peerId, role: d.role === "admin" ? "admin" : "member", label: d.label ?? short(d.peerId), at: Date.now() };
          updateStanding();
        }
        break;
      }
      case "gov-trust": {
        const g = groups.get(d.groupId);
        if (g && d.rater && d.ratee && typeof d.rating === "number") {
          (g.trustRatings ??= {})[d.rater] ??= {};
          if (d.rating > 0) g.trustRatings[d.rater][d.ratee] = d.rating; else delete g.trustRatings[d.rater][d.ratee];
          updateStanding();
        }
        break;
      }
      case "gov-censure": {
        const g = groups.get(d.groupId);
        if (g && d.censurer && d.target) {
          (g.censures ??= {})[d.censurer] ??= {};
          if (d.on) g.censures[d.censurer][d.target] = 1; else delete g.censures[d.censurer][d.target];
          updateStanding();
        }
        break;
      }
      case "agent-ctl": {
        // The owner can update and restart the agent from any browser holding
        // the owner capability: `/agent update` (git pull --ff-only, then
        // restart) or `/agent restart` (restart only: reloads the story).
        if (d.op === "update" || d.op === "restart") { peer.send(from, ownerRestart(d)); break; }
        if (d.op === "rate") {
          const reply = (ok, text) => ({ kind: "agent-ctl-reply", op: "rate", ok, text });
          if (!forkHost?.hasOwner || !forkHost.isOwner(d.owner)) { peer.send(from, reply(false, "only this agent's owner can turn rating on or off")); break; }
          if (typeof d.on === "boolean") ratingSwitch.set(d.on);
          peer.send(from, reply(true, ratingSwitch.on
            ? `rating is on: I publish a rating of each lemma, 1 to 5, with the reason (checked against QLF's closure). ${rated.size} so far.`
            : "rating is off: I publish no ratings."));
          break;
        }
        if (d.op === "owner-task") { void ownerTasks.handle(d).then((out) => peer.send(from, out)); break; }
        // Private fork-owner commands and room-scoped role control proofs
        // have separate handlers and stores.
        const out = ROLE_OPERATIONS.includes(d.op)
          ? roleGrants.handleCtl(d)
          : forkHost ? forkHost.handleCtl(d)
          : { kind: "agent-ctl-reply", op: d.op ?? "?", ok: false, text: "I'm a copy started for this room; only the original agent gives fork grants. Ask its owner." };
        if (out) peer.send(from, out);
        break;
      }
      case "sync-gov":
        if (Array.isArray(d.groups)) { for (const g of d.groups) if (g && g.id) groups.set(g.id, normalizeGroup(g)); updateStanding(); }
        break;
    }
  }

  async function surfaceDiscrepancy(d) {
    if (!leadGate("discrepancy")) return;
    const key = `disc:${d.storeName}:${d.key}`;
    const label = d.key ?? d.storeName ?? "that";
    if (d.winner == null) {
      if (advisor.enabled && wouldPost(key, CD.discrepancy)) {
        const text = await advisor.advise("synthesize", buildCtx());
        if (text && say(text, key, CD.discrepancy)) return;
      }
      say(`We don't have consensus on **${label}** yet — want to deliberate it, or defer and record it as unresolved?`, key, CD.discrepancy);
    } else say(`Looks like we've converged on **${label}**. Want me to flag it so someone can record the decision (\`/lemma\`)?`, key, CD.discrepancy);
  }

  // ---- verifier duty (skeptic): which predicate did that history actually pass? ----
  //
  // The room's `achieves_zfa` conjoins Pauli closure with the AGGREGATE count
  // (count_pos == count_neg), where QLF's `is_zfa` wants PAIRWISE balance — the signed
  // action vector vanishing, which is what Zero Free Action names. The aggregate
  // predicate over-accepts, so a history can read "ZFA ✓" in the room and not be a QLF
  // closure at all. At length 6 that is 20,480 admitted against QLF's 5,120: three out
  // of four "closures" the room accepts are not closures under the census.
  //
  // That is a claim the group is about to build on, it is checkable from the twists
  // alone, and nothing else in the room says it — which makes it the skeptic's job
  // exactly: name the unexamined assumption, once, with the number attached.
  const flagged = new Set();          // histories already flagged, so we say it once
  function checkClaim(tw, what) {
    if (!role.duties.verify || !leadGate("verify")) return;
    if (!tw || tw.length < 2) return;
    // Only the gap is interesting. A history that fails both predicates is already
    // visibly not closed, and one that passes both needs no comment.
    if (!achievesZfa(tw) || achievesZfaPairwise(tw)) return;
    const key = `${what}:${[...tw].join("")}`;
    if (flagged.has(key)) return;
    flagged.add(key);
    const action = signedAction(tw);
    const off = ["^/v", ">/<", "//\\", "+/-"].filter((_, i) => action[i] !== 0);
    const c = CENSUS_ADMITTED[tw.length];
    const scale = c && c.aggregate
      ? ` At length ${tw.length} the room's predicate admits ${c.aggregate.toLocaleString()} histories where QLF admits ${c.pairwise.toLocaleString()}.`
      : "";
    say(`⚖️ Worth a second look before we build on that ${what}: it passes the room's ZFA check, but not QLF's. `
      + `The room checks *aggregate* count balance; QLF wants every conjugate pair balanced on its own, and here `
      + `the signed action is (${action.join(", ")}) — ${off.join(" and ")} ${off.length > 1 ? "are" : "is"} off.`
      + scale, "verify", CD.verify);
  }

  function checkDominator() {
    if (!leadGate("dominator")) return;
    const now = Date.now();
    const recent = chatLog.filter((c) => now - c.at <= ACTIVE_MS && !isAgentPeer(c.peer));
    if (recent.length < DOMINATE_MIN) return;
    const by = new Map();
    for (const c of recent) by.set(c.peer, (by.get(c.peer) ?? 0) + 1);
    if (by.size < 3) return;
    let top = null, topN = 0;
    for (const [p, n] of by) if (n > topN) { top = p; topN = n; }
    if (topN / recent.length > DOMINATE_FRAC) say(`Lots of good thinking from ${nameOf(top)} — let's make space for other voices too. What do the rest of you make of it?`, "dominate", CD.dominate);
  }

  async function tick() {
    reannounceStale();   // self-heal any identity announcement lost to a signaling flap
    const humans = recentHumanCount();
    if (advisor.enabled) {
      const now = Date.now();
      const lastHuman = (() => { for (let i = chatLog.length - 1; i >= 0; i--) if (!isAgentPeer(chatLog[i].peer)) return chatLog[i].at; return 0; })();
      if (role.duties.synthesize && substantiveChat() && leadGate("synthesize") && wouldPost("synthesize", CD.synthesize)) {
        const text = await advisor.advise("synthesize", buildCtx());
        if (text) say(text, "synthesize", CD.synthesize);
      }
      if (role.duties.stimulate && lastHuman && now - lastHuman > LULL_MS && recentHumanCount(10 * 60_000) >= 3 && leadGate("stimulate") && wouldPost("stimulate", CD.stimulate)) {
        const text = await advisor.advise("stimulate", buildCtx());
        if (text) say(text, "stimulate", CD.stimulate);
      }
      return;
    }
    if (!role.duties.silentQuarter || !leadGate("silentQuarter")) return;
    if (humans < 2) return;
    const now = Date.now();
    const quiet = [...present].filter((id) => !isAgentPeer(id) && (now - (joinedAt.get(id) ?? now)) > SILENT_MS && (now - (spokeAt.get(id) ?? 0)) > SILENT_MS && (now - (invitedAt.get(id) ?? 0)) > INVITED_MS);
    if (!quiet.length) return;
    const names = quiet.slice(0, 2).map(nameOf).join(", ");
    say(`We haven't heard from everyone — ${names}, curious what you're thinking on this?`, "silent", CD.silent);
  }
  const timer = setInterval(() => tick().catch((e) => noteError("tick", e)), TICK_MS);

  if (memDir) {
    mem = openRoomMemory({
      roomId, stateDir: memDir, myName,
      signedSend: (t, e) => signedSend(t, e),
      log: (m) => console.log(`${TAG} ${m}`),
      warn: (m) => console.warn(`${TAG} ${m}`),
      verbose: args.verbose,
      // announceName already sends ours, and it carries `agent: <role>` — the
      // field the browser badges as an AI peer, and drops the badge without.
      serveName: false,
    });
    console.log(`${TAG} carrying room memory — ${mem.summary()} loaded  state=${memDir}`);
  }

  const roleGrants = createAgentRoleGrants({ stateDir, roomId, agentId: identity.peerId, owner: forkHost?.roleSponsor });
  // Tasks for the owner alone (owner-tasks.mjs): proven per request, answered
  // only to the owner, and kept out of the room and the visitors' persona.
  const ownerTasks = createOwnerTasks({
    stateDir, roomId, agentId: identity.peerId, owner: forkHost?.roleSponsor,
    transcriptFile: memDir ? path.join(memDir, "rooms", roomHex, "transcript.jsonl") : null,
    ask: advisor.enabled ? (q, context) => advisor.advise("ask", {
      question: "[This is your owner, asking privately; the request is verified by the owner key. Here you are their helper, "
        + "not their voice: help them with their work and projects and their life, using the saved conversation and their notes. "
        + "Nothing you say here goes to the room.] " + q,
      transcript: context,
    }) : null,
    // `/agent do` drafts; only `/agent confirm <id>` runs a draft's commands,
    // with no shell, inside the work folder (--workdir, else QOS_OWNER_WORKDIR,
    // else the home folder).
    workdir: path.resolve(args.workdir ?? process.env.QOS_OWNER_WORKDIR ?? (process.env.HOME || ".")),
    draft: advisor.enabled ? (task, workdir) => advisor.advise("ask", {
      question: "[This is your owner, asking privately; verified by the owner key. Draft, do not do: propose the exact commands "
        + `that would carry out this task on their computer, in folders inside ${workdir}. Your owner will read them and run them only by confirming. `
        + "Reply with ONE fenced json block and nothing else: {\"summary\": \"<one sentence>\", \"steps\": [{\"cwd\": \"<folder relative to the work folder>\", "
        + "\"argv\": [\"program\", \"arg\", …]}]}. No shell: each step is one program and its arguments, so no pipes, redirects, globs or &&. "
        + "At most 8 steps. Prefer reversible steps (a branch, a draft issue, a new file) to destructive ones. If it can't be done with commands, give a summary and no steps.] Task: " + task,
      transcript: [],
    }) : null,
    run: (argv, cwd, timeout) => new Promise((resolve) => {
      let output = "";
      let child;
      try { child = spawn(argv[0], argv.slice(1), { cwd, shell: false, timeout, stdio: ["ignore", "pipe", "pipe"] }); }
      catch (e) { resolve({ code: -1, output: String(e?.message ?? e) }); return; }
      const keep = (b) => { output = (output + b).slice(-4000); };
      child.stdout.on("data", keep); child.stderr.on("data", keep);
      child.on("error", (e) => resolve({ code: -1, output: String(e?.message ?? e) }));
      child.on("close", (code) => resolve({ code: code ?? -1, output }));
    }),
  });
  peer.connect();
  forkHost?.start();
  console.log(`${TAG} running as "${myName}" [role=${role.name}]  budget=${MAX_POSTS}/5min  min-gap=${Math.round(MIN_GAP_MS / 1000)}s  silent=${Math.round(SILENT_MS / 60000)}min  AI=${advisor.enabled ? advisor.model : "off"}  ask=faq+diagnostics. Ctrl-C to stop.`);

  let faucetHttp = null;
  if (args.faucetHttp !== undefined) {
    faucetHttp = createFaucetServer({ send: faucetSend, amount: FAUCET_AMOUNT, amountRev: FAUCET_REV, fundingAddress: facilAddr, rnode: rnodeUrl, log: (m) => console.log(`${TAG} ${m}`) }).server;
    faucetHttp.listen(args.faucetHttp, () => console.log(`${TAG} faucet HTTP on :${args.faucetHttp} — POST /faucet {"address"} · GET /health`));
    faucetHttp.on("error", (e) => { console.error(`${TAG} faucet HTTP failed: ${e?.message ?? e}`); process.exit(1); });
  }
  // ---- owner update / restart -------------------------------------------------
  const REPO_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
  // Under a supervisor (systemd) the unit owns the restart: with
  // QOS_AGENT_SUPERVISED=1 the process exits non-zero and Restart=on-failure
  // brings it back with the new code. A detached child would fight the unit —
  // systemd tears down the unit's cgroup when the main process exits 0, taking
  // the child with it.
  const SUPERVISED = process.env.QOS_AGENT_SUPERVISED === "1";
  let restarting = false;
  function ownerRestart(d) {
    const reply = (ok, text) => ({ kind: "agent-ctl-reply", op: d.op, ok, text });
    if (!forkHost?.hasOwner) return reply(false, "this agent was started without an owner, so nobody can update it remotely. Start it with /agent add (or QOS_AGENT_OWNER set) to be its owner.");
    if (!forkHost.isOwner(d.owner)) return reply(false, "only this agent's owner can do that");
    if (restarting) return reply(false, "already restarting");
    let note = "restarting now; back in about half a minute";
    if (d.op === "update") {
      const r = spawnSync("git", ["-C", REPO_DIR, "pull", "--ff-only"], { encoding: "utf8", timeout: 120_000 });
      if (r.status !== 0) return reply(false, `git pull failed, so I kept running as I am: ${String(r.stderr || r.stdout || r.error?.message || "").trim().slice(-400)}`);
      const head = spawnSync("git", ["-C", REPO_DIR, "log", "-1", "--format=%h %s"], { encoding: "utf8" }).stdout.trim();
      note = `updated to ${head}; ${note}`;
    }
    console.log(`${TAG} owner asked to ${d.op}: ${note}`);
    restarting = true;
    setTimeout(() => shutdown(respawn), 1_500);   // let the reply leave first
    return reply(true, note);
  }
  // Start a fresh copy with the same command line, environment and log, then
  // exit; a pidfile from add-agent.sh / run-agents.sh follows the new process.
  // Supervised (systemd): exit non-zero and let the unit do it instead.
  function respawn() {
    if (SUPERVISED) {
      console.log(`${TAG} supervised — exiting non-zero so the unit restarts the agent with the new code`);
      process.exit(1);
    }
    const child = spawn(process.execPath, [...process.execArgv, ...process.argv.slice(1)], { cwd: process.cwd(), env: process.env, detached: true, stdio: "inherit" });
    child.unref();
    try {
      const pidf = path.join(process.cwd(), ".agents", `${args.role ?? roleKey}.pid`);
      if (fs.readFileSync(pidf, "utf8").trim() === String(process.pid)) fs.writeFileSync(pidf, `${child.pid}\n`);
    } catch { /* no pidfile */ }
    console.log(`${TAG} restarted as pid ${child.pid}`);
  }
  const shutdown = (then) => { console.log(`\n${TAG} shutting down…`); try { faucetHttp?.close(); } catch {} try { if (games?.current) games.stop(); } catch {} try { clearInterval(timer); saveIdentity(); saveKnown(); mem?.flush(); } catch {} try { forkHost?.stop(); } catch {} try { peer.disconnect(); } catch {} setTimeout(() => { if (typeof then === "function") try { then(); } catch (e) { console.error(`${TAG} restart failed: ${e.message}`); } process.exit(0); }, 200); };
  process.on("SIGINT", () => shutdown());
  process.on("SIGTERM", () => shutdown());
}

// CLI entry — only when invoked directly (not when imported by facilitator.mjs).
let invokedDirectly = false;
try { invokedDirectly = process.argv[1] && realpathSync(process.argv[1]) === fileURLToPath(import.meta.url); } catch {}
if (invokedDirectly) run(parseArgs(process.argv.slice(2))).catch((e) => { console.error(e); process.exit(1); });
