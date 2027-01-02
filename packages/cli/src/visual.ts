import type { Box, Ev, Timeline } from './common.ts';
import type { Plan, Frame } from './plan.ts';
import { phoneWindow } from './viewport.ts';
import { clamp, round } from './math.ts';

export type Check = {
  kind: 'tap' | 'result' | 'panel' | 'search' | 'field' | 'response';
  step: number;
  at: number;
  box: Box;
  before?: number;
  exclude?: Box;
  field?: Box;
  validHit?: boolean;
  track?: number;
  effect?: 'style' | 'change';
  beforeBox?: Box;
};

// Use exactly the same crop as the painter and offline editor.
export function transform(plan: Plan, frame: Frame) {
  const { vw, vh, win } = plan;
  const zoom = plan.wholeDevice ? 1 : frame.camera.z;
  const scale = Math.max(win.w / vw, win.h / vh) * zoom;
  return {
    scale,
    x: win.w / 2 - (plan.wholeDevice ? vw / 2 : frame.camera.x) * scale,
    y: win.h / 2 - (plan.wholeDevice ? vh / 2 : frame.camera.y) * scale,
  };
}

export function projectedBox(plan: Plan, check: Check, frame = plan.frames[check.at]) {
  const { box } = check;
  const k = transform(plan, frame);
  const z = plan.wholeDevice ? frame.camera.z : 1;
  const win = plan.wholeDevice ? phoneWindow(plan, frame.camera) : plan.win;
  const x = win.x + (k.x + box.x * k.scale) * z;
  const y = win.y + (k.y + box.y * k.scale) * z;
  const w = box.w * k.scale * z, h = box.h * k.scale * z;
  const left = Math.max(0, win.x, x), top = Math.max(0, win.y, y);
  const width = Math.max(0, Math.min(plan.width, win.x + win.w, x + w) - left);
  const height = Math.max(0, Math.min(plan.height, win.y + win.h, y + h) - top);
  return {
    x: left, y: top, w: width, h: height,
    visible: w * h > 0 ? round(width * height / (w * h)) : 0,
  };
}

function hit(click: Ev, box: Box) {
  return click.x != null && click.y != null && click.x >= box.x && click.y >= box.y &&
    click.x <= box.x + box.w && click.y <= box.y + box.h;
}

// The input and its result share a shot only when a wide composition can
// contain both at native scale. A narrow cut keeps the two subjects separate.
export function filterPair(plan: Plan, result: Box, field?: Box): Box | undefined {
  if (!field || plan.width <= plan.height || plan.wholeDevice) return;
  const x = Math.min(field.x, result.x), y = Math.min(field.y, result.y);
  const w = Math.max(field.x + field.w, result.x + result.w) - x;
  const h = Math.max(field.y + field.h, result.y + result.h) - y;
  const scale = Math.max(plan.win.w / plan.vw, plan.win.h / plan.vh);
  if (x < 0 || y < 0 || x + w > plan.vw || y + h > plan.vh ||
      w * scale > plan.win.w * 0.99 || h * scale > plan.win.h * 0.99) return;
  return { x, y, w, h };
}

// Store only geometry and presentation frame numbers. Keep labels, selectors,
// values, original URLs and private capture paths out of visual check results.
export function inspections(plan: Plan, tl: Timeline): Check[] {
  const checks: Check[] = [];
  if (tl.mode === 'legacy') return checks;
  const clicks = plan.sounds.filter(s => s.kind === 'click');
  let cursor = 0;
  for (const seg of plan.stats.segments) {
    const step = seg.step;
    const events = tl.events.filter(e => e.step === step);
    const action = tl.steps.find(s => s.i === step)?.action;
    const target = events.find(e => e.type === 'focus')?.box;
    const result = events.findLast(e => e.type === 'result' && e.box);
    let at: number | undefined;
    for (const click of events.filter(e => e.type === 'click')) {
      const n = clicks[cursor++]?.n;
      at ??= n;
      if (n != null && target && click.x != null && click.y != null && plan.frames[n]) {
        checks.push({
          kind: 'tap', step, at: n, validHit: hit(click, target),
          box: { x: click.x - 4, y: click.y - 4, w: 8, h: 8 },
        });
      }
    }
    if (seg.after <= seg.first) continue;
    const after = seg.after - 1;
    if (result?.box) {
      // A filter can leave the matching row unchanged. Check the surrounding list
      // while excluding the field where the query itself appeared.
      const kind = result.subject === 'panel' ? 'panel' : result.kind === 'filter' ? 'search' : 'result';
      // Brief acknowledgements may have disappeared by the closing hold.
      // Check the sealed source and decoded output on the observed result clock.
      const cue = tl.meta.directed ? Math.min(after,
        Math.max(seg.first, Math.ceil(seg.first + (result.t - seg.start + 0.26) * plan.fps))) : after;
      const check: Check = { step, kind, box: result.box, at: cue };
      if (tl.mode !== 'mobile' && at != null && at > 0 && after > at) {
        check.before = Math.max(seg.first, at - 1);
        if (kind === 'search') {
          check.exclude = target;
          check.field = result.field;
        }
      }
      if (tl.meta.directed && (result.kind === 'style' || result.kind === 'change')) {
        check.effect = result.kind;
        check.before ??= Math.max(0, seg.first - 1);
      }
      checks.push(check);
      if (kind === 'search' && result.field && filterPair(plan, result.box, result.field))
        checks.push({ step, kind: 'field', box: result.field, at: after });
    } else if (action === 'click' && at != null && tl.mode !== 'mobile' && after > at) {
      // A CSS hover/focus ring on the clicked button is not a response.
      checks.push({
        kind: 'response', step, at: after, before: Math.max(seg.first, at - 1), exclude: target,
        box: { x: 0, y: 0, w: tl.viewport.width, h: tl.viewport.height },
      });
    }
  }
  return checks;
}

export function checkFraming(plan: Plan) {
  const warnings: string[] = [];
  const items = (plan.checks ?? []).map(check => {
    const { kind, step, at } = check;
    const visible = projectedBox(plan, check).visible;
    const prefix = 'Step ' + (step + 1) + ' at frame ' + at + ' — ';
    if (check.validHit === false) warnings.push(prefix + 'pointer outside target');
    if (kind !== 'response' && visible < 0.97)
      warnings.push(prefix + kind + ' clipped by final framing');
    return { kind, step, at, visible, track: check.track };
  });
  return { items, warnings };
}

// Compare small, bounded samples of the actual redacted source. No pulse,
// caption, zoom, or encoder noise can satisfy a result-change assertion.
// A clock or carousel elsewhere on the page cannot demonstrate a filter.
// Count changes within a few adjacent rows, including rows that disappeared.
export function searchRegion(box: Box, width: number, height: number): Box {
  const dx = Math.max(96, Math.min(320, box.w * 2));
  const dy = Math.max(96, Math.min(240, box.h * 6));
  const x = Math.max(0, box.x - dx), y = Math.max(0, box.y - dy);
  return {
    x, y,
    w: Math.min(width, box.x + box.w + dx) - x,
    h: Math.min(height, box.y + box.h + dy) - y,
  };
}

function rgba(image: CanvasImageSource, src: Box, w: number, h: number, ...ignored: (Box | undefined)[]) {
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d', { willReadFrequently: true })!;
  ctx.drawImage(image, src.x, src.y, src.w, src.h, 0, 0, w, h);
  for (const excluded of ignored) if (excluded)
    ctx.clearRect((excluded.x - src.x) * w / src.w - 2, (excluded.y - src.y) * h / src.h - 2,
      excluded.w * w / src.w + 4, excluded.h * h / src.h + 4);
  const pixels = ctx.getImageData(0, 0, w, h).data;
  canvas.width = canvas.height = 0;
  return pixels;
}
function luminance(image: CanvasImageSource, src: Box, w: number, h: number, ...ignored: (Box | undefined)[]) {
  const pixels = rgba(image, src, w, h, ...ignored);
  const samples = new Uint8Array(w * h);
  for (let i = 0; i < samples.length; i++)
    samples[i] = (pixels[i * 4] * 54 + pixels[i * 4 + 1] * 183 + pixels[i * 4 + 2] * 19) >> 8;
  return samples;
}

// A uniform fill has no internal luminance contrast. Inspect the same
// sealed region before/after and compare its coarse RGB means to playback.
// Never trust an effect name alone to waive the decoded-result check.
function swatch(pixels: Uint8ClampedArray) {
  const means = new Array<number>(4 * 3 * 3).fill(0);
  // 120 x 48 samples, reduced to 4 x 3 tiles.
  for (let i = 0; i < pixels.length / 4; i++) {
    const j = (4 * Math.floor(i / (120 * 16)) + Math.floor((i % 120) / 30)) * 3;
    for (let k = 0; k < 3; k++) means[j + k] += pixels[i * 4 + k];
  }
  return means.map(n => Math.round(n / 480));
}
function contrast(pixels: Uint8ClampedArray) {
  let lo = 255, hi = 0;
  for (let i = 0; i < pixels.length; i += 4) {
    const y = (pixels[i] * 54 + pixels[i + 1] * 183 + pixels[i + 2] * 19) >> 8;
    lo = Math.min(y, lo);
    hi = Math.max(y, hi);
  }
  return hi - lo;
}
type Evidence = Pick<Check, 'track' | 'step' | 'at' | 'effect'> & {
  swatch?: number[];
  contrast?: number;
};
const identity = ({ step, track, at, effect }: Check) => ({ step, track, at, effect });

export function sourceMeter(plan: Plan) {
  const checks = (plan.checks ?? []).filter(c => c.before != null);
  const before = new Map<Check, Uint8Array>();
  const colors = new Map<Check, Uint8ClampedArray>();
  const changes: (Evidence & { kind: string; changed: number; samples: number })[] = [];
  return {
    frame(image: ImageBitmap, n: number) {
      for (const c of checks) {
        if (n !== c.before && n !== c.at) continue;
        const scale = (b: Box) => ({
          x: b.x * image.width / plan.vw, y: b.y * image.height / plan.vh,
          w: b.w * image.width / plan.vw, h: b.h * image.height / plan.vh,
        });
        if (c.effect) {
          const pixels = rgba(image, scale(n === c.before ? c.beforeBox ?? c.box : c.box), 120, 48);
          if (n === c.before) colors.set(c, pixels);
          else {
            const old = colors.get(c);
            if (!old) throw Error('Missing baseline for color change');
            let changed = 0;
            for (let i = 0; i < pixels.length; i += 4)
              if (Math.max(Math.abs(old[i] - pixels[i]), Math.abs(old[i+1] - pixels[i+1]),
                Math.abs(old[i+2] - pixels[i+2])) >= 16) changed++;
            changes.push({ ...identity(c), kind: c.effect, samples: pixels.length / 4, changed,
              swatch: swatch(pixels), contrast: contrast(pixels) });
            colors.delete(c);
          }
          continue;
        }
        const region = c.kind === 'search' ? searchRegion(c.box, plan.vw, plan.vh)
          : c.kind === 'response' ? { x: 0, y: 0, w: plan.vw, h: plan.vh } : c.box;
        const w = clamp(Math.ceil(region.w), 16, 256), h = clamp(Math.ceil(region.h), 12, 160);
        const values = luminance(image, scale(region), w, h, c.exclude && scale(c.exclude),
          c.field && scale(c.field));
        if (n === c.before) before.set(c, values);
        else {
          const old = before.get(c);
          if (!old) throw Error('Missing before frame for visual check');
          let changed = 0;
          for (let i = 0; i < values.length; i++) if (Math.abs(values[i] - old[i]) >= 25) changed++;
          changes.push({ ...identity(c), kind: c.kind, changed, samples: values.length });
          before.delete(c);
        }
      }
    },
    result() {
      if (changes.length !== checks.length) throw Error('Incomplete source change validation');
      return changes;
    },
  };
}

// Decode the exported result itself, in final movie coordinates. A flat,
// fully masked region should never earn an automatic pass.
export function resultMeter(plan: Plan) {
  const checks = (plan.checks ?? []).filter(c => !['tap', 'response'].includes(c.kind));
  const wanted = new Set(checks.map(c => c.at));
  const results: (Evidence & { contrast: number })[] = [];
  return {
    needsFrame: (n: number) => wanted.has(n),
    frame(canvas: HTMLCanvasElement, n: number) {
      for (const check of checks) {
        if (check.at !== n) continue;
        const region = projectedBox(plan, check);
        const pixels = region.w >= 1 && region.h >= 1 ? rgba(canvas, region, 120, 48) : undefined;
        results.push({ ...identity(check), contrast: pixels ? contrast(pixels) : 0,
          ...(pixels && check.effect ? { swatch: swatch(pixels) } : {}) });
      }
    },
    result() {
      if (results.length !== checks.length) throw Error('Incomplete decoded result validation');
      return results;
    },
  };
}
