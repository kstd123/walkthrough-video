import { clamp } from './math.ts';
import type { Frame, Plan } from './plan.ts';
import { transform } from './visual.ts';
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

export function cameraSamples(p: Plan) {
  const moving = new Set<number>(), cuts = new Set(p.cuts);
  if (p.studio || p.wholeDevice || p.fps !== 60 || !p.win?.w || !p.win?.h) return moving;
  const w = p.win.w, h = p.win.h;
  const scale = Math.max(w / p.vw, h / p.vh);
  for (const [first, after] of p.multicamMotion ?? []) {
    for (let n = Math.max(1, first); n < Math.min(after, p.frames.length); n++)
      if (p.frames[n].t > p.frames[n - 1].t && !cuts.has(n)) moving.add(n);
  }
  for (let n = 1; n < p.frames.length; n++) {
    const a = p.frames[n - 1], b = p.frames[n];
    if (a.card || b.card || cuts.has(n)) continue;
    const shift = Math.hypot(a.camera.x - b.camera.x, a.camera.y - b.camera.y) * scale * b.camera.z;
    const zoom = Math.abs(Math.log(b.camera.z / a.camera.z)) * Math.min(w, h) * 0.32;
    if (Math.max(shift, zoom) >= 2) moving.add(n);
  }
  return moving;
}

// Compare decoded application pixels during actual pans and zooms. Never count
// a held frame, a hard cut, the moving backdrop or the caption strip as evidence
// of a smooth camera. This measures visible change, not device capture rate.
export function cameraMeter(p: Plan) {
  const moving = cameraSamples(p);
  if (!moving.size) return;
  const { w, h } = p.win;
  const cols = 220, rows = 144;
  const x = w * 0.03, y = h * 0.04, width = w * 0.94, height = h * 0.9;
  const mask = new Uint8Array(cols * rows);
  // Both positions matter. A moving pointer uncovers its old location and
  // paints another, even if the product itself has frozen. Project the hotspot
  // exactly as application() does, including the scale of its output canvas.
  function excludePointer(frame: Frame) {
    if (!frame.cursor) return;
    const touch = p.template?.frame?.style === 'phone';
    if (!touch && frame.cursorOpacity === 0 && frame.pulse == null) return;
    const k = transform(p, frame), u = Math.min(p.width, p.height) / 1080;
    const cx = k.x + frame.cursor.x * k.scale - x;
    const cy = k.y + frame.cursor.y * k.scale - y;
    const pulse = frame.pulse == null ? 0 : 15 + 32 * frame.pulse + 2;
    // Arrow (24 × 34) or fingertip, plus stroke, shadow and one sample
    // of resampling margin. Preserve pixels outside the two footprints.
    const radius = Math.max(touch ? 18 : 0, pulse) + 8;
    const left = Math.max(0, Math.floor((cx - radius * u) * cols / width) - 1);
    const right = Math.min(cols, Math.ceil((cx + Math.max(radius, 32) * u) * cols / width) + 1);
    const top = Math.max(0, Math.floor((cy - radius * u) * rows / height) - 1);
    const bottom = Math.min(rows, Math.ceil((cy + Math.max(radius, 42) * u) * rows / height) + 1);
    if (left >= right) return;
    for (let row = top; row < bottom; row++) mask.fill(1, row * cols + left, row * cols + right);
  }
  const strip = document.createElement('canvas');
  strip.width = cols;
  strip.height = rows;
  const ctx = strip.getContext('2d', { willReadFrequently: true })!;
  let previous: Uint8ClampedArray | undefined;
  let prior = -1, samples = 0, stationary = 0, longest = 0, run = 0, unknown = 0;
  const needsFrame = (n: number) => moving.has(n) || moving.has(n + 1);
  return {
    needsFrame,
    frame(canvas: HTMLCanvasElement, n: number) {
      if (!needsFrame(n)) return;
      ctx.drawImage(canvas, p.win.x + x, p.win.y + y, width, height, 0, 0, cols, rows);
      const pixels = ctx.getImageData(0, 0, cols, rows).data;
      if (!moving.has(n)) run = 0;
      else {
        if (!previous || prior !== n - 1) throw Error('Missing preceding camera sample');
        mask.fill(0);
        excludePointer(p.frames[prior]);
        excludePointer(p.frames[n]);
        let changed = 0, low = 255, high = 0;
        for (let j = 0; j < pixels.length; j += 4) {
          if (mask[j >> 2]) continue;
          const luma = (54 * pixels[j] + 183 * pixels[j + 1] + 19 * pixels[j + 2]) >> 8;
          const old = (54 * previous[j] + 183 * previous[j + 1] + 19 * previous[j + 2]) >> 8;
          low = Math.min(low, luma);
          high = Math.max(high, luma);
          if (Math.abs(luma - old) >= 6) changed++;
        }
        samples++;
        if (high - low < 18) { unknown++; run = 0; }
        else if (changed < 10) { stationary++; longest = Math.max(longest, ++run); }
        else run = 0;
      }
      prior = n;
      previous = pixels;
    },
    result() {
      if (samples !== moving.size) throw Error('Incomplete camera inspection');
      return { samples, stationary, longest, unknown };
    },
  };
}
