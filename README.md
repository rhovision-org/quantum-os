# quantum-os

> **The rhovision vision: decentralized collective intelligence, so that humanity acts with collective intelligence rather than collective stupidity.** QuantumOS is where groups put that into practice.
>
> **Autonomy is the key.** You own your identity, your story, your room and your vote; the collective is what forms between members who stay themselves. **Trust is built, not assumed:** members vouch for each other, and those ratings form trust networks that weigh what each one says. **There is anonymity in numbers:** groups are people, and what a group shares outward is counts, statistics and results, protecting each member's privacy; anonymous voting within groups is planned for QuantumOS and for public or private chains. EIES research found four things a collective intelligence needs: **privacy, anonymity, autonomy and messaging**. Success follows Einstein's formula, A = x + y + z: work hard (easily), play hard, and keep your mouth shut. Whatever we say in public is a commitment open to criticism, so we speak freely in groups we trust. Personal goals and habits stay private ([success frameworks](https://github.com/rhovision-org/quantum-os/blob/main/docs/success-frameworks.md)). Joining it takes five moves: **make your bot**, **open your room**, **invite people**, **form groups**, and **query your groups** ([MyBot.md](https://github.com/rhovision-org/quantum-logical-framework/blob/main/MyBot.md#the-path-into-the-collective)). The last four happen here. Every RhoVision repository is listed under [Part of the RhoVision collective intelligence](#part-of-the-rhovision-collective-intelligence).
>
> **Trials first: help your group make better decisions.** We are starting decision trials on the Playground now. See [Trials: testing collective intelligence](docs/trials.md) and the [trials gate (#420)](https://github.com/rhovision-org/quantum-os/issues/420) for what is ready, what is next, and how a group can take part.

**In summary:**

QuantumOS (QOS) is a P2P Slack or Discord designed for making group decisions and deploying group resources, with a Rholo interface for when consensus needs to be publicly recorded and resources need to be exchanged.

> **QuantumOS (QOS) is an intelligent gateway to each other and everything.** A rho ZFA-inspired peer-to-peer layer, with capability-oriented authorization and a Rust/WASM kernel. [QLF](https://github.com/rhovision-org/quantum-logical-framework) contains machine-checked algebraic invariants; these are not an end-to-end security proof of the deployed application.
>
> Ordinary room activity is **off-chain by default**. A signaling service assists connectivity; room membership, confidentiality, attribution, and authorization have distinct trust assumptions. Chain actions are opt-in.
>
> The capability layer uses random secrets, hashing and symmetric cryptography. Identity tokens use the 34-byte issuer: ~134 bits of idealized output min-entropy, about 67 bits against generic Grover search. Its effective security depends on the generated token distribution, secret handling, implementation and transport; no application-wide post-quantum security claim is made. See [SECURITY.md](SECURITY.md).

**Create reality together.** QLF's process model provides algebraic motivation for the room's process space. The application implements separately testable runtime mechanisms.

Peer-to-peer QuantumOS running in the browser. ZFA kernel in Rust/WASM, WebRTC data channels for transport, self-hosted signaling server.

**[Open a room →](https://rhovision-org.github.io/quantum-os/)** · **[My room →](MyRoom.md)** · **[Syllogism Demo →](SyllogismDemo.md)** · **[Promissory Note Demo →](PromissoryNoteDemo.md)** · **[Atomic Swap Demo →](AtomicSwapDemo.md)** · **[Token Exchange Demo →](ExchangeDemo.md)** · **[Multisig Demo →](MultisigDemo.md)** · **[Dining Philosophers Demo →](DiningPhilosophersDemo.md)** · **[RhoQu Macro Demo →](RhoQuDemo.md)** · **[Optimization Demo →](OptimizationDemo.md)** · **[Consensus →](Consensus.md)** · **[EIES legacy →](EIES_Legacy.md)** · **[Security →](SECURITY.md)** · **[Formal authority model →](docs/formal-authority.md)** · **[New issue →](https://github.com/rhovision-org/quantum-os/issues/new)**

**Group processes:** **[User Guide →](User_Guide.md)** · **[Developer Guide (build agents) →](Developer_Guide.md)** · **[MacRhoLang — write your own commands →](MacRhoLang.md)** · **[Group Decisions →](Group_Decisions.md)** · **[QOS process orchestration (gate #264) →](docs/qos-process.md)** · **[Quantum Problem Solver →](Collective_Optimization.md)** · **[Governance (liquid democracy) →](Governance.md)** · **[Room Best Practices →](Room_Best_Practices.md)** · **[Live Testing (2+ people) →](Live_Testing.md)** · **[Trials — testing collective intelligence (with an observer) →](docs/trials.md)** · **[RhoQuCalc Macros — protocols as verified ρ-processes →](RhoQuCalc_Macros.md)**

**Capability issuance:** **[Capability issuance profile →](docs/capability-issuance-profile.md)**

**Case studies:** **[Multi-Stakeholder Governance →](GovernanceCaseStudy.md)** · **[Collaborative Learning →](CollaborativeLearningCaseStudy.md)** · **[Specialist Closure Room →](SpecialistRoomCaseStudy.md)** · **[Framework Self-Inquiry (draft) →](SelfInquiryCaseStudy.md)**

**Engineering assurance:** [Historical engineering reports](docs/engineering-reports/README.md) — implementation evidence, resource qualification, review boundaries and trial readiness.

## Choose your path

| You are… | Start here | Then |
|---|---|---|
| **Using it** — joining a room, deciding things together | **[Open a room](https://rhovision-org.github.io/quantum-os/)** · [User Guide](User_Guide.md) · [My Room](MyRoom.md) · [Experience tiers](docs/experience-tiers.md) | [Group Decisions](Group_Decisions.md) · [Governance](Governance.md) · [Room Best Practices](Room_Best_Practices.md) · the demos below |
| **Building it** — compiling, running a node, the wire contracts | [Quick Start](#quick-start) · [Build commands](#build-commands) · **[docs/architecture.md](docs/architecture.md)** | [docs/connection.md](docs/connection.md) · [docs/commands.md](docs/commands.md) · [SECURITY.md](SECURITY.md) · [Testing](#testing) |
| **Extending it** — agents, macros, a chain behind the room | [Developer Guide](Developer_Guide.md) · [scripts/qos-cli](scripts/qos-cli/README.md) | [MacRhoLang](MacRhoLang.md) · [docs/rholang.md](docs/rholang.md) · [scripts/localnet](scripts/localnet/README.md) · **[The public testnet](https://github.com/rhovision-org/rholo/blob/dev/docs/src/node/testnet.md)** (the live net: hosts, genesis, the verified onboarding path, r-wallet) · [CLAUDE.md](CLAUDE.md) (the per-feature module map) · **[CONTRIBUTING.md](CONTRIBUTING.md)** (how a PR reaches `main`) |
| **Understanding it** — why ZFA is the security model, the proofs | **[Where the quantum is](docs/the-quantum.md)** (the four ideas behind it, across repos) · [Manifesto](Manifesto.md) · **[quantum-logical-framework](https://github.com/rhovision-org/quantum-logical-framework)** (Lean 4, 218 modules, zero `sorry`) | [Consensus](Consensus.md) · [Collective Optimization](Collective_Optimization.md) · [RhoQuCalc Macros](RhoQuCalc_Macros.md) · [Related](#related) |
| **Planning it** — what is designed but not yet code | [Roadmap](#roadmap--what-is-design-not-code) | the [`feature`](https://github.com/rhovision-org/quantum-os/issues?q=is%3Aissue+is%3Aopen+label%3Afeature) issues |

Everything linked from the first four rows is **running code or a verified proof**; the last row is the only place a design lives without an implementation behind it.


### How to create reality together

1. Open **https://rhovision-org.github.io/quantum-os/** in your browser.
2. Click **Connect** — you join a room identified by a ZFA capability token in the URL hash. Your peer ID is a ZFA-balanced process.
3. Copy the share link and send it to someone (or open a second tab).
4. The second peer clicks **Connect** — both appear in the **Peers** list.
5. The **Room Process** panel shows the combined `parallel(you, peer)` process — ZFA-balanced across all peers.
6. Run QLF slash commands (`/braket +`, `/qucalc ^v`) — output broadcasts to every peer in the room.
7. Click a peer's name to instantly evaluate their ZFA process with `/qucalc`.
8. Use `/lemma` to name a logical claim — write it as a sentence and mark the handle with `@` (`/lemma All men are @mortal`); twists auto-allocate from the handle, or supply them after a pipe (`/lemma All men are @mortal | ^v`). Reference with `@mortal` in any command (`/qucalc @mortal @socrates` deduces from both). Lemmas sync to all peers and persist across page reloads.
9. Use `/grant [label]` to mint a random ZFA capability token and share it as a proof object.
10. Use `/request name` to signal you need a named lemma; the holder sees a prompt and can `/pass name peer` to transfer it directly — no token strings to copy.

Beyond evaluation, a room is a full collaboration space: take **group decisions** (`/poll`, `/estimate`, the `/probe` consensus check, trust-weighted `/gov` liquid democracy); invite **AI agent members** with **`/agent add`** — one pasted line puts a trust-governed *facilitator*, *scribe*, *skeptic*, *greeter* or *observer* in the room, running on **your own** Claude plan or API key (Claude, DeepSeek, or a provider plugin of your own), with **standard activity skills** (brainstorm, debate, retrospective, word games) and a way to **fork** your agent into someone else's room ([docs/commands.md](docs/commands.md#agent-ai-agents-in-the-room)) — and ask the room with **`/ask <question>`**, which picks the facilitator when present, otherwise another live agent ([Agents](scripts/qos-cli/README.md)); join late and still **see the conversation so far**, with time marks and your name highlighted where you're mentioned; and run the room as a **quantum problem solver** (below). New here? Start with the **[User Guide](User_Guide.md)**.

The room URL encodes a ZFA capability token in the hash (`#room=cap:room:…`). Anyone with the link can join — no account needed. The public signaling server (`wss://quantum-os-signaling.onrender.com`) is used by default; edit the field to point at a self-hosted server.

### The room as a quantum problem solver

**A QuantumOS room optimizes the way a quantum annealer actually does — by relaxing toward a low-energy consensus, not by "trying every answer at once."** Many minds (human *and* AI) propose candidates in parallel; the room scores them cheaply and **trust-weighted**; a facilitator lowers the "temperature" each round — explore wide early, refine the leader late — until the room settles on a ZFA-balanced closure and records it with `/lemma` + `/persist`. That is a physically faithful metaheuristic: the [Quantum Logical Framework](https://github.com/rhovision-org/quantum-logical-framework) says the substrate itself selects by closure / least free action (`ΔF = −log 2` per event), and the room realizes that same selection principle at the *logical* layer where human-meaningful problems live.

- **`/facil optimize <objective + constraints>`** — an AI facilitator runs a round: proposes candidates, suggests the scoring step (`/estimate` or `/poll`), and on the next call refines the leaders (the *anneal*) toward `/probe` → `/lemma`.
- **`/search [position]`** — the possibility step made literal, and **the search is the experiment**: the browser enumerates the admissible **next closures** from the room's current QuCalc position — the a-priori possibility space the room is annealing over — and asks the substrate which of them close from *here* (truth divination; truth is what closes, in QLF's sense of a closure receipt: logical closure, not evidence about the world — [cooperative closure](docs/cooperative-closure.md#what-a-shared-solve-is-and-is-not)). A port of the [QLF reference](https://github.com/rhovision-org/quantum-logical-framework/blob/main/QucalcSearch.md), run locally — no service. Bare `/search` runs one enumeration over every peer's position with shared listeners — a **meeting of minds**, the room reading its own possibility space.
- **`/solve [position]`** — the selection step: **`/search` renders every way to close; `/solve` finds the solution, or the path to it.** It picks the one closure the substrate takes by a deterministic least-free-action cascade (so every peer agrees), widening the horizon until something closes; on a miss it reports the residual — what a completion still owes. A shared `/solve` is logical closure; it is evidence only with an observation in its provenance.
- **Why a room, not a QPU:** runs in a browser with nothing to cool; takes the problem in plain language (no lossy QUBO/Ising encoding); handles soft, qualitative, evolving objectives an energy function can't express; and every step is explainable and dyncap-auditable — a trust-weighted decision trail, not a black-box bitstring.

**Honest scope:** like every metaheuristic — and like a real annealer — it finds *good* solutions, not provably optimal ones; it is not an NP solver. Full method, worked example, and the QLF grounding: **[Collective Optimization →](Collective_Optimization.md)** · runnable demo (a room session converging to the brute-force TSP optimum): **[OptimizationDemo.md →](OptimizationDemo.md)** (`node scripts/qos-cli/optimize-demo.mjs`).

**Foundation:** [Quantum Logical Framework](https://github.com/rhovision-org/quantum-logical-framework) — ZFA (Zero Free Action) is the security model. Every peer identity is a ZFA-balanced capability token. Possessing a token IS authorization (Curry-Howard for capabilities). The room process `parallel(peer1, peer2, …)` is machine-verified to stay ZFA-balanced under composition — decoherence is impossible by construction.

---

## Commands

The room is driven from the chat input. The ten you need on day one are in the
[User Guide's cheat-sheet](User_Guide.md#cheat-sheet); **every command, with its output
and the source file behind it, is in [docs/commands.md](docs/commands.md)**. By family:

| Family | Commands | Doc |
|---|---|---|
| Identity & room | `/name` `/password` `/login` `/id` `/room` `/conn` `/ice` `/dyncap` | [SECURITY.md](SECURITY.md) · [docs/connection.md](docs/connection.md) |
| QLF kernel | `/braket` `/qucalc` `/conj` `/coupling` `/zfa` `/cap` `/search` `/solve` | [Collective_Optimization.md](Collective_Optimization.md) |
| Claims & value | `/lemma` `/grant` `/request` `/pass` `/note` `/rdv` `/persist` `/forget` | [PromissoryNoteDemo.md](PromissoryNoteDemo.md) · [AtomicSwapDemo.md](AtomicSwapDemo.md) |
| Deciding | `/poll` `/estimate` `/delegate` `/probe` `/gov` `/channel` | [Group_Decisions.md](Group_Decisions.md) · [Governance.md](Governance.md) · [Consensus.md](Consensus.md) · [Voluntary collective intelligence charter](docs/collective-intelligence.md) |
| Processes | `/qos` `/ps` `/kill` | [docs/qos-process.md](docs/qos-process.md) · [docs/os-roadmap.md](docs/os-roadmap.md) |
| Agents | `/agent` (`add` · `grant` · `fork`) `/ask` `/facil` `/scribe` `/skeptic` `/observer` `/greeter` | [docs/agents-from-claude.md](docs/agents-from-claude.md) · [scripts/qos-cli/README.md](scripts/qos-cli/README.md) · [skills](scripts/qos-cli/skills/README.md) · [AI providers](scripts/qos-cli/ai-providers/README.md) |
| Personal goals | `/goal` | [docs/success-frameworks.md](docs/success-frameworks.md) · [docs/success-charter.md](docs/success-charter.md) |
| Macros & chain | `/macro` `+name` `$name` `/rhoqu` `/rholang` | [MacRhoLang.md](MacRhoLang.md) · [docs/rholang.md](docs/rholang.md) |
| Media & files | Call bar · `/record` · `/file` · `/render` | [Media_Libraries.md](Media_Libraries.md) (design) |

---

## Quick Start

```bash
bash scripts/setup.sh   # installs Rust, wasm-pack, Node, pnpm; builds everything
```

Then in two terminals:

```bash
pnpm dev:signaling      # WebSocket signaling server on ws://localhost:4444
pnpm dev:browser        # browser dev server (Vite)
```

### Manual setup

```bash
# 1. Rust + wasm-pack
curl --proto '=https' --tlsv1.2 -sSf https://sh.rustup.rs | sh
cargo install wasm-pack
rustup target add wasm32-unknown-unknown

# 2. Node + pnpm
# install Node 20+ via nvm or your package manager
npm install -g pnpm

# 3. Build WASM kernel (must run before pnpm install)
pnpm build:wasm

# 4. JS dependencies
pnpm install

# 5. Build signaling server
pnpm build:signaling
```

---

## Build commands

| Command | What it does |
|---|---|
| `pnpm test:rust` | Run all Rust unit tests |
| `pnpm build:wasm` | Build `crates/zfa-core` → WASM via wasm-pack |
| `pnpm build:signaling` | Compile signaling server TypeScript |
| `pnpm dev:signaling` | Start signaling server (ws://localhost:4444) |
| `pnpm dev:browser` | Vite dev server for browser peer |
| `pnpm build` | Full build: WASM + signaling + browser |

---

## Testing

| Layer | Runs in CI | Command |
|---|---|---|
| Rust kernel | ✓ | `pnpm test:rust` |
| Browser TypeScript | ✓ | `pnpm --filter @quantum-os/browser typecheck`; `node packages/browser/test/<name>.test.mjs` |
| Plain-JS modules (`--selftest`) | ✓ | `node packages/browser/src/macro-lang.js --selftest` (and `locker.js`, `rholang-exchange.js`, `wrapped-token.js`, `scripts/qos-cli/rholang-macros.mjs`) |
| Headless peer (`scripts/qos-cli`) | ✗ — outside the workspace | the `*.selftest.mjs` / `*.e2e.mjs` list in [scripts/qos-cli/README.md](scripts/qos-cli/README.md#verify-offline-no-network-no-deps) |
| FedWiki document-format interoperability | ✓ — path-scoped PR | [Synthetic cross-client browser qualification](tools/fedwiki-cross-client/README.md), pinned QOS/RhoGov parsers |
| Document network | ✓ | `python3 scripts/doc_network_check.py` — no orphaned `.md`, no dead relative link |
| **Two real peers, two networks** | ✗ — needs people | **[Live_Testing.md](Live_Testing.md)** — rows L1–L12; L1–L4 after any change to the connect/call path |

---

## Architecture

```
crates/zfa-core/        Rust — the ZFA kernel → WASM (browser) and native
packages/signaling/     TypeScript — WebSocket signaling relay (never sees data-channel contents)
packages/browser/       TypeScript — the WebRTC peer + the app; loads the WASM kernel
scripts/qos-cli/        Node — headless peer, memory daemon, agents, bridge (outside the workspace)
scripts/localnet/       a local rnode to develop `/rholang` against
```

Cargo workspace + pnpm workspace. **The full engineering parent — layout, the security model
as the code enforces it, the browser peer API, the Rust kernel, the signaling wire protocol,
the WASM exports — is [docs/architecture.md](docs/architecture.md).**

**Security in one paragraph.** Every identity, room, claim and unit of value is a ZFA
capability token: a twist history that is both count-balanced and Pauli-closed, minted by
rejection sampling so an unbalanced token cannot be issued
([`crates/zfa-core/src/capability.rs`](crates/zfa-core/src/capability.rs)). Possessing the
token *is* the authorization; there is no account and no server-side state. The proof that
count balance implies Pauli closure is
[`count_balanced_pauli_closed`](https://github.com/rhovision-org/quantum-logical-framework/blob/main/lean/QLF_TwistAlphabet.lean);
the threat model, known issues and reporting policy are [SECURITY.md](SECURITY.md).

---

## Headless peer, memory, agents (`scripts/qos-cli`)

A Node peer that speaks the browser's exact wire protocol: **one-shot announce**
(`qos-cli.mjs`), a **memory daemon** that persists and re-serves a room's public state so
knowledge survives every browser leaving (`qos-daemon.mjs`), **AI agent members** —
facilitator, scribe, skeptic, greeter, observer (`agent.mjs`, [Developer Guide](Developer_Guide.md)) —
and a **bridge** that stands in two rooms at once ([Room_Bridges.md](Room_Bridges.md)).

```bash
cd scripts/qos-cli && npm install
node qos-cli.mjs --room "<cap:room:… | room-URL>" --message "hello room"
bash run-agents.sh "" facilitator observer      # defaults to the MyRoom test room
bash add-agent.sh "<room link>" skeptic         # what /agent add copies: one agent, your own AI key or plan
```

Rooms are peer-to-peer: a message reaches only the peers present at that moment; the daemon
is the room's persistence layer, not a server. Full docs: **[scripts/qos-cli/README.md](scripts/qos-cli/README.md)**.

---

## Status

| Component | Status |
|---|---|
| ZFA Rust kernel | ✓ 25/25 tests pass (both faces of half-spin closure checked: Pauli scalar return ∧ Hermitian-pair count balance) |
| Pauli matrix closure | ✓ `pauli_fold` / `is_pauli_closed` in Rust, TS, and QLF Python — the SU(2)-scalar-return face of `achieves_zfa` since v0.17 |
| WASM build | ✓ wasm-pack, wasm-bindgen |
| Signaling server | ✓ deployed — wss://quantum-os-signaling.onrender.com |
| Browser TypeScript | ✓ 0 type errors |
| WebRTC peer | ✓ join/peers/offer/answer/ICE/data channel |
| Connection reliability | ✓ WS heartbeat (25s ping), auto-reconnect, ICE failure detection |
| Collaborative QLF broadcast | ✓ `/braket`, `/qucalc`, `/id`, `/room` share output to all peers |
| Room Process panel | ✓ `parallel(peer1, peer2, …)` ZFA balance shown in sidebar |
| Capability token exchange | ✓ `/grant` mints and shares ZFA caps across peers |
| Click-to-qucalc | ✓ click a peer → `/qucalc cap:peer:…` filled in input |
| Promissory notes | ✓ `/note declare`/`grant`/`pass`/`redeem`/`split`/`merge` — bearer denomination as twist length |
| Receipt coins | ✓ `cap:receipt-<currency>:…` issued back to redeemer; permanent, non-transferable |
| Sidebar wallet | ✓ Currencies + Notes blocks render from per-room localStorage |
| Room state sync | ✓ on data-channel open, exchange lemma store + currency registry; bearer state stays private |
| N-party rendezvous | ✓ `/rdv swap`/`accept`/`reject`/`abort` with ZFA conservation over joint composition; token locking + 60s timeout |
| Dynamic capabilities | ✓ `/dyncap` — hash-only chain identity; TOFU + fork-detection on `name`, `lemma`, `note-declare`; SHA-256 from `crypto.subtle` only |
| Multisig (2-of-2) | ✓ `/dyncap`-anchored identity + `/rdv` atomic agreement; see MultisigDemo.md |
| Joiner-local consensus probe | ✓ `/probe` — chain-weighted supermajority resolution on join; losing peers ignored for sync; see Consensus.md |
| Lemma immutability | ✓ once `@name` is declared, re-declaration with different twists is refused locally and on inbound broadcast |
| Multi-room tabs | ✓ `/room new/join/leave/list/ref` — mint a fresh room or join one; one browser session, N joined rooms; per-room state and signaling; unread indicator on background tabs |
| Per-room dyncap chain | ✓ same anchor across rooms (`H(seed)`), independent `seq` per room; `H(seed ‖ seq ‖ room_id ‖ payload_hash)` witnesses algebraically independent |
| Markov-blanket isolation | ✓ rooms are independent ZFA processes; no cross-room signaling, sync, or consensus; bridge peers are application-level only |
| Bridge primitive | ✓ `/share <selector> to <room>` — explicit bridge of lemma/chat/note into another joined tab |
| Counter-offer rounds | ✓ `/rdv counter <id> <giveCur> <giveN> <getCur> <getN>` — round-trip negotiation in an in-flight rendezvous |
| Tagged messaging | ✓ `/channel listen/send` — name-tagged broadcast with per-receiver subscription filter; `/channel chain` — channels on chain that outlive the room ([#78](https://github.com/rhovision-org/quantum-os/issues/78)) |
| Sequential command chain | ✓ `/script cmd1; cmd2; …` — batch dispatch on one line |
| Cross-peer persistence | ✓ `/persist @lemma to <peer>` — agreed replication of public state with explicit accept/reject |
| RhoQu macro language | ✓ `/rhoqu` — `process` / `new` / `\|` parallel / `if` / `on channel` / `for` transpile to dispatcher commands; handlers persist per-room |
| Mobile viewport | ✓ `100dvh` + `interactive-widget=resizes-content` — input stays above the Android keyboard; not clipped on mobile Firefox |
| GitHub Pages | ✓ https://rhovision-org.github.io/quantum-os/ |
| Headless CLI peer | ✓ `scripts/qos-cli` — one-shot join + broadcast (Node + werift); ZFA/dyncap ported and self-tested |
| Memory-peer daemon | ✓ persistent signed peer — persists + re-serves lemmas/currencies/transcript; stable identity; verified werift↔browser live |
| Native Rust peer | Planned |

---

## Roadmap — what is design, not code

Everything above runs. These are written down but **not implemented**; each is tracked by an
issue, and a design document says so in its first lines:

> **Direction update (approved 2026-12-02, changes coming soon):** QuantumOS is organized
> around cooperative intelligence — ease of participation, cooperative synthesis, agency,
> trustworthy closure and resilience. Recovery, security and capability integrity are
> release gates; agreement is not evidence of truth. Read the
> [approved direction](docs/cooperative-intelligence.md) and its
> [coordination thread](https://github.com/rhovision-org/quantum-os/issues/388).

| Design | Doc | Issue |
|---|---|---|
| Cooperative intelligence — approved direction, priorities and release gates | [docs/cooperative-intelligence.md](docs/cooperative-intelligence.md) | [#388](https://github.com/rhovision-org/quantum-os/issues/388) · [#387](https://github.com/rhovision-org/quantum-os/issues/387) |
| Secret ballots for groups — secret-shared tally (core and opt-in Issue/5 round built; private delivery and UI to come) | [docs/secret-ballots.md](docs/secret-ballots.md) | [#504](https://github.com/rhovision-org/quantum-os/issues/504) |
| Room decision records — signed issues can be recounted by someone who missed the vote; signed weights and checking from another room to come | [docs/room-decision-records.md](docs/room-decision-records.md) | [#484](https://github.com/rhovision-org/quantum-os/issues/484) |
| Associations — groups that vote as members of another group, each answer traced to the group's own signed decision; checking across rooms to come | [docs/associations.md](docs/associations.md) | [#484](https://github.com/rhovision-org/quantum-os/issues/484) |
| Delegating tasks and decisions — `/delegate` works now: propose, second, object, pass on, done, and a group can require a vote; a waiting time and links from votes to come | [docs/delegation.md](docs/delegation.md) | [#484](https://github.com/rhovision-org/quantum-os/issues/484) |
| Factorial experiments for cooperative intelligence | [docs/factorial-experiments.md](docs/factorial-experiments.md) | [#390](https://github.com/rhovision-org/quantum-os/issues/390) · [#322](https://github.com/rhovision-org/quantum-os/pull/322) |
| QOS/1 — QuantumOS as a full operating system (kernel ABI, scheduler, VFS, shell, devices) | [docs/os-roadmap.md](docs/os-roadmap.md) · [docs/os-abi.md](docs/os-abi.md) | [#276](https://github.com/rhovision-org/quantum-os/issues/276) |
| Libraries of audio and video built in a room | [Media_Libraries.md](Media_Libraries.md) | [#99](https://github.com/rhovision-org/quantum-os/issues/99) |
| Cross-shard CapTP: revocable proxies, promise pipelining (Layer 2; Layer 1 in draft) | [CapabilityTransport.md](CapabilityTransport.md) | [#173](https://github.com/rhovision-org/quantum-os/issues/173) · [#107](https://github.com/rhovision-org/quantum-os/issues/107) |
| Group-process protocols as verified ρ-processes | [RhoQuCalc_Macros.md](RhoQuCalc_Macros.md) (design spec + case studies) | — |
| A group as an identity, consent-gated memory, trust-gated library | — | [#103](https://github.com/rhovision-org/quantum-os/issues/103) · [#106](https://github.com/rhovision-org/quantum-os/issues/106) · [#105](https://github.com/rhovision-org/quantum-os/issues/105) |
| rnodes as room members, chain-backed records | — | [#138](https://github.com/rhovision-org/quantum-os/issues/138) · [#96](https://github.com/rhovision-org/quantum-os/issues/96) |
| Agents that do the work (standard AI integrations, a Lean-proof agent) | — | [#132](https://github.com/rhovision-org/quantum-os/issues/132) |
| Native Rust peer | — | planned |

The live list is the [`feature`](https://github.com/rhovision-org/quantum-os/issues?q=is%3Aissue+is%3Aopen+label%3Afeature)
label. A doc PR that adds a design must land it here, not in the sections above
(the review checklist is in [CLAUDE.md](CLAUDE.md#documentation-prs)).

---

## Part of the RhoVision collective intelligence

RhoVision's vision is collective intelligence: autonomous people, and the bots that speak for them,
thinking and deciding together with no central server, so that a group is smarter than any one of its
members. **Autonomy is the key.** You own your identity, your story, your room and your vote; the
collective is what forms between members who stay themselves. **Trust is built, not assumed:** members vouch for each other, and those ratings form trust networks that weigh what each one says. **There is anonymity in numbers:** groups are people, and what a group shares outward is counts, statistics and results, protecting each member's privacy; anonymous voting within groups is planned for QuantumOS and for public or private chains. EIES research found four things a collective intelligence needs: **privacy, anonymity, autonomy and messaging**. Success follows Einstein's formula, A = x + y + z: work hard (easily), play hard, and keep your mouth shut. Whatever we say in public is a commitment open to criticism, so we speak freely in groups we trust. Personal goals and habits stay private ([success frameworks](https://github.com/rhovision-org/quantum-os/blob/main/docs/success-frameworks.md)). Joining it takes five moves:
**make your bot**, **open your room**, **invite people**, **form groups**, and **query your groups**.
[MyBot.md](https://github.com/rhovision-org/quantum-logical-framework/blob/main/MyBot.md#the-path-into-the-collective) walks through all five, starting with the bot.

**Where QuantumOS fits:** it is the room, where steps 2 to 5 happen, and where your bot runs (`scripts/qos-cli`, `--role person`). Everything else in the table is reached from a room when a group wants something to last beyond it.

| Repository | Live | Its part in the collective |
|---|---|---|
| **quantum-os** (this repository) | [rhovision-org.github.io/quantum-os](https://rhovision-org.github.io/quantum-os/) | **Your room.** Peer-to-peer rooms where you invite people, form groups, poll and decide, with AI agents as members. Your bot runs here |
| [quantum-logical-framework](https://github.com/rhovision-org/quantum-logical-framework) | [rhovision-org.github.io/quantum-logical-framework](https://rhovision-org.github.io/quantum-logical-framework/) | **The logic underneath**, machine-checked in Lean. Home of [MyBot.md](https://github.com/rhovision-org/quantum-logical-framework/blob/main/MyBot.md), the guide to making your bot |
| [rhogov](https://github.com/rhovision-org/rhogov) | [rhovision-org.github.io/rhogov](https://rhovision-org.github.io/rhogov/) | **Groups that outlast a room**: membership, liquid democracy, trust and councils on chain |
| [rholo](https://github.com/rhovision-org/rholo) | [rholo.org](https://rholo.org) | **The record**: the chain node that keeps what a group decides when it has to last. Opt-in; rooms work without it |
| [BYOID](https://github.com/rhovision-org/BYOID) | [rhovision-org.github.io/BYOID](https://rhovision-org.github.io/BYOID/) | **Your identity**, owned by you and carried into every room, group and app |
| [rhobuilder](https://github.com/rhovision-org/rhobuilder) | [rhovision-org.github.io/rhobuilder](https://rhovision-org.github.io/rhobuilder/) | **Your group's apps**: design the new part of a rholo app and reuse what already exists |
| [visual-rhobuilder](https://github.com/rhovision-org/visual-rhobuilder) | [visual.rholo.org](https://visual.rholo.org/) | **See an app design** and its races before anything is deployed, with no wallet |
| [r-gen](https://github.com/rhovision-org/r-gen) | [rhovision-org.github.io/r-gen](https://rhovision-org.github.io/r-gen/) | **Work a community judges together**: claims, validations and provenance (CoEngineers and Ingenesist) |
| [rhovision-org.github.io](https://github.com/rhovision-org/rhovision-org.github.io) | [rhovision-org.github.io](https://rhovision-org.github.io/) | **Rholang documentation**, the language the collective's contracts are written in |
| [jimscarver.github.io](https://github.com/jimscarver/jimscarver.github.io) | [jimscarver.com](https://jimscarver.com/) | **Jim's site.** Talk to Jimbot, the first bot, at [jimscarver.com/talk](https://jimscarver.com/talk/) |

## Related

**[quantum-logical-framework](https://github.com/rhovision-org/quantum-logical-framework)** — the Lean 4 formal proof repo that underpins this app. Zero `sorry` blocks across 218 modules. Key documents:

| Document | Relevant to |
|---|---|
| [README.md](https://github.com/rhovision-org/quantum-logical-framework/blob/main/README.md) | Overview; "Try in the browser" section with `/braket` and `/qucalc` examples |
| [AI.md](https://github.com/rhovision-org/quantum-logical-framework/blob/main/AI.md) | Quantum AI and syllogism solving — live collaboration script showing two peers prove "Socrates is Mortal" with `/qucalc`, `/braket`, `/grant` |
| [BraKetRhoQuCalc.md](https://github.com/rhovision-org/quantum-logical-framework/blob/main/BraKetRhoQuCalc.md) | `/braket` — `action`=ket, `lift`=bra, `parallel`=superposition; `bra_ket_always_balanced` proof |
| [QuantumOS.md](https://github.com/rhovision-org/quantum-logical-framework/blob/main/QuantumOS.md) | `/qucalc` — ZFA as OS kernel; `full_zeno_prune` as security, GC, and error correction |
| [QuCalc.md](https://github.com/rhovision-org/quantum-logical-framework/blob/main/QuCalc.md) | The 8-twist alphabet `{^v<>/\+-}`; ZFA generation engine |
| [Maxwell.md](https://github.com/rhovision-org/quantum-logical-framework/blob/main/Maxwell.md) | Maxwell equations from ZFA; `no_magnetic_monopoles` (∇·B=0) |
| [Lagrangian_Formulation.md](https://github.com/rhovision-org/quantum-logical-framework/blob/main/Lagrangian_Formulation.md) | ZFA as ℒ=0 (null Lagrangian = condition of origin); variational grounding |
| [Philosophy.md](https://github.com/rhovision-org/quantum-logical-framework/blob/main/Philosophy.md) | Possibilist ontology; ZFA as the sole selection principle |

**Lean source files** (machine-verified, zero `sorry`):

| File | Theorems |
|---|---|
| [lean/RhoQuCalc.lean](https://github.com/rhovision-org/quantum-logical-framework/blob/main/lean/RhoQuCalc.lean) | `rho_process_always_zfa`, `action`, `lift`, `parallel` — `/id`, `/qucalc` |
| [lean/BraKetRhoQuCalc.lean](https://github.com/rhovision-org/quantum-logical-framework/blob/main/lean/BraKetRhoQuCalc.lean) | `bra_ket_always_balanced`, `action_topo_is_ket`, `lift_topo_is_bra` — `/braket` |
| [lean/SpacetimeDynamics.lean](https://github.com/rhovision-org/quantum-logical-framework/blob/main/lean/SpacetimeDynamics.lean) | `Form.toMatrix_adjoint` — Hermitian matrix used by `/braket` |
| [lean/QLF_Axioms.lean](https://github.com/rhovision-org/quantum-logical-framework/blob/main/lean/QLF_Axioms.lean) | `achieves_ZFA`, `spectral_gap`, `full_zeno_prune` — `/zfa`, `/qucalc` |
| [lean/QLF_Universality.lean](https://github.com/rhovision-org/quantum-logical-framework/blob/main/lean/QLF_Universality.lean) | `qlf_universality` — every terminating computation IS a ZFA string |
