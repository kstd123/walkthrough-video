import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { iosArguments, iosFootage, prepareIosRunner } from '../packages/cli/src/mobile/ios.ts';
import type { Session } from '../packages/cli/src/mobile/devices.ts';

function session(physical: boolean): Session {
  return {
    app: 'org.example.Lumo',
    work: path.join(os.tmpdir(), 'Lumo case'),
    device: {
      platform: 'ios',
      physical,
      state: physical ? 'connected' : 'Booted',
      id: physical ? '00000000-0000000000000001' : '00000000-0000-4000-8000-000000000001',
    },
    story: {
      title: 'Filter',
      steps: [{ action: 'tap', target: 'id:filter', expect: 'text:Unread only' }],
      masks: [],
    },
    signal: new AbortController().signal,
  };
}
test('iOS UI test uses the selected simulator in a single test execution without provisioning', () => {
  const sim = session(false);
  const args = iosArguments(sim, sim.work);
  assert.equal(args[args.indexOf('-destination') + 1], 'platform=iOS Simulator,id=' + sim.device.id);
  assert.equal(args[args.indexOf('-parallel-testing-enabled') + 1], 'NO');
  assert.ok(!args.some((a) => a.includes('DEVELOPMENT_TEAM') || /retry|repetit|Provisioning/.test(a)));
  assert.throws(() => iosArguments({ ...sim, device: { ...sim.device, id: 'id,platform=iOS' } }, sim.work));
  assert.throws(
    () => iosArguments({ ...sim, app: 'org.walkthroughvideo.RecordingTests.xctrunner' }, sim.work),
    /distinct/,
  );
});
test('iOS passes only the required controls via a private test scheme, never installed resources', (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'wv-ios-template-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const sim = session(false);
  const step = sim.story.steps[0];
  step.expect = 'text:新 & "Reviewed" <$(USER)>';
  step.caption = 'Shown in the editor only';
  const runner = path.join(root, 'runner');
  prepareIosRunner(runner, sim);
  const project = path.join(runner, 'Walkthrough.xcodeproj');
  assert.equal(fs.existsSync(path.join(runner, 'plan.json')), false);
  assert.doesNotMatch(fs.readFileSync(path.join(project, 'project.pbxproj'), 'utf8'), /plan\.json/);
  const xml = fs.readFileSync(path.join(project, 'xcshareddata/xcschemes/Walkthrough.xcscheme'), 'utf8');
  assert.doesNotMatch(xml, /__WALKTHROUGH_PLAN__|Reviewed|\$\(USER\)/);
  const encoded = xml.match(/key="WV_UI_PLAN" value="([A-Za-z0-9+/=]+)"/)?.[1];
  assert.ok(encoded);
  const plan = JSON.parse(Buffer.from(encoded, 'base64').toString());
  assert.equal(plan.app, sim.app);
  assert.equal(plan.steps[0].expect, step.expect);
  assert.equal(plan.steps[0].caption, undefined);
});
test('physical iOS runner uses existing signing settings and can never replace the selected app', () => {
  const real = session(true);
  assert.throws(() => iosArguments(real, real.work), /signing team/);
  real.runner = 'org.example.Walkthrough.xctrunner';
  real.team = 'WALK123456';
  const args = iosArguments(real, real.work);
  assert.equal(args[args.indexOf('-destination') + 1], 'platform=iOS,id=' + real.device.id);
  assert.ok(args.includes('PRODUCT_BUNDLE_IDENTIFIER=org.example.Walkthrough'));
  assert.ok(args.includes('DEVELOPMENT_TEAM=WALK123456'));
  assert.ok(!args.some((arg) => arg.startsWith('-allowProvisioning')));
  assert.throws(() => iosArguments({ ...real, runner: real.app + '.xctrunner' }, real.work), /distinct/);
  assert.throws(() => iosArguments({ ...real, runner: 'org.$(USER).foo' }, real.work));
});
test('iOS accepts only one verified attachment set and derives the crop from the recorded clock', (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'wv-ios-export-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const sim = session(false);
  const names = [
    ['Screen Recording.mp4', 'movie.mp4', 36],
    ['wv-anchor_0_x.png', 'frame.png', 37.08],
    ['wv-trace_0_x.json', 'receipts.json', 40.01],
  ] as const;
  const attachments = names.map(([suggestedHumanReadableName, exportedFileName, timestamp]) => ({
    deviceId: sim.device.id,
    isAssociatedWithFailure: false,
    suggestedHumanReadableName,
    exportedFileName,
    timestamp,
  }));
  const manifest = (data: object[]) =>
    fs.writeFileSync(
      path.join(root, 'manifest.json'),
      JSON.stringify([{ testIdentifier: 'Walkthrough/testCapture()', attachments: data }]),
    );
  const trace = {
    startedAt: 37,
    duration: 3,
    width: 393,
    height: 852,
    receipts: [{ start: 0.3, action: 0.7, until: 1, end: 1.5 }],
  };
  fs.writeFileSync(path.join(root, 'movie.mp4'), 'movie');
  fs.writeFileSync(path.join(root, 'frame.png'), 'png');
  fs.writeFileSync(path.join(root, 'receipts.json'), JSON.stringify(trace));
  manifest(attachments);
  const footage = iosFootage(root, sim.device.id, 1);
  assert.equal(footage.offset, 1);
  assert.equal(footage.duration, 3);
  assert.equal(footage.file, path.join(root, 'movie.mp4'));
  assert.equal(footage.initial, path.join(root, 'frame.png'));
  assert.throws(() => iosFootage(root, sim.device.id, 2), /receipts/);
  assert.throws(() => iosFootage(root, 'OTHER', 1), /mismatched/);
  for (const broken of [
    attachments.slice(1),
    [...attachments, attachments[0]],
    [{ ...attachments[0], timestamp: 38 }, ...attachments.slice(1)],
    [{ ...attachments[0], exportedFileName: '../movie.mp4' }, ...attachments.slice(1)],
    [attachments[0], { ...attachments[1], isAssociatedWithFailure: true }, attachments[2]],
    [attachments[0], { ...attachments[1], timestamp: 39 }, attachments[2]],
    [attachments[0], attachments[1], { ...attachments[2], timestamp: 42 }],
  ]) {
    manifest(broken);
    assert.throws(() => iosFootage(root, sim.device.id, 1));
  }
});
