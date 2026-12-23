import { clamp, tool, type Timeline, type Options } from './common.ts';
import type { Plan } from './plan.ts';

// Inspect decoded video in small batches, keeping the full vertical resolution.
// Integer row matching in the center of a fixed camera gives an independent
// check on source IDs. Static pages, blank patches and pinned content can be
// inconclusive. Review those intervals instead of inventing motion.
export function measureMotion(file: string, p: Plan, tl: Timeline) {
  let moving = 0,
    stationary = 0,
    unknown = 0,
    longest = 0,
    run = 0;
  const cuts = new Set(p.cuts);
  const active = p.stats.segments.filter((s: Options) => tl.steps[s.step]?.action === 'scroll');
  if (!active.length) return;
  const w = Math.floor((p.win.w * 0.74) / 2) * 2,
    h = Math.floor((p.win.h * 0.7) / 2) * 2;
  const x = Math.floor((p.win.x + (p.win.w - w) / 2) / 2) * 2,
    y = Math.floor((p.win.y + (p.win.h - h) / 2) / 2) * 2;
  const cols = 96,
    bytes = h * cols;
  for (const s of active) {
    const points = tl.events.filter((e) => e.step === s.step && e.type === 'scroll-sample');
    if (points.length < 2) {
      unknown++;
      continue;
    }
    let prev: Buffer | undefined;
    run = 0;
    for (let n = s.first; n < s.after; n += 120) {
      const len = Math.min(s.after - n, 120);
      const data = Buffer.from(
        tool(
          'ffmpeg',
          [
            '-v',
            'error',
            '-ss',
            String(n / p.fps),
            '-i',
            file,
            '-frames:v',
            String(len),
            '-vf',
            'crop=' + [w, h, x, y].join(':') + ',scale=' + cols + ':' + h,
            '-pix_fmt',
            'gray',
            '-c:v',
            'rawvideo',
            '-f',
            'image2pipe',
            '-',
          ],
          { encoding: 'buffer' },
        ),
      );
      if (data.length !== bytes * len) throw Error('Decoded scroll frame count mismatch');
      for (let j = 0; j < len; j++) {
        const i = n + j,
          f = p.frames[i],
          prior = p.frames[i - 1];
        const a = prev,
          b = data.subarray(j * bytes, (j + 1) * bytes);
        prev = b;
        if (!a || cuts.has(i) || f.t > points.at(-1)!.t) continue;
        const from = points.findLast((e) => e.t <= prior.t),
          to = points.findLast((e) => e.t <= f.t);
        if (!from || !to) continue;
        const dy = to.y! - from.y!;
        if ((Math.abs(dy) * tl.capture.height) / tl.viewport.height < 2) continue;
        const expected = dy * Math.max(p.win.w / p.vw, p.win.h / p.vh) * f.camera.z;
        if (
          Math.abs(expected) > h * 0.2 ||
          f.camera.x !== prior.camera.x ||
          f.camera.y !== prior.camera.y ||
          f.camera.z !== prior.camera.z
        ) {
          unknown++;
          continue;
        }
        const radius = clamp(Math.ceil(Math.abs(expected) * 2.5), 5, Math.floor(h * 0.24));
        let best = Infinity,
          delta = 0,
          worst = 0;
        for (let k = 0; k <= radius; k++) {
          const shift = k * Math.sign(expected) * cols;
          let error = 0;
          for (let row = radius; row < h - radius; row += 3) {
            const off = row * cols;
            for (let col = 0; col < cols; col += 2)
              error += Math.abs(a[off + shift + col] - b[off + col]);
          }
          if (error < best) {
            best = error;
            delta = k;
          }
          worst = Math.max(error, worst);
        }
        if (worst - best < ((h - 2 * radius) * cols) / 20) {
          unknown++;
          run = 0;
          continue;
        }
        moving++;
        if (delta === 0) {
          stationary++;
          longest = Math.max(longest, ++run);
        } else run = 0;
      }
    }
  }
  return {
    samples: moving,
    stationary,
    longest,
    unknown,
    method: 'vertical displacement, 1 output px',
  };
}
