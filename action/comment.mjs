// Optional, separate workflow_run job. Never execute or download PR files or artifacts.
import fs from 'node:fs';

const marker = '<!-- walkthrough-video -->';
const positive = (n) => Number.isSafeInteger(n) && n > 0;

async function api(method, route, body) {
  if (!process.env.GITHUB_TOKEN) throw Error('Expected a workflow-scoped GitHub token.');
  const response = await fetch('https://api.github.com' + route, {
    method,
    redirect: 'error',
    signal: AbortSignal.timeout(15000),
    headers: {
      Accept: 'application/vnd.github+json',
      Authorization: 'Bearer ' + process.env.GITHUB_TOKEN,
      'Content-Type': 'application/json',
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  if (!response.ok) throw Error('GitHub API returned ' + response.status + '.');
  return response.json();
}

export async function comment(event, repo, request = api, publish = false, retire = false) {
  const run = event.workflow_run;
  if (
    !/^[\w.-]+\/[\w.-]+$/.test(repo) ||
    event.action !== 'completed' ||
    run?.event !== 'pull_request' ||
    (run.conclusion !== 'success' && !(retire && ['failure','timed_out'].includes(run.conclusion))) ||
    run.path !== '.github/workflows/walkthrough.yml' ||
    run.repository?.full_name !== repo ||
    run.head_repository?.full_name !== repo ||
    !positive(run.id) ||
    !/^[0-9a-f]{40}$/.test(run.head_sha) ||
    run.pull_requests?.length !== 1
  )
    return 'skipped';
  const number = run.pull_requests[0].number;
  if (!positive(number)) return 'skipped';
  const prefix = '/repos/' + repo;
  const info = await request('GET', prefix + '/actions/runs/' + run.id + '/artifacts?per_page=100');
  const matches = info.artifacts.filter(
    (a) => a.name === 'walkthrough-' + run.head_sha && !a.expired && positive(a.id),
  );
  const unavailable = run.conclusion !== 'success' || !matches.length;
  if (matches.length > 1 || (unavailable && !retire)) return 'skipped';
  const thread = prefix + '/issues/' + number + '/comments';
  let previous;
  for (let page = 1; page <= 10; page++) {
    const comments = await request('GET', thread + '?per_page=100&page=' + page);
    previous = comments.find((c) => c.user?.login === 'github-actions[bot]' && c.body?.startsWith(marker));
    if (previous || comments.length < 100) break;
    if (page === 10) return 'skipped'; // Avoid duplicates when the entire history cannot be inspected.
  }
  // Re-read the current PR immediately before publishing. Late runs must not replace a newer preview.
  const pr = await request('GET', prefix + '/pulls/' + number);
  if (
    pr.state !== 'open' ||
    pr.draft ||
    pr.head?.repo?.full_name !== repo ||
    pr.head.sha !== run.head_sha ||
    pr.base?.repo?.full_name !== repo ||
    (previous && !positive(previous.id))
  )
    return 'skipped';
  // Only retire a link to a previous head. A delayed failed rerun must
  // never erase a successful preview of the same head or create a comment.
  if (unavailable) {
    if (!previous || !previous.body.includes('/artifacts/') || previous.body.endsWith('for '+run.head_sha.slice(0,8)+'.')) return 'skipped';
    if (!publish) return 'dry-run';
    await request('PATCH', prefix+'/issues/comments/'+previous.id, {
      body: marker+'\nNo verified preview for '+run.head_sha.slice(0,8)+'. Check the PR walkthrough run.'
    });
    return 'retired';
  }
  const url = 'https://github.com/' + repo + '/actions/runs/' + run.id + '/artifacts/' + matches[0].id;
  const body =
    marker +
    '\n[Download the walkthrough video and poster](' +
    url +
    ') for ' +
    run.head_sha.slice(0, 8) +
    '.';
  if (previous?.body === body) return 'unchanged';
  const method = previous ? 'PATCH' : 'POST';
  if (!publish) return 'dry-run';
  await request(method, previous ? prefix + '/issues/comments/' + previous.id : thread, { body });
  return method === 'PATCH' ? 'updated' : 'created';
}

if (import.meta.main) {
  if (process.env.GITHUB_EVENT_NAME !== 'workflow_run')
    throw Error('Use only in a trusted workflow_run job.');
  const event = JSON.parse(fs.readFileSync(process.env.GITHUB_EVENT_PATH, 'utf8'));
  console.log(await comment(event, process.env.GITHUB_REPOSITORY, api, process.argv.includes('--publish'), process.argv.includes('--retire-stale')));
}
