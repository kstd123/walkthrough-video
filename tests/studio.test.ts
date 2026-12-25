import test, { type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import path from 'node:path';
import os from 'node:os';
import fs from 'node:fs';
import { parse } from '../packages/cli/src/main.ts';
import { swift, kotlin } from './studio-fixtures.ts';
import { prepareStudio, studio } from '../packages/cli/src/studio/run.ts';
import { scenes } from '../packages/cli/src/studio/validate.ts';
import { studioPlan } from '../packages/cli/src/studio/director.ts';

function fixture(t: TestContext) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'wv-input-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const ios = path.join(dir, 'Venue.swift'),
    android = path.join(dir, 'Venue.kt');
  fs.writeFileSync(ios, swift);
  fs.writeFileSync(android, kotlin);
  return { ios, android, dir };
}
const read = (file: string) => fs.readFileSync(file, 'utf8');
const options = (...args: string[]) => parse(['studio', ...args]);
const prepare = (...args: string[]) => prepareStudio(options(...args));
test('both source extractors follow data, palette, labels and native motion', (t) => {
  const { ios, android, dir } = fixture(t);
  const both = prepare('--source', dir, 'Show Reserve');
  assert.deepEqual([both.width, both.height, both.fps], [2160, 3840, 60]);
  assert.equal(both.jobs.length, 2);
  const a = prepare('--source', ios),
    b = prepare('--source', android);
  for (const [i, job] of [a.jobs[0], b.jobs[0]].entries()) {
    assert.equal(job.evidence.adapter, 'static');
    assert.deepEqual(job.scenes, both.jobs[i].scenes);
    const [scene] = job.scenes;
    assert.equal(scene.durationMs, i === 0 ? 360 : 340);
    assert.equal(scene.accent, i === 0 ? '#1a33b3' : '#123abc');
    assert.ok(scene.layers.some((l) => l.text === 'Reserve'));
    assert.ok(scene.layers.some((l) => l.text === 'Seat reserved' && l.to?.alpha === 1));
    assert.ok(scene.layers.some((l) => l.text === 'No reservation' && l.to?.alpha === 0));
  }
  fs.writeFileSync(
    ios,
    swift
      .replace('0.36', '0.27')
      .replace('0.1, green', '0.41, green')
      .replace('Seat reserved', 'Seat confirmed'),
  );
  const changed = prepare('--source', ios).jobs[0].scenes[0];
  assert.equal(changed.durationMs, 270);
  assert.equal(changed.result, 'Seat confirmed');
  assert.notEqual(changed.accent, a.jobs[0].scenes[0].accent);
  fs.writeFileSync(ios, swift.replace('active.toggle()', 'unknown.toggle()'));
  assert.throws(() => prepare('--source', ios), /grounded/);
  fs.writeFileSync(android, kotlin.replace('Seat reserved', 'Complete').replace('FF123ABC', 'FF543ABC'));
  const changedKt = prepare('--source', android).jobs[0].scenes[0];
  assert.equal(changedKt.accent, '#543abc');
  assert.equal(changedKt.result, 'Complete');
  assert.equal(changedKt.layers.filter((l) => l.text === 'Complete').length, 1);
});

test('native source is parsed as inert data, never executed or replaced with a demo', (t) => {
  const { ios, android } = fixture(t);
  assert.throws(() => prepare('--source', ios, '--platform', 'android'), /mismatch/);
  assert.throws(() => prepare('--source', ios, '--task', '演示搜索'), /Unsupported/);
  assert.throws(() => prepare('--source', ios, '--task', 'Show Reserve', '--fps', '50'));
  assert.throws(() => prepare('--source', ios, '--task', 'Reserve 60帧', '--fps', '30'), /Conflicting/);
  assert.throws(() => prepare('--source', ios, '--device', 'phone'));
  assert.throws(() => prepare('--source=', '--platform', 'ios'), /Empty/);
  assert.throws(() => prepare('--repo=', '--platform', 'ios'), /Empty/);
  assert.throws(() => prepare('--source', ios, '--platform', 'ios', '--platform', 'android'));
  assert.throws(() => prepare('--source', ios, '--scene', android));
  assert.throws(() => prepare('--source', ios, '--base', 'main'));
  assert.throws(() => prepare('--source', ios, '--result', 'test@example.org'));
  assert.throws(() => prepare('Show Reserve'), /Choose/);
  assert.throws(() => prepare('--demo', 'anything', '--platform', 'ios'), /Unsupported/);
  fs.writeFileSync(ios, 'process.exit(2)');
  assert.throws(() => prepare('--source', ios), /grounded/);
});

test('agent authored JSON accepts the documented format and rejects bad geometry or unsafe input', () => {
  const example = JSON.parse(read('skill/references/studio.md').split('```json')[1].split('```')[0]);
  assert.equal(scenes(example)[0].brand, 'Notes');
  for (const patch of [
    { version: 0 },
    { layers: [] },
    { layers: [{ ...example.layers[0] }] },
    { brand: '<script>' },
    { paper: 'url(test)' },
    { src: 'x' },
    { action: [0, 0, 30, 100] },
    { durationMs: 100000 },
    { layers: [...example.layers, { ...example.layers[0], ink: 'violet' }] },
    { layers: [...example.layers, { ...example.layers[0], to: { dy: -1000 } }] },
  ]) {
    assert.throws(() => scenes({ ...example, ...patch }));
  }
  assert.throws(() => scenes([example, { ...example, platform: 'android' }]));
  assert.throws(() => scenes(Array(7).fill(example)));
});

test('each shot has a frame-exact click, stable action camera, and trackable state', (t) => {
  const native = prepare('--source', fixture(t).ios).jobs[0].scenes[0];
  for (const [w, h, fps] of [
    [2160, 3840, 60],
    [1920, 1080, 30],
    [1080, 1080, 60],
  ]) {
    const s = { ...native, action: [28, 753, 60, 40] as [number, number, number, number] };
    const p = studioPlan([native, s], w, h, fps);
    assert.equal(p.frames.length, 6.4 * fps * 2);
    assert.equal(p.cuts.length, 1);
    assert.equal(
      p.frames.some((f) => f.file),
      false,
    );
    for (const [i, shot] of p.studio!.shots.entries()) {
      const n = shot.hit;
      assert.equal(p.sounds[i].n, n);
      assert.equal(p.frames[n].step, i);
      assert.deepEqual(p.frames[n - 4].camera, p.frames[n + Math.ceil(0.36 * fps)].camera);
      const { y, z } = p.frames[n].camera;
      const [, top, , height] = shot.scene.action;
      const bottom = y + ((top + height) * z * shot.home) / shot.scene.width;
      assert.ok(y + (top * z * shot.home) / shot.scene.width > 0 && bottom <= (w < h ? 960 : 540));
    }
  }
});

test('Git planning reads the pinned revision, rejects drift and cannot reuse a previous output', async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'studio-planning-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const git = (...args: string[]) =>
    execFileSync('git', [
      '-C',
      dir,
      '-c',
      'user.name=Test',
      '-c',
      'user.email=test@example.org',
      '-c',
      'commit.gpgsign=false',
      ...args,
    ]);
  const f = path.join(dir, 'Venue.swift');
  git('init', '-q');
  fs.writeFileSync(f, 'struct Venue: View {}');
  git('add', '.');
  git('commit', '-qm', 'base');
  fs.writeFileSync(f, swift);
  git('commit', '-qam', 'add button');
  fs.writeFileSync(f, 'uncommitted!');
  const a = options('plan', '--repo', dir, '--platform', 'ios', '--base', 'HEAD~1', '--task', 'Show Reserve');
  const { jobs } = prepareStudio(a);
  const { evidence } = jobs[0];
  assert.equal(evidence.steps[0].result.text, 'Seat reserved');
  assert.equal(evidence.steps[0].action.file, 'Venue.swift');
  assert.throws(() => prepareStudio({ ...a, 'diff-hash': '0'.repeat(64) }), /moved/);
  assert.equal((await studio(a)).deviceCapture, false);
  await assert.rejects(() => studio({ ...a, _: ['studio'], out: dir }), /EEXIST/);
  assert.equal(read(f), 'uncommitted!');
});
