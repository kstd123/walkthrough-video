# Walkthrough Video architecture

A recording produces one sealed capture. An edit can change its timing and framing as many times as needed without repeating a click. This page covers the recording path introduced in V3. [Studio](../skill/references/studio.md) explains V4 source reconstruction. [V4.1 development checks](v4.1-validation.md) cover the new installer, evidence, pacing and verification paths. The [V2 release tree](https://github.com/kstd123/walkthrough-video/tree/59c6c065c8ea80f52a659c5046027d655c3bdef4) remains available for older projects.

## Ownership and recovery

| Owner | Authoritative state | Who reads it and what can recover |
| --- | --- | --- |
| Skill launcher | Verified Node and CLI archives, per-platform engine cache and an atomically replaced current.json | Readers check the installed CLI and its bundled dependency files. One installer holds the lock. Interrupted installs leave the previous pointer intact. |
| CLI | Exclusive job lock and job.json in the output folder | The CLI persists progress and failure. An abandoned PID allows a fresh job. Never resume a submit from a log. |
| Recording context | Observed DOM events, monotonic source times and per-frame privacy samples | Only the capture step can seal a completed timeline and its numbered images. A failed or interrupted recording stays incomplete. |
| Editor | timeline.edit.json, captureId and step IDs | Edit instructions must match this recording. Editing old footage reuses its original pixels. Changed actions require a new, explicit recording. |
| Planner | One Plan per language, aspect and template | The offline player and the encoder call the same drawFrame for every frame. Rebuild the plan after changing a caption or hold. |
| Media gateway | A per-export token, file allowlist and a private temporary output | A fresh browser context can read only the specified assets. All frames must decode before committing the movie. Export retries consume the sealed capture. |
| Report | render-report.json, verified track metadata and review flags | Open the local preview or re-export. A warning about coverage or motion still needs visual review. |

```mermaid
stateDiagram-v2
  [*] --> Launcher
  Launcher --> Ready: trusted built checkout or verified cache
  Launcher --> Install: cache absent or damaged
  Install --> Waiting: writer holds lock
  Waiting --> Install: writer exits or stale lock recovered
  Waiting --> Stopped: timeout
  Install --> Ready: verified package activated
  Install --> Stopped: unavailable offline, bad digest or cancelled
  Ready --> Preflight: acquire output lock
  Ready --> Stopped: duplicate job
  Preflight --> Review: plan only or unclear intent
  Preflight --> Native: helper, permission and display ready
  Preflight --> Standard: standard or auto without native
  Preflight --> Stopped: explicit native unavailable or invalid input
  Native --> Standard: auto setup failed before first action
  Native --> Recording: unique window calibrated
  Standard --> Recording: CDP ready
  Recording --> Incomplete: timeout, uncertain result, cancellation or privacy failure
  Incomplete --> Review: inspect actual app state
  Recording --> Sealed: steps checked and masks applied
  Preflight --> Sealed: edit with matching capture ID
  Sealed --> Plan
  Plan --> Review: preview only
  Plan --> Encode
  Encode --> Encode: hardware failure, retry in software once
  Encode --> Verify: sealed temporary movie
  Verify --> Candidate: automatic WebM and trusted local transcoder
  Candidate --> Deliver: MP4 independently verified
  Candidate --> Deliver: conversion or decode failed, keep verified WebM
  Verify --> Deliver: checked stream
  Encode --> Stopped: unrecoverable error or cancellation
  Verify --> Stopped: bad timing, count or audio
  Stopped --> Preflight: explicit retry after inspection
  Deliver --> Review: readability or motion warning
  Deliver --> [*]
  Review --> Plan: change framing on sealed footage
```

## Engine preparation

V4.1 builds the engine in an isolated directory after checking the four reviewed packages. The Skill pins the SHA-512 digest of the resulting tarball. A ZIP includes the tarball, and a standalone release Skill retrieves the matching GitHub Release asset on a cache miss. Agent registration and missing host tools may still require network access.

The installer takes a per-version and per-platform lock and rechecks the cache before extracting anything. npm installs the verified archive offline with lifecycle scripts disabled. The installer verifies the CLI version and bundled package versions and records a digest over the installed files before swapping `current.json`. A failed install discards its staging directory. A damaged cache needs a matching archive for recovery. A development checkout can run its own built CLI directly. See [build and release checks](validation.md#local-v41-builds).

## Browser and media boundary

The capture runs in a fresh Chromium profile. A new renderer context in the same browser blocks service workers and requests outside its temporary loopback origin. The server checks host, token, method, byte range and allowed file names. It does not serve a project directory. Raw frames, credentials and the original page never belong in the offline review file. A preview still contains all its masked assets. Keep it private and review the visible pixels before sharing.

Standard capture uses CDP and high-density stills. Native capture uses a single calibrated window. See [native build and limits](../packages/NATIVE.md). Specify all intended aspects up front. Portrait requests reserve 25% extra pixel density when possible. The planner limits zoom by source pixels and visible target bounds. A horizontal-only source may fail the 12 logical pixel reading target when reframed for a phone. A 60 Hz export cannot restore samples missing from capture.

The compositor uses Canvas 2D, Inter and system fallback fonts. CJK fonts may differ across hosts. Encoders receive rational timestamps and apply backpressure. MP4 prefers H.264 with AAC when needed. Automatic mode keeps an audible VP9 or AV1 WebM with Opus if the MP4 pair is absent. When available, a trusted local FFmpeg may convert a verified WebM. Set `WV_NO_TRANSCODE=1` to use WebCodecs exclusively. No transcoder is installed or shipped by the CLI. Explicit codec and container choices are respected.

The validator decodes every frame and checks the independent presentation clock, audio continuity and dimensions. It reads pixels for requested images, result checks and motion measurements. MP4 allows a 200 µs timing error. Millisecond WebM timestamps allow 501 µs. Thumbnails and animations come from the decoded result. Review files embed source data, so their size scales with the recording.

## MCP over stdio

Use an absolute Node executable and a built CLI, with the following entry in an MCP client's configuration. Adapt the paths to your checkout.

```json
{
  "mcpServers": {
    "walkthrough-video": {
      "command": "/absolute/path/to/node",
      "args": ["/absolute/path/to/walkthrough-video/packages/cli/dist/cli.mjs", "mcp"],
      "env": { "WV_MCP_OUTPUT": "/absolute/path/to/local-demo-output" }
    }
  }
}
```

Try `walkthrough_demo` with an aspect and `walkthrough_reframe` with the returned capture ID and a new aspect. Session IDs cannot select other files. Only the host may enable `walkthrough_record` with `WV_MCP_ORIGIN=http://127.0.0.1:3000` for a trusted disposable test app. The tool can change test data. Standard input and output carry JSON-RPC. Logs use stderr. Cancellation stops the active job. Reconnect only after reviewing any action already taken.

## Packaging and integration

See [verification, failure recovery and release gates](validation.md) for measurements and commands.

- [Install and edit](../skill/references/guide.md) and [中文指南](../skill/references/guide.zh-CN.md).
- [Build native archives and check signing receipts](../packages/NATIVE.md).
- [Optional PR artifact and comment](../action/README.md) and [offline container](../docker/README.md).
- The npm lock and bundled notices cover the CLI's packages, including MPL-2.0 code and OFL fonts. Operating systems, browsers, container packages and optional external tools retain their own terms. The release tests use mock signing receipts and a local MCP client. No certificate or comment token is required.
