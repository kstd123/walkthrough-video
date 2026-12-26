import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import os from 'node:os';
import fs from 'node:fs';
import {PNG} from 'pngjs';
import jpeg from 'jpeg-js';
import { compile, duration, smooth } from '../packages/cli/src/plan.ts';
import { pickMode, read, root, mkdir, type Timeline } from '../packages/cli/src/common.ts';
import { captureLayout, stepId } from '../packages/cli/src/record.ts';
import { indexStandardFrames, masksAt, seal } from '../packages/cli/src/source.ts';
import { copyEdits } from '../packages/cli/src/main.ts';
import { buildEditTimeline } from '../packages/cli/src/timeline.mjs';
import { publicCopy } from '../packages/cli/src/privacy.mjs';
import { quality } from '../packages/cli/src/quality.ts';
import { safeMedia } from '../packages/cli/src/render.ts';

const panel = { x: 400, y: 180, w: 480, h: 400 };
const t = (): Timeline => ({
  captureId: 'local',
  mode: 'native',
  warnings: [],
  meta: { title: 'Demo' },
  duration: 9,
  viewport: { width: 1280, height: 800 },
  capture: { width: 2560, height: 1600 },
  calibration: {},
  privacy: { enabled: false, samples: [] },
  frames: [
    { idx: 0, t: 0, file: '0.jpg' },
    { idx: 1, t: 1.023, file: '1.jpg' },
    { idx: 2, t: 7.52, file: '2.jpg' },
  ],
  events: [
    { type: 'result', t: 0.4, step: 0, subject: 'panel', box: panel },
    { type: 'focus', t: 4.01, step: 1, subject: 'panel', context: panel, box: panel },
    { type: 'click', t: 4.8, step: 1, x: 623, y: 500 },
    { type: 'result', t: 7.52, step: 2, subject: 'result', box: { x: 180, y: 340, w: 90, h: 18 } },
  ],
  steps: [
    { i: 0, id: 'one', action: 'click', t: 0, end: 4, ok: true },
    { i: 1, id: 'two', action: 'type', t: 4, end: 7, ok: true },
    { i: 2, id: 'three', action: 'click', t: 7, end: 9, ok: true },
  ],
});
const tpl = read(path.join(root, 'templates/gradient-launch.json'));
const opts = { aspect: '16:9', 'no-cards': true };
test('mode selection never silently downgrades a forced native request', () => {
  assert.equal(pickMode('auto', { permission: true, metal: true, displays: 1 }), 'native');
  assert.equal(pickMode('auto', { permission: true, metal: true, displays: 0 }), 'standard');
  assert.equal(pickMode('standard', { permission: true, metal: true }), 'standard');
  assert.throws(() => pickMode('native', { permission: false }));
  assert.throws(() => pickMode('auto-typo', {}));
});
test('one push, long typing gap, then verified result', () => {
  const tl = t();
  const p = compile(tl, {}, tpl, opts);
  assert.equal(p.frames.length, 540);
  assert.equal(p.decisions.length, 2);
  assert.ok(p.frames[110].camera.z > 1.2);
  assert.deepEqual(p.frames[110].camera, p.frames[440].camera);
  assert.notDeepEqual(p.frames[480].camera, p.frames[440].camera);
  assert.equal(p.frames[61].id, 0);
  assert.equal(p.frames[62].id, 1);
  assert.equal(p.frames[451].id, 1);
  assert.equal(p.frames[452].id, 2);
  assert.equal(p.frames[288].pulse, 0);
  assert.ok(quality(p, tl).maxLogZoom <= 1.01);
});
test('minimum jerk transition respects peak speed and endpoints', () => {
  assert.equal(smooth(0), 0);
  assert.equal(smooth(1), 1);
  assert.equal(duration({ x: 0, y: 0, z: 1 }, { x: 0, y: 0, z: 1.5 }, 1200, 800, 60), 46);
});
test('explicit exit survives following wide lock and a caption cannot overlap', () => {
  const edit = {
    steps: [
      { id: 'one', caption: 'Old caption long enough to last four seconds', zoomOut: true },
      { id: 'two', caption: 'New', zoom: false },
    ],
  };
  const p = compile(t(), edit, tpl, opts);
  assert.equal(p.frames[239].caption, 'Old caption long enough to last four seconds');
  assert.equal(p.frames[240].caption, 'New');
  assert.equal(p.frames[300].camera.z, 1);
});
test('one second of reading adds exactly 60 frames with original source, no new clicks', () => {
  const p = compile(t(), { steps: [{ id: 'three', holdMs: 1000 }] }, tpl, opts);
  assert.equal(p.frames.length, 600);
  assert.ok(p.frames.slice(540).every((f) => f.id === 2));
  assert.equal(p.sounds.length, 1);
});
test('portrait keeps the left-aligned response and editable result inside', () => {
  const p = compile(
    t(),
    { steps: [{ id: 'three', resultRegion: { x: 194, y: 335, w: 87, h: 22 } }] },
    tpl,
    { ...opts, aspect: '9:16' },
  );
  const c = p.frames.at(-1)!.camera;
  const half = (800 * p.win.w) / p.win.h / 2 / c.z;
  assert.ok(c.x - half <= 194 && c.x + half >= 281);
});
test('4k upscale blocked; bad steps and untrusted files rejected', () => {
  assert.throws(() => compile(t(), {}, tpl, { ...opts, quality: '4k' }), /pixels/);
  const tl = t();
  tl.steps[1].ok = false;
  assert.throws(() => compile(tl, {}, tpl, opts));
  assert.throws(() => safeMedia('/tmp', '../private/1.jpg'));
});
test('portrait density changes the CSS viewport without enlarging the default native window', () => {
  for (const mode of ['standard', 'native']) {
    const layout = captureLayout({}, { aspect: '16:9,9:16' }, mode);
    assert.deepEqual(layout.viewport, { width: 1024, height: 640 });
    assert.deepEqual(layout.windowSize, { width: 1280, height: 800 });
    assert.equal(layout.zoom, 1.25);
    assert.equal(captureLayout({}, { template: 'social-vertical' }, mode).zoom, 1.25);
    assert.equal(captureLayout({}, { aspect: '16:9' }, mode).zoom, 1);
    const viewport = { width: 1440, height: 900 };
    assert.deepEqual(captureLayout({ viewport }, { aspect: '9:16' }, mode).viewport, viewport);
  }
});
test('old standard streams are limited by motion pixels even with dense anchors', () => {
  const tl = t();
  tl.mode = 'standard';
  tl.capture = { width: 1280, height: 800 };
  tl.calibration = { anchorWidth: 2560, anchorHeight: 1600 };
  tl.frames[1].hd = true;
  const p = compile(tl, {}, tpl, opts);
  assert.equal(p.stats.coverage, 1);
  assert.equal(p.stats.maxZ, 1);
  tl.capture = { width: 2560, height: 1600 };
  const dense = compile(tl, {}, tpl, opts);
  assert.ok(dense.stats.maxZ >= 1.5);
  assert.ok(dense.stats.coverage >= 1);
});
test('late Chromium callbacks without anchors keep the correct pixels and action clock', () => {
  const tl = t();
  tl.mode = 'standard';
  tl.frames = [0, 0.1, -0.01, 0.033, 0.067].map((t, idx) => ({ t, idx, file: idx + '.jpg' }));
  indexStandardFrames(tl);
  assert.deepEqual(tl.frames.map((f) => [f.t, f.idx, f.file]), [
    [0, 0, '0.jpg'], [0.033, 1, '3.jpg'], [0.067, 2, '4.jpg'], [0.1, 3, '1.jpg'],
  ]);
  assert.equal(tl.calibration.beforeStart, 1);
  assert.equal(tl.calibration.lateFrames, 3);
  const plan = compile(tl, {}, tpl, opts);
  assert.deepEqual(plan.frames.slice(0, 4).map((f) => f.file), ['0.jpg', '3.jpg', '3.jpg', '1.jpg']);
  assert.ok(plan.frames.every((f) => tl.frames[f.id].t <= f.t + 0.00003));
});
test('same-time anchors take precedence without masking malformed timestamps or changing native order', () => {
  const tl = t();
  assert.throws(() => indexStandardFrames(tl), /standard/);
  tl.mode = 'standard';
  indexStandardFrames(tl, [{ file: 'anchor-1.png', t: 1.023 }]);
  assert.equal(tl.frames[2].file, 'anchor-1.png');
  assert.equal(tl.frames[2].hd, true);
  assert.equal(tl.frames[3].idx, 3);
  tl.frames[1].t = NaN;
  assert.throws(() => indexStandardFrames(tl), /Invalid capture PTS/);
});
test('the smallest portrait subject must be legible, even when another subject is large', () => {
  const tl = t();
  tl.viewport = { width: 1024, height: 640 };
  const portrait = { ...opts, aspect: '9:16' };
  const p = compile(tl, {}, tpl, portrait);
  assert.ok(p.stats.estimatedMinKeyTextPx >= 12);
  assert.ok(p.stats.coverage >= 1);
  assert.ok(p.decisions.every((d) => d.projectedTextPx >= 12));
  const panelView = p.decisions[0].camera;
  const half = tl.viewport.height * p.win.w / p.win.h / panelView.z / 2;
  assert.ok(panelView.x - half <= panel.x && panelView.x + half >= panel.x + panel.w);
  tl.events[1].fontSize = 11;
  const small = compile(tl, {}, tpl, portrait);
  assert.ok(small.stats.estimatedMinKeyTextPx < 12);
  assert.ok(small.stats.estimatedMaxTextPx > 12);
  assert.ok(small.warnings.some((w) => w.includes('12 logical pixels')));
});
test('step IDs survive unrelated insertion; repeated targets are distinct', () => {
  const s = { action: 'click', target: '#ok' };
  const id = stepId(s, []);
  assert.equal(id, stepId(s, t().steps));
  assert.notEqual(stepId(s, [{ ...t().steps[0], id }]), id);
});
test('unknown privacy span blocks export, known rectangle is opaque', async () => {
  const tl = t();
  tl.privacy.enabled = true;
  assert.throws(() => masksAt(tl, 0), /Unverified/);
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'wv-privacy-'));
  try {
    tl.frames = [{ idx: 0, t: 0, file: '0.jpg' }];
    tl.privacy.samples = [{ t: 0, boxes: [{ x: 40, y: 20, w: 60, h: 40 }] }];
    mkdir(path.join(dir, 'private'));
    const white=Buffer.alloc(2560*1600*4,255);
    fs.writeFileSync(path.join(dir,'private/0.jpg'),jpeg.encode({data:white,width:2560,height:1600},90).data);
    await seal(dir, tl);
    const image=PNG.sync.read(fs.readFileSync(path.join(dir,'safe/0.png')));
    const offset=(60*image.width+100)*4, pixel=image.data.subarray(offset,offset+3);
    assert.deepEqual([...pixel], [37, 43, 54]);
  } finally {
    fs.rmSync(dir, { force: true, recursive: true });
  }
});
test('six built-in templates and three aspect ratios use deterministic frame plans', () => {
  for (const filename of fs.readdirSync(path.join(root, 'templates'))) {
    const template = read(path.join(root, 'templates', filename));
    for (const aspect of ['16:9', '1:1', '9:16']) {
      const a = compile(t(), {}, template, { aspect });
      const b = compile(t(), {}, template, { aspect });
      assert.deepEqual(a, b);
      assert.ok(a.frames.every((f) => Number.isFinite(f.camera.z)));
    }
  }
});

test('controlled scroll compresses only motion and reports physical and delivery times separately', () => {
  const tl = t();
  tl.steps[1].action = 'scroll';
  tl.events = tl.events.filter((e) => e.step !== 1);
  tl.events.push({ type: 'scroll', state: 'start', step: 1, t: 4, playbackRate: 2.25 });
  for (let k = 0; k <= 225; k++)
    tl.events.push({ type: 'scroll-sample', step: 1, t: 4 + k / 100, y: 3 * k });
  tl.frames = Array.from({ length: 300 }, (_, i) => ({ idx: i, t: i * 0.03, file: i + '.png' }));
  const p = compile(tl, {}, tpl, opts);
  assert.equal(p.frames.length, 465);
  assert.equal(p.stats.captureGapP95Ms, 30);
  assert.ok(p.stats.scrollGapP95 < 14);
  assert.equal(p.stats.pageGapP95Ms, 10);
  assert.equal(quality(p, tl).scroll.repeatedSource, 0);
  assert.equal(p.frames[345].t, 7);
  assert.equal(p.frames[240].camera.z, p.frames[300].camera.z);
  assert.ok(p.frames.filter((f) => f.id !== -1).every((f) => tl.frames[f.id].t <= f.t + 0.00001));
});
test('repeated frame references during scroll require review', () => {
  const tl = t();
  tl.steps[1].action = 'scroll';
  tl.events = Array.from({ length: 150 }, (_, k) => ({
    type: 'scroll-sample',
    step: 1,
    t: 4 + k * 0.02,
    y: 3 * k,
  }));
  const q = quality(compile(tl, {}, tpl, opts), tl);
  assert.ok(q.scroll.longest >= 3);
  assert.ok(q.warnings.includes('Scroll cadence needs review'));
});
test('voice reserves space without mutating the source or retiming recorded feedback', async () => {
  const { prepareSpeech } = await import('../packages/cli/src/audio.ts');
  const tl = t(),
    doc = {
      steps: [
        { id: 'one', step: 0, caption: 'Hi' },
        { id: 'two', step: 1, caption: 'Again' },
      ],
    };
  const o = {
    ...opts,
    speechCache: new Map([
      ['Hi', Buffer.alloc(5 * 96000)],
      ['Again', Buffer.alloc(96000)],
    ]),
  };
  const before = compile(tl, doc, tpl, o),
    snapshot = structuredClone(tl);
  prepareSpeech(before, doc, o);
  const after = compile(tl, doc, tpl, o);
  assert.ok(after.frames.length >= before.frames.length + 60);
  assert.ok(after.frames[300].caption === 'Hi');
  assert.deepEqual(snapshot, tl);
});
test('refuse unsafe requests before opening a browser or touching a target', async () => {
  const { record } = await import('../packages/cli/src/record.ts');
  await assert.rejects(record({}, '', root, { task: '新建任务，然后删除它' }), /Unsafe/);
});
test('mode and output options are validated before capture', async () => {
  const { main } = await import('../packages/cli/src/main.ts');
  await assert.rejects(main(['demo', '--quality', '8k']), /quality/);
  await assert.rejects(main(['demo', '--mode', 'unknown']), /mode/);
  await assert.rejects(main(['demo', '--template', '../unknown']), /template/);
});

test('local player exports scoped edits, with immutable source and no command injection', async () => {
  const { changeSteps, localModel } = await import('../packages/cli/src/editor.ts');
  const doc = {
    source: { captureId: 'local' },
    steps: [{ id: 'one', step: 0, caption: 'one', target: '#private-selector' }],
  };
  const change = { captureId: 'local', steps: [{ id: 'one', caption: 'updated', holdMs: 1000 }] };
  const next = changeSteps(doc, change, 'local');
  assert.equal(doc.steps[0].caption, 'one');
  assert.equal(next.steps[0].caption, 'updated');
  assert.throws(() => changeSteps(doc, change, 'other'));
  assert.throws(() =>
    changeSteps(doc, { ...change, steps: [{ id: 'one', action: 'click' }] }, 'local'),
  );
  assert.throws(() => changeSteps(doc, { ...change, steps: [{ id: 'unknown', lock: true }] }, 'local'));
  assert.throws(() => changeSteps(doc, { ...change, steps: [{ id: 'one', holdMs: -1 }] }, 'local'));
  const model = localModel(t(), doc, opts, compile(t(), doc, tpl, opts));
  assert.ok(model && !JSON.stringify(model).includes('#private-selector'));
});

test('typing follows paired recorded intervals, independently of holds, locks and frame rate', () => {
  const tl = t();
  tl.events.push(
    { step: 1, type: 'typing', state: 'start', t: 5 },
    { step: 1, type: 'typing', state: 'end', t: 5.371 },
    { step: 1, type: 'typing', state: 'start', t: 6.2 },
    { step: 2, type: 'typing', state: 'end', t: 8.1 },
  );
  for (const fps of [30, 60]) {
    const p = compile(tl, { steps: [{ id: 'two', holdMs: 2000, lock: true }] }, tpl, { ...opts, fps });
    assert.deepEqual(
      p.sounds.filter((e) => e.kind === 'typing'),
      [{ kind: 'typing', n: 5 * fps, duration: 0.371 }],
    );
  }
});

test('reading holds survive an edit but never duplicate elapsed time on rerun', () => {
  const make = (hold: number) => {
    const timeline = t();
    timeline.steps[0].readHoldMs = hold;
    return buildEditTimeline({ timeline, storyboard: { steps: [] }, storyboardPath: null, outDir: '.', captureDir: 'capture' });
  };
  const old = make(1200);
  assert.equal(old.steps[0].holdMs, 1200);
  const realtime = make(0);
  copyEdits(realtime, old);
  assert.equal(realtime.steps[0].holdMs, 0);
  old.steps[0].holdMs += 500;
  const rerun = make(0);
  copyEdits(rerun, old);
  assert.equal(rerun.steps[0].holdMs, 500);
  const trimmed = make(700);
  copyEdits(trimmed, old);
  assert.equal(trimmed.steps[0].holdMs, 1200);
  const legacy = make(0);
  legacy.steps[0].holdMs = 400;
  copyEdits(trimmed, legacy);
  assert.equal(trimmed.steps[0].holdMs, 1100);
});

test('camera and auto copy cannot disclose private controls in a portable plan', () => {
  const data = t();
  const secret = 'demo@example.org';
  data.events[1].subject = 'button:has-text("' + secret + '")';
  data.events[1].context = undefined;
  const p = compile(data, {}, tpl, opts);
  assert.ok(!JSON.stringify(p).includes(secret));
  for (const label of [secret, 'account · Jane', '+1 202-555-0162', 'token=demo1234567890']) {
    assert.equal(publicCopy(label, { usernames: ['Jane'] }, 'Demo'), 'Demo');
  }
  assert.equal(publicCopy('Launch 2026-12-27', {}, 'Demo'), 'Launch 2026-12-27');
});

test('portrait reveal follows the actual dialog after a pressed-button frame', () => {
  const data = t();
  data.frames = [
    { idx: 0, t: 0, file: 'old.jpg' }, { idx: 1, t: 1.02, file: 'press.jpg' },
    { idx: 2, t: 1.34, file: 'dialog.jpg' },
  ];
  data.events = [
    { type: 'focus', t: 0.1, step: 0, box: { x: 1120, y: 50, w: 88, h: 35 } },
    { type: 'click', t: 1, step: 0, x: 1164, y: 68 },
    { type: 'result', t: 1.34, step: 0, subject: 'panel', box: panel },
  ];
  const p = compile(data, {}, tpl, { ...opts, aspect: '9:16', fps: 30 });
  const frame = p.decisions.find(d => d.subject === 'panel')!.frame;
  assert.equal(frame, 41);
  assert.equal(p.frames[frame].file, 'dialog.jpg');
});
