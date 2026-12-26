# Source-bound UI and transitions

Write one private JSON object per film. A node represents a visible element. Every action links two states through evidence in the selected code. No scripts, JSX, URLs, raw SVG markup or executable input. The example below illustrates the data format only. Replace all content, structure, geometry and anchors based on the real app.

```json
{
  "version":2,"brand":"Example","accent":"#3458de","platform":"ios",
  "digest":"FROM_INSPECT","files":{"f":"View.swift"},
  "anchors":{"a":["f",5,"Button("],"handler":["f",6,"isOpen = true"],"b":["f",9,"Text("]},
  "start":"first","assumptions":["Illustrative artwork"],
  "parts":{"top":[{"box":[18,62,22,22],"path":"M15 5L8 12L15 19","stroke":2,"ink":"#252b39"}]},
  "pages":{
    "first":[{"use":"top"},{"id":"tap","box":[24,150,342,52],"src":"a","text":"Open","size":18,"weight":650,"center":true,"fill":"#3458de","ink":"#ffffff","radius":12}],
    "next":[{"use":"top"},{"id":"title","box":[14,118,350,50],"text":"Details","src":"b","size":28,"weight":700}]
  },
  "steps":[{"action":"tap","to":"next","via":"handler","feedback":"title","title":"Open the details","result":"Details visible","durationMs":320,"guide":{"motion":"push","hint":"Tap Open","ending":"View details"}}]
}
```

- Use the evidence digest, actual platform, short brand and hex colors. Copy paths from inspection with forward slashes, relative to the source or Git root. A single file uses its basename. Each anchor is [file alias or relative path, 1-based line, exact substring of that production line]. Cite a specific callback or property. Text in comments and tests cannot support a control. For diffs at least one action, via or outcome must touch an added line. Use assumptions to list illustrative elements and preconditions. Names start with an ASCII letter, then letters, digits, underscore or hyphen.
- Each page is a paint-ordered array on a 390 × 844 phone. Use top-left box [x,y,width,height] for every component including text. Keep important UI within y 52–810. Start with paper or a background fill. Use at most 128 layers per page. A node with fill and content counts twice. Use fill, radius, ink and alpha (0–1). Add one content field as appropriate.
- For literal visible text set text, src (anchor ID), size (8–100), weight (100–900), optional center. Text must be present as a quoted value, XML text or UI literal on the cited line. Use one line per label and leave enough width. Left-aligned text has up to 14 units of internal padding. Use sample only for illustrative dynamic copy, with no id. Never disguise a fabricated control or outcome as sample data.
- For custom icons use path (SVG path data with a 24 × 24 view box). Set stroke for a line, omit it for a fill. Or use graphic (more, ellipsis, share, close, triangle, search, heart, comment, save, photo, copy, send, mail, chat, avatar, landscape, sunset, coast, ridge, cloud, dusk) or symbol (arrow, chevron, check, home, map, play, bell, person, moon, sun, system, help, info, text, restore, refresh, trash, globe, pin). Use image for an approved PNG in drawable or an imageset, up to 1024 px per side. No remote loading.
- Reuse arrays via {"use":"partName","offset":[x,y]} or nest {"children":[...],"offset":[x,y]}. Optional flow "column" or "row" positions each child relative to the previous end plus gap. Use local coordinates within groups. Do not create recursive or unreachable content.
- A control or result needs a unique id within the page and a src anchor. Mark disabled controls with disabled true. Anchor an icon or changed fill when the outcome has no new label. Every action must be visible before the tap, and every feedback node must be visible and changed on the destination. Name the changed visual itself. Avoid occlusion. Use via for a handler anchor or an ordered list of up to eight source links. Include distinct action and result anchors when the source permits. The renderer checks source lines and changes. You must verify that the code actually connects them.
- Use one to six steps from `start`. Set `to`, `action`, `via`, `feedback`, `title`, `result` and `guide` on each. Keep title and result within 52 characters. Guide needs `hint` and `motion` (crossfade, push, pop, popup, sheet or reflow). Optional intro and lead open a tutorial, note and lead pause before an action, ending and summary close the film. Keep each within 80 characters. Split longer paths into coherent sections. State any approximations when delivering the film.

## Motion between states

Use `"motion":"reflow"` inside `guide` for filtering or inserting rows. Give each retained row its own stable part name and reuse that part once on each page. Change its offset or stack position. A unique node ID can also preserve identity. Compatible layers move together in paint order. Repeated names, changed content and conflicting order fall back to stationary layers or fades. Review the middle of the transition as well as its endpoints.

An optional integer `durationMs` on the step controls the UI transition from 100 to 1600 ms. Match the source animation when known. Defaults are 190 ms for popup, 245 ms for crossfade and 365 ms for the other motions. The director calculates reading time separately.
