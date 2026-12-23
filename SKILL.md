---
name: walkthrough-video
description: Turn a local web app or codebase into a publish-ready product demo video. The agent starts the app, explores it, writes a storyboard, drives a real browser through the core flow, and renders a launch-style film (big-tech-inspired templates, camera zooms on interactions, smooth cursor and click ripples, captions, intro/scene/outro cards, 16:9 / 1:1 / 9:16, GIF, optional beat-synced soundtrack). Use when the user asks for a demo video, launch video, product tour, README GIF, Product Hunt / X launch clip of their app, or a launch video announcing a new button or page found in a git diff.
---

# walkthrough-video

**What it makes:** a polished demo film of the *real* app running in a real browser, finished like a launch video.

**Angle (why this one):** most demo-video skills stop at a "screen recording with zooms". Motion-graphic launch skills look premium but rebuild the UI as animation instead of showing the real product. walkthrough-video records the real product **once**, then finishes that single capture through a library of launch-film templates (keynote minimal, gradient launch, dark dev-tool, social vertical, material light, editorial warm) and aspect ratios, without re-recording. Change the look, don't re-shoot.

## Requirements
- Node.js 18+ with the `playwright` package (run `npm install` in this folder once; browsers: `npx playwright install chromium`).
- Python 3.9+ with numpy and Pillow, plus `ffmpeg`/`ffprobe` on PATH.

## Workflow

### 1. Understand the project
- Read the README and entry points to learn what the product does, who it is for, and the 2–4 moments worth showing.
- Find how to run it locally (`package.json` scripts, `manage.py`, `docker compose`, static files → `python3 -m http.server`).

### 2. Get a storyboard draft
```bash
node scripts/cli.mjs explore --url http://127.0.0.1:3000 --serve "npm run dev" --title "Product name" --out storyboard.json
```
`explore` inventories visible buttons, inputs and nav items, clicks the most likely primary action, and drafts steps with auto captions. It is a draft: review it. See [references/storyboard.md](references/storyboard.md).

### 3. Write the storyboard (the creative step)
Edit `storyboard.json`:
- Tell a short story: hook (what the viewer gets) → 2–4 core actions → payoff. 15–35 s of content works best.
- Write captions as **benefits**, not instructions ("Find anything in seconds", not "Click the search box"). Keep them under ~8 words.
- Use `{"action":"scene","title":"...","subtitle":"..."}` to insert a chapter card between parts of the story.
- Never script destructive or real-money actions (delete, pay, send) against real data. Use demo data.
- Supported steps: `goto`, `click`, `hover`, `type`, `clear`, `press`, `scroll`, `wait`, `caption`, `scene`. Optional per step: `caption`, `zoom` (number or `false`), `context` (selector to keep in frame), `afterMs`, `nth`.

### 4. Capture + render in one command
```bash
node scripts/cli.mjs run storyboard.json --template keynote-minimal,gradient-launch,dark-devtool --aspect 16:9 --out demo-out --gif --music --beat-sync --frames
```
- The app is started with `storyboard.serve.command` if `storyboard.url` is not already reachable, and stopped afterwards.
- One capture is reused for every template and aspect ratio, so extra looks are cheap and show the exact same flow.
- Outputs: `demo-out/<template>_<aspect>.mp4`, optional `.gif`, `.poster.png`, `frames/` for QA, `render-report.json`, and `capture/` (raw.webm + timeline.json).

Re-render an existing capture with another look:
```bash
node scripts/cli.mjs render --capture demo-out/capture --template social-vertical --aspect 9:16 --out demo-out
```

### 5. Check the result (required)
- Read `capture/timeline.json`: every step must have `"ok": true`. Fix selectors for failed steps and re-run.
- Look at `frames/*.png` and a contact sheet:
  `ffmpeg -i demo-out/<file>.mp4 -vf "fps=1,scale=384:-1,tile=6x5" -frames:v 1 sheet.png`
- Check: the cursor is visible and lands on the target, zooms keep the important result in frame (dialogs, lists), captions are readable and not cut off, intro/outro text is correct.
- If a zoom crops something important, set `"zoom": 1.2` or `"zoom": false` on that step, or `"context": "<selector>"` to keep a region in frame.

### 6. Deliver
Give the user the MP4 paths, the GIF if requested, and the poster frames. Suggest: 16:9 for README/Product Hunt/YouTube, 1:1 or 9:16 for X / social feeds.

## New button / new page → feature launch (diff → launch)

When the user added a button or a page and wants the new feature announced, read the **local** git diff, find the new UI, record a short "What's new" video focused on it, and draft announcement copy:

```bash
node scripts/cli.mjs launch --url http://127.0.0.1:3000 --serve "npm run dev" --repo /path/to/app --diff HEAD~1..HEAD --out launch-out --template gradient-launch --gif
```

- Diff sources: `--diff <range>` (e.g. `main..HEAD`), `--base <ref>` (default `HEAD~1`), `--staged`, `--working` (uncommitted + untracked files), `--pr <n>` (local `gh pr diff`, falls back to local refs). `--feature` / `--title` override the inferred name.
- Outputs in `launch-out/`: `diff-summary.json` (new buttons/links/inputs/tabs/dialogs, selectors, new routes, changed files), `storyboard.launch.json` (focused on the new element; destructive-looking controls are only hovered), `capture/`, `<template>_<aspect>.mp4` (+ `.gif`, `.poster.png`), and `launch-pack.md` / `launch-pack.json` (changelog, PR/Release description, X post in EN + 中文, 小红书/微信 announcement, README "What's New").
- 100% local, no cloud API; nothing is posted. Review frames and polish the copy before handing it over. Works on a local clone of any GitHub repo or PR.
- Details: [references/diff-launch.md](references/diff-launch.md).

## Templates
| id | Style language (generic recreation, no brand assets) |
| --- | --- |
| `keynote-minimal` | Black void, one subject, quiet sans headline, centred subtitle captions, soft ring ripples |
| `gradient-launch` | Vivid animated mesh gradient, floating browser window, bold rounded headline, zoom-fade transitions |
| `dark-devtool` | Near-black grid with glow, dark browser chrome, mono captions, target highlight, left-aligned cards |
| `social-vertical` | 9:16 by default, hook captions in accent pills at the top, punchier zooms, slide transitions |
| `material-light` | Bright tonal background, soft shadows, rounded browser frame, light caption pills |
| `editorial-warm` | Warm paper background, serif headline, calm pacing and gentle zooms |

Details and how to add a template: [references/templates.md](references/templates.md).

## Options
- `--gif` also writes a GIF (12 fps, palette-optimised).
- `--music` adds a procedural soundtrack (pads, plucks, soft kicks) plus click sounds, loudness-normalised to about -14 LUFS. It is generated, so there are no licensing issues.
- `--beat-sync` snaps card durations to beats and briefly holds before clicks so clicks land on the beat (`--bpm`, default 120).
- `--no-cards` skips intro/outro cards. `--title`, `--tagline` override card text.

## Limitations
- Web apps in Chromium only (no native desktop/mobile apps yet).
- Headless capture uses CSS zoom to get 2x sharpness; pages that handle CSS `zoom` unusually can be recorded with `"deviceScaleFactor": 1`.
- Native `<select>` dropdowns and OS dialogs are not drawn by the browser capture.
- The camera is heuristic; review frames and adjust steps when needed.
