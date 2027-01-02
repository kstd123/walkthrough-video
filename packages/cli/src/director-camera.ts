import type { Box, Ev, Options, Step } from './common.ts';
import { clamp, finite, round } from './math.ts';
import type { Camera, Plan } from './plan.ts';

type Subject = 'target' | 'panel' | 'drag' | 'result' | 'wide' | 'exit' | 'locked';
type Shot = {
  first: number;
  last: number;
  box: Box;
  subject: Subject;
  step: number;
  zoom: number;
};
function union(a: Box, b: Box): Box {
  const x = Math.min(a.x, b.x), y = Math.min(a.y, b.y);
  return { x, y, w: Math.max(a.x + a.w, b.x + b.w) - x, h: Math.max(a.y + a.h, b.y + b.h) - y };
}

// A key is eligible only in a separate shortcut action. Never display text
// from an input event, a selector, untrusted UI content, or an arbitrary key log.
export function shortcutLabel(value?: string) {
  if (!value || !/^(?:(?:Control|Alt|Meta|Shift)\+){0,4}(?:[a-zA-Z0-9]|Enter|Tab|Escape|Space|Home|End|Arrow(?:Up|Down|Left|Right)|F(?:[1-9]|1[0-2]))$/.test(value))
    return;
  return value.split('+').map(k => k.length === 1 ? k.toUpperCase() : k).join(' + ');
}

export function dragBounds(events: Ev[]) {
  const start = events.find(e => e.type === 'drag' && e.state === 'start');
  const end = events.find(e => e.type === 'drag' && e.state === 'end');
  if (!start || !end || end.t <= start.t) throw Error('Missing drag boundaries');
  let box: Box | undefined;
  for (const e of events) {
    if (e.t < start.t || e.t > end.t || !['drag', 'cursor'].includes(e.type)) continue;
    if (e.x == null || e.y == null || !Number.isFinite(e.x + e.y)) throw Error('Missing drag position');
    const point = { x: e.x, y: e.y, w: 0, h: 0 };
    box = box ? union(box, point) : point;
  }
  if (!box || Math.hypot(box.w, box.h) < 1) throw Error('Drag did not move');
  return { start, end, box };
}

/**
 * Each cue describes what must be visible and for how long. Expand those
 * intervals by the smoothing radius BEFORE fitting the camera. Thus every
 * view contributing to a frame contains its required geometry, including
 * the entire curved path while the pointer is down. Blend crop sizes rather
 * than magnifications so that this constraint remains convex.
 */
export function directorCamera(plan: Plan, limit: number) {
  const { vw, vh, fps, frames } = plan;
  const full = { x: 0, y: 0, w: vw, h: vh };
  const shots: Shot[] = [];
  const seconds = (s: number) => Math.round(s * fps);
  const shortcuts: { first: number; label: string }[] = [];

  function step(rec: Step, events: Ev[], edit: Options, first: number, after: number, locate: (e: Ev) => number) {
    if (after <= first) return;
    const last = after - 1;
    const manual = typeof edit.zoom === 'number' ? finite(edit.zoom, 1, 6) : undefined;
    const add = (subject: Subject, box: Box, a: number, b: number, zoom: number) => {
      if (![box.x, box.y, box.w, box.h].every(Number.isFinite) || box.w < 0 || box.h < 0)
        throw Error('Invalid subject bounds');
      shots.push({ subject, step: rec.i, box, first: Math.max(first, a), last: Math.min(last, b), zoom });
    };
    if (rec.action === 'press' && !events.some(e => e.type === 'typing')) {
      const key = events.find(e => e.type === 'key');
      const label = shortcutLabel(key?.text);
      if (key && label) shortcuts.push({ first: locate(key), label });
    }
    if (edit.zoom === false || rec.action === 'scroll') add('wide', full, first, last, 1);
    const click = events.find(e => e.type === 'click');
    const trigger = click || events.find(e => ['key', 'hover', 'typing'].includes(e.type));
    const input = trigger ? locate(trigger) : first;
    const typing = events.find(e => e.type === 'typing' && e.state === 'end');
    const focus = events.find(e => e.type === 'focus');
    if (rec.action === 'drag') {
      const { box, start, end } = dragBounds(events);
      add('drag', union(box, edit.actionRegion || edit.region || focus?.context || box),
        locate(start), locate(end), manual ?? 1.6);
    } else if (focus?.box || (click?.x != null && click.y != null)) {
      const box = edit.actionRegion || edit.region || focus?.context || focus?.box ||
        { x: click!.x!, y: click!.y!, w: 0, h: 0 };
      const z = manual ?? (typeof focus?.zoom === 'number' ? focus.zoom :
        focus?.zoom === false ? 1 : typing ? 1.6 : 1.45);
      add('target', box, input - seconds(0.10), (typing ? locate(typing) : input) + seconds(0.14), z);
    }
    for (const result of events) if (result.type === 'result' && result.box) {
      const box = edit.resultRegion || edit.region || result.box;
      const wide = result.zoom === false || box.w * box.h > vw * vh * 2 / 3;
      // Pull back before a global change, not after it has already happened.
      add(result.subject === 'panel' ? 'panel' : 'result', wide ? full : box,
        wide ? input - seconds(0.08) : locate(result), last,
        wide ? 1 : manual ?? (typeof result.zoom === 'number' ? result.zoom : 1.5));
    }
    if (edit.lock) {
      const boxes = shots.filter(s => s.step === rec.i).map(s => s.box);
      add('locked', boxes.length ? boxes.reduce(union) : full, first, last, manual ?? 1.45);
    }
    if (edit.zoomOut ?? events.some(e => e.type === 'zoomout'))
      add('exit', full, last - seconds(0.48), last, 1);
  }

  function finish() {
    const first = frames.findIndex(f => !f.card);
    const last = frames.findLastIndex(f => !f.card);
    if (first < 0) throw Error('Missing recorded content');
    shots.push({ subject: 'wide', step: frames[first].step, first, last: Math.min(last, first + seconds(0.32)), box: full, zoom: 1 });
    if (!shots.some(s => s.subject === 'exit' && s.last === last))
      shots.push({ subject: 'exit', step: frames[last].step, first: Math.max(first, last - seconds(0.48)), last, box: full, zoom: 1 });
    shots.sort((a, b) => a.first - b.first);

    // Adjacent controls in a small panel should share a single composition.
    // Keep result boundaries distinct for the review player.
    const groups: Shot[] = [];
    for (const s of shots) {
      const prev = groups.at(-1);
      if (prev?.subject === 'target' && s.subject === 'target' && prev.zoom === s.zoom &&
          s.first - prev.last <= seconds(0.95)) {
        const box = union(prev.box, s.box);
        if (box.w < vw * 0.55 && box.h < vh * 0.55) {
          prev.box = box;
          prev.last = Math.max(prev.last, s.last);
          continue;
        }
      }
      groups.push(s);
    }
    const peak = Math.max(1, Math.min(limit, groups.reduce((z, s) => Math.max(z, s.zoom), 1)));
    // The quintic smoothstep derivative peaks at 1.875. Bound log-zoom
    // velocity even at the smallest crop, independently of action frequency.
    const radius = Math.ceil(fps * Math.max(0.38, 1.875 * (peak - 1) / 1.92));
    const locks: { a: number; b: number }[] = [];
    for (const s of groups) if (s.subject === 'drag' || s.subject === 'locked') {
      const a = s.first - radius, b = s.last + radius, prior = locks.at(-1);
      if (prior && prior.b >= a) prior.b = Math.max(prior.b, b);
      else locks.push({ a, b });
    }
    function view(n: number) {
      const lock = locks.find(l => l.a <= n && n <= l.b);
      const start = (lock?.a ?? n) - radius, end = (lock?.b ?? n) + radius;
      const active = groups.filter(s => s.last >= start && s.first <= end);
      if (!active.length) {
        const distance = (s: Shot) => Math.max(n - s.last, s.first - n);
        active.push(groups.reduce((a, b) => distance(a) <= distance(b) ? a : b));
      }
      const b = active.map(s => s.box).reduce(union);
      const q = Math.min(1, Math.max(1 / peak, b.w / (vw * 0.82), b.h / (vh * 0.82),
        ...active.map(s => 1 / s.zoom)));
      const center = (x: number, w: number, size: number) =>
        clamp(x + w / 2, size * q / 2, size * (1 - q / 2));
      return { x: center(b.x, b.w, vw), y: center(b.y, b.h, vh), q };
    }
    const raw = frames.map((_, i) => view(i));
    const weights = Array.from({ length: 2 * radius + 1 }, (_, k) => (1 - ((k - radius) / radius) ** 2) ** 2);
    const sum = weights.reduce((a, b) => a + b, 0);
    for (let n = first; n <= last; n++) {
      if (frames[n].card) continue;
      let x = 0, y = 0, q = 0;
      for (let k = 0; k < weights.length; k++) {
        const item = raw[clamp(n - radius + k, first, last)];
        const a = weights[k] / sum;
        x += item.x * a;
        y += item.y * a;
        q += item.q * a;
      }
      const camera: Camera = { x: round(x), y: round(y), z: round(1 / q) };
      frames[n].camera = camera;
    }
    for (const s of groups) {
      const reason = s.subject === 'drag' || s.subject === 'locked' ? '操作中固定镜头'
        : s.subject === 'wide' || s.subject === 'exit' ? '退出到全景'
        : s.subject === 'result' ? '结果已出现，转向反馈'
        : s.subject === 'panel' ? '建立弹窗构图' : '跟随操作区';
      const end = Math.min(s.last, s.first + seconds(0.25));
      plan.decisions.push({ step: s.step, frame: s.first, end, subject: s.subject,
        box: s.box, reason, camera: frames[end].camera });
    }
    for (const [i, key] of shortcuts.entries()) {
      const after = Math.min(last + 1, key.first + seconds(0.92), shortcuts[i + 1]?.first ?? Infinity);
      for (let n = key.first; n < after && !frames[n].card; n++)
        frames[n].shortcut = { label: key.label,
          alpha: round(Math.min(1, (n - key.first + 1) / (0.12 * fps), (after - n) / (0.15 * fps))) };
    }
  }
  return { step, finish };
}
