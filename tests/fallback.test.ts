import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { eligibleForMP4, systemFFmpeg, transcodeArgs, tryMP4 } from '../packages/cli/src/fallback.ts';

test('only automatically chosen WebM is eligible for compatibility conversion', () => {
  assert.ok(eligibleForMP4({}, 'webm'));
  assert.ok(eligibleForMP4({ format: 'auto', codec: 'AUTO' }, 'webm'));
  assert.ok(!eligibleForMP4({}, 'mp4'));
  for (const codec of ['vp9', 'av1', 'h264', 'hevc']) assert.ok(!eligibleForMP4({ codec }, 'webm'));
  for (const format of ['webm', 'mp4']) assert.ok(!eligibleForMP4({ format }, 'webm'));
  assert.ok(!eligibleForMP4({ hardware: 'required' }, 'webm'));
});

test('arguments use only sealed files, exact timestamps, and the original track count', () => {
  for (const fps of [30, 60]) {
    const video = transcodeArgs(fps, 24_000_000, false);
    assert.equal(video[video.indexOf('-i') + 1], 'partial');
    assert.equal(video[video.indexOf('-protocol_whitelist') + 1], 'file');
    assert.equal(video[video.indexOf('-vf') + 1], 'settb=1/' + fps + ',setpts=N');
    assert.equal(video.at(-1), 'candidate.mp4');
    assert.ok(video.includes('-an') && !video.includes('aac'));
    const sound = transcodeArgs(fps, 24_000_000, true);
    assert.ok(sound.includes('aac') && sound.includes('0:a:0') && !sound.includes('-an'));
  }
  assert.throws(() => transcodeArgs(29, 24_000_000, false));
  assert.throws(() => transcodeArgs(60, Infinity, true));
});

test('do not discover tools via cwd, relative paths or untrusted absolute directories', () => {
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'wv-test-tool-'));
  try {
    const binary = path.join(temp, process.platform === 'win32' ? 'ffmpeg.exe' : 'ffmpeg');
    fs.writeFileSync(binary, 'placeholder', { mode: 0o755 });
    assert.equal(systemFFmpeg(['', '.', process.cwd(), temp, '../bin'].join(path.delimiter)), undefined);
    if (process.platform !== 'win32' && systemFFmpeg()) {
      fs.unlinkSync(binary);
      fs.symlinkSync(systemFFmpeg()!, binary);
      assert.equal(systemFFmpeg(temp), undefined);
    }
  } finally {
    fs.rmSync(temp, { recursive: true, force: true });
  }
});

test('skip explicitly disabled and unavailable tools without touching the source', async () => {
  const prior = process.env.WV_NO_TRANSCODE,
    oldPath = process.env.PATH;
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'wv-test-sealed-'));
  const file = path.join(dir, 'partial');
  const source = { format: 'webm', codec: 'vp9', frames: 30, bitrate: 24_000_000, output: {} };
  let calls = 0;
  const check = async () => {
    calls++;
    throw Error('Unexpected verification');
  };
  try {
    fs.writeFileSync(file, 'invalid signed-off test fixture');
    process.env.WV_NO_TRANSCODE = '1';
    const disabled = await tryMP4(dir, {}, source, 30, check);
    assert.equal(disabled?.report.status, 'skipped');
    assert.match(disabled!.report.reason, /WV_NO_TRANSCODE/);
    assert.equal(await tryMP4(dir, { format: 'webm' }, source, 30, check), undefined);
    delete process.env.WV_NO_TRANSCODE;
    process.env.PATH = dir;
    const missing = await tryMP4(dir, {}, source, 30, check);
    assert.equal(missing?.report.status, 'skipped');
    assert.match(missing!.report.reason, /PATH/);
    assert.equal(calls, 0);
    assert.equal(fs.readFileSync(file, 'utf8'), 'invalid signed-off test fixture');
  } finally {
    if (oldPath === undefined) delete process.env.PATH;
    else process.env.PATH = oldPath;
    if (prior === undefined) delete process.env.WV_NO_TRANSCODE;
    else process.env.WV_NO_TRANSCODE = prior;
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
