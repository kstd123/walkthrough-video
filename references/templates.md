# Templates

Each template is one JSON file in `templates/`. It describes a *style language* recreated generically from public descriptions of big-company launch and product videos. No logos, proprietary fonts, footage or brand assets are included; fonts are open-source fonts installed on the system (with fallbacks you can edit).

## What we took from the references
- **Apple-style product films:** one idea per shot, a quiet black or white void, colour lives in the product, restrained typography, cuts that barely register. → `keynote-minimal`
- **Stripe / Linear launch posts:** vivid gradients, floating product window with soft shadow, bold friendly headlines, springy transitions. → `gradient-launch`
- **Vercel / developer-tool launches:** near-black canvas, faint grid, monospace labels, thin borders, fast precise motion. → `dark-devtool`
- **Short-form launch clips:** vertical canvas, big hook text early, bold caption pills, punchy zooms. → `social-vertical`
- **Google / Material product videos:** bright surfaces, tonal colour blocks, rounded shapes, readable labels. → `material-light`
- **Notion / Arc storytelling:** warm paper tones, serif headlines, calm pacing. → `editorial-warm`
- **Launch-video structure study (720+ startup launch videos, ShipScenes teardown):** a 4-beat arc — hook in the first seconds, show the problem/flow, kinetic product UI, CTA lockup — and loudness around -12 to -14 LUFS, edit tempos around 120–128 BPM. → intro hook card, scene cards, outro CTA pill, beat-sync option, -14 LUFS normalisation.

## Fields
| field | meaning |
| --- | --- |
| `background` | `solid`, `linear`, `mesh` (animated if `animate: true`), `blobs`, `grid`, `paper` |
| `frame` | `style`: `browser` (chrome with traffic lights and address pill) or `none`; `radius`, `shadow`, `chrome`: `light`/`dark`, `border` |
| `layout` | per aspect: `width` (window width as fraction of canvas), `cy` (vertical centre) |
| `font` | `display`, `body`, `cjk` font files, `displayWeight` |
| `colors` | `text`, `muted`, `accent` |
| `intro`, `outro`, `scene` | `duration`, `style`: `center` or `left` |
| `caption` | `style`: `subtitle`, `pill`, `mono-bar`, `hook`; `position`: `bottom`/`top`; `size` |
| `zoom` | `scale`, `maxScale`, `ease` (transition seconds), `release` (seconds before zooming back out), `contextPull` |
| `cursor` | `scale`, `ripple`: `ring`, `fill`, `square`; `rippleColor` |
| `highlight` | optional outline around the active element |
| `transition` | `fade`, `zoom-fade`, `slide`, `cut` |
| `defaultAspect` | used when `--aspect` is not given |

## Add your own
Copy a template file, change the `id` to match the file name, tweak fields, then:
```bash
node scripts/cli.mjs render --capture demo-out/capture --template my-template --out demo-out
```
