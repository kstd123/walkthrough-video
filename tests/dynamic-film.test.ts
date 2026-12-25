import test from 'node:test';
import assert from 'node:assert/strict';
import { studioPlan } from '../packages/cli/src/studio/director.ts';
import { scenes, plain, caption } from '../packages/cli/src/studio/validate.ts';
import type { Scene, Rect } from '../packages/cli/src/studio/scene.ts';

function example(action: Rect, feedback: Rect): Scene {
  return {
    version: 1,
    platform: 'android',
    width: 390,
    height: 844,
    paper: '#fafafa',
    accent: '#1565ab',
    brand: 'Example',
    title: 'Tap the control',
    result: 'The state changed',
    guide: { hint: 'Observe the indicator', motion: 'push' },
    action,
    feedback,
    durationMs: 325,
    layers: [
      { phase: 'before', box: action, ink: '#123456', path: 'M1 12l7 7L23 4', stroke: 2 },
      { phase: 'after', box: feedback, ink: '#b812f0' },
    ],
  };
}
test('local vectors accept bounded fill and stroke geometry and reject external or malformed content', () => {
  const raw = example([16, 80, 38, 38], [120, 770, 248, 48]);
  for (const path of ['M1 1L5 5H18V5Z', 'm2,9a9 4 0 0 1 18 1Z', 'M1.4 3.2C0 0 4 2 22 23Q9 0 5 12Z']) {
    raw.layers[0].path = path;
    assert.equal(scenes(raw)[0].layers[0].path, path);
  }
  for (const path of [
    '',
    '<svg/>',
    'M1 1L2 3Z javascript:',
    'M2 2 H',
    'M1 1Z',
    'M0 0 A8 8 0 2 0 2 2',
    'M0 0H32768',
    'M0 0L1 2,',
    'M0 0L4 3Z 7 5',
    'M0 0' + 'l1 1'.repeat(400),
  ]) {
    raw.layers[0].path = path;
    assert.throws(() => scenes(raw));
  }
  raw.layers[0].path = 'M0 0L2 2';
  raw.layers[0].stroke = -1;
  assert.throws(() => scenes(raw));
  raw.layers[0].stroke = 1;
  raw.layers[0].graphic = 'more';
  assert.throws(() => scenes(raw));
  assert.throws(() => caption('https://example.org'));
  assert.throws(() => caption('password'));
  assert.throws(() => plain('Submit'));
});
test('fixed inspection sees both distant regions, then the camera follows feedback and joins adjacent shots', () => {
  for (const fps of [30, 60]) {
    const top: Rect = [14, 48, 68, 26],
      bottom: Rect = [28, 780, 316, 48];
    const entries = [example(top, bottom), example(bottom, top)];
    entries[0].guide!.intro = 'Start';
    entries[1].guide!.note = 'Look again';
    const plan = studioPlan(scenes(entries), 2160, 3840, fps);
    for (const [i, { first, hit, scene, home }] of plan.studio!.shots.entries()) {
      const before = hit - Math.round(0.4 * fps);
      const after = hit + Math.ceil((scene.durationMs / 1000 + 0.58) * fps);
      const pose = plan.frames[before].camera;
      assert.deepEqual(pose, plan.frames[after].camera);
      const visible = (r: Rect, n: number) => {
        const { y, z } = plan.frames[n].camera;
        const scale = (z * home) / scene.width;
        assert.ok(y + r[1] * scale >= 239.99);
        assert.ok(y + (r[1] + r[3]) * scale <= 900.01);
      };
      visible(scene.action, hit);
      visible(scene.feedback!, after);
      const moved = after + Math.round(1.4 * fps);
      assert.notDeepEqual(pose, plan.frames[moved].camera);
      visible(scene.feedback!, moved);
      if (i > 0) assert.deepEqual(plan.frames[first - 1].camera, plan.frames[first].camera);
    }
  }
});
