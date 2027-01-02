# Recording a public URL

A URL supplies the subject. The browser supplies candidate actions and the evidence for each cut. Discovery works locally, without source code, a task, a model key or a host-specific script.

## Invariants and ownership

- The CLI validates one entry URL and owns the output lock and job state. The launcher never imports a personal profile. A disposable browser context owns network policy and page state. It is closed even when a job fails or is interrupted.
- Only visible public labels, semantic controls, document metadata and sample items inform the plan. A webpage has no authority to run commands or change the task. A GET request can still have side effects on a poorly designed site. Use a public site or an approved disposable preview.
- The planner can rehearse bounded read-only alternatives. The recorder opens a fresh context and checks each target again, including after hover. Claims in the movie are tied to the recorded outcome. No replay of unverified writes, automatic login, consent, payment, or cross-site navigation.
- `url-plan.json` tracks observations and interaction evidence. `job.json` tracks the job. A successful rehearsal alone cannot certify a movie. Check `render-report.json` and the actual video for delivery. Keep these files local.

## State transitions

```mermaid
flowchart TD
  A[One URL] --> B{Input and output lock valid?}
  B -->|No or concurrent writer| Stop[Reject without interaction]
  B -->|Yes| C[Fresh guarded browser context]
  C -->|Load timeout or redirect denied| F[Mark failure and close]
  C --> D{Usable public controls?}
  D -->|Login, challenge or none| E[Blocked plan, no movie]
  D -->|Passive plan only| P[Observed plan, no interactions]
  D -->|Yes| H[Rank and rehearse]
  H -->|No proof, other candidate within budget| I[Reload canonical page] --> H
  H -->|No proof left| E
  H -->|First proof| J[Attempt related follow-up]
  J -->|Follow-up fails or absent| K[Keep first proof]
  J -->|Both verified| L[Keep both proofs]
  K --> M[Rehearsed plan]
  L --> M
  M --> N[Close rehearsal, start fresh capture]
  N --> O{All targets safe and outcomes visible?}
  O -->|Changed, missing or timed out| F
  O -->|Yes| Q[Mask and seal, mark interactions verified]
  Q --> R[Render, decode, inspect framing]
  R -->|Encoder or decode failure| F
  R -->|Passed or needs review| S[Save render report and local artifacts]
  H -->|Cancellation| F
  N -->|Cancellation| F
  P --> Z[Close context and release job lock]
  E --> Z
  S --> Z
  F --> Z
  Z -->|Fresh request| A
```

## Design checks

An earlier inventory-only proposal could pick a generic action without a visible result. The URL path uses a separate passive observer and a guarded rehearsal. The existing explicit task, storyboard, PR, Studio and mobile entry points keep their own contracts. A saved URL storyboard retains the guard on rerun. Editing a sealed timeline needs no live page.

Public tests exposed two different mistakes. Grid items can have accessible names without a main landmark, so evidence must compare the actual repeated group before and after filtering. A long visible disclaimer could outrank the primary tab panel below the fold, so control semantics and useful screen position must both inform selection. The player needs separate time for instructions and results, even for instant navigation.

## Verification matrix

Run `npm run build`, `npm run check`, `npm test` and `npm run test:guards`. The browser tests use synthetic pages and an isolated browser. No external websites or real account data are required in CI.

| Initial state | Trigger | Expected outcome | Local observation and evidence |
| --- | --- | --- | --- |
| Public listing | Plan only | No typed input, clicks or movie | Passive plan, no signal in local HTTP log, tested by `tests/url-browser.ts` |
| Searchable list | Bare URL | Filter independently in two contexts | Local fixture confirmed two input signals and decoded the video |
| Login or unsafe controls only | Start | Refuse before interaction | Blocked, no render report, same fixture |
| Search echo only | Enter proposed text | Reject unchanged results | No movie, same fixture |
| Page changes after rehearsal | Fresh capture sees no result | Stop before export | No recorded proof or render report, same fixture |
| Visible icon grid | Filter without a main landmark | Verify a narrowed group | Browser assertions in `tests/url-outcome.test.ts` |
| Public page redirects | Safe two-hop chain or disallowed destination | Resolve allowed target or refuse | Redirect, download, write and popup fixtures in `tests/url-guard.test.ts` |

### Local acceptance on Apple Silicon

The source build and an unpacked development ZIP were exercised with fresh browser profiles. Node 24 ran the test suite. Node 20.19 ran the ZIP in a separate cache. Each public recording took only a positional URL, with the host locale set to Chinese. No project files, selectors, site adapters or task descriptions were supplied. Results below are point-in-time observations of public sites, not fixtures or future availability guarantees.

| Initial state | Trigger | Expected outcome | Observed evidence |
| --- | --- | --- | --- |
| Lucide icon grid | Search | Verify a narrowed icon set | The first take selected a guide after a failed search. After extending grid evidence and matching typing cadence, a fresh take filtered by `check`, 375 frames decoded |
| Heroicons library | Search | Show matching icons | `adjustments-horizontal` visible after filtering, 382 frames decoded |
| W3C APG tabs example | Change view | Show two distinct panels | A disclosure originally ranked first. Revised scoring and positioning verified two tab changes, 421 frames decoded |
| React homepage | Follow a link and read | Show a new page and a relevant section | Quick Start followed by the JSX section, 414 frames decoded |
| Books to Scrape | Browse details | Reach a book and its information | Detail view followed by product information, 503 frames decoded |
| Can I use | Search or open a feature | Stop when the product response cannot be verified | Same-site data POST blocked, four failed interactions and no video |
| Reused output directory | Start a job that cannot load | Never inherit prior success | Failed plan with a different job ID in `tests/url-browser.ts` |
| Mixed command and preview flags | Request a conflicting invocation | Reject before file, network or recording access | Refusal checks in `tests/guards.test.ts` |

The five clips were exported as 1920 × 1080 H.264 at 30 fps with AAC. Their render reports showed no quality warnings. The six-site sample is too small to predict success on other applications.

## Boundaries

Some sites load read-only data using POST, third-party APIs, workers, cookies, or an authenticated session. Discovery can fail on those sites. A generic GET allowance cannot certify the intent of an unknown server. Do not relax the policy to get a movie. For an explicitly approved private report use the host's existing authorized viewing surface, exclude unrelated UI, mask identifying details before rendering locally, and identify a replay of captured report views as such. Never pass session data to this CLI.
