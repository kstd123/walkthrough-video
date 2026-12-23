# Diff → Launch: announce a new button or a new page from a local git diff

Use this when the user says something like: *"I added a button / a new page to my app — read the code changes and make a launch video for the new feature."*

Everything runs **locally**. The skill reads the local git history, drives a local browser with Playwright, renders with ffmpeg, and writes draft copy to local files. It never calls a cloud API and never posts anything.

## One command

```bash
node scripts/cli.mjs launch --repo /path/to/app --diff HEAD~1..HEAD \
  --url http://127.0.0.1:3000 --serve "npm run dev" \
  --out launch-out --template gradient-launch --gif
```

| Option | Meaning |
| --- | --- |
| `--repo <dir>` | The app's git repository (default `.`). Also the working directory for `--serve`, unless `--cwd` is given. |
| `--diff <range>` | Any git diff range: `HEAD~1..HEAD`, `main..HEAD`, `v1.2..v1.3`, a single commit. Default: `--base HEAD~1`, i.e. `HEAD~1..HEAD`. |
| `--staged` | Only staged changes (`git diff --cached`). |
| `--working` | Uncommitted changes: `git diff HEAD` plus untracked UI files. |
| `--pr <n>` | `gh pr diff <n>` in the repo (needs a local `gh` login). If `gh` is missing or fails, it falls back to a local `pr-<n>` / `refs/pull/<n>/head` ref, else the default range, and records a note in `diff-summary.json`. |
| `--url`, `--serve` | Where the **new** version of the app runs (localhost is fine). |
| `--feature`, `--title` | Override the inferred feature name / intro title. |
| `--template`, `--aspect`, `--gif`, `--music` | Same as `run`. |
| `--dry-run` | Stop after the diff summary, storyboard and launch pack drafts (no recording). |

Diff analysis alone:

```bash
node scripts/diff_launch.mjs --repo /path/to/app --diff main..HEAD --out launch-out
```

## What happens

1. **Diff analysis** (`diff-summary.json`). The unified diff of `.html`, `.jsx`, `.tsx`, `.vue`, `.svelte`, `.js`, `.ts` and `.css` files is parsed. Added lines are scanned for new buttons, links, inputs, tabs and dialogs (including JSX/Vue components such as `<Button>`, `<Link>`, `<Modal>` and elements created with `document.createElement`). For each one it keeps `id`, `data-testid`, `aria-label`, visible text, class and candidate selectors. Elements that were removed and re-added unchanged (moved or reformatted) are ignored. New routes/pages come from new page files (`*.html`, Next.js `app/**/page.*` and `pages/*`, SvelteKit `+page.svelte`), `<Route path>`, router configs, and `href`/`to` links. The feature name is inferred from the first new control's label (or the new page), and the summary from the commit subjects.
2. **Live matching** (Playwright). The app is opened at `--url`. Each detected element is looked up in the live DOM with its candidate selectors. If none is visible on the home view, nav tabs are tried to reveal it. New routes are loaded to check that they exist. A dry-run click on the new control tells what it opens: a dialog, a new view/page, or a changed state.
3. **Focused storyboard** (`storyboard.launch.json`). It opens with "What's new: <feature>", then:
   - new control: zoom to it and click it (controls whose label looks destructive, such as delete/pay/删除, are only hovered, using the same danger-word guard as `explore`), then hold on the dialog or new view it reveals;
   - new page: click the new nav link if there is one, otherwise `goto` the route, then show and scroll the new view.

   `_launch` in the file records the hero element, route, outcome and notes.
4. **Record + render** through the normal `record` and `render` pipeline: MP4, poster, optional GIF.
5. **Launch pack** (`launch-pack.md`, `launch-pack.json`): changelog / release notes, a GitHub PR / Release description with the GIF/MP4 embedded by relative path, an X post in English and Chinese, a Xiaohongshu / WeChat announcement in Chinese, and a README "What's New" snippet. These are drafts only.

## Workflow for the coding agent

1. **Get the code locally.** Use the user's checkout, or clone it:
   ```bash
   git clone https://github.com/<owner>/<repo>.git /tmp/<repo> && cd /tmp/<repo>
   gh pr checkout <n>            # optional: a PR, fetched locally
   git log --oneline -5          # pick the range that contains the new feature
   ```
   Check out the version that contains the new feature, and make sure `--url` serves that version (not an old build).
2. **Find how to run it** (`package.json` scripts, static files → `python3 -m http.server`).
3. **Run `launch`** with the right range (`--diff main..HEAD`, `--pr <n>`, or `--working`).
4. **Check** `diff-summary.json` (were the right elements found?), `storyboard.launch.json` (`_launch.hero` / `_launch.route`, notes) and `capture/timeline.json` (every step `ok: true`).
5. **Look at frames**: `ffmpeg -i launch-out/<file>.mp4 -vf "fps=1,scale=384:-1,tile=6x4" -frames:v 1 sheet.png`. Confirm the new button/page is visible and the result of clicking it is in frame. If needed, edit `storyboard.launch.json` (captions, `zoom`, `context`) and re-run `node scripts/cli.mjs run launch-out/storyboard.launch.json --template ... --out launch-out`.
6. **Polish the copy** in `launch-pack.md`: rewrite captions and posts as benefits, add the product name and links. Relative asset paths in the pack are relative to the output folder; adjust them when pasting into a README or release.
7. **Hand over** the MP4, GIF, poster and the launch pack. Publishing is the user's decision; the skill never posts.

## Limitations

- Heuristic text parsing of the diff, not a full AST: UI built entirely at runtime from data (e.g. menu items from a JSON config) may not be detected. Use `--feature` and edit the storyboard in that case.
- The new element must be reachable from `--url` (home view, a nav tab, or a new route).
- If the diff adds several new controls, the most prominent visible one (button > tab > link > input, non-destructive first) becomes the hero; add steps for the others by hand.
- Camera framing comes from the shared renderer; a click near an edge may crop the opposite edge.
