#!/bin/bash
set -eu
PATH="/opt/homebrew/bin:/usr/local/bin:$PATH"
export PATH
src=$(cd -- "$(dirname -- "$0")" && pwd -P)
dest="$HOME/Documents/Crys-Project"
mkdir -p "$dest"
dest=$(cd -- "$dest" && pwd -P)
if [ "$src" != "$dest" ]; then
  cd "$src"
  files=(.gitattributes .gitignore .github/workflows/test.yml Setup.cmd Portable-Node.cmd Run.cmd Refresh.cmd Find-Jobs.cmd Install-Mac.command Run.command Refresh.command mac-test.cjs windows-test.cjs README.md app.cjs workbook.cjs test.cjs search.cjs smoke.cjs key.cjs linkedin.cjs linkedin-test.cjs status.cjs status-test.cjs tracker.cjs tracker-test.cjs data/listings.json example/Tech_Job_Shortlist.xlsx inbox/.gitkeep)
  # Only replace release files whose bytes match the original distribution.
  original_file() {
    local hash
    [ -f "$dest/$1" ] && [ ! -L "$dest/$1" ] || return 1
    hash=$(shasum -a 256 < "$dest/$1")
    case "$1:${hash%% *}" in
      Setup.cmd:cf0f68c28555a6da1e4f922af77196e5fb70e7c98a44d2f1a7dbb959ee84fd76|\
      .github/workflows/test.yml:7e8461a0bd5e02e8c7b3f2a84d7cfb13426f66cdaac271860e1cc3ed932408ad|\
      Install-Mac.command:6bcf4b5283ea5626f5624fa0036f28176c050b413135c579cf47552a9f77350f|\
      README.md:57b03625677ddc212f6887000e652ebe57eb3db067f4cc8d4370539f65dbebde|\
      README.md:d039690a8c27952f9557e47edd491735075f29a5180772d059ed7293c237dfbf|\
      Install-Mac.command:16fd7924c3a3e041ec40e71eab45213a8476c42b5b25ea52c5d7601961bbe34f|\
      Refresh.cmd:41ddc95117010e8df8fb4a4deb2f826e7f528397cd2b30399e5a2caf74b4fbfd|\
      smoke.cjs:7ad001b8868eb3b5822311ed57484de60fc51302085d31db9db77cb9f3d2984d|\
      app.cjs:86d4bc00733c792e78a935c163e911093f0f0f252f608b3d5a90a00803d74563|\
      search.cjs:35130c917ec9bfdb6e5c76b9f18c2e4c4d8ee29b3dff2db369677a48a71c9e14) return 0 ;;
      *) return 1 ;;
    esac
  }
  for item in "${files[@]}"; do
    if [ ! -f "$item" ]; then echo "Missing $item. Extract the complete ZIP."; exit 1; fi
    if [ -e "$dest/$item" ] && ! cmp -s "$item" "$dest/$item" && ! original_file "$item"; then
      echo "Different file already exists at $dest/$item. No files replaced."
      exit 1
    fi
  done
  for item in "${files[@]}"; do
    mkdir -p "$dest/$(dirname "$item")"
    if [ ! -e "$dest/$item" ]; then cp -n "$item" "$dest/$item"
    elif ! cmp -s "$item" "$dest/$item" && original_file "$item"; then cp "$item" "$dest/$item"
    fi
  done
fi
cd "$dest"
echo "Project folder: $dest"
if [ ! -e .git ] && command -v git >/dev/null 2>&1 && git --version >/dev/null 2>&1; then
  git init -q -b main || echo "Git initialisation was skipped. Your files are ready."
fi
if [ "${1:-}" = "--ci" ]; then
  /bin/bash ./Run.command setup --ci
else
  /bin/bash ./Run.command setup
  open "$dest"
fi
