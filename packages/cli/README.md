# walkthrough-video

Record an actual product interaction, adjust camera moves and captions in the offline player, then export multiple aspect ratios from one recording.

```sh
walkthrough-video demo --mode standard --sfx --aspect 16:9,9:16 --out out/lumo
walkthrough-video edit out/lumo/timeline.edit.json --aspect 1:1 --out out/square
```

Node 22.20+ with Chrome, Edge or Chromium. Use `walkthrough-video doctor` to inspect the current environment or `walkthrough-video setup` to prepare a browser. The CLI runs in a new temporary browser profile. Use disposable test data and inspect the actual video before sharing. Local HTML previews include all source images needed for review.

[Guide](https://github.com/kstd123/walkthrough-video/blob/feature/webcodecs-v3/skill/references/guide.md) · [Native capture](https://github.com/kstd123/walkthrough-video/blob/feature/webcodecs-v3/packages/NATIVE.md) · [Project](https://github.com/kstd123/walkthrough-video)

The CLI is MIT licensed. See dist/THIRD-PARTY.txt, assets/Inter-OFL.txt and assets/sfx/NOTICE for included software, fonts and audio samples.
