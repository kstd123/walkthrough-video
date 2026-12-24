<div align="center">
<a name="readme-top"></a>

# <img src="showcase/v2/mark.svg" alt="" width="34" align="absmiddle"> walkthrough-video

**一句话，把网页操作变成产品演示视频。**<br>
告诉 AI 助手网址和要演示的操作。它会录下真实网页，自动运镜，一次录制就能导出横竖两版。

[![V2 · Apple Silicon](https://img.shields.io/badge/V2-Apple_Silicon-6554EF?logo=apple&logoColor=white)](#install)
[![macOS CI](https://github.com/kstd123/walkthrough-video/actions/workflows/v2-macos.yml/badge.svg?branch=main)](https://github.com/kstd123/walkthrough-video/actions/workflows/v2-macos.yml)
[![MIT](https://img.shields.io/badge/license-MIT-23976A)](LICENSE)

**[看样片](#showcase)**　·　[立即安装](#安装)　·　[文档](#文档)<br>
<sub>[English](README.md) · **简体中文** · [日本語](README.ja.md) · [Deutsch](README.de.md)</sub>

[![在 Lumo 里新建并搜索任务，横屏和竖屏镜头同步跟随点击、输入和搜索结果。](showcase/v2/lumo.webp)](showcase/v2/lumo-16x9.mp4)

**[▶ 横屏 16:9](showcase/v2/lumo-16x9.mp4)**　·　**[▶ 竖屏 9:16](showcase/v2/lumo-9x16.mp4)**<br>
<sub>V2 · Lumo Tasks · 同一次录制 · 18 秒 · 1080p60 有声版</sub>

</div>

<a name="showcase"></a><a name="案例展示"></a>

## 产品实录

六款应用，均用 V2 原生模式实录。点击预览，观看带音效的 1080p60 完整视频。

<table>
  <tr>
    <td align="center" valign="top" width="50%">
      <a href="showcase/saas/02-grafana-play.mp4"><img src="showcase/saas/previews/02-grafana-play.webp" alt="切换时间范围"><br><b>▶ Grafana Play</b></a><br>
      <sub>切换时间范围 · 0:19</sub>
    </td>
    <td align="center" valign="top" width="50%">
      <a href="showcase/saas/04-excalidraw-whiteboard.mp4"><img src="showcase/saas/previews/04-excalidraw-whiteboard.webp" alt="连接两个节点"><br><b>▶ Excalidraw</b></a><br>
      <sub>连接两个节点 · 0:28</sub>
    </td>
  </tr>
  <tr>
    <td align="center" valign="top" width="50%">
      <a href="showcase/saas/03-hoppscotch-api.mp4"><img src="showcase/saas/previews/03-hoppscotch-api.webp" alt="查看 JSON 响应"><br><b>▶ Hoppscotch</b></a><br>
      <sub>查看 JSON 响应 · 0:18</sub>
    </td>
    <td align="center" valign="top" width="50%">
      <a href="showcase/saas/01-plausible-analytics.mp4"><img src="showcase/saas/previews/01-plausible-analytics.webp" alt="按来源筛选流量"><br><b>▶ Plausible</b></a><br>
      <sub>按来源筛选流量 · 0:20</sub>
    </td>
  </tr>
  <tr>
    <td align="center" valign="top" width="50%">
      <a href="showcase/saas/05-github-issues.mp4"><img src="showcase/saas/previews/05-github-issues.webp" alt="搜索并打开 Issue"><br><b>▶ GitHub Issues</b></a><br>
      <sub>搜索并打开 Issue · 0:20</sub>
    </td>
    <td align="center" valign="top" width="50%">
      <a href="showcase/saas/06-tailwind-play.mp4"><img src="showcase/saas/previews/06-tailwind-play.webp" alt="实时预览按钮"><br><b>▶ Tailwind Play</b></a><br>
      <sub>实时预览按钮 · 0:23</sub>
    </td>
  </tr>
</table>

<a name="six-templates-one-capture"></a><a name="六套模板一次录制"></a>
<details>
<summary><b>同一次录制，六套模板 · V2 · 60 fps</b></summary>

[![同一个 Lumo 任务在六套 V2 模板中的横屏、竖屏和方形效果。点击查看大图。](showcase/previews/templates.webp)](showcase/contact-sheet.png)

**16:9**　[Keynote Minimal](showcase/keynote-minimal_16x9.mp4) · [Gradient Launch](showcase/gradient-launch_16x9.mp4) · [Dark Devtool](showcase/dark-devtool_16x9.mp4) · [Editorial Warm](showcase/editorial-warm_16x9.mp4) · [Material Light](showcase/material-light_16x9.mp4)<br>
**9:16**　[Social Vertical](showcase/social-vertical_9x16.mp4)<br>
**1:1**　[Keynote Minimal](showcase/aspects/keynote-minimal_1x1.mp4) · [Gradient Launch](showcase/aspects/gradient-launch_1x1.mp4)

</details>

<a name="quick-start"></a><a name="快速开始"></a><a name="install"></a>

## 安装

1. 在搭载 Apple 芯片的 Mac 上[**下载 ZIP**](https://github.com/kstd123/walkthrough-video/archive/refs/heads/main.zip)，解压后双击 `install.command`。它会为 Codex 安装 Skill，自动配置运行环境和浏览器。
2. 新建一个 Codex 会话，先试试自带的示例。

> 用 `$walkthrough-video` 录制自带的 Lumo 示例，横屏和竖屏各一版，加上鼠标点击声和键盘声。

**换成自己的项目** · 「用 `$walkthrough-video` 打开 `http://localhost:3000`，新建任务『上线演示』，再搜索它。」

<details>
<summary><b>用 npx 安装到 Codex、Claude Code 或 Cursor</b></summary>

已有 Node.js 时，运行下面的命令并选择目标工具。首次使用时会自动配置 V2 运行环境。

```sh
npx skills add kstd123/walkthrough-video
```

</details>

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

## 录制模式

两种模式都使用独立的 Chromium。默认 `auto` 优先选择原生模式，仅在首次操作前可切换到标准模式。

| 模式 | 默认输出与录制条件 |
| --- | --- |
| `standard` | **1080p30** · 后台录制网页，无需屏幕录制权限。 |
| `native` | **1080p60** · 只录专用窗口。需要 macOS 15 或更高版本、Metal、亮屏和屏幕录制权限。 |

ZIP 未经 Apple 公证。编译原生助手需要 Xcode 命令行工具。请使用测试数据，分享前检查成片，原始素材留在本地。

## 文档

<a name="more-commands"></a><a name="更多命令"></a>
<details>
<summary><b>在终端录制示例并更换模板</b></summary>

```sh
git clone --depth 1 https://github.com/kstd123/walkthrough-video.git
cd walkthrough-video
./walkthrough demo --mode standard --sfx \
  --aspect 16:9,9:16 --out out/lumo
```

在 `out/lumo` 查看成片、封面和本地预览。用同一段素材换个模板再导出。

```sh
./walkthrough edit out/lumo/timeline.edit.json \
  --template keynote-minimal --sfx --aspect 16:9,9:16 --out out/revised
```

</details>

[V2 使用指南](references/v2.md) · [分镜写法](references/storyboard.md) · [技术方案与验证](references/v2-design.md) · [SKILL.md](SKILL.md) · [V1 与其他平台](references/legacy.md)

---

<div align="center">

[MIT](LICENSE) · [音效来源](assets/sfx/NOTICE) · [Remotion 授权](https://www.remotion.dev/docs/license) · [↑ 回到顶部](#readme-top)

</div>
