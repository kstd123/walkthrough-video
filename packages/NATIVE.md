# Native window capture

Use `walkthrough doctor` to check the actual helper, browser, permissions and display. Use `walkthrough demo --mode native` to require a real window recording. The default `auto` mode can fall back to standard capture before the first action. Once an action starts, a failed recording stops without replaying the workflow.

| Host | Optional package under `@walkthrough-video/` | Runtime requirements |
| --- | --- | --- |
| macOS arm64 | `capture-darwin-arm64` | macOS 15+, Metal, active display and Screen Recording consent |
| macOS x64 | `capture-darwin-x64` | Same requirements on Intel |
| Windows x64 | `capture-win32-x64` | Windows 10 version 2004+ or Windows 11, D3D11 hardware, Windows Graphics Capture and an interactive desktop |
| Linux and other architectures | None | Use standard capture with a supported Chromium browser |

On macOS run `walkthrough authorize` to request permission explicitly. On Windows the OS must support [window capture](https://learn.microsoft.com/en-us/windows/win32/api/windows.graphics.capture.interop/nf-windows-graphics-capture-interop-igraphicscaptureiteminterop-createforwindow) and [cursor suppression](https://learn.microsoft.com/en-us/uwp/api/windows.graphics.capture.graphicscapturesession.iscursorcaptureenabled). A successful status probe alone does not prove that a desktop session can deliver frames.

## What stays private

The CLI creates an isolated browser window. A random title and a temporary calibration pattern identify the window and its viewport before recording. Both helpers capture that window only, hide the system cursor and exclude system audio. Keep the window visible, with stable dimensions and display scaling.

- [ScreenCaptureKit](https://developer.apple.com/documentation/screencapturekit) feeds a ProRes 4444 master. AVFoundation decodes it against its original presentation timestamps.
- Windows Graphics Capture uses D3D11 textures and a lossless BGRA frame log. Windows Imaging Component extracts distinct frames. The helper records the OS presentation clock, so the display's update rate and the exported frame rate may differ.
- The CLI validates timestamps and frame indices and applies opaque privacy masks before rendering. Treat the entire capture directory as sensitive. The original `master.mov` or `master.wvc`, raw frames in `private/`, and incomplete captures can contain unmasked content. Review the rendered output before sharing.

## Build and test from source

The built CLI runs on Node 20.19+. Source builds and the TypeScript test suite still need Node 22.20+ and a local Chrome or Edge installation. Set `WV_BROWSER_PATH` to use a specific Chromium executable. The source build uses development tools that end users of prebuilt packages do not need.

```sh
npm ci --ignore-scripts --no-audit --no-fund
npm run build
```

Choose the helper for this machine.

- **macOS** with Swift and the macOS 15 SDK or later, run `node packages/capture-darwin-arm64/build.mjs arm64 x64`. Both architectures use the same Swift source. This build always uses an ad-hoc signature.
- **Windows x64** with Visual Studio 2022 Desktop development with C++ and a modern Windows SDK, run `node packages/capture-win32-x64/build.mjs`. The script uses an x64 Developer Command Prompt or detects the tools using vswhere. Without signing configuration this creates an unsigned developer build.

```sh
node --test tests/native.test.ts tests/native-sign.test.ts
node packages/cli/dist/cli.mjs doctor
node tests/native-live.ts
node tests/native-live.ts --lumo
```

The live test uses only a local fixture or the bundled Lumo page and always requests native mode. The fixture verifies viewport colors, increasing on-screen counters and the delay between a click and its visible effect. `--if-available` allows CI to report an explicit skip for an unavailable desktop. A missing or broken helper still fails the test. Use the command without this flag to require live capture.

On macOS, `node tests/native-window.ts` delays the synthetic title, checks the three-second timeout for absent windows and verifies rejection of duplicate titles. It cancels each attempt before the stream starts.

On Windows, read `measuredUpdatesPerSecond` as the number of distinct counter changes per second during motion. The helper requests a short [minimum update interval](https://learn.microsoft.com/en-us/uwp/api/windows.graphics.capture.graphicscapturesession.minupdateinterval) when the SDK and OS support it. `timing.requestedIntervalMs` is 1 on success, 0 when unavailable and −1 if the request failed. `readbackMeanMs` measures GPU-to-CPU transfer and copying. `writeMeanMs` measures submission to the compression queue, including any wait for a slot. `overBudget` counts iterations taking more than 16.67 ms across both operations. These counters exclude waiting for the compositor to produce a frame.

In a checkout, the CLI prefers the matching local build. An installed CLI resolves its matching package and version. `WV_NATIVE_HELPER` overrides both with an absolute executable path. Use this only for a trusted local helper. The packaging test removes this override.

## Test the tarballs without publishing

```sh
node scripts/pack-native.mjs --out out/release --dry-run
node scripts/pack-native.mjs --out out/release
```

The CLI package lists the three helpers as exact-version `optionalDependencies`. The pack script stages those same pins, then packs only the helpers built for the host OS. Linux tests the CLI on its own. The installation probe runs offline in a fresh directory with the local tarballs and the npm cache populated by `npm ci`. It verifies the installed helper hash, checks `doctor` and requires a usable WebCodecs browser. It does not request screen access.

GitHub Actions builds the three helpers on `darwin-arm64`, `darwin-x64` and `win32-x64`. Pull requests upload the packed tarballs as workflow artifacts. A `v*` tag also attaches those tarballs to the matching GitHub Release. npm publication is a separate workflow gated on `NPM_TOKEN`; it publishes the helper packages first, then `walkthrough-video`.

A dry run retains no packages. The second command saves tarballs and a per-host JSON report with SHA-256 hashes. Use a fresh output directory for each build. A different archive with the same name is never overwritten. These commands do not publish, create tags or modify the source manifests.

## Prepare a signed release

Keep credentials off pull request runners. Use an explicitly authorized macOS host with a Developer ID Application certificate in its keychain and a preconfigured notarytool keychain profile. Set `WV_SIGN_ID` to that identity and `WV_NOTARY_PROFILE` to the profile name. Both are mandatory for the following manual command.

```sh
node scripts/sign-native.mjs --out out/signed
node scripts/pack-native.mjs --out out/signed --require-notarized
```

The first command rebuilds both architectures, signs copies with hardened runtime and a secure timestamp, verifies Developer ID, and submits each zipped helper to Apple. It stages `out/signed/notarized/` only after Apple accepts both. A rejection, timeout or missing credential fails the command. Inspect the submission in Apple's notary service before retrying an interrupted submission. The report in `notary.json` contains submission IDs and hashes, with no credentials.

The second command checks each signed binary against its local acceptance receipt and verifies the signature. Keep these receipts with the build and verify the Apple submission IDs before distribution. Apple [does not support stapling to standalone binaries](https://developer.apple.com/documentation/security/customizing-the-notarization-workflow). Gatekeeper may need network access on first launch.

On Windows, set `WV_SIGN_THUMBPRINT` to the certificate thumbprint and `WV_SIGN_TIMESTAMP` to an HTTPS timestamp service URL before the Windows build. The script uses SignTool with SHA-256 and verifies the resulting Authenticode signature. Check the packaging report for a valid signature. Unsigned or ad-hoc builds are for testing only.

Distribution requires a separate approval. Confirm all platform results and matching versions, then distribute the helper packages before the CLI so npm can resolve its optional dependencies. The release manifests request public access and provenance. Configure the repository secret `NPM_TOKEN` before running the publish workflow.
