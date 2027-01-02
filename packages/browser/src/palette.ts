// palette.ts — what commands exist, and the UI that offers them.
//
// The catalogue and the menu belong together: `SLASH_COMMANDS` is what the
// autocomplete matches against, `CMD_HELP` is what `/help <command>` prints, and
// `QUICK_ACTIONS` is the toolbar above the input. All three answer the same
// question — what can be typed here — and drift apart when they live apart.
//
// app.ts keeps the input element and the command dispatcher; this keeps what
// they offer.

import { commandVisible, featureVisible, applyExperienceToDocument, minTierFor,
         EXPERT_EXPERIENCE, type ExperienceState, type FeatureId } from "./tiers.js";

// Per-command detailed help, shown by `/help <command>`. Keep each entry to a
// few scannable lines: syntax, key subcommands, and a short note/example.
export const CMD_HELP: Record<string, string[]> = {
  help: ["/help — list all commands.", "/help <command> — detailed help for one command (e.g. /help note)."],
  id: ["/id — show your peer ID and its ZFA proof (twist counts, spectral gap)."],
  name: ["/name <your name> — set the display name peers see in chat and the roster (same as the name field at the top).",
         "/name — with no argument, shows your current name.",
         "Your name is broadcast to peers (a signed `name` envelope) so they relabel you; it persists on this browser."],
  password: ["/password — encrypt your identity (the dyncap seed behind your anchor) under a password and get a qos-vault:v1:… recovery string.",
             "Prompts for the password in a masked dialog — it never enters the chat. Keeps your current anchor, so restoring it elsewhere is still you.",
             "If you're in any groups, it also replicates the encrypted vault into them (pure p2p) under your display-name handle — so you can recover with just /login <handle> after rejoining, no string to carry.",
             "/password show — re-display the recovery string saved on this browser.",
             "The vault is ciphertext (safe for peers to hold); only your password decrypts it. Don't run the same identity live in two browsers at once (it forks)."],
  login: ["/login <handle> — restore a former identity from the encrypted vault replicated in a group you've rejoined (pure p2p, no blob to carry). Prompts only for the password.",
          "/login — restore from a recovery string instead: paste your qos-vault:v1:… string (or leave blank to use this browser's saved one) + password.",
          "On success your seed/anchor and display name are restored, your group membership is re-linked to the restored identity, and it's re-announced so peers recognize you again. Wrong password fails cleanly with no change."],
  cap: ["/cap [label] — mint a new random ZFA capability token, local only (not broadcast).", "e.g. /cap alice-read"],
  grant: ["/grant [label] — mint a ZFA capability token AND broadcast it to the room.", "e.g. /grant moderator"],
  record: ["/record — start recording your screen with audio; /record again (or the ⏹ button) stops and saves it.",
           "Records what is on your screen, so it keeps whatever you had up — call tiles, chat, another window — and needs no call in progress.",
           "Audio: your mic, plus the tab's audio if you tick “Share tab audio” in the picker — that is what captures the other voices in the room.",
           "Saved as a .webm download (15 fps, ~540 MB/hour). The room is told when you start and stop."],
  file: ["/file add — pick files: each is hashed, its bytes kept in this browser, and an entry announced to the room.",
         "/file list [--mine|--here] — what the room has: ● you hold it · ◉ a peer here holds it · ○ no holder present · ⚠ none seen in a week.",
         "/file holders <hash|name> — who has these bytes right now, and when a holder was last seen if nobody does.",
         "/file get <hash|name> — fetch it from a holder: asked of one peer, written as it arrives, and verified against its hash before it is kept (up to 64 MB). /file cancel gives up.",
         "/file drop <hash|name> — stop holding the bytes; the entry stays, because what the room has and what you keep are different facts.",
         "/file forget <hash|name> — retract the entry: for everyone if you added it, from your view otherwise.",
         "A file's name IS its content hash, so adding the same file twice is one entry and a copy from anyone is verifiable. Fetching from another peer comes next (#100); today the index is the useful part."],
  conn: ["/conn — every peer connection with its channel, connection and ICE state. The room already says this by itself when a peer will not connect; this is for looking before that, or at everyone at once.",
         "channel open is the only state that means you can talk. ice 'checking' that never ends means candidates that never pair; 'failed' means no path at all (/ice test); connected-with-no-channel is a different fault again.",
         "Local only — nothing is broadcast."],
  reset: ["/reset — give this browser a fresh peer ID and forget which dyncap anchors it has seen, then reload. Identity, name, groups and vault are kept.",
          "For when peers show you as a bare hex id, or ⚠ / contested, after a /login recovery or a half-cleared storage — a fresh peer ID lets everyone re-recognise you cleanly.",
          "/reset identity — the harder version: a brand-new dyncap seed too, so you rejoin as a different person. Room content (lemmas, notes, polls) is untouched either way. Local only, asks first."],
  version: ["/version — the build this browser is running, the signaling server and rnode it is pointed at, and whether WebRTC exists here.",
            "The first question of any connection puzzle is whether everyone is on the same build; this is how it gets answered without opening the sidebar."],
  ice: ["/ice last — show the last test result again; it is kept on this device, so whatever closed it does not lose it.",
        "/ice test — what your network actually allows: host (same LAN), srflx (STUN answered), relay (a TURN server is available).",
        "/ice list — the servers a connection may use. /ice turn turn:host:3478 <user> <pass> adds your own relay instead; /ice stun stun:host:3478 adds a STUN server; /ice reset restores the default.",
        "Why it matters: STUN only tells each side its public address — the connection is still direct. Two peers behind symmetric NAT (corporate networks, mobile CGNAT, a NAT'd container) have no address pair that works, so the handshake fails permanently and no amount of retrying helps. Chat can survive this over the room's relay overlay; a call cannot — a MediaStreamTrack can't flood the same way, so without a relay two networks means no video, silently.",
        "/ice auto on|off — by default a short-lived, Cloudflare-minted TURN credential is fetched fresh from the signaling server at every connect, so calls across networks work out of the box. /ice auto off opts out (whose machine your media passes through is still your call); /ice turn substitutes your own relay instead.",
        "/ice is local: its output is never broadcast, because a TURN entry carries a username and password.",
        "Reconnect (Disconnect, then Connect) after changing any of this."],
  zfa: ["/zfa <token> — validate a cap:label:hex capability; shows ZFA balance, spectral gap, twist counts."],
  braket: ["/braket <state> [state …] — evaluate bra-ket states as 2×2 density matrices.", "states: 0 1 + - i -i  (space-separated = superposition).", "e.g. /braket 0 1   ·   /braket -i"],
  qucalc: ["/qucalc [twists | @name | cap:token] — evaluate a RhoQuCalc twist sequence's ZFA balance.", "twists: symbolic ^v<>/\\+- or hex 0-7; compose lemmas with @name (or @[multi word]).", "e.g. /qucalc +-+-   ·   /qucalc @major @minor"],
  conj: ["/conj <twists> — Hermitian adjoint (reverse + parity-flip); flags self-adjoint inputs.", "Identity: E + E† ≡ ZFA. Accepts @name and cap:token too."],
  freq: ["/freq [n | twists] — ZFA frequency spectrum; C(2n,n) arrangements at level n (the 2:1 harmonic ladder)."],
  "qlf-action": ["/qlf-action <twists> — propose a QuCalc history string for the room to verify.", "The collaborative-study surface over the ZFA kernel; broadcast for /zfa-check.", "e.g. /qlf-action ^v<>/\\+-"],
  "zfa-check": ["/zfa-check <twists> — verify ZFA closure locally: is_zfa = is_count_balanced ∧ is_pauli_closed.", "Each peer runs its own kernel; no trusted evaluator. e.g. /zfa-check ^v^v"],
  coupling: ["/coupling [<twists> …] — classify a joint closure: independent, product, or coupled.",
             "No arguments cuts the room along what peers proposed with /qlf-action, one part each.",
             "Coupled means only the join closes — a shared closure, not two side by side.",
             "Sector counts are the QLF census's; baseline 80.3% coupled. e.g. /coupling ^ v"],
  search: ["/search [position] — the admissible next closures from a QuCalc position, computed in your browser (no service).",
           "The search is the experiment — truth divination: it asks the substrate which a-priori possibilities close from here (truth is what closes).",
           "A closure is logical closure, not evidence about the world: it becomes evidence only with an observation in its provenance.",
           "No position cuts the room along peers' /qlf-action proposals — one enumeration, shared listeners, a meeting of minds.",
           "Each discovered event becomes a room lemma, integer-named in discovery order (@1, @2, …), so a re-run finds them already known. --no-save opts out; --save-cap N raises the ceiling (default 32).",
           "Position: symbolic ^v<>/\\+-, @lemma, or cap:token. Flags: --depth N · --limit N · --events|--possibilities · --full · --no-save · --save-cap N.",
           "Result is broadcast (the room's shared experiment). A port of quantum-logical-framework's qucalc_search.py, run in a Web Worker — every peer computes the same closures from the same algebra."],
  solve: ["/solve [position] — pick the one closure the substrate takes from a position, and hand you that path.",
          "The complement of /search: search renders every way to close (the experiment); solve selects one (least free action).",
          "Every peer computes the same path, so a shared /solve is logical closure — not validated truth until an observation backs it.",
          "Cascade: min peak excursion → min depth → phase +1 → lexicographic — deterministic, so every peer computes the same path.",
          "Widens the search horizon until something closes; if nothing does within depth 7, reports the residual action vector still owed.",
          "Position: symbolic ^v<>/\\+-, @lemma, cap:token, or none (the room's joined /qlf-action proposals). --all shows the ranked shortlist; --no-save skips the lemma. The chosen path is saved as an integer-named lemma and broadcast."],
  delegate: ["/delegate <name> to <task> — ask someone to do something. One other person agrees and it is theirs; an objection stops it.",
             "/delegate <name> decides <question> [| choice, choice] — let someone decide for the group. Use “me” for yourself.",
             "/delegate in <group>: <name> to <task> — for a group: only its members take part. --wait [2h] starts it only after that long with no objection (a day if you leave the time out). --vote has the group vote on it; --go starts it at once where that is allowed.",
             "/delegate second|object|withdraw|accept|decline|done|take|vote [id] [reason, note or answer] · pass [id] <name> · change <id> <name> to <task> · list.",
             "This is not /gov delegate, which hands over your own vote."],
  estimate: ["/estimate new <question> — open a robust group numeric estimate (median by default).",
             "/estimate <number> — submit your estimate · /estimate status — median + IQR · /estimate close.",
             "--mean for the mean tally; median is whale/outlier-resistant. Used by gov-9stage & colab-study."],
  ballot: ["/ballot — a secret ballot (experimental, #504). Off until you run /ballot on; /ballot off turns it off again.",
           "Steps: use <rho:id> · start <issue> <t> <addr…> · key · vote <issue> <choices> · tally · result · status.",
           "Each share is ML-KEM encrypted to its tallier and sent to the room; only that tallier opens it. Talliers must be online to receive shares before close.",
           "Totals are rebuilt from the chain; small groups get a warning that totals may show how people voted."],
  dump: ["/dump — summary of all logic shared this session."],
  lemma: ["/lemma — list named lemmas.",
    "/lemma <claim> [| <twists>] — register a claim. Mark one word as the handle with @:",
    "  /lemma All men are @mortal   →  name @mortal, claim “All men are mortal”",
    "  /lemma @concl Socrates is mortal | @mortal @man   →  explicit twists composed from refs",
    "A bare multi-word name works too (/lemma socrates is a man → @[socrates is a man]); so does the old /lemma [name] twists.",
    "Twists (after |, or legacy space form): symbolic ^v<>/\\+- · hex 0-7 · cap:token · @ref1 @ref2. Omitted → auto-allocated from the handle."],
  decide: ["/decide <what the room decided> — record a decision as a room lemma, with no twist syntax.",
           "Everyone sees it in Decisions; the underlying lemma and its capability are available at Advanced/Expert.",
           "/decision is an alias. The Decision toolbar button asks for the sentence."],
  request: ["/request <name> — broadcast that you need @name; whoever holds it sees a /pass prompt."],
  pass: ["/pass <name> <peer> — transfer a lemma @name directly to a named peer (removed from yours).", "multi-word: /pass [name with spaces] Alice"],
  note: ["/note [list] — held notes / currencies / receipts.   /note balance [currency]",
         "/note declare <currency> — issue a currency.",
         "/note grant <cur> <N> [| terms] — mint a denomination-N note; with terms → a stamped series cap:note-cur~hash.",
         "/note pass <cur> <N> <peer> · redeem <cur> <N> <issuer> · split <token> <a> · merge <t1> <t2>",
         "/note terms <cur[~hash]> · accept <cur~hash> — terms must be accepted before redeeming."],
  poll: ["/poll new <q> [| seed1, seed2] [ranked] — open a poll (approval or ranked-choice IRV); no seeds = open nominations.",
         "/poll add <option> · vote [id] <choices> · lock · close · status · remove · list",
         "ranked vote uses >, e.g. /poll vote pizza > salad > tacos",
         "add blind at the end to hide the counts from each person until they vote (on screen only: ballots are not secret); also /gov vote … blind, /gov rate … blind"],
  bridge: ["/bridge on | off | status — turn this room's Discord bridge on or off, or ask its status (any member)."],
  consent: ["/consent open <proposal> [| seconds] · object <id> <reason> · withdraw <id> · abstain <id> · status · close"],
  ideate: ["/ideate open <question> [| seconds per phase] [| anonymous] — start a voluntary sealed round; anonymous hides from the room who wrote which idea (the opener's browser still receives each one).",
           "/ideate commit [round] <idea> · reveal [round] · withdraw [round] · status [round]",
           "/ideate lock [round] · close [round] · poll [round] — opener controls.",
           "/ideate forecast off|ask|required — local preference for rounds you open; off by default."],
  wiki: ["/wiki new <title> [| paragraph | …] — a Federated Wiki page for the room (fedWiki JSON, journal kept).",
         "/wiki show <page> — open it: a Voices bar switches between the canonical page, each peer's fork and imports.",
         "/wiki add <page> <text> · edit <page> <#> <text> · remove <page> <#> · move <page> <#> <to#> — editing a page you don't own forks it into your own voice.",
         "/wiki fork <page> · diff <page> [other] · voices <page> · list",
         "/wiki propose <page> — propose your fork for the page · approve|reject <page> [name] · withdraw <page> · proposals [page]",
         "/wiki rule <page> [n] — owner: a change needs your approval and n approvals in all (default 1), or n approvals from others (at least 2). Your reject, or 2 more rejects than approvals, drops it.",
         "/wiki import <url> (a fedWiki site/slug.json or /view/ lineup) · import (pick a .json) · export <page> [copy]",
         "pages: <slug> (canonical), mine/<slug>, <name>/<slug>, or @wiki:<scope>/<slug>"],
  forget: ["/forget <poll <id> | lemma <name> | note <token|cur denom> | group <name>> — remove an item.",
           "poll/lemma/group: the owner retracts for everyone (tombstoned, won't re-sync back); others hide it locally.",
           "note: deletes a held note (destroys its value, confirm required)."],
  gov: ["/gov new <name> · show <name> · list — liquid-democracy groups.",
        "/gov member invite <peer> [admin] · accept · decline · leave",
        "/gov uri [rho:id:…] — show the group's on-chain record, or (admin) record where it was deployed; every member gets it and /rholang read fetches it.",
        "/gov locker [rho:id:…] — show, or (admin) record, the locker the group shares. A member with no locker of their own then reaches the group's automatically.",
        "/gov delegate <member> [on <issue>] · undelegate [on <issue>] — your vote flows to your delegate unless you vote (per-issue overrides global).",
        "/gov trust <member> <0-5> — confer a trust level BELOW your own (0 clears); admins are the root (5). Your opinion: it changes no vote unless the group counts by trust.",
        "/gov weights [equal|trust] — show or change how the group's votes count: one member, one vote (default) or 1 + trust level. An admin records it, or a member opens a group vote on it.",
        "/gov rate <person|file|group|@lemma> [rms|median|max] — ask the group to rate it: a vote with 1–5 stars; once closed, its root mean square (or the median or highest rating, if chosen) is the group's rating.",
        "/gov delegating [go|second|wait [2h]|vote] — how this group's delegations start: at once, when one other member agrees (default), that and then a set time with no objection, or by a group vote on each. Changed the way /gov weights is.",
        "/gov weights by admin|vote — who may change it: an admin (default) or only a group vote. Once it's a vote, only a vote switches it back.",
        "/gov outside on|off — may members delegate a vote to a connected group (off by default). Then /gov delegate <group> [on <issue>] [for <days>], /gov ask <issue> to <group>, /gov answer <question> [signed]; members-only on /gov vote keeps a question for members. /gov trust <group> <0-5> rates another group from outside it: its answers weigh 1 + its level where votes count by trust.",
        "/gov vote <issue> | a, b signed — a signed issue (never the default): each vote cast on it is signed, lasting proof of how that person voted, so the decision can be checked later. /gov check [issue] — recount a closed signed issue in this browser and say what is and isn't proved, including each connected group's signed answer.",
        "/gov connect|disconnect <group> — this group's side of a connection; connected while both groups' admins say so.",
        "/gov release <issue> to <group> [confirm] — preview, then send a decided question to a connected group: the whole record if open once decided, else the result and count. Can't be taken back.",
        "/gov openness [open|partly|closed] [open|partly|closed] — how much non-members are shown while deciding, then once decided (default open). Fixed on each question when it opens; members always see everything; a chain push leaves out questions that weren't fully open.",
        "/gov censure <member> · uncensure <member> — flag undeserved trust; a ⅔ quorum of eligible censurers (min 2, even over an admin) discredits the target and slashes their vouchers.",
        "/gov vote <issue> | opt1, opt2 [ranked] — opens a delegation- and trust-weighted poll bound to the issue.",
        "/gov treasury declare|grant <m> <n>|balance · kudos <m> <n>|balance · say <msg> · status",
        "full reference: Governance.md"],
  rdv: ["/rdv swap <giveCur> <giveN> <getCur> <getN> <peer> — propose an atomic N-party swap (all-or-nothing).",
        "/rdv accept <id> · reject <id> · abort <id> · counter <id> <giveCur> <giveN> <getCur> <getN> · list"],
  dyncap: ["/dyncap status — your anchor / current seq / chain depth.", "/dyncap peers — all peers' anchors and seq depths (fork/contested flags)."],
  agent: ["/agent — the AI agents in this room, and the command each answers to.",
          "/agent add [role] [name] — copies the one command that adds an agent to this room: paste it into a terminal on any computer with git and Node 18+. It installs itself, joins within seconds, and stays while that computer is on. You need your own AI account on that computer: the claude CLI logged in, or your own ANTHROPIC_API_KEY or DEEPSEEK_API_KEY.",
          "/agent claude [role] [name] — the same request worded for a Claude Code session (claude.ai/code), for when you have no terminal. Its environment must allow the signaling server, and the agent lasts only while that session is active.",
          "--ai claude|anthropic|deepseek|none picks the model provider (each a plugin in scripts/qos-cli/ai-providers; add your own there), --model a model. Keys (DEEPSEEK_API_KEY, ANTHROPIC_API_KEY) are set on the agent's computer — never typed into the room. With no --ai it uses the claude CLI if present, else whichever key is set.",
          "Every agent knows the standard activities (brainstorm, debate, retrospective, story-round, twenty-questions, word-chain): in the room /<role> use <activity> starts one, /<role> rules shows it, /<role> play <move> takes a turn. --skill <name> makes one the starting activity; --skill /abs/path.md adds your own rules file.",
          "/agent role-grant <action> <minutes> [agent] | <purpose> · role-grants · role-revoke <action>",
          "/agent rate on|off [agent] — as the agent's owner, stop or resume its ratings. Ratings are on by default: an agent rates as freely as a person; today it rates lemmas against QLF's closure and says why.",
          "/agent grant [agent] [uses N] [days D] — as the agent's owner (the browser that added it), get a fork grant: whoever you give it to runs /agent fork <grant> in their own room and a copy joins there, with the same role, skills and AI but nothing from your room. It runs on your computer and AI account. /agent grants lists them; /agent revoke <id> [stop] ends them (stop removes running copies).",
          "/agent ask [@agent] <question> · /agent note <text> · /agent notes · /agent review — as the agent's owner, have your own agent work for you. Answered to you alone, never posted: ask draws on the whole saved conversation and your notes, note keeps a private note on the agent's computer, review lists what people suggested. /agent do <task> has it draft the exact commands for a task and run nothing; /agent confirm <n> runs that one draft once, /agent cancel <n> drops it, /agent drafts lists them. Each request is proven by your owner capability without sending it, so nobody else here can make or replay one.",
          "/agent update [agent] — as the agent's owner, have it pull the latest code (git pull --ff-only) and restart itself, from any room it is in. /agent restart [agent] restarts without updating, which reloads its story and sources. /agent owner copies this browser's owner capability so another device (a phone) can adopt it with /agent owner <cap>.",
          "Roles: facilitator (the default), skeptic, scribe, greeter, observer — /agent roles says what each does. Both outputs carry the room's link, so give them only to someone you'd invite. Local only — nothing is broadcast."],
  ask: ["/ask <question> — ask the room's AI agent.",
        "Routes to the facilitator when one is present; otherwise the lowest-peer-id other agent.",
        "If no agent is in the room, it says so and does not broadcast the question."],
  rate: ["/rate <person|file|group|@lemma> <1-5> [note] — rate anything, privately. 0 or /rate clear <target> clears it.",
         "/rate why <target> — your view of it and the reason (\"3, because you gave Ana 4 and Ana gave this 5\"), plus ratings others published.",
         "/rate publish <target> · /rate withdraw <target> — share your rating with this room under your name, or take it back.",
         "/rate list — everything you rated. Your ratings serve every room; ratings you gave with /gov trust come in by identity.",
         "Or click ☆ beside a person or a file. A rating is your opinion: it changes no vote and lets nobody in. Nobody starts with trust: unrated is \"not rated yet\", not low."],
  goal: ["/goal add <text> [| urgent-important|important|urgent|neither] — add a private personal goal.",
         "/goal list · done <id> · review · remove <id> — local to this dyncap identity; no broadcast.",
         "/goal share <id> — explicitly share one goal into the room as a signed envelope."],
  top: ["/top — bounded process and quota view"],
  dmesg: ["/dmesg — latest canonical event diagnostics"],
  trace: ["/trace [process] — latest canonical syscall and lifecycle receipts"],
  stat: ["/stat [process] — bounded kernel resource counters"],
  "qos boot-manifest": ["/qos boot-manifest <snapshot> <supervisor> <service> [service...] — public content-addressed manifest, no room capability."],
  snapshot: ["/snapshot <name> — save a verified clean causal cut"],
  restore: ["/restore <name> — fork a verified local-only continuation"],
  branch: ["/branch <name> | <pure QOS command> — isolated continuation, no broadcast or host I/O"],
  pkg: ["/pkg install <process> | signed package, pinned publisher, capability bindings JSON", "/pkg list <process>; /pkg remove <process> <name>"],
  svc: ["/svc boot <process> | qos-init/1 manifest JSON", "/svc list <process>; /svc start|stop|restart|status|health <process> <name>"],
  dev: ["/dev define <process> <kind> <rights> — register a logical device grant.",
    "/dev open <process> <grant> <rights>; /dev bind <process> <session>",
    "/dev list <process>; /dev read <process> <session> <limit>; /dev write <process> <session> | hex",
    "/dev ioctl <process> <session> status|zfa [| hex]; /dev close <process> <session>",
    "Explicit host binding required; replay never calls a driver."],
  whoami: ["/whoami — current dyncap UID; continuity, not signature-strength identity.", "/qos id <process> — canonical process identity."],
  chmod: ["/chmod <process> <handle> <numeric-rights> — attenuate a non-root handle and descendants; widening refused."],
  chown: ["/chown <process> <handle> <recipient-pid> — transfer a grantable resource handle, not object ownership."],
  sh: ["/sh use <process> <namespace-handle> — select an owned shell.",
    "/sh <line> — bounded UTF-8 pipelines, quoting, $VAR, ;, <, >, >>.",
    "Builtins: echo, cat (stdin), upper, lower, wc, pwd, env, true, false, cd, set, export, unset, exit.",
    "Shell source, input observations and output are room journal data. Never pass secrets.",
    "No implicit JavaScript, Rholang or host execution."],
  spawn: ["/spawn <pipeline> — allocate a queued child job in the selected shell."],
  exec: ["/exec <job-handle> — advance a running job by one cooperative stage, or finish it."],
  wait: ["/wait <job-handle> — reap an exited child and report its exit code."],
  jobs: ["/jobs — list jobs reachable by handles in the selected shell."],
  fg: ["/fg <job-handle> — run remaining stages and finish."],
  bg: ["/bg <job-handle> — mark a job background-ready; /exec advances it explicitly."],
  fs: ["/fs init <process> — create a capability-rooted namespace.",
    "/fs ls|stat|cat|mkdir|rm <process> <namespace-handle> <path>",
    "/fs put|put-durable <process> <namespace-handle> <path> | text",
    "/fs rename|mount|unmount — explicit copy-on-write or snapshot mount operations.",
    "Local writes use the verified cache; put-durable explicitly publishes to configured Rholo."],
  qos: ["/qos start <name> [| <question>] — start a named, capability-guarded process.",
        "/qos status [name|id] — list processes, or show one with its deterministic state digest.",
        "/qos suspend|resume|terminate <name|id> [| reason] — owner lifecycle transitions.",
        "Every step is a signed qos.event/1 broadcast; every peer recomputes the same digest. No chain call.",
        "/qos proxy create|set|use — resource-mediated proxy; the holder UID and /whoami are dyncap anchors (TOFU continuity), not cryptographic identities."],
  ps: ["/ps — QOS process table: pid · name · state · events · owner.",
       "/ps is the same view as `/qos ps`."],
  kill: ["/kill <name|id> — terminate a QOS process you own.",
         "/kill is an owner-only alias for `/qos terminate`; a non-owner is refused."],
  probe: ["/probe status — discrepancy-probe window state + ignored-for-sync peers.", "/probe clear — clear the ignored-for-sync list. (The probe runs automatically on join.)"],
  room: ["/room new [name] · name [name] · setup · list · join <cap|url> · leave · ref — multi-room tabs (each room is a separate ZFA process).",
    "/room setup — how this room decides (suggested Experience, Decide together, prediction, objection window) in one dialog. Copy setup link shares it with no room key; opening the link makes a new room set up the same way, ready to change. Also: /room setup show · copy · new <link> · apply <link>.",
         "/room new mints a fresh room capability under a name you choose and opens it as a new tab; share the link to invite someone.",
         "/room name renames the active room. Names are unique among the rooms this browser has joined, and show in the tab and the address bar (#/my-room); the invite link carries the name to whoever joins.",
         "/room hide | show — keep the room capability out of the address bar, the share row and the sidebar, or put it back.",
         "Hidden is the default: reading a room cap IS joining it, and the address bar is in every screen share, screenshot and recording.",
         "Hiding loses nothing — joined rooms come back as tabs, copy still puts the link on your clipboard, and /room ref prints it."],
  share: ["/share <selector> to <room> — bridge an item into another joined room.", "selectors: @lemma · msg <text> · note <cur> <N>"],
  channel: ["/channel listen <name> · unlisten <name> · send <name> <text> · list — tagged broadcast messages (per-room subscriptions).",
            "/channel chain open <name> [invite] · post <name> <text> · subscribe <address/name> [--all] · read <address/name> · close · allow|disallow <name> <address> [--write] · info · list · install|use <uri> — a channel on chain, which outlives the room."],
  facil: ["/facil [help|ask <question>|off|on] — relayed to facilitator daemon(s) in the room.", "The browser does NOT run facilitation and does not vouch for any facilitator — it only forwards the command. Each facilitator answers for ITSELF; trust its self-description only, judge it by its own (signed-name) replies, and note more than one may be present (or none).", "Typical: /facil (present?) · /facil help (it describes itself) · /facil ask <q> (brief AI answer, if it runs --ai) · /facil off|on (mute/unmute)."],
  script: ["/script <c1>; <c2>; … — run a sequential command chain; // skips a segment."],
  persist: ["/persist <@lemma | currency <name>> to <peer> — ask a peer to also hold your public state for redundancy.", "/persist accept <id> · reject <id> · list"],
  rhoqu: ["/rhoqu <source> — RhoQu macro language: process / new / | parallel / if / on channel / call → /commands.", "/rhoqu list · clear — manage registered on-channel handlers."],
  rholang: [
    "/rholang eval — run a rholang program on rnode and read the result back. Nothing is signed, nothing stored, no block.",
    "Both verbs open the same editor and it offers all three actions: Echo (shows what would be sent, sends nothing), Evaluate (Ctrl+Enter) or Sign and deploy (Ctrl+Shift+Enter). The verb you typed only decides which is the blue button.",
    "/rholang deploy — sign the program with your browser-held secp256k1 key and submit it. Costs phlo; lands in a block; outlives the room.",
    "/rholang status — rnode's version, network, shard, height and phlo floor. Warns when your shard does not match rnode's.",
    "eval and deploy open a syntax-highlighted editor (Ctrl+Enter runs, Esc cancels) that can load a .rho from disk, accept one dropped on it, and save the program back out. It keeps your last program so you can iterate on it, and Clear empties it. A program written inline — /rholang eval return!(42) — runs as typed.",
    "A deploy writes what it answered to your own registry slot — the uri your key derives, which only your key can write to. /rholang read collects it; /rholang nonce re-syncs the write counter if a second browser used the same key.",
    "/rholang locker — where the locker is; `locker <uri>` points at one, `locker install` publishes one at the uri your key derives (so it needs no reading back).",
    "/rholang register — create your identity record in the locker, anchored to your REV address. It is also the write that lets later lookups answer.",
    "/rholang bind <name> <uri> — name a capability so it outlives the room; resolve <name> reads it back; record shows your whole record; grant <name> mints a write-only capability for that one name.",
    "Each locker verb is its own deploy — rho:rchain:deployerId exists only inside a deploy, and that identity is what the locker keys on, so nobody can reach another identity's entry.",
    "/rholang macros — the approved capability macro library (grant · ballot · directory · mailbox · group · delegate · transfer · swap · philosophers · multisig); /rholang macro <name> <args…> runs one on its own.",
    "A program's macro call sites expand before it is linted or signed: %name(…) from that library, $name(…) from what this room defined with /macro. /rholang echo shows the result.",
    "Configure with /rholang rnode <url> · shard <id> · phlo <limit> [price] · key generate|<hex>|show|forget · config to show it all.",
    "eval runs read-only over finalized state; pure rholang and the qucalc powerbox both return values there. It cannot reach a deploy's own identity — rho:rchain:deployId and deployerId are unbound, since an exploratory deploy is not a deploy.",
  ],
  macro: [
    "Write a command. `/` is what the app ships; `+` is what somebody here wrote.",
    "/macro define name body   —  or   /macro define name(arg, …) body   — body is the rest of the line, or the lines below (Shift+Enter). An optional `// note` after the signature is its doc.",
    "A body of slash/`+` commands makes a +command:  /macro define standup(topic) ⏎ /poll new $topic | yes, no ⏎ /gov say standup on $topic",
    "Then anyone in the room runs it: +standup \"Q4 budget\"  (quotes group an argument; topic=… names one).",
    "A body of rholang makes a fragment — call it as $name(…) inside /rholang eval or deploy, where its arguments stay rholang terms. A body of plain text makes a text macro — $name just yields its body.",
    "A bare $name line for one of your macros SHOWS what it expands to (it never runs on its own); /rholang eval $name(…) or /rholang deploy $name(…) run it.",
    "/macro edit <name>[(args)] opens the rholang editor to write or rewrite the body.",
    "/macro list — what this room has · show <name> — the definition as typed · find [pattern] — search names, docs and bodies · echo <name> [args] — what it expands to, running nothing.",
    "Definitions are room state: signed, shared with everyone here, and replayed to whoever joins next. First writer wins a name, and only that author can redefine or retract it.",
    "/forget macro <name> (or the ✕ in Commands) retracts yours for everyone, and hides anyone else's from your view.",
  ],
};

export interface SlashCmd { name: string; template: string; desc: string; feature: FeatureId }
export const SLASH_COMMANDS: SlashCmd[] = [
  { name: "help",    template: "/help",       desc: "show all commands", feature: "help" },
  { name: "name",    template: "/name ",      desc: "set the display name peers see", feature: "name" },
  { name: "poll",    template: "/poll ",      desc: "group vote (approval / ranked-choice)", feature: "polls" },
  { name: "ideate",  template: "/ideate ",    desc: "sealed group ideation", feature: "ideation" },
  { name: "consent", template: "/consent ",   desc: "proposal with a reasoned objection window", feature: "consent" },
  { name: "estimate", template: "/estimate ", desc: "robust group number (median)", feature: "estimates" },
  { name: "delegate", template: "/delegate ", desc: "ask someone to do or decide something", feature: "handoff" },
  { name: "decide",  template: "/decide ",    desc: "record a decision the room made", feature: "decisions" },
  { name: "forget",  template: "/forget ",    desc: "remove a poll / decision / note / group", feature: "maintenance" },
  { name: "ask",     template: "/ask ",       desc: "ask the room's AI assistant", feature: "assistant" },
  { name: "room",    template: "/room ",      desc: "multi-room tabs (new|name|list|join|leave)", feature: "tabs" },

  { name: "record",  template: "/record",     desc: "record your screen with audio", feature: "record" },
  { name: "file",    template: "/file ",      desc: "the room's library: add · list · get · drop · forget", feature: "file-manage" },
  { name: "password", template: "/password",  desc: "password-protect your identity", feature: "identity" },
  { name: "login",   template: "/login ",     desc: "restore a former identity", feature: "identity" },
  { name: "wiki",    template: "/wiki ",      desc: "Federated Wiki pages, every voice kept", feature: "wiki" },
  { name: "rate",    template: "/rate ",      desc: "rate anything, privately (why|publish|withdraw|list)", feature: "rate" },
  { name: "goal",    template: "/goal ",      desc: "private personal goals (add|list|done|review|share)", feature: "goal" },
  { name: "share",   template: "/share ",     desc: "bridge a lemma/note into another room", feature: "share" },
  { name: "channel", template: "/channel ",   desc: "tagged messages (listen|send|list)", feature: "channel" },
  { name: "persist", template: "/persist ",   desc: "agreed replication of public state", feature: "persist" },
  { name: "lemma",   template: "/lemma ",     desc: "register / list named claims", feature: "claims" },
  { name: "request", template: "/request ",   desc: "request a claim from its holder", feature: "claims" },
  { name: "pass",    template: "/pass ",      desc: "transfer a claim to a named peer", feature: "claims" },

  { name: "note",    template: "/note ",      desc: "promissory notes (grant|pass|redeem…)", feature: "value" },
  { name: "rdv",     template: "/rdv ",       desc: "atomic n-party swap (swap|accept…)", feature: "value" },
  { name: "gov",     template: "/gov ",       desc: "liquid-democracy groups + delegated voting", feature: "governance" },
  { name: "macro",   template: "/macro ",     desc: "write a +command: define · list · show · find · echo", feature: "automation" },
  { name: "script",  template: "/script ",    desc: "run a sequential command chain", feature: "automation" },
  { name: "agent",   template: "/agent ",     desc: "AI agents: add · roles · grant · fork · revoke", feature: "agents" },
  { name: "facil",   template: "/facil ",     desc: "ask/control the room facilitator (help|off|on)", feature: "agents" },
  { name: "rholang", template: "/rholang ",   desc: "run rholang on rnode: eval · deploy · status", feature: "chain" },

  { name: "id",      template: "/id",         desc: "your peer ID and ZFA proof", feature: "peer-id" },
  { name: "cap",     template: "/cap ",       desc: "generate a new ZFA capability", feature: "capabilities" },
  { name: "grant",   template: "/grant ",     desc: "generate + share a capability token", feature: "capabilities" },
  { name: "zfa",     template: "/zfa ",       desc: "validate a capability token", feature: "capabilities" },
  { name: "braket",  template: "/braket ",    desc: "evaluate bra-ket (0 1 + - i -i)", feature: "qlf" },
  { name: "qucalc",  template: "/qucalc ",    desc: "evaluate a RhoQuCalc twist sequence", feature: "qlf" },
  { name: "conj",    template: "/conj ",      desc: "Hermitian adjoint of a twist sequence", feature: "qlf" },
  { name: "freq",    template: "/freq ",      desc: "ZFA frequency spectrum / C(2n,n)", feature: "qlf" },
  { name: "coupling", template: "/coupling ", desc: "shared closure, or several side by side?", feature: "qlf" },
  { name: "qlf-action", template: "/qlf-action ", desc: "propose a history for the room to verify", feature: "qlf" },
  { name: "zfa-check", template: "/zfa-check ", desc: "verify ZFA closure locally", feature: "qlf" },
  { name: "search",  template: "/search ",    desc: "admissible next closures (local)", feature: "qlf" },
  { name: "solve",   template: "/solve ",     desc: "the closure the substrate takes (local)", feature: "qlf" },
  { name: "dump",    template: "/dump",       desc: "summary of logic shared this session", feature: "dump" },
  { name: "dyncap",  template: "/dyncap ",    desc: "dynamic capabilities (status|peers)", feature: "dyncap" },
  { name: "qos",     template: "/qos ",       desc: "named QOS processes (start|status|suspend|resume|terminate)", feature: "qos" },
  { name: "ps",      template: "/ps",         desc: "QOS process table (pid|name|state|owner)", feature: "qos" },
  { name: "kill",    template: "/kill ",      desc: "terminate a QOS process you own", feature: "qos" },
  { name: "probe",   template: "/probe ",     desc: "consensus discrepancy probe", feature: "probe" },
  { name: "render",  template: "/render",     desc: "animate this room (perspectives, closures, groups)", feature: "render" },
  { name: "rhoqu",   template: "/rhoqu ",     desc: "RhoQu macro → commands", feature: "rhoqu" },
  { name: "ice",     template: "/ice ",       desc: "how peers connect: list · auto · test · turn · stun · reset", feature: "diagnostics" },
  { name: "version", template: "/version",    desc: "which build this is, and what it is pointed at", feature: "diagnostics" },
  { name: "conn",    template: "/conn",       desc: "what each peer connection is actually doing", feature: "diagnostics" },
  { name: "reset",   template: "/reset",      desc: "fresh peer ID for this browser", feature: "diagnostics" },
];

/**
 * The grouped help catalogue. `/help` prints the groups that have a visible
 * entry; `/help --all` (or Settings' "show all commands") prints everything.
 * `CMD_HELP` remains the detailed per-command reference at every tier.
 */
export interface HelpEntry { cmd: string; text: string; feature: FeatureId }
export interface HelpGroup { title: string; entries: readonly HelpEntry[] }
export const HELP_GROUPS: readonly HelpGroup[] = [
  { title: "Chat and people", entries: [
    { cmd: "help", text: "/help [command] — this list, or detail for one command. /help --all shows every command.", feature: "help" },
    { cmd: "name", text: "/name <your name> — set the display name peers see.", feature: "name" },
    { cmd: "bridge", text: "/bridge on | off | status — this room's Discord bridge.", feature: "bridge" },
  ] },
  { title: "Decisions", entries: [
    { cmd: "poll", text: "/poll new <q> [| choices] [ranked] · add · vote · lock · close · status — a group vote.", feature: "polls" },
    { cmd: "estimate", text: "/estimate new <q> · <number> · status · close — a robust group number (median).", feature: "estimates" },
    { cmd: "delegate", text: "/delegate <name> to <task> · <name> decides <question> [| choices] · list — one other person agrees and it is theirs.", feature: "handoff" },
    { cmd: "decide", text: "/decide <what the room decided> — record it; everyone sees it in Decisions.", feature: "decisions" },
    { cmd: "forget", text: "/forget <poll <id> | lemma <name> | note … | group <name>> — remove an item.", feature: "maintenance" },
  ] },
  { title: "Files and calls", entries: [
    { cmd: "file", text: "/file add · list · get · holders · drop · forget — the room's library.", feature: "file-manage" },
    { cmd: "record", text: "/record — record your screen with audio to a .webm.", feature: "record" },
  ] },
  { title: "Claims and records", entries: [
    { cmd: "lemma", text: "/lemma <claim> [| twists] — register a named claim; @name cites it.", feature: "claims" },
    { cmd: "request", text: "/request <name> — ask whoever holds @name for it.", feature: "claims" },
    { cmd: "pass", text: "/pass <name> <peer> — hand @name to a peer directly.", feature: "claims" },
  ] },
  { title: "Value and notes", entries: [
    { cmd: "note", text: "/note declare · grant · pass · redeem · split · merge · balance — promissory notes.", feature: "value" },
    { cmd: "rdv", text: "/rdv swap · accept · reject · abort · list — atomic n-party exchange.", feature: "value" },
  ] },
  { title: "Governance", entries: [
    { cmd: "gov", text: "/gov new · member · issue · delegate · trust · censure · vote · status — liquid democracy.", feature: "governance" },
  ] },
  { title: "Automation", entries: [
    { cmd: "macro", text: "/macro define · list · show · find · echo — write a +command.", feature: "automation" },
    { cmd: "script", text: "/script <c1>; <c2>; … — run a command chain.", feature: "automation" },
  ] },
  { title: "AI agents", entries: [
    { cmd: "ask", text: "/ask <question> — ask the room's assistant (when one is present).", feature: "assistant" },
    { cmd: "agent", text: "/agent add · roles · grant · fork · revoke — AI assistants in the room.", feature: "agents" },
    { cmd: "facil", text: "/facil help · ask · off · on — address the facilitator directly.", feature: "agents" },
    { cmd: "goal", text: "/goal add · list · done · review · share — private personal goals.", feature: "goal" },
    { cmd: "rate", text: "/rate <target> <1-5> · why · publish · withdraw · list — your own ratings and view.", feature: "rate" },
  ] },
  { title: "Rooms", entries: [
    { cmd: "room", text: "/room new · name · list · join · leave · ref — room tabs.", feature: "tabs" },
    { cmd: "share", text: "/share <selector> to <room> — bridge an item into another room.", feature: "share" },
    { cmd: "channel", text: "/channel listen · send · list — tagged messages; /channel chain … on chain.", feature: "channel" },
    { cmd: "persist", text: "/persist <@lemma|currency …> to <peer> — ask a peer to hold it too.", feature: "persist" },
  ] },
  { title: "Chain", entries: [
    { cmd: "rholang", text: "/rholang eval · deploy · status · key · rnode — run rholang on rnode.", feature: "chain" },
    { cmd: "rhoqu", text: "/rhoqu <text> — RhoQu macros → /commands.", feature: "rhoqu" },
  ] },
  { title: "Under the hood", entries: [
    { cmd: "id", text: "/id — your peer ID and its ZFA proof.", feature: "peer-id" },
    { cmd: "cap", text: "/cap [label] — mint a ZFA capability token locally.", feature: "capabilities" },
    { cmd: "grant", text: "/grant [label] — mint and share a capability token.", feature: "capabilities" },
    { cmd: "zfa", text: "/zfa <token> — validate a capability token.", feature: "capabilities" },
    { cmd: "braket", text: "/braket <state> — evaluate bra-ket states.", feature: "qlf" },
    { cmd: "qucalc", text: "/qucalc [twists] — evaluate a RhoQuCalc sequence.", feature: "qlf" },
    { cmd: "conj", text: "/conj <twists> — Hermitian adjoint.", feature: "qlf" },
    { cmd: "freq", text: "/freq [n] — ZFA frequency spectrum.", feature: "qlf" },
    { cmd: "qlf-action", text: "/qlf-action <twists> — propose a history for the room.", feature: "qlf" },
    { cmd: "zfa-check", text: "/zfa-check <twists> — verify closure locally.", feature: "qlf" },
    { cmd: "coupling", text: "/coupling [twists …] — shared closure or several side by side?", feature: "qlf" },
    { cmd: "search", text: "/search [position] — admissible next closures (local).", feature: "qlf" },
    { cmd: "solve", text: "/solve [position] — the closure the substrate takes (local).", feature: "qlf" },
    { cmd: "dump", text: "/dump — summary of logic shared this session.", feature: "dump" },
    { cmd: "conn", text: "/conn — what each peer connection is doing.", feature: "diagnostics" },
    { cmd: "version", text: "/version — which build this is and what it points at.", feature: "diagnostics" },
    { cmd: "ice", text: "/ice — STUN/TURN and network reachability.", feature: "diagnostics" },
    { cmd: "reset", text: "/reset — fresh peer ID for this browser.", feature: "diagnostics" },
    { cmd: "dyncap", text: "/dyncap status · peers — hash-only dynamic capabilities.", feature: "dyncap" },
    { cmd: "qos", text: "/qos start · status · suspend · resume · terminate — named processes.", feature: "qos" },
    { cmd: "ps", text: "/ps — the QOS process table.", feature: "qos" },
    { cmd: "kill", text: "/kill <name|id> — terminate a process you own.", feature: "qos" },
    { cmd: "probe", text: "/probe status · clear — consensus probe state.", feature: "probe" },
    { cmd: "render", text: "/render — animate the room (perspectives, closures, groups).", feature: "render" },
    { cmd: "password", text: "/password — protect your identity under a password.", feature: "identity" },
    { cmd: "login", text: "/login [handle] — restore a former identity.", feature: "identity" },
  ] },
];

/** The lines `/help` prints for this experience, filtered by what it offers. */
export function helpLines(exp: ExperienceState, all = false): string[] {
  const out: string[] = [];
  for (const g of HELP_GROUPS) {
    const entries = g.entries.filter((e) => commandVisible(e.cmd, exp, all));
    if (!entries.length) continue;
    out.push(`${g.title}:`);
    for (const e of entries) out.push(`  ${e.text}`);
  }
  if (!all && exp.tier !== "expert" && !exp.showAllCommands) {
    out.push("More commands exist at Advanced and Expert. Type /help --all, or change Experience in Settings.");
  }
  return out;
}

/**
 * The toolbar.
 *
 * It is not a shortcut list — a shortcut list wants to be complete, and a
 * complete one is what it used to be: nine buttons, most of them a primitive
 * you reach for once you already know what you are doing. `⌘ Commands` and
 * `/help` are the complete list, and they are better at it.
 *
 * What is left answers the two questions someone actually has in front of a
 * room: **what are we deciding**, and **how do I get set up**. Rholang leads
 * because it is the thing here that outlives the room; `Next step` closes
 * because setup is a sequence, and a sequence wants an order, not nine peers.
 */
interface ArgSpec {
  /** What to ask for, in the second person. */
  prompt: string;
  /** A real example, not a placeholder — it is what people copy. */
  example?: string;
  /** Empty is an answer: skip it and run without. */
  optional?: boolean;
  /** What goes between the command so far and this argument. */
  join?: string;
}

interface QuickAction {
  label: string;
  ico: string;
  /** `command` builds and runs a line; `fill` drops `cmd` into the input and
   *  leaves it there to finish typing (no guided prompt, no auto-run — for a
   *  free-text tail like a question); the rest hand off. */
  kind: "command" | "call" | "record" | "commands" | "next" | "fill";
  /** The command up to its first argument, e.g. "/poll new". */
  cmd?: string;
  /** Asked for one at a time. A command with none simply runs. */
  args?: ArgSpec[];
  hint?: string;
  /** Heading this entry sits under, in a menu that has sections. */
  section?: string;
  /** The tier/pack surface that owns this action. */
  feature: FeatureId;
  /** Shown only when an AI agent is live in the room (Ask). */
  requiresAgent?: boolean;
}

/**
 * `Other` — what does not earn a button but should not need /help to find.
 *
 * Sectioned, because it holds unlike things: what a group does, which is
 * ongoing; getting set up, which is a sequence you do once; and reaching a
 * chain, which most rooms never do at all. A flat list makes each look like
 * more of the one before it — and putting an rnode and a signing key in a
 * "getting set up" list says a chain is required, when a room is whole without
 * one. Peers, decisions, notes and groups need no rnode, no key and no phlo.
 */
const OTHER_ACTIONS: QuickAction[] = [
  { label: "Propose", ico: "✋", kind: "command", cmd: "/consent open", section: "Group", feature: "consent",
    args: [{ prompt: "What do you propose? Anyone may object, with a reason, for five minutes",
             example: "Hold the retreat at the lake house" }],
    hint: "adopted as safe enough to try unless someone raises a reasoned objection; reasons stay on the record" },
  { label: "Forecast preference", ico: "📝", kind: "command", cmd: "/ideate forecast", section: "Group", feature: "ideation",
    args: [{ prompt: "Forecast for rounds you open: off, ask, or required (blank to see current)", example: "ask", optional: true }],
    hint: "optional local preference for this room; never changes another participant's choices" },
  { label: "Groups", ico: "🏛", kind: "command", cmd: "/gov", section: "Group", feature: "governance",
    hint: "the groups in this room, and the one you are focused on — members, issues, delegation, trust" },
  { label: "Start a group", ico: "⚖", kind: "command", cmd: "/gov new", section: "Group", feature: "governance",
    args: [{ prompt: "What is the group called?", example: "Steering" }],
    hint: "members, issues, delegated voting" },
  { label: "Rate a member's trust", ico: "★", kind: "command", cmd: "/gov trust", section: "Group", feature: "governance",
    args: [
      { prompt: "Which member?", example: "Ann" },
      { prompt: "How far do you trust them, 0–5? You can confer at most one level below your own",
        example: "3" },
    ],
    hint: "trust weights their vote — and is staked: a ⅔ censure quorum slashes whoever vouched" },
  { label: "Mint a note", ico: "$", kind: "command", cmd: "/note grant", section: "Value", feature: "value",
    args: [
      { prompt: "Which currency?", example: "USD" },
      { prompt: "How much?", example: "10" },
      { prompt: "Terms & conditions, or blank for none", example: "redeemable until Friday",
        optional: true, join: " | " },
    ],
    hint: "a bearer note in a currency you issue — terms make it its own series" },

  { label: "Say who you are", ico: "🙂", kind: "command", cmd: "/name", section: "Getting set up", feature: "name",
    args: [{ prompt: "What should the room call you?", example: "Jim" }],
    hint: "your display name, so peers see a person and not a hex id" },
  { label: "Protect your identity", ico: "🔐", kind: "command", cmd: "/password", section: "Getting set up", feature: "identity",
    hint: "encrypt your identity under a password so you can come back as you" },
  { label: "Log in as someone you already are", ico: "🔑", kind: "command", cmd: "/login",
    section: "Getting set up", feature: "identity",
    args: [{ prompt: "Which handle? (blank to paste a recovery string instead)", example: "jim", optional: true }],
    hint: "restore an identity from a group you have rejoined" },
  { label: "Add an AI agent", ico: "🤖", kind: "command", cmd: "/agent add", section: "Getting set up", feature: "agents",
    args: [
      { prompt: "Which role? facilitator, skeptic, scribe, greeter or observer (blank for facilitator)", example: "facilitator", optional: true },
      { prompt: "Which AI? claude, deepseek, anthropic or none (blank: whatever that computer has)", example: "deepseek", optional: true, join: " --ai " },
      { prompt: "Give it an activity's rules? A skill name like twenty-questions (blank for none)", example: "twenty-questions", optional: true, join: " --skill " },
    ],
    hint: "copies the one command that puts an AI agent in this room — run it on a computer with Node and your own AI key or Claude plan" },
  { label: "Show the invite link", ico: "✉", kind: "command", cmd: "/room ref", section: "Getting set up", feature: "invite",
    hint: "prints the room URL into the transcript — it is a capability, so only do this on a screen you trust" },
  { label: "Reset this browser's peer ID", ico: "♻", kind: "command", cmd: "/reset", section: "Getting set up", feature: "diagnostics",
    hint: "a fresh peer ID (identity, name and groups kept) for when others show you as a hex id or ⚠ after an identity change — asks first, then reloads" },
  { label: "What can I type?", ico: "?", kind: "command", cmd: "/help", section: "Getting set up", feature: "help",
    hint: "every command, with per-command detail behind /help <command>" },

  // Last, and named so it reads as a branch rather than a next step. A room is
  // whole without a chain: peers, decisions, notes and groups all work with no
  // rnode, no key and no phlo. A chain is for the part you want to outlive the
  // room, and most rooms never need it.
  { label: "Point at an rnode", ico: "🔗", kind: "command", cmd: "/rholang rnode", section: "If you use a chain", feature: "chain",
    args: [{ prompt: "Which rnode? (the testnet is the default)", example: "https://rnodeapi.rhobot.net" }],
    hint: "where /rholang eval and deploy send programs — nothing else in the app needs an rnode" },
  { label: "Make a signing key", ico: "🗝", kind: "command", cmd: "/rholang key generate",
    section: "If you use a chain", feature: "chain",
    hint: "a secp256k1 key held in this browser, wrapped by a passphrase — only a deploy needs one" },
  { label: "Claim your locker record", ico: "📇", kind: "command", cmd: "/rholang register",
    section: "If you use a chain", feature: "chain",
    hint: "the on-chain record that makes later lookups answer" },
  { label: "Record where a group lives on chain", ico: "📇", kind: "command", cmd: "/gov uri",
    section: "If you use a chain", feature: "chain",
    args: [{ prompt: "Which registry URI? (blank to see the one recorded)",
             example: "rho:id:…", optional: true }],
    hint: "a room is ephemeral and a registry entry is not — an admin records where the group was deployed" },
];

const QUICK_ACTIONS: QuickAction[] = [
  { label: "Call", ico: "📹", kind: "call", feature: "calls", hint: "start or leave a call" },
  // The trial flow (quantum-os#420 A2): ideas sealed before anyone sees
  // another's, then a proposal tested for reasoned objections (Other ▸ Propose,
  // or the card's own propose button). Both are click-through cards, so nothing
  // after this prompt needs typing.
  { label: "Decide together", ico: "🤝", kind: "command", cmd: "/ideate open", feature: "ideation",
    args: [{ prompt: "What should the group decide? Everyone writes an idea privately first",
             example: "Where should we hold the spring retreat?" },
           { prompt: "Hide who wrote each idea? Type anonymous, or leave blank to skip",
             example: "anonymous", optional: true, join: " | " }],
    hint: "everyone seals an idea before seeing anyone else's, so the first speaker cannot anchor the rest; "
        + "then reveal, discuss, and propose one" },
  { label: "Poll", ico: "🗳", kind: "command", cmd: "/poll new", feature: "polls",
    args: [
      { prompt: "What are you deciding?", example: "Lunch — pizza, burgers or salad?" },
      { prompt: "Options, comma-separated — or blank, and let people add their own",
        example: "pizza, burgers, salad", optional: true, join: " | " },
    ],
    hint: "a group decision: approval or ranked-choice, tallied the same way on every peer" },
  { label: "Estimate", ico: "📊", kind: "command", cmd: "/estimate new", feature: "estimates",
    args: [{ prompt: "What are you estimating?", example: "How many hours to finish the deploy?" }],
    hint: "a group number — median and spread, so one confident outlier cannot swing it" },
  { label: "Decision", ico: "✓", kind: "command", cmd: "/decide", feature: "decisions",
    args: [{ prompt: "What did the room decide?", example: "Lunch is pizza" }],
    hint: "records the decision as a room lemma — everyone sees it in Decisions" },
  { label: "Delegate", ico: "👉", kind: "command", cmd: "/delegate", feature: "handoff",
    args: [{ prompt: "Who will do it? A name, or “me”", example: "Ana" },
           { prompt: "What will they do? Start with “decide” to let them choose for everyone",
             example: "book the hall by Friday", join: " to " }],
    hint: "one other person agrees and it is theirs; anyone can object, and that stops it" },
  { label: "Ask", ico: "🙋", kind: "fill", cmd: "/ask ", feature: "assistant", requiresAgent: true,
    hint: "drops /ask into the box — routes to the facilitator when one is present, "
        + "otherwise another AI agent; says so if no agent is in the room" },
  { label: "Record", ico: "⏺", kind: "record", feature: "record", hint: "record your screen with audio" },
  { label: "Rholang", ico: "⛓", kind: "command", cmd: "/rholang eval", feature: "chain",
    hint: "write rholang and run it on an rnode — the editor offers Echo, Evaluate and Sign-and-deploy, "
        + "so the choice is made once you can see the program. Needs an rnode: Other ▸ If you use a chain. "
        + "Nothing else in the room does" },
  { label: "Commands", ico: "⌘", kind: "commands", feature: "command-browser", hint: "every command there is" },
  { label: "Other", ico: "▾", kind: "next", feature: "other-menu", hint: "notes, and getting set up" },
];

// ---------------------------------------------------------------------------
// The menu
// ---------------------------------------------------------------------------

export interface PaletteHost {
  /** The message box, which the palette fills in and focuses. */
  input: HTMLInputElement;
  /** Put a line in the transcript — a quick action's hint. */
  say(text: string): void;
  /** The Call action, which belongs to calls.ts rather than here. */
  toggleCall(): void;
  /** The Record action, which belongs to record.ts. */
  toggleRecord(): void;
  /** Run a finished command line, exactly as if it had been typed. */
  run(text: string): void;
}

export interface Palette {
  /** Build the quick-action toolbar into `row`. */
  mountActions(row: HTMLElement | null): void;
  isOpen(): boolean;
  /** The panel was touched a moment ago, so a blur is that touch, not a dismissal. */
  justTouched(): boolean;
  /**
   * The menu is showing something selectable. The usage strip is not: it is a
   * hint about the line you are typing, and Enter must still send that line.
   */
  isPicking(): boolean;
  hide(): void;
  /** The input changed: open on a bare command word, close otherwise. */
  onInput(value: string): void;
  /** Move the selection by `delta`, wrapping. */
  move(delta: number): void;
  /** Take the highlighted entry, or the first if none is highlighted. */
  accept(): void;
  /** A quick action is collecting its arguments. */
  guiding(): boolean;
  /** Take what is in the box as the current argument, and ask for the next. */
  submitArg(): void;
  /** Abandon the collection, leaving nothing behind. */
  cancel(): void;
  /** Re-apply experience-dependent visibility (Ask appeared, packs changed). */
  refresh(): void;
}

export interface PaletteOptions {
  /** The current experience. Defaults to Expert-all for tests and non-app callers. */
  experience?: () => ExperienceState;
}

export function createPalette(host: PaletteHost, menu: HTMLElement | null, options: PaletteOptions = {}): Palette {
  const experience = options.experience ?? (() => EXPERT_EXPERIENCE);
  let sel = -1;
  let matches: SlashCmd[] = [];
  /** The action currently asking for arguments, if any. */
  let guide: { action: QuickAction; parts: string[]; at: number } | null = null;
  /** The box's own placeholder, borrowed while collecting an argument. */
  const PLACEHOLDER = host.input.placeholder;
  /**
   * When the panel itself was last touched.
   *
   * The panel is dismissed on the input losing focus, and touching the panel is
   * how the input loses focus — so on a phone, where touching is the only way
   * to interact, reading what it says dismisses it. The menu's own items work
   * around this by cancelling mousedown, which the usage hint cannot do without
   * also making its text unselectable — and text you cannot select is text you
   * cannot paste to whoever is helping you.
   */
  let touchedAt = 0;
  menu?.addEventListener("pointerdown", () => { touchedAt = Date.now(); });

  const isOpen = () => !!menu && !menu.hidden;
  const hide = () => {
    // While an action is collecting arguments the panel IS the menu, and blur
    // fires on every click in the room — so hiding has to leave it alone.
    if (guide) return;
    if (menu) menu.hidden = true;
    sel = -1;
  };

  /**
   * A menu you browse (the command list, Other) has no visible way to close it
   * — clicking anywhere outside does dismiss it (blur), but nothing says so,
   * and the menu itself can cover most of the transcript on a short screen
   * ("clicking elsewhere works but it's not obvious" — reported live). One
   * sticky ✕, pinned to the top of the box regardless of scroll, fixes that
   * without restructuring the menu into a separate scroll container.
   */
  function addCloseBar(): void {
    if (!menu) return;
    const bar = document.createElement("div");
    bar.className = "cmd-menu-close";
    const x = document.createElement("button");
    x.type = "button"; x.textContent = "✕"; x.title = "close";
    // mousedown, not click: blur fires first on the input and would hide the
    // menu (and clear `guide`/`sel` state) before this handler ever ran.
    x.addEventListener("mousedown", (e) => { e.preventDefault(); hide(); });
    bar.appendChild(x);
    menu.appendChild(bar);
  }

  function apply(c: SlashCmd): void {
    host.input.value = c.template;
    hide();
    host.input.focus();
  }

  /** Ask for the argument we are on, showing what has been answered already. */
  function paintGuide(): void {
    if (!menu || !guide) return;
    const { action, parts, at } = guide;
    const spec = action.args![at];
    menu.innerHTML = "";
    const box = document.createElement("div");
    box.className = "cmd-guide";

    const head = document.createElement("div");
    head.className = "guide-head";
    head.textContent = `${action.ico}  ${action.label}`;
    box.appendChild(head);

    // What the command looks like so far — the point is that the person can
    // see the line being built rather than trusting a form.
    const so = document.createElement("div");
    so.className = "guide-line";
    so.textContent = [action.cmd, ...parts].join(" ") + " …";
    box.appendChild(so);

    const ask = document.createElement("div");
    ask.className = "guide-ask";
    ask.textContent = spec.prompt;
    box.appendChild(ask);

    if (spec.example) {
      const eg = document.createElement("div");
      eg.className = "guide-eg";
      eg.textContent = `e.g. ${spec.example}`;
      box.appendChild(eg);
    }

    const keys = document.createElement("div");
    keys.className = "guide-keys";
    keys.textContent = spec.optional
      ? "Enter to continue · Enter on an empty box to skip · Esc to cancel"
      : "Enter to continue · Esc to cancel";
    box.appendChild(keys);

    menu.appendChild(box);
    menu.hidden = false;
  }

  /** Start an action: collect what it needs, or just run it. */
  function begin(action: QuickAction): void {
    guide = null;
    hide();
    if (!action.args?.length) {
      if (action.hint) host.say(action.hint);
      host.run(action.cmd!);
      return;
    }
    guide = { action, parts: [], at: 0 };
    host.input.value = "";
    host.input.placeholder = action.args[0].prompt;
    if (action.hint) host.say(action.hint);
    paintGuide();
    host.input.focus();
  }

  function endGuide(): void {
    guide = null;
    host.input.value = "";
    host.input.placeholder = PLACEHOLDER;
    if (menu) { menu.hidden = true; menu.innerHTML = ""; }
  }

  /**
   * What comes next in the line being typed.
   *
   * The same question the toolbar answers by asking, answered here by showing:
   * once a command has a space after it, the person is on an argument and the
   * syntax is what they need — not a list of other commands. CMD_HELP already
   * holds it, per subcommand, so nothing here invents a second source of truth.
   */
  function showUsage(value: string): boolean {
    if (!menu) return false;
    const m = /^\/([A-Za-z][\w-]*)\s+(.*)$/.exec(value);
    if (!m) return false;
    const lines = CMD_HELP[m[1].toLowerCase()];
    if (!lines?.length) return false;
    // Prefer the line for the subcommand actually being typed; a command whose
    // help is one line falls back to it, which is the same answer.
    const sub = m[2].trim().split(/\s+/)[0]?.toLowerCase() ?? "";
    const want = `/${m[1].toLowerCase()} ${sub}`;
    const pick = (sub && lines.find((l) => l.toLowerCase().startsWith(want))) || lines[0];
    menu.innerHTML = "";
    const box = document.createElement("div");
    box.className = "cmd-guide";
    const line = document.createElement("div");
    line.className = "guide-line";
    line.textContent = pick;
    box.appendChild(line);
    // The detail behind it, without turning the strip into the whole help.
    const more = lines.filter((l) => l !== pick).slice(0, 1);
    for (const extra of more) {
      const d = document.createElement("div");
      d.className = "guide-eg";
      d.textContent = extra;
      box.appendChild(d);
    }
    menu.appendChild(box);
    menu.hidden = false;
    return true;
  }

  function show(filter: string, all = false): void {
    if (!menu) return;
    const f = filter.toLowerCase();
    const exp = experience();
    matches = SLASH_COMMANDS.filter((c) => c.name.startsWith(f) && commandVisible(c.name, exp, all));
    if (matches.length === 0) { hide(); return; }
    menu.innerHTML = "";
    addCloseBar();
    matches.forEach((c, i) => {
      const item = document.createElement("div");
      item.className = "cmd-item" + (i === sel ? " active" : "");
      const n = document.createElement("span"); n.className = "cmd-name"; n.textContent = "/" + c.name;
      const d = document.createElement("span"); d.className = "cmd-desc"; d.textContent = c.desc;
      item.appendChild(n); item.appendChild(d);
      // mousedown, not click: blur fires first and would close the menu under
      // the pointer before the click landed.
      item.addEventListener("mousedown", (e) => { e.preventDefault(); apply(c); });
      menu.appendChild(item);
    });
    menu.hidden = false;
  }

  /** The getting-started list, in order, each entry starting its own action. */
  function showNext(): void {
    if (!menu) return;
    menu.innerHTML = "";
    addCloseBar();
    const exp = experience();
    const visible = OTHER_ACTIONS.filter((step) => featureVisible(step.feature, exp));
    if (visible.length === 0) { hide(); return; }
    let section = "";
    for (const step of visible) {
      if (step.section && step.section !== section) {
        section = step.section;
        const head = document.createElement("div");
        head.className = "guide-head next-head";
        head.textContent = section;
        menu.appendChild(head);
      }
      const item = document.createElement("div");
      item.className = "cmd-item";
      const n = document.createElement("span");
      n.className = "cmd-name"; n.textContent = `${step.ico} ${step.label}`;
      const d = document.createElement("span");
      d.className = "cmd-desc"; d.textContent = step.hint ?? "";
      item.appendChild(n); item.appendChild(d);
      // mousedown, not click: blur closes the menu before a click would land.
      item.addEventListener("mousedown", (e) => { e.preventDefault(); begin(step); });
      menu.appendChild(item);
    }
    menu.hidden = false;
  }

  return {
    mountActions(row) {
      if (!row) return;
      for (const a of QUICK_ACTIONS) {
        const btn = document.createElement("button");
        btn.className = "action-btn";
        // Named so a module that owns an action can find its own button —
        // recording repaints its one with the elapsed time.
        btn.dataset.action = a.label.toLowerCase();
        // The tier/pack surface this action belongs to. Static CSS hides by
        // `data-tier-min`; tiers.ts toggles `.qos-hidden` for packs; the
        // agent-live rule hides Ask when no AI agent is in the room.
        btn.dataset.feature = a.feature;
        btn.dataset.tierMin = minTierFor(a.feature);
        if (a.requiresAgent) btn.dataset.requiresAgent = "yes";
        btn.title = a.hint ?? "";
        const ico = document.createElement("span"); ico.className = "ico"; ico.textContent = a.ico;
        const lab = document.createElement("span"); lab.className = "act-label"; lab.textContent = a.label;
        btn.appendChild(ico);
        btn.appendChild(lab);
        btn.addEventListener("click", () => {
          // A second click on the button that opened something closes it.
          const wasOpen = isOpen();
          if (guide) endGuide();
          switch (a.kind) {
            case "call":   host.toggleCall(); return;
            case "record": host.toggleRecord(); return;
            case "commands":
              if (wasOpen) { hide(); return; }
              // The current Experience's commands, not every tier's: `all` is
              // reserved for /help --all and the Settings show-all toggle.
              sel = -1; show("", false); host.input.focus(); return;
            case "next":
              if (wasOpen) { hide(); return; }
              showNext(); host.input.focus(); return;
            case "fill":
              hide();
              host.input.value = a.cmd ?? "";
              if (a.hint) host.say(a.hint);
              host.input.focus();
              return;
            default:
              begin(a);
          }
        });
        row.appendChild(btn);
      }
    },

    isOpen,
    justTouched: () => Date.now() - touchedAt < 400,
    isPicking: () => isOpen() && matches.length > 0,
    hide,

    guiding: () => !!guide,

    submitArg() {
      if (!guide) return;
      const spec = guide.action.args![guide.at];
      const value = host.input.value.trim();
      // A required argument is the whole point of asking: keep asking.
      if (!value && !spec.optional) { paintGuide(); return; }
      if (value) guide.parts.push((spec.join ?? " ").trimStart() === "" ? value : `${spec.join ?? ""}${value}`.trim());
      guide.at += 1;
      if (guide.at < guide.action.args!.length) {
        host.input.value = "";
        host.input.placeholder = guide.action.args![guide.at].prompt;
        paintGuide();
        return;
      }
      const line = [guide.action.cmd, ...guide.parts].join(" ");
      endGuide();
      host.run(line);
    },

    cancel() { if (guide) endGuide(); },

    onInput(value) {
      // While collecting arguments the box holds an answer, not a command.
      if (guide) return;
      if (!value.startsWith("/") || value.startsWith("//")) { hide(); return; }
      // A bare command word and nothing else: `/no` yes, `//text` no, `/note x` no.
      if (!value.includes(" ")) {
        sel = -1;
        show(value.slice(1), false);
        return;
      }
      // Past the command name the question changes from "which command" to
      // "what goes here", so the answer does too. Until now the help stopped
      // at the space, which is the moment it starts being needed.
      matches = [];
      sel = -1;
      if (!showUsage(value)) hide();
    },

    move(delta) {
      if (!menu || matches.length === 0) return;
      sel = (sel + delta + matches.length) % matches.length;
      Array.from(menu.children).forEach((el, i) => el.classList.toggle("active", i === sel));
      (menu.children[sel] as HTMLElement | undefined)?.scrollIntoView({ block: "nearest" });
    },

    accept() {
      const pick = sel >= 0 ? matches[sel] : matches[0];
      if (pick) apply(pick);
    },

    refresh() { applyExperienceToDocument(experience()); },
  };
}
