<div align="center">
<a name="readme-top"></a>

# <img src="showcase/v2/mark.svg" alt="" width="34" align="absmiddle"> walkthrough-video

**ひと言で、Web アプリの操作をデモ動画に。**<br>
URL と操作を AI に伝えると、実際の Web アプリを録画し、横長と縦長の動画に仕上げます。

[![V2 · Apple Silicon](https://img.shields.io/badge/V2-Apple_Silicon-6554EF?logo=apple&logoColor=white)](#install)
[![macOS CI](https://github.com/kstd123/walkthrough-video/actions/workflows/v2-macos.yml/badge.svg?branch=main)](https://github.com/kstd123/walkthrough-video/actions/workflows/v2-macos.yml)
[![MIT](https://img.shields.io/badge/license-MIT-23976A)](LICENSE)

**[作例](#showcase)**　·　[インストール](#インストール)　·　[ドキュメント](#ドキュメント)<br>
<sub>[English](README.md) · [简体中文](README.zh-CN.md) · **日本語** · [Deutsch](README.de.md)</sub>

[![Lumo でタスクを作成して検索する様子を、横長と縦長の動画で同時に再生。どちらも操作に合わせてカメラが移動します。](showcase/v2/lumo.webp)](showcase/v2/lumo-16x9.mp4)

**[▶ 横長 16:9](showcase/v2/lumo-16x9.mp4)**　·　**[▶ 縦長 9:16](showcase/v2/lumo-9x16.mp4)**<br>
<sub>V2 · Lumo Tasks · 18 秒 · 1080p60 MP4（音声付き）</sub>

</div>

<a name="showcase"></a><a name="ショーケース"></a>

## 製品デモ

6 つの Web アプリを V2 のネイティブモードで録画しました（1080p60）。各プレビューから音声付きの動画を開けます。

<table>
  <tr>
    <td align="center" valign="top" width="50%">
      <a href="showcase/saas/02-grafana-play.mp4"><img src="showcase/saas/previews/02-grafana-play.webp" alt="期間を変更"><br><b>▶ Grafana Play</b></a><br>
      <sub>期間を変更 · 0:19</sub>
    </td>
    <td align="center" valign="top" width="50%">
      <a href="showcase/saas/04-excalidraw-whiteboard.mp4"><img src="showcase/saas/previews/04-excalidraw-whiteboard.webp" alt="図形をつなぐ"><br><b>▶ Excalidraw</b></a><br>
      <sub>図形をつなぐ · 0:28</sub>
    </td>
  </tr>
  <tr>
    <td align="center" valign="top" width="50%">
      <a href="showcase/saas/03-hoppscotch-api.mp4"><img src="showcase/saas/previews/03-hoppscotch-api.webp" alt="JSON を確認"><br><b>▶ Hoppscotch</b></a><br>
      <sub>JSON を確認 · 0:18</sub>
    </td>
    <td align="center" valign="top" width="50%">
      <a href="showcase/saas/01-plausible-analytics.mp4"><img src="showcase/saas/previews/01-plausible-analytics.webp" alt="流入元を絞る"><br><b>▶ Plausible</b></a><br>
      <sub>流入元を絞る · 0:20</sub>
    </td>
  </tr>
  <tr>
    <td align="center" valign="top" width="50%">
      <a href="showcase/saas/05-github-issues.mp4"><img src="showcase/saas/previews/05-github-issues.webp" alt="Issue を検索"><br><b>▶ GitHub Issues</b></a><br>
      <sub>Issue を検索 · 0:20</sub>
    </td>
    <td align="center" valign="top" width="50%">
      <a href="showcase/saas/06-tailwind-play.mp4"><img src="showcase/saas/previews/06-tailwind-play.webp" alt="ボタンを作成"><br><b>▶ Tailwind Play</b></a><br>
      <sub>ボタンを作成 · 0:23</sub>
    </td>
  </tr>
</table>

<a name="six-templates-one-capture"></a><a name="6-つのテンプレート1-回の録画から"></a>
<details>
<summary><b>同じ録画を 6 種類のテンプレートで比較 · V2 · 60 fps</b></summary>

[![同じ Lumo のタスクを V2 の 6 種類のテンプレートで横長・縦長・正方形に編集した比較画像。クリックで拡大。](showcase/previews/templates.webp)](showcase/contact-sheet.png)

**16:9**　[Keynote Minimal](showcase/keynote-minimal_16x9.mp4) · [Gradient Launch](showcase/gradient-launch_16x9.mp4) · [Dark Devtool](showcase/dark-devtool_16x9.mp4) · [Editorial Warm](showcase/editorial-warm_16x9.mp4) · [Material Light](showcase/material-light_16x9.mp4)<br>
**9:16**　[Social Vertical](showcase/social-vertical_9x16.mp4)<br>
**1:1**　[Keynote Minimal](showcase/aspects/keynote-minimal_1x1.mp4) · [Gradient Launch](showcase/aspects/gradient-launch_1x1.mp4)

</details>

<a name="quick-start"></a><a name="クイックスタート"></a><a name="install"></a>

## インストール

1. Apple シリコン搭載の Mac で[**ソース ZIP をダウンロード**](https://github.com/kstd123/walkthrough-video/archive/refs/heads/main.zip)し、解凍して `install.command` をダブルクリックします。Codex にスキルが追加され、実行環境とブラウザも自動で準備されます。
2. Codex で新しいセッションを開き、付属のデモを試します。

> `$walkthrough-video` で Lumo Tasks のデモを横長と縦長で作って。クリック音とキー入力音も付けて。

**自分のアプリで試す** · 「`$walkthrough-video` で `http://localhost:3000` を開いて、『リリース準備』というタスクを作成してから検索する様子を録画して。」

<details>
<summary><b>npx で Codex、Claude Code、Cursor にインストール</b></summary>

Node.js があれば、次のコマンドを実行して利用するエージェントを選びます。V2 の実行環境は初回利用時に自動で整います。

```sh
npx skills add kstd123/walkthrough-video
```

</details>

## 機能

<table>
  <tr>
    <td valign="top" width="50%"><b>🎯 自動ズーム</b><br>新規作成ボタンから入力欄へと寄り、保存したタスクが見える位置でカメラが止まります。</td>
    <td valign="top" width="50%"><b>🎧 操作音を同期</b><br>待ち時間を短くし、クリック音と東プレの打鍵音を操作に合わせます。</td>
  </tr>
  <tr>
    <td valign="top" width="50%"><b>📐 3 つの比率</b><br>6 種類のテンプレートから選んで、横長・正方形・縦長に書き出せます。</td>
    <td valign="top" width="50%"><b>✂️ 再録画は不要</b><br>ローカルのプレビューで字幕、ズーム、表示時間を調整し、再録画せずに MP4 を書き出せます。</td>
  </tr>
</table>

## 録画モード

どちらも専用の Chromium プロファイルを使います。既定の `auto` はネイティブ録画を優先し、最初の操作前に限り標準モードに切り替えます。

| モード | 既定の出力と録画の条件 |
| --- | --- |
| `standard` | **1080p30** · ブラウザをバックグラウンドで操作。画面収録の許可は不要です。 |
| `native` | **1080p60** · 専用ウィンドウを収録。macOS 15 以降、Metal、画面収録の許可が必要です。画面はオンにしてください。 |

ソース ZIP は Apple の公証を受けていません。ネイティブヘルパーのビルドには Xcode Command Line Tools が必要です。テストデータを使い、共有前に動画を確認してください。録画元の素材はローカルに保管します。

## ドキュメント

<a name="more-commands"></a><a name="その他のコマンド"></a>
<details>
<summary><b>ターミナルでデモを録画し、テンプレートを変更する</b></summary>

```sh
git clone --depth 1 https://github.com/kstd123/walkthrough-video.git
cd walkthrough-video
./walkthrough demo --mode standard --sfx \
  --aspect 16:9,9:16 --out out/lumo
```

`out/lumo` に動画、ポスター、ローカルプレビューが保存されます。同じ素材を別のテンプレートで書き出してみましょう。

```sh
./walkthrough edit out/lumo/timeline.edit.json \
  --template keynote-minimal --sfx --aspect 16:9,9:16 --out out/revised
```

</details>

[V2 ガイド（中国語）](references/v2.md) · [絵コンテ](references/storyboard.md) · [技術設計（中国語）](references/v2-design.md) · [SKILL.md](SKILL.md) · [V1 とその他の環境](references/legacy.md)

---

<div align="center">

[MIT](LICENSE) · [効果音の出典](assets/sfx/NOTICE) · [Remotion のライセンス](https://www.remotion.dev/docs/license) · [↑ ページ上部へ](#readme-top)

</div>
