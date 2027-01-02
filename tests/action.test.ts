import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import {execFileSync} from 'node:child_process';
import {install} from '../action/install.mjs';
import { comment } from '../action/comment.mjs';
import { hasMatch, plan, previewUrl, stage } from '../action/run.mjs';
import { assertLocalTarget, localOptions } from '../packages/cli/src/local-guard.ts';

const repo = 'example/repo';
const head = 'a'.repeat(40);
const base = 'b'.repeat(40);
const local = 'http://127.0.0.1:4800';
const ref = (sha: string) => ({ repo: { full_name: repo }, sha });
const pr = { state: 'open', base: ref(base), head: ref(head) };

test('only the exact same-repository PR event or explicit demo can run', () => {
  const env = { GITHUB_REPOSITORY: repo, GITHUB_EVENT_NAME: 'pull_request', WV_URL: local };
  const metadata = { pull_request: pr };
  assert.equal(plan(env, metadata)?.head, head);
  assert.equal(plan({ ...env, WV_URL: '' }, metadata)?.url, null);
  assert.throws(() => plan({ ...env, WV_URL: '', WV_TRUSTED_JS: 'true' }, metadata));
  for (const event of ['push', 'pull_request_target', 'workflow_run', 'issues']) {
    assert.throws(() => plan({ ...env, GITHUB_EVENT_NAME: event }, metadata));
  }
  for (const patch of [
    { draft: true },
    { state: 'closed' },
    { head: { repo: { full_name: 'fork/repo' } } },
    { head: null },
  ]) {
    assert.equal(plan(env, { pull_request: { ...pr, ...patch } }), null);
  }
  assert.throws(() => plan(env, { pull_request: { ...pr, head: ref('--help') } }));
  assert.throws(() => plan({ ...env, WV_DEMO: 'true' }, metadata));
  assert.equal(plan({ WV_DEMO: 'true', GITHUB_EVENT_NAME: 'push', GITHUB_SHA: head }, {})?.demo, true);
});

test('pin the page, disable serve commands and require explicit trust for same-origin JS', () => {
  for (const url of [
    'https://example.org',
    'http://127.0.0.1',
    'http://127.0.0.1:1023',
    'http://user@127.0.0.1:3000',
    local + '?token=secret',
    local + '#foo',
    local + '//bad.com',
    local + '\\evil',
    local + '\n--serve',
    'file:///private',
  ]) {
    assert.throws(() => previewUrl(url));
  }
  assert.equal(previewUrl(local + '/ui').href, local + '/ui');
  const old = { ...process.env };
  try {
    process.env.WV_LOCAL_ORIGIN = local;
    delete process.env.WV_TRUSTED_JS;
    assert.doesNotThrow(() => assertLocalTarget(local + '/preview'));
    assert.deepEqual(localOptions(), { serviceWorkers: 'block', javaScriptEnabled: false });
    assert.throws(() => assertLocalTarget(local, { command: 'npm start' }));
    assert.throws(() => assertLocalTarget(local + '1'));
    assert.throws(() => assertLocalTarget('file:///tmp/foo'));
    process.env.WV_TRUSTED_JS = '1';
    assert.equal(localOptions().javaScriptEnabled, true);
    delete process.env.WV_LOCAL_ORIGIN;
    assert.deepEqual(localOptions(), {});
  } finally {
    for (const key of ['WV_LOCAL_ORIGIN', 'WV_TRUSTED_JS']) {
      if (old[key] === undefined) delete process.env[key];
      else process.env[key] = old[key];
    }
  }
});

test('no artifact for a missing match, unsafe operation, route or stale diff', () => {
  const job = { range: base + '..' + head, url: previewUrl(local) };
  const hero = { kind: 'button', selector: '#new', danger: false };
  const board = {
    url: job.url.href,
    _launch: { range: job.range, hero },
    steps: [{ action: 'hover', target: '#new' }],
  };
  assert.ok(hasMatch(board, job));
  assert.ok(!hasMatch({ ...board, steps: [{ action: 'click', target: '#new' }] }, job));
  for (const patch of [
    { hero: null },
    { hero: { ...hero, danger: true } },
    { range: head },
    { route: { route: '/from-pr' } },
  ])
    assert.ok(!hasMatch({ ...board, _launch: { ...board._launch, ...patch } }, job));
});

test('upload boundary copies just verified files and rejects traversal or links', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'wv-test-'));
  try {
    const out = path.join(dir, 'recording');
    fs.mkdirSync(out);
    const file = path.join(out, 'test.webm'),
      poster = path.join(out, 'test.png'),
      outside = path.join(dir, 'outside.webm');
    for (const f of [file, poster, outside, path.join(out, 'private.log')]) fs.writeFileSync(f, 'fixture');
    function prepare(source: string, status = 'checked') {
      const data = {
        version: 3,
        engine: 'canvas-webcodecs',
        mode: 'standard',
        renders: [{ file: source, poster, qa: { status }, output: { decodedFrames: 12 } }],
      };
      fs.writeFileSync(path.join(out, 'render-report.json'), JSON.stringify(data));
      const dest = fs.mkdtempSync(path.join(dir, 'stage-'));
      return stage(out, dest) ? fs.readdirSync(dest).sort() : [];
    }
    assert.deepEqual(prepare(file), ['poster.png', 'video.webm']);
    assert.deepEqual(prepare(file, 'review'), []);
    assert.throws(() => prepare(outside));
    const link = path.join(out, 'link.webm');
    fs.linkSync(outside, link);
    assert.throws(() => prepare(link));
    if (process.platform !== 'win32') {
      const sym = path.join(out, 'sym.webm');
      fs.symlinkSync(outside, sym);
      assert.throws(() => prepare(sym));
    }
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('optional comments verify the workflow and current head, update once, and skip stale runs', async () => {
  const run = {
    id: 3,
    head_sha: head,
    repository: pr.base.repo,
    head_repository: pr.head.repo,
    event: 'pull_request',
    conclusion: 'success',
    path: '.github/workflows/walkthrough.yml',
    pull_requests: [{ number: 5 }],
  };
  const event = { action: 'completed', workflow_run: run };
  const calls: string[] = [];
  let body = '',
    current = pr,
    artifact = 123;
  async function request(method: string, route: string, data?: { body: string }) {
    if (method !== 'GET') {
      calls.push(method + ' ' + route);
      body = data!.body;
      return {};
    }
    if (route.includes('/artifacts'))
      return { artifacts: artifact ? [{ id: artifact, name: 'walkthrough-' + head }] : [] };
    if (route.includes('/pulls/')) return current;
    if (route.includes('/comments'))
      return [
        { user: { login: 'some-user' }, id: 9, body: '<!-- walkthrough-video -->' },
        ...(body ? [{ user: { login: 'github-actions[bot]' }, id: 7, body }] : []),
      ];
    throw Error('Unexpected route');
  }
  assert.equal(await comment(event, repo, request), 'dry-run');
  assert.equal(await comment(event, repo, request, true), 'created');
  assert.equal(await comment(event, repo, request, true), 'unchanged');
  artifact++;
  assert.equal(await comment(event, repo, request, true), 'updated');
  current = { ...pr, head: ref(base) };
  assert.equal(await comment(event, repo, request, true), 'skipped');
  current = pr;
  artifact = 0;
  assert.equal(await comment(event, repo, request, true), 'skipped');
  for (const patch of [
    { event: 'pull_request_target' },
    { head_repository: { full_name: 'fork/repo' } },
    { path: 'wrong.yml' },
    { conclusion: 'failure' },
  ]) {
    assert.equal(
      await comment({ ...event, workflow_run: { ...run, ...patch } }, repo, request, true),
      'skipped',
    );
  }
  assert.equal(await comment(event,repo,request,true,true),'skipped');
  body=body.replace(head.slice(0,8),base.slice(0,8));
  assert.equal(await comment(event,repo,request,true,true),'retired');
  assert(!body.includes('/artifacts/'));
  assert.equal(await comment(event,repo,request,true,true),'skipped');
  assert.deepEqual(calls, [
    'POST /repos/' + repo + '/issues/5/comments',
    'PATCH /repos/' + repo + '/issues/comments/7',
    'PATCH /repos/' + repo + '/issues/comments/7',
  ]);
});

test('installer uses reviewed pins, separates write permission and preserves edited workflows',()=>{
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'wv-workflow-'));
  try {
    execFileSync('git',['init','-q',dir]);
    const opts={repo:dir,pin:head,comment:true};
    assert.throws(()=>install({...opts,pin:'main'}));
    const nested=path.join(dir,'sub project');
    fs.mkdirSync(nested);
    assert.throws(()=>install({...opts,repo:nested}),/repository root/);
    assert.equal(fs.existsSync(path.join(nested,'.github')),false);
    const workflowLink=path.join(dir,'.github');
    fs.symlinkSync(nested,workflowLink,process.platform==='win32'?'junction':'dir');
    assert.throws(()=>install(opts),/real workflow directories/);
    fs.unlinkSync(workflowLink);
    const [record,link]=install(opts);
    assert.deepEqual(install(opts),[record,link]);
    const yml=fs.readFileSync(record,'utf8');
    assert.ok(yml.includes('/action@'+head) && yml.includes('synchronize'));
    assert.doesNotMatch(yml,/write|pull_request_target/);
    assert.match(fs.readFileSync(link,'utf8'),/--retire-stale/);
    fs.writeFileSync(record,'custom');
    assert.throws(()=>install(opts));
    assert.equal(fs.readFileSync(record,'utf8'),'custom');
  } finally { fs.rmSync(dir,{recursive:true,force:true}); }
});
