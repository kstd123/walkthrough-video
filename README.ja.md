<div align="center">

[English](README.md) | [简体中文](README.zh-CN.md) | **日本語** | [Deutsch](README.de.md)

# walkthrough-video

**URL と一文を渡すだけで、そのまま公開できる製品デモ動画が完成します。**<br>実際のブラウザで本物のアプリを録画し、大手テック企業のローンチ映像のような仕上がりに。<br>UI が変わったら、一度再実行するだけで動画を更新できます。

[![License: MIT](https://img.shields.io/github/license/kstd123/walkthrough-video)](LICENSE) [![GitHub stars](https://img.shields.io/github/stars/kstd123/walkthrough-video?style=flat)](https://github.com/kstd123/walkthrough-video/stargazers) [![Claude Code skill](https://img.shields.io/badge/Claude%20Code-Agent%20Skill-D97757)](SKILL.md) [![Cursor skill](https://img.shields.io/badge/Cursor-Agent%20Skill-000000)](SKILL.md) [![Playwright](https://img.shields.io/badge/Playwright-Chromium-2EAD33)](https://playwright.dev/)

[![Hoppscotch demo video made with walkthrough-video](showcase/hero/hoppscotch-hero.gif)](showcase/saas/03-hoppscotch-api.mp4)

<sub>Hoppscotch を実際のサイトから録画し、<code>gradient-launch</code> テンプレートで仕上げたものです。<a href="showcase/saas/03-hoppscotch-api.mp4">音声付きの 1080p MP4 を見る ↗</a></sub>

</div>

```bash
# Install into your AI coding tool: the CLI lets you pick Codex, Claude Code, Cursor and more
npx skills add kstd123/walkthrough-video

# Set up the installed skill (path shown by the installer, e.g. .agents/skills/walkthrough-video)
cd .agents/skills/walkthrough-video && npm install && npx playwright install chromium
node scripts/cli.mjs auto --url http://127.0.0.1:3000 --task "Create a new task and search for launch"
```

**目次:** [クイックスタート](#クイックスタート) · [ショーケース](#ショーケース) · [6 つのテンプレート](#6-つのテンプレート1-回の録画から) · [機能](#機能) · [インストール](#インストール) · [その他のコマンド](#その他のコマンド) · [ドキュメント](#ドキュメント)

## クイックスタート

**1. URL + 一文 → 完成した動画**

```bash
node scripts/cli.mjs auto --url http://127.0.0.1:3000 --task "Create a new task and search for launch" \
  --serve "npm run dev" --template gradient-launch --out out/auto
```

`auto` は文（英語または中国語）を読み取り、ページ上に表示されているボタン、入力欄、リンクと照合して `storyboard.json` を書き出し、Chromium でその流れを録画して MP4 をレンダリングします。読み込み画面、ネットワーク待ち、操作のない間は自動的に早送りされます（`--no-trim` を付けると元のテンポを保ちます）。`--plan-only` を付けると、録画前に絵コンテを確認できます。

**2. UI が変わった？ 一度再実行すれば動画を更新**

```bash
node scripts/cli.mjs rerun out/auto/storyboard.json --out out/auto
```

`rerun` は同じ絵コンテでアプリを再度録画して新しい動画をレンダリングします。その際、字幕、ズーム、カード、ブランドに加えた編集は保持されます。いずれかのステップが動作しなくなった場合（たとえばセレクタ名が変わった場合）、失敗したステップを一覧表示し、終了コード 2 で終了します。

**3. 同じ録画で、別の見た目に**

```bash
node scripts/cli.mjs render --capture out/auto/capture --template social-vertical --aspect 9:16 --out out/auto
```

> `auto` はキーワードとページ上のラベルの照合によって計画を立て、LLM は使いません。そのため API キーは不要で、ローカルで動作します。言い回しが特殊な場合、ステップが `"uncertain": true` とマークされたまま残ることがあり、その場合はあなたかエージェントが修正する必要があります。また、自動生成される字幕は素朴な下書きなので、製品の利点を伝える表現に書き直すのがおすすめです。詳細: [references/p0-auto-trim.md](references/p0-auto-trim.md)

または、コーディングエージェントにこう頼むだけでも構いません:*「walkthrough-video を使って、私のアプリのデモ動画を作って。新しいタスクを作成して launch を検索する流れで。」*

## ショーケース

有名で公開アクセス可能な製品 6 つのプロモ用ウォークスルーです。いずれも実際のサイトから録画し、`--polish` のカメラワークとすりガラス風のウィンドウ枠、マウスクリック音、Topre キーボードのタイピング音を加えて 1920×1080 の MP4 に仕上げています。下のプレビューは無音の GIF です。クリックすると音声付きの完全な動画が開きます。

<table>
  <tr>
    <td align="center" width="50%"><a href="showcase/saas/01-plausible-analytics.mp4"><img src="showcase/saas/previews/01-plausible-analytics.gif" alt="Plausible Analytics walkthrough"></a><br><b><a href="https://plausible.io/plausible.io">Plausible Analytics</a></b> · <code>keynote-minimal</code><br><sub>期間を切り替え、流入元で絞り込み、指標をスクロール · 15.8 秒 · <a href="showcase/saas/01-plausible-analytics.mp4">MP4</a></sub></td>
    <td align="center" width="50%"><a href="showcase/saas/02-grafana-play.mp4"><img src="showcase/saas/previews/02-grafana-play.gif" alt="Grafana Play walkthrough"></a><br><b><a href="https://play.grafana.org/">Grafana Play</a></b> · <code>dark-devtool</code><br><sub>Kubernetes ダッシュボードを開き、時間範囲を変更し、ホバーしてスクロール · 15.2 秒 · <a href="showcase/saas/02-grafana-play.mp4">MP4</a></sub></td>
  </tr>
  <tr>
    <td align="center" width="50%"><a href="showcase/saas/03-hoppscotch-api.mp4"><img src="showcase/saas/previews/03-hoppscotch-api.gif" alt="Hoppscotch walkthrough"></a><br><b><a href="https://hoppscotch.io/">Hoppscotch</a></b> · <code>gradient-launch</code><br><sub>エンドポイントを入力し、Send をクリックして JSON レスポンスを確認 · 15.9 秒 · <a href="showcase/saas/03-hoppscotch-api.mp4">MP4</a></sub></td>
    <td align="center" width="50%"><a href="showcase/saas/04-excalidraw-whiteboard.mp4"><img src="showcase/saas/previews/04-excalidraw-whiteboard.gif" alt="Excalidraw walkthrough"></a><br><b><a href="https://excalidraw.com/">Excalidraw</a></b> · <code>editorial-warm</code><br><sub>2 つのボックスを描いてラベルを付け、矢印でつなぎ、ズームアウト · 24.8 秒 · <a href="showcase/saas/04-excalidraw-whiteboard.mp4">MP4</a></sub></td>
  </tr>
  <tr>
    <td align="center" width="50%"><a href="showcase/saas/05-github-issues.mp4"><img src="showcase/saas/previews/05-github-issues.gif" alt="Next.js GitHub Issues walkthrough"></a><br><b><a href="https://github.com/vercel/next.js/issues">Next.js GitHub Issues</a></b> · <code>material-light</code><br><sub>Issue を検索し、1 つ開いて議論をスクロール · 15.3 秒 · <a href="showcase/saas/05-github-issues.mp4">MP4</a></sub></td>
    <td align="center" width="50%"><a href="showcase/saas/06-tailwind-play.mp4"><img src="showcase/saas/previews/06-tailwind-play.gif" alt="Tailwind Play walkthrough"></a><br><b><a href="https://play.tailwindcss.com/">Tailwind Play</a></b> · <code>gradient-launch</code><br><sub>Tailwind の HTML を入力すると、ライブプレビューでカードが組み上がる · 22.0 秒 · <a href="showcase/saas/06-tailwind-play.mp4">MP4</a></sub></td>
  </tr>
</table>

## 6 つのテンプレート、1 回の録画から

以下のクリップはすべて、同梱のサンプルアプリ [`examples/lumo-tasks`](examples/lumo-tasks) を**1 回だけ**録画したもので、6 つのテンプレートと 3 つのアスペクト比で再レンダリングしています。各テンプレートは有名なローンチ動画の*スタイルの言語*を再現したもので、ブランドの素材、ロゴ、映像は一切コピーしていません。

![One capture, six launch-film templates](showcase/contact-sheet.png)

| テンプレート | スタイルの言語 | プレビュー | MP4 |
| --- | --- | --- | --- |
| `keynote-minimal` | 漆黒の背景、ひとつの被写体、控えめな見出し、字幕形式のキャプション | <img src="showcase/previews/keynote-minimal_16x9.gif" width="400" alt="keynote-minimal"> | [16:9](showcase/keynote-minimal_16x9.mp4) · [1:1](showcase/aspects/keynote-minimal_1x1.mp4) |
| `gradient-launch` | アニメーションするメッシュグラデーション、浮かぶブラウザウィンドウ、大胆な見出し | <img src="showcase/previews/gradient-launch_16x9.gif" width="400" alt="gradient-launch"> | [16:9](showcase/gradient-launch_16x9.mp4) · [1:1](showcase/aspects/gradient-launch_1x1.mp4) |
| `dark-devtool` | ほぼ黒のグリッド、ダークなブラウザ枠、等幅フォントのキャプション、ターゲットのハイライト | <img src="showcase/previews/dark-devtool_16x9.gif" width="400" alt="dark-devtool"> | [16:9](showcase/dark-devtool_16x9.mp4) |
| `material-light` | 明るいトーンの背景、角丸のフレーム、淡い色のキャプションピル | <img src="showcase/previews/material-light_16x9.gif" width="400" alt="material-light"> | [16:9](showcase/material-light_16x9.mp4) |
| `editorial-warm` | 温かみのある紙の質感、セリフ体の見出し、落ち着いたテンポ | <img src="showcase/previews/editorial-warm_16x9.gif" width="400" alt="editorial-warm"> | [16:9](showcase/editorial-warm_16x9.mp4) |
| `social-vertical` | 9:16、アクセントカラーのピルに入ったフック用キャプション、歯切れのよいズーム | <img src="showcase/previews/social-vertical_9x16.gif" width="200" alt="social-vertical"> | [9:16](showcase/social-vertical_9x16.mp4) |

## 機能

- 🗣️ **URL + 一文。** `auto` が一文からステップを計画し、録画とレンダリングを行います。絵コンテを手で書く必要はありません。
- 🔁 **UI 変更後の再実行。** 1 つのコマンドで再録画して動画を更新し、字幕やズームの編集を保持します。
- ⏩ **スマートトリム。** 読み込み画面、ネットワーク待ち、操作のない間を自動的に早送りし、クリック、入力、ホバーは通常の速度で再生します。
- 🎬 **本物の製品を、ローンチ映像の仕上がりで。** なめらかなカーソル、クリックの波紋、結果（ダイアログ、リスト）を収めるカメラズーム、字幕、イントロ / チャプター / アウトロのカード。
- 🎨 **6 つのテンプレート、3 つのアスペクト比。** 16:9、1:1、9:16 に加え、サイズ上限を指定できる GIF とアニメーション WebP（`--max-size 5MB`）。すべて 1 回の録画から作れます。
- ✨ **ポリッシュ。** スプリングカメラ、エッジガード、操作中のターゲットへのスポットライト、すりガラス風のウィンドウ枠、キーワードをハイライトした字幕、タイピング音とクリック音。
- 🎵 **サウンドトラック。** オプションで生成される音楽。カードやクリックをビートに同期します。ライセンスは不要です。
- 🎙️ **ナレーション。** 字幕からナレーションを作成し、edge-tts または espeak-ng で読み上げます。
- 🌐 **多言語。** 同じ録画から、英語、中国語、日本語、スペイン語の字幕とカードを作成できます。自分で用意した翻訳、または組み込みのフレーズリストを使います。
- 🙈 **プライバシーぼかし。** メールアドレス、電話番号、API キーらしい文字列、パスワード入力欄、マークした要素を自動的にぼかします。
- 🏷️ **ブランドキット。** 自分のロゴ、メインカラー、フォント、イントロ / アウトロのカード。
- ✏️ **再録画せずに編集。** `timeline.edit.json` で字幕、ズーム、カードを変更し、保存済みの録画から再レンダリングできます。
- 🚀 **Diff → ローンチ。** `launch` はローカルの git diff を読み取り、新しく追加されたボタンやページを録画し、ローンチ用の素材一式（変更履歴、PR の文章、SNS 投稿）の下書きを作成します。何も投稿されません。
- ⚙️ **GitHub Actions。** プッシュとプルリクエストのたびにデモ動画を録画・レンダリングするワークフローがあります。
- 🔒 **ローカルで決定的に動作。** Playwright + Python + ffmpeg。クラウドでのレンダリングはなく、API キーも不要です。

## これを選ぶ理由

多くのデモ動画スキルは*「ズームと字幕付きの画面録画」*で止まります。モーショングラフィックスのローンチ動画スキルは高級感がありますが、本物の製品を見せる代わりに UI をアニメーションとして作り直します。

**walkthrough-video = 本物の製品の録画 × ローンチ映像の仕上げ。** 録画は一度だけで、あとはアプリを再度動かすことなく、その録画を任意のテンプレート、アスペクト比、言語で仕上げられます。

## インストール

walkthrough-video は Agent Skill です。お使いの AI コーディングツールにインストールし、その後ランタイムの依存関係を一度だけインストールしてください。

### 1. AI コーディングツールにスキルを追加する

**skills CLI を使う（推奨）。** 1 つのコマンドで Codex、Claude Code、Cursor などのエージェントに対応します。このリポジトリのルートにある `SKILL.md` を見つけ、どのツールにインストールするか、このプロジェクト用かグローバルかを選ばせてから、スキルのフォルダ全体をコピーします:

```bash
npx skills add kstd123/walkthrough-video
```

プロンプトを省略したい場合は、ツールとスコープを自分で指定します:

```bash
npx skills add kstd123/walkthrough-video -a codex          # Codex, this project
npx skills add kstd123/walkthrough-video -a claude-code    # Claude Code, this project
npx skills add kstd123/walkthrough-video -a cursor         # Cursor, this project
npx skills add kstd123/walkthrough-video -a codex -a claude-code -a cursor   # several tools at once
npx skills add kstd123/walkthrough-video -a claude-code -g # -g installs globally for your user
```

**手動で行う場合。** リポジトリ全体を、お使いのツールのスキルディレクトリにクローンします。このスキルは `SKILL.md` と同じ場所にある `scripts/`、`templates/`、`references/`、`examples/`、`assets/` フォルダを実行するため、`SKILL.md` だけをコピーしても不十分です。

```bash
git clone https://github.com/kstd123/walkthrough-video <skills-dir>/walkthrough-video
```

| AI コーディングツール | プロジェクトのスキルディレクトリ（`<skills-dir>`） | グローバルのスキルディレクトリ（`<skills-dir>`） |
| --- | --- | --- |
| Codex | `.agents/skills/` | `~/.agents/skills/` |
| Claude Code | `.claude/skills/` | `~/.claude/skills/` |
| Cursor | `.agents/skills/` または `.cursor/skills/` | `~/.agents/skills/` または `~/.cursor/skills/` |
| Gemini CLI | `.agents/skills/` または `.gemini/skills/` | `~/.agents/skills/` または `~/.gemini/skills/` |
| GitHub Copilot | `.agents/skills/`、`.github/skills/` または `.claude/skills/` | `~/.agents/skills/` または `~/.copilot/skills/` |
| OpenCode | `.opencode/skills/`、`.agents/skills/` または `.claude/skills/` | `~/.config/opencode/skills/`、`~/.agents/skills/` または `~/.claude/skills/` |

たとえば、1 つのプロジェクトで Codex 用に入れる場合は `git clone https://github.com/kstd123/walkthrough-video .agents/skills/walkthrough-video` です。`.agents/skills/` は Codex、Cursor、Gemini CLI、GitHub Copilot、OpenCode が読み込むため、そこに 1 つ置けば複数のツールで使えます。

### 2. ランタイムの依存関係をインストールする

インストールしたスキルのフォルダ内（たとえば `.agents/skills/walkthrough-video` や `~/.claude/skills/walkthrough-video`）で、次のコマンドを実行します:

```bash
cd <skills-dir>/walkthrough-video
npm install
npx playwright install chromium
pip install numpy pillow      # Python 3.9+
ffmpeg -version               # ffmpeg/ffprobe must be on PATH (macOS: brew install ffmpeg, Debian/Ubuntu: sudo apt install ffmpeg)
```

Node.js 18 以上が必要です。エージェントを使わず、通常のクローンから CLI を直接実行することもできます。ナレーションを使う場合は edge-tts をインストールしてください（`uv tool install edge-tts` または `pip install edge-tts`）。

同梱のサンプルを試す:

```bash
node scripts/cli.mjs run examples/lumo-tasks/storyboard.json --template keynote-minimal --out out/example --frames
```

## その他のコマンド

<details>
<summary><b>絵コンテから始める</b></summary>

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
<summary><b>ナレーション、音楽、ブランド、GIF 付きのポリッシュ書き出し</b></summary>

```bash
node scripts/cli.mjs render --capture out/auto/capture --template gradient-launch \
  --polish --spotlight --voice --music --brand examples/brand/brand-kit.json --gif --webp --max-size 5MB --out out/auto/hero

# Same recording, Chinese captions and a Chinese voice (no re-recording)
node scripts/cli.mjs render --capture out/auto/capture --template gradient-launch --lang zh --polish --voice --out out/auto/hero-zh.mp4
```

`--polish` は、スプリングカメラ、エッジガード、すりガラス風のウィンドウ枠、キーワード字幕、効果音をまとめて有効にします。ポリッシュのオプションはデフォルトでオフです。

</details>

<details>
<summary><b>再録画せずに字幕とズームを編集する</b></summary>

録画のたびに `<out>/timeline.edit.json` が書き出されます。これは、各ステップの字幕、ズーム、シーンのテキスト、イントロ / アウトロのカード、グローバルなカメラ設定を記述した編集可能なファイルです。

```bash
node scripts/cli.mjs edit demo-out/timeline.edit.json --template keynote-minimal --out demo-out
```

再レンダリングではブラウザを使いませんが、フレームのレンダリングには時間がかかります（1080p のクリップで約 1 分）。フィールドの説明: [references/timeline.md](references/timeline.md)

</details>

<details>
<summary><b>言語、フォーマット、プライバシーぼかし</b></summary>

```bash
# GIF + WebP kept under 5 MB, three languages from one recording
node scripts/cli.mjs render --capture demo-out/capture --gif --webp --max-size 5MB --lang zh,en,ja --out demo-out/langs

# Privacy demo: emails, phone numbers and keys are blurred automatically
node scripts/cli.mjs run examples/lumo-privacy/storyboard.json --out demo-out/privacy
```

翻訳モデルは同梱されていません。`--translations`、`--translate-cmd` フック、組み込みのフレーズリストのいずれでもカバーされないテキストは、元の言語のまま残ります。[references/distribution.md](references/distribution.md) を参照してください。

</details>

<details>
<summary><b>ブランドキット</b></summary>

```bash
node scripts/cli.mjs run examples/lumo-tasks/storyboard.json --brand examples/brand/brand-kit.json --out demo-out --frames
```

[examples/brand/brand-kit.json](examples/brand/brand-kit.json) と [references/brand-kit.md](references/brand-kit.md) を参照してください。

</details>

<details>
<summary><b>git diff から新しいボタンやページを紹介する</b></summary>

```bash
node scripts/cli.mjs launch --url http://127.0.0.1:3000 --serve "npm run dev" --repo /path/to/app --diff HEAD~1..HEAD --out launch-out --template gradient-launch --gif
```

`launch` はローカルの diff（`--diff`、`--base`、`--staged`、`--working`、またはローカルで利用可能な PR を指定する `--pr`）を読み取り、新しく追加されたボタン、ダイアログ、ページを見つけ、それらに焦点を当てた短い「What's new」クリップを録画し、変更履歴、PR の文章、X の投稿（英語 + 中国語）、SNS 用の下書き、README のスニペットを含む `launch-pack.md` を書き出します。すべてローカルで実行され、何も投稿されません。[references/diff-launch.md](references/diff-launch.md) を参照してください。

</details>

<details>
<summary><b>CI: UI が変わったときにデモ動画を更新する</b></summary>

[.github/workflows/demo-video.yml](.github/workflows/demo-video.yml) は Node、Chromium、Python、ffmpeg をインストールし、絵コンテ（`STORYBOARD` を変更しない限り `examples/lumo-tasks/storyboard.json`）を録画し、すべてのステップが成功したかを確認して、MP4、ポスター画像、QA フレーム、`timeline.edit.json` を `demo-video` アーティファクトとしてアップロードします。`main` へのプッシュ時、プルリクエスト時、および手動で実行されます。

</details>

## 仕組み

1. **計画。** `auto` があなたの文を表示中のラベルと照合します。または `explore` かあなた自身が絵コンテを書きます。
2. **録画**（`scripts/record.mjs`）: Chromium でアプリを操作し、30 fps、2 倍の鮮明さでスクリーンキャストを取得し、カーソル位置、クリック、ターゲットの領域、検出したダイアログ、字幕、シーンマーカーを含む `timeline.json` を書き出します。
3. **レンダリング**（`scripts/render.py`）: 出力の各フレーム（背景、ウィンドウ枠、カメラズーム、カーソルと波紋、字幕、カード、トランジション）を合成し、スマートトリムを適用してから、ffmpeg で H.264 MP4 にエンコードします。必要に応じて音声、GIF、WebP も出力できます。

## 制限事項

- Chromium 上の Web アプリのみ対応しています。
- ネイティブの `<select>` のポップアップや OS のダイアログは録画されません。
- カメラはヒューリスティックで動きます。QA フレームを確認してください。
- 自動生成された絵コンテは下書きであり、確認が必要です。
- `auto` はラベルの照合で計画を立て、LLM は使いません。言い回しが特殊な場合、ステップが「不確実」とマークされることがあります。
- ナレーションでは 1 行の読み上げが終わるまで画面を保持するため、ナレーション付きの動画は長くなります。
- キーワードのハイライトは英語では自動ですが、中国語の字幕では `keywords` を明示的に指定する必要があります。

## ドキュメント

| トピック | ファイル |
| --- | --- |
| エージェント向けの説明 | [SKILL.md](SKILL.md) |
| URL + 一文、スマートトリム、再実行 | [references/p0-auto-trim.md](references/p0-auto-trim.md) |
| 絵コンテの形式 | [references/storyboard.md](references/storyboard.md) |
| テンプレート | [references/templates.md](references/templates.md) |
| 編集可能なタイムライン（`edit` / `rerun`） | [references/timeline.md](references/timeline.md) |
| GIF / WebP、言語、プライバシーぼかし | [references/distribution.md](references/distribution.md) |
| ブランドキット | [references/brand-kit.md](references/brand-kit.md) |
| Diff → ローンチ | [references/diff-launch.md](references/diff-launch.md) |

## ライセンス

MIT。[LICENSE](LICENSE) を参照してください。効果音のクレジット: [assets/sfx/NOTICE](assets/sfx/NOTICE)
