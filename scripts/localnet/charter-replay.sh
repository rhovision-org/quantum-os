#!/usr/bin/env bash
# Compile a separate offline example against unmodified, pinned runtime libraries.
set -euo pipefail
pin=f2806bdd028259135a90d52fc80eda35b7446709
base=$(pwd)
scratch=$(mktemp -d)
trap 'rm -rf -- "$scratch"' EXIT
src=$scratch/rholo
git init -q "$src"
git -C "$src" fetch -q --depth=1 --no-tags https://github.com/rhovision-org/rholo.git "$pin"
git -C "$src" checkout -q --detach FETCH_HEAD
test "$(git -C "$src" rev-parse HEAD)" = "$pin"
mkdir -p "$src/node/examples"
cp scripts/localnet/charter-replay.rs "$src/node/examples/charter_replay.rs"
target=${CARGO_TARGET_DIR:-"$scratch/target"}
CARGO_PROFILE_DEV_DEBUG=0 cargo build --locked --manifest-path "$src/node/Cargo.toml" \
  --target-dir "$target" --example charter_replay
bin=$target/debug/examples/charter_replay
sha256sum "$bin" | cut -d' ' -f1 > qos291-replay-binary.sha256
cp qos291-replay-input.json "$scratch/fixture.json"
(
  cd "$scratch"
  ulimit -s 32768
  "$bin" run -s --dev-mode --no-upnp --data-dir "$scratch/empty" \
    --bonds-file "$base/scripts/localnet/bonds.txt" --wallets-file "$base/scripts/localnet/wallet.txt"
  node "$base/scripts/localnet/charter-replay.negative.mjs" "$bin" "$base"
)
cp "$scratch/refusals.json" qos291-replay-refusals.json
cp "$scratch/replay.json" qos291-replay.json
sha256sum qos291-replay{,-input,-refusals}.json qos291-replay-binary.sha256 scripts/localnet/{bonds,wallet}.txt > qos291-replay.SHA256SUMS
sha256sum -c qos291-replay.SHA256SUMS
