import path from 'node:path';
import fs from 'node:fs';
import sharp from 'sharp';
import { tool, round, type Options, type Timeline } from './common.ts';
import type { Plan } from './plan.ts';

export function quality(p: Plan, tl: Timeline) {
  const cuts = new Set(p.cuts);
  let pan = 0,
    zoom = 0,
    stops = 0,
    samples = 0,
    run = 0,
    longest = 0;
  const movements = new Map<number, typeof tl.events>();
  for (const e of tl.events)
    if (e.type === 'scroll-sample') {
      if (!movements.has(e.step)) movements.set(e.step, []);
      movements.get(e.step)!.push(e);
    }
  for (let i = 1; i < p.frames.length; i++) {
    const f = p.frames[i],
      a = p.frames[i - 1];
    if (f.card || a.card || cuts.has(i)) continue;
    zoom = Math.max(zoom, Math.abs(Math.log(a.camera.z / f.camera.z)) * p.fps);
    pan = Math.max(
      pan,
      (Math.hypot(a.camera.x - f.camera.x, a.camera.y - f.camera.y) * p.fps) / Math.hypot(p.vw, p.vh),
    );
    const points = movements.get(f.step);
    if (!points || f.step !== a.step) {
      run = 0;
      continue;
    }
    const prev = points.findLast((e) => e.t <= a.t),
      curr = points.findLast((e) => e.t <= f.t);
    if (!prev || !curr || (Math.abs(prev.y! - curr.y!) * tl.capture.height) / tl.viewport.height < 2) {
      run = 0;
      continue;
    }
    samples++;
    if (f.file === a.file) {
      stops++;
      longest = Math.max(longest, ++run);
    } else run = 0;
  }
  const warnings = [...p.warnings];
  if (samples && (stops / samples >= 0.05 || longest >= 3))
    warnings.push('Scroll cadence needs review');
  if (pan > 0.86 || zoom > 1.01) warnings.push('Camera velocity outside preferred limits');
  if (tl.mode === 'legacy' || !tl.privacy.enabled) warnings.push('Check privacy before sharing');
  return {
    status: warnings.length ? 'review' : 'checked',
    warnings,
    maxPan: round(pan),
    maxLogZoom: round(zoom),
    cuts: p.cuts,
    scroll: { samples, repeatedSource: stops, longest },
    ...p.stats,
  };
}

export async function extras(file: string, p: Plan, opts: Options) {
  const outputs: Options = {};
  if (opts.frames) {
    const dir = path.join(path.dirname(file), 'frames', path.basename(file, '.mp4'));
    fs.mkdirSync(dir, { recursive: true });
    const take = new Set<number>([
      0,
      ...p.decisions.flatMap((k) => [k.frame, k.end, Math.max(0, k.end - 1)]),
      p.frames.length - 1,
    ]);
    for (const n of take)
      if (n < p.frames.length)
        tool('ffmpeg', [
          '-v',
          'error',
          '-ss',
          String(n / p.fps),
          '-i',
          file,
          '-frames:v',
          '1',
          '-update',
          '1',
          '-y',
          path.join(dir, String(n).padStart(6, '0') + '.png'),
        ]);
    outputs.frames = dir;
  }
  if (opts.gif || opts.webp) {
    const target = file.slice(0, -4);
    const step = Math.max(1, Math.round(p.fps / 12));
    const w = p.width < p.height ? 300 : 440,
      h = Math.round((w * p.height) / p.width);
    const pix = Buffer.from(
      tool(
        'ffmpeg',
        [
          '-v',
          'error',
          '-i',
          file,
          '-vf',
          'scale=' + w + ':' + h,
          '-r',
          String(p.fps / step),
          '-c:v',
          'rawvideo',
          '-pix_fmt',
          'rgb24',
          '-f',
          'image2pipe',
          '-',
        ],
        { encoding: 'buffer', maxBuffer: 512 * 1024 * 1024 },
      ),
    );
    const frames = pix.length / (w * h * 3);
    if (!frames || !Number.isInteger(frames)) throw Error('Animation decoding incomplete');
    const sequence = () =>
      sharp(pix, { raw: { width: w, height: h * frames, channels: 3, pageHeight: h } });
    if (opts.gif) {
      outputs.gif = target + '.gif';
      await sequence()
        .gif({ delay: Math.round((1000 * step) / p.fps), loop: 0, effort: 3 })
        .toFile(outputs.gif);
    }
    if (opts.webp) {
      outputs.webp = target + '.webp';
      await sequence()
        .webp({ delay: Math.round((1000 * step) / p.fps), loop: 0, quality: 78 })
        .toFile(outputs.webp);
    }
  }
  return outputs;
}
