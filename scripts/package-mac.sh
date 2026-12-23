#!/bin/bash
set -euo pipefail
cd "$(dirname "$0")/.."
dest="${1:-$PWD/out}"
mkdir -p "$dest"
dest=$(cd "$dest" && pwd -P)
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
app="$tmp/walkthrough-video"
mkdir -p "$app/bin"
for item in SKILL.md LICENSE package.json package-lock.json walkthrough install.command agents assets examples native references scripts templates v2; do
  cp -R "$item" "$app/"
done
find "$app" -type f \( -name '.DS_Store' -o -name '*.pyc' \) -delete
swiftc -O -parse-as-library -target arm64-apple-macosx15.0 -module-cache-path "$tmp/modules" native/Capture.swift -o "$app/bin/wv-capture"
if [[ -n "${WV_SIGN_ID:-}" ]]; then
  codesign --force --timestamp --options runtime --sign "$WV_SIGN_ID" "$app/bin/wv-capture"
else
  codesign --force --sign - "$app/bin/wv-capture"
  echo 'Local test build only. Developer ID and notarization were not configured.' >&2
fi
codesign --verify --strict "$app/bin/wv-capture"
(cd "$app" && find . -type f ! -name SHA256SUMS -print0 | xargs -0 shasum -a 256 > SHA256SUMS)
zip="$dest/walkthrough-video-v2-mac-arm64.zip"
ditto -c -k --norsrc --keepParent "$app" "$zip"
if [[ -n "${WV_NOTARY_PROFILE:-}" && -n "${WV_SIGN_ID:-}" ]]; then
  xcrun notarytool submit "$zip" --keychain-profile "$WV_NOTARY_PROFILE" --wait
fi
shasum -a 256 "$zip"
