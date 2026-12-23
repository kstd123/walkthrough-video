import fs from 'node:fs';
import path from 'node:path';
import { finite, root, type Options } from './common.ts';
import type { Plan } from './plan.ts';

const bank = new Map<string, Float32Array>();

// Same endpoint-aligned interpolation and peak normalization as scripts/polish.py.
// The ten bundled recordings are mono PCM16. Missing assets must be visible at setup/render time.
function sample(name: string, rate: number) {
  const key = name + '@' + rate;
  const cached = bank.get(key);
  if (cached) return cached;
  const file = path.join(root, 'assets', 'sfx', name + '.wav');
  const wav = fs.readFileSync(file);
  const tag = (i: number) => wav.toString('ascii', i, i + 4);
  let hz = 0,
    pcm: Buffer | undefined;
  if (tag(0) === 'RIFF' && tag(8) === 'WAVE') {
    for (let i = 12; i + 8 <= wav.length; ) {
      const length = wav.readUInt32LE(i + 4),
        start = i + 8;
      if (start + length > wav.length) break;
      if (
        tag(i) === 'fmt ' &&
        length >= 16 &&
        wav.readUInt16LE(start) === 1 &&
        wav.readUInt16LE(start + 2) === 1 &&
        wav.readUInt16LE(start + 14) === 16
      )
        hz = wav.readUInt32LE(start + 4);
      if (tag(i) === 'data') pcm = wav.subarray(start, start + length);
      i = start + length + (length % 2);
    }
  }
  if (!pcm || pcm.length < 4 || pcm.length % 2 || hz < 8000 || hz > 192000)
    throw Error('Invalid sound recording: ' + file);
  const count = pcm.length / 2;
  const out = new Float32Array(Math.round((count * rate) / hz));
  let peak = 0;
  for (let i = 0; i < out.length; i++) {
    const at = (i * (count - 1)) / (out.length - 1);
    const j = Math.min(Math.floor(at), count - 2);
    const a = pcm.readInt16LE(2 * j),
      b = pcm.readInt16LE(2 * j + 2);
    out[i] = a + (b - a) * (at - j);
    peak = Math.max(peak, Math.abs(out[i]));
  }
  if (!peak) throw Error('Silent sound recording: ' + file);
  for (let i = 0; i < out.length; i++) out[i] /= peak;
  bank.set(key, out);
  return out;
}

// Reproduce V1's numpy.random.default_rng(11) sequence without a Python runtime.
// Initial state and increment from np.random.default_rng(11).bit_generator.state.
function typingSequence() {
  let state = 142231634183583599241308901332361415022n;
  let spare: number | undefined;
  function next() {
    state = BigInt.asUintN(
      128,
      state * 47026247687942121848144207491837523525n + 7937318808080196428804369945471644491n,
    );
    const x = BigInt.asUintN(64, state ^ (state >> 64n)),
      r = state >> 122n;
    return BigInt.asUintN(64, (x >> r) | (x << (64n - r)));
  }
  const unit = () => Number(next() >> 11n) / 2 ** 53;
  function uint32() {
    if (spare !== undefined) {
      const v = spare;
      spare = undefined;
      return v;
    }
    const bits = next();
    spare = Number(bits >> 32n);
    return Number(bits & 0xffffffffn);
  }
  return () => {
    // NumPy draws a bounded uint32 for the key, then three floats.
    let product;
    do {
      product = uint32() * 9;
    } while (product % 2 ** 32 < 2 ** 32 % 9);
    const key = Math.floor(product / 2 ** 32);
    unit(); // V1's first amplitude draw cancels out during peak normalization.
    return { key, gain: 0.28 + 0.12 * unit(), interval: 0.075 + 0.065 * unit() };
  };
}

export function mixEffects(
  track: Float32Array,
  rate: number,
  plan: Pick<Plan, 'sounds' | 'fps'>,
  opts: Options,
) {
  const effects = opts.sfx || opts.polish;
  if (opts['no-sfx'] || !(effects || opts.music)) return;
  const gain = finite(opts['sfx-gain'] ?? 1, 0, 2);
  if (!gain) return;
  const nextKey = typingSequence();
  function add(name: string, at: number, level: number) {
    const data = sample(name, rate),
      start = Math.floor(at * rate);
    for (let i = 0; i < data.length && start + i < track.length; i++)
      track[start + i] += data[i] * gain * level;
  }
  for (const cue of plan.sounds) {
    const at = cue.n / plan.fps;
    if (cue.kind === 'click') {
      // V1 includes clicks on the music bed. Mix only once when both switches are set.
      add('mouse-00', at, opts.music ? 0.46 : 0.42);
    } else if (effects) {
      const end = Math.min(at + cue.duration, track.length / rate);
      for (let time = at; time < end; ) {
        const stroke = nextKey();
        add('key-0' + stroke.key, time, stroke.gain);
        time += stroke.interval;
      }
    }
  }
}
