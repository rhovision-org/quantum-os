# A local node to develop `/rholang` against

```bash
bash run-node.sh --fresh     # first time only: build a new chain from bonds.txt + wallet.txt
bash run-node.sh             # every other time — reuses the existing chain
```

**`--fresh` builds a new genesis. Only pass it when you mean to.** Swapping
`bin/rnode` is usually a *data-compatibility test* — you want the new binary to
read the chain the old one wrote, so you start it **without** `--fresh` and
watch for read errors / stalled block production. `--fresh` moves the old data
dir to a timestamped `.bak-` (keeping the last 3) rather than deleting it, so a
genesis you didn't intend is recoverable — but the running chain still resets.

The node binary is `bin/rnode` at the repo root, committed so that a checkout of
quantum-os alone brings a chain up — no rholo checkout, no PATH symlink.
To try a candidate build against a copy of the current chain first:

```bash
cp -r ~/.rnode-local ~/.rnode-local.candidate
RNODE=~/rnode QOS_RNODE_DATA=~/.rnode-local.candidate bash run-node.sh   # no --fresh
```

`run-node.sh` prints which binary it is running, and refuses to start if the path
is not executable rather than silently falling back to a different node.

Then, in the browser:

```
/rholang rnode http://127.0.0.1:40403
/rholang status
/rholang eval                ← opens the editor; Ctrl+Enter runs it
```

Ports: **40401** deploy gRPC · **40402** eval/propose gRPC · **40403** HTTP (what
the browser uses) · **40405** admin HTTP.

## RhoGov's genesis-bound HTTP fixture

From the Quantum OS repository root, start the same fixture used in RhoGov's
nightly localnet job:

```bash
fixture_dir=$(mktemp -d)
QOS_RNODE_DATA="$fixture_dir/data" bash scripts/localnet/run-node.sh --rhogov --fresh
```

The first run needs Git, Rust via `rustup`, a C build toolchain and `protoc`
(`build-essential` and `protobuf-compiler` on Debian/Ubuntu). The runner fetches
the exact Rholo revision in `build-rhogov-node.sh` (the merge of Rholo #727 and #774) and
builds it with that revision's Rust toolchain and `Cargo.lock`. The binary is
cached under `${XDG_CACHE_HOME:-$HOME/.cache}/quantum-os/rhogov-rnode` or in
`QOS_RNODE_CACHE`. The runner checks the embedded commit and prints the binary's
SHA-256 at startup using `sha256sum` or, on systems such as macOS,
`shasum -a 256`. An `RNODE` override must report the same pinned revision.
The two flags may be supplied in either order; unknown or duplicate arguments
fail before building or modifying a data directory.

This mode uses the funded fixture keys and its own default data directory
(`~/.rnode-rhogov-local`). Use a disposable directory as shown above for tests
and stop any other local node using the same ports before starting it. Use the
default invocation at the top of this page for the legacy `/rholang` tools.

RhoGov #143 pins Quantum OS fixture commit
`86277d2f2923c6e6dd67c7b0255a7f02e6e0db29`. Land #419 through `work`
with a merge commit and retain that ancestor in the subsequent `work` → `main`
sync. Do not squash/rebase away the pinned commit; if history must change,
coordinate the replacement pin with RhoGov before its PR merges.

The offline runner regression is `bash scripts/localnet/test-run-node.sh` from
the repository root. It uses a stub node and disposable inputs, not a live chain.

## The files

| file | what it is |
|---|---|
| `pk.txt` | secp256k1 secret keys, `name=hex`. **Throwaway, local only.** |
| `wallet.txt` | `<REV address>,<balance>` for every key in `pk.txt` — the genesis wallets file |
| `bonds.txt` | the validator's public key and stake |
| `keys.mjs` | derives REV addresses; regenerates `wallet.txt` |
| `run-node.sh` | the rnode invocation, with why each flag is there |
| `../../bin/rnode` | the node binary itself; `RNODE=` overrides it |

The keys are in the repository on purpose: a dev chain needs funded keys, and
a key nobody can read funds nobody. All of them were generated here — a
`validator` (bonded in `bonds.txt`), the `deployer` the browser and the
facilitator faucet default to, and `alice`…`dave` for multi-party tests — and
`wallet.txt` funds every one of them at genesis. They are worthless on any real
network, and using any of them anywhere with value would hand it away. This is
also the genesis for the rholang playground at `https://rnodeapi.rhobot.net` (what
the `*-check.mjs` scripts here default to; the browser and the agents default to the
testnet): bring it up with `run-node.sh --fresh` from these
files and the same keys work there.

```bash
node keys.mjs                              # addresses for the keys in pk.txt
node keys.mjs --generate                   # a fresh key
node keys.mjs --wallet 1000000000000 > wallet.txt
```

A REV address is derived the way rnode derives it, so `wallet.txt` funds the
address a deploy is actually charged to:

```
eth     = last 20 bytes of keccak256(public key without its 0x04 prefix)
payload = 00000000 ++ keccak256(eth)
address = base58(payload ++ first 4 bytes of blake2b256(payload))
```

Checked against rholo's own devnet key, which derives to the address its
`tools/devnet.sh` publishes.

## What works

Verified against rholo `dev` at `f3f4759e9`.

**`/rholang eval` works**, including the powerbox. It runs the program in a
read-only sandbox over finalized state and hands back whatever reached `return`,
and the system processes answer there:

```
new return, zfa(`rho:qucalc:zfa`) in { zfa!([0,1], *return) }
  -> (true, -1)
```

One flag earns its place here: rnode refuses exploratory deploy unless it is a
read-only observer or in `--dev-mode`, which is why `run-node.sh` sets it.

**`/rholang deploy` executes and is charged.** The node verifies a secp256k1
signature over blake2b256 of the protobuf encoding of `DeployDataProto`, answers
`Success!`, and the deploy lands in a block having run:

```
errored=False  cost=1486
```

A deploy's `return` is unforgeable and the deploy is over by the time anyone
asks, so the wrapper writes what it answered to the deployer's own registry slot
— the uri derived from the key, which only that key can write to. Read it back
by resolving that uri, which is what `readResult` in
`packages/browser/src/rholang.ts` does:

```
zfa!([2,3,0,1])    -> (true, 1)
grant!([2,3,0,1])  -> rho:id:wyncu1hpry1gwfq6hoc1kwezkpycwddk51monimmknu4c6azhi9o
```

Restarting on a chain that already holds an executed deploy is fine — drop the
`--fresh` and it reconnects to its own state, and further deploys still reach the
powerbox.

**Note the API wants JSON.** `POST /api/explore-deploy` rejects a `text/plain`
body with *"Expected request with `Content-Type: application/json`"*; the term
goes up as a JSON string. `rholang.ts` already does this.

## What is known about rnode

**The build `bin/rnode` ships** is rholo `dev` at `bc80abb` (2026-10-08),
static musl (`cargo build --release -p rchain-node --bin rnode --target
x86_64-unknown-linux-musl`), `sha256:a22e0ead719f…`. On a fresh genesis from
these files it passes `rgov-core-check` 84/84, `dictionary-check` 27/27,
`locker-check` 9/9 and `macro-check` 14/14 (6 skipped). The build it replaced
answered registry lookups in the pre-C18 `(uri, value)` shape and did not match
map patterns with a remainder, so `rgov-core-check` passed 6 of 84 on it.

The notes below were checked against the previous build, `dev` at `0a2141be1`.

**`match` selects the branch it should.** First written branch wins, a `_`
wildcard is reached when nothing before it matches, and a later branch does not
steal an earlier one:

```
match 1  { 1 => { return!("first") }  _ => { return!("wildcard") } }   ->  "first"
match 99 { 1 => { return!("one") }    _ => { return!("wildcard") } }   ->  "wildcard"
match 2  { 1 => {…} 2 => { return!("two") } 3 => {…} }                 ->  "two"
```

**A runaway term returns an error and leaves rnode running.** Exploratory deploy
carries a reduction step budget:

```
"[ReduceError(\"reduction step budget exceeded (10000 steps)\")]"
```

The ceiling does not reach ordinary work — a terminating recursion returns its
answer at depth 2560.

Two things to know when writing contracts here:

**[#19](https://github.com/rhovision-org/rholo/issues/19) — a
one-binder persistent receive inside a nested `new` does not terminate.** It
re-fires until the budget stops it. Give every `contract` at least two
parameters; where a verb genuinely takes only a return channel, an ignored first
parameter restores it:

```rholang
contract c(_, ret) = { ret!(9) }
```

**The budget error is a bare JSON string**, where a successful run returns a
`{expr, block}` object. A client written for the success shape will render a
runaway as an empty result rather than as an error, which is a slow way to find
one.

## Checking the macros still work

```bash
node macro-check.mjs            # --node <url>, --verbose
```

Runs every macro expansion on this node. A failure gives the macro, the line it
died on, and what rnode answered.

Not in CI: it needs a running node.

## Ordering of returned values

Several sends to `return` all come back, but **not in the order they were
written**, and the two read paths differ. Under `eval` the values arrive in
reverse source order (deterministic across runs here); read back from a public
name after a deploy, the order was neither source nor reverse. Rholang's `|` is
parallel composition with no ordering semantics, so none of this is a guarantee.

If order matters, put it in the program — one list, `return!([a, b, c])`;
index-tagged tuples the caller sorts; or an accumulator whose single token
serializes the appends:

```rholang
acc!("") |
contract log(@msg, ack) = { for (@s <- acc) { acc!(s ++ msg) | ack!(Nil) } }
```


## QuantumOS × Rholo one-command integration (#601)

The supported orchestration path is documented in the [Rholo operator guide](https://github.com/rhovision-org/rholo/blob/dev/docs/src/developer/quantum-os.md).

On **Linux x86-64** with Node 22+, pnpm, Python 3, Rust + wasm-pack,
and the included executable `bin/rnode`:

```sh
bash scripts/localnet/qos-devnet.sh up --no-ai
bash scripts/localnet/qos-devnet.sh status
bash scripts/localnet/qos-devnet.sh down
```

The harness builds QOS WASM/browser/Signaling, installs the standalone
agent's **locked npm dependencies**, and starts only its own process groups.

**Binary provenance:** the committed `bin/rnode` is a convenience development
binary, *not* an automatically updated copy of the current Rholo `dev` head.
The #601 GitHub runner reported `bc80abbba42661f0252c04f931e6a4ac58bb6737`
from the bundled executable. To exercise a newly built, explicitly pinned Rholo
revision on a disposable isolated store, override with an **absolute** path:

```sh
RNODE=/absolute/path/to/pinned/rnode bash scripts/localnet/qos-devnet.sh up --no-ai
```

Never point `RNODE` at a binary that will reopen an existing public-validator
store. The harness's bundled mode uses a separate `QOS_RUN_DIR/rnode-data` path;
updating executable bytes does *not* prove store compatibility or #584 acceptance.
The browser URL plus a **fresh secret room cap is printed once to the terminal**;
the cap is not persisted to state or process argv. Agent mode is deterministic
FAQ by default. `--ai` explicitly opts in to a configured Claude CLI.

To use an **already running** Rholo HTTP API instead, without operating the node:

```sh
bash scripts/localnet/qos-devnet.sh up --existing-node http://127.0.0.1:40403 --no-ai
```

For a remote API, use trusted HTTPS or a loopback SSH forward; the harness
rejects public cleartext HTTP and the administrative 40405 port. In the
browser, set `/rholang rnode https://127.0.0.1:5173/rnode` so the local
TLS proxy handles CORS and mixed content. The Signaling path is
`wss://127.0.0.1:5173/signal`. The local Vite certificate is **self-signed**
and must be trusted explicitly on this development host.

`down` never stops an existing node and never deletes state from an external
Devnet. To launch Rholo's **own** Docker Devnet, use
[Rholo devnet.md](https://github.com/rhovision-org/rholo/blob/dev/docs/src/node/devnet.md)
and then choose `--existing-node`.

The actual two-browser WebRTC exchange, wallet-funded signed deploy, and
RhoGov chain status require separately recorded observations; a passing build
or status GET is not those tests. See [QOS commands](../../docs/commands.md)
and [success framework](../../docs/success-frameworks.md); the chain
handoff remains [quantum-os#291](https://github.com/rhovision-org/quantum-os/issues/291).
