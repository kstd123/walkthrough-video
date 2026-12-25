import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test, { type TestContext } from 'node:test';
import {
  extractMobile,
  mobilePlan,
  propose,
  risky,
  selector,
  story,
  type Platform,
} from '../packages/cli/src/mobile/plan.ts';

function patch(file: string, code: string, removed = '', start = 1) {
  const lines = code.split('\n'),
    old = removed ? removed.split('\n') : [];
  return [
    'diff --git a/' + file + ' b/' + file,
    '--- a/' + file,
    '+++ b/' + file,
    '@@ -1,' + old.length + ' +' + start + ',' + lines.length + ' @@',
    ...old.map((l) => '-' + l),
    ...lines.map((l) => '+' + l),
    '',
  ].join('\n');
}
const swift = 'Button("Preview") { shown.toggle() }\nif shown { Text("New panel") }';
const plan = (diff: string, platform: Platform = 'ios', task = '') =>
  propose(platform, 'test', extractMobile(diff, platform, task));

function repo(t: TestContext) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'wv 移动 diff-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const git = (...args: string[]) =>
    execFileSync('git', ['-C', root, ...args], {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'pipe'],
      env: { ...process.env, GIT_CONFIG_GLOBAL: path.join(root, '.empty-gitconfig'), GIT_CONFIG_NOSYSTEM: '1' },
    }).trim();
  const write = (name: string, value: string) => {
    const file = path.join(root, name);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, value);
    return file;
  };
  const commit = () => {
    git('add', '.');
    git(
      '-c',
      'user.name=Test',
      '-c',
      'user.email=test@example.invalid',
      'commit',
      '--no-gpg-sign',
      '-m',
      'Add test UI',
    );
    return git('rev-parse', 'HEAD');
  };
  git('init', '-q');
  write('README.md', 'First');
  const initial = commit();
  return { root, git, write, commit, initial };
}

test('SwiftUI groups accessibility modifiers with their views and preserves line numbers', () => {
  const diff = patch(
    'Inbox.swift',
    [
      'Text("Inbox")',
      'Button("Preview") {',
      '    shown.toggle()',
      '}',
      '.accessibilityIdentifier("preview-button")',
      'if shown {',
      '  Text(verbatim: "New panel")',
      '    .accessibilityIdentifier("preview-done")',
      '}',
    ].join('\n'),
    '',
    20,
  );
  const p = plan(diff);
  assert.equal(p.needsReview, false);
  assert.deepEqual(p.story?.steps, [
    {
      action: 'tap',
      target: 'id:preview-button',
      expect: 'id:preview-done',
      caption: 'Preview → New panel',
    },
  ]);
  assert.equal(p.candidates.find((c) => c.kind === 'control')?.line, 24);
  assert.equal(p.candidates.find((c) => c.selector === 'id:preview-done')?.line, 27);
  assert.equal(p.candidates.length, 3);
  assert.equal(plan(diff, 'android').needsReview, true);
});

test('imperative views use the receiver to distinguish a control from a result', () => {
  const java = patch(
    'Screen.java',
    [
      'Button chip = new Button(this);',
      'chip.setText("Sort");',
      'chip.setOnClickListener(v -> {',
      '  if (sorted) summary.setText("Newest first");',
      '  else summary.setText("Unsorted");',
      '});',
    ].join('\n'),
  );
  assert.deepEqual(plan(java, 'android').story?.steps, [
    { action: 'tap', target: 'text:Sort', expect: 'text:Newest first', caption: 'Sort → Newest first' },
  ]);
  const swift = patch(
    'Screen.swift',
    [
      'let action = UIButton(type: .system)',
      'action.accessibilityIdentifier = "go-button"',
      'action.setTitle("Go", for: .normal)',
      'if open { status.text = "Ready" }',
    ].join('\n'),
  );
  assert.equal(plan(swift).story?.steps[0].target, 'id:go-button');
  const objc = patch(
    'Screen.m',
    '[chip setTitle:@"Go" forState:UIControlStateNormal];\nif (open) status.text = @"Ready";',
  );
  assert.equal(plan(objc).story?.steps[0].expect, 'text:Ready');
});

test('Android XML, Compose, Dart and JSX handle multiline controls without tapping child labels', () => {
  const xml = patch(
    'res/layout/main.xml',
    [
      '<Button',
      '    android:id="@+id/show_orders"',
      '    android:text="Orders" />',
      '<TextView android:id="@+id/details"',
      '    android:visibility="gone"',
      '    android:text="@string/empty" />',
    ].join('\n'),
  );
  assert.deepEqual(plan(xml, 'android').story?.steps, [
    {
      action: 'tap',
      target: 'id:show_orders',
      expect: 'id:details',
      caption: 'Orders',
    },
  ]);
  const compose = patch(
    'Main.kt',
    [
      'Button(',
      '  onClick = { enabled = true },',
      '  modifier = Modifier.testTag("promo-button")',
      ') { Text(text = "Open promo") }',
      'if (enabled) {',
      '  Text(text = "Today only", modifier = Modifier.testTag("promo-shown"))',
      '}',
    ].join('\n'),
  );
  assert.deepEqual(plan(compose, 'android').story?.steps, [
    {
      action: 'tap',
      target: 'id:promo-button',
      expect: 'id:promo-shown',
      caption: 'Open promo → Today only',
    },
  ]);
  const dart = patch(
    'Home.dart',
    "ElevatedButton(onPressed: () {}, child: Text('Read')),\nif (open) Text('Message'),",
  );
  assert.equal(plan(dart).story?.steps[0].target, 'text:Read');
  const jsx = patch(
    'Main.tsx',
    [
      '<Pressable testID="open-items" onPress={() => setOpen(true)}>',
      '  <Text>Open items</Text>',
      '</Pressable>',
      '{open && <Text testID="done">Items loaded</Text>}',
    ].join('\n'),
  );
  assert.equal(plan(jsx).story?.steps[0].target, 'id:open-items');
  assert.equal(plan(jsx).story?.steps[0].expect, 'id:done');
});

test('removed, moved, commented and unchanged UI never produce a new action', () => {
  const fake = patch(
    'Companion.swift',
    [
      '// Button("Comment")',
      '/*',
      'Button("Comment") {}',
      'Text("Ignored")',
      '*/',
      'let sample = "Button(\\"Skip\\")"',
      '"""',
      'Button("Sample") {}',
      '"""',
    ].join('\n'),
  );
  assert.deepEqual(extractMobile(fake, 'ios'), []);
  for (const file of [
    'Tests/Screen.swift',
    'AppTests/Screen.swift',
    'ScreenUITests.swift',
    'vendor/lib.swift',
    'README.md',
  ]) {
    assert.deepEqual(extractMobile(patch(file, swift), 'ios'), []);
  }
  assert.deepEqual(extractMobile(patch('Old.swift', '', swift) + patch('New.swift', swift), 'ios'), []);
  assert.equal(
    plan(patch('Screen.swift', swift.replace('toggle()', 'toggleNow()'), swift)).needsReview,
    true,
  );
  assert.equal(
    plan(
      patch(
        'Screen.swift',
        'Button("Preview") { show() }\n.accessibilityIdentifier("preview")\nText("Done")',
        'Button("Preview") { show() }',
      ),
    ).needsReview,
    true,
  );
  const context =
    '--- a/TestView.swift\n+++ b/TestView.swift\n@@ -9,2 +9,3 @@\n Button("Existing") { }\n+Text("New")\n Text("Unchanged")\n';
  assert.deepEqual(
    extractMobile(context, 'ios').map((c) => c.line),
    [10],
  );
  assert.equal(plan(context).needsReview, true);
});

test('ambiguous controls, missing results and detached outcomes require review', () => {
  const a = patch('Screen.swift', swift);
  const b = patch('Sheet.swift', 'Button("Inspect") { show = true }\nif show { Text("Inspection") }');
  assert.equal(plan(a + b).needsReview, true);
  assert.equal(plan(a + b, 'ios', 'Show Inspect').story?.steps[0].target, 'text:Inspect');
  assert.equal(plan(a + a, 'ios', 'Preview').needsReview, true);
  assert.equal(
    plan(patch('One.swift', 'Button("Preview") {}') + patch('Two.swift', 'Text("Done")')).needsReview,
    true,
  );
  assert.equal(plan(patch('Screen.swift', swift + '\nif other { Text("Other") }')).needsReview, true);
});

test('unsafe labels, actions, device overrides and non-demo inputs are rejected', () => {
  for (const value of [
    'text:Pay',
    'text:删除账号',
    'id:pass_code',
    'text:copy to user@example.org',
    'id:to\u200bken',
    'text:登录',
  ]) {
    assert.throws(() => selector(value));
  }
  assert.ok(risky('sign-in'));
  assert.ok(risky('S\u200becret'));
  assert.throws(() => mobilePlan({ platform: 'ios', task: '点击删除，看到完成' }), /Unsafe/);
  assert.throws(() =>
    story({ steps: [{ action: 'tap', target: 'id:go', expect: 'id:done', shell: 'echo demo' }] }),
  );
  assert.throws(() =>
    story({ device: 'other', steps: [{ action: 'tap', target: 'id:go', expect: 'id:done' }] }),
  );
  assert.throws(() =>
    story({ steps: [{ action: 'type', target: 'id:go', expect: 'id:done', text: 'hello; ls' }] }),
  );
  assert.throws(() =>
    story({
      steps: [{ action: 'tap', target: 'id:go', expect: 'id:done' }],
      masks: [{ x: 0, y: 0, w: 1.1, h: 1 }],
    }),
  );
  assert.equal(
    plan(patch('Screen.swift', 'Button("Delete") {}.accessibilityIdentifier("continue")\nText("Done")'))
      .needsReview,
    true,
  );
  assert.equal(
    plan(patch('Screen.swift', 'Button("Preview") { submitOrder() }\nText("Done")')).needsReview,
    true,
  );
});

test('explicit instructions produce a bounded chain with visible result predicates', () => {
  const p = mobilePlan({ platform: 'ios', task: '点击“收件箱”，然后点击筛选，看到仅看未读。' });
  assert.deepEqual(
    p.story?.steps.map((s) => [s.target, s.expect]),
    [
      ['text:收件箱', 'text:筛选'],
      ['text:筛选', 'text:仅看未读'],
    ],
  );
  const q = mobilePlan({
    platform: 'android',
    task: 'Open Inbox, then tap Filter, see Results; swipe up on id:list, see text:Done.',
  });
  assert.equal(q.story?.steps[0].expect, 'text:Filter');
  assert.equal(q.story?.steps[2].direction, 'up');
  assert.equal(mobilePlan({ platform: 'ios', task: 'Tap Details' }).needsReview, true);
  assert.throws(() => mobilePlan({ platform: 'ios', target: 'text:On', expect: 'text:On' }));
  assert.throws(() =>
    mobilePlan({ platform: 'ios', target: 'text:On', expect: 'text:Off', working: true }),
  );
});

test('Git resolves named ranges to immutable hashes and separates working, staged and history', (t) => {
  const { root, git, write, commit, initial } = repo(t);
  const opts = { platform: 'ios', repo: root };
  assert.throws(() => mobilePlan(opts), /Missing Git revision/);
  write('Inbox.swift', swift);
  assert.equal(mobilePlan({ ...opts, staged: true }).needsReview, true);
  const untracked = mobilePlan({ ...opts, working: true });
  assert.equal(untracked.story?.steps[0].expect, 'text:New panel');
  assert.equal(untracked.baseRevision, initial);
  git('add', 'Inbox.swift');
  assert.equal(mobilePlan({ ...opts, staged: true }).story?.steps[0].target, 'text:Preview');
  write('Inbox.swift', swift.replace('Preview', 'Explore'));
  assert.equal(mobilePlan({ ...opts, working: true }).story?.steps[0].target, 'text:Explore');
  assert.equal(mobilePlan({ ...opts, staged: true }).story?.steps[0].target, 'text:Preview');
  const first = commit();
  const prior = mobilePlan(opts);
  assert.equal(prior.scope, 'HEAD~1..HEAD');
  assert.equal(prior.revision, first);
  assert.equal(prior.baseRevision, initial);
  assert.match(prior.diffHash!, /^[a-f\d]{64}$/);
  write('README.md', 'Doc only');
  const second = commit();
  assert.equal(mobilePlan(opts).needsReview, true);
  const explicit = mobilePlan({ ...opts, diff: initial + '..' + first });
  assert.equal(explicit.revision, first);
  assert.equal(explicit.diffHash, prior.diffHash);
  assert.equal(mobilePlan({ ...opts, base: initial }).revision, second);
  assert.equal(mobilePlan({ ...opts, diff: initial + '...HEAD' }).baseRevision, initial);
  assert.throws(() => mobilePlan({ ...opts, base: 'not-a-ref' }), /Missing Git revision/);
  assert.throws(() => mobilePlan({ ...opts, base: '--output=other' }));
  assert.throws(() => mobilePlan({ ...opts, diff: 'HEAD' }));
  assert.throws(() => mobilePlan({ ...opts, diff: 'HEAD~1..HEAD', staged: true }));
  assert.throws(() => mobilePlan({ ...opts, pr: '50' }));
});

test('three-dot resolves the fork point, not the left tip, and never modifies checkout', (t) => {
  const { root, git, write, commit, initial } = repo(t);
  git('checkout', '-q', '-b', 'topic');
  write('Inbox.swift', swift);
  const topic = commit();
  git('checkout', '-q', '-b', 'base', initial);
  write('README.md', 'Base update');
  commit();
  git('checkout', '-q', 'topic');
  const before = git('status', '--porcelain');
  const p = mobilePlan({ platform: 'ios', repo: root, diff: 'base...topic' });
  assert.equal(p.baseRevision, initial);
  assert.equal(p.revision, topic);
  assert.equal(p.story?.steps[0].target, 'text:Preview');
  assert.equal(git('status', '--porcelain'), before);
});

test('a reviewed local story cannot grant external capabilities', (t) => {
  const { write } = repo(t);
  const steps = [
    { action: 'type', target: 'id:topic', text: 'Local demo', expect: 'text:Suggestions' },
    { action: 'swipe', direction: 'up', target: 'id:list', expect: 'id:done' },
  ];
  const p = write(
    'good.json',
    JSON.stringify({ title: 'Preview', steps, masks: [{ x: 0.2, y: 0, w: 0.1, h: 0.1 }] }),
  );
  assert.deepEqual(mobilePlan({ platform: 'android', plan: p }).story?.steps, steps);
  assert.throws(() => mobilePlan({ platform: 'ios', plan: p, working: true }));
  const untrusted = write('unsafe.json', JSON.stringify({ device: 'x', steps }));
  assert.throws(() => mobilePlan({ platform: 'ios', plan: untrusted }));
});

test('nested modifiers, static-only labels and dangerous grouped callbacks stay correctly bound', () => {
  const s = patch(
    'Main.swift',
    'Button("Show") { show() }.font(.caption.bold()).accessibilityIdentifier("btn")\nif show { Text("Success") }',
  );
  assert.equal(plan(s).story?.steps[0].target, 'id:btn');
  for (const action of [
    'Button("Show"+name) { }',
    'Button("Safe") { continueDemo() }.accessibilityLabel("Pay order")',
    'Button("Safe") { confirmOrder() }.accessibilityIdentifier("safe")',
    'Button("user@example.org") { }',
  ]) {
    const p = plan(patch('Main.swift', action + '\nif ready { Text("Success") }'));
    assert.equal(p.needsReview, true, action);
    assert.equal(JSON.stringify(p).includes('user@example.org'), false);
  }
  const java = patch(
    'Main.java',
    'Button go = new Button(this);\ngo.setText("Continue");\ngo.setOnClickListener(v -> submitOrder());\nstatus.setText("Done");',
  );
  assert.equal(plan(java, 'android').needsReview, true);
});

test('typed demo input is explicit, short and shell-free in English and Chinese', () => {
  for (const task of [
    'type "Fresh topic" into id:search, see Matches',
    '在 id:search 输入 Fresh topic，看到 Matches',
  ]) {
    const s = mobilePlan({ platform: 'ios', task }).story!.steps[0];
    assert.deepEqual(s, {
      action: 'type',
      target: 'id:search',
      text: 'Fresh topic',
      expect: 'text:Matches',
      caption: 'search',
    });
  }
  assert.throws(() =>
    mobilePlan({ platform: 'android', task: 'type ~$(echo) into id:search, see Results' }),
  );
});

test('scope and task are respected even with only one changed action in the entire Git repo', (t) => {
  const { root, write, initial, commit } = repo(t);
  write('ios/App.swift', swift);
  write('AppTests/App.swift', swift);
  commit();
  const opts = { platform: 'ios', repo: root, base: initial };
  for (const task of [
    '点击设置，看到面板',
    'tap Preview, see Unrelated',
    'open Other',
    '录制新增的“资料”功能',
  ]) {
    assert.equal(mobilePlan({ ...opts, task }).needsReview, true, task);
  }
  assert.equal(mobilePlan({ ...opts, task: 'tap Preview, see New panel' }).needsReview, false);
  write('second/App.swift', 'Button("Save") {}\nif saved { Text("Saved") }');
  commit();
  assert.equal(mobilePlan(opts).needsReview, true);
  const child = mobilePlan({ ...opts, repo: path.join(root, 'ios') });
  assert.equal(child.story?.steps[0].target, 'text:Preview');
  assert.equal(child.candidates[0].file, 'ios/App.swift');
});

test('nested literal paths isolate staged and untracked changes from sibling projects', (t) => {
  const { root, git, write } = repo(t);
  const dir = 'apps/My [app] 项目';
  write(dir + '/Screen.swift', swift);
  write('apps/Other/Screen.swift', swift.replace('Preview', 'Other'));
  const opts = { platform: 'ios', repo: path.join(root, dir) };
  const working = mobilePlan({ ...opts, working: true });
  assert.equal(working.story?.steps[0].target, 'text:Preview');
  assert.equal(working.candidates[0].file, dir + '/Screen.swift');
  git('add', 'apps');
  const staged = mobilePlan({ ...opts, staged: true });
  assert.equal(staged.story?.steps[0].target, 'text:Preview');
  assert.equal(staged.candidates[0].file, dir + '/Screen.swift');
});

test('working-tree planning ignores repo hooks, filters and untracked symlinks', (t) => {
  const { root, git, write, commit } = repo(t);
  write('.gitattributes', '*.swift filter=demo diff=demo\n');
  write('App.swift', 'import SwiftUI\n');
  commit();
  git('config', 'filter.demo.clean', 'false');
  git('config', 'filter.demo.required', 'true');
  git('config', 'diff.demo.textconv', 'false');
  git('config', 'diff.external', 'false');
  write('App.swift', swift);
  if (process.platform !== 'win32') {
    fs.symlinkSync(path.join(root, 'App.swift'), path.join(root, 'Linked.swift'));
    fs.symlinkSync(path.join(root, 'unknown'), path.join(root, 'Missing.swift'));
  }
  const p = mobilePlan({ repo: root, platform: 'ios', working: true });
  assert.equal(p.story?.steps[0].target, 'text:Preview');
  assert.equal(p.candidates.length, 2);
});

test('one changed button is insufficient if the requested feature or full path differs', (t) => {
  const { root, write, commit } = repo(t);
  write('Inbox.swift', 'Button("Filter") { shown.toggle() }\nif shown { Text("Unread only") }');
  commit();
  const opts = { platform: 'ios', repo: root };
  for (const task of [
    '录制这次新增的导出功能',
    'Show the new dark mode',
    '点击 Filter，然后点击导出',
    'Tap Filter then open Settings',
    'Click Filter',
    'Record the new filter and settings',
  ]) {
    const p = mobilePlan({ ...opts, task });
    assert.ok(p.needsReview, task);
    assert.equal(p.story, undefined);
  }
  for (const task of [
    '录制这次新增的筛选功能',
    'Show the new filter',
    'Tap Filter, see Unread only',
    '录制这次新增的功能',
  ]) {
    assert.equal(mobilePlan({ ...opts, task }).story?.steps[0].target, 'text:Filter', task);
  }
  assert.throws(() =>
    mobilePlan({ ...opts, task: 'Settings', target: 'text:Filter', expect: 'text:Unread only' }),
  );
  assert.throws(() => mobilePlan({ ...opts, plan: 'review.json' }), /reviewed plan/);
});
