# Walkthrough Video V4 使用指南

免设备重建见 [Studio 指南](studio.md)，手机 App 实录见[移动端指南](mobile.md)。

## 首次准备

macOS 和 Linux 使用 Skill 目录里的 `bin/walkthrough`，Windows 使用 `bin/walkthrough.cmd`。下文的 `walkthrough` 代表启动器的绝对路径。相对输出目录以调用者所在位置为准。

正式版首次启动时会核对 CLI 包与内置的 SHA-512 摘要。从 V4.1 起，CLI 包自带四个运行时依赖，引擎通过 npm 离线安装。ZIP 也包含该包。下载 Skill、准备缺失的 Node 或浏览器、向 Agent 注册时仍可能需要联网。开发版请使用同一份源码的构建或预览 ZIP。自行构建时，请在可信的源码目录中用 Node 22.20+ 和 npm 依次运行 `npm ci --ignore-scripts`、`npm run build`、`npm run link:skill`。最后一步打包本地引擎、准备用户缓存并安装轻量 Skill。只准备缓存可改用 `npm run link:skill -- --cache-only`。已有可信 tgz 时，首次运行也可以将环境变量 `WV_CLI_TARBALL` 设为本地包的绝对路径。请勿安装同名的未知来源 npm 包。

ZIP 和源码安装器在临时目录中准备固定版本的 `skills` 注册工具，校验依赖并禁用安装脚本。源码安装时这一步与本地 CLI 打包并行。两者都就绪后才会注册。若注册失败，已校验的 CLI 缓存会保留。只想试用时，在解压目录执行 `sh walkthrough demo --locale zh-CN --mode standard`，Windows 使用 `.\walkthrough.cmd demo --locale zh-CN --mode standard`，无需注册。

启动器优先使用现成的 Node。缺少合适版本时，启动器会将对应平台的 Node 24.12.0 下载到用户缓存并校验 SHA-256。可用 `WV_HOME` 指定缓存位置。解压 Skill ZIP 后可用 `sh install.command` 或 Windows 的 `walkthrough.cmd --install-skill`，下载的便携版内含 npm。

## 只给网址出片

```sh
walkthrough "https://example.org/product"
```

把示例替换成可公开演示的网址，或已经运行的本机预览地址。在已构建的源码目录中用 `./walkthrough`。也可以用 `auto --url URL` 或 `--url URL`。无需目标产品源码、账号或模型密钥。程序会读取页面标题、控件和可见示例，预演只读操作，再在全新的隔离浏览器中实录并复核结果。默认使用标准模式，保留鼠标和键盘声。

默认目录是 `demo-out`。建议每次用 `--out 新目录` 分开保存。只看方案就加 `--plan-only`，会打开网页读取内容，不点击、不输入、不录制。用 `url-plan.json` 查看产品摘要、候选动作、跳过项和实录结果，用 `job.json` 和 `render-report.json` 核对导出和警告。

程序仅直连读取 GET 和 HEAD 请求，不使用登录态。依赖 POST 读数据、代理、登录或验证码的网站可能无法录制。页面滚动只能证明看到了该部分内容。明确要求在获准的测试应用里执行指定任务时，使用下方带任务的命令。

## 一句话指定操作

告诉 Agent 在哪个产品上演示什么结果。按[交互演示指南](director.md)先观察真实界面，再由 Agent 生成本次专用的纯数据计划。用户无需提供脚本、坐标和时间线。复杂拖拽、快捷键、复制反馈与跨屏同步优先走此流程。公开网站仅允许匿名只读访问和临时可逆的界面操作。

跨端演示需要已授权的本机测试服务和已启动的接收端。浏览器视口、iOS 模拟器和 Android 模拟器分开标记。查看 `direction.json` 的实际动作证据、`job.json` 的任务状态和 `render-report.json` 的成片检查。任何一端结果不明时都要先确认状态，避免重复提交。三端布局已合成，换动作需要重新观察。

## 录制与交付

需要竖屏时，首次录制就传入 9:16，提前预留像素。自动模式产出 WebM 后，如果系统已有可信的 FFmpeg，会尝试转成 MP4 并再次解码检查。设置 `WV_NO_TRANSCODE=1` 可以关闭这一步。

```sh
walkthrough doctor
walkthrough demo --mode standard --sfx --aspect 16:9,9:16 --out out/lumo
walkthrough auto --url http://localhost:3000 --task "新建一个任务，然后搜索它" --sfx --out out/product
```

- 标准模式使用独立临时浏览器，默认 1080p30。原生模式默认 1080p60，需匹配平台的采集助手、图形支持、权限及唤醒的显示器。Mac 需 macOS 15 或以上版本。该版本的原生助手需自行从源码构建。
- 自动模式只在第一次操作前允许回退。使用测试数据。等待提交结果超时时先核对实际状态，禁止直接重放提交。需要额外遮罩时在本地准备 `{"selectors":["#account"],"usernames":["Demo User"]}` 并指定 `--privacy-rules FILE`。
- `--aspect 16:9,1:1,9:16` 可由一次素材导出三种比例。自动选择可用的 MP4 或 WebM。明确要求 MP4 时使用 `--format mp4 --codec h264`。浏览器需要支持相应的音视频编码。
- `--sfx` 使用随附的鼠标点击和 Topre 按键录音。自备且有使用权的 48 kHz 单声道 16 位 PCM WAV 可用 `--audio-file FILE`。需要本机旁白时选择 `--voice`。仅在明确希望加片尾署名时启用 `--credit`。
- 打开离线 HTML，选择镜头，检查高清帧并调整字幕、倍率、锁定和停留时间。试剪静音。保存修改文件后执行以下命令，用原始素材恢复音效并导出新版。

```sh
walkthrough edit out/lumo/timeline.edit.json --changes walkthrough-changes.json --sfx --out out/revised
```

## 故障恢复

缺少浏览器时可设置 `WV_BROWSER_PATH` 指向可信 Chrome 或 Edge，或允许自动准备 Chrome for Testing。设置 `WV_OFFLINE=1` 可阻止自动下载运行环境。空间不足时换输出路径或用 `--no-preview` 跳过离线预览。编码失败时保留原素材并按当前浏览器能力重试导出。修改文件必须对应同一 captureId 和步骤 ID。原始录制、离线预览及时间线都应留在本机，分享前逐帧检查成片。

## 语言、时长与批量导出

用 `--locale en|zh-CN|ja|de` 选择字幕、自动输入的演示内容和预览器语言。省略时根据任务或系统语言选择。产品原有文字和明确给定的输入保持原样。用 `--lang en,de --translations FILE` 可给同一次录制生成不同字幕。若输入框内的任务名也要换语言，应在可重复的演示环境中按语言分别录制。

标准模式会把稳定画面的自动阅读时间保存在剪辑时间线里。显式等待、原生采集和移动端实录保留原始时间。定时刷新页面可在录制时使用 `--no-trim`，或用分镜明确等待条件。多画幅可用 `--jobs 1` 串行导出，`--jobs 2` 允许上一条视频验证时开始下一条。4K、软件编码、动图、配音、逐帧输出或可用磁盘不足时会自动串行。

查看 `render-report.json` 时核对结果位置、遮挡、画面变化、运镜、字幕和实际播放内容。网页标准模式的 60 帧指合成输出帧率，原始画面帧率可变。源码演示不验证真机行为或服务端操作。
