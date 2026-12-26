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

export function projectedBox(plan: Plan, check: Check) {
  const frame = plan.frames[check.at];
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
    const click = events.find(e => e.type === 'click');
    const result = events.findLast(e => e.type === 'result' && e.box);
    const at = click && clicks[cursor++]?.n;
    if (at != null && click && target && click.x != null && click.y != null && plan.frames[at]) {
      checks.push({
        kind: 'tap', step, at, validHit: hit(click, target),
        box: { x: click.x - 4, y: click.y - 4, w: 8, h: 8 },
      });
    }
    if (seg.after <= seg.first) continue;
    const after = seg.after - 1;
    if (result?.box) {
      // A filter can leave the matching row unchanged. Check the surrounding list
      // while excluding the field where the query itself appeared.
      const kind = result.subject === 'panel' ? 'panel' : result.kind === 'filter' ? 'search' : 'result';
      const check: Check = { step, kind, box: result.box, at: after };
      if (tl.mode !== 'mobile' && at != null && at > 0 && after > at) {
        check.before = Math.max(seg.first, at - 1);
        if (kind === 'search') {
          check.exclude = target;
          check.field = result.field;
        }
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
    return { kind, step, at, visible };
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

function luminance(image: CanvasImageSource, src: Box, w: number, h: number, ...ignored: (Box | undefined)[]) {
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d', { willReadFrequently: true })!;
  ctx.drawImage(image, src.x, src.y, src.w, src.h, 0, 0, w, h);
  for (const excluded of ignored) if (excluded)
    ctx.clearRect((excluded.x - src.x) * w / src.w - 2, (excluded.y - src.y) * h / src.h - 2,
      excluded.w * w / src.w + 4, excluded.h * h / src.h + 4);
  const pixels = ctx.getImageData(0, 0, w, h).data;
  const samples = new Uint8Array(w * h);
  for (let i = 0; i < samples.length; i++)
    samples[i] = (pixels[i * 4] * 54 + pixels[i * 4 + 1] * 183 + pixels[i * 4 + 2] * 19) >> 8;
  canvas.width = canvas.height = 0;
  return samples;
}

export function sourceMeter(plan: Plan) {
  const checks = (plan.checks ?? []).filter(c => c.before != null);
  const before = new Map<Check, Uint8Array>();
  const changes: { step: number; kind: string; changed: number; samples: number }[] = [];
  return {
    frame(image: ImageBitmap, n: number) {
      for (const c of checks) {
        if (n !== c.before && n !== c.at) continue;
        const scale = (b: Box) => ({
          x: b.x * image.width / plan.vw, y: b.y * image.height / plan.vh,
          w: b.w * image.width / plan.vw, h: b.h * image.height / plan.vh,
        });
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
          changes.push({ step: c.step, kind: c.kind, changed, samples: values.length });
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
  const results: { step: number; at: number; contrast: number }[] = [];
  return {
    needsFrame: (n: number) => wanted.has(n),
    frame(canvas: HTMLCanvasElement, n: number) {
      for (const check of checks) {
        if (check.at !== n) continue;
        const region = projectedBox(plan, check);
        let contrast = 0;
        if (region.w >= 1 && region.h >= 1) {
          const data = luminance(canvas, region, 120, 48);
          let lo = 255, hi = 0;
          for (const y of data) { lo = Math.min(y, lo); hi = Math.max(y, hi); }
          contrast = hi - lo;
        }
        results.push({ step: check.step, at: n, contrast });
      }
    },
    result() {
      if (results.length !== checks.length) throw Error('Incomplete decoded result validation');
      return results;
    },
  };
}
