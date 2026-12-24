import assert from 'node:assert/strict';
import test from 'node:test';
import { pts, rate, readMix, selectDelivery, sizeBudget } from '../packages/cli/src/codec-policy.ts';

const caps = { h264: true, hevc: true, av1: true, vp9: true, opus: true, aac: true };
const sound = { audio: true, logo: false };

test('an unavailable AAC encoder switches the whole delivery pair, never drops sound', () => {
  assert.deepEqual(selectDelivery(sound, caps), { codec: 'h264', format: 'mp4', audioCodec: 'aac' });
  const noAac = { ...caps, aac: false };
  assert.deepEqual(selectDelivery(sound, noAac), { codec: 'vp9', format: 'webm', audioCodec: 'opus' });
  assert.equal(selectDelivery({ ...sound, audio: false }, noAac).format, 'mp4');
  assert.equal(selectDelivery(sound, { ...noAac, vp9: false }).codec, 'av1');
  assert.throws(() => selectDelivery(sound, { ...noAac, opus: false }), /No supported/);
});

test('explicit codecs and containers are never silently substituted', () => {
  assert.equal(selectDelivery({ ...sound, codec: 'h265' }, caps).codec, 'hevc');
  assert.equal(selectDelivery({ ...sound, codec: 'vp9' }, caps).format, 'webm');
  assert.equal(selectDelivery({ ...sound, codec: 'av1' }, caps).format, 'webm');
  assert.equal(selectDelivery({ ...sound, codec: 'av1', format: 'mp4' }, caps).audioCodec, 'aac');
  assert.throws(() => selectDelivery({ ...sound, codec: 'h264' }, { ...caps, h264: false }), /No supported/);
  assert.throws(() => selectDelivery({ ...sound, codec: 'hevc', format: 'webm' }, caps), /No supported/);
  assert.throws(() => selectDelivery({ ...sound, codec: 'other' }, caps), /Unknown/);
  assert.throws(() => selectDelivery({ ...sound, format: 'other' }, caps), /Expected/);
});

test('rounded frame boundaries retain the exact presentation clock over an hour', () => {
  for (const fps of [30, 60]) {
    const n = fps * 3600;
    let elapsed = 0;
    for (let i = 0; i < n; i++) elapsed += Math.round((pts(i + 1, fps) - pts(i, fps)) * 1e6);
    assert.equal(elapsed, 3600e6);
  }
});

test('invalid PCM header, rate and duration fail before a movie is written', () => {
  assert.throws(() => readMix(new ArrayBuffer(0), 0), /48 kHz/);
  const header = Buffer.alloc(48);
  header.write('RIFF');
  header.write('WAVEfmt ', 8);
  header.writeUInt32LE(16, 16);
  header.writeUInt16LE(1, 20);
  header.writeUInt16LE(1, 22);
  header.writeUInt32LE(48000, 24);
  header.writeUInt16LE(16, 34);
  header.write('data', 36);
  header.writeUInt32LE(4, 40);
  assert.equal(readMix(header.buffer, 2).length, 2);
  assert.throws(() => readMix(header.buffer, 96000), /48 kHz/);
  header.writeUInt32LE(44100, 24);
  assert.throws(() => readMix(header.buffer, 2), /48 kHz/);
});

test('legacy animation size syntax and bitrate units retain their different bases', () => {
  assert.equal(sizeBudget('1.5MB'), 1_500_000);
  assert.equal(sizeBudget('1.5M'), 1_572_864);
  assert.equal(sizeBudget('800 kb'), 800_000);
  assert.equal(sizeBudget('4096'), 4096);
  assert.equal(rate('5.5M', 1), 5_500_000);
  assert.equal(rate('1000k', 1), 1_000_000);
  assert.equal(rate(undefined, 3840 * 2160), 65_000_000);
  for (const invalid of ['-8', '0', 'wat', '1.2.3', 'NaN']) {
    assert.throws(() => sizeBudget(invalid), /max-size/);
    assert.throws(() => rate(invalid, 1024), /bitrate/);
  }
});
