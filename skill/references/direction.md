# Source-bound direction

Write this private JSON as the host agent when a click crosses components, needs surrounding UI, or the automatic composition is too sparse. This format describes *what* appears. The renderer computes coordinates, tap location, framing, animation and sound. Use `studio inspect` first. Keep the digest, scope and platform identical through export. No code, links, scripts or path traversal.

The example assumes a SwiftUI screen where line 8 reads `Text("Walking")`, line 9 renders `Button("Pin route")`, line 10 sets `pinned = true` and line 12 renders `Text("Pinned")`. Substitute actual references and digest. Test with `studio plan --source Routes.swift --direction FILE`.

```json
{
  "version": 1, "platform": "ios", "brand": "Trailway", "accent": "#125E48",
  "digest": "COPY_FROM_INSPECT",
  "refs": {
    "route": {"file": "Routes.swift", "line": 8, "text": "Walking", "kind": "title"},
    "pin": {"file": "Routes.swift", "line": 9, "text": "Pin route"},
    "done": {"file": "Routes.swift", "line": 12, "text": "Pinned"}
  },
  "shots": [{
    "title": "Pin a route", "result": "Pinned", "action": "pin", "feedback": "done",
    "via": {"file": "Routes.swift", "line": 10},
    "before": {"groups": [{"kind": "copy", "items": ["route"]}, {"kind": "button", "items": ["pin"]}]},
    "after": {"groups": [{"kind": "copy", "items": ["route", "done"]}, {"kind": "button", "items": ["pin"]}]}
  }]
}
```

- Provide 1–6 shots, one action each. Identify labels using an extracted control's relative file, one-based line and text, or a source line declaring the literal UI label. Resource lines may supply translated labels. Use only visible controls, never comments, XML dimensions, logs or variable names. Up to 128 named references. Optional kinds are `title`, `label`, `text`, `button`, `row`.
- Bind `via` to a production handler/state update. For Git, at least one action, handler, result or its linked resource must touch an added production line. When a known transition exists, use that exact action, handler and result. An optional `assertion` points to an actual positive test check. Never replace action or result with strings found only in tests. Record conditions, fictional starting state and redactions in `context`. Optional `durationMs` is 100–1600. The report marks unmatched semantic links as `agent-interpreted`. The agent must verify them against the code before export.
- Screen `header` is an optional reference to a navigation title. Each group contains `items` keys and a kind. Use `copy`, `button`, `rows`, `links`, `choices`, `switch`, `slider`, `tabs` or `sheet`. Pair each `row` with its secondary text. `selected` names a key, never an index. Sliders take 2–6 choices and an optional `heading` key. Use the destination tick as both action and feedback. Tabs take at most six entries. Use `redacted: true` with tabs for a dynamic feed. Include only the visible viewport. Preserve currently selected values and verify any conditional display.
- Available icon approximations include `arrow`, `chevron`, `check`, `home`, `map`, `play`, `bell`, `person`, `moon`, `sun`, `system`, `help`, `info`, `text`, `restore`, `refresh`, `trash`, `globe`, `pin`. Omit unknown icons. Brand, accent and editorial copy are director choices, separate from reference-checked UI labels.
- `studio inspect` can omit context in a large project. Check its warnings. Read only relevant files from the same revision. Narrow with `--entry` where necessary. After a failed plan, correct evidence or tighten scope before rendering. Do not bypass failed grounding with an unrelated raw scene.
