# Writing storyboards

A storyboard is a JSON file that tells the recorder what to do in the app. The recorder logs every cursor move, click, target box and caption, and the renderer turns that log into camera moves, ripples and captions.

## Minimal example
```json
{
  "title": "Lumo Tasks",
  "tagline": "Plan the week. Ship the work.",
  "url": "http://127.0.0.1:4173/",
  "serve": { "command": "python3 -m http.server 4173 --bind 127.0.0.1", "cwd": "." },
  "viewport": { "width": 1440, "height": 900 },
  "outro": { "headline": "Ship your week with Lumo", "cta": "lumo.example" },
  "steps": [
    { "action": "caption", "text": "Your whole week, in one calm view" },
    { "action": "wait", "ms": 1400 },
    { "action": "click", "target": "#newBtn", "caption": "Add a task in one click" },
    { "action": "type", "target": "#fTitle", "text": "Record the launch demo", "caption": "Just type what needs doing" },
    { "action": "click", "target": "#saveBtn", "caption": "Saved instantly" },
    { "action": "scene", "title": "Stay focused", "subtitle": "Filters and search, zero clutter" },
    { "action": "click", "target": "#nav button[data-filter=today]", "caption": "See only what's due today" }
  ]
}
```

## Top-level fields
| field | meaning |
| --- | --- |
| `title`, `tagline` | intro card text |
| `outro.headline`, `outro.cta` | outro card headline and CTA pill (e.g. a URL) |
| `url` | where the app runs; used as the base for `goto` |
| `serve.command`, `serve.cwd` | started only if `url` is not reachable; `cwd` is relative to the storyboard file |
| `startPath` | first page, default `/` |
| `viewport` | layout viewport in CSS px (default 1440x900) |
| `deviceScaleFactor` | capture sharpness multiplier, default 2 |
| `stopOnError` | stop at the first failed step (default: continue and mark it failed) |
| `endHoldMs` | hold on the last screen, default 1200 |

## Steps
| action | fields | notes |
| --- | --- | --- |
| `goto` | `url` | navigates; treated as a cut (camera resets) |
| `click` | `target`, `nth` | cursor glides to the element along a curved path, then clicks |
| `hover` | `target` | move without clicking |
| `type` | `target`, `text`, `clear`, `enter`, `delay` | clicks the field, types with human-like delay |
| `clear` | `target` | clears a field |
| `press` | `key` | e.g. `Enter`, `Escape` |
| `scroll` | `y`, `target` | smooth wheel scroll |
| `wait` | `ms` | pause |
| `caption` | `text` | show a caption from now on |
| `scene` | `title`, `subtitle` | chapter card inserted here; camera zooms out |

Every step may carry `caption`. Optional camera controls: `zoom` (a number like `1.3`, or `false` to keep the wide shot), `context` (selector of a region that must stay in frame), `zoomOut` (release the zoom after the step).

## How to explore an app and write a good storyboard
1. Run `node scripts/cli.mjs explore --url <url>` to get a draft and an inventory of interactive elements with selectors.
2. Open the app yourself (the agent can use Playwright screenshots) and pick the **core loop**: the one thing a new user must see to understand the product.
3. Structure: **hook** (first caption says the payoff) → **2–4 actions** that show the loop → **payoff** (result visible on screen) → outro CTA.
4. Prefer stable selectors: `#id`, `[data-testid]`, roles, or `text=`. Avoid long CSS paths.
5. Captions: benefits, present tense, ≤ 8 words. One caption per beat; it stays until the next caption or scene.
6. Pace: leave 0.8–1.5 s after important results so viewers can read them. Keep total content around 15–35 s.
7. Use `scene` cards to separate chapters ("Create", "Organize", "Share").
8. Safety: use demo accounts and demo data. Do not script deletes, payments, emails or anything irreversible.
9. Record, then check `timeline.json` for failed steps and review frames. Adjust zooms per step if something important is cropped.

## Automatic camera behaviour
- Each interaction creates a zoom toward the target.
- If the click opens a dialog, the recorder detects it and the camera frames the dialog.
- Interactions in the top bar (nav, search) get a gentle, centred zoom so the page content stays visible.
- If the next interaction follows soon, the camera stays zoomed and pans; otherwise it eases back to the wide shot.
