<div align="center">

[English](README.md) | **简体中文** | [日本語](README.ja.md) | [Deutsch](README.de.md)

# walkthrough-video

**给它一个网址和一句话，就能得到一条可直接发布的产品演示成片。**<br>在真实浏览器中录制你的真实应用，成片效果接近大厂发布会视频。<br>UI 有改动时，重跑一次即可更新视频。

[![License: MIT](https://img.shields.io/github/license/kstd123/walkthrough-video)](LICENSE) [![GitHub stars](https://img.shields.io/github/stars/kstd123/walkthrough-video?style=flat)](https://github.com/kstd123/walkthrough-video/stargazers) [![Claude Code skill](https://img.shields.io/badge/Claude%20Code-Agent%20Skill-D97757)](SKILL.md) [![Cursor skill](https://img.shields.io/badge/Cursor-Agent%20Skill-000000)](SKILL.md) [![Playwright](https://img.shields.io/badge/Playwright-Chromium-2EAD33)](https://playwright.dev/)

[![Hoppscotch demo video made with walkthrough-video](showcase/hero/hoppscotch-hero.gif)](showcase/saas/03-hoppscotch-api.mp4)

<sub>Hoppscotch，从线上站点录制，使用 <code>gradient-launch</code> 模板完成包装。<a href="showcase/saas/03-hoppscotch-api.mp4">观看带声音的 1080p MP4 ↗</a></sub>

</div>

```bash
# Install into your AI coding tool: the CLI lets you pick Codex, Claude Code, Cursor and more
npx skills add kstd123/walkthrough-video

# Set up the installed skill (path shown by the installer, e.g. .agents/skills/walkthrough-video)
cd .agents/skills/walkthrough-video && npm install && npx playwright install chromium
node scripts/cli.mjs auto --url http://127.0.0.1:3000 --task "Create a new task and search for launch"
```

**目录：** [快速开始](#快速开始) · [案例展示](#案例展示) · [六套模板](#六套模板一次录制) · [功能](#功能) · [安装](#安装) · [更多命令](#更多命令) · [文档](#文档)

## 快速开始

**1. 一个网址 + 一句话 → 一条成片**

```bash
node scripts/cli.mjs auto --url http://127.0.0.1:3000 --task "Create a new task and search for launch" \
  --serve "npm run dev" --template gradient-launch --out out/auto
```

`auto` 会读取这句话（中英文均可），将其与页面上可见的按钮、输入框和链接进行匹配，生成 `storyboard.json`，在 Chromium 中录制整个流程，再渲染成 MP4。加载页面、网络等待和空闲停顿会自动加速（`--no-trim` 可保留原始节奏）。加上 `--plan-only` 可以在录制前先检查分镜。

**2. UI 改了？重跑一次即可更新视频**

```bash
node scripts/cli.mjs rerun out/auto/storyboard.json --out out/auto
```

`rerun` 会按同一份分镜重新录制应用并渲染新视频，同时保留你对字幕、镜头、卡片或品牌所做的修改。如果某一步不再有效（例如选择器改了名），它会列出失败的步骤并以退出码 2 结束。

**3. 同一份录制，换一种风格**

```bash
node scripts/cli.mjs render --capture out/auto/capture --template social-vertical --aspect 9:16 --out out/auto
```

> `auto` 依靠关键词和页面文字（标签）匹配来规划步骤，不调用大模型，因此不需要 API Key，全程在本地运行。说法比较绕时，个别步骤可能被标记为 `"uncertain": true`，需要你或你的智能体修正；自动生成的字幕只是朴素的草稿，建议改写成产品卖点。详见：[references/p0-auto-trim.md](references/p0-auto-trim.md)。

也可以直接告诉你的编程智能体：*“用 walkthrough-video 给我的应用做一条演示视频：创建一个新任务并搜索 launch。”*

## 案例展示

这里有 6 条知名、可公开访问产品的宣传演示视频，均从真实站点录制，并制作成 1920×1080 的 MP4，带有 `--polish` 镜头运动和毛玻璃窗口外观、鼠标点击声以及 Topre 键盘打字声。下方预览是无声动图；点击任意一张即可打开带声音的完整视频。

<table>
  <tr>
    <td align="center" width="50%"><a href="showcase/saas/01-plausible-analytics.mp4"><img src="showcase/saas/previews/01-plausible-analytics.gif" alt="Plausible Analytics walkthrough"></a><br><b><a href="https://plausible.io/plausible.io">Plausible Analytics</a></b> · <code>keynote-minimal</code><br><sub>切换日期范围、按来源筛选、滚动查看指标 · 15.8 秒 · <a href="showcase/saas/01-plausible-analytics.mp4">MP4</a></sub></td>
    <td align="center" width="50%"><a href="showcase/saas/02-grafana-play.mp4"><img src="showcase/saas/previews/02-grafana-play.gif" alt="Grafana Play walkthrough"></a><br><b><a href="https://play.grafana.org/">Grafana Play</a></b> · <code>dark-devtool</code><br><sub>打开 Kubernetes 仪表盘、更改时间范围、悬停和滚动 · 15.2 秒 · <a href="showcase/saas/02-grafana-play.mp4">MP4</a></sub></td>
  </tr>
  <tr>
    <td align="center" width="50%"><a href="showcase/saas/03-hoppscotch-api.mp4"><img src="showcase/saas/previews/03-hoppscotch-api.gif" alt="Hoppscotch walkthrough"></a><br><b><a href="https://hoppscotch.io/">Hoppscotch</a></b> · <code>gradient-launch</code><br><sub>输入接口地址、点击 Send、查看 JSON 响应 · 15.9 秒 · <a href="showcase/saas/03-hoppscotch-api.mp4">MP4</a></sub></td>
    <td align="center" width="50%"><a href="showcase/saas/04-excalidraw-whiteboard.mp4"><img src="showcase/saas/previews/04-excalidraw-whiteboard.gif" alt="Excalidraw walkthrough"></a><br><b><a href="https://excalidraw.com/">Excalidraw</a></b> · <code>editorial-warm</code><br><sub>画两个方框并加标签、用箭头连接、缩小视图 · 24.8 秒 · <a href="showcase/saas/04-excalidraw-whiteboard.mp4">MP4</a></sub></td>
  </tr>
  <tr>
    <td align="center" width="50%"><a href="showcase/saas/05-github-issues.mp4"><img src="showcase/saas/previews/05-github-issues.gif" alt="Next.js GitHub Issues walkthrough"></a><br><b><a href="https://github.com/vercel/next.js/issues">Next.js GitHub Issues</a></b> · <code>material-light</code><br><sub>搜索 issue、打开其中一个、滚动查看讨论 · 15.3 秒 · <a href="showcase/saas/05-github-issues.mp4">MP4</a></sub></td>
    <td align="center" width="50%"><a href="showcase/saas/06-tailwind-play.mp4"><img src="showcase/saas/previews/06-tailwind-play.gif" alt="Tailwind Play walkthrough"></a><br><b><a href="https://play.tailwindcss.com/">Tailwind Play</a></b> · <code>gradient-launch</code><br><sub>输入 Tailwind HTML，实时预览随之生成一张卡片 · 22.0 秒 · <a href="showcase/saas/06-tailwind-play.mp4">MP4</a></sub></td>
  </tr>
</table>

## 六套模板，一次录制

下面的所有片段都来自对内置示例应用 [`examples/lumo-tasks`](examples/lumo-tasks) 的**同一次**录制，再分别用六套模板和三种画面比例重新渲染。每套模板都借鉴了知名发布视频的*风格语言*；不会复制任何品牌素材、标志或画面。

![One capture, six launch-film templates](showcase/contact-sheet.png)

| 模板 | 风格语言 | 预览 | MP4 |
| --- | --- | --- | --- |
| `keynote-minimal` | 纯黑背景，单一主体，低调的标题，字幕形式的说明文字 | <img src="showcase/previews/keynote-minimal_16x9.gif" width="400" alt="keynote-minimal"> | [16:9](showcase/keynote-minimal_16x9.mp4) · [1:1](showcase/aspects/keynote-minimal_1x1.mp4) |
| `gradient-launch` | 动态网格渐变，悬浮的浏览器窗口，醒目的标题 | <img src="showcase/previews/gradient-launch_16x9.gif" width="400" alt="gradient-launch"> | [16:9](showcase/gradient-launch_16x9.mp4) · [1:1](showcase/aspects/gradient-launch_1x1.mp4) |
| `dark-devtool` | 近黑网格背景，深色浏览器外观，等宽字体字幕，目标高亮 | <img src="showcase/previews/dark-devtool_16x9.gif" width="400" alt="dark-devtool"> | [16:9](showcase/dark-devtool_16x9.mp4) |
| `material-light` | 明亮的色调背景，圆角边框，浅色字幕胶囊 | <img src="showcase/previews/material-light_16x9.gif" width="400" alt="material-light"> | [16:9](showcase/material-light_16x9.mp4) |
| `editorial-warm` | 暖色纸张质感，衬线标题，平稳的节奏 | <img src="showcase/previews/editorial-warm_16x9.gif" width="400" alt="editorial-warm"> | [16:9](showcase/editorial-warm_16x9.mp4) |
| `social-vertical` | 9:16 竖屏，强调色胶囊中的吸睛字幕，干脆利落的推近 | <img src="showcase/previews/social-vertical_9x16.gif" width="200" alt="social-vertical"> | [9:16](showcase/social-vertical_9x16.mp4) |

## 功能

- 🗣️ **网址 + 一句话。** `auto` 根据一句话规划操作步骤，完成录制和渲染。无需手写分镜。
- 🔁 **UI 改动后重跑。** 一条命令即可重新录制并更新视频，同时保留你对字幕和镜头的修改。
- ⏩ **智能剪辑加速。** 加载页面、网络等待和空闲停顿会自动加速；点击、输入和悬停保持正常速度。
- 🎬 **真实产品，发布会级包装。** 平滑光标、点击波纹、对准结果（对话框、列表）的镜头推拉、字幕、片头 / 章节 / 片尾卡。
- 🎨 **六套模板，三种比例。** 16:9、1:1 和 9:16，另可输出 GIF 和动态 WebP 并可限制文件大小（`--max-size 5MB`），全部来自同一次录制。
- ✨ **精修。** 弹簧镜头、边缘保护、当前操作目标的聚焦高亮、毛玻璃窗口外观、关键词高亮字幕、打字和点击音效。
- 🎵 **配乐。** 可选的程序生成配乐，卡片和点击与节拍对齐。无需授权。
- 🎙️ **配音。** 根据字幕生成旁白，用 edge-tts 或 espeak-ng 朗读。
- 🌐 **多语言。** 用同一次录制生成英语、中文、日语和西班牙语的字幕与卡片，可使用你提供的译文或内置短语表。
- 🙈 **隐私打码。** 自动模糊邮箱、电话号码、类似 API Key 的字符串、密码输入框和标记的元素。
- 🏷️ **品牌套件。** 你的 logo、主色、字体以及片头 / 片尾卡。
- ✏️ **无需重新录制即可编辑。** 在 `timeline.edit.json` 中修改字幕、镜头或卡片，再基于已保存的录制重新渲染。
- 🚀 **Diff → 发布。** `launch` 读取本地 git diff，录制新增的按钮或页面，并起草一套发布素材（变更日志、PR 文案、社交平台帖子）。不会发布任何内容。
- ⚙️ **GitHub Actions。** 一个工作流会在每次推送和拉取请求时录制并渲染演示视频。
- 🔒 **本地运行，结果可复现。** Playwright + Python + ffmpeg。不使用云端渲染，不需要 API Key。

## 为什么选它

大多数演示视频 skill 止步于*“带推拉和字幕的屏幕录制”*。动态图形风格的发布视频 skill 看起来很高级，但它们是把界面重新做成动画，而不是展示真实产品。

**walkthrough-video = 真实产品录制 × 发布会级包装。** 只需录制一次，之后就能用任意模板、比例或语言完成这条录制的包装，无需再次运行应用。

## 安装

walkthrough-video 是一个 Agent Skill。先把它安装到你使用的 AI 编程工具中，再安装一次它的运行依赖。

### 1. 把 skill 添加到你的 AI 编程工具

**使用 skills CLI（推荐）。** 一条命令即可用于 Codex、Claude Code、Cursor 等智能体。它会找到本仓库根目录的 `SKILL.md`，让你选择要安装到哪些工具、是安装到当前项目还是全局，然后复制整个 skill 文件夹：

```bash
npx skills add kstd123/walkthrough-video
```

如果想跳过交互式提问，可以直接指定工具和作用范围：

```bash
npx skills add kstd123/walkthrough-video -a codex          # Codex, this project
npx skills add kstd123/walkthrough-video -a claude-code    # Claude Code, this project
npx skills add kstd123/walkthrough-video -a cursor         # Cursor, this project
npx skills add kstd123/walkthrough-video -a codex -a claude-code -a cursor   # several tools at once
npx skills add kstd123/walkthrough-video -a claude-code -g # -g installs globally for your user
```

**手动安装。** 把整个仓库克隆到你所用工具的 skills 目录。这个 skill 会运行与 `SKILL.md` 同级的 `scripts/`、`templates/`、`references/`、`examples/` 和 `assets/` 文件夹，所以只复制 `SKILL.md` 是不够的。

```bash
git clone https://github.com/kstd123/walkthrough-video <skills-dir>/walkthrough-video
```

| AI 编程工具 | 项目级 skills 目录（`<skills-dir>`） | 全局 skills 目录（`<skills-dir>`） |
| --- | --- | --- |
| Codex | `.agents/skills/` | `~/.agents/skills/` |
| Claude Code | `.claude/skills/` | `~/.claude/skills/` |
| Cursor | `.agents/skills/` 或 `.cursor/skills/` | `~/.agents/skills/` 或 `~/.cursor/skills/` |
| Gemini CLI | `.agents/skills/` 或 `.gemini/skills/` | `~/.agents/skills/` 或 `~/.gemini/skills/` |
| GitHub Copilot | `.agents/skills/`、`.github/skills/` 或 `.claude/skills/` | `~/.agents/skills/` 或 `~/.copilot/skills/` |
| OpenCode | `.opencode/skills/`、`.agents/skills/` 或 `.claude/skills/` | `~/.config/opencode/skills/`、`~/.agents/skills/` 或 `~/.claude/skills/` |

例如，在某个项目中为 Codex 安装：`git clone https://github.com/kstd123/walkthrough-video .agents/skills/walkthrough-video`。Codex、Cursor、Gemini CLI、GitHub Copilot 和 OpenCode 都会读取 `.agents/skills/`，所以在这里放一份就能供多个工具使用。

### 2. 安装运行依赖

在已安装的 skill 文件夹中运行以下命令（例如 `.agents/skills/walkthrough-video` 或 `~/.claude/skills/walkthrough-video`）：

```bash
cd <skills-dir>/walkthrough-video
npm install
npx playwright install chromium
pip install numpy pillow      # Python 3.9+
ffmpeg -version               # ffmpeg/ffprobe must be on PATH (macOS: brew install ffmpeg, Debian/Ubuntu: sudo apt install ffmpeg)
```

需要 Node.js 18+。你也可以不借助任何智能体，直接在普通克隆中运行 CLI。如需配音，请安装 edge-tts（`uv tool install edge-tts` 或 `pip install edge-tts`）。

试试内置示例：

```bash
node scripts/cli.mjs run examples/lumo-tasks/storyboard.json --template keynote-minimal --out out/example --frames
```

## 更多命令

<details>
<summary><b>从分镜开始</b></summary>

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
<summary><b>带配音、配乐、品牌和 GIF 的精修导出</b></summary>

```bash
node scripts/cli.mjs render --capture out/auto/capture --template gradient-launch \
  --polish --spotlight --voice --music --brand examples/brand/brand-kit.json --gif --webp --max-size 5MB --out out/auto/hero

# Same recording, Chinese captions and a Chinese voice (no re-recording)
node scripts/cli.mjs render --capture out/auto/capture --template gradient-launch --lang zh --polish --voice --out out/auto/hero-zh.mp4
```

`--polish` 会同时开启弹簧镜头、边缘保护、毛玻璃窗口外观、关键词字幕和音效。精修选项默认关闭。

</details>

<details>
<summary><b>无需重新录制即可修改字幕和镜头</b></summary>

每次录制都会写出 `<out>/timeline.edit.json`，它是一份可编辑的描述文件，记录每一步的字幕、镜头和场景文字、片头 / 片尾卡以及全局镜头设置。

```bash
node scripts/cli.mjs edit demo-out/timeline.edit.json --template keynote-minimal --out demo-out
```

重新渲染会跳过浏览器，但渲染帧仍然需要时间（一段 1080p 视频约一分钟）。字段说明：[references/timeline.md](references/timeline.md)。

</details>

<details>
<summary><b>语言、格式和隐私打码</b></summary>

```bash
# GIF + WebP kept under 5 MB, three languages from one recording
node scripts/cli.mjs render --capture demo-out/capture --gif --webp --max-size 5MB --lang zh,en,ja --out demo-out/langs

# Privacy demo: emails, phone numbers and keys are blurred automatically
node scripts/cli.mjs run examples/lumo-privacy/storyboard.json --out demo-out/privacy
```

工具没有内置翻译模型：`--translations`、`--translate-cmd` 钩子和内置短语表都未覆盖的文字会保留源语言。参见 [references/distribution.md](references/distribution.md)。

</details>

<details>
<summary><b>品牌套件</b></summary>

```bash
node scripts/cli.mjs run examples/lumo-tasks/storyboard.json --brand examples/brand/brand-kit.json --out demo-out --frames
```

参见 [examples/brand/brand-kit.json](examples/brand/brand-kit.json) 和 [references/brand-kit.md](references/brand-kit.md)。

</details>

<details>
<summary><b>根据 git diff 介绍新增的按钮或页面</b></summary>

```bash
node scripts/cli.mjs launch --url http://127.0.0.1:3000 --serve "npm run dev" --repo /path/to/app --diff HEAD~1..HEAD --out launch-out --template gradient-launch --gif
```

`launch` 读取本地 diff（`--diff`、`--base`、`--staged`、`--working`，或用 `--pr` 指定本地可用的 PR），找出新增的按钮、对话框和页面，录制一段聚焦于它们的简短 “What's new” 视频，并写出 `launch-pack.md`，其中包含变更日志、PR 文案、X 帖子（英文 + 中文）、社交平台草稿和 README 片段。全程在本地运行，不会发布任何内容。参见 [references/diff-launch.md](references/diff-launch.md)。

</details>

<details>
<summary><b>CI：UI 改动时刷新演示视频</b></summary>

[.github/workflows/demo-video.yml](.github/workflows/demo-video.yml) 会安装 Node、Chromium、Python 和 ffmpeg，录制分镜（除非修改了 `STORYBOARD`，否则使用 `examples/lumo-tasks/storyboard.json`），检查每一步是否成功，并把 MP4、封面图、QA 帧和 `timeline.edit.json` 作为 `demo-video` 构件上传。它会在推送到 `main` 时、拉取请求时以及手动触发时运行。

</details>

## 工作原理

1. **规划。** `auto` 将你的句子与页面上可见的标签进行匹配，或者由 `explore` / 你自己编写分镜。
2. **录制**（`scripts/record.mjs`）：在 Chromium 中操作应用，以 30 fps、2 倍清晰度捕获屏幕录制，并写出 `timeline.json`，其中包含光标位置、点击、目标区域、检测到的对话框、字幕和场景标记。
3. **渲染**（`scripts/render.py`）：合成每一帧输出画面（背景、窗口边框、镜头推拉、光标和波纹、字幕、卡片、转场），应用智能剪辑加速，然后用 ffmpeg 编码为 H.264 MP4，可选带音频，也可输出 GIF 或 WebP。

## 限制

- 仅支持 Chromium 中的 Web 应用。
- 无法捕获原生 `<select>` 弹出列表和操作系统对话框。
- 镜头运动基于启发式规则；请检查 QA 帧。
- 自动生成的分镜只是草稿，需要人工检查。
- `auto` 依靠标签匹配规划步骤，不调用大模型；说法比较绕时，可能会有步骤被标记为待确认。
- 配音时画面会停留等待一句旁白读完，因此带配音的视频更长。
- 关键词高亮对英文是自动的；中文字幕需要显式指定 `keywords`。

## 文档

| 主题 | 文件 |
| --- | --- |
| 智能体说明 | [SKILL.md](SKILL.md) |
| 网址 + 一句话、智能剪辑加速、重跑 | [references/p0-auto-trim.md](references/p0-auto-trim.md) |
| 分镜格式 | [references/storyboard.md](references/storyboard.md) |
| 模板 | [references/templates.md](references/templates.md) |
| 可编辑时间线（`edit` / `rerun`） | [references/timeline.md](references/timeline.md) |
| GIF / WebP、语言、隐私打码 | [references/distribution.md](references/distribution.md) |
| 品牌套件 | [references/brand-kit.md](references/brand-kit.md) |
| Diff → 发布 | [references/diff-launch.md](references/diff-launch.md) |

## 许可证

MIT。参见 [LICENSE](LICENSE)。音效来源：[assets/sfx/NOTICE](assets/sfx/NOTICE)。
