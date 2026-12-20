#!/usr/bin/env bash
# Print the path to the pinned D-1 HTTP fixture. Build output goes to stderr.
set -euo pipefail

# Rholo dev merge of #774 (128 KiB deploy term), including #727's genesis-bound HTTP deploy fix.
revision=f2806bdd028259135a90d52fc80eda35b7446709
cache="${QOS_RNODE_CACHE:-${XDG_CACHE_HOME:-$HOME/.cache}/quantum-os/rhogov-rnode}"
binary="${RNODE:-$cache/$revision/rnode}"

verify() {
  local version
  version=$("$1" --version 2>/dev/null) || return 1
  [[ "$version" == "rnode 0.1.0 ($revision)" ]]
}

if [[ -z "${RNODE:-}" && ! -x "$binary" ]]; then
  mkdir -p "$(dirname "$binary")"
  build=$(mktemp -d "$(dirname "$binary")/.build.XXXXXX")
  trap 'rm -rf -- "$build"' EXIT
  git init -q "$build/source"
  git -C "$build/source" fetch -q --depth=1 --no-tags https://github.com/rhovision-org/rholo.git "$revision"
  git -C "$build/source" checkout -q --detach FETCH_HEAD
  (
    cd "$build/source"
    CARGO_PROFILE_DEV_DEBUG=0 cargo build --locked --target-dir ../target --manifest-path node/Cargo.toml --bin rnode >&2
  )
  candidate="$build/target/debug/rnode"
  verify "$candidate" || { echo "Expected Rholo build $revision at $candidate" >&2; exit 1; }
  mv -f "$candidate" "$binary"
fi

verify "$binary" || { echo "Expected Rholo build $revision at $binary (clear the cached entry or check RNODE)" >&2; exit 1; }
printf '%s\n' "$(cd "$(dirname "$binary")" && pwd)/$(basename "$binary")"
