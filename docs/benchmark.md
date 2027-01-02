# Product walkthrough benchmark v1

[Read all 20 tests and evidence](compare/benchmark.json) · [Scoring implementation](../scripts/pages/benchmark.mjs) · [Regression tests](../tests/benchmark.test.ts)

This maintainer study distinguishes the development build from shipped versions. The separate feature checklist covers released documentation. A missing capability in that checklist does not count as an observed failure here. No total or public rank is assigned until all five products have all 20 results.

| Dimension | Points | Tasks |
|---|---:|---|
| AI automation | 25 | URL, chosen goal, false-success rejection, change detection, PR refresh |
| Video quality | 20 | Legibility, frame integrity, movement, framing |
| Platform support | 15 | Web, native clients, synchronization |
| Recording and editing | 15 | Language variants, narration, presenter |
| Ease of use | 10 | Setup time, manual operations |
| Sharing and collaboration | 10 | Hosting, revocation |
| Cost and openness | 5 | Commercial use, modification and redistribution |

Use the fixture revision in the JSON. Each passing task earns 5 points. A measured failure earns zero. Leave a task absent when evidence is missing. Use one machine and the same input for each tool. Pin OS, browser, plan and product versions. For timing use three clean runs and retain all elapsed times, including failures. Resolve conflicting reviewer judgments by marking the item pending. Keep evidence local until explicitly approved for publication.

## Reproduce the current checks

Run in a disposable checkout with Node 24+ and Chrome. The browser exercises operate on local fixtures. Test data contains no real credentials. See [the production guide](../skill/references/production.md) and [PR preview controls](../action/README.md).

```sh
npm ci --ignore-scripts
npm run build
npm run check
npm test
npm run test:url
node tests/action-preview.ts
npm run test:director
node scripts/pages/build.mjs --check
```

The live motion check runs with `node tests/director-camera-browser.ts` and a real-time clock. The separate `--spatial` export checks position-based capture. Its retimed samples cannot earn live motion points. Apple Silicon and Linux CI require both exports. During the real-time drag the compositor must provide at least 57 distinct images per second, with no source gap over 34 ms. The fixture also measures object position changes directly in the recorded images. Repeated files, still anchors and overlay motion cannot supply missing source frames. A stalled real-time drag fails the job. Static holds at the endpoints are distinct from a frozen source during motion. A file tagged 60 fps alone cannot pass.

The URL harness starts an ephemeral Night Atlas server, tests a passive proposal, failure cases, a guarded capture and two caption languages. The PR harness uses disposable local commits. It verifies a visible added control and does not post a comment. The mock comment test does not earn the live PR refresh points.

## Submit a measurement

Record the version, fixture, date, settings, raw result and a link to reproducible evidence. In scripts/pages/benchmark.json, use a product ID from tools.json, a version, and a tests object keyed by the published test IDs. Each entry needs a boolean passed, a description in detail and an HTTPS source. Do not evaluate screenshots as evidence of behavior. Regenerate with `node scripts/pages/build.mjs`. Submit changes for review and retain previous evidence in Git.
