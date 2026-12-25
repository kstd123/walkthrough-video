#!/bin/sh
# Build only. The caller chooses and authorizes a disposable simulator.
set -eu
src=$(CDPATH= cd -P "$(dirname "$0")" && pwd)
out=${1:?Specify a fresh build directory}
mkdir -p "$out"
app="$out/Lumo.app"
mkdir "$app"
cp "$src/Info.plist" "$app/Info.plist"
sdk=$(xcrun --sdk iphonesimulator --show-sdk-path)
xcrun --sdk iphonesimulator swiftc -sdk "$sdk" -target "$(uname -m)-apple-ios17.0-simulator" \
  -parse-as-library -module-cache-path "$out/modules" "$src/Lumo.swift" -o "$app/Lumo"
codesign --sign - "$app"
echo "$app"
