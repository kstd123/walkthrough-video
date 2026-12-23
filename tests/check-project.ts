// Re-check a local project entirely offline. Example: node tests/check-project.ts out/lumo
import assert from 'node:assert/strict';
import path from 'node:path';
import fs from 'node:fs';
import { read, type Timeline } from '../v2/common.ts';
import { safeMedia, verify } from '../v2/render.ts';
import { measureMotion } from '../v2/motion.ts';
import type { Plan } from '../v2/plan.ts';

for (const name of process.argv.slice(2)) {
  const report = read(path.resolve(name, 'render-report.json'));
  const tl: Timeline = read(path.join(report.capture, 'timeline.json'));
  assert.ok(tl.steps.every((s) => s.ok));
  assert.ok(tl.frames.length > 0);
  for (let i = 1; i < tl.frames.length; i++) assert.ok(tl.frames[i].t >= tl.frames[i - 1].t);
  for (const render of report.renders) {
    assert.equal(tl.captureId, render.captureId);
    const plan: Plan = read(render.plan);
    const result = verify(render.mp4, plan);
    assert.equal(result.decodedFrames, render.output.decodedFrames);
    assert.equal(result.color_space, 'bt709');
    let prev = -1;
    for (const [i, f] of plan.frames.entries()) {
      if (f.card) continue;
      const s = tl.frames[f.id];
      assert.equal(s.file, f.file);
      assert.ok(s.t <= f.t + 0.00003, 'future source at ' + i);
      assert.ok(f.t >= prev, 'time reversal at ' + i);
      prev = f.t;
    }
    for (const f of new Set(plan.frames.map((f) => f.file).filter(Boolean)))
      safeMedia(report.capture, f);
    assert.ok(fs.statSync(render.poster).size > 100);
    if (render.review) assert.ok(fs.existsSync(render.review));
    const motion = measureMotion(render.mp4, plan, tl);
    if (render.decodedMotion) assert.deepEqual(motion, render.decodedMotion);
    console.log(name, tl.mode, result.decodedFrames, render.qa.status, motion || '');
  }
}
