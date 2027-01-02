# Walkthrough Video · V4 guide

Use [Studio](studio.md) for a reconstruction or [Mobile capture](mobile.md) for a live recording.

## First run

The agent runs the adjacent `bin/walkthrough` or `bin/walkthrough.cmd`. Examples below use `walkthrough` as shorthand for its absolute path. Relative output paths resolve from the caller's working directory.

The released Skill verifies a GitHub Release CLI against its pinned SHA-512 digest. Starting in V4.1 the archive bundles the four runtime packages. Installing that engine uses npm offline. The ZIP includes the archive. Downloading the Skill, preparing a missing Node runtime or browser, and registering with agents may still need network access. A development checkout needs its matching build or preview ZIP. To build from a trusted source checkout, use Node 22.20+ and npm, then run `npm ci --ignore-scripts`, `npm run build` and `npm run link:skill`. The last step packs the local CLI, puts it in the user cache and runs the skills installer against the small local skill directory. To populate the cache without installing any agent, use `npm run link:skill -- --cache-only`. A linked checkout can also run its built CLI directly. Do not substitute an unverified package from a registry.

The ZIP and source installers stage the pinned `skills` registration tool in a temporary directory with dependency integrity checks and installation scripts disabled. The source build can prepare this tool in parallel with the CLI. Registration starts only after both are ready. A failed registration leaves the verified engine available. To try the ZIP without registering it, run `sh walkthrough demo --mode standard` or `.\walkthrough.cmd demo --mode standard` from the extracted directory.

A separately installed shell can use a trusted, absolute `WV_CLI_TARBALL` path once to populate the same cache. `WV_HOME` overrides the cache directory. A missing Node runtime triggers an official Node 24.12.0 download with SHA-256 verification. The portable Node runtime includes npm. The extracted Skill ZIP supports `sh install.command` on macOS and Linux and `walkthrough.cmd --install-skill` on Windows. Nothing changes shell startup files or system PATH.

## Start with a public URL

```sh
walkthrough "https://example.org/product"
```

Replace the example with a public URL you can demonstrate or a loopback preview that is already running. In a built checkout use `./walkthrough`. The command accepts `auto --url URL` and `--url URL` as aliases. With no task, it inspects visible headings, links, controls and example items, rehearses a read-only flow and verifies it again during recording. It uses standard mode and click and typing sounds. No account, API key or source checkout of the target product is needed.

Output defaults to `demo-out`. Use a fresh `--out DIR` for each take. Add `--plan-only` to observe the page without interaction or rendering. Check `url-plan.json` for the product summary, proposed action, skipped alternatives and recorded evidence. Check `job.json` and `render-report.json` for export status and warnings.

The isolated browser uses direct GET and HEAD requests with no session credentials. Same-site navigation is guarded. Sites requiring POST for reads, proxies, login or CAPTCHA may stop before recording. A scroll is a content tour. Never claim it proves a workflow. When the goal is a specific, authorized operation in a test app, use the task workflow below.

## Give the agent one outcome

Name the product and what the viewer should see. Follow [Direct a product film](director.md) for multi-step interactions, shortcuts, drag gestures, clipboard feedback or synchronized screens. The agent observes the current interface and authors a temporary data-only plan. Public sites allow anonymous read-only requests and reversible local interactions.

Cross-screen recording requires an authorized local test service and running receivers. Web viewports, iOS simulators and Android emulators are reported separately. Check `direction.json` for action evidence, `job.json` for completion and `render-report.json` for decoded results. Check the actual state before repeating an uncertain action. The combined layout is sealed.

## Capture

```sh
walkthrough doctor
walkthrough demo --mode standard --sfx --aspect 16:9,9:16 --out out/lumo
walkthrough auto --url http://localhost:3000 --task "Create a task, then search for it" --sfx --out out/product
```

The first command checks the environment. Standard uses headless Chromium and exports 1080p30 by default. Native targets 1080p60 in a dedicated window on a supported Mac or Windows desktop with the matching helper, graphics support, screen access and an awake display. macOS requires version 15 or later. Native support depends on your installed helper and desktop session. The GitHub release includes helper source only. Use `auto` for projects to allow a fallback before the first action, or `native` to require window capture.

Run approved tests in a disposable browser state. Put extra mask selectors and sensitive names in a local privacy file, for example `{"selectors":["#account"],"usernames":["Demo User"]}`. Pass `--privacy-rules FILE`. Inspect the masked result before sharing.

## Language and timing

Pass `--locale` with one of `en`, `zh-CN`, `ja` or `de`. With no explicit selection the automatic planner uses the task or host environment. Quoted input and product UI keep their original text. A translated caption track (`--lang en,de --translations FILE`) reuses existing pixels. For a localized task name, start a fresh capture in a disposable demo for each locale.

Automatic standard capture can move settled reading time to editable holds. Explicit waits, native and live mobile capture retain their original clock. For time-dependent pages, use `--no-trim` at capture time or a reviewed storyboard with explicit waits. Use `--jobs 1` to serialize exports. With `--jobs 2`, the next HD export can overlap verification. 4K, software encoding, animation, voice, frame dumps and low disk space can force serial export.

## Export and edit

For a vertical cut, include 9:16 in the initial capture to reserve enough source pixels. Automatic WebM output can be converted to MP4 if a trusted local FFmpeg is already present. Set `WV_NO_TRANSCODE=1` to disable this step.

- Use `--format mp4 --codec h264` to require H.264 and, for sound, AAC. Automatic delivery can use WebM and Opus if the browser lacks these codecs. `--codec vp9 --format webm` requests WebM. Check the report for the actual format.
- Use `--aspect 16:9,1:1,9:16` and `--template gradient-launch`. Other templates are keynote-minimal, dark-devtool, editorial-warm, material-light and social-vertical.
- Pass `--frames`, `--gif` or `--webp` for review frames and animations. Check `--max-size 5MB` with your chosen animation.
- `--sfx` uses the included mouse and Topre recordings. `--no-sfx` mutes them. `--audio-file FILE` accepts a local 48 kHz mono 16-bit PCM WAV you have permission to use. `--voice` needs local macOS or Windows voices. `--credit` adds an optional closing acknowledgement.
- In the standalone HTML file, pause, step through frames, switch to full resolution, select a shot and edit the caption, framing or hold. Trial edits mute the audio. Save changes as JSON and run the following command to regenerate sound and export a new cut.

```sh
walkthrough edit out/lumo/timeline.edit.json --changes walkthrough-changes.json --sfx --out out/revised
```

## Recovery

| Symptom | Next step |
| --- | --- |
| Missing browser | Use a trusted system Chrome or Edge. Alternatively set `WV_BROWSER_PATH` to its executable. The system can cache Chrome for Testing when online. Set `WV_OFFLINE=1` to prevent automatic runtime downloads. |
| Failed native capture | Check helper version, permission, graphics and display. Use standard before any action if the user accepts it. |
| Action failed | Inspect the partial steps and actual application state. Never replay a submission blindly. |
| Insufficient disk | The offline review contains sealed media. Use `--no-preview` to omit it or choose a writable output volume with more space. |
| Frame or codec failure | Check the real output, select a supported codec and retry export with the saved timeline. |
| Edit mismatch | Match captureId and original step IDs. Never force an edit file onto another capture. |
