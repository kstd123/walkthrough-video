# Brand kit

A brand kit is a JSON file passed with `--brand <brand.json>` to `run`, `render`, `edit` or `rerun`. A storyboard can also set `"brand": "brand-kit.json"` (relative to the storyboard). When a brand kit is used, its path is stored in `timeline.edit.json`, so later `edit` / `render` runs reuse it. `--brand none` disables it.

Sample: [examples/brand/brand-kit.json](../examples/brand/brand-kit.json) with [examples/brand/lumo-logo.png](../examples/brand/lumo-logo.png).

```bash
node scripts/cli.mjs run examples/lumo-tasks/storyboard.json --brand examples/brand/brand-kit.json --out demo-out --frames
```

| field | meaning |
| --- | --- |
| `logo` | path to a PNG (relative to the brand kit), or an object: `path`, `cards` (which cards show it, default `["intro","outro"]`), `cardScale` (logo height as fraction of the short side, default 0.14), `watermark` (show on content frames, default true), `watermarkPosition` (`top-right`, `top-left`, `bottom-right`, `bottom-left`), `watermarkScale` (default 0.055), `watermarkOpacity` (default 0.9) |
| `primaryColor` | accent colour: outro CTA pill, accent rules on left-aligned cards, target highlight (dark-devtool), first colour of mesh/blob backgrounds and the grid glow (`"tintBackground": false` to keep the template background) |
| `font` | family name (resolved with `fc-match`) or font file path; a string or `{"display": ..., "body": ..., "cjk": ..., "displayWeight": 600}` |
| `colors` | optional overrides for template colours (`text`, `muted`, `accent`) |
| `background` | optional full template background object |
| `intro` | `enabled`, `headline`, `tagline`, `duration` (s), `style` (`center` / `left`) |
| `outro` | `enabled`, `headline`, `cta`, `duration`, `style` |
| `scene` | `duration`, `style` for chapter cards |

`--title` / `--tagline` on the CLI still win over the brand kit's intro text.
