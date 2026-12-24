// Re-check a local project entirely offline. Example: node tests/check-project.ts out/lumo
import assert from 'node:assert/strict';
import path from 'node:path';
import fs from 'node:fs';
import { read, tool, type Timeline } from '../v2/common.ts';
import { safeMedia, verify } from '../v2/render.ts';
import { measureMotion } from '../v2/motion.ts';
import type { Plan } from '../v2/plan.ts';

// Strict mode is for the bundled, two-aspect Lumo demo in CI and on a real Mac.
const mode = process.env.WV_VERIFY_LUMO;
const names = process.argv.slice(2);
assert.ok(names.length, 'Provide a project directory');
for (const name of names) {
  const report = read(path.resolve(name, 'render-report.json'));
  const tl: Timeline = read(path.join(report.capture, 'timeline.json'));
  assert.ok(tl.steps.every((s) => s.ok));
  assert.ok(tl.frames.length > 0);
  if (mode) {
    assert.ok(['standard', 'native'].includes(mode));
    assert.equal(tl.mode, mode);
    assert.equal(report.mode, mode);
    assert.equal(tl.privacy.enabled, true);
    assert.ok(tl.capture.width >= 2 * tl.viewport.width && tl.capture.height >= 2 * tl.viewport.height);
    assert.deepEqual(report.renders.map((r: { aspect: string }) => r.aspect).sort(), ['16:9', '9:16']);
    assert.equal(tl.events.filter((e) => e.type === 'result' && e.subject === 'result').length, 2);
    assert.equal(tl.steps.filter((s) => s.action === 'type').length, 2);
  }
  for (let i = 1; i < tl.frames.length; i++) assert.ok(tl.frames[i].t >= tl.frames[i - 1].t);
  for (const render of report.renders) {
    assert.equal(tl.captureId, render.captureId);
    const plan: Plan = read(render.plan);
    const result = verify(render.mp4, plan);
    assert.equal(result.decodedFrames, render.output.decodedFrames);
    assert.equal(result.color_space, 'bt709');
    if (mode) {
      assert.equal(plan.fps, mode === 'native' ? 60 : 30);
      assert.equal(render.qa.status, 'checked', JSON.stringify(render.qa.warnings));
      assert.ok(render.qa.coverage >= 0.999);
      assert.ok(render.review);
      if (render.aspect === '9:16') {
        const targets = plan.decisions.filter((d) => d.box);
        assert.ok(targets.length >= 3 && targets.every((d) => d.projectedTextPx >= 12));
      }
      assert.ok(plan.sounds.some((s) => s.kind === 'click'));
      assert.ok(plan.sounds.some((s) => s.kind === 'typing'));
      const audio = tool('ffprobe', [
        '-v', 'error', '-select_streams', 'a:0', '-show_entries', 'stream=codec_name',
        '-of', 'csv=p=0', render.mp4,
      ]);
      assert.ok(String(audio).trim(), 'Missing audio track');
    }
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
