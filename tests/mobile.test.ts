import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  execute,
  androidDevices,
  iosDevices,
  chooseDevice,
  lockDevice,
  appId,
  type Footage,
} from '../packages/cli/src/mobile/devices.ts';
import { mobileRequest, mobileTimeline } from '../packages/cli/src/mobile/timeline.ts';
import { story, type Story } from '../packages/cli/src/mobile/plan.ts';
import { compile, phoneWindow } from '../packages/cli/src/plan.ts';
import { localModel } from '../packages/cli/src/editor.ts';
import { loadSource } from '../packages/cli/src/media.ts';
import { buildEditTimeline } from '../packages/cli/src/timeline.mjs';
import { read, save } from '../packages/cli/src/common.ts';
import { validateMobileFlags } from '../packages/cli/src/mobile/run.ts';
import { main, parse } from '../packages/cli/src/main.ts';
const emulator = { id: 'emulator-5588', state: 'device', physical: false, platform: 'android' } as const;
const iphone = {
  id: '00008123-0000000000000044',
  state: 'connected',
  physical: true,
  platform: 'ios',
} as const;
const movie: Footage = {
  width: 1080,
  height: 2400,
  file: 'test.mp4',
  provider: 'adb-screenrecord',
  offset: 0,
  duration: 5,
  receipts: [
    {
      start: 0.2,
      action: 1.25,
      until: 1.75,
      end: 2.6,
      target: { x: 800, y: 158, w: 170, h: 105 },
      result: { x: 40, y: 680, w: 420, h: 100 },
    },
  ],
};
const scene: Story = story({
  title: 'Inbox',
  steps: [{ action: 'tap', target: 'id:filter', expect: 'text:Unread only', caption: 'Filter unread' }],
});
const images = {
  width: 1080,
  height: 2400,
  sourceSamples: 4,
  onsets: [1.45],
  changed: [128],
  bytes: 12,
  codec: 'avc',
  frames: [
    { idx: 0, t: 0, file: '0.png' },
    { idx: 1, t: 1.2, file: '1.png' },
    { idx: 2, t: 1.45, file: '2.png' },
    { idx: 3, t: 2.2, file: '3.png' },
  ],
};
const tpl = read('packages/cli/templates/gradient-launch.json');

test('never infer a physical target or switch devices when a serial is offline', () => {
  const phones = androidDevices(
    'List of devices attached\nemulator-5588 device product:demo\nabc012 device product:phone\nabc456 unauthorized\n',
  );
  assert.equal(phones.length, 3);
  assert.deepEqual(chooseDevice(phones, { platform: 'android' }), emulator);
  assert.throws(() => chooseDevice(phones.slice(1), { platform: 'android' }), /Select one/);
  assert.throws(
    () => chooseDevice(phones, { platform: 'android', device: 'abc456', 'confirm-device': 'abc456' }),
    /authorize/,
  );
  assert.throws(() => chooseDevice(phones, { platform: 'android', device: 'abc012' }), /Real device/);
  assert.throws(
    () => chooseDevice(phones, { platform: 'android', device: 'abc012', 'confirm-device': 'wrong' }),
    /Real device/,
  );
  assert.equal(
    chooseDevice(phones, { platform: 'android', device: 'abc012', 'confirm-device': 'abc012' }).physical,
    true,
  );
  assert.throws(
    () => chooseDevice([...phones, { ...emulator, id: 'emulator-1000' }], { platform: 'android' }),
    /Select one/,
  );
});
test('pairing alone does not grant Xcode signing or phone automation', () => {
  const data = iosDevices(
    {
      devices: {
        'com.apple.CoreSimulator.SimRuntime.iOS-18-5': [
          { udid: 'AAAA-AAAA', state: 'Booted', name: 'Sim' },
        ],
        'com.apple.CoreSimulator.SimRuntime.watchOS-11': [{ udid: 'Watch', state: 'Booted' }],
      },
    },
    {
      result: {
        devices: [
          {
            hardwareProperties: { udid: iphone.id, platform: 'iOS' },
            connectionProperties: { tunnelState: 'connected' },
          },
        ],
      },
    },
  );
  assert.equal(data.length, 2);
  assert.equal(chooseDevice(data, { platform: 'ios' }).id, 'AAAA-AAAA');
  const grant = { platform: 'ios', device: iphone.id, 'confirm-device': iphone.id };
  assert.throws(() => chooseDevice(data, grant), /signing/);
  assert.deepEqual(
    chooseDevice(data, { ...grant, team: 'ABC1234567', runner: 'org.example.Walkthrough' }),
    iphone,
  );
  for (const bad of ['com.test;reboot', '@all', '../test', 'com.app\ncmd', 'com.x/../y', '--help'])
    assert.throws(() => appId(bad));
});
test('a device reservation excludes a second owner across output directories', (t) => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'wv-lease-'));
  const old = process.env.WV_HOME;
  t.after(() => {
    if (old === undefined) delete process.env.WV_HOME;
    else process.env.WV_HOME = old;
    fs.rmSync(home, { recursive: true, force: true });
  });
  process.env.WV_HOME = home;
  const release = lockDevice(emulator);
  assert.throws(() => lockDevice(emulator), /reserved/);
  release();
  const again = lockDevice(emulator);
  again();
});
test('mobile options cannot be smuggled in from PR jobs, web commands or extra positional arguments', () => {
  const base = { _: ['mobile', 'run'], platform: 'android', app: 'org.example.app' };
  assert.throws(() => validateMobileFlags({ ...base, serve: 'run' }), /Unsupported/);
  assert.throws(() => validateMobileFlags({ ...base, 'confirm-device': 'real' }), /match/);
  assert.throws(() => validateMobileFlags({ ...base, team: 'unused' }), /Signing/);
  assert.throws(() => validateMobileFlags({ ...base, _: ['mobile', 'run', 'anything'] }), /mobile/);
  const old = process.env.WV_LOCAL_ORIGIN;
  try {
    process.env.WV_LOCAL_ORIGIN = 'http://127.0.0.1:3000';
    assert.throws(() => validateMobileFlags(base), /web preview job/);
  } finally {
    if (old === undefined) delete process.env.WV_LOCAL_ORIGIN;
    else process.env.WV_LOCAL_ORIGIN = old;
  }
});
test('stale mobile output cannot silently replay an action or overwrite a job', async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'wv-retry-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const previous = { job: 'old', stage: 'recording' };
  save(path.join(dir, 'job.json'), previous);
  await assert.rejects(
    main([
      'mobile',
      'run',
      '--app',
      'example.demo',
      '--platform',
      'ios',
      '--task',
      'tap Filter, see Done',
      '--out',
      dir,
    ]),
    /previous mobile job/,
  );
  assert.deepEqual(read(path.join(dir, 'job.json')), previous);
  assert.equal(fs.existsSync(path.join(dir, '.wv.lock')), false);
});
test('mobile import rejects timing, partial traces, cross-screen geometry and masked result', () => {
  const controls = movie.receipts[0];
  const req = mobileRequest(movie, scene, 30);
  assert.equal(req.checks[0].area.x, 40 / 1080);
  for (const bad of [
    { duration: 1 },
    { offset: -2 },
    { receipts: [] },
    { receipts: [{ ...controls, action: 2.8 }] },
    { receipts: [{ ...controls, target: { ...controls.target, x: 1410 } }] },
  ])
    assert.throws(() => mobileRequest({ ...movie, ...bad }, scene, 30));
  assert.throws(
    () => mobileRequest(movie, { ...scene, masks: [{ x: 0, y: 0, w: 1, h: 1 }] }, 30),
    /privacy mask/,
  );
});
test('phone capture keeps the full device aspect and shows touch feedback only during gestures', () => {
  const tl = mobileTimeline(movie, scene, 'android', false, images);
  assert.equal(tl.events.find((e) => e.type === 'result')?.t, 1.75);
  assert.equal(tl.steps[0].end, 2.6);
  const doc = buildEditTimeline({
    timeline: tl,
    storyboard: scene,
    storyboardPath: 'story.json',
    outDir: 'out',
    captureDir: 'out/capture',
  });
  Object.assign(doc.source, { captureId: tl.captureId });
  for (const aspect of ['9:16', '1:1', '16:9']) {
    const opts = { aspect, 'no-cards': true };
    const plan = compile(tl, doc, tpl, opts);
    assert.ok(Math.abs(plan.win.w / plan.win.h - 1080 / 2400) < 0.002);
    assert.equal(plan.template.frame.style, 'phone');
    assert.equal(tpl.frame.style, 'browser');
    assert.equal(plan.frames.length, 150);
    assert.equal(plan.wholeDevice, true);
    assert.ok(plan.frames.some((f) => f.camera.z > 1));
    for (const frame of plan.frames) {
      const box = phoneWindow(plan, frame.camera);
      assert.ok(box.x >= 11 && box.y >= 11 && box.x + box.w <= plan.width - 11);
      assert.ok(box.y + box.h <= plan.win.y + plan.win.h + 30.001);
    }
    assert.equal(compile(tl, { steps: [{ step: 0, zoom: 1.15 }] }, tpl, opts).wholeDevice, undefined);
    assert.equal(plan.frames.at(-1)?.file, '3.png');
    assert.equal(plan.frames[0].cursor, undefined);
    assert.equal(plan.frames.at(-1)?.cursor, undefined);
    const taps = plan.frames.filter((f) => f.cursor);
    assert.ok(taps.length >= 9 && taps.length <= 12);
    assert.ok(taps.some((f) => f.pulse != null));
    assert.equal(plan.sounds.filter((s) => s.kind === 'click').length, 1);
    assert.ok(plan.decisions.some((d) => d.subject === 'result'));
    const model = localModel(tl, doc, opts, plan)!;
    assert.equal(model.tl.mode, 'mobile');
    assert.equal(JSON.stringify(model).includes('text:Unread only'), false);
    assert.equal(JSON.stringify(model).includes('emulator-5588'), false);
  }
});
test('mobile trims only the first excess inspection delay and keeps click timing anchored', () => {
  const late = {
    ...movie,
    receipts: [{ ...movie.receipts[0], start: 0.8, action: 2.8, until: 3.05, end: 4.4 }],
  };
  const t = mobileTimeline(late, scene, 'android', false, images);
  const opts = { aspect: '9:16', 'no-cards': true };
  const edited = compile(t, {}, tpl, opts);
  const full = compile(t, {}, tpl, { ...opts, 'no-trim': true });
  assert.equal(edited.stats.trimmedSec, 1.5);
  assert.equal(edited.frames[edited.sounds[0].n].t, 2.8);
  assert.equal(full.frames[full.sounds[0].n].t, 2.8);
  assert.equal(edited.frames.length, full.frames.length - 45);
});
test('swipe indicators advance in the gesture direction without a synthetic click', () => {
  const swipe = story({
    steps: [{ action: 'swipe', target: 'id:list', direction: 'up', expect: 'text:More' }],
  });
  const tl = mobileTimeline(movie, swipe, 'ios', true, images);
  const plan = compile(tl, {}, tpl, { aspect: '9:16', 'no-cards': true });
  const points = plan.frames.flatMap((f) => (f.cursor ? [f.cursor] : []));
  assert.ok(points.length > 8 && points[0].y > points.at(-1)!.y);
  assert.equal(plan.sounds.length, 0);
});
test('mobile sources only resolve sealed paths for local re-edit', (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'wv-mobile-src-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const tl = mobileTimeline(movie, scene, 'ios', false, images);
  fs.mkdirSync(path.join(dir, 'safe'));
  for (const f of images.frames) fs.writeFileSync(path.join(dir, 'safe', f.file), 'example');
  save(path.join(dir, 'timeline.json'), tl);
  assert.equal(loadSource(dir).tl.captureId, tl.captureId);
  save(path.join(dir, 'timeline.json'), { ...tl, frames: [{ file: '../private/0.png' }] });
  assert.throws(() => loadSource(dir), /media reference/);
});

test('mobile plan cannot replace existing output, active jobs or reviewed evidence', async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'wv-plan-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const args = [
    'mobile',
    'plan',
    '--platform',
    'ios',
    '--task',
    'Tap Filter, see Unread only',
    '--out',
    dir,
  ];
  const file = path.join(dir, 'mobile-story.json');
  const lock = path.join(dir, '.wv.lock');
  save(lock, { id: 'active', pid: process.pid });
  await assert.rejects(main(args), /already in use/);
  assert.equal(fs.existsSync(file), false);
  fs.unlinkSync(lock);
  save(file, { title: 'Preserve' });
  await assert.rejects(main(args), /previous mobile job/);
  assert.deepEqual(read(file), { title: 'Preserve' });
  assert.deepEqual(fs.readdirSync(dir), ['mobile-story.json']);
  assert.throws(() => parse(['mobile', 'doctor', '--physical=false']), /boolean/);
  assert.throws(() => parse(['mobile', 'run', '--device', 'a', '--device', 'b']), /once/);
  await assert.rejects(
    main([
      'mobile',
      'run',
      '--platform',
      'ios',
      '--app',
      'example.demo',
      '--task',
      'tap Filter, see Unread only',
      '--diff-hash',
      'wrong',
      '--out',
      path.join(dir, 'fresh'),
    ]),
    /Git change has moved/,
  );
});
test('abort and timeout wait for the owned process to close before returning', async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'wv-abort-'));
  t.after(() => fs.rmSync(dir, { force: true, recursive: true }));
  const marker = path.join(dir, 'state');
  const control = new AbortController();
  const script = `const fs=require('node:fs');const state=process.argv[1];
    process.on('SIGTERM',()=>setTimeout(()=>{fs.writeFileSync(state,'closed');process.exit(0)},160));
    fs.writeFileSync(state,'ready');setTimeout(()=>process.exit(2),5000)`;
  const pending = assert.rejects(
    execute(process.execPath, ['-e', script, marker], control.signal, 6000),
    /cancelled/,
  );
  const until = Date.now() + 5000;
  while (!fs.existsSync(marker) && Date.now() < until) await new Promise((r) => setTimeout(r, 15));
  assert.equal(fs.readFileSync(marker, 'utf8'), 'ready');
  control.abort();
  await pending;
  if (process.platform !== 'win32') assert.equal(fs.readFileSync(marker, 'utf8'), 'closed');
  await assert.rejects(
    execute(process.execPath, ['-e', 'setTimeout(()=>{},3000)'], undefined, 60),
    /timeout/,
  );
  await assert.rejects(execute('walkthrough-missing-command-313', []), /missing tool/);
});
