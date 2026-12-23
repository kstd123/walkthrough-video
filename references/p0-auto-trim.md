# P0: URL + one sentence -> video, capture events, smart trim, rerun

## 1. Auto flow

~~~bash
node scripts/cli.mjs auto --url http://127.0.0.1:4173/ \
  --task "Create a new task and search for launch" \
  --serve "python3 -m http.server 4173 --bind 127.0.0.1" \
  --out out/auto
~~~

Options: `--serve "<cmd>"` starts the app if the URL is not reachable (`--cwd` is where that command runs, default: current directory; it is stored as an absolute path in the storyboard). `--template`, `--aspect`, `--gif`, `--music`, `--no-trim` work as for `run`. `--plan-only` writes the storyboard without recording. `--title` sets the card title.

Outputs in `--out`:

- `storyboard.json`: the planned steps, plus an `auto` block:
  - `task`, `planner`
  - `clauses`: each clause of the sentence, its detected `intent`, `nouns`, `status` (`matched`, `partial`, `uncertain`, `skipped-danger`) and the step indexes it produced
  - `uncertainSteps`: indexes of steps marked `"uncertain": true`
  - `notes`
- `capture/`: `raw.webm`, `timeline.json`, `trim.json`
- rendered `<template>_<aspect>.mp4`, `render-report.json`

Exit code 2 means at least one recorded step failed.

### How the planner works (deterministic, no LLM)

1. The sentence is split into clauses on commas, "and", "then", "并", "然后", "再", ...; leading "show how to" / "演示如何" is dropped.
2. Each clause gets an intent from English and Chinese verbs: create, search, filter/open/show, complete, edit, export, share, sort, save, scroll, delete.
3. The planner opens the page in a separate headless browser and inventories visible buttons, links, inputs, tabs and checkboxes with their text, placeholder, aria-label, title, associated `<label>`, id and name.
4. It matches clause nouns (with a small synonym table, e.g. 任务 = task, 项目 = project) and intent words against those labels, rehearses each chosen step, and inventories again so it sees dialogs that open.
   - create: click the "new/create/add/新建" control, type into the main field of the dialog or form (quoted text if the sentence has quotes, otherwise sample text), click the submit control (create/save/add/提交/保存...), or press Enter if none is found.
   - search: type the query (the words after "search for" / "搜索", or quotes) into the search field.
   - filter/open/complete/...: click the best-matching safe element.
5. Destructive controls (delete, remove, pay, log out, 删除, 支付, ...) are never chosen, and a clause that asks for a destructive action is skipped.
6. A clause that cannot be matched confidently becomes a caption-only step with `"uncertain": true` and a `note`, so the draft still renders and a human or the host agent can fix it.

The captions are plain drafts ("New task", "Just type it in"). Rewrite them as benefits if you want, then rerun.

## 2. Rerun after the UI changes

~~~bash
node scripts/cli.mjs rerun out/auto/storyboard.json --out out/auto
# identical to:
node scripts/cli.mjs run out/auto/storyboard.json --out out/auto
~~~

`rerun` re-records the app from scratch with the same storyboard and renders again, so UI changes show up in the new video as long as the selectors still resolve. It prints `[rerun] all N steps ok`, or lists the failed steps and exits with code 2 when a selector no longer resolves. In that case edit the selector in `storyboard.json` (or run `auto` again with the same sentence) and rerun.

To change only the look (template, aspect, GIF), do not rerun: use `render --capture <dir>/capture`.

## 3. Capture: new timeline fields

All existing fields are unchanged. Added in `capture/timeline.json`:

| field | meaning |
| --- | --- |
| `events[]` with `type: "hover"` | `{ t, type: "hover", kind: "hover" \| "pre-click", x, y, box: {x,y,w,h}, target, step, dwellMs }`. `kind: "hover"` is an explicit hover step; `"pre-click"` is the cursor resting on a target right before a click (including the click that focuses a field before typing). Coordinates and boxes are capture pixels, same as `click`. |
| `events[]` with `type: "scroll"` | `{ t, type: "scroll", state: "start" \| "end", dy, y, step }`, `y` is `window.scrollY` in CSS px. |
| `activity[]` | samples about every 250 ms: `{ t, pendingRequests, sinceNetworkMs, sinceMutationMs, readyState }`. |
| `loads[]` | times of `load` events during the recording. |
| `captureVersion` | `2`. |

## 4. Smart trim

On by default for `run`, `rerun`, `auto` and `render`. Disable with `--no-trim`.

`scripts/trim.py` decodes the raw capture at 10 fps and low resolution and marks a moment idle when the cursor is not moving, nothing is being typed, and the screen has not changed for ~0.3 s. Idle runs of at least 0.55 s are sped up, keeping a short lead-in and tail:

- frozen screen ("idle"): sped up so the stretch lasts at most ~0.3 s in the output (looks like a jump cut)
- blank / loading screen ("blank-loading"): 4x
- screen still animating while nothing happens, e.g. a spinner ("waiting"): 3x
- pending network requests are labelled "network-wait"

Captions are protected: each caption keeps at least ~1.4 s on screen (more for long captions), and the final hold keeps ~0.9 s. Cursor moves, typing, clicks, hovers and the moments right after them always play at 1x.

The plan is written to `capture/trim.json`:

~~~json
{ "rawDuration": 22.75, "trimmedContentDuration": 20.34, "savedSeconds": 2.41,
  "spans": [ { "src0": 10.85, "src1": 11.44, "speed": 6.0, "reason": "idle" } ],
  "captions": [ { "text": "...", "srcDuration": 2.4, "outDuration": 1.9 } ] }
~~~

It is applied inside the time map as speed spans on content pieces (`piece["speeds"]`), so camera, cursor, ripples and captions stay in sync, and beat-sync pads still work. Re-renders recompute the plan from `raw.webm` + `timeline.json`. Each render result in `render-report.json` gains `rawDuration` and `trim`.
