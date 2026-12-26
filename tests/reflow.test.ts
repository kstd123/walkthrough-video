import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { kotlin } from './studio-fixtures.ts';
import { Page, reflow } from '../packages/cli/src/studio/pages.ts';
import { parse } from '../packages/cli/src/main.ts';
import { prepareStudio } from '../packages/cli/src/studio/run.ts';
import { type Rect } from '../packages/cli/src/studio/scene.ts';

function stack(keys: string[]) {
  const page = new Page();
  page.add({ text: 'Header', ink: '#333333', box: [8, 80, 100, 20] });
  for (const [i, id] of keys.entries()) {
    const start = page.layers.length;
    const box: Rect = [10, 105 + i * 76, 370, 68];
    page.add({ ink: '#FFFFFF', box });
    page.add({ text: id, ink: '#333333', box: [18, box[1] + 32, 240, 15] });
    page.identify(id, start);
  }
  return page;
}

test('retained row geometry and text travel together, and anonymous or repeated labels never swap', () => {
  const before = stack(['north', 'east', 'west', 'south']);
  const after = stack(['north', 'south', 'center']);
  const layers = reflow(before, after);
  assert.equal(layers[0].to, undefined);
  assert.equal(layers.find(layer => layer.text === 'east')?.to?.alpha, 0);
  assert.equal(layers.find(layer => layer.text === 'center')?.alpha, 0);
  assert.equal(layers.filter(layer => layer.to?.dy === -152).length, 2);
  assert.equal(reflow(after, before).filter(layer => layer.to?.dy === 152).length, 2);
  const unclear = reflow(stack(['first', 'more', 'more']), stack(['more']));
  assert.ok(unclear.every(layer => !layer.to?.dy));
  const same = reflow(before, before);
  assert.deepEqual(same, before.layers);
});

test('repeated components stay still when retained and never move by matching a title alone', () => {
  const rows = stack(['one', 'two', 'three']);
  const next = stack(['one', 'three']);
  for (const page of [rows, next])
    for (const key of page.identities.keys()) page.identities.set(key, 'part/shared/' + (key % 2));
  const layers = reflow(rows, next);
  assert.deepEqual(layers.slice(0, 3), rows.layers.slice(0, 3));
  assert.ok(layers.every(layer => !layer.to?.dy));
  assert.deepEqual(reflow(rows, rows), rows.layers);
});

test('each source example binds a real handler and a changing result to a finite graph', () => {
  for (const platform of ['ios', 'android']) {
    const src = platform === 'ios' ? 'ios/Lumo.swift' : 'android/LumoActivity.java';
    const args = ['studio', 'plan', 'tutorial', 'Show Filter', '--source', 'examples/mobile/' + src, '--platform', platform];
    const { jobs } = prepareStudio(parse([...args, '--recipe', 'examples/source-tutorial/' + platform + '.json']));
    const [{ evidence, scenes }] = jobs;
    const [scene] = scenes;
    assert.equal(evidence.method, 'agent-graph');
    assert.equal(evidence.route.length, 1);
    assert.ok(evidence.route[0].via.length >= 2);
    assert.equal(scene.guide?.motion, 'reflow');
    assert.equal(scene.durationMs, platform === 'ios' ? 360 : 330);
    assert.ok(scene.layers.some(layer => layer.to?.dy && layer.text));
    assert.equal(scene.layers.filter(layer => layer.text && layer.to?.alpha === 0).length >= 4, true);
  }
});

test('a static pair alone cannot certify a screen with missing repeated items', () => {
  const args = ['studio', 'plan', 'Show Filter', '--source', 'examples/mobile/android/LumoActivity.java'];
  const job = prepareStudio(parse(args)).jobs[0];
  assert.equal(job.evidence.adapter, 'static');
  assert.match(job.evidence.review.join(' '), /repeated content/);
  assert.doesNotMatch(JSON.stringify(job.evidence.review), /Launch brief|Roadmap/);
});

test('localized directions select literal product labels and reject unsupported features', t => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'wv-static-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const source = path.join(root, 'Venue.kt');
  const plan = (task: string) => prepareStudio(parse(['studio', 'plan', 'tutorial', task, '--source', source]));
  const compact = kotlin.replace(/^\s*Text\("Venue".*$/m, '');
  fs.writeFileSync(source, compact + '\nval rows: List<String> = emptyList()\n/* LazyColumn { } */');
  for (const [request, locale] of [
    ['Zeige mir „Reserve“ im Hochformat mit 60 Bildern pro Sekunde', 'de'],
    ['「Reserve」の操作を縦向きで見せてください', 'ja'],
    ['演示“Reserve”竖屏视频', 'zh-CN'],
    ['Show “Reserve” in portrait', 'en'],
  ]) {
    const { jobs, settings } = plan(request);
    assert.equal(settings.locale, locale);
    assert.equal(jobs[0].scenes[0].result, 'Seat reserved');
    assert.deepEqual(jobs[0].evidence.review, []);
  }
  assert.throws(() => plan('Zeige mir „Video“ im Hochformat'), /Unsupported request/);
  assert.throws(() => plan('「Archive」を見せてください'), /Unsupported request/);
  fs.writeFileSync(source, compact.replace('\n}', '\n LazyColumn { items(rows) { row -> Row(row) } }\n}'));
  assert.match(plan('Show Reserve').jobs[0].evidence.review.join(' '), /repeated content/);
});
