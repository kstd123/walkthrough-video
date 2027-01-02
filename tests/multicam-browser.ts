// Explicit browser integration test. Uses no external product or service.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { read, root } from '../packages/cli/src/common.ts';
import { withBrowserPool } from '../packages/cli/src/browser.ts';
import { composeMulticam } from '../packages/cli/src/multicam.ts';
import { quality, deliveryQuality } from '../packages/cli/src/quality.ts';
import { compile } from '../packages/cli/src/plan.ts';
import { loadSource } from '../packages/cli/src/media.ts';
import { render } from '../packages/cli/src/render.ts';
import { fixture } from './multicam-fixture.ts';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'wv-multicam-'));
try {
  const a = await fixture(tmp, 'web', true), b = await fixture(tmp, 'ios'), c = await fixture(tmp, 'web');
  const stale = await fixture(tmp, 'web', false, false);
  const opts = { fps: 60, aspect: '16:9', sfx: true, template: 'dark-devtool', frames: true };
  const dir = path.join(tmp, 'capture');
  await withBrowserPool(async () => {
    await assert.rejects(composeMulticam([a, stale], path.join(tmp, 'stale'), opts), /no visible change/i);
    const { tl } = await composeMulticam([a, b, c], dir, opts);
    assert.equal(tl.calibration.visualEvidence.length, 2);
    assert(tl.calibration.visualEvidence.every((r: { changed: number }) => r.changed > 20));
    assert.equal(tl.privacy.enabled, true);
    assert(!fs.existsSync(path.join(dir, 'private')));
    const plan = compile(loadSource(dir).tl, {}, read(path.join(root, 'templates', opts.template + '.json')), opts);
    assert.deepEqual(plan.win, { x: 0, y: 0, w: 1920, h: 1080 });
    assert.equal(plan.frames.length, tl.frames.length);
    assert.equal(plan.sounds.length, 3);
    assert.equal(plan.sounds[0].n, Math.round(tl.calibration.inputs[0].firstShown * opts.fps));
    assert.equal(plan.sounds[1].n, plan.sounds[2].n);
    const output = await render(plan, dir, path.join(tmp, 'views.mp4'), opts, tl);
    assert.equal(output.output.decodedFrames, plan.frames.length);
    assert(output.output.audio && output.output.audio.peak > 0);
    assert.equal(output.decodedResults.length, 5);
    const q = quality(plan, tl);
    assert.equal(q.director?.taps, 3);
    assert.equal(deliveryQuality(q, output, opts).director?.passed, true);
    const duplicated = output.decodedResults.map(c => ({ ...c, track: c.track === 2 ? 1 : c.track }));
    assert.equal(deliveryQuality(q, { ...output, decodedResults: duplicated }, opts).status, 'blocked');
    assert(output.decodedResults.every(r => r.contrast > 20));
    assert(output.decodedCamera);
    console.log(JSON.stringify({ output: output.output, camera: output.decodedCamera, receipts: output.decodedResults }));
  });
} finally {
  fs.rmSync(tmp, { force: true, recursive: true });
}
