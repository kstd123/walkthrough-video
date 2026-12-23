# Distribution layer (P2): multi-format export, multilingual, privacy auto-blur

## 1. Multi-format export

| Format | How |
| --- | --- |
| 16:9 / 1:1 / 9:16 MP4 | existing: `--aspect 16:9,1:1,9:16` |
| GIF | `--gif` |
| Animated WebP | `--webp` (new) |
| Size budget | `--max-size 5MB` (new), applies to GIF and WebP |

`--max-size` starts from the default settings (16:9: 960 px wide, 12 fps, 128 GIF colours / WebP quality 80; other aspects: 540 px) and steps down width, fps and palette/quality along a fixed ladder until the file fits, or the lowest rung is reached. The render JSON (`gifInfo` / `webpInfo`) reports bytes, MB, chosen width/fps/colours, attempts and `withinBudget`. If even the lowest rung is too big, `withinBudget` is `false` and the smallest result is kept.

```bash
node scripts/cli.mjs render --capture out/demo/capture --template gradient-launch --gif --webp --max-size 5MB --out out/demo
```

Note: this ffmpeg build's `ffprobe` reports animated WebP as 0x0; use Pillow (`Image.open(f).n_frames`) or a browser to inspect WebP.

## 2. Multilingual captions and narration text

One capture can be rendered in English, Chinese, Japanese and Spanish. Translation happens at render time in memory, so other languages never need re-recording.

```bash
node scripts/cli.mjs render --capture out/demo/capture --lang zh,en,ja,es --out out/langs
# -> out/langs/zh/..., out/langs/en/..., each with <name>.narration.json and <name>.i18n.json
node scripts/cli.mjs strings --storyboard examples/lumo-tasks/storyboard.json > translations.template.json
node scripts/cli.mjs render --capture out/demo/capture --lang ja --translations my-translations.json --out out/ja
```

Translated: captions, scene-card titles/subtitles, intro title/tagline, outro headline (the outro CTA is kept if it looks like a URL/domain).

Resolution order per text:
1. `--translations file.json`: `{"zh": {"Source": "译文"}}` or `{"Source": {"zh": "译文"}}`
2. `storyboard.i18n` (copied into `timeline.meta.i18n` at record time), same formats
3. Hook `WALKTHROUGH_TRANSLATE_CMD`: a shell command that reads `{"source","target","texts":[...]}` on stdin and prints `{"translations":[...]}` (same order). Use it to plug in any offline/local translator.
4. Built-in dictionary `scripts/i18n/phrases.json` (hand-written: the Lumo sample captions/cards plus a few common UI phrases)
5. Otherwise the source text is kept and listed under `untranslated` in `<name>.i18n.json`.

Quality: there is no machine-translation model bundled. Anything not covered by a translations file, the hook or the small dictionary stays in the source language. For production, supply a translations file or a hook.

Narration: `<name>.narration.json` lists each caption/scene with time, source text and translated text, ready for TTS.
Voice hook: if `WALKTHROUGH_TTS_CMD` is set it is called as `$WALKTHROUGH_TTS_CMD <narration.json> <voice.wav>`; the audio is muxed into `<name>.voiced.mp4`. No TTS engine is bundled.

## 3. Privacy auto-blur

During recording, the recorder samples the DOM about every 120 ms and stores bounding boxes (capture pixels) of:
- email addresses
- phone numbers (8-15 digits; ISO dates excluded)
- API-key-like strings (`sk_live_`/`sk_test_`, `AKIA...`, GitHub/Slack/Google tokens, JWTs, `api key: ...` style assignments)
- `@handles`, password fields, inputs of type email/tel, and elements marked `[data-private]`, `[data-sensitive]` or `.private`
- names listed in `storyboard.privacy.usernames`

Only boxes and kinds are stored, never the matched text. At render time the boxes are blurred (pixelate + Gaussian blur) on the source frame before the camera crop, so blur follows zooms. It is on by default when the capture has detections; disable with `--no-blur`, tune with `--blur-strength`.

```json
"privacy": { "usernames": ["Alex"], "selectors": [".customer-name"] }
"privacy": false
```

Demo: `examples/lumo-privacy/` is the Lumo sample with a fake account card (fake `@alexdemo`, `alex.demo@example.com`, `+1 (415) 555-0134`, `sk_test_FAKE0000demo1234`).

```bash
node scripts/cli.mjs run examples/lumo-privacy/storyboard.json --template keynote-minimal --out out/priv
```

Limitations: text drawn in canvas/images/video is not detected; content inside closed shadow roots or cross-origin iframes is not scanned; plain personal names are only blurred if listed in `privacy.usernames`; boxes are sampled every ~120 ms, so a secret that appears and moves within one sample interval could be briefly misaligned (the next sample is also covered within 0.25 s).
