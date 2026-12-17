#!/bin/bash
# Open this file to build the workbook, or pass an app command in Terminal.
set -eu
cd -- "$(dirname -- "$0")"
quiet=${CI:-}
if [ "${1:-}" = --ci ]; then quiet=1; shift; fi
action=${1:-build}
if [ "$#" -gt 0 ]; then shift; fi
if [ "${1:-}" = --ci ]; then quiet=1; shift; fi
case "$action" in
  build|fresh|search|refresh|merge|test|setup) ;;
  *) echo 'Choose build, fresh, search, refresh, merge, test or setup.' >&2; exit 1 ;;
esac
for file in app.cjs workbook.cjs search.cjs key.cjs linkedin.cjs tracker.cjs status.cjs data/listings.json; do
  if [ ! -f "$file" ]; then echo "Missing $file. Extract the complete project." >&2; exit 1; fi
done

runtime="$HOME/Library/Application Support/Crys-Project/runtime"
check_node() {
  [ -x "$1" ] && "$1" -e "process.exit(Number(process.versions.node.split('.')[0]) >= 22 ? 0 : 1)" >/dev/null 2>&1
}
find_node() {
  local candidate
  for candidate in "$(command -v node || true)" "$runtime/node" /opt/homebrew/bin/node /usr/local/bin/node \
    /opt/homebrew/opt/node@{26,24,22}/bin/node /usr/local/opt/node@{26,24,22}/bin/node; do
    if check_node "$candidate"; then node_exe="$candidate"; return 0; fi
  done
  return 1
}
install_node() (
  set -eu
  # Install just the executable from the checked official archive for this Mac.
  case "$(uname -m)" in
    arm64) arch=arm64; digest=a729e07b7a04780eaf657544ab0a6d6c25a64a06f835cbc4caf50d9fe4126e14 ;;
    x86_64) arch=x64; digest=584e8ea7a28ae61bd74d550c23883026b6febf7c0def35588a0ff62128875272 ;;
    *) echo 'Unsupported Mac architecture. Install Node.js 22 or later.' >&2; exit 1 ;;
  esac
  umask 077
  mkdir -p "$runtime"
  temp=$(mktemp -d "$runtime/.install.XXXXXXXX")
  trap 'rm -rf -- "$temp"' EXIT
  name="node-v24.24.0-darwin-$arch"
  echo 'Installing Node.js for this user from nodejs.org...'
  /usr/bin/curl -q --proto '=https' --proto-redir '=https' --fail --silent --show-error --location \
    --retry 1 --connect-timeout 15 --max-time 180 --output "$temp/node.tar.gz" "https://nodejs.org/dist/v24.24.0/$name.tar.gz"
  hash=$(/usr/bin/shasum -a 256 < "$temp/node.tar.gz")
  if [ "${hash%% *}" != "$digest" ]; then echo 'Node.js checksum mismatch. Installation stopped.' >&2; exit 1; fi
  /usr/bin/tar -xzf "$temp/node.tar.gz" -C "$temp" "$name/bin/node"
  check_node "$temp/$name/bin/node" || { echo 'The downloaded runtime could not start.' >&2; exit 1; }
  mv -f "$temp/$name/bin/node" "$runtime/node"
)

if ! find_node; then
  if [ -n "$quiet" ]; then echo 'Node.js 22 or newer is required in CI. No software installed.' >&2; exit 1; fi
  install_node
  node_exe="$runtime/node"
  check_node "$node_exe" || { echo 'Node.js verification failed.' >&2; exit 1; }
fi
case "$action" in
  setup) "$node_exe" app.cjs test; exec "$node_exe" app.cjs build ;;
  test) exec "$node_exe" app.cjs test ;;
esac
if [ -n "$quiet" ]; then
  if [ "$action" = refresh ]; then set -- --offline; fi
elif [ "$#" -eq 0 ]; then
  set -- --open
fi
exec "$node_exe" app.cjs "$action" "$@"
