import { clamp } from './math.ts';
import type { Plan } from './plan.ts';
export type MotionInput = {
  first: number;
  after: number;
  scale: number;
  points: { t: number; y: number }[];
};

// Inspect actual decoded pixels. Keep full vertical resolution for single-pixel scrolls.
export function motionMeter(p: Plan, active: MotionInput[]) {
  if (!active.length) return;
  const cuts = new Set(p.cuts);
  const w = Math.floor(p.win.w * 0.37) * 2,
    h = Math.floor(p.win.h * 0.35) * 2,
    cols = 96;
  const x = Math.floor((p.win.x + (p.win.w - w) / 2) / 2) * 2,
    y = Math.floor((p.win.y + (p.win.h - h) / 2) / 2) * 2;
  const strip = document.createElement('canvas');
  strip.width = cols;
  strip.height = h;
  const ctx = strip.getContext('2d', { willReadFrequently: true })!;
  let samples = 0,
    stationary = 0,
    unknown = 0,
    longest = 0,
    run = 0,
    prev: Uint8Array | undefined;
  return {
    frame(canvas: HTMLCanvasElement, i: number) {
      const s = active.find((s) => i >= s.first && i < s.after);
      if (!s) return;
      if (s.first === i) {
        prev = undefined;
        run = 0;
      }
      if (s.points.length < 2) {
        if (i === s.first) unknown++;
        return;
      }
      ctx.drawImage(canvas, x, y, w, h, 0, 0, cols, h);
      const pixels = ctx.getImageData(0, 0, cols, h).data;
      const a = prev,
        b = new Uint8Array(cols * h);
      for (let j = 0; j < b.length; j++)
        b[j] = (54 * pixels[j * 4] + 183 * pixels[j * 4 + 1] + 19 * pixels[j * 4 + 2]) >> 8;
      prev = b;
      const f = p.frames[i],
        prior = p.frames[i - 1];
      if (!a || cuts.has(i) || f.t > s.points.at(-1)!.t) return;
      const from = s.points.findLast((e) => e.t <= prior.t),
        to = s.points.findLast((e) => e.t <= f.t);
      if (!from || !to) return;
      const dy = to.y - from.y;
      if (Math.abs(dy) * s.scale < 2) return;
      const expected = dy * Math.max(p.win.w / p.vw, p.win.h / p.vh) * f.camera.z;
      if (
        Math.abs(expected) > h * 0.2 ||
        f.camera.x !== prior.camera.x ||
        f.camera.y !== prior.camera.y ||
        f.camera.z !== prior.camera.z
      ) {
        unknown++;
        run = 0;
        return;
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
          for (let col = 0; col < cols; col += 2) error += Math.abs(a[off + shift + col] - b[off + col]);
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
        return;
      }
      samples++;
      if (delta === 0) {
        stationary++;
        longest = Math.max(longest, ++run);
      } else run = 0;
    },
    result() {
      return { samples, stationary, longest, unknown, method: 'vertical displacement, 1 output px' };
    },
  };
}
