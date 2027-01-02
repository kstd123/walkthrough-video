<div align="center">
<a name="readme-top"></a>

# <img src="https://raw.githubusercontent.com/kstd123/walkthrough-video/919d3dded992a58a0702e61a89eedc636170c989/showcase/v2/mark.svg" alt="" width="34" align="absmiddle"> walkthrough-video

**ひと言で、映画のような製品デモを。**<br>
自動操作、見せ場を捉えるカメラワーク、ぴたりと合う字幕、リアルな効果音。<br>
Web からモバイルまで、デモは AI に、演出はカメラにおまかせ。

[![安定版 V5.0.0 · WebCodecs](https://img.shields.io/badge/V5.0.0-WebCodecs-6554EF)](#install)
[![WebCodecs CI](https://github.com/kstd123/walkthrough-video/actions/workflows/webcodecs.yml/badge.svg?branch=main)](https://github.com/kstd123/walkthrough-video/actions/workflows/webcodecs.yml)
[![MIT](https://img.shields.io/badge/license-MIT-23976A)](LICENSE)

**[オンラインギャラリー](https://kstd123.github.io/walkthrough-video/)**　·　[作例](#showcase)　·　[インストール](#インストール)　·　[ドキュメント](#ドキュメント)<br>
<sub>[English](README.md) · [简体中文](README.zh-CN.md) · **日本語** · [Deutsch](README.de.md)</sub>

<a href="examples/source-tutorial/README.md#ja">
  <picture>
    <source media="(prefers-reduced-motion: reduce)" srcset="docs/previews/ja-still.webp">
    <img width="100%" src="docs/previews/ja.webp" alt="Web でタスクを作成して検索し、iOS と Android で未読メッセージを絞り込む Lumo のデモ。">
  </picture>
</a>

**V4.1 · Web 実録（1080p60）と端末不要の iOS・Android ソース動画（4K60）**<br>
**[▶ 音声付きギャラリーを開く](https://kstd123.github.io/walkthrough-video/)**　·　**[▶ 4K60 iOS Studio サンプル（v4.1.0）](https://github.com/kstd123/walkthrough-video/releases/download/v4.1.0/studio-ios-lumo-4k60-en.mp4)**　·　[4 本の動画をローカルで作成](examples/source-tutorial/README.md#ja)

</div>

<a name="showcase"></a><a name="ショーケース"></a>

## V5 の新機能

URL と目的を伝えると、エージェントが[操作を録画して結果を確認](skill/references/production.md)します。1 回の録画から 4 言語で書き出せ、ローカル音声でナレーションを追加できます。[PR プレビュー](action/README.md) · [100 点満点の評価基準](docs/benchmark.md)

## Lumo の作例

Web の横長と縦長の動画には、同じ録画を使っています。モバイル版では [Swift](examples/mobile/ios/Lumo.swift) と [Java](examples/mobile/android/LumoActivity.java) のコードから、Filter をタップして未読メッセージを絞り込む操作を再現しました。

**書き出し** · Web は可変フレームレートの録画から 1080p60 に合成し、モバイル版は 4K60 で描画します。上のプレビューは無音の 10 fps です。

<details>
<summary><b>V2 アーカイブ · Lumo と 6 つの Web アプリ</b></summary>

[![Lumo でタスクを作成して検索する様子を、横長と縦長の動画で同時に再生。どちらも操作に合わせてカメラが移動します。](https://raw.githubusercontent.com/kstd123/walkthrough-video/1a6c365b917eb48251082a3a2156282a893cb543/lumo/ja/lumo.webp)](https://raw.githubusercontent.com/kstd123/walkthrough-video/1a6c365b917eb48251082a3a2156282a893cb543/lumo/ja/lumo-16x9.mp4)

**[▶ 横長 16:9](https://raw.githubusercontent.com/kstd123/walkthrough-video/1a6c365b917eb48251082a3a2156282a893cb543/lumo/ja/lumo-16x9.mp4)**　·　**[▶ 縦長 9:16](https://raw.githubusercontent.com/kstd123/walkthrough-video/1a6c365b917eb48251082a3a2156282a893cb543/lumo/ja/lumo-9x16.mp4)**<br>
<sub>V2 · Lumo Tasks · 18 秒 · 1080p60 MP4（音声付き）</sub>

6 つの Web アプリを V2 のネイティブモードで録画しました（1080p60）。各プレビューから音声付きの動画を開けます。

<table>
  <tr>
    <td align="center" valign="top" width="50%">
      <a href="https://raw.githubusercontent.com/kstd123/walkthrough-video/919d3dded992a58a0702e61a89eedc636170c989/showcase/saas/02-grafana-play.mp4"><img src="https://raw.githubusercontent.com/kstd123/walkthrough-video/919d3dded992a58a0702e61a89eedc636170c989/showcase/saas/previews/02-grafana-play.webp" alt="期間を変更"><br><b>▶ Grafana Play</b></a><br>
      <sub>期間を変更 · 0:19</sub>
    </td>
    <td align="center" valign="top" width="50%">
      <a href="https://raw.githubusercontent.com/kstd123/walkthrough-video/919d3dded992a58a0702e61a89eedc636170c989/showcase/saas/04-excalidraw-whiteboard.mp4"><img src="https://raw.githubusercontent.com/kstd123/walkthrough-video/919d3dded992a58a0702e61a89eedc636170c989/showcase/saas/previews/04-excalidraw-whiteboard.webp" alt="図形をつなぐ"><br><b>▶ Excalidraw</b></a><br>
      <sub>図形をつなぐ · 0:28</sub>
    </td>
  </tr>
  <tr>
    <td align="center" valign="top" width="50%">
      <a href="https://raw.githubusercontent.com/kstd123/walkthrough-video/919d3dded992a58a0702e61a89eedc636170c989/showcase/saas/03-hoppscotch-api.mp4"><img src="https://raw.githubusercontent.com/kstd123/walkthrough-video/919d3dded992a58a0702e61a89eedc636170c989/showcase/saas/previews/03-hoppscotch-api.webp" alt="JSON を確認"><br><b>▶ Hoppscotch</b></a><br>
      <sub>JSON を確認 · 0:18</sub>
    </td>
    <td align="center" valign="top" width="50%">
      <a href="https://raw.githubusercontent.com/kstd123/walkthrough-video/919d3dded992a58a0702e61a89eedc636170c989/showcase/saas/01-plausible-analytics.mp4"><img src="https://raw.githubusercontent.com/kstd123/walkthrough-video/919d3dded992a58a0702e61a89eedc636170c989/showcase/saas/previews/01-plausible-analytics.webp" alt="流入元を絞る"><br><b>▶ Plausible</b></a><br>
      <sub>流入元を絞る · 0:20</sub>
    </td>
  </tr>
  <tr>
    <td align="center" valign="top" width="50%">
      <a href="https://raw.githubusercontent.com/kstd123/walkthrough-video/919d3dded992a58a0702e61a89eedc636170c989/showcase/saas/05-github-issues.mp4"><img src="https://raw.githubusercontent.com/kstd123/walkthrough-video/919d3dded992a58a0702e61a89eedc636170c989/showcase/saas/previews/05-github-issues.webp" alt="Issue を検索"><br><b>▶ GitHub Issues</b></a><br>
      <sub>Issue を検索 · 0:20</sub>
    </td>
    <td align="center" valign="top" width="50%">
      <a href="https://raw.githubusercontent.com/kstd123/walkthrough-video/919d3dded992a58a0702e61a89eedc636170c989/showcase/saas/06-tailwind-play.mp4"><img src="https://raw.githubusercontent.com/kstd123/walkthrough-video/919d3dded992a58a0702e61a89eedc636170c989/showcase/saas/previews/06-tailwind-play.webp" alt="ボタンを作成"><br><b>▶ Tailwind Play</b></a><br>
      <sub>ボタンを作成 · 0:23</sub>
    </td>
  </tr>
</table>

</details>

<a name="six-templates-one-capture"></a><a name="6-つのテンプレート1-回の録画から"></a>
<details>
<summary><b>同じ録画を 6 種類のテンプレートで比較 · V2 · 60 fps</b></summary>

[![同じ Lumo のタスクを V2 の 6 種類のテンプレートで横長・縦長・正方形に編集した比較画像。クリックで拡大。](https://raw.githubusercontent.com/kstd123/walkthrough-video/919d3dded992a58a0702e61a89eedc636170c989/showcase/previews/templates.webp)](https://raw.githubusercontent.com/kstd123/walkthrough-video/919d3dded992a58a0702e61a89eedc636170c989/showcase/contact-sheet.png)

**16:9**　[Keynote Minimal](https://raw.githubusercontent.com/kstd123/walkthrough-video/919d3dded992a58a0702e61a89eedc636170c989/showcase/keynote-minimal_16x9.mp4) · [Gradient Launch](https://raw.githubusercontent.com/kstd123/walkthrough-video/919d3dded992a58a0702e61a89eedc636170c989/showcase/gradient-launch_16x9.mp4) · [Dark Devtool](https://raw.githubusercontent.com/kstd123/walkthrough-video/919d3dded992a58a0702e61a89eedc636170c989/showcase/dark-devtool_16x9.mp4) · [Editorial Warm](https://raw.githubusercontent.com/kstd123/walkthrough-video/919d3dded992a58a0702e61a89eedc636170c989/showcase/editorial-warm_16x9.mp4) · [Material Light](https://raw.githubusercontent.com/kstd123/walkthrough-video/919d3dded992a58a0702e61a89eedc636170c989/showcase/material-light_16x9.mp4)<br>
**9:16**　[Social Vertical](https://raw.githubusercontent.com/kstd123/walkthrough-video/919d3dded992a58a0702e61a89eedc636170c989/showcase/social-vertical_9x16.mp4)<br>
**1:1**　[Keynote Minimal](https://raw.githubusercontent.com/kstd123/walkthrough-video/919d3dded992a58a0702e61a89eedc636170c989/showcase/aspects/keynote-minimal_1x1.mp4) · [Gradient Launch](https://raw.githubusercontent.com/kstd123/walkthrough-video/919d3dded992a58a0702e61a89eedc636170c989/showcase/aspects/gradient-launch_1x1.mp4)

</details>

<a name="quick-start"></a><a name="クイックスタート"></a><a name="install"></a>

## インストール

Node.js 22.20 以降、npm、Git があれば、次のコマンドでインストールできます。初回起動時に [GitHub Releases](https://github.com/kstd123/walkthrough-video/releases/tag/v5.0.0) から CLI を取得し、検証後にキャッシュします。

```sh
npx --yes skills@1.12.2 add kstd123/walkthrough-video
```

Codex、Claude Code、Cursor から選んでください。複数のプロジェクトで使う場合は **Global** を選択します。新しいセッションでサンプルを試しましょう。

<details>
<summary>ソースからインストール、または CLI だけを試す</summary>

Node がない場合は[Skill ZIP](https://github.com/kstd123/walkthrough-video/releases/download/v5.0.0/walkthrough-video-skill-5.0.0.zip) をダウンロードして展開し、macOS と Linux では `sh install.command`、Windows では `.\walkthrough.cmd --install-skill` を実行します。起動時にポータブル版 Node を取得し、検証します。

```sh
git clone --depth 1 --branch v5.0.0 https://github.com/kstd123/walkthrough-video.git
cd walkthrough-video
npm ci --ignore-scripts
npm run build
npm run link:skill
```

</details>

> `$walkthrough-video` で Lumo Tasks のデモを横長と縦長で作って。クリック音とキー入力音も付けて。

**自分のアプリで試す** · 「`$walkthrough-video` で `http://localhost:3000` を開いて、『リリース準備』というタスクを作成してから検索する様子を録画して。」

CLI だけを試す場合は `npm run build` まで実行し、[ターミナルの使用例](#more-commands)へ進んでください。

## Studio · V4

> `$walkthrough-video` で、直近の Git 差分から新機能を紹介する縦型の 4K 動画を作成して。アプリは起動しないでください。

[Studio](skill/references/studio.md) は iOS と Android のソースコードから操作と結果を再構成します。ローカルビルド後に `./walkthrough studio "Show this change" --repo PATH --base HEAD~1 --out out/studio` を実行すると、実機やエミュレーターなしで 60 fps の動画を生成できます。実際の挙動は動作中のアプリで確認してください。

[操作ガイド](skill/references/tutorial.md)をエージェントに一文で依頼できます。エージェントがソースから画面と操作を再構成し、CLI が参照を確認してシミュレーション動画を生成します。

> **適用範囲**：Studio は Swift/Java の実ソースと Git 差分に基づくシミュレーションであり、Xcode やエミュレーターを起動せずにリリースノートや PR 紹介動画を素早く作る用途に適しています。実行時の挙動検証には下のシミュレーター録画を使用してください。

## モバイルアプリの録画

ZIP を展開して `./walkthrough mobile doctor` で環境を確認してください。Git の差分から新機能を特定し、テストアプリで操作結果を確認して録画します。Xcode の iOS シミュレータと ADB の Android エミュレータで動作を確認しました。実機での検証は未実施です。[英語ガイド](skill/references/mobile.md)

## 機能

<table>
  <tr>
    <td valign="top" width="50%"><b>🎯 自動ズーム</b><br>新規作成ボタンから入力欄へと寄り、保存したタスクが見える位置でカメラが止まります。</td>
    <td valign="top" width="50%"><b>🎧 操作音を同期</b><br>待ち時間を短くし、クリック音と東プレの打鍵音を操作に合わせます。</td>
  </tr>
  <tr>
    <td valign="top" width="50%"><b>📐 3 つの比率</b><br>6 種類のテンプレートから選んで、横長・正方形・縦長に書き出せます。</td>
    <td valign="top" width="50%"><b>✂️ 再録画は不要</b><br>ローカルのプレビューで字幕、ズーム、表示時間を調整し、再録画せずに 動画を書き出せます。</td>
  </tr>
</table>

## 録画モード

**URL だけでデモを作成** · ビルド済みの開発版で `./walkthrough "https://example.org/product"` の URL を公開ページのものに置き換えて実行します。ページから閲覧操作を選び、リハーサル後に録画して画面上の結果を確認します。[仕組みと制約](docs/url-walkthrough.md)。

どちらのモードも専用のブラウザプロファイルで録画します。`auto` では最初の操作前に標準モードに切り替えられます。

| モード | 既定の出力と録画の条件 |
| --- | --- |
| `standard` | **1080p30** · ブラウザをバックグラウンドで操作。画面収録の許可は不要です。 |
| `native` | **1080p60** · macOS 15 以降または Windows x64 の専用ウィンドウを録画します。対応するヘルパー、グラフィックス機能、点灯中の画面、録画権限が必要です。ヘルパーは[ソースからビルド](packages/NATIVE.md)してください。 |

ブラウザが H.264 または AAC に対応していない場合は、自動設定で MP4 から WebM と Opus に切り替えられます。テスト用のデータで録画し、共有前に動画を確認してください。録画素材とオフラインエディターは非公開にしてください。

## ドキュメント

<a name="more-commands"></a><a name="その他のコマンド"></a>
<details>
<summary><b>ターミナルでデモを録画し、テンプレートを変更する</b></summary>

```sh
node packages/cli/dist/cli.mjs demo --mode standard --sfx --aspect 16:9,9:16 --out out/lumo
```

`out/lumo` で動画と単体で開ける HTML エディターを確認できます。同じ録画から、別のテンプレートで正方形の動画も作れます。

```sh
node packages/cli/dist/cli.mjs edit out/lumo/timeline.edit.json --template keynote-minimal --sfx --aspect 1:1 --out out/revised
```

</details>

[ガイド（英語）](skill/references/guide.md) · [絵コンテ](skill/references/storyboard.md) · [PR 用アクション](action/README.md) · [ギャラリーのソース](docs/index.html) · [MCP](docs/architecture.md#mcp-over-stdio) · [Docker](docker/README.md) · [SKILL.md](skill/SKILL.md)

---

<div align="center">

[MIT](LICENSE) · [効果音の出典](packages/cli/assets/sfx/NOTICE) · [↑ ページ上部へ](#readme-top)

</div>
