# Walkthrough video for pull requests

Capture a visible new button, tab or input. The read-only job produces a checked WebM and a poster in a seven-day GitHub artifact. It leaves the raw capture, DOM, diff, storyboard and logs out of the upload. No comment is posted by default.

## Install a pinned workflow

With Node 24, run `node action/install.mjs --repo /path/to/target --pin REVIEWED_COMMIT_SHA` from a reviewed walkthrough-video checkout. Use the full 40-character SHA from this repository. The installer writes local files only. It refuses conflicting workflows. Review and commit them in the target repository when authorized. Add `--comment` only if the owner wants a separate privileged workflow to create or refresh a single PR comment. No publishing happens during installation.

A new head cancels an older capture. The optional link workflow checks the current SHA again, retires old links when the new head has no verified preview, and leaves a successful link intact on a delayed failed rerun for the same SHA. A draft, closed or fork PR is skipped. The artifact expires in seven days. Rerun capture to refresh an expired link.

## Start with a standalone page

Save the following as `.github/workflows/walkthrough.yml`. Replace `REVIEWED_COMMIT_SHA` with a reviewed 40-character commit from this repository. The runner needs Node 24 and a locally installed Chrome or Chromium. The action builds its own pinned CLI in the Actions tool directory.

```yaml
name: PR walkthrough
on:
  pull_request:
    types: [opened, synchronize, reopened, ready_for_review]
permissions:
  contents: read
concurrency:
  group: walkthrough-${{ github.event.pull_request.number }}
  cancel-in-progress: true
jobs:
  preview:
    if: github.event.pull_request.head.repo.full_name == github.repository && !github.event.pull_request.draft
    runs-on: ubuntu-24.04
    timeout-minutes: 20
    steps:
      - uses: actions/setup-node@249970729cb0ef3589644e2896645e5dc5ba9c38 # v6
        with:
          node-version: '24'
          package-manager-cache: false
      - uses: actions/checkout@d23441a48e516b6c34aea4fa41551a30e30af803 # v6
        with:
          ref: ${{ github.event.pull_request.head.sha }}
          fetch-depth: 0
          persist-credentials: false
      - uses: kstd123/walkthrough-video/action@REVIEWED_COMMIT_SHA
        id: preview
```

By default, the action reads just the committed root `index.html` from Git, capped at 1 MB. Use inline styles and data images. The temporary server exposes only that page. Scripts are disabled. The action never runs install, build or serve commands from the PR.

## Preview a built app

A trusted service on the same runner can provide a disposable preview with synthetic data. Add these inputs to the last step. Supply the fixed URL in the reviewed workflow. Never take it from a PR title, branch, diff or field.

```yaml
        with:
          url: http://127.0.0.1:4173/dashboard
          trusted-js: 'true'
```

Enable `trusted-js` only for separately vetted app code. It permits same-origin and inline scripts on that preview. Leave it off for untrusted HTML. The browser allows GET and HEAD on the exact pinned origin. It blocks redirects, WebSockets, service workers and foreign subresources. Only hover actions are generated. No link from a diff is followed. Use an ephemeral runner with no secrets, credentials or private data available to the page. The request filter alone cannot isolate a malicious browser workload. Follow [GitHub’s guidance for untrusted code](https://docs.github.com/en/actions/reference/security/secure-use#mitigating-the-risks-of-untrusted-code-checkout).

The action skips drafts, forks, changes over 20,000 lines, missing static pages, unmatched controls and results needing review. A missing base or a mismatched checkout fails the job. For a successful upload, `steps.preview.outputs.ready` is `true` and `steps.preview.outputs.artifact-url` points to the artifact. For the repository's own push or manual smoke test, `demo: 'true'` records the offline Lumo example.

## Optional single PR comment

Install this second workflow only after reviewing the helper and deciding to post artifact links. Save it on the default branch. The first workflow must retain the name and path above. The second job checks the originating workflow, repository, run conclusion, artifact name and current PR head. It never checks out PR code or downloads artifacts. It updates the bot's existing marker comment. Remove `--publish` for a read-only dry run.

```yaml
name: Link walkthrough
on:
  workflow_run:
    workflows: [PR walkthrough]
    types: [completed]
permissions:
  actions: read
  contents: read
  pull-requests: write
concurrency:
  group: link-walkthrough-${{ github.event.workflow_run.head_branch }}
jobs:
  link:
    if: github.event.workflow_run.event == 'pull_request' && github.event.workflow_run.conclusion == 'success' && github.event.workflow_run.head_repository.full_name == github.repository
    runs-on: ubuntu-24.04
    steps:
      - uses: actions/checkout@d23441a48e516b6c34aea4fa41551a30e30af803 # v6
        with:
          repository: kstd123/walkthrough-video
          ref: REVIEWED_COMMIT_SHA
          sparse-checkout: action
          persist-credentials: false
      - run: node action/comment.mjs --publish
        env:
          GITHUB_TOKEN: ${{ secrets.GITHUB_TOKEN }}
```

The optional helper uses [GitHub issue comments](https://docs.github.com/en/rest/issues/comments). A skipped or expired artifact never triggers a post.

## Check locally

Run `npm ci`, `npm run build`, `node --test tests/action.test.ts` and `node tests/action-preview.ts` from the repository root. The last command uses temporary Git commits, a synthetic loopback app and an isolated browser. The comment tests use mocked responses only.
