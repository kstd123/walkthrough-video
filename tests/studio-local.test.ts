import test, { type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { execFileSync } from 'node:child_process';
import { snapshot } from '../packages/cli/src/studio/snapshot.ts';
import { parse } from '../packages/cli/src/main.ts';
import { prepareStudio } from '../packages/cli/src/studio/run.ts';

function fixture(t: TestContext) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'studio-local-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const repo = path.join(dir, 'repo');
  fs.mkdirSync(repo);
  const git = (...args: string[]) =>
    execFileSync(
      'git',
      [
        '-C',
        repo,
        '-c',
        'user.name=Fixture',
        '-c',
        'user.email=test@example.invalid',
        '-c',
        'core.hooksPath=/dev/null',
        '-c',
        'commit.gpgSign=false',
        '-c',
        'core.autocrlf=false',
        ...args,
      ],
      {
        encoding: 'utf8',
        env: {
          ...Object.fromEntries(Object.entries(process.env).filter(([k]) => !k.startsWith('GIT_'))),
          GIT_CONFIG_NOSYSTEM: '1',
          GIT_CONFIG_GLOBAL: path.join(dir, 'none'),
          GIT_ALLOW_PROTOCOL: '',
          GIT_TERMINAL_PROMPT: '0',
        },
      },
    ).trim();
  const write = (file: string, content: string | Buffer) => {
    const target = path.join(repo, file);
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.writeFileSync(target, content);
  };
  git('init', '-q');
  function commit() {
    git('add', '-A');
    git('commit', '-qm', 'fixture');
    return git('rev-parse', 'HEAD');
  }
  return { dir, repo, write, git, commit };
}

test('staged and working snapshot separate HEAD, index and disk, including dependencies', (t) => {
  const { repo, write, git, commit } = fixture(t);
  const file = 'app/src/main/Page.kt',
    strings = 'app/src/main/res/values/strings.xml';
  const labels = (v: string) => '<resources><string name="title">' + v + '</string></resources>';
  write(file, 'a\nb\nc\nd\ne\nf\n');
  write(strings, labels('Base'));
  const head = commit();
  write(file, 'a\nB\nc\nd\ne\nF\n');
  write(strings, labels('Index'));
  git('add', '--', file, strings);
  write(file, 'a\nB\nc\nD\ne\nF\n');
  write(strings, labels('Working'));
  write('new.kt', 'Text("Untracked")');
  const before = fs.readFileSync(path.join(repo, '.git/index'));
  const staged = snapshot({ repo, staged: true }),
    working = snapshot({ repo, working: true });
  assert('scope' in staged.evidence && 'scope' in working.evidence);
  assert.equal(staged.evidence.scope, 'staged');
  assert.equal(working.evidence.scope, 'working');
  assert.equal(staged.evidence.baseRevision, head);
  assert.notEqual(staged.digest, working.digest);
  const stageHash = staged.digest,
    workHash = working.digest;
  assert.equal(stageHash, staged.evidence.diffHash);
  write(file, 'other\n');
  write(strings, labels('Later'));
  assert.equal(staged.at({ file: strings, line: 1 }, 'android'), labels('Index'));
  assert.equal(working.at({ file: strings, line: 1 }, 'android'), labels('Working'));
  for (const [s, rows] of [
    [staged, [2, 6]],
    [working, [2, 4, 6]],
  ] as const) {
    assert.deepEqual(s.names.sort(), [file, strings].sort());
    const doc = s.collect('android').find((x) => x.file === file)!;
    assert.deepEqual(doc.added, rows);
    assert(s.isAdded({ file, line: 2 }));
    assert(!s.isAdded({ file, line: 3 }));
    assert.throws(() => s.at({ file: 'new.kt', line: 1 }, 'android'), /Unknown/);
  }
  assert.throws(() => snapshot({ repo, working: true, 'diff-hash': workHash }), /moved/);
  assert.equal(snapshot({ repo, staged: true, 'diff-hash': stageHash }).digest, stageHash);
  assert.deepEqual(fs.readFileSync(path.join(repo, '.git/index')), before);
  git('add', '--', file);
  assert.throws(() => snapshot({ repo, staged: true, 'diff-hash': stageHash }), /moved/);
});

test('only tracked regular UTF-8 source files are admitted, even under a replaced parent', (t) => {
  const { repo, dir, write, git, commit } = fixture(t);
  write('Tracked.swift', 'Text("Before")');
  write('nested/Parent.swift', 'Text("Parent")');
  write('Target.swift', 'Text("Target")');
  write('Hidden/.config/A.swift', 'Text("Private")');
  write('Bytes.swift', 'Text("Readable")');
  write('Big.swift', 'Text("Small")');
  commit();
  write('Tracked.swift', 'Text("After")');
  write('Hidden/.config/A.swift', 'Text("Secret")');
  write('Bytes.swift', Buffer.from([0, 1, 2]));
  write('Big.swift', Buffer.alloc(512 * 1024 + 1, 65));
  write('Invalid.swift', Buffer.from([0xff, 0xfe, 66]));
  git('add', '-A');
  write('Untracked.swift', 'Text("Untracked")');
  if (process.platform !== 'win32') {
    write('Target.swift', 'Text("Staged copy")');
    git('add', '--', 'Target.swift');
    fs.renameSync(path.join(repo, 'nested'), path.join(dir, 'moved'));
    fs.symlinkSync(path.join(dir, 'moved'), path.join(repo, 'nested'), 'dir');
    fs.renameSync(path.join(repo, 'Target.swift'), path.join(dir, 'outside'));
    fs.symlinkSync(path.join(dir, 'outside'), path.join(repo, 'Target.swift'));
    write('nested/Parent.swift', 'Text("Outside")');
    write('Target.swift', 'Text("Outside")');
  }
  const working = snapshot({ repo, working: true });
  assert.deepEqual([...working.changed], ['Tracked.swift']);
  assert.deepEqual(
    working.collect('ios').map((d) => d.file),
    ['Tracked.swift'],
  );
  if (process.platform !== 'win32') {
    assert(!working.names.includes('nested/Parent.swift'));
    assert(!working.names.includes('Target.swift'));
  }
  const staged = snapshot({ repo, staged: true });
  if (process.platform !== 'win32')
    assert.equal(staged.at({ file: 'Target.swift', line: 1 }, 'ios'), 'Text("Staged copy")');
  assert(!staged.names.includes('Bytes.swift'));
  assert(!staged.names.includes('Big.swift'));
  assert(!staged.names.includes('Invalid.swift'));
});

test('staged additions count all lines, deletions and reverted disk edits do not invent additions', (t) => {
  const { repo, write, git, commit } = fixture(t);
  write('Edit.kt', 'same\nremoved\nlast\n');
  write('Undo.kt', 'old\n');
  commit();
  write('Edit.kt', 'same\nlast\n');
  write('Undo.kt', 'new\n');
  write('Added.kt', 'Line 1\nLine 2\nLine 3');
  git('add', '-A');
  write('Undo.kt', 'old\r\n');
  const stage = snapshot({ repo, staged: true }),
    work = snapshot({ repo, working: true });
  assert(stage.changed.has('Undo.kt'));
  assert(!work.changed.has('Undo.kt'));
  for (const snap of [stage, work]) {
    const files = snap.collect('android');
    assert.deepEqual(files.find((f) => f.file === 'Added.kt')?.added, [1, 2, 3]);
    assert.deepEqual(files.find((f) => f.file === 'Edit.kt')?.added, []);
  }
});

test('local scopes reject mixed references and unrelated changes', (t) => {
  const { repo, write, commit } = fixture(t);
  write('Home.kt', 'Text("Title")');
  const base = commit();
  write('ignored.kt', 'Text("No")');
  write('README.md', 'no');
  for (const mode of [{ staged: true }, { working: true }]) {
    assert.throws(() => snapshot({ repo, ...mode }), /No eligible native changes/);
    assert.throws(() => snapshot({ repo, ...mode, base }), /one of/);
    assert.throws(() => snapshot({ repo, ...mode, head: 'HEAD' }), /one of/);
  }
  assert.throws(() => snapshot({ repo, working: true, staged: true }), /one of/);
});

test('inspecting local changes does not invoke repository filters, hooks, diff drivers or fsmonitor', (t) => {
  const { repo, dir, write, git, commit } = fixture(t);
  write('Alert.kt', 'Text("Original")');
  write('.gitattributes', '*.kt filter=probe diff=probe\n');
  const initial = commit();
  write('Alert.kt', 'Text("New baseline")');
  const head = commit();
  write('Alert.kt', 'Text("Indexed")');
  git('add', '--', 'Alert.kt');
  write('Alert.kt', 'Text("Unstaged")');
  const marker = path.join(dir, 'invoked');
  const probe = 'echo invoked >> "' + marker.replaceAll('\\', '/') + '"';
  const hookPath = path.join(dir, 'hooks');
  fs.mkdirSync(hookPath);
  for (const name of ['post-index-change', 'post-checkout', 'pre-commit']) {
    fs.writeFileSync(path.join(hookPath, name), '#!/bin/sh\n' + probe + '\n', { mode: 0o755 });
  }
  for (const key of [
    'filter.probe.clean',
    'filter.probe.smudge',
    'filter.probe.process',
    'diff.probe.textconv',
    'diff.external',
    'core.fsmonitor',
  ]) {
    git('config', '--local', key, probe);
  }
  git('config', '--local', 'core.hooksPath', hookPath);
  const index = fs.readFileSync(path.join(repo, '.git/index'));
  const site = { file: 'Alert.kt', line: 1 };
  const cases = [
    [{ working: true }, 'Unstaged'],
    [{ staged: true }, 'Indexed'],
    [{ base: initial, head }, 'New baseline'],
  ] as const;
  for (const [selection, label] of cases) {
    const snap = snapshot({ repo, ...selection });
    assert.equal(snap.at(site, 'android'), 'Text("' + label + '")');
    assert(!fs.existsSync(marker));
    assert.deepEqual(fs.readFileSync(path.join(repo, '.git/index')), index);
  }
});

test('studio inspect and plan pin the same local revision without checking out or building an app', (t) => {
  const { repo, write, git, commit } = fixture(t);
  const code = (value: string) => `@Composable fun Planner(){
   var open by remember { mutableStateOf(false) }
   Button(onClick = { open = true }) { Text("Open") }
   Text(if(open) "${value}" else "Closed")
 }`;
  write('Planner.kt', '@Composable fun Planner(){ Text("Closed") }');
  const base = commit();
  write('Planner.kt', code('Queued'));
  git('add', '--', 'Planner.kt');
  write('Planner.kt', code('Ready'));
  for (const [flag, value] of [
    ['--working', 'Ready'],
    ['--staged', 'Queued'],
  ]) {
    const cli = (command: string, ...args: string[]) =>
      prepareStudio(parse(['studio', command, '--repo', repo, flag, ...args]));
    const review = cli('inspect').jobs[0].evidence;
    assert.equal(review.scope, flag.slice(2));
    assert.equal(review.baseRevision, base);
    assert.equal(review.candidates.length, 1);
    const job = cli('plan', '--pick', review.candidates[0].pick, '--diff-hash', review.diffHash).jobs[0];
    assert.equal(job.scenes[0].result, value);
    assert.equal(job.evidence.diffHash, review.diffHash);
    assert.throws(() => cli('inspect', '--base', base), /revision|one of/i);
  }
});

test('local changed-row numbers preserve unchanged duplicates and use a shortest edit script', (t) => {
  const { repo, write, git, commit } = fixture(t);
  let seed = 262;
  function lines() {
    const next = () => (seed = (seed * 48271) % 2147483647);
    return Array.from({ length: 2 + (next() % 14) }, () => String.fromCharCode(65 + (next() % 4)));
  }
  const pairs = Array.from({ length: 50 }, (_, i) => ({ file: 'Case' + i + '.kt', a: lines(), b: lines() }));
  for (const { file, a } of pairs) write(file, a.join('\n'));
  commit();
  for (const { file, b } of pairs) write(file, b.join('\n'));
  git('add', '-A');
  const selected = snapshot({ repo, staged: true }).collect('android');
  for (const { file, a, b } of pairs) {
    const count = Array.from({ length: a.length + 1 }, () => Array(b.length + 1).fill(0));
    for (let x = 1; x <= a.length; x++)
      for (let y = 1; y <= b.length; y++)
        count[x][y] =
          a[x - 1] === b[y - 1] ? count[x - 1][y - 1] + 1 : Math.max(count[x - 1][y], count[x][y - 1]);
    const added = selected.find((s) => s.file === file)?.added ?? [];
    assert.equal(added.length, b.length - count[a.length][b.length]);
    let cursor = 0;
    for (let line = 1; line <= b.length; line++) {
      if (added.includes(line)) continue;
      const match = a.indexOf(b[line - 1], cursor);
      assert(match >= 0, 'unverified unchanged line ' + line + ' in ' + file);
      cursor = match + 1;
    }
  }
});
