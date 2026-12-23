# Editable timeline (`timeline.edit.json`)

Every `run`, `record` and `rerun` writes `<out>/timeline.edit.json` next to the videos. It is the **editable description of the finished video**: one entry per storyboard step with its caption, camera zoom and scene text, plus the intro/outro card text and global camera settings.

`capture/timeline.json` stays the raw recorder log (cursor samples, clicks, boxes). You do not edit it.

## Change a caption or a zoom without re-recording

```bash
# 1. edit demo-out/timeline.edit.json (e.g. change a "caption" or set "zoom": 1.8)
# 2. re-render from the saved capture; the browser is not started
node scripts/cli.mjs edit demo-out/timeline.edit.json --template keynote-minimal --out demo-out
```

`render --capture demo-out/capture` also applies `demo-out/timeline.edit.json` automatically when it exists (disable with `--no-timeline`, or point elsewhere with `--timeline <file>`).

Measured on the sample: recording takes ~25 s, a 1080p render ~90 s on this machine. `edit` skips the recording and never launches Chromium, but the render itself still takes about as long as any render (it redraws every frame).

## Change an action step: re-record with one command

Changing what the browser *does* (an `action`, `target`, typed text, waits, navigation) changes the recorded pixels, so it needs a new recording:

```bash
node scripts/cli.mjs rerun demo-out/timeline.edit.json --template keynote-minimal   # or: rerun storyboard.json --out demo-out
```

`rerun` reads the storyboard referenced by the timeline, records it again into the same folder, and renders. Caption, zoom, scene and card edits already in `timeline.edit.json` are carried over by step index (if you inserted or removed steps, check them). If the storyboard's action steps changed since the capture, `edit` prints a note telling you to `rerun`.

## Fields

| field | meaning |
| --- | --- |
| `source.storyboard`, `source.storyboardDir` | storyboard used for the capture (relative to this file); used by `rerun` |
| `source.capture` | folder with `raw.webm` + `timeline.json` (relative to this file) |
| `source.actionSignature` | hash of the storyboard's action steps at record time; used to detect action changes |
| `brand` | optional brand kit path (relative to this file); set automatically when `--brand` was used |
| `cards.title`, `cards.tagline` | intro card text |
| `cards.outro.headline`, `cards.outro.cta` | outro card text and CTA pill |
| `camera.scale`, `camera.maxScale`, `camera.ease`, `camera.release` | global camera overrides (`null` = template default). `scale` is the default zoom factor, `ease` the zoom transition in seconds, `release` seconds before zooming back out |
| `steps[].step` | storyboard step index (do not change) |
| `steps[].action`, `target`, `typed`, `start`, `end`, `ok` | read-only info about what was recorded |
| `steps[].caption` | caption shown from this step until the next caption or scene. Change the text; set `null` or `""` to remove it; add the key to a step that had none |
| `steps[].zoom` | camera for this interaction: `"auto"` (template heuristic), a number such as `1.3` or `1.8`, or `false` to stay wide |
| `steps[].zoomOut` | `true` releases the zoom at the end of the step |
| `steps[].title`, `steps[].subtitle` | chapter card text (scene steps) |

Fields that describe actions are informational: editing them in this file does not change the video.
