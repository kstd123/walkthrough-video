# Lumo · V4.1

[English](#en) · [简体中文](#zh-cn) · [日本語](#ja) · [Deutsch](#de)

<a name="en"></a>

## English

Build this **V4.1 checkout** with Node 22.20+ and npm. Use Chrome or Edge with H.264 and AAC support and a working 4K60 encoder. From the repository root, run the following commands and open `out/v4.1-showcase/index.html`. The player runs locally.

```sh
npm ci --ignore-scripts
npm run build
npm run showcase -- --locale en
```

The web demo creates and finds a task in one local session. The iOS and Android videos simulate the unread filter using reviewed scene data bound to each source file. No device or simulator is involved.

<a name="zh-cn"></a>

## 简体中文

请在 **V4.1 源码** 根目录运行以下命令。需要 Node 22.20 以上版本、npm，以及能够编码 H.264、AAC 和 4K60 视频的 Chrome 或 Edge。用浏览器打开 `out/v4.1-showcase/index.html` 即可本地播放。

```sh
npm ci --ignore-scripts
npm run build
npm run showcase -- --locale zh-CN
```

网页横竖屏共用一次本地录制，演示新建和查找任务。iOS 和 Android 用各自源码对应的场景文件模拟筛选未读消息。无需连接手机或启动模拟器。

<a name="ja"></a>

## 日本語

**V4.1 のソースツリー** のルートで次のコマンドを実行し、`out/v4.1-showcase/index.html` を開きます。Node 22.20 以上と npm、H.264・AAC と 4K60 のエンコードに対応した Chrome または Edge が必要です。

```sh
npm ci --ignore-scripts
npm run build
npm run showcase -- --locale ja
```

Web 版はタスクの作成と検索を 1 回録画し、横長と縦長に編集します。iOS と Android の動画は各ソースファイルに対応するシーンデータから、未読フィルターの操作を再現します。実機やシミュレーターは不要です。

<a name="de"></a>

## Deutsch

Im Stammverzeichnis von **V4.1** mit Node 22.20 oder neuer und npm ausführen. Chrome oder Edge muss H.264, AAC und 4K60 kodieren können. Anschließend `out/v4.1-showcase/index.html` im Browser öffnen.

```sh
npm ci --ignore-scripts
npm run build
npm run showcase -- --locale de
```

Eine Webaufnahme zeigt das Anlegen und Suchen einer Aufgabe im Quer- und Hochformat. Die Videos für iOS und Android simulieren den Filter für ungelesene Nachrichten anhand der jeweiligen Quelldatei und der geprüften Szenendaten. Ein Gerät oder Simulator ist dafür nicht erforderlich.

## Reproduction and limits

- Omit `--locale` to build all four sets in a fresh folder. Use `--out PATH` for a new run. A completed language folder stays intact on a later failure. Use `--index` with the same output folder to rebuild only the local player.
- Run `npm run showcase -- --plan` after a build to check all eight mobile plans without opening a browser. Run `node tests/showcase-browser.ts PATH` to verify a complete gallery, including all hashes, playback controls and layouts.
- The standard Web capture is variable-rate. Both 1080p60 edits use the same clicks. The two 2160 × 3840 tutorials are rendered at 60 fps. The motion checks sample movement in the application, ignoring the cursor and click effects. The static preview and the 10 fps animated preview are excerpts.
- [iOS](ios.json) and [Android](android.json) are data-only examples prepared for [Lumo.swift](../mobile/ios/Lumo.swift) and [LumoActivity.java](../mobile/android/LumoActivity.java). The language variants live in [captions.json](captions.json). Inspect changed evidence before updating a digest. For another app, the host agent follows the [source tutorial workflow](../../skill/references/tutorial.md) to build a new scene. A rendered state does not verify what happened in a real app.
- Maintainers can regenerate the README excerpts from a verified four-language gallery with `npm run showcase:previews -- PATH`. This optional documentation step uses locally installed FFmpeg, img2webp and cwebp. None of these tools ship with the Skill.
