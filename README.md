<div align="center">

# walkthrough-video

**Give it a URL and one sentence. Get a finished, launch-grade product demo video.**<br>Recorded from your real app in a real browser, finished like a big-tech launch film.<br>When the UI changes, rerun once and the video updates.

[![License: MIT](https://img.shields.io/github/license/kstd123/walkthrough-video)](LICENSE) [![GitHub stars](https://img.shields.io/github/stars/kstd123/walkthrough-video?style=flat)](https://github.com/kstd123/walkthrough-video/stargazers) [![Claude Code skill](https://img.shields.io/badge/Claude%20Code-Agent%20Skill-D97757)](SKILL.md) [![Cursor skill](https://img.shields.io/badge/Cursor-Agent%20Skill-000000)](SKILL.md) [![Playwright](https://img.shields.io/badge/Playwright-Chromium-2EAD33)](https://playwright.dev/)

[![Hoppscotch demo video made with walkthrough-video](showcase/hero/hoppscotch-hero.gif)](showcase/saas/03-hoppscotch-api.mp4)

<sub>Hoppscotch, recorded from the live site and finished with the <code>gradient-launch</code> template. <a href="showcase/saas/03-hoppscotch-api.mp4">Watch the 1080p MP4 with sound ↗</a></sub>

</div>

```bash
# Install into your AI coding tool: the CLI lets you pick Codex, Claude Code, Cursor and more
npx skills add kstd123/walkthrough-video

# Set up the installed skill (path shown by the installer, e.g. .agents/skills/walkthrough-video)
cd .agents/skills/walkthrough-video && npm install && npx playwright install chromium
node scripts/cli.mjs auto --url http://127.0.0.1:3000 --task "Create a new task and search for launch"
```

**Contents:** [Quick start](#quick-start) · [Showcase](#showcase) · [Six templates](#six-templates-one-capture) · [Features](#features) · [Install](#install) · [More commands](#more-commands) · [Docs](#docs) · [中文简介](#中文简介)

## Quick start

**1. A URL + one sentence → a finished video**

```bash
node scripts/cli.mjs auto --url http://127.0.0.1:3000 --task "Create a new task and search for launch" \
  --serve "npm run dev" --template gradient-launch --out out/auto
```

`auto` reads the sentence (English or Chinese), matches it against the buttons, inputs and links visible on the page, writes `storyboard.json`, records the flow in Chromium and renders the MP4. Loading screens, network waits and idle pauses are sped up automatically (`--no-trim` keeps the original pacing). Add `--plan-only` to review the storyboard before recording.

**2. The UI changed? Rerun once to update the video**

```bash
node scripts/cli.mjs rerun out/auto/storyboard.json --out out/auto
```

`rerun` records the app again with the same storyboard and renders a fresh video, keeping any caption, zoom, card or brand edits you made. If a step no longer works (for example a selector changed), it lists the failed steps and exits with code 2.

**3. Same recording, a different look**

```bash
node scripts/cli.mjs render --capture out/auto/capture --template social-vertical --aspect 9:16 --out out/auto
```

> `auto` plans with keyword and label matching, not an LLM, so it needs no API key and runs locally. Unusual wording can leave a step marked `"uncertain": true` for you or your agent to fix, and auto captions are plain drafts worth rewriting as benefits. Details: [references/p0-auto-trim.md](references/p0-auto-trim.md).

Or just ask your coding agent: *"Use walkthrough-video to make a demo video of my app: create a new task and search for launch."*

## Showcase

Six promo walkthroughs of well-known, publicly accessible products, each recorded from the real site and finished as a 1920×1080 MP4 with `--polish` camera moves and frosted-glass chrome, mouse-click sounds and Topre keyboard typing sounds. The previews below are silent GIFs; click one to open the full video with sound.

<table>
  <tr>
    <td align="center" width="50%"><a href="showcase/saas/01-plausible-analytics.mp4"><img src="showcase/saas/previews/01-plausible-analytics.gif" alt="Plausible Analytics walkthrough"></a><br><b><a href="https://plausible.io/plausible.io">Plausible Analytics</a></b> · <code>keynote-minimal</code><br><sub>Switch the date range, filter by source, scroll the metrics · 15.8 s · <a href="showcase/saas/01-plausible-analytics.mp4">MP4</a></sub></td>
    <td align="center" width="50%"><a href="showcase/saas/02-grafana-play.mp4"><img src="showcase/saas/previews/02-grafana-play.gif" alt="Grafana Play walkthrough"></a><br><b><a href="https://play.grafana.org/">Grafana Play</a></b> · <code>dark-devtool</code><br><sub>Open a Kubernetes dashboard, change the time range, hover and scroll · 15.2 s · <a href="showcase/saas/02-grafana-play.mp4">MP4</a></sub></td>
  </tr>
  <tr>
    <td align="center" width="50%"><a href="showcase/saas/03-hoppscotch-api.mp4"><img src="showcase/saas/previews/03-hoppscotch-api.gif" alt="Hoppscotch walkthrough"></a><br><b><a href="https://hoppscotch.io/">Hoppscotch</a></b> · <code>gradient-launch</code><br><sub>Type an endpoint, click Send, inspect the JSON response · 15.9 s · <a href="showcase/saas/03-hoppscotch-api.mp4">MP4</a></sub></td>
    <td align="center" width="50%"><a href="showcase/saas/04-excalidraw-whiteboard.mp4"><img src="showcase/saas/previews/04-excalidraw-whiteboard.gif" alt="Excalidraw walkthrough"></a><br><b><a href="https://excalidraw.com/">Excalidraw</a></b> · <code>editorial-warm</code><br><sub>Draw and label two boxes, connect them with an arrow, zoom out · 24.8 s · <a href="showcase/saas/04-excalidraw-whiteboard.mp4">MP4</a></sub></td>
  </tr>
  <tr>
    <td align="center" width="50%"><a href="showcase/saas/05-github-issues.mp4"><img src="showcase/saas/previews/05-github-issues.gif" alt="Next.js GitHub Issues walkthrough"></a><br><b><a href="https://github.com/vercel/next.js/issues">Next.js GitHub Issues</a></b> · <code>material-light</code><br><sub>Search issues, open one, scroll the discussion · 15.3 s · <a href="showcase/saas/05-github-issues.mp4">MP4</a></sub></td>
    <td align="center" width="50%"><a href="showcase/saas/06-tailwind-play.mp4"><img src="showcase/saas/previews/06-tailwind-play.gif" alt="Tailwind Play walkthrough"></a><br><b><a href="https://play.tailwindcss.com/">Tailwind Play</a></b> · <code>gradient-launch</code><br><sub>Type Tailwind HTML while the live preview builds a card · 22.0 s · <a href="showcase/saas/06-tailwind-play.mp4">MP4</a></sub></td>
  </tr>
</table>

## Six templates, one capture

All clips below come from **one** recording of the bundled sample app [`examples/lumo-tasks`](examples/lumo-tasks), re-rendered through six templates and three aspect ratios. Each template recreates the *style language* of well-known launch videos; no brand assets, logos or footage are copied.

![One capture, six launch-film templates](showcase/contact-sheet.png)

| Template | Style language | Preview | MP4 |
| --- | --- | --- | --- |
| `keynote-minimal` | Black void, one subject, quiet headline, subtitle captions | <img src="showcase/previews/keynote-minimal_16x9.gif" width="400" alt="keynote-minimal"> | [16:9](showcase/keynote-minimal_16x9.mp4) · [1:1](showcase/aspects/keynote-minimal_1x1.mp4) |
| `gradient-launch` | Animated mesh gradient, floating browser window, bold headline | <img src="showcase/previews/gradient-launch_16x9.gif" width="400" alt="gradient-launch"> | [16:9](showcase/gradient-launch_16x9.mp4) · [1:1](showcase/aspects/gradient-launch_1x1.mp4) |
| `dark-devtool` | Near-black grid, dark browser chrome, mono captions, target highlight | <img src="showcase/previews/dark-devtool_16x9.gif" width="400" alt="dark-devtool"> | [16:9](showcase/dark-devtool_16x9.mp4) |
| `material-light` | Bright tonal background, rounded frame, light caption pills | <img src="showcase/previews/material-light_16x9.gif" width="400" alt="material-light"> | [16:9](showcase/material-light_16x9.mp4) |
| `editorial-warm` | Warm paper, serif headline, calm pacing | <img src="showcase/previews/editorial-warm_16x9.gif" width="400" alt="editorial-warm"> | [16:9](showcase/editorial-warm_16x9.mp4) |
| `social-vertical` | 9:16, hook captions in accent pills, punchy zooms | <img src="showcase/previews/social-vertical_9x16.gif" width="200" alt="social-vertical"> | [9:16](showcase/social-vertical_9x16.mp4) |

## Features

- 🗣️ **URL + one sentence.** `auto` plans the steps from a sentence, records and renders. No storyboard to write by hand.
- 🔁 **Rerun after UI changes.** One command records again and updates the video, keeping your caption and zoom edits.
- ⏩ **Smart trim.** Loading screens, network waits and idle pauses are sped up automatically; clicks, typing and hovers play at normal speed.
- 🎬 **Real product, launch-film finish.** Smooth cursor, click ripples, camera zooms that frame the result (dialogs, lists), captions, intro / chapter / outro cards.
- 🎨 **Six templates, three aspect ratios.** 16:9, 1:1 and 9:16, plus GIF and animated WebP with a size budget (`--max-size 5MB`), all from one recording.
- ✨ **Polish.** Spring camera, edge guard, spotlight on the active target, frosted-glass window chrome, keyword-highlighted captions, typing and click sounds.
- 🎵 **Soundtrack.** Optional generated music with beat-synced cards and clicks. Nothing to license.
- 🎙️ **Voice-over.** Narration written from the captions and spoken with edge-tts or espeak-ng.
- 🌐 **Multi-language.** Captions and cards in English, Chinese, Japanese and Spanish from the same recording, using your translations or the built-in phrase list.
- 🙈 **Privacy blur.** Emails, phone numbers, API-key-like strings, password fields and marked elements are blurred automatically.
- 🏷️ **Brand kit.** Your logo, primary colour, font and intro/outro cards.
- ✏️ **Edit without re-recording.** Change captions, zooms or cards in `timeline.edit.json` and re-render from the saved recording.
- 🚀 **Diff → launch.** `launch` reads a local git diff, records the new button or page, and drafts a launch pack (changelog, PR text, social posts). Nothing is posted.
- ⚙️ **GitHub Actions.** A workflow records and renders the demo video on every push and pull request.
- 🔒 **Local and deterministic.** Playwright + Python + ffmpeg. No cloud rendering, no API keys.

## Why this one

Most demo-video skills stop at *"a screen recording with zooms and captions"*. Motion-graphic launch-video skills look premium, but they rebuild the UI as animation instead of showing the real product.

**walkthrough-video = real product recording × launch-film finishing.** Record once, then finish that recording in any template, aspect ratio or language without running the app again.

## Install

walkthrough-video is an Agent Skill. Install it into the AI coding tool you use, then install its runtime dependencies once.

### 1. Add the skill to your AI coding tool

**With the skills CLI (recommended).** One command works for Codex, Claude Code, Cursor and other agents. It finds the `SKILL.md` at the root of this repository, lets you choose which tools to install for and whether to install for this project or globally, and copies the whole skill folder:

```bash
npx skills add kstd123/walkthrough-video
```

To skip the prompts, name the tools and the scope yourself:

```bash
npx skills add kstd123/walkthrough-video -a codex          # Codex, this project
npx skills add kstd123/walkthrough-video -a claude-code    # Claude Code, this project
npx skills add kstd123/walkthrough-video -a cursor         # Cursor, this project
npx skills add kstd123/walkthrough-video -a codex -a claude-code -a cursor   # several tools at once
npx skills add kstd123/walkthrough-video -a claude-code -g # -g installs globally for your user
```

**Manually.** Clone the whole repository into your tool's skills directory. The skill runs the `scripts/`, `templates/`, `references/`, `examples/` and `assets/` folders next to `SKILL.md`, so copying `SKILL.md` alone is not enough.

```bash
git clone https://github.com/kstd123/walkthrough-video <skills-dir>/walkthrough-video
```

| AI coding tool | Project skills directory (`<skills-dir>`) | Global skills directory (`<skills-dir>`) |
| --- | --- | --- |
| Codex | `.agents/skills/` | `~/.agents/skills/` |
| Claude Code | `.claude/skills/` | `~/.claude/skills/` |
| Cursor | `.agents/skills/` or `.cursor/skills/` | `~/.agents/skills/` or `~/.cursor/skills/` |
| Gemini CLI | `.agents/skills/` or `.gemini/skills/` | `~/.agents/skills/` or `~/.gemini/skills/` |
| GitHub Copilot | `.agents/skills/`, `.github/skills/` or `.claude/skills/` | `~/.agents/skills/` or `~/.copilot/skills/` |
| OpenCode | `.opencode/skills/`, `.agents/skills/` or `.claude/skills/` | `~/.config/opencode/skills/`, `~/.agents/skills/` or `~/.claude/skills/` |

For example, for Codex in one project: `git clone https://github.com/kstd123/walkthrough-video .agents/skills/walkthrough-video`. `.agents/skills/` is read by Codex, Cursor, Gemini CLI, GitHub Copilot and OpenCode, so one copy there can serve several tools.

### 2. Install the runtime dependencies

Run these inside the installed skill folder (for example `.agents/skills/walkthrough-video` or `~/.claude/skills/walkthrough-video`):

```bash
cd <skills-dir>/walkthrough-video
npm install
npx playwright install chromium
pip install numpy pillow      # Python 3.9+
ffmpeg -version               # ffmpeg/ffprobe must be on PATH (macOS: brew install ffmpeg, Debian/Ubuntu: sudo apt install ffmpeg)
```

Requires Node.js 18+. You can also run the CLI directly from a plain clone without any agent. For voice-over, install edge-tts (`uv tool install edge-tts` or `pip install edge-tts`).

Try the bundled example:

```bash
node scripts/cli.mjs run examples/lumo-tasks/storyboard.json --template keynote-minimal --out out/example --frames
```

## More commands

<details>
<summary><b>Start from a storyboard</b></summary>

```bash
# 1. Draft a storyboard by exploring the app
node scripts/cli.mjs explore --url http://127.0.0.1:4173 --serve "npm run dev" --title "My App" --out storyboard.json

# 2. Edit storyboard.json (see references/storyboard.md)

# 3. Record once and render several looks
node scripts/cli.mjs run storyboard.json \
  --template keynote-minimal,gradient-launch,dark-devtool \
  --aspect 16:9 --out demo-out --gif --music --beat-sync --frames

node scripts/cli.mjs templates   # list templates
node scripts/cli.mjs --help      # every command and option
```

</details>

<details>
<summary><b>Polished export with voice-over, music, brand and GIF</b></summary>

```bash
node scripts/cli.mjs render --capture out/auto/capture --template gradient-launch \
  --polish --spotlight --voice --music --brand examples/brand/brand-kit.json --gif --webp --max-size 5MB --out out/auto/hero

# Same recording, Chinese captions and a Chinese voice (no re-recording)
node scripts/cli.mjs render --capture out/auto/capture --template gradient-launch --lang zh --polish --voice --out out/auto/hero-zh.mp4
```

`--polish` turns on the spring camera, edge guard, frosted-glass chrome, keyword captions and sound effects together. Polish options are off by default.

</details>

<details>
<summary><b>Edit captions and zooms without re-recording</b></summary>

Every recording writes `<out>/timeline.edit.json`, an editable description of each step's caption, zoom and scene text, the intro/outro cards and global camera settings.

```bash
node scripts/cli.mjs edit demo-out/timeline.edit.json --template keynote-minimal --out demo-out
```

Re-rendering skips the browser, but rendering the frames still takes time (about a minute for a 1080p clip). Fields: [references/timeline.md](references/timeline.md).

</details>

<details>
<summary><b>Languages, formats and privacy blur</b></summary>

```bash
# GIF + WebP kept under 5 MB, three languages from one recording
node scripts/cli.mjs render --capture demo-out/capture --gif --webp --max-size 5MB --lang zh,en,ja --out demo-out/langs

# Privacy demo: emails, phone numbers and keys are blurred automatically
node scripts/cli.mjs run examples/lumo-privacy/storyboard.json --out demo-out/privacy
```

There is no translation model bundled: text not covered by `--translations`, a `--translate-cmd` hook or the built-in phrase list stays in the source language. See [references/distribution.md](references/distribution.md).

</details>

<details>
<summary><b>Brand kit</b></summary>

```bash
node scripts/cli.mjs run examples/lumo-tasks/storyboard.json --brand examples/brand/brand-kit.json --out demo-out --frames
```

See [examples/brand/brand-kit.json](examples/brand/brand-kit.json) and [references/brand-kit.md](references/brand-kit.md).

</details>

<details>
<summary><b>Announce a new button or page from the git diff</b></summary>

```bash
node scripts/cli.mjs launch --url http://127.0.0.1:3000 --serve "npm run dev" --repo /path/to/app --diff HEAD~1..HEAD --out launch-out --template gradient-launch --gif
```

`launch` reads a local diff (`--diff`, `--base`, `--staged`, `--working`, or `--pr` for a locally available PR), finds new buttons, dialogs and pages, records a short "What's new" clip focused on them, and writes `launch-pack.md` with changelog, PR text, X posts (EN + 中文), social drafts and a README snippet. Everything runs locally and nothing is posted. See [references/diff-launch.md](references/diff-launch.md).

</details>

<details>
<summary><b>CI: refresh the demo video when the UI changes</b></summary>

[.github/workflows/demo-video.yml](.github/workflows/demo-video.yml) installs Node, Chromium, Python and ffmpeg, records the storyboard (`examples/lumo-tasks/storyboard.json` unless `STORYBOARD` is changed), checks that every step succeeded, and uploads the MP4, poster, QA frames and `timeline.edit.json` as the `demo-video` artifact. It runs on pushes to `main`, on pull requests, and manually.

</details>

## How it works

1. **Plan.** `auto` matches your sentence against the visible labels, or `explore` / you write a storyboard.
2. **Record** (`scripts/record.mjs`): drives the app in Chromium, captures a 30 fps screencast at 2x sharpness, and writes `timeline.json` with cursor positions, clicks, target boxes, detected dialogs, captions and scene markers.
3. **Render** (`scripts/render.py`): composites every output frame (background, window frame, camera zooms, cursor and ripples, captions, cards, transitions), applies smart trim, then encodes H.264 MP4 with ffmpeg, optionally with audio, GIF or WebP.

## Limitations

- Web apps in Chromium only.
- Native `<select>` popups and OS dialogs are not captured.
- The camera is heuristic; review the QA frames.
- Auto storyboards are drafts and need review.
- `auto` plans with label matching, not an LLM; unusual wording may leave steps marked uncertain.
- Voice-over holds the picture while a line finishes, so voiced videos are longer.
- Keyword highlighting is automatic for English; Chinese captions need explicit `keywords`.

## Docs

| Topic | File |
| --- | --- |
| Agent instructions | [SKILL.md](SKILL.md) |
| URL + one sentence, smart trim, rerun | [references/p0-auto-trim.md](references/p0-auto-trim.md) |
| Storyboard format | [references/storyboard.md](references/storyboard.md) |
| Templates | [references/templates.md](references/templates.md) |
| Editable timeline (`edit` / `rerun`) | [references/timeline.md](references/timeline.md) |
| GIF / WebP, languages, privacy blur | [references/distribution.md](references/distribution.md) |
| Brand kit | [references/brand-kit.md](references/brand-kit.md) |
| Diff → launch | [references/diff-launch.md](references/diff-launch.md) |


## 中文简介

walkthrough-video 是一个 Agent Skill：**给一个网址 + 一句话，自动输出可直接发布的产品演示成片；以后 UI 改了，一键重跑就能更新视频。**

`auto` 命令读取一句话（中英文均可），对照页面上可见的按钮、输入框和链接规划操作步骤，用真实 Chromium 把核心流程跑一遍并录制，再渲染成发布会风格的成片。规划靠关键词和标签匹配，不调用大模型，因此不需要 API Key，全程本地运行；说法比较绕时，个别步骤可能被标记为待确认，自动生成的字幕也建议改写成卖点。UI 改动后运行 `rerun` 即可按同一分镜重新录制并出片，同时保留你改过的字幕、镜头和品牌设置。

成片包装：只录一次，就能套用 6 套借鉴大厂发布视频风格语言的模板（不使用任何品牌素材），输出 16:9、1:1、9:16 多种比例以及 GIF / WebP；带平滑光标、点击波纹、镜头推拉、字幕、片头/章节/片尾卡，可选弹簧镜头、聚焦高亮、毛玻璃窗口、关键词字幕、打字和点击音效、程序生成配乐与节拍对齐、配音、多语言字幕（英/中/日/西）、隐私自动打码和品牌套件。另有从 git diff 生成新功能发布视频和文案的 `launch` 命令，以及在每次推送时自动重新生成演示视频的 GitHub Actions 工作流。

上方 [Showcase](#showcase) 收录了 6 条知名产品和开发者工具的宣传成片（Plausible Analytics、Grafana Play、Hoppscotch、Excalidraw、Next.js GitHub Issues、Tailwind Play），均为 1920×1080，带鼠标点击声和静电容键盘打字声。GitHub 不会在 README 中直接播放仓库里的 MP4，所以以动图预览展示，点击预览图即可打开带声音的完整视频。

## License

MIT. See [LICENSE](LICENSE). Sound credits: [assets/sfx/NOTICE](assets/sfx/NOTICE).
