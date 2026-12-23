#!/bin/bash
# Double-click in Finder, or run from an unzipped release.
set -euo pipefail
umask 077
src="$(cd "$(dirname "$0")" && pwd -P)"
base="${WV_SKILLS_DIR:-${CODEX_HOME:-$HOME/.codex}/skills}"
name=walkthrough-video
mkdir -p "$base"
base=$(cd "$base" && pwd -P)
dest="$base/$name"
if [[ "$src" == "$dest" ]]; then exec "$src/walkthrough" setup; fi
if [[ -d "$dest" && ! -L "$dest" && -f "$src/SHA256SUMS" && -f "$dest/SHA256SUMS" ]] &&
   cmp -s "$src/SHA256SUMS" "$dest/SHA256SUMS" &&
   (cd "$dest" && shasum -a 256 --status -c SHA256SUMS); then
  echo "Resuming setup in the verified existing installation."
  exec "$dest/walkthrough" setup
fi
if [[ -e "$dest" || -L "$dest" ]]; then
  echo "Existing skill found at $dest. Files were left untouched. Run its walkthrough setup to repair dependencies or choose another WV_SKILLS_DIR." >&2
  exit 1
fi
staging=$(mktemp -d "$base/.install-walkthrough.XXXXXX")
trap 'rm -rf "$staging"' EXIT
for part in SKILL.md LICENSE package.json package-lock.json walkthrough install.command agents assets examples native references scripts templates v2; do
  cp -R "$src/$part" "$staging/"
done
if [[ -x "$src/bin/wv-capture" ]]; then
  mkdir -p "$staging/bin"
  cp "$src/bin/wv-capture" "$staging/bin/"
  codesign --verify "$staging/bin/wv-capture"
fi
if [[ -f "$src/SHA256SUMS" ]]; then
  cp "$src/SHA256SUMS" "$staging/"
  (cd "$staging" && shasum -a 256 --status -c SHA256SUMS)
fi
chmod +x "$staging/walkthrough" "$staging/scripts/cli.mjs"
# Keep a visible installation if setup is interrupted, so the next request can resume.
mv "$staging" "$dest"
trap - EXIT
"$dest/walkthrough" setup
echo "Installed $dest"
echo 'In a new Codex session, ask $walkthrough-video to record your local product demo.'
