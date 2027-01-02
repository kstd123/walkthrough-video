<div align="center">
<a name="readme-top"></a>

# <img src="https://raw.githubusercontent.com/kstd123/walkthrough-video/919d3dded992a58a0702e61a89eedc636170c989/showcase/v2/mark.svg" alt="" width="34" align="absmiddle"> walkthrough-video

**一句话，生成一条电影感产品演示视频。**<br>
自动操作、智能运镜、精准字幕、真实音效。<br>
从网页到移动端，把你的产品交给 AI，剩下的交给镜头。

[![稳定版 V5.0.0 · WebCodecs](https://img.shields.io/badge/V5.0.0-WebCodecs-6554EF)](#install)
[![WebCodecs CI](https://github.com/kstd123/walkthrough-video/actions/workflows/webcodecs.yml/badge.svg?branch=main)](https://github.com/kstd123/walkthrough-video/actions/workflows/webcodecs.yml)
[![MIT](https://img.shields.io/badge/license-MIT-23976A)](LICENSE)

**[在线成品墙](https://kstd123.github.io/walkthrough-video/)**　·　[看样片](#showcase)　·　[立即安装](#安装)　·　[文档](#文档)<br>
<sub>[English](README.md) · **简体中文** · [日本語](README.ja.md) · [Deutsch](README.de.md)</sub>

<a href="examples/source-tutorial/README.md#zh-cn">
  <picture>
    <source media="(prefers-reduced-motion: reduce)" srcset="docs/previews/zh-CN-still.webp">
    <img width="100%" src="docs/previews/zh-CN.webp" alt="左侧是 Lumo 网页新建并搜索任务，右侧是 iOS 和 Android 筛选未读消息的源码演示。">
  </picture>
</a>

**V4.1 · 网页实录（1080p60）与免设备 iOS/Android 源码教程（4K60）**<br>
**[▶ 打开在线有声成品墙](https://kstd123.github.io/walkthrough-video/)**　·　**[▶ 4K60 iOS Studio 样片（v4.1.0）](https://github.com/kstd123/walkthrough-video/releases/download/v4.1.0/studio-ios-lumo-4k60-en.mp4)**　·　[在本地生成四条完整样片](examples/source-tutorial/README.md#zh-cn)

</div>

<a name="showcase"></a><a name="案例展示"></a>

## V5 新功能

给出网址和目标，Agent 会[录制操作并验证结果](skill/references/production.md)。一次录制可导出四种语言，支持本地配音。[预览 PR 变更](action/README.md) · [查看百分制评测标准](docs/benchmark.md)

## Lumo 样片

网页横竖屏来自同一次录制。移动端根据 [Swift](examples/mobile/ios/Lumo.swift) 和 [Java](examples/mobile/android/LumoActivity.java) 源码重建了点击 Filter 筛选未读消息的过程。

**完整视频** · 网页以可变帧率采集，合成为 1080p60；移动端按 4K60 渲染。上方为 10 帧/秒的静音预览，点击[在线有声成品墙](https://kstd123.github.io/walkthrough-video/)或下方精选案例，即可观看带鼠标点击与 Topre 静电容打字声的 60 帧原片。

### 精选真实网页应用实拍（1080p60 有声版）

<table>
  <tr>
    <td align="center" valign="top" width="33%">
      <a href="https://raw.githubusercontent.com/kstd123/walkthrough-video/919d3dded992a58a0702e61a89eedc636170c989/showcase/saas/02-grafana-play.mp4"><img src="https://raw.githubusercontent.com/kstd123/walkthrough-video/919d3dded992a58a0702e61a89eedc636170c989/showcase/saas/previews/02-grafana-play.webp" alt="Grafana Play"><br><b>▶ Grafana Play</b></a><br>
      <sub>深色监控看板 · 0:19</sub>
    </td>
    <td align="center" valign="top" width="33%">
      <a href="https://raw.githubusercontent.com/kstd123/walkthrough-video/919d3dded992a58a0702e61a89eedc636170c989/showcase/saas/04-excalidraw-whiteboard.mp4"><img src="https://raw.githubusercontent.com/kstd123/walkthrough-video/919d3dded992a58a0702e61a89eedc636170c989/showcase/saas/previews/04-excalidraw-whiteboard.webp" alt="Excalidraw"><br><b>▶ Excalidraw</b></a><br>
      <sub>协作白板 + 打字 · 0:28</sub>
    </td>
    <td align="center" valign="top" width="33%">
      <a href="https://raw.githubusercontent.com/kstd123/walkthrough-video/919d3dded992a58a0702e61a89eedc636170c989/showcase/saas/03-hoppscotch-api.mp4"><img src="https://raw.githubusercontent.com/kstd123/walkthrough-video/919d3dded992a58a0702e61a89eedc636170c989/showcase/saas/previews/03-hoppscotch-api.webp" alt="Hoppscotch"><br><b>▶ Hoppscotch</b></a><br>
      <sub>API 请求 + JSON · 0:18</sub>
    </td>
  </tr>
</table>

<details>
<summary><b>V2 历史样片 · Lumo 与六款网页产品</b></summary>

[![在 Lumo 里新建并搜索任务，横屏和竖屏镜头同步跟随点击、输入和搜索结果。](https://raw.githubusercontent.com/kstd123/walkthrough-video/1a6c365b917eb48251082a3a2156282a893cb543/lumo/zh-CN/lumo.webp)](https://raw.githubusercontent.com/kstd123/walkthrough-video/1a6c365b917eb48251082a3a2156282a893cb543/lumo/zh-CN/lumo-16x9.mp4)

**[▶ 横屏 16:9](https://raw.githubusercontent.com/kstd123/walkthrough-video/1a6c365b917eb48251082a3a2156282a893cb543/lumo/zh-CN/lumo-16x9.mp4)**　·　**[▶ 竖屏 9:16](https://raw.githubusercontent.com/kstd123/walkthrough-video/1a6c365b917eb48251082a3a2156282a893cb543/lumo/zh-CN/lumo-9x16.mp4)**<br>
<sub>V2 · Lumo Tasks · 同一次录制 · 18 秒 · 1080p60 有声版</sub>

六款应用，均用 V2 原生模式实录。点击预览，观看带音效的 1080p60 完整视频。

<table>
  <tr>
    <td align="center" valign="top" width="50%">
      <a href="https://raw.githubusercontent.com/kstd123/walkthrough-video/919d3dded992a58a0702e61a89eedc636170c989/showcase/saas/02-grafana-play.mp4"><img src="https://raw.githubusercontent.com/kstd123/walkthrough-video/919d3dded992a58a0702e61a89eedc636170c989/showcase/saas/previews/02-grafana-play.webp" alt="切换时间范围"><br><b>▶ Grafana Play</b></a><br>
      <sub>切换时间范围 · 0:19</sub>
    </td>
    <td align="center" valign="top" width="50%">
      <a href="https://raw.githubusercontent.com/kstd123/walkthrough-video/919d3dded992a58a0702e61a89eedc636170c989/showcase/saas/04-excalidraw-whiteboard.mp4"><img src="https://raw.githubusercontent.com/kstd123/walkthrough-video/919d3dded992a58a0702e61a89eedc636170c989/showcase/saas/previews/04-excalidraw-whiteboard.webp" alt="连接两个节点"><br><b>▶ Excalidraw</b></a><br>
      <sub>连接两个节点 · 0:28</sub>
    </td>
  </tr>
  <tr>
    <td align="center" valign="top" width="50%">
      <a href="https://raw.githubusercontent.com/kstd123/walkthrough-video/919d3dded992a58a0702e61a89eedc636170c989/showcase/saas/03-hoppscotch-api.mp4"><img src="https://raw.githubusercontent.com/kstd123/walkthrough-video/919d3dded992a58a0702e61a89eedc636170c989/showcase/saas/previews/03-hoppscotch-api.webp" alt="查看 JSON 响应"><br><b>▶ Hoppscotch</b></a><br>
      <sub>查看 JSON 响应 · 0:18</sub>
    </td>
    <td align="center" valign="top" width="50%">
      <a href="https://raw.githubusercontent.com/kstd123/walkthrough-video/919d3dded992a58a0702e61a89eedc636170c989/showcase/saas/01-plausible-analytics.mp4"><img src="https://raw.githubusercontent.com/kstd123/walkthrough-video/919d3dded992a58a0702e61a89eedc636170c989/showcase/saas/previews/01-plausible-analytics.webp" alt="按来源筛选流量"><br><b>▶ Plausible</b></a><br>
      <sub>按来源筛选流量 · 0:20</sub>
    </td>
  </tr>
  <tr>
    <td align="center" valign="top" width="50%">
      <a href="https://raw.githubusercontent.com/kstd123/walkthrough-video/919d3dded992a58a0702e61a89eedc636170c989/showcase/saas/05-github-issues.mp4"><img src="https://raw.githubusercontent.com/kstd123/walkthrough-video/919d3dded992a58a0702e61a89eedc636170c989/showcase/saas/previews/05-github-issues.webp" alt="搜索并打开 Issue"><br><b>▶ GitHub Issues</b></a><br>
      <sub>搜索并打开 Issue · 0:20</sub>
    </td>
    <td align="center" valign="top" width="50%">
      <a href="https://raw.githubusercontent.com/kstd123/walkthrough-video/919d3dded992a58a0702e61a89eedc636170c989/showcase/saas/06-tailwind-play.mp4"><img src="https://raw.githubusercontent.com/kstd123/walkthrough-video/919d3dded992a58a0702e61a89eedc636170c989/showcase/saas/previews/06-tailwind-play.webp" alt="实时预览按钮"><br><b>▶ Tailwind Play</b></a><br>
      <sub>实时预览按钮 · 0:23</sub>
    </td>
  </tr>
</table>

</details>

<a name="six-templates-one-capture"></a><a name="六套模板一次录制"></a>
<details>
<summary><b>同一次录制，六套模板 · V2 · 60 fps</b></summary>

[![同一个 Lumo 任务在六套 V2 模板中的横屏、竖屏和方形效果。点击查看大图。](https://raw.githubusercontent.com/kstd123/walkthrough-video/919d3dded992a58a0702e61a89eedc636170c989/showcase/previews/templates.webp)](https://raw.githubusercontent.com/kstd123/walkthrough-video/919d3dded992a58a0702e61a89eedc636170c989/showcase/contact-sheet.png)

**16:9**　[Keynote Minimal](https://raw.githubusercontent.com/kstd123/walkthrough-video/919d3dded992a58a0702e61a89eedc636170c989/showcase/keynote-minimal_16x9.mp4) · [Gradient Launch](https://raw.githubusercontent.com/kstd123/walkthrough-video/919d3dded992a58a0702e61a89eedc636170c989/showcase/gradient-launch_16x9.mp4) · [Dark Devtool](https://raw.githubusercontent.com/kstd123/walkthrough-video/919d3dded992a58a0702e61a89eedc636170c989/showcase/dark-devtool_16x9.mp4) · [Editorial Warm](https://raw.githubusercontent.com/kstd123/walkthrough-video/919d3dded992a58a0702e61a89eedc636170c989/showcase/editorial-warm_16x9.mp4) · [Material Light](https://raw.githubusercontent.com/kstd123/walkthrough-video/919d3dded992a58a0702e61a89eedc636170c989/showcase/material-light_16x9.mp4)<br>
**9:16**　[Social Vertical](https://raw.githubusercontent.com/kstd123/walkthrough-video/919d3dded992a58a0702e61a89eedc636170c989/showcase/social-vertical_9x16.mp4)<br>
**1:1**　[Keynote Minimal](https://raw.githubusercontent.com/kstd123/walkthrough-video/919d3dded992a58a0702e61a89eedc636170c989/showcase/aspects/keynote-minimal_1x1.mp4) · [Gradient Launch](https://raw.githubusercontent.com/kstd123/walkthrough-video/919d3dded992a58a0702e61a89eedc636170c989/showcase/aspects/gradient-launch_1x1.mp4)

</details>

<a name="quick-start"></a><a name="快速开始"></a><a name="install"></a>

## 安装

已安装 Node.js 22.20+、npm 和 Git 时，一条命令即可安装。首次使用会从 [GitHub Releases](https://github.com/kstd123/walkthrough-video/releases/tag/v5.0.0) 下载 CLI，校验通过后缓存到本机。

```sh
npx --yes skills@1.12.2 add kstd123/walkthrough-video
```

按提示选择 Codex、Claude Code 或 Cursor。想跨项目使用，选择 **Global**。新开一个会话，试试自带的示例。

<details>
<summary>从源码安装，或直接用命令行体验</summary>

没有 Node 时，下载并解压 [Skill 安装包](https://github.com/kstd123/walkthrough-video/releases/download/v5.0.0/walkthrough-video-skill-5.0.0.zip)。在 macOS 或 Linux 运行 `sh install.command`，Windows 运行 `.\walkthrough.cmd --install-skill`。启动器会下载便携版 Node 并校验哈希。

```sh
git clone --depth 1 --branch v5.0.0 https://github.com/kstd123/walkthrough-video.git
cd walkthrough-video
npm ci --ignore-scripts
npm run build
npm run link:skill
```

</details>

> 用 `$walkthrough-video` 录制自带的 Lumo 示例，横屏和竖屏各一版，加上鼠标点击声和键盘声。

**换成自己的项目** · 「用 `$walkthrough-video` 打开 `http://localhost:3000`，新建任务『上线演示』，再搜索它。」

只想体验出片效果，执行到 `npm run build` 即可，再运行[终端示例](#more-commands)。

## Studio · V4

> 用 `$walkthrough-video` 把这个项目最近一次 Git 变更做成 4K 60 帧的竖屏演示，不启动 App。

Studio 从 iOS 或 Android 源码定位操作与结果，Agent 可根据源码补齐跨页面交互。无需手机、模拟器或移动 SDK。需要验证实际行为时，请使用下方实录流程。

用一句话让 Agent 生成[分步教程](skill/references/tutorial.md)。Agent 读取源码，追踪控件和状态变化，为当前请求重建界面。CLI 校验源码引用、生成镜头并导出模拟视频。

```sh
npm ci --ignore-scripts
npm run build
./walkthrough studio "演示这次变更，4K 60帧" --repo 项目路径 --base HEAD~1 --out out/studio
```

[一句话出片指南](skill/references/studio.md) · [通用教程与验证](docs/v4-tutorial.zh-CN.md) · [Lumo 双端实录对比](docs/v4-studio.zh-CN.md)

> **使用边界说明**：Studio 基于真实 Swift/Java 源码和 Git diff 进行界面仿真，适合在不启动 Xcode 或模拟器的情况下快速产出发版说明、PR 预览和功能教程。它不替代运行时验证；如需验收真实交互行为，请使用下方模拟器/真机实录流程。

## 手机 App 实录

> 用 `$walkthrough-video` 在 iPhone 模拟器录下这次 Git 改动新增的筛选功能，展示筛选前后，导出竖屏视频。

Agent 从 Diff 找到入口和预期结果，用已安装的测试 App 实录。结果没出现、功能对不上或找不到唯一控件时会停下来。默认保留完整手机画面，导出 1080×1920 视频，字幕和画幅可在录制后修改。

在解压后的安装包目录运行 `./walkthrough mobile doctor` 检查环境。iOS 需要 Mac 和完整 Xcode，Android 需要 ADB。两端模拟器已实录，真机适配已实现，仍待授权后上机验收。

[移动端方案](docs/v3.1-mobile.zh-CN.md) · [验证记录](docs/v3.1-validation.zh-CN.md) · [iOS 示例](examples/mobile/ios) · [Android 示例](examples/mobile/android)

## 定位对比

| | walkthrough-video | 手动录屏美化工具（如 Screen Studio） | 代码驱动视频框架（如 Remotion） |
| --- | --- | --- | --- |
| **工作流** | 一句话或 Git diff，由 AI Agent 自动执行 | 人工操作录屏 + 手动剪辑 | 手写 React 组件与动画代码 |
| **UI 变更后** | 本地一键重跑或直接重导，无需重录 | 需重新人工录屏 | 需改代码后重新渲染 |
| **移动端 Git diff 演示** | 支持免设备从 Swift/Java 源码直出 4K60 + 模拟器实录 | 需外接真机或模拟器投屏 | 需用 React 手动还原界面 |
| **平台与协议** | macOS / Windows / Linux · **MIT**（免费商用） | 仅 macOS · 付费软件 | 跨平台 · 超过 3 人公司需商业授权 |

## 功能

<table>
  <tr>
    <td valign="top" width="50%"><b>🎯 自动运镜</b><br>镜头从「新建」移到表单，保存后停在新任务上。</td>
    <td valign="top" width="50%"><b>🎧 同步音效</b><br>压缩空闲时间，按操作同步点击声和 Topre 键盘声。</td>
  </tr>
  <tr>
    <td valign="top" width="50%"><b>📐 三种画幅</b><br>六套模板可选，同一段素材能导出横屏、方形和竖屏。</td>
    <td valign="top" width="50%"><b>✂️ 改片不用重录</b><br>在本地预览里调整字幕、缩放和停留时间。</td>
  </tr>
</table>

## 网页录制模式

**只给网址就能出片** · 在已构建的开发版目录运行 `./walkthrough "https://example.org/product"`，换成你的公开网址。程序会自动选择只读操作、预演、实录并核对结果。无需目标产品源码。[使用方法与限制](skill/references/guide.zh-CN.md#只给网址出片)。

两种模式都使用隔离的浏览器配置。`auto` 可在首次操作前切换到标准模式。

| 模式 | 默认输出与录制条件 |
| --- | --- |
| `standard` | **1080p30** · 后台录制网页，无需屏幕录制权限。 |
| `native` | **1080p60** · 在 macOS 15+ 或 Windows x64 上录制专用窗口。需要对应的原生组件、图形支持、亮屏和录屏权限。原生组件需[从源码构建](packages/NATIVE.md)。 |

导出前会检测浏览器支持的编码格式。如果 MP4 所需的 H.264 或 AAC 不可用，自动模式可以改用 WebM 和 Opus。请使用测试数据，分享前复查成片，保留原始帧和离线编辑器供自己使用。

## 文档

<a name="more-commands"></a><a name="更多命令"></a>
<details>
<summary><b>在终端录制示例并更换模板</b></summary>

```sh
node packages/cli/dist/cli.mjs demo --mode standard --sfx --aspect 16:9,9:16 --out out/lumo
```

在 `out/lumo` 里打开视频和独立 HTML 编辑器。复用同一份录制素材，试着换套模板再导出方形视频。

```sh
node packages/cli/dist/cli.mjs edit out/lumo/timeline.edit.json --template keynote-minimal --sfx --aspect 1:1 --out out/revised
```

</details>

[中文指南](skill/references/guide.zh-CN.md) · [分镜写法](skill/references/storyboard.md) · [PR 自动演示](action/README.md) · [样片播放页源码](docs/index.html) · [MCP](docs/architecture.md#mcp-over-stdio) · [Docker](docker/README.md) · [SKILL.md](skill/SKILL.md)

---

<div align="center">

[MIT](LICENSE) · [音效来源](packages/cli/assets/sfx/NOTICE) · [↑ 回到顶部](#readme-top)

</div>
