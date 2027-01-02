import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { planFromTask } from '../packages/cli/src/auto.mjs';
import { mergePrivacy } from '../packages/cli/src/privacy.mjs';
import { checkPreviewFlags, unsafeAction } from '../packages/cli/src/safety.mjs';
import { main } from '../packages/cli/src/main.ts';
import { read, type Options } from '../packages/cli/src/common.ts';

const button = (id: string, text: string, extra = {}) => ({
  id, selector: '#' + id, text, tag: 'button', type: 'button', overlay: true, ...extra,
});

// Feed the actual live planner a changing control inventory. No browser or
// server is needed and an attempted submit is observable even if planning fails.
async function create(controls: Options[], clicks: string[]) {
  const page = {
    title: async () => 'Demo',
    locator: () => ({ first: () => ({ innerText: async () => 'Demo' }) }),
    evaluate: async () => clicks.length
      ? [button('title', '', { tag: 'input', type: 'text' }), ...controls]
      : [button('new', 'Create', { overlay: false })],
    waitForTimeout: async () => {},
  };
  await planFromTask({
    url: 'about:blank',
    task: '新建一篇文章“演示”',
    log: () => {},
    live: page,
    onStep: async (s: Options) => {
      if (s.action === 'click') clicks.push(s.target);
    },
  } as any);
}

test('a more highly ranked publish or send action cannot beat Save draft', async () => {
  for (const text of ['Save and publish', '保存并发布', 'Save & send', 'Save + share', '保存并发送']) {
    const clicks: string[] = [];
    await create([
      button('primary', text, { type: 'submit' }),
      button('draft', 'Save draft'),
    ], clicks);
    assert.deepEqual(clicks, ['#new', '#draft']);
  }
});

test('ambiguous, external and hidden-label submits fail closed without Enter or a background click', async () => {
  for (const controls of [
    [button('A', 'Save'), button('B', 'Save')],
    [button('saveAndPublish', 'Save')],
    [button('primary', 'Save', { aria: '发布' })],
    [button('primary', 'Save', { destination: '/send' })],
    [button('primary', 'Save', { label: 'Share' })],
  ]) {
    const clicks: string[] = [];
    await assert.rejects(create([...controls, button('back', 'Create', { overlay: false })], clicks),
      /submit/i);
    assert.deepEqual(clicks, ['#new']);
  }
  assert.equal(unsafeAction('PayNow'), true);
  assert.equal(unsafeAction('Ｐｕｂｌｉｓｈ'), true);
  assert.equal(unsafeAction('发送邀请'), true);
  assert.equal(unsafeAction('Create task'), false);
});

test('privacy rules extend both lists, preserve options and never mutate the original', () => {
  const board = { selectors: ['#client'], usernames: ['Alice'], detectUsernames: false };
  const merged = mergePrivacy(board, { selectors: ['#client', '#team'], usernames: ['Bob'] });
  assert.deepEqual(merged, {
    selectors: ['#client', '#team'], usernames: ['Alice', 'Bob'], detectUsernames: false,
  });
  assert.deepEqual(mergePrivacy(board, { selectors: [] }), board);
  assert.deepEqual(mergePrivacy(false, { selectors: ['.marked'] }), { selectors: ['.marked'], usernames: [] });
  assert.throws(() => mergePrivacy(board, { usernames: 'Alice' }), /usernames/);
  assert.throws(() => mergePrivacy(board, { selectors: [null] }), /selectors/);
  assert.throws(() => mergePrivacy(board, null), /rules object/);
});

test('unsupported preview combinations stop before reading files, accessing pages or creating output', async () => {
  for (const command of ['run', 'record', 'rerun', 'launch', 'auto', 'demo', 'edit', 'render', 'preview', 'explore']) {
    for (const flag of ['--plan-only', '--dry-run']) {
      if (flag === '--plan-only' && ['auto', 'demo'].includes(command)) continue;
      if (flag === '--dry-run' && command === 'launch') continue;
      await assert.rejects(main([command, 'nonexistent.json', flag]), /Unsupported --/);
    }
  }
  assert.throws(() => checkPreviewFlags(['auto', '--plan-only', '--dry-run']), /Unsupported/);
  assert.throws(() => checkPreviewFlags(['launch', '--dry-run=false']), /Unsupported/);
  assert.doesNotThrow(() => checkPreviewFlags(['launch', '--dry-run']));
});

test('auto --plan-only writes only an unverified draft even for an unreachable URL', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'wv-plan-'));
  try {
    await main(['auto', '--url', 'http://127.0.0.1:9', '--task', 'Create a task', '--plan-only', '--out', dir]);
    assert.equal(read(path.join(dir, 'job.json')).stage, 'review');
    assert.equal(read(path.join(dir, 'intent.json')).steps[0].verified, false);
    assert.deepEqual(fs.readdirSync(dir).sort(), ['intent.json', 'job.json']);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('URL-only preview refuses conflicting commands, unsafe targets and duplicate input before loading', async () => {
  const url = 'https://example.org/';
  for (const args of [
    ['--url', url, 'run', 'unsafe.json', '--plan-only'],
    ['--url=' + url, 'record', 'unsafe.json', '--plan-only'],
    [url, 'other', '--plan-only'], [url, '--url', url],
    ['auto', '--url', url, '--url', url], ['auto', '--url', url, '--task='],
    [url, '--serve', 'false'], [url, '--mode', 'native'],
    ['auto', '--url', 'file:///private/index.html'], ['--url', 'https://example.org/?session=123'],
  ]) await assert.rejects(main(args), /Provide only one URL|auto --url|standard mode|public read-only/);
});
