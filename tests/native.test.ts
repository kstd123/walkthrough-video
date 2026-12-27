import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import jpeg from 'jpeg-js';
import { PNG } from 'pngjs';
import { capturePackage, native, pickMode, status } from '../packages/cli/src/native.ts';
import { seal, validateNativeIndex } from '../packages/cli/src/source.ts';
import type { Timeline } from '../packages/cli/src/common.ts';

test('CLI runtime engines and optional capture packages stay aligned', () => {
  const pkg = JSON.parse(fs.readFileSync('packages/cli/package.json', 'utf8'));
  assert.equal(pkg.engines.node, '>=20.19.0');
  assert.deepEqual(pkg.optionalDependencies, {
    '@walkthrough-video/capture-darwin-arm64': pkg.version,
    '@walkthrough-video/capture-darwin-x64': pkg.version,
    '@walkthrough-video/capture-win32-x64': pkg.version,
  });
});

test('native mode checks the platform graphics backend, display and permissions', () => {
  assert.equal(capturePackage('darwin', 'arm64'), '@walkthrough-video/capture-darwin-arm64');
  assert.equal(capturePackage('darwin', 'x64'), '@walkthrough-video/capture-darwin-x64');
  assert.equal(capturePackage('win32', 'x64'), '@walkthrough-video/capture-win32-x64');
  assert.equal(capturePackage('win32', 'arm64'), undefined);
  assert.equal(capturePackage('linux', 'x64'), undefined);
  const wgc = { helper: true, permission: true, graphics: true, metal: false, displays: 1 };
  assert.equal(pickMode('auto', wgc), 'native');
  assert.equal(pickMode('standard', wgc), 'standard');
  for (const part of [{ helper: false }, { permission: false }, { graphics: false }, { displays: 0 }]) {
    assert.equal(pickMode('auto', { ...wgc, ...part }), 'standard');
    assert.throws(() => pickMode('native', { ...wgc, ...part }), /standard/);
  }
  assert.throws(() => pickMode('wgc', wgc));
});

test('native index rejects time reversals, invalid IDs, nonlocal duplicates and truncated manifests', () => {
  const pts = [0, 0.0167, 0.0333, 0.05];
  validateNativeIndex(pts, 4, [0, 0, 2, 2]);
  for (const times of [[0.1], [0, 0.3, 0.2], [0, NaN], []])
    assert.throws(() => validateNativeIndex(times, times.length));
  for (const ids of [[0], [0, 0, 2, 0], [0, 2, 2, 2], [0, -1, 2, 3], [0, 0, 2, NaN]])
    assert.throws(() => validateNativeIndex(pts, 4, ids));
  assert.throws(() => validateNativeIndex(pts, 3));
});

test('both private PNG and JPEG sources receive an opaque scaled privacy mask', async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'wv-mask-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  fs.mkdirSync(path.join(dir, 'private'));
  const image = new PNG({width: 192, height: 128});
  image.data.fill(255);
  fs.writeFileSync(path.join(dir, 'private/0.png'), PNG.sync.write(image));
  fs.writeFileSync(path.join(dir, 'private/1.jpg'), jpeg.encode(image, 98).data);
  const tl = {
    frames: [{ t: 0, idx: 0, file: '0.png' }, { t: 0.02, idx: 1, file: '1.jpg' }],
    viewport: {width: 96, height: 64}, capture: {width: 192, height: 128}, calibration: {},
    privacy: {enabled: true, samples: [{ t: 0, boxes: [{x: 20, y: 16, w: 10, h: 9}] }]},
  } as Timeline;
  await seal(dir, tl);
  for (const file of ['0.png', '1.png']) {
    const result = PNG.sync.read(fs.readFileSync(path.join(dir, 'safe', file)));
    const offset = (16 * 2 * result.width + 20 * 2) * 4;
    assert.deepEqual([...result.data.subarray(offset, offset + 4)], [37, 43, 54, 255]);
    assert.ok(result.data[0] > 220);
  }
});

test('installed helper speaks the status protocol without requesting consent', {skip: !native}, () => {
  const result = status();
  assert.equal(result.helper, true, result.reason);
  assert.equal(typeof result.graphics, 'boolean');
  assert.equal(typeof result.permission, 'boolean');
  assert.equal(result.backend, process.platform === 'win32' ? 'wgc' : 'sck');
});

test('Windows native log decodes real BGRA pixels, duplicates and 60 Hz timestamps without a desktop',
  {skip: process.platform !== 'win32' || !native}, (t) => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'wv-窗口 '));
    t.after(() => fs.rmSync(dir, {recursive: true, force: true}));
    const result = spawnSync(native, ['self-test', dir], {encoding:'utf8', timeout: 15_000});
    assert.equal(result.status, 0, result.stderr || result.error?.message);
    const pts = JSON.parse(fs.readFileSync(path.join(dir, 'pts.json'), 'utf8'));
    const ids = JSON.parse(fs.readFileSync(path.join(dir, 'frame-files.json'), 'utf8'));
    assert.deepEqual(ids, [0, 0, 2]);
    validateNativeIndex(pts, 3, ids);
    assert.ok(Math.abs(pts[2] - 2 / 60) < 1e-6);
    assert.deepEqual(fs.readdirSync(path.join(dir, 'private')).sort(), ['0.png', '2.png']);
    const pixel = (n: number) => PNG.sync.read(fs.readFileSync(path.join(dir, 'private', n + '.png'))).data.subarray(0,4);
    assert.deepEqual([...pixel(0)], [255,255,255,255]);
    assert.deepEqual([...pixel(2)], [255,255,0,255]);
  });
