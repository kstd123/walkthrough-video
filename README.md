<div align="center">
<a name="readme-top"></a>

# <img src="showcase/v2/mark.svg" alt="" width="34" align="absmiddle"> walkthrough-video

**Turn one sentence into a product demo.**<br>
Give your agent a URL and a task. It records your web app in landscape and portrait.

[![V2 · Apple Silicon](https://img.shields.io/badge/V2-Apple_Silicon-6554EF?logo=apple&logoColor=white)](#install)
[![macOS CI](https://github.com/kstd123/walkthrough-video/actions/workflows/v2-macos.yml/badge.svg?branch=main)](https://github.com/kstd123/walkthrough-video/actions/workflows/v2-macos.yml)
[![MIT](https://img.shields.io/badge/license-MIT-23976A)](LICENSE)

**[Demos](#showcase)**　·　[Install](#install)　·　[Docs](#docs)<br>
<sub>**English** · [简体中文](README.zh-CN.md) · [日本語](README.ja.md) · [Deutsch](README.de.md)</sub>

[![A task is created and found in Lumo. The landscape and portrait edits follow the same clicks side by side.](showcase/v2/lumo.webp)](showcase/v2/lumo-16x9.mp4)

**[▶ Landscape 16:9](showcase/v2/lumo-16x9.mp4)**　·　**[▶ Portrait 9:16](showcase/v2/lumo-9x16.mp4)**<br>
<sub>V2 · Lumo Tasks · One take · 18 s · 1080p60 with sound</sub>

</div>

<a name="showcase"></a>

## Product demos

Six real web apps recorded in V2 native mode at 1080p60. Select a preview to watch the full video with sound.

<table>
  <tr>
    <td align="center" valign="top" width="50%">
      <a href="showcase/saas/02-grafana-play.mp4"><img src="showcase/saas/previews/02-grafana-play.webp" alt="Change the time range"><br><b>▶ Grafana Play</b></a><br>
      <sub>Change the time range · 0:19</sub>
    </td>
    <td align="center" valign="top" width="50%">
      <a href="showcase/saas/04-excalidraw-whiteboard.mp4"><img src="showcase/saas/previews/04-excalidraw-whiteboard.webp" alt="Connect nodes"><br><b>▶ Excalidraw</b></a><br>
      <sub>Connect nodes · 0:28</sub>
    </td>
  </tr>
  <tr>
    <td align="center" valign="top" width="50%">
      <a href="showcase/saas/03-hoppscotch-api.mp4"><img src="showcase/saas/previews/03-hoppscotch-api.webp" alt="Inspect JSON"><br><b>▶ Hoppscotch</b></a><br>
      <sub>Inspect JSON · 0:18</sub>
    </td>
    <td align="center" valign="top" width="50%">
      <a href="showcase/saas/01-plausible-analytics.mp4"><img src="showcase/saas/previews/01-plausible-analytics.webp" alt="Filter by source"><br><b>▶ Plausible</b></a><br>
      <sub>Filter by source · 0:20</sub>
    </td>
  </tr>
  <tr>
    <td align="center" valign="top" width="50%">
      <a href="showcase/saas/05-github-issues.mp4"><img src="showcase/saas/previews/05-github-issues.webp" alt="Find an issue"><br><b>▶ GitHub Issues</b></a><br>
      <sub>Find an issue · 0:20</sub>
    </td>
    <td align="center" valign="top" width="50%">
      <a href="showcase/saas/06-tailwind-play.mp4"><img src="showcase/saas/previews/06-tailwind-play.webp" alt="Build a button"><br><b>▶ Tailwind Play</b></a><br>
      <sub>Build a button · 0:23</sub>
    </td>
  </tr>
</table>

<a name="six-templates-one-capture"></a>
<details>
<summary><b>One recording, six templates · V2 · 60 fps</b></summary>

[![The same Lumo task in six V2 templates, shown in landscape, portrait and square. Open the full-size comparison.](showcase/previews/templates.webp)](showcase/contact-sheet.png)

**16:9**　[Keynote Minimal](showcase/keynote-minimal_16x9.mp4) · [Gradient Launch](showcase/gradient-launch_16x9.mp4) · [Dark Devtool](showcase/dark-devtool_16x9.mp4) · [Editorial Warm](showcase/editorial-warm_16x9.mp4) · [Material Light](showcase/material-light_16x9.mp4)<br>
**9:16**　[Social Vertical](showcase/social-vertical_9x16.mp4)<br>
**1:1**　[Keynote Minimal](showcase/aspects/keynote-minimal_1x1.mp4) · [Gradient Launch](showcase/aspects/gradient-launch_1x1.mp4)

</details>

<a name="quick-start"></a>

## Install

1. On an Apple Silicon Mac, [**download the ZIP**](https://github.com/kstd123/walkthrough-video/archive/refs/heads/main.zip), unzip it and double-click `install.command`. It installs the skill for Codex and sets up the runtime and browsers.
2. Open a new Codex session and try the bundled demo.

> Use `$walkthrough-video` to record the built-in Lumo demo in landscape and portrait with click and typing sounds.

**Try your own app** · “Use `$walkthrough-video` at `http://localhost:3000` to create a task called ‘Launch day’, then search for it.”

<details>
<summary><b>Install with npx · Codex, Claude Code, Cursor and more</b></summary>

With Node.js installed, run the command below and choose your agent. V2 sets up its runtime on first use.

```sh
npx skills add kstd123/walkthrough-video
```

</details>

## Features

<table>
  <tr>
    <td valign="top" width="50%"><b>🎯 Smart framing</b><br>Follow the click from the button to the form, then hold on the newly saved task.</td>
    <td valign="top" width="50%"><b>🎧 Synced sound</b><br>Trim idle time and match the sound of mouse clicks and Topre keys to each action.</td>
  </tr>
  <tr>
    <td valign="top" width="50%"><b>📐 Three formats</b><br>Choose from six styles and export the same take in 16:9, 1:1 and 9:16.</td>
    <td valign="top" width="50%"><b>✂️ Edit locally</b><br>Adjust captions, zoom and timing in the preview. Export a new MP4 without recording again.</td>
  </tr>
</table>

## Capture modes

Both modes use an isolated Chromium profile. The default `auto` tries native first and can switch to standard only before the first action.

| Mode | Default export and requirements |
| --- | --- |
| `standard` | **1080p30** · Headless browser. No screen recording permission needed. |
| `native` | **1080p60** · Dedicated window. Requires macOS 15+, Metal, an awake display and screen recording permission. |

The ZIP is not notarized. Building the native helper requires Xcode Command Line Tools. Use test data, review the video before sharing and keep raw captures private.

## Docs

<a name="more-commands"></a>
<details>
<summary><b>Try the demo from the terminal</b></summary>

```sh
git clone --depth 1 https://github.com/kstd123/walkthrough-video.git
cd walkthrough-video
./walkthrough demo --mode standard --sfx \
  --aspect 16:9,9:16 --out out/lumo
```

Find the MP4s, posters and local previews in `out/lumo`. Try a second style with the same footage.

```sh
./walkthrough edit out/lumo/timeline.edit.json \
  --template keynote-minimal --sfx --aspect 16:9,9:16 --out out/revised
```

</details>

[V2 guide (中文)](references/v2.md) · [Storyboards](references/storyboard.md) · [Architecture (中文)](references/v2-design.md) · [SKILL.md](SKILL.md) · [V1 & other platforms](references/legacy.md)

---

<div align="center">

[MIT](LICENSE) · [Sound credits](assets/sfx/NOTICE) · [Remotion license](https://www.remotion.dev/docs/license) · [↑ Back to top](#readme-top)

</div>
