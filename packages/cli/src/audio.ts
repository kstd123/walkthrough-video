import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { speakToWave, pcmData } from './speech.ts';
import type { Plan } from './plan.ts';
import { mixEffects } from './sfx.ts';
import { clamp, finite, type Options } from './common.ts';

const cues = (p: Plan) =>
  p.frames.flatMap((f, n) => {
    if (!f.caption || p.frames[n - 1]?.caption === f.caption) return [];
    let end = n + 1;
    while (p.frames[end]?.caption === f.caption) end++;
    return [{ n, text: f.caption, step: f.step, end }];
  });

function speech(opts: Options, text: string): Buffer {
  const cache: Map<string, Buffer> = (opts.speechCache ??= new Map());
  if (cache.has(text)) return cache.get(text)!;
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'wv-voice-'));
  const file = path.join(temp, 'speech.wav');
  try {
    if (opts['neural-url']) throw Error('Missing neural speech cue.');
    const result = speakToWave(text, file, opts['voice-name'], opts.speechLocale);
    if (result.status !== 0 || !fs.existsSync(file))
      throw Error('Local voice unavailable. Check --voice-name or use captions only.');
    const pcm = pcmData(fs.readFileSync(file));
    cache.set(text, pcm);
    return pcm;
  } finally {
    fs.rmSync(temp, { recursive: true, force: true });
  }
}

// Measure real speech before scheduling the final camera and captions. No changes
// to the sealed source or to the user's editable holds.
export function prepareSpeech(p: Plan, doc: Options, opts: Options) {
  const lines = cues(p);
  if (!lines.length) throw Error('No captions to narrate');
  opts.speechDuration = new Map<string, number>();
  for (const line of lines) {
    const duration = speech(opts, line.text).length / 96000 + 0.12;
    opts.speechDuration.set(line.text, duration);
    const missing = Math.ceil(duration * p.fps) - (line.end - line.n);
    if (missing <= 0) continue;
    const step = doc.steps.find((s: Options) => s.step === line.step);
    if (!step) throw Error('Voice needs a matching editable step');
    step.holdMs = Number(step.holdMs || 0) + Math.ceil(((missing + 1) * 1000) / p.fps);
  }
}

// Mix on the presentation clock. Build one track for both Player and final export.
export function mix(p: Plan, opts: Options, file: string) {
  fs.writeFileSync(file, mixBytes(p, opts));
}

export function mixBytes(p: Plan, opts: Options) {
  const rate = 48000,
    count = Math.ceil((p.frames.length / p.fps) * rate);
  const wav = Buffer.alloc(44 + 2 * count),
    a = new Float32Array(count);
  if (opts.music) throw Error('Use --audio-file with a licensed 48 kHz mono PCM WAV.');
  if (opts['audio-file']) {
    const source = fs.readFileSync(opts['audio-file']);
    const pcm = pcmData(source);
    for (let i = 0; i < Math.min(count, pcm.length / 2); i++) a[i] = pcm.readInt16LE(i * 2) / 32768;
  }
  mixEffects(a, rate, p, opts);
  if (opts.voice) {
    for (const line of cues(p)) {
      const pcm = speech(opts, line.text);
      const off = Math.round((rate * line.n) / p.fps);
      if (off + pcm.length / 2 > Math.round((rate * line.end) / p.fps))
        throw Error('Narration does not fit step ' + (line.step + 1));
      for (let j = 0; j < pcm.length / 2; j++) {
        const at = off + j;
        a[at] = a[at] * 0.42 + (pcm.readInt16LE(j * 2) / 32768) * 0.92;
      }
    }
  }
  wav.write('RIFF');
  wav.writeUInt32LE(36 + count * 2, 4);
  wav.write('WAVEfmt ', 8);
  wav.writeUInt32LE(16, 16);
  wav.writeUInt16LE(1, 20);
  wav.writeUInt16LE(1, 22);
  wav.writeUInt32LE(rate, 24);
  wav.writeUInt32LE(rate * 2, 28);
  wav.writeUInt16LE(2, 32);
  wav.writeUInt16LE(16, 34);
  wav.write('data', 36);
  wav.writeUInt32LE(count * 2, 40);
  for (let i = 0; i < count; i++)
    wav.writeInt16LE(Math.round(30000 * clamp(a[i], -1, 1) * Math.min(1, (count - i) / 14000)), 44 + i * 2);
  return wav;
}
