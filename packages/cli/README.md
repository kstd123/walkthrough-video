# walkthrough-video

Record an actual product interaction, adjust camera moves and captions in the offline player, then export multiple aspect ratios from one recording.

```sh
walkthrough-video demo --mode standard --sfx --aspect 16:9,9:16 --out out/lumo
walkthrough-video edit out/lumo/timeline.edit.json --aspect 1:1 --out out/square
```

For a public site, run `walkthrough-video "https://example.org/product"` with the actual URL. The CLI finds a read-only interaction, rehearses and records it, then checks the visible result. The default output directory is `demo-out`. Use `--plan-only` for a passive inspection and read `url-plan.json`. No task or target source code is required. Login gates, POST-based data loads and unverified outcomes may stop discovery.

Node 20.19+ with Chrome, Edge or Chromium. Use `walkthrough-video doctor` to inspect the current environment or `walkthrough-video setup` to prepare a browser. The CLI runs in a new temporary browser profile. Use disposable test data and inspect the actual video before sharing. Local HTML previews include all source images needed for review.

Use `--locale en`, `--locale zh-CN`, `--locale ja` or `--locale de` to set the language of generated captions, demo inputs and player controls. The app keeps its own labels.

## Interactive walkthroughs

Give your agent a product and one outcome. The [director workflow](https://github.com/kstd123/walkthrough-video/blob/main/skill/references/director.md) uses the live interface to plan actions, follow drags, check visible results and export a 1080p60 movie with interaction sounds. The agent writes temporary data. No product adapter or target source tree is needed for a web recording.

The agent runs `direct inspect --url URL --task TASK --out OBS` followed by `direct film PLAN.json --observed OBS/observation.json --url URL --task TASK --out NEW_DIR`. Public capture blocks remote writes. Synchronized recording requires an authorized disposable loopback service and running receivers. Web viewports, iOS simulators and Android emulators have distinct labels. Read the action receipts and review warnings before sharing a film.

## Studio · V4

Use `walkthrough-video studio inspect --repo DIR --base HEAD~1` to trace UI changes without starting the app. For a unique action run `walkthrough-video studio "Show this change" --repo DIR --base HEAD~1 --out out/studio`. For staged or working changes substitute `--staged` or `--working` for the base. A host agent can prepare `--direction FILE` for project-specific layouts with source-linked labels. For tutorials, the host agent reads the snapshot and writes a temporary component graph. Run `studio inspect tutorial "TASK" --repo DIR` to get the digest and then `studio tutorial "TASK" --repo DIR --recipe FILE --out OUT`. Output defaults to 2160 × 3840 at 60 fps. Use a real capture to verify runtime behavior.

## Mobile capture

Use an authorized test app. A Mac with Xcode drives iOS. Android needs Platform Tools. The installed app must match the intended change. Review the planned action before recording.

```sh
walkthrough-video mobile doctor --platform android
walkthrough-video mobile plan --platform android --working --task "Show the new filter"
walkthrough-video mobile run --platform android --app dev.example.demo --device emulator-5554 --working --task "Show the new filter" --out out/filter
```

Replace the package and emulator IDs with your test target. Use an explicitly approved device for hardware tests. Consult the included Skill's mobile guide for signing, device approval, review and masking.

[Guide](https://github.com/kstd123/walkthrough-video/blob/v4.1.0/skill/references/guide.md) · [Native capture](https://github.com/kstd123/walkthrough-video/blob/v4.1.0/packages/NATIVE.md) · [Project](https://github.com/kstd123/walkthrough-video)

The CLI is MIT licensed. See dist/THIRD-PARTY.txt, assets/Inter-OFL.txt and assets/sfx/NOTICE for included software, fonts and audio samples.
