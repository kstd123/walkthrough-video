# walkthrough-video

**Turn your running web app into a publish-ready product demo film — recorded from the real product, finished like a launch video.**

Give your coding agent this skill. It reads your project, starts the app, explores it, writes a storyboard, drives a real Chromium through the core flow, and renders an MP4 (and GIF) with smooth cursor motion, click ripples, camera zooms on each interaction, captions, and intro / chapter / outro cards — in the style language of big-tech launch videos.

## Showcase

All clips below come from **one** capture of the bundled sample app [`examples/lumo-tasks`](examples/lumo-tasks), re-rendered through six templates and three aspect ratios:

```bash
node scripts/cli.mjs run examples/lumo-tasks/storyboard.json \
  --template keynote-minimal,gradient-launch,dark-devtool,social-vertical,material-light,editorial-warm \
  --out showcase --gif --music --beat-sync --frames
```

![One capture, six launch-film templates](showcase/contact-sheet.png)

| Template | Aspect | Preview | MP4 (with soundtrack) |
| --- | --- | --- | --- |
| `keynote-minimal` | 16:9 | ![keynote-minimal](showcase/previews/keynote-minimal_16x9.gif) | [keynote-minimal_16x9.mp4](showcase/keynote-minimal_16x9.mp4) |
| `gradient-launch` | 16:9 | ![gradient-launch](showcase/previews/gradient-launch_16x9.gif) | [gradient-launch_16x9.mp4](showcase/gradient-launch_16x9.mp4) |
| `dark-devtool` | 16:9 | ![dark-devtool](showcase/previews/dark-devtool_16x9.gif) | [dark-devtool_16x9.mp4](showcase/dark-devtool_16x9.mp4) |
| `material-light` | 16:9 | ![material-light](showcase/previews/material-light_16x9.gif) | [material-light_16x9.mp4](showcase/material-light_16x9.mp4) |
| `editorial-warm` | 16:9 | ![editorial-warm](showcase/previews/editorial-warm_16x9.gif) | [editorial-warm_16x9.mp4](showcase/editorial-warm_16x9.mp4) |
| `social-vertical` | 9:16 | ![social-vertical](showcase/previews/social-vertical_9x16.gif) | [social-vertical_9x16.mp4](showcase/social-vertical_9x16.mp4) |

Same capture, square output: [gradient-launch 1:1](showcase/aspects/gradient-launch_1x1.mp4) · [keynote-minimal 1:1](showcase/aspects/keynote-minimal_1x1.mp4)

Auto-drafted storyboard: `explore` wrote [showcase/auto/storyboard.auto.json](showcase/auto/storyboard.auto.json) without manual editing, and it rendered to [showcase/auto/dark-devtool_16x9.mp4](showcase/auto/dark-devtool_16x9.mp4). Captions in an auto draft are generic and should be rewritten as benefits.

Representative frames: [keynote click](showcase/frames/keynote-minimal_16x9_click.png) · [gradient click](showcase/frames/gradient-launch_16x9_click.png) · [dark-devtool scene card](showcase/frames/dark-devtool_16x9_scene.png) · [social-vertical intro](showcase/frames/social-vertical_9x16_intro.png) · [editorial outro](showcase/frames/editorial-warm_16x9_outro.png)

Folder guide: `showcase/*.mp4|gif|poster.png` final outputs, `showcase/previews/` small GIFs for this README, `showcase/frames/` QA frames (intro, clicks, scene, outro), `showcase/capture/` the single raw capture.

## Why this one

Most demo-video skills stop at *"a screen recording with zooms and captions"*. Motion-graphic launch-video skills look premium, but they rebuild the UI as animation instead of showing the real product.

**walkthrough-video = real product capture × launch-film finishing.**

- **Record once, finish many ways.** One browser capture (video + interaction timeline) is re-rendered through any template and aspect ratio without re-running the app. Compare looks side by side, ship 16:9 for Product Hunt and 9:16 for socials from the same take.
- **Launch-film template library.** Six templates recreate the *style language* of well-known launch and product videos (keynote minimal, gradient launch, dark dev-tool, social vertical, material light, editorial warm): backgrounds, typography, device frames, cards, caption styles, zoom character and transitions. No brand assets, logos or footage are copied.
- **Context-aware camera.** The recorder detects dialogs opened by a click, so the zoom frames the result, not just the button. Top-bar interactions (nav, search) get a gentle centred zoom so page content stays visible.
- **Agent-first drafting.** `explore` inventories the app and drafts a storyboard with auto captions for the agent to refine.
- **Beat-synced pacing and a generated soundtrack.** Optional procedural music and click sounds, cards snapped to beats, clicks nudged onto the beat. Nothing to license.
- **Deterministic and local.** Playwright + Python (numpy, Pillow) + ffmpeg. No cloud rendering, no API keys.

## Install

```bash
git clone <repo-url> walkthrough-video
cd walkthrough-video
npm install
npx playwright install chromium
# Python deps: numpy, Pillow; system: ffmpeg
```

Use it as an Agent Skill by copying this folder to your agent's skills directory (for example `.claude/skills/walkthrough-video`), or run the CLI directly.

## Usage

```bash
# 1. Draft a storyboard by exploring the app
node scripts/cli.mjs explore --url http://127.0.0.1:4173 --serve "npm run dev" --title "My App" --out storyboard.json

# 2. Edit storyboard.json (see references/storyboard.md)

# 3. Capture once and render several looks
node scripts/cli.mjs run storyboard.json \
  --template keynote-minimal,gradient-launch,dark-devtool \
  --aspect 16:9 --out demo-out --gif --music --beat-sync --frames

# Re-render the same capture vertically
node scripts/cli.mjs render --capture demo-out/capture --template social-vertical --aspect 9:16 --out demo-out

node scripts/cli.mjs templates   # list templates
```

Try the bundled example:

```bash
node scripts/cli.mjs run examples/lumo-tasks/storyboard.json --template keynote-minimal --out out/example --frames
```

## Templates

| Template | Style language |
| --- | --- |
| `keynote-minimal` | Black void, one subject, quiet headline, subtitle captions |
| `gradient-launch` | Animated mesh gradient, floating browser window, bold headline |
| `dark-devtool` | Near-black grid, dark browser chrome, mono captions, target highlight |
| `social-vertical` | 9:16, hook captions in accent pills, punchy zooms |
| `material-light` | Bright tonal background, rounded frame, light caption pills |
| `editorial-warm` | Warm paper, serif headline, calm pacing |

## How it works

1. **Record** (`scripts/record.mjs`): starts or attaches to the app, runs the storyboard in Chromium, captures a 30 fps screencast at 2x sharpness, and writes `timeline.json` with cursor positions, clicks, target boxes, detected dialogs, captions and scene markers.
2. **Render** (`scripts/render.py`): composites every output frame — background, window frame, camera crop with eased zooms, synthetic cursor and ripples, captions, cards and transitions — then encodes H.264 MP4 with ffmpeg, optionally adds audio and a GIF.

## URL + one sentence (P0)
```bash
# Plan from the sentence, record and render in one go (localhost is fine)
node scripts/cli.mjs auto --url http://127.0.0.1:3000 --task "Create a new task and search for launch" --serve "npm run dev" --out out/auto

# After the UI changes, re-record the same storyboard and render again
node scripts/cli.mjs rerun out/auto/storyboard.json --out out/auto
```
`auto` matches the sentence (English or Chinese) against the visible labels, writes `storyboard.json` (uncertain steps are marked `"uncertain": true`), records and renders. Idle, loading and network-wait time is sped up automatically; pass `--no-trim` to keep the original pacing. Details: [references/p0-auto-trim.md](references/p0-auto-trim.md).

## Limitations

- Web apps in Chromium only.
- Native `<select>` popups and OS dialogs are not captured.
- The camera is heuristic; review the QA frames.
- Auto storyboards are drafts and need review.

## 中文简介

walkthrough-video 是一个 Agent Skill：让编程智能体读取你的项目、启动本地应用、探索并写出分镜，用真实浏览器跑一遍核心流程，然后渲染成可直接发布的产品演示视频。它的差异点是**真实产品录制 × 发布级成片包装**：只录一次，就能套用多套借鉴大厂发布会/发布视频风格语言的模板（不使用任何品牌素材），并输出 16:9、1:1、9:16 多种比例、GIF、字幕、镜头推拉、光标与点击波纹、片头/章节/片尾卡，以及可选的节拍对齐和程序生成配乐。

## License

MIT. See [LICENSE](LICENSE).
