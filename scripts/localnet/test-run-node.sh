#!/usr/bin/env bash
# Offline launcher regression: synthetic keys, disposable directories, stub node.
set -euo pipefail
src="$(cd "$(dirname "$0")" && pwd)"
tmp=$(mktemp -d)
trap 'rm -rf -- "$tmp"' EXIT
fixture="$tmp/fixture"
mkdir -p "$fixture" "$tmp/tools" "$tmp/home"
cp "$src/run-node.sh" "$src/build-rhogov-node.sh" "$fixture/"
printf 'validator=fixture-only\ndeployer=fixture-only\n' > "$fixture/pk.txt"
printf 'fixture-bond\n' > "$fixture/bonds.txt"
printf 'fixture-wallet\n' > "$fixture/wallet.txt"
bash_bin=$(command -v bash)
for tool in bash dirname basename grep cut mkdir cp mv date ls tail xargs rm; do
  ln -s "$(command -v "$tool")" "$tmp/tools/$tool"
done
node="$tmp/stub node"
{
  printf '#!%s\n' "$bash_bin"
  cat <<'STUB'
if [[ "${1:-}" == --version ]]; then
  printf '%s\n' "${MOCK_VERSION:-rnode 0.1.0 (2f762a949f612030a23e837ea4627927fe0e5173)}"
else
  printf '%s\n' "$@" > "$MOCK_LOG"
fi
STUB
} > "$node"
chmod +x "$node"
# Use the host's actual checksum implementation under each supported command name.
if command -v sha256sum >/dev/null 2>&1; then
  real_hash=$(command -v sha256sum)
  hash_args=()
else
  real_hash=$(command -v shasum)
  hash_args=(-a 256)
fi
expected=$("$real_hash" "${hash_args[@]}" "$node")
expected=${expected%% *}
make_hash() {
  local name=$1
  {
    printf '#!%s\n' "$bash_bin"
    if [[ "$name" == shasum ]]; then
      printf '%s\n' '[[ "$1" == -a && "$2" == 256 ]] || exit 3' 'shift 2'
    fi
    printf 'exec %q' "$real_hash"
    for arg in "${hash_args[@]}"; do printf ' %q' "$arg"; done
    printf ' "$@"\n'
  } > "$tmp/tools/$name"
  chmod +x "$tmp/tools/$name"
}
export RNODE="$node" HOME="$tmp/home" DEPLOYER_KEY="" MOCK_LOG="$tmp/args"
unset QOS_RNODE_DATA MOCK_VERSION GITHUB_ACTIONS RUNNER_TEMP
launch() { PATH="$tmp/tools" "$bash_bin" "$fixture/run-node.sh" "$@" > "$tmp/out" 2>&1; }
has_arg() { grep -Fxq -- "$1" "$MOCK_LOG"; }
make_hash sha256sum
launch
has_arg "$HOME/.rnode-local"
has_arg --validator-private-key
[[ ! -e "$HOME/.rnode-rhogov-local" ]]
echo "PASS legacy default"
printf 'legacy sentinel\n' > "$HOME/.rnode-local/sentinel"
launch --rhogov --fresh
has_arg "$HOME/.rnode-rhogov-local"
has_arg --validator-private-key-path
! has_arg --validator-private-key
grep -Fq "$expected" "$tmp/out"
[[ -f "$HOME/.rnode-local/sentinel" ]]
echo "PASS D-1 first flag and sha256sum"
printf 'rhogov sentinel\n' > "$HOME/.rnode-rhogov-local/sentinel"
rm "$tmp/tools/sha256sum"
make_hash shasum
launch --fresh --rhogov
has_arg "$HOME/.rnode-rhogov-local"
has_arg --validator-private-key-path
grep -Fq "$expected" "$tmp/out"
[[ -f "$HOME/.rnode-local/sentinel" ]]
backups=("$HOME/.rnode-rhogov-local".bak-*/sentinel)
[[ -f "${backups[0]}" ]]
echo "PASS reverse flag order, backup isolation and shasum fallback"
rm "$MOCK_LOG"
for args in unknown duplicate-rhogov duplicate-fresh; do
  case "$args" in
    unknown) set -- --fresh --unknown ;;
    duplicate-rhogov) set -- --rhogov --rhogov ;;
    duplicate-fresh) set -- --fresh --fresh ;;
  esac
  if launch "$@"; then echo "unexpected success: $args"; exit 1; else [[ $? == 2 ]]; fi
  [[ ! -e "$MOCK_LOG" && -f "$HOME/.rnode-local/sentinel" ]]
  grep -Fq 'Usage:' "$tmp/out"
  echo "PASS rejects $args before launch"
done
export QOS_RNODE_DATA="$tmp/must-not-exist"
rm "$tmp/tools/shasum"
if launch --rhogov --fresh; then exit 1; else [[ $? == 1 ]]; fi
[[ ! -e "$QOS_RNODE_DATA" && ! -e "$MOCK_LOG" ]]
grep -Fq 'SHA-256 utility required' "$tmp/out"
echo "PASS no checksum utility fails before side effects"
make_hash sha256sum
export MOCK_VERSION='rnode 0.1.0 (wrong revision)'
if launch --rhogov --fresh; then exit 1; else [[ $? == 1 ]]; fi
[[ ! -e "$QOS_RNODE_DATA" && ! -e "$MOCK_LOG" ]]
grep -Fq 'Expected Rholo build' "$tmp/out"
echo "PASS wrong revision fails before side effects"
unset MOCK_VERSION
export RUNNER_TEMP="$tmp"
export QOS_RNODE_DATA="$RUNNER_TEMP/qos-a3-publication-native"
if launch --rhogov --fresh --trial-publication; then exit 1; else [[ $? == 2 ]]; fi
[[ ! -e "$QOS_RNODE_DATA" && ! -e "$MOCK_LOG" ]]
export GITHUB_ACTIONS=true
launch --rhogov --fresh --trial-publication
has_arg --network-id
has_arg --shard-name
has_arg playground
has_arg "$QOS_RNODE_DATA"
rm "$MOCK_LOG"
if launch --rhogov --fresh --trial-publication; then exit 1; else [[ $? == 2 ]]; fi
[[ ! -e "$MOCK_LOG" && -d "$QOS_RNODE_DATA" ]]
echo "PASS dedicated native trial labels; rejects non-CI and existing state"
echo "PASS: 9 launcher regression cases"
