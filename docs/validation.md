# Verification and distribution

See [V4.1 validation](v4.1-validation.md) for the development benchmarks and test matrix. The measurements in the historical table below describe earlier builds. A published release and a development ZIP have different installation paths.

## What is being timed

The cold-start test begins with a built source checkout and an empty Skill, CLI and npm cache. It packs the local CLI, registers the Skill via `skills@1.12.2` in a temporary home with a space and Chinese characters in its path, then runs the installed launcher offline from another directory. The timed run uses a Chinese Lumo task and includes all launch overhead. Hosted runners already have a browser and Node. Downloading either program and publishing to npm are outside this measurement.

The first verified demo must finish in under 120 seconds. Both orientations must decode with sound, matching source IDs, coverage and target readability. Each render records its own `completedMs`. The test reports `cacheMs` through registration, `installAndTwoMoviesMs` for the full run and `firstMovieMs` for the full run minus the interval from the first requested completion to the end of the internal job timer. This keeps CLI shutdown overhead in the first result even when verification overlaps the next export.

## Historical V2 and V3 observations

| Initial state | Trigger | Required behavior | Observed result and evidence |
| --- | --- | --- | --- |
| V2 timeline | Re-export Gradient Launch at 1080p60 | Same sequence, frame count and timing | Local 1,619-frame sample. V2 composition and encode 36.912 s, verification 8.312 s. The first V3 build measured 10.408 s and 2.195 s respectively. A single paired run, excluding capture. |
| Horizontal-only 2× Mac source | Change aspect to portrait | Warn if key text is below 12 logical pixels | Local review at 11.56 px. Requesting both ratios at capture increased minimum key text to 12.1 px. |
| New dual-aspect take | Export, then independently decode both tracks | All frames, sound, edits and result remain tied to one source | Local native Lumo, 1,076 frames each, 17.93 s, AAC at 48 kHz, zero observed PTS error. |
| Missing or duplicated Mac window | Delay, omit or duplicate the random title | Wait only for an absent target, refuse ambiguous targets | `tests/native-window.ts` reached a delayed target after 8 checks. Both negative cases stopped before recording. |
| Windows test desktop | Animate an 8-bit counter in a small isolated window | Observe both corners and final value, no reversed updates. Then verify a real 60 fps export. | [Windows run](https://github.com/kstd123/walkthrough-video/actions/runs/51593747501/job/159465398027) observed 86 of 88 updates at 704×472 and decoded all 256 output frames. This does not measure continuous 1080p capture. |
| Standalone Skill on Windows | Start in a Unicode directory | Check installed files before capture | Early copy-based fixture lacked its command file. Real installation checks each launcher against source. The fake home used for installation must not replace the OS application data directories for browser startup. Both orientations passed in the Windows run above. |
| Clean Linux runner | No AAC encoder | Preserve audio and return an honest container | [Ubuntu run](https://github.com/kstd123/walkthrough-video/actions/runs/51593747501/job/159465397776) decoded 553 frames per WebM and exercised the MCP capture and reframe tools. |
| Available system converter | Candidate fails independent decoding | Restore the original checked movie and matching stills | `tests/fallback-browser.ts` verified 30 and 60 fps conversion locally, then forced a failed verification and recovered WebM. |
| Existing cache | Damaged CLI while offline | Refuse unverified code, preserve the old pointer | `tests/bootstrap.test.ts` checks a valid entry, a modified entry and a missing engine. |
| Source and preview | Seek repeatedly across styles and dimensions, switch proxy and HD | Reuse only an identical bitmap and camera state | `tests/studio-check.ts` covers 18 combinations, HD pixel equality, edit/undo and export of scoped changes. |
| Fork, stale diff or unsafe operation | Invoke the action | No upload or new comment | `tests/action.test.ts` checks skip conditions and update semantics with a fake client. Real posting is disabled in branch CI. |

The earlier V2 and V3 posters were also compared on the same local capture. Mean luma in the sampled app interior changed from 242.64 to 245.00. Mean absolute luma gradients on a heading changed from 14.27 to 14.74 and on a task label from 9.97 to 9.89. Different font fallbacks and background interpolation can change pixel values. These crops do not establish a perceptual quality gain.

## Reproduce

```sh
npm ci --ignore-scripts
npm run build
npm run check
npm test
node tests/platform.mjs
node tests/install.mjs
npm run test:media
node tests/fallback-browser.ts
npm run test:guards
node tests/mcp-live.mjs
```

For a supported awake desktop build the [matching helper](../packages/NATIVE.md), then run `node tests/native-live.ts --export`. On a Mac also run `node tests/native-window.ts`. A real helper is mandatory for these commands. A hosted runner's nominal 60 fps output is not a measure of every display update.

## Local V4.1 builds

Use Node 22.20+ with npm and run these commands from the checkout root. The ZIP builder also needs the `zip` command.

```sh
npm ci --ignore-scripts
npm run build
npm run --silent pack:cli -- out/engine
npm run pack:release
```

The CLI packer creates the destination, checks the reviewed runtime files against their pinned versions and digests, and returns npm JSON including the SHA-512 `integrity` value. It bundles the four runtime packages in a temporary tree, excluding local browsers and nested workspaces. A plain workspace pack omits the offline dependencies.

The release command checks the committed integrity pin and writes to `out/release`. For a `-dev.N` version with an empty integrity field, use `npm run pack:preview` instead of the release command. The preview builder pins only the Skill inside `out/v4-dynamic/walkthrough-video-skill-<version>.zip`. Unpack a fresh copy and run these commands from its root to test cold and warm launches.

```sh
WV_OFFLINE=1 WV_HOME="$PWD/test-cache" sh walkthrough --version
WV_OFFLINE=1 WV_HOME="$PWD/test-cache" sh walkthrough --version
```

On Windows use the same environment variables and `.\walkthrough.cmd --version`. The first launch checks the bundled archive, installs with npm offline and records the installed file digest. The second launch checks the installed files. `node --test tests/bootstrap.test.ts` checks corrupt inputs, stale locks and recovery with a small offline npm fixture. `npm run link:skill -- --cache-only` prepares the local engine from a built checkout without changing any Agent's Skill. Registering with an Agent may require npm network access.

## Release boundary

For a standard GitHub release, start with a clean tree, the committed lockfile and a matching stable version across packages, plugins and launcher. Run the first three build commands above using the same Node and npm versions as the release host. Pin the returned SHA-512 `integrity` in `skill/bin/bootstrap.mjs`. Run `npm run pack:release` to check that pin and stage the ZIP, its identical standalone CLI archive and `SHA256SUMS` under `out/release`. Packaging leaves publication to the maintainer. The [Homebrew draft](../Formula/walkthrough-video.rb) builds the matching source tag.

Use the [historical gallery index](gallery.json) to reconcile the V2 originals with future hosting. The previous Python implementation is preserved at [1e565c2](https://github.com/kstd123/walkthrough-video/tree/1e565c27be651e4025292e84cbdf64097796050e).

Before publishing, verify the candidate commit against the full CI matrix. Check the ZIP installer with a fresh account, rerun offline, and verify the SHA-256 manifest. After publication, test the public Skill and the downloaded CLI with empty caches.

For separate native distribution, review desktop recordings and signing receipts. The optional [manual Mac workflow](../.github/workflows/native-package.yml) requires a trusted, dedicated `wv-signing` runner with an existing keychain profile, Chrome and the macOS SDK. Configure protected environment approval for `native-signing` and its identity and profile secrets. It requires the exact reviewed main SHA. It never publishes to npm.

For a separate npm release, obtain approval and publish the signed native packages before the staged CLI with npm provenance and verify the published CLI tarball integrity. Set the matching version and SRI in the standalone launcher, then repeat the cold and offline checks. Keep public distribution, external PR comments, gallery deployment and repository settings as separate release actions.
