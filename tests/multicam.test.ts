import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { gateway } from '../packages/cli/src/gateway.ts';
import { read, save } from '../packages/cli/src/common.ts';
import { planMulticam } from '../packages/cli/src/multicam.ts';
import { schedule, showTime, hostTime, framing, stage, movement, crop, project } from '../packages/cli/src/multicam-layout.ts';
import { fixture } from './multicam-fixture.ts';

test('Shared hold preserves inter-device deltas, input timing and exact output frame count', () => {
  const s = schedule(1.25, 0.12, [{ response: 1.29, tap: 1.48 }, { response: 1.34 }], 60);
  assert(s.pause > 0 && s.lead > 0 && s.delay > 0);
  assert(showTime(s, 1.29, true) > s.panEnd + 0.5);
  for (const t of [0, 1.29, 1.34, 1.48, 2.8])
    assert(Math.abs(hostTime(s, showTime(s, t, true), true) - t) < 0.00001);
  assert(Math.abs(showTime(s, 1.34, true) - showTime(s, 1.29, true) - 0.05) < 0.00001);
  assert(s.frames / 60 - s.returnEnd >= 2);
  const delayed = schedule(3.2, 1.8, [{ response: 3.24, tap: 3.75 }, { response: 4.8 }], 60, 4.5);
  assert(delayed.panStart > delayed.ready + delayed.lead);
  assert(showTime(delayed, 3.75, true) - showTime(delayed, 3.24, true) >= 1.4);
  assert(showTime(delayed, 4.8, true) > showTime(delayed, 3.75, true));
  assert.throws(() => schedule(1.25, 1.3, [{ response: 1.26 }], 60));
  assert.throws(() => schedule(1.25, 1, [{ response: 1.2 }], 60));
  assert.throws(() => schedule(1.25, 1, [{ response: 1.6, tap: 1.5 }], 60));
});

test('Geometry follows source sizes and keeps the receiving result inside its sampled window', () => {
  const s = schedule(3.5, 1.5, [{ response: 3.6 }], 60);
  const wide = { width: 1280, height: 800, pixelWidth: 2560, pixelHeight: 1600 };
  const tall = { width: 390, height: 842, pixelWidth: 780, pixelHeight: 1684 };
  const start = { x: 320, y: 140, w: 1280, h: 800 };
  for (const views of [[wide, tall], [wide, wide, wide], [tall, wide, tall], [wide, tall, tall]]) {
    const layout = framing(views, start);
    assert.deepEqual(stage(layout, s, 0)[0], start);
    assert.equal(movement(layout, s).length, 2);
    for (let n = 0; n < s.frames; n++) {
      const row = stage(layout, s, n / s.fps);
      assert(row.every((b, i) => !i || row[i - 1].x + row[i - 1].w < b.x));
    }
    for (const [i, b] of stage(layout, s, s.frames / 60).entries()) {
      assert(b.x > 0 && b.y > 42 && b.x + b.w < 1920 && b.y + b.h < 1080);
      assert(b.w <= views[i].pixelWidth + 0.01 && b.h <= views[i].pixelHeight + 0.01);
    }
    const box = { x: 5, y: 6, w: 288, h: 66 };
    const win = layout.receivers[0];
    const image = crop(views[1], win, box, 1);
    const p = project(views[1], image, box);
    assert(p.x >= win.x && p.y >= win.y && p.x + p.w <= win.x + win.w && p.y + p.h <= win.y + win.h);
    assert(image.w <= views[1].pixelWidth && image.h <= views[1].pixelHeight);
  }
});

test('Requires sealed independent sources, measured input, clock, platform and visible result', async t => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'wv-group-'));
  t.after(() => fs.rmSync(tmp, { force: true, recursive: true }));
  const a = await fixture(tmp, 'web', true), b = await fixture(tmp, 'ios'), c = await fixture(tmp, 'web');
  const { composite, job } = planMulticam([a, b, c]);
  assert.equal(composite.meta.multicam, true);
  assert.equal(composite.events.filter(e => e.type === 'result').length, 5);
  assert.equal(composite.events.filter(e => e.type === 'click').length, 3);
  assert(!composite.events.some(e => e.type === 'cursor'));
  assert(composite.events.filter(e => e.type === 'click').every(e => e.box?.w && e.box?.h));
  assert.deepEqual(composite.meta.multicamChecks.filter((c: {kind:string}) => c.kind === 'result')
    .map((c: {track:number;step:number}) => [c.track,c.step]), [[0,0],[1,0],[1,1],[2,0],[2,1]]);
  assert(!JSON.stringify(job).includes(tmp));
  assert.match(job.receivers[1].label, /^Web/);
  assert.match(job.receivers[0].label, /Simulator/);
  assert.throws(() => planMulticam([a, a]), /distinct/);
  assert.throws(() => planMulticam([a, { ...c, platform: 'android' }]), /conflicts/);
  assert.throws(() => planMulticam([a, { ...b, response: 3 }]), /response/);
  assert.throws(() => planMulticam([a, { ...b, epochMs: 100 }]), /baseline/);
  assert.throws(() => planMulticam([{ ...a, trigger: 0.1 }, b]), /initiating/);
  const src = path.join(b.dir, 'timeline.json');
  const tl = read(src);
  const detail = tl.events.pop();
  save(src, tl);
  assert.throws(() => planMulticam([a, b]), /follow-up result/);
  tl.events.push(detail);
  const click = tl.events.find((e: {type: string}) => e.type === 'click');
  click.x = 305;
  save(src, tl);
  assert.throws(() => planMulticam([a, b]), /tap|clipped/);
  click.x = 140;
  tl.privacy.enabled = false;
  save(src, tl);
  assert.throws(() => planMulticam([a, b]), /privacy/);
  tl.privacy.enabled = true;
  tl.privacy.samples.length = 1;
  save(src, tl);
  assert.throws(() => planMulticam([a, b]), /privacy/);
});

test('A private compositor accepts only numbered JPEG output. Standard exports still reject JPEG.', async t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'wv-frames-'));
  const api = await gateway(dir, new Map(), '', undefined, 'multicam');
  const normal = await gateway(dir, new Map(), '');
  t.after(() => {
    api.close();
    normal.close();
    fs.rmSync(dir, { force: true, recursive: true });
  });
  const post = (base: string, name: string, origin?: string) => fetch(base + name, {
    method: 'POST', body: 'frame', headers: { Origin: origin ?? new URL(base).origin },
  });
  assert.equal((await post(api.url, '000000.jpg')).status, 204);
  assert.equal((await post(api.url, '000001.jpg', 'https://example.invalid')).status, 403);
  for (const key of ['write/0', '0.jpg', '000000.jpg?x', 'poster.png', '000000.png', 'gif', 'webp'])
    assert.equal((await post(api.url, key)).status, 404);
  assert.equal((await fetch(api.url + 'movie')).status, 404);
  assert.equal((await post(normal.url, '000002.jpg')).status, 404);
  assert.equal((await post(api.url, '000000.jpg')).status, 500);
  assert.equal(fs.readFileSync(path.join(dir, '000000.jpg'), 'utf8'), 'frame');
});
