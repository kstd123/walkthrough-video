import assert from 'node:assert/strict';
import test from 'node:test';
import {
  checkWindow,
  matchNode,
  ownsRecording,
  readTree,
  recorderSize,
  screenClock,
  swipePoints,
} from '../packages/cli/src/mobile/android.ts';
import { androidDevices, chooseDevice } from '../packages/cli/src/mobile/devices.ts';

const app = 'dev.walkthrough.lumo';
const control = 'enabled="true" clickable="true" resource-id="dev.walkthrough.lumo:id/filter"';
const xml = (inside: string) => '<hierarchy rotation="0">' + inside + '</hierarchy>';
const node = (attrs: string, pkg = app, bounds = '[8,40][96,100]') =>
  '<node package="' + pkg + '" bounds="' + bounds + '" ' + attrs + '/>';

test('ADB wireless serial needs the exact real-device confirmation even with an emulator attached', () => {
  const id = '192.0.2.1:39001';
  const list = androidDevices(id + ' device transport_id:7\nemulator-5622 device\n');
  assert.equal(chooseDevice(list, { platform: 'android' }).id, 'emulator-5622');
  const opts = { platform: 'android', device: id };
  assert.throws(() => chooseDevice(list, { ...opts, 'confirm-device': '192.0.2.1' }), /Real device/);
  assert.equal(chooseDevice(list, { ...opts, 'confirm-device': id }).physical, true);
  assert.throws(
    () => chooseDevice(androidDevices(id + ' offline'), { ...opts, 'confirm-device': id }),
    /authorize/,
  );
});

test('UI Automator accepts exact Android IDs and XML labels only within the tested package', () => {
  const nodes = readTree(
    xml(
      node(control + ' text="Unread &amp; &#x4E2D;&#25991;"') +
        node(control, 'other.package') +
        node(control + ' visible-to-user="false"') +
        node(control, app, '[12,20][12,20]'),
    ),
    app,
  );
  const button = matchNode(nodes, 'id:filter', true);
  assert.deepEqual(button?.box, { x: 8, y: 40, w: 88, h: 60 });
  assert.equal(matchNode(nodes, 'id:' + app + ':id/filter'), button);
  assert.equal(matchNode(nodes, 'text:Unread & 中文'), button);
  assert.equal(matchNode(nodes, 'text:Unread'), undefined);
  assert.throws(() => matchNode([...nodes, ...nodes], 'id:filter'), /Ambiguous/);
  assert.throws(() => readTree('<hierarchy>' + node(control), app), /complete/);
  assert.throws(() => readTree(xml(node(control, 'other.package')), app), /accessible/);
});

test('Android input rejects secure, disabled, ambiguous and unsafe container labels', () => {
  assert.throws(() => readTree(xml(node(control + ' password="true"')), app), /Sensitive/);
  const tree = (s: string) => matchNode(readTree(xml(s), app), 'id:filter', true);
  assert.throws(() => tree(node(control.replace('enabled="true"', 'enabled="false"'))), /Disabled/);
  assert.throws(() => tree(node(control + ' content-desc="P&#97;y now"')), /Unsafe/);
  assert.throws(
    () => tree(node(control) + node('clickable="true" text="Delete"', app, '[0,0][120,180]')),
    /Unsafe/,
  );
  assert.throws(() => tree(node(control) + node('text="发布"', app, '[12,48][50,76]')), /Unsafe/);
});

test('loss of foreground or FLAG_SECURE aborts Android capture', () => {
  const dump =
    '  mCurrentFocus=Window{aba u0 ' +
    app +
    '/.MainActivity}\n  Window #2 Window{aba u0 ' +
    app +
    '/.MainActivity}:\n    mAttrs={\n      fl=FULLSCREEN HARDWARE_ACCELERATED\n}';
  assert.doesNotThrow(() => checkWindow(dump, app));
  assert.throws(() => checkWindow(dump.replace('FULLSCREEN', 'FULLSCREEN SECURE'), app), /protected/);
  assert.throws(() => checkWindow(dump.replace('FULLSCREEN', '#01802000'), app), /protected/);
  assert.throws(() => checkWindow(dump.replace('fl=', 'unknown='), app), /verify/);
  assert.throws(() => checkWindow(dump.replace('mAttrs=', 'mDisplayId=1 mAttrs='), app), /primary display/);
  assert.throws(() => checkWindow(dump.replace(app, 'android.permissioncontroller'), app), /lost focus/);
  assert.throws(() => checkWindow('mCurrentFocus=null', app), /lost focus/);
  assert.throws(() => checkWindow(dump + '\n' + dump, app), /lost focus/);
});

test('Android capture keeps device orientation and AVC dimensions without letterboxing', () => {
  assert.equal(recorderSize(1080, 2400), '1080x2400');
  assert.equal(recorderSize(3200, 1440), '3200x1440');
  assert.equal(recorderSize(1081, 2399), '1080x2398');
  assert.throws(() => recorderSize(0, 2400));
  assert.throws(() => recorderSize(1080, Infinity));
  assert.throws(() => recorderSize(9999, 9999));
});

test('swipe direction and positions remain inside the Android target', () => {
  const bounds = { x: 100, y: 200, w: 100, h: 200 };
  assert.deepEqual(swipePoints(bounds, 'left'), [180, 300, 120, 300]);
  assert.deepEqual(swipePoints(bounds, 'right'), [120, 300, 180, 300]);
  assert.deepEqual(swipePoints(bounds, 'up'), [150, 360, 150, 240]);
  assert.deepEqual(swipePoints(bounds, 'down'), [150, 240, 150, 360]);
});

test('only the exact owned screenrecord executable and output path may receive a stop signal', () => {
  const name = '/data/local/tmp/wv_a3.mp4';
  const args = ['/system/bin/screenrecord', '--time-limit', '115', name, ''].join('\x00');
  assert.ok(ownsRecording(args, name));
  assert.ok(!ownsRecording(args.replace('screenrecord', 'other-screenrecord'), name));
  assert.ok(!ownsRecording(args.replace('wv_a3', 'wv_a4'), name));
  assert.ok(!ownsRecording(args + 'other.mp4', name));
});

test('Winscope metadata anchors the first video sample independently of idle tail duration', () => {
  const legacy = Buffer.alloc(36),
    v2 = Buffer.alloc(48);
  legacy.write('#VV1NSC0PET1ME!#');
  legacy.writeUInt32LE(2, 16);
  legacy.writeBigUInt64LE(12_080_000n, 20);
  legacy.writeBigUInt64LE(13_080_000n, 28);
  v2.write('#VV1NSC0PET1ME2#');
  v2.writeUInt32LE(2, 16);
  v2.writeUInt32LE(2, 28);
  v2.writeBigUInt64LE(12_080_000_000n, 32);
  v2.writeBigUInt64LE(13_080_000_000n, 40);
  assert.deepEqual(screenClock(legacy, 12, 18), { source: 'winscope-v1', first: 12.08, lastSampleSec: 1 });
  assert.deepEqual(screenClock(Buffer.concat([legacy, v2]), 12, 18), {
    source: 'winscope-v2',
    first: 12.08,
    lastSampleSec: 1,
  });
  for (const data of [Buffer.alloc(0), v2.subarray(0, 27), v2.subarray(0, 38)])
    assert.deepEqual(screenClock(data, 12, 18), {
      source: 'screenrecord-launch-estimate',
      first: 12,
      lastSampleSec: null,
    });
  assert.equal(screenClock(v2, 22, 28).source, 'screenrecord-launch-estimate');
});
