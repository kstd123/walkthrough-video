import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { root, type Options } from '../packages/cli/src/common.ts';
import { mixEffects } from '../packages/cli/src/sfx.ts';
import type { Plan } from '../packages/cli/src/plan.ts';

const rate = 44100;
function render(sounds: Plan['sounds'], opts: Options = { sfx: true }, hz = rate) {
  const track = new Float32Array(hz);
  mixEffects(track, hz, { sounds, fps: 60 }, opts);
  return track;
}

// Read the original 44.1 kHz PCM values directly, independently of the resampler.
function reference(track: Float32Array, name: string, start: number, gain: number) {
  const data = fs.readFileSync(path.join(root, 'assets/sfx', name + '.wav'));
  assert.equal(data.readUInt32LE(24), rate);
  const pcm = new Int16Array(data.buffer, data.byteOffset + 44, (data.length - 44) / 2);
  const peak = Math.max(...pcm.map(Math.abs));
  for (let i = 0; i < pcm.length; i++) track[i + start] += (pcm[i] * gain) / peak;
}
function match(a: Float32Array, b: Float32Array) {
  let error = 0;
  for (let i = 0; i < a.length; i++) error = Math.max(error, Math.abs(a[i] - b[i]));
  assert.ok(error < 1 / 32768, 'Expected the original waveform, peak error ' + error);
}

test('V1 mouse press and release are sampled once, with or without music', () => {
  const clicks: Plan['sounds'] = [{ kind: 'click', n: 15 }];
  for (const music of [false, true]) {
    const expected = new Float32Array(rate);
    reference(expected, 'mouse-00', rate / 4, music ? 0.46 : 0.42);
    match(render(clicks, { music, sfx: true }), expected);
    if (music) match(render(clicks, { music }), expected);
  }
});

test('V1 Topre choice, timing, overlapping tails and gain match polish.sfx_track', () => {
  const expected = new Float32Array(rate);
  // First 480 ms from the original Python mixer, using its default seed.
  for (const [key, at, gain] of [
    [1, 0, 0.3521798029],
    [1, 3389, 0.3913853228],
    [4, 6899, 0.3546260311],
    [1, 11264, 0.3595411543],
    [7, 15360, 0.3604432701],
    [1, 20137, 0.3458890323],
  ]) {
    reference(expected, 'key-0' + key, at, gain);
  }
  const typing: Plan['sounds'] = [{ kind: 'typing', n: 0, duration: 0.48 }];
  match(render(typing), expected);
  match(
    render(typing, { polish: true, 'sfx-gain': 0.5 }),
    expected.map((x) => x * 0.5),
  );
  const short = new Float32Array(rate);
  reference(short, 'key-01', 0, 0.3521798029);
  match(render([{ kind: 'typing', n: 0, duration: 0.03 }]), short);
});

test('preview and export at 48 kHz repeat deterministically and respect mute', () => {
  const events: Plan['sounds'] = [
    { kind: 'click', n: 0 },
    { kind: 'typing', n: 12, duration: 0.38 },
  ];
  const first = render(events, { sfx: true }, 48000);
  assert.ok(first.some((v) => v !== 0) && first.every(Number.isFinite));
  assert.deepEqual(first, render(events, { sfx: true }, 48000));
  for (const opts of [
    { sfx: true, 'sfx-gain': 0 },
    { sfx: true, music: true, polish: true, 'no-sfx': true },
    {},
  ])
    assert.ok(render(events, opts, 48000).every((v) => v === 0));
});
