import test, { type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { parse } from '../packages/cli/src/main.ts';
import { prepareStudio } from '../packages/cli/src/studio/run.ts';
import type { Scene } from '../packages/cli/src/studio/scene.ts';

const ios = 'ios/Stations.swift';
const android = 'app/src/main/java/example/Stations.kt';
const resources = 'app/src/main/res/values/strings.xml';
const appName = '<resources><string name="app_name">Headway</string></resources>';
const swiftBase = [
  'import SwiftUI',
  '@main struct Headway: App { var body: some Scene { WindowGroup { Stations() } } }',
  'struct Stations: View {',
  ' var body: some View {',
  '  VStack {',
  '   Text("Harbor station").font(.largeTitle)',
  '  }',
  ' }',
  '}',
].join('\n');
const swift = swiftBase
  .replace(' var body: some View', ' @State private var pinned = false\n var body: some View')
  .replace(
    '\n  }',
    '\n   Button("Pin station") { pinned.toggle() }\n   Text(pinned ? "Pinned" : "Not pinned")\n  }',
  );
const kotlinBase = [
  'package example',
  'import androidx.activity.ComponentActivity',
  'import androidx.activity.compose.setContent',
  'import androidx.compose.runtime.*',
  'import androidx.compose.material3.*',
  'import androidx.compose.foundation.layout.Column',
  'import androidx.compose.ui.unit.sp',
  'class StationsActivity: ComponentActivity() {',
  ' override fun onCreate(saved: android.os.Bundle?) {',
  '  super.onCreate(saved)',
  '  setContent { Stations() }',
  ' }',
  '}',
  '@Composable fun Stations() {',
  ' Column {',
  '  Text("Harbor station", fontSize = 26.sp)',
  ' }',
  '}',
].join('\n');
const kotlin = kotlinBase
  .replace(' Column {', ' var pinned by remember { mutableStateOf(false) }\n Column {')
  .replace(
    'fontSize = 26.sp)',
    'fontSize = 26.sp)\n  Button(onClick = { pinned = !pinned }) { Text("Pin station") }\n  Text(text = if (pinned) "Pinned" else "Not pinned")',
  );

function temporaryGit(t: TestContext) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'studio-general-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const git = (...args: string[]) =>
    execFileSync(
      'git',
      [
        '-C',
        dir,
        '-c',
        'core.hooksPath=' + path.join(dir, '.disabled-hooks'),
        '-c',
        'user.name=Fixture',
        '-c',
        'user.email=fixture@example.invalid',
        '-c',
        'commit.gpgsign=false',
        '-c',
        'core.autocrlf=false',
        ...args,
      ],
      {
        encoding: 'utf8',
        env: {
          ...Object.fromEntries(Object.entries(process.env).filter(([name]) => !name.startsWith('GIT_'))),
          GIT_TERMINAL_PROMPT: '0',
          GIT_ALLOW_PROTOCOL: '',
          GIT_CONFIG_NOSYSTEM: '1',
          GIT_CONFIG_GLOBAL: path.join(dir, '.empty-gitconfig'),
        },
      },
    ).trim();
  git('init', '-q');
  const write = (name: string, text: string) => {
    const file = path.join(dir, name);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, text);
  };
  const commit = (what: string, files: Record<string, string>) => {
    for (const [file, content] of Object.entries(files)) write(file, content);
    git('add', '--', ...Object.keys(files));
    git('commit', '-qm', what);
    return git('rev-parse', 'HEAD');
  };
  const plan = (base: string, ...args: string[]) =>
    prepareStudio(parse(['studio', 'plan', '--repo', dir, '--base', base, ...args]));
  const inspect = (base: string, ...args: string[]) =>
    prepareStudio(parse(['studio', 'inspect', '--repo', dir, '--base', base, ...args]));
  return { dir, git, write, commit, plan, inspect };
}

function visible(scene: Scene, after: boolean) {
  return scene.layers.filter((l) => (after ? (l.to?.alpha ?? l.alpha ?? 1) : (l.alpha ?? 1)) > 0);
}
const words = (scene: Scene, after: boolean) =>
  visible(scene, after)
    .map((l) => l.text)
    .filter(Boolean);

test('plan infers either platform and keeps both sides of one feature on the same Git revisions', (t) => {
  const { dir, commit, plan, inspect } = temporaryGit(t);
  const base = commit('Show departures', { [ios]: swiftBase, [android]: kotlinBase, [resources]: appName });
  const iosRevision = commit('Pin a station on iOS', { [ios]: swift });
  const head = commit('Pin a station on Android', { [android]: kotlin });
  const first = plan(base, '--head', iosRevision, 'Show Pin station');
  const second = plan(iosRevision, 'Show Pin station');
  assert.deepEqual(
    first.jobs.map((j) => j.platform),
    ['ios'],
  );
  assert.deepEqual(
    second.jobs.map((j) => j.platform),
    ['android'],
  );
  const together = plan(base, 'Show Pin station in Headway 4k 60fps');
  const tutorial = prepareStudio(
    parse(['studio', 'plan', 'tutorial', 'Show Pin station tutorial', '--repo', dir, '--base', base]),
  );
  assert.equal(tutorial.jobs.length, 2);
  for (const job of tutorial.jobs) {
    assert.equal(job.evidence.scope, 'diff');
    assert.equal(job.scenes[0].guide?.motion, 'crossfade');
    assert.ok(job.evidence.steps[0].changed.length);
  }
  const review = inspect(base);
  assert.equal(together.planning, true);
  assert.deepEqual([together.width, together.height, together.fps], [2160, 3840, 60]);
  assert.deepEqual(
    together.jobs.map((j) => j.platform),
    ['ios', 'android'],
  );
  const requested = plan(base, '用 Headway 的 Git Diff 生成一条双端 Pin station 横屏视频 1080p 30帧');
  assert.deepEqual([requested.width, requested.height, requested.fps], [1920, 1080, 30]);
  assert.deepEqual(together.jobs, requested.jobs);
  assert.deepEqual(together.jobs, plan(base, 'Show Pin station', '--platform', 'both').jobs);
  assert.equal(new Set(together.jobs.map((j) => j.evidence.diffHash)).size, 1);
  for (const [index, { platform, scenes, evidence }] of together.jobs.entries()) {
    const { scenes: preview, evidence: inspection } = review.jobs[index];
    assert.equal(preview.length, 0);
    assert.equal(inspection.candidates.length, 1);
    assert.equal(inspection.candidates[0].pick, evidence.pick);
    assert.equal(evidence.revision, head);
    assert.equal(evidence.baseRevision, base);
    assert.match(evidence.diffHash, /^[0-9a-f]{64}$/);
    assert.equal(evidence.adapter, 'static');
    const [step] = evidence.steps;
    const file = platform === 'ios' ? ios : android;
    assert.equal(step.action.file, file);
    assert.equal(step.via.file, file);
    assert.equal(step.result.file, file);
    const source = platform === 'ios' ? swift : kotlin;
    assert.match(source.split('\n')[step.via.line - 1], /pinned\.toggle\(\)|pinned = !pinned/);
    assert.ok(
      step.changed.some((s: { file: string; line: number }) => s.file === file && s.line === step.via.line),
    );
    assert.equal(scenes.length, 1);
    const [scene] = scenes;
    assert.equal(scene.brand, 'Headway');
    assert.equal(scene.title, 'Pin station');
    assert.equal(scene.result, 'Pinned');
    assert.deepEqual(words(scene, false), ['Harbor station', 'Pin station', 'Not pinned']);
    assert.deepEqual(words(scene, true), ['Harbor station', 'Pin station', 'Pinned']);
  }
});

test('a pinned head ignores newer commits plus staged, unstaged and untracked source', (t) => {
  const { dir, write, git, commit, plan, inspect } = temporaryGit(t);
  const base = commit('First station', { [ios]: swiftBase });
  const head = commit('Allow pinning', { [ios]: swift });
  const reviewed = inspect(base).jobs[0].evidence;
  const pick = reviewed.candidates[0].pick;
  commit('Rename the action', { [ios]: swift.replace('Pin station', 'Save stop') });
  write(ios, swift.replace('Pin station', 'Staged label'));
  git('add', '--', ios);
  write(ios, swift.replace('Pin station', 'Unstaged label'));
  write(android, kotlin);
  const before = git('status', '--porcelain');
  const pinned = plan(base, '--head', head, '--diff-hash', reviewed.diffHash, '--pick', pick);
  assert.equal(pinned.jobs.length, 1);
  assert.equal(pinned.jobs[0].scenes[0].title, 'Pin station');
  assert.equal(pinned.jobs[0].evidence.revision, head);
  assert.equal(plan(base).jobs[0].scenes[0].title, 'Save stop');
  assert.throws(() => plan(base, '--diff-hash', reviewed.diffHash), /moved/);
  assert.throws(() => plan(base, '--pick', pick), /stale|unknown/i);
  assert.equal(git('status', '--porcelain'), before);
  assert.equal(fs.readFileSync(path.join(dir, ios), 'utf8'), swift.replace('Pin station', 'Unstaged label'));
  assert.match(git('show', ':' + ios), /Staged label/);
});

test('equal action labels require a choice from inspect and never silently select the first screen', (t) => {
  const { commit, plan, inspect } = temporaryGit(t);
  const base = commit('First station', { [ios]: swiftBase });
  const second = 'ios/Favorites.swift';
  const extra = swift
    .replace(/^@main.*\n/m, '')
    .replace('struct Stations', 'struct Favorites')
    .replace('Harbor station', 'East station')
    .replace('"Pinned"', '"Pinned east"');
  commit('Pin stations in two screens', { [ios]: swift, [second]: extra });
  assert.throws(() => plan(base, 'Show Pin station'), /multiple possible|ambiguous/i);
  const { candidates, diffHash } = inspect(base).jobs[0].evidence;
  assert.equal(candidates.length, 2);
  assert.notEqual(candidates[0].pick, candidates[1].pick);
  for (const candidate of candidates) {
    const selected = plan(base, '--pick', candidate.pick, '--diff-hash', diffHash).jobs[0];
    assert.equal(selected.evidence.steps[0].action.file, candidate.action.file);
    assert.equal(selected.scenes[0].result, candidate.action.file === ios ? 'Pinned' : 'Pinned east');
  }
  assert.throws(() => plan(base, '--pick', 'forged'), /unknown|stale/i);
  assert.throws(() => inspect(base, '--pick', candidates[0].pick), /separately|inspect/i);
  assert.equal(plan(base, '--entry', 'Favorites.swift').jobs[0].scenes[0].result, 'Pinned east');
});

test('non-UI changes, test-only actions, unsafe task text and unknown features do not select an existing demo', (t) => {
  const { commit, plan, inspect } = temporaryGit(t);
  const base = commit('First station', { [ios]: swiftBase });
  const feature = commit('Allow pinning', { [ios]: swift });
  assert.throws(() => plan(base, 'Show bike rentals'), /unsupported|grounded/i);
  assert.throws(() => plan(base, 'Show station password'), /sensitive/i);
  assert.throws(() => plan(base, '--platform', 'android'), /platform|change/i);
  assert.throws(() => plan(base, '--head=HEAD..HEAD'), /revision/i);
  assert.throws(() => plan(base, '--entry', '../Stations.swift'), /entry/i);
  assert.throws(() => plan(base, '--device', 'iphone'), /unsupported/i);
  const unrelated = commit('Edit an unrelated constant and add a test fixture', {
    [ios]: swift + '\nprivate let refreshInterval = 45\n',
    'ios/HeadwayTests/Mock.swift': swift.replace('Pin station', 'Mock control'),
  });
  assert.throws(() => plan(feature), /unsupported|grounded/i);
  const { evidence } = inspect(feature).jobs[0];
  assert.deepEqual(evidence.candidates, []);
  assert.doesNotMatch(JSON.stringify(evidence), /Mock control/);
  commit('Update onboarding docs', { 'README.md': 'Pin station' });
  assert.throws(() => plan(unrelated), /eligible|native/i);
});

test('a self-replacing button changes its text in place without a duplicate status label', (t) => {
  const { commit, plan } = temporaryGit(t);
  const base = commit('First station', { [ios]: swiftBase });
  const toggle = swift
    .replace('Button("Pin station")', 'Button(pinned ? "Unpin station" : "Pin station")')
    .replace('   Text(pinned ? "Pinned" : "Not pinned")\n', '');
  commit('Change button title in place', { [ios]: toggle });
  const [scene] = plan(base).jobs[0].scenes;
  assert.deepEqual(words(scene, false), ['Harbor station', 'Pin station']);
  assert.deepEqual(words(scene, true), ['Harbor station', 'Unpin station']);
  assert.equal(scene.feedback?.[1], scene.action[1]);
});

test('an initially selected switch renders on to off with the corresponding caption', (t) => {
  const { commit, plan } = temporaryGit(t);
  const base = commit('First station', { [ios]: swiftBase });
  const live = swift
    .replace('pinned = false', 'pinned = true')
    .replace('Button("Pin station") { pinned.toggle() }', 'Toggle("Live updates", isOn: $pinned)')
    .replace('"Pinned" : "Not pinned"', '"Live" : "Paused"');
  commit('Add a live switch enabled by default', { [ios]: live });
  const [scene] = plan(base).jobs[0].scenes;
  assert.deepEqual(words(scene, false), ['Harbor station', 'Live updates', 'Live']);
  assert.deepEqual(words(scene, true), ['Harbor station', 'Live updates', 'Paused']);
  const on = (after: boolean) => visible(scene, after).some((l) => !l.text && l.ink === scene.accent);
  assert.deepEqual([on(false), on(true)], [true, false]);
});

test('inspect excludes private labels, hidden and generated files, binary content, and oversized blobs', (t) => {
  const { commit, inspect, plan } = temporaryGit(t);
  const base = commit('First station', { [ios]: swiftBase });
  const extra = swift.replace('Pin station', 'Internal fixture');
  commit('Station pinning with unrelated implementation details', {
    [ios]: swift.replace(
      '   Button',
      [
        '   // Text("Unpublished annotation")',
        '   Text("demo@example.invalid")',
        '   Text("https://private.example.invalid")',
        '   Button',
      ].join('\n'),
    ),
    'ios/.draft/Stations.swift': extra,
    'generated/Stations.swift': extra,
    'ios/Credentials.swift': extra,
    'ios/Binary.swift': extra + '\0',
    'ios/Huge.swift': extra + ' '.repeat(512 * 1024),
  });
  const { evidence } = inspect(base).jobs[0];
  assert.equal(evidence.candidates.length, 1);
  assert.equal(evidence.candidates[0].action.file, ios);
  assert.doesNotMatch(
    JSON.stringify(evidence),
    /Internal fixture|Unpublished annotation|example\.invalid|Credentials\.swift/,
  );
  assert.ok(evidence.warnings.some((s: string) => s.includes('Huge.swift')));
  assert.equal(plan(base).jobs[0].scenes[0].title, 'Pin station');
});

test('agent direction must match the inspected digest, exact UI sources and known control flow', (t) => {
  const { dir, commit, inspect, plan, write } = temporaryGit(t);
  const base = commit('First station', { [ios]: swiftBase });
  commit('Add station pinning', { [ios]: swift + '\nprivate let internalName = "North platform"\n' });
  const { evidence } = inspect(base).jobs[0];
  const [candidate] = evidence.candidates;
  const ref = (text: string) => ({
    file: ios,
    line: swift.split('\n').findIndex((l) => l.includes('"' + text + '"')) + 1,
    text,
  });
  const refs = { pin: ref('Pin station'), pinned: ref('Pinned'), name: ref('Harbor station') };
  const button = { kind: 'button', items: ['pin'] };
  const shot = {
    action: 'pin',
    feedback: 'pinned',
    via: candidate.via,
    before: { groups: [button] },
    after: { groups: [button, { kind: 'copy', items: ['pinned'] }] },
  };
  const direction = {
    version: 1,
    platform: 'ios',
    brand: 'Headway',
    accent: '#175ddd',
    digest: evidence.digest,
    refs,
    shots: [shot],
  };
  const apply = (patch: Record<string, unknown>) => {
    write('direction.json', JSON.stringify({ ...direction, ...patch }));
    return plan(base, '--direction', path.join(dir, 'direction.json')).jobs[0];
  };
  const job = apply({});
  assert.equal(job.evidence.adapter, 'agent');
  assert.equal(job.scenes[0].result, 'Pinned');
  assert.throws(() => apply({ digest: '0'.repeat(64) }), /digest/i);
  assert.throws(
    () => apply({ refs: { ...refs, pin: { ...refs.pin, file: '../Stations.swift' } } }),
    /source reference/i,
  );
  assert.throws(
    () => apply({ refs: { ...refs, pin: { ...refs.pin, text: 'Fake control' } } }),
    /unverified|label/i,
  );
  assert.throws(
    () =>
      apply({
        refs: {
          ...refs,
          privateValue: { file: ios, line: swift.split('\n').length + 1, text: 'North platform' },
        },
      }),
    /unverified|label/i,
  );
  assert.throws(() => apply({ shots: [{ ...shot, feedback: 'name' }] }), /conflict/i);
  assert.throws(() => apply({ script: 'do not evaluate' }), /field|invalid/i);
});
