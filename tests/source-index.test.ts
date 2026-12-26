import test, { type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { execFileSync } from 'node:child_process';
import { parse } from '../packages/cli/src/main.ts';
import { prepareStudio } from '../packages/cli/src/studio/run.ts';
import { snapshot } from '../packages/cli/src/studio/snapshot.ts';

function project(t: TestContext) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'wv-index-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const write = (f: string, s: string) => {
    const name = path.join(root, f);
    fs.mkdirSync(path.dirname(name), { recursive: true });
    fs.writeFileSync(name, s);
  };
  const inspect = (task: string, platform: string, ...args: string[]) =>
    prepareStudio(parse(['studio', 'inspect', 'tutorial', task, '--platform', platform,
      ...(args.includes('--repo') ? [] : ['--source', root]), ...args])).jobs[0].evidence;
  const git = (...args: string[]) => execFileSync('git', [
    '-c', 'user.name=Fixture', '-c', 'user.email=fixture@example.invalid', '-c', 'commit.gpgsign=false',
    '-c', 'core.hooksPath=/dev/null', '-c', 'core.autocrlf=false',
    ...args,
  ], {
    cwd: root, encoding: 'utf8',
    env: {
      ...Object.fromEntries(Object.entries(process.env).filter(([key]) => !/^GIT_/i.test(key))),
      GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: path.join(root, 'empty.conf'), GIT_ALLOW_PROTOCOL: '',
    },
  }).trim();
  return { root, write, inspect, git };
}

test('a unique handler remains visible among 161 files across four languages without guessing a click', t => {
  const { write, inspect } = project(t);
  for (let n = 0; n < 160; n++) write('A' + n + '.swift', 'struct A' + n + ' {}');
  write('ZArchiveScreen.swift', 'Button("Archive") { archived = true }');
  for (const request of ['How to archive', '如何归档', 'アーカイブする方法', 'Archivieren']) {
    const result = inspect(request, 'ios');
    assert.equal(result.sources[0], 'ZArchiveScreen.swift');
    assert.equal(result.sources.length, 150);
    assert.equal(result.index.scanned, 161);
    assert.equal(result.index.partial, false);
    assert.equal(result.needsDirection, true);
    assert.equal(result.candidates, undefined);
  }
});

test('iOS localized key links to its view and from the view to the handler, without exposing source strings', t => {
  const { write, inspect } = project(t);
  for (let i = 0; i < 180; i++) write('A' + i + '.swift', 'Button("Continue") { next() }');
  write('zh-Hans.lproj/Localizable.strings', '"project.shelf" = "收进书架";');
  write('ja.lproj/Localizable.strings', '"project.shelf" = "本棚に入れる";');
  write('Strings.xcstrings', JSON.stringify({ strings: {
    'project.shelf': { localizations: { de: { stringUnit: { value: 'Bücherregal' } } } },
  }}));
  write('ZZ.swift', 'struct Detail: View {\nButton("project.shelf") { addToShelf() }\n}');
  write('YY.swift', 'func addToShelf(){ privateValue = "no-context-leak" }');
  for (const task of ['如何收进书架', '本棚に入れる方法', 'Ins Bücherregal']) {
    const result = inspect(task, 'ios');
    const first = result.index.matches[0];
    assert.equal(first.file, 'ZZ.swift', task);
    const signal = first.signals.find((s: any) => s.reason === 'localized-control');
    assert.equal(signal.line, 2);
    assert.equal(signal.source.line, 1);
    assert.ok(result.sources.slice(0, 5).includes('YY.swift'));
    assert.doesNotMatch(JSON.stringify(result.index), /no-context-leak|privateValue/);
  }
});

test('Android resource, layout and binding trace is scoped to the right module', t => {
  const { inspect, write } = project(t);
  for (const mod of ['alpha', 'omega']) {
    const base = mod + '/src/main/';
    write(base + 'res/values-ja/strings.xml', '<resources>\n<!-- <string name="next_step">明細を確認</string> -->\n' +
      '<string-array name="list"><item>ラベル</item></string-array>\n<string name="next_step">' +
      (mod === 'omega' ? '明細を確認' : '次へ') + '</string></resources>');
    write(base + 'res/layout/sheet.xml', '<Button android:id="@+id/tap_next" android:text="@string/next_step"/>');
    write(base + 'java/Flow.kt', 'val binding = SheetBinding.inflate(inflater)\nbinding.tapNext.setOnClickListener { continueFlow() }');
  }
  write('omega/src/androidTest/java/FakeTest.kt', 'Button("明細を確認") { }');
  const result = inspect('明細を確認する方法', 'android');
  const top = result.index.matches[0];
  assert.equal(top.file, 'omega/src/main/res/layout/sheet.xml');
  assert.match(JSON.stringify(top.signals), /localized-control/);
  const linked = result.index.matches.filter((r: any) => r.file.endsWith('Flow.kt') &&
    r.signals.some((s: any) => s.reason === 'uses-match'));
  assert.deepEqual(linked.map((r: any) => r.file), ['omega/src/main/java/Flow.kt']);
  assert.doesNotMatch(JSON.stringify(result.index), /FakeTest/);
  assert.doesNotMatch(JSON.stringify(result.sources), /FakeTest/);
});

test('Xcode catalog keys are case-sensitive and resolve to the key line, never metadata', t => {
  const { inspect, write } = project(t);
  const data = JSON.stringify({ strings: {
    example: { comment: { value: 'Abholung' }, localizations: { de: { stringUnit: { value: 'Details' } } } },
    de: { localizations: { de: { variations: { plural: { one: { stringUnit: { value: 'Abholung' } } } } } } },
  } }, null, 2);
  write('Localizable.xcstrings', data);
  write('Chosen.swift', 'Button("de") { go() }');
  write('Wrong.swift', 'Button("DE") { go() }\nButton("example") { go() }');
  const result = inspect('Abholung', 'ios');
  const chosen = result.index.matches[0];
  assert.equal(chosen.file, 'Chosen.swift');
  const source = chosen.signals.find((signal: any) => signal.reason === 'localized-control').source;
  assert.equal(source.line, data.split('\n').findIndex(line => line.startsWith('    "de":')) + 1);
  const other = result.index.matches.find((m: any) => m.file === 'Wrong.swift');
  assert.ok(!other.signals.some((signal: any) => signal.reason === 'localized-control'));
});

test('the advisory directory index cannot bypass the separate 240-file evidence budget', t => {
  const { root, write } = project(t);
  for (let n = 0; n < 241; n++) write('File' + n + '.swift', 'struct File' + n + ' {}');
  const snap = snapshot({ source: root }, true);
  assert.equal(snap.scan(snap.names, () => {}).scanned, 241);
  assert.equal(snap.select(snap.names.slice(0, 240)).length, 240);
  assert.throws(() => snap.at({ file: snap.names[240], line: 1 }, 'ios'), /Too many context files/);
});

test('large Git batches split safely without raising the evidence byte limit', t => {
  const { root, write, git } = project(t);
  git('init', '-q');
  // Use one compressed object for 37 paths so the fixture stays small on disk.
  const size = 512 * 1024;
  write('blob', 'x'.repeat(size));
  const oid = git('hash-object', '-w', 'blob');
  const entries = Array.from({ length: 37 }, (_, i) => ['--cacheinfo', '100644', oid, 'Part' + i + '.swift']);
  git('update-index', '--add', ...entries.flat());
  git('commit', '-qm', 'batch');
  const snap = snapshot({ repo: root }, true);
  const info = snap.scan(snap.names, (_, text) => assert.equal(text.length, size));
  assert.equal(info.bytes, 37 * size);
  assert.equal(info.partial, false);
  assert.throws(() => snap.select(snap.names), /16 MiB/);
});

test('an explicit Unicode Git revision and Windows entry path stay pinned to the selected change', t => {
  const { root, write, inspect, git } = project(t);
  git('init', '-q');
  const file = 'Feature/Release.swift';
  write(file, 'Text("Overview")');
  git('add', '.');
  git('commit', '-qm', 'base');
  const base = git('rev-parse', 'HEAD');
  write(file, 'Button("Retrieve") { yes() }');
  git('add', '.');
  git('commit', '-qm', 'changed');
  const revision = git('rev-parse', 'HEAD');
  git('tag', '功能/存档');
  write(file, 'Button("Different") { no() }');
  const result = inspect('Retrieve', 'ios', '--repo', root, '--head', '功能/存档',
    '--base', base, '--entry', 'Feature\\Release.swift');
  assert.equal(result.revision, revision);
  assert.equal(result.index.matches[0].file, file);
  const reasons = result.index.matches[0].signals.map((signal: any) => signal.reason);
  assert.ok(['entry', 'diff', 'label'].every(reason => reasons.includes(reason)));
  assert.throws(() => inspect('Retrieve', 'ios', '--repo', path.join(root, 'Feature')), /repository root/);
  assert.throws(() => inspect('Retrieve', 'ios', '--repo', root, '--head', 'HEAD..other'), /Invalid Git/);
});

test('host search terms reorder candidates but cannot change the proof, select a transition or bypass privacy', t => {
  const { inspect, root, write } = project(t);
  for (let i = 0; i < 165; i++) write('Screen' + i + '.swift', 'Button("Start") { run() }');
  write('Z.swift', 'Button("Reschedule") { reschedule() }');
  const task = '如何改期';
  const original = inspect(task, 'ios');
  const refined = inspect(task, 'ios', '--terms', 'reschedule');
  assert.equal(refined.sources[0], 'Z.swift');
  assert.equal(original.digest, refined.digest);
  assert.equal(refined.needsDirection, true);
  assert.throws(() => inspect(task, 'ios', '--terms', 'demo@example.org'), /non-sensitive/);
  assert.throws(() => prepareStudio(parse(['studio', 'plan', 'tutorial', task,
    '--source', root, '--terms', 'reschedule'])), /inspect tutorial/);
});

test('Git inspection reads the chosen snapshot beyond 240 files and distinguishes index from tracked edits', t => {
  const { root, write, inspect, git } = project(t);
  git('init', '-q');
  for (let i = 0; i < 250; i++) write('File' + i + '.swift', 'struct C' + i + ' {}');
  write('Z.swift', 'Button("Collect") { go() }');
  git('add', '.');
  git('commit', '-qm', 'base');
  write('Z.swift', 'Button("Release") { next() }');
  git('add', 'Z.swift');
  write('Z.swift', 'Button("Return") { back() }');
  write('SecretUntracked.swift', 'Button("Release") { send() }');
  for (const [task, scope] of [['Collect', ''], ['Release', '--staged'], ['Return', '--working']]) {
    const result = inspect(task, 'ios', '--repo', root, ...(scope ? [scope] : []));
    assert.equal(result.index.scanned, 251);
    assert.equal(result.index.matches[0].file, 'Z.swift');
    const reasons = result.index.matches[0].signals.map((s: any) => s.reason);
    assert.ok(reasons.includes('label'));
    assert.equal(reasons.includes('diff'), !!scope);
    assert.doesNotMatch(JSON.stringify(result.index), /SecretUntracked/);
  }
});
