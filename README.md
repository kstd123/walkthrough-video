<div align="center">
<a name="readme-top"></a>

# <img src="https://raw.githubusercontent.com/kstd123/walkthrough-video/919d3dded992a58a0702e61a89eedc636170c989/showcase/v2/mark.svg" alt="" width="34" align="absmiddle"> walkthrough-video

**One sentence. A cinematic product walkthrough.**<br>
Automated actions, smart camera moves, precise captions, and lifelike sound effects.<br>
From web to mobile, let AI run the demo and the camera tell the story.

[![Stable version V4.1.0 · WebCodecs](https://img.shields.io/badge/V4.1.0-WebCodecs-6554EF)](#install)
[![WebCodecs CI](https://github.com/kstd123/walkthrough-video/actions/workflows/webcodecs.yml/badge.svg?branch=main)](https://github.com/kstd123/walkthrough-video/actions/workflows/webcodecs.yml)
[![MIT](https://img.shields.io/badge/license-MIT-23976A)](LICENSE)

**[Live Gallery](https://kstd123.github.io/walkthrough-video/)**　·　[Demos](#showcase)　·　[Install](#install)　·　[Docs](#docs)<br>
<sub>**English** · [简体中文](README.zh-CN.md) · [日本語](README.ja.md) · [Deutsch](README.de.md)</sub>

<a href="examples/source-tutorial/README.md#en">
  <picture>
    <source media="(prefers-reduced-motion: reduce)" srcset="docs/previews/en-still.webp">
    <img width="100%" src="docs/previews/en.webp" alt="Lumo creates and finds a task on the web. The iOS and Android tutorials show how to filter the inbox.">
  </picture>
</a>

**V4.1 · Web recording (1080p60) and device-free iOS/Android source tutorials (4K60)**<br>
**[▶ Open live gallery with sound](https://kstd123.github.io/walkthrough-video/)**　·　**[▶ 4K60 iOS Studio sample (v4.1.0)](https://github.com/kstd123/walkthrough-video/releases/download/v4.1.0/studio-ios-lumo-4k60-en.mp4)**　·　[Make all four locally](examples/source-tutorial/README.md#en)

</div>

<a name="showcase"></a>

## Development preview

This branch adds [verified production and multilingual narration](skill/references/production.md), [pull request workflows](action/README.md) and a [100-point testing protocol](docs/benchmark.md). Use a local build to test these changes. The current npm release and public site do not include this preview.

```sh
npm ci --ignore-scripts
npm run build
node packages/cli/dist/cli.mjs produce https://heroicons.com/ --locale en --lang en,zh-CN,ja,de --voice --out out/tour
```

Use installed macOS or Windows speech packs for narration. Omit `--voice` for captions alone. See the production guide for a local neural speech server. Inspect the movie, its WebVTT and production.json before sharing.

## Lumo walkthroughs

The web demo follows one recording in landscape and portrait. The mobile scenes use the same Filter action in [Swift](examples/mobile/ios/Lumo.swift) and [Java](examples/mobile/android/LumoActivity.java).

**Full exports** · Web 1080p60 from a variable-rate capture · Mobile 4K60 from source · The preview above is a silent 10 fps WebP — open the [Live Gallery](https://kstd123.github.io/walkthrough-video/) or click any video below for full 60 fps playback with click and Topre typing sounds.

### Featured web app walkthroughs (1080p60 with sound)

<table>
  <tr>
    <td align="center" valign="top" width="33%">
      <a href="https://raw.githubusercontent.com/kstd123/walkthrough-video/919d3dded992a58a0702e61a89eedc636170c989/showcase/saas/02-grafana-play.mp4"><img src="https://raw.githubusercontent.com/kstd123/walkthrough-video/919d3dded992a58a0702e61a89eedc636170c989/showcase/saas/previews/02-grafana-play.webp" alt="Grafana Play"><br><b>▶ Grafana Play</b></a><br>
      <sub>Dark dashboard · 0:19</sub>
    </td>
    <td align="center" valign="top" width="33%">
      <a href="https://raw.githubusercontent.com/kstd123/walkthrough-video/919d3dded992a58a0702e61a89eedc636170c989/showcase/saas/04-excalidraw-whiteboard.mp4"><img src="https://raw.githubusercontent.com/kstd123/walkthrough-video/919d3dded992a58a0702e61a89eedc636170c989/showcase/saas/previews/04-excalidraw-whiteboard.webp" alt="Excalidraw"><br><b>▶ Excalidraw</b></a><br>
      <sub>Whiteboard + typing · 0:28</sub>
    </td>
    <td align="center" valign="top" width="33%">
      <a href="https://raw.githubusercontent.com/kstd123/walkthrough-video/919d3dded992a58a0702e61a89eedc636170c989/showcase/saas/03-hoppscotch-api.mp4"><img src="https://raw.githubusercontent.com/kstd123/walkthrough-video/919d3dded992a58a0702e61a89eedc636170c989/showcase/saas/previews/03-hoppscotch-api.webp" alt="Hoppscotch"><br><b>▶ Hoppscotch</b></a><br>
      <sub>API request + JSON · 0:18</sub>
    </td>
  </tr>
</table>

<details>
<summary><b>Video archive · V2 · Lumo and six web apps</b></summary>

[![A task is created and found in Lumo. The landscape and portrait edits follow the same clicks side by side.](https://raw.githubusercontent.com/kstd123/walkthrough-video/1a6c365b917eb48251082a3a2156282a893cb543/lumo/en/lumo.webp)](https://raw.githubusercontent.com/kstd123/walkthrough-video/1a6c365b917eb48251082a3a2156282a893cb543/lumo/en/lumo-16x9.mp4)

**[▶ Landscape 16:9](https://raw.githubusercontent.com/kstd123/walkthrough-video/1a6c365b917eb48251082a3a2156282a893cb543/lumo/en/lumo-16x9.mp4)**　·　**[▶ Portrait 9:16](https://raw.githubusercontent.com/kstd123/walkthrough-video/1a6c365b917eb48251082a3a2156282a893cb543/lumo/en/lumo-9x16.mp4)**<br>
<sub>V2 · Lumo Tasks · One take · 18 s · 1080p60 with sound</sub>

Six real web apps recorded in V2 native mode at 1080p60. Select a preview to watch the full video with sound.

<table>
  <tr>
    <td align="center" valign="top" width="50%">
      <a href="https://raw.githubusercontent.com/kstd123/walkthrough-video/919d3dded992a58a0702e61a89eedc636170c989/showcase/saas/02-grafana-play.mp4"><img src="https://raw.githubusercontent.com/kstd123/walkthrough-video/919d3dded992a58a0702e61a89eedc636170c989/showcase/saas/previews/02-grafana-play.webp" alt="Change the time range"><br><b>▶ Grafana Play</b></a><br>
      <sub>Change the time range · 0:19</sub>
    </td>
    <td align="center" valign="top" width="50%">
      <a href="https://raw.githubusercontent.com/kstd123/walkthrough-video/919d3dded992a58a0702e61a89eedc636170c989/showcase/saas/04-excalidraw-whiteboard.mp4"><img src="https://raw.githubusercontent.com/kstd123/walkthrough-video/919d3dded992a58a0702e61a89eedc636170c989/showcase/saas/previews/04-excalidraw-whiteboard.webp" alt="Connect nodes"><br><b>▶ Excalidraw</b></a><br>
      <sub>Connect nodes · 0:28</sub>
    </td>
  </tr>
  <tr>
    <td align="center" valign="top" width="50%">
      <a href="https://raw.githubusercontent.com/kstd123/walkthrough-video/919d3dded992a58a0702e61a89eedc636170c989/showcase/saas/03-hoppscotch-api.mp4"><img src="https://raw.githubusercontent.com/kstd123/walkthrough-video/919d3dded992a58a0702e61a89eedc636170c989/showcase/saas/previews/03-hoppscotch-api.webp" alt="Inspect JSON"><br><b>▶ Hoppscotch</b></a><br>
      <sub>Inspect JSON · 0:18</sub>
    </td>
    <td align="center" valign="top" width="50%">
      <a href="https://raw.githubusercontent.com/kstd123/walkthrough-video/919d3dded992a58a0702e61a89eedc636170c989/showcase/saas/01-plausible-analytics.mp4"><img src="https://raw.githubusercontent.com/kstd123/walkthrough-video/919d3dded992a58a0702e61a89eedc636170c989/showcase/saas/previews/01-plausible-analytics.webp" alt="Filter by source"><br><b>▶ Plausible</b></a><br>
      <sub>Filter by source · 0:20</sub>
    </td>
  </tr>
  <tr>
    <td align="center" valign="top" width="50%">
      <a href="https://raw.githubusercontent.com/kstd123/walkthrough-video/919d3dded992a58a0702e61a89eedc636170c989/showcase/saas/05-github-issues.mp4"><img src="https://raw.githubusercontent.com/kstd123/walkthrough-video/919d3dded992a58a0702e61a89eedc636170c989/showcase/saas/previews/05-github-issues.webp" alt="Find an issue"><br><b>▶ GitHub Issues</b></a><br>
      <sub>Find an issue · 0:20</sub>
    </td>
    <td align="center" valign="top" width="50%">
      <a href="https://raw.githubusercontent.com/kstd123/walkthrough-video/919d3dded992a58a0702e61a89eedc636170c989/showcase/saas/06-tailwind-play.mp4"><img src="https://raw.githubusercontent.com/kstd123/walkthrough-video/919d3dded992a58a0702e61a89eedc636170c989/showcase/saas/previews/06-tailwind-play.webp" alt="Build a button"><br><b>▶ Tailwind Play</b></a><br>
      <sub>Build a button · 0:23</sub>
    </td>
  </tr>
</table>

</details>

<a name="six-templates-one-capture"></a>
<details>
<summary><b>One recording, six templates · V2 · 60 fps</b></summary>

[![The same Lumo task in six V2 templates, shown in landscape, portrait and square. Open the full-size comparison.](https://raw.githubusercontent.com/kstd123/walkthrough-video/919d3dded992a58a0702e61a89eedc636170c989/showcase/previews/templates.webp)](https://raw.githubusercontent.com/kstd123/walkthrough-video/919d3dded992a58a0702e61a89eedc636170c989/showcase/contact-sheet.png)

**16:9**　[Keynote Minimal](https://raw.githubusercontent.com/kstd123/walkthrough-video/919d3dded992a58a0702e61a89eedc636170c989/showcase/keynote-minimal_16x9.mp4) · [Gradient Launch](https://raw.githubusercontent.com/kstd123/walkthrough-video/919d3dded992a58a0702e61a89eedc636170c989/showcase/gradient-launch_16x9.mp4) · [Dark Devtool](https://raw.githubusercontent.com/kstd123/walkthrough-video/919d3dded992a58a0702e61a89eedc636170c989/showcase/dark-devtool_16x9.mp4) · [Editorial Warm](https://raw.githubusercontent.com/kstd123/walkthrough-video/919d3dded992a58a0702e61a89eedc636170c989/showcase/editorial-warm_16x9.mp4) · [Material Light](https://raw.githubusercontent.com/kstd123/walkthrough-video/919d3dded992a58a0702e61a89eedc636170c989/showcase/material-light_16x9.mp4)<br>
**9:16**　[Social Vertical](https://raw.githubusercontent.com/kstd123/walkthrough-video/919d3dded992a58a0702e61a89eedc636170c989/showcase/social-vertical_9x16.mp4)<br>
**1:1**　[Keynote Minimal](https://raw.githubusercontent.com/kstd123/walkthrough-video/919d3dded992a58a0702e61a89eedc636170c989/showcase/aspects/keynote-minimal_1x1.mp4) · [Gradient Launch](https://raw.githubusercontent.com/kstd123/walkthrough-video/919d3dded992a58a0702e61a89eedc636170c989/showcase/aspects/gradient-launch_1x1.mp4)

</details>

<a name="quick-start"></a>

## Install

With Node.js 22.20+, npm and Git, install the Skill in one command. On first use it verifies the CLI from [GitHub Releases](https://github.com/kstd123/walkthrough-video/releases/tag/v4.1.0) and caches it locally.

```sh
npx --yes skills@1.12.2 add kstd123/walkthrough-video
```

Choose Codex, Claude Code or Cursor. Pick **Global** for use across projects. Start a new session and try the offline Lumo task.

<details>
<summary>Install from source or try without an agent</summary>

If Node is missing, unpack the [Skill ZIP](https://github.com/kstd123/walkthrough-video/releases/download/v4.1.0/walkthrough-video-skill-4.1.0.zip) and run `sh install.command` on macOS or Linux. On Windows run `.\walkthrough.cmd --install-skill`. The launcher verifies a portable Node download before use.

```sh
git clone --depth 1 --branch v4.1.0 https://github.com/kstd123/walkthrough-video.git
cd walkthrough-video
npm ci --ignore-scripts
npm run build
npm run link:skill
```

</details>

> Use `$walkthrough-video` to record the built-in Lumo demo in landscape and portrait with click and typing sounds.

**Try your own app** · “Use `$walkthrough-video` at `http://localhost:3000` to create a task called ‘Launch day’, then search for it.”

To try the CLI alone, stop after `npm run build` and run the [terminal demo](#more-commands).

## Studio · V4

> Use `$walkthrough-video` to turn the latest mobile feature in this Git diff into a vertical 4K walkthrough. Keep the app closed.

Studio reads the change, follows the control to its visible result and renders at 60 fps. The agent can [direct a scene from source](skill/references/studio.md) when a flow spans components. No phone, emulator or mobile SDK required. Use a running app to verify behavior.

Ask the agent for a [mobile tutorial](skill/references/tutorial.md) in one sentence. It traces handlers and visible states, builds the UI for this request and checks the rendered simulation. The CLI handles source validation and rendering. The host agent supplies the interpretation.

Build this checkout with `npm ci --ignore-scripts` and `npm run build`. Try a local native project with `./walkthrough studio "Show this change" --repo PATH --base HEAD~1 --out out/studio`.

> **Boundary note:** Studio generates a source-driven UI simulation grounded in your actual Swift/Java components and Git diff — ideal for fast release notes, PR previews and tutorials without booting Xcode or an emulator. It does not replace runtime verification; when you need to verify live app behavior, use the simulator/emulator capture flow below.

## Record a mobile app

> Use `$walkthrough-video` to show the new filter in this Git diff on an iPhone simulator. Export a vertical video.

The agent checks changed controls against a running test build. Capture stops if the requested feature is ambiguous or the result cannot be verified. Export a full-screen phone view at 1080×1920, then adjust captions or aspect ratio without another device session.

Run `./walkthrough mobile doctor` from the unpacked ZIP to check your setup. The iOS simulator requires a Mac with Xcode. Android needs ADB. Both emulators have been tested. The physical device adapters still need hardware validation.

[Mobile guide](skill/references/mobile.md) · [iOS sample](examples/mobile/ios) · [Android sample](examples/mobile/android)

## How it compares

| | walkthrough-video | Manual screen recorders (e.g. Screen Studio) | Code-first video frameworks (e.g. Remotion) |
| --- | --- | --- | --- |
| **Workflow** | One sentence or Git diff via AI Agent Skill | Manual screen recording & cursor editing | Author React components & animation code |
| **When UI changes** | Re-run or re-export locally without re-recording | Re-record manually | Update React code & re-render |
| **Mobile demos from Git diff** | Device-free 4K60 from Swift/Java source + simulator capture | Requires device/simulator mirror | Build mock UI manually in React |
| **Platform & License** | macOS, Windows, Linux · **MIT** (free commercial use) | macOS only · Paid commercial app | Cross-platform · Commercial license for >3-person companies |

## Features

<table>
  <tr>
    <td valign="top" width="50%"><b>🎯 Smart framing</b><br>Follow the click from the button to the form, then hold on the newly saved task.</td>
    <td valign="top" width="50%"><b>🎧 Synced sound</b><br>Trim idle time and match the sound of mouse clicks and Topre keys to each action.</td>
  </tr>
  <tr>
    <td valign="top" width="50%"><b>📐 Three formats</b><br>Choose from six styles and export the same take in 16:9, 1:1 and 9:16.</td>
    <td valign="top" width="50%"><b>✂️ Edit locally</b><br>Adjust captions, zoom and timing in the preview. Export a new cut without recording again.</td>
  </tr>
</table>

## Web capture modes

**From a URL alone** · In a built development checkout, run `./walkthrough "https://example.org/product"` with your public product URL. The CLI finds a read-only flow, rehearses it, records it and checks the visible result. [How it works and limits](docs/url-walkthrough.md).

Both modes start a separate browser profile. `auto` can switch to standard before the first action.

| Mode | Default export and requirements |
| --- | --- |
| `standard` | **1080p30** · Headless browser. No screen recording permission needed. |
| `native` | **1080p60** · Dedicated window on macOS 15+ or Windows x64. Requires a matching capture helper, graphics support, an active display and permission. Build the [helper from source](packages/NATIVE.md). |

The browser determines which codecs work. Automatic export can fall back from H.264/AAC in MP4 to WebM with Opus. Use demo data and review the video before sharing. Keep source frames and the offline editor private.

## Docs

<a name="more-commands"></a>
<details>
<summary><b>Try the demo from the terminal</b></summary>

```sh
node packages/cli/dist/cli.mjs demo --mode standard --sfx --aspect 16:9,9:16 --out out/lumo
```

Open the movie and standalone HTML editor in `out/lumo`. Try a square cut without recording again.

```sh
node packages/cli/dist/cli.mjs edit out/lumo/timeline.edit.json --template keynote-minimal --sfx --aspect 1:1 --out out/revised
```

</details>

[Guide](skill/references/guide.md) · [Storyboards](skill/references/storyboard.md) · [PR action](action/README.md) · [Gallery source](docs/index.html) · [MCP](docs/architecture.md#mcp-over-stdio) · [Docker](docker/README.md) · [SKILL.md](skill/SKILL.md)

---

<div align="center">

[MIT](LICENSE) · [Sound credits](packages/cli/assets/sfx/NOTICE) · [↑ Back to top](#readme-top)

</div>
