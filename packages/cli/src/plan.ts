import { filterPair, inspections, type Check } from './visual.ts';
import { directorCamera } from './director-camera.ts';
export { phoneWindow } from './viewport.ts';
import type { Box, Timeline, Options, Ev } from './common.ts';
import { clamp, round, finite } from './math.ts';

export type Camera = { x: number; y: number; z: number };
export type Frame = {
  t: number;
  id: number;
  file: string;
  step: number;
  camera: Camera;
  caption?: string;
  shortcut?: { label: string; alpha: number };
  cursor?: { x: number; y: number };
  cursorOpacity?: number;
  pulse?: number;
  card?: { title: string; subtitle: string; u: number };
};
type Hint = {
  frame: number;
  end: number;
  box?: Box;
  reset?: boolean;
  lock?: boolean;
  zoom?: number;
  fontSize?: number;
  subject: string;
  step: number;
};
export type Plan = {
  checks?: Check[];
  multicamMotion?: [number, number][];
  notice?: string;
  locale?: import('./locale.ts').Locale;
  studio?: import("./studio/director.ts").Studio;
  width: number;
  height: number;
  fps: number;
  vw: number;
  vh: number;
  win: Box;
  wholeDevice?: boolean;
  frames: Frame[];
  template: Options;
  cuts: number[];
  warnings: string[];
  decisions: Options[];
  sounds: ({ n: number; kind: 'click' } | { n: number; kind: 'typing'; duration: number })[];
  stats: Options;
  brand: Options;
};
export const smooth = (u: number) => u ** 3 * (10 + u * (-15 + 6 * u));
const mix = (a: number, b: number, p: number) => a + (b - a) * p;
const dist = (a: Camera, b: Camera, vw: number, vh: number) =>
  Math.hypot(b.x - a.x, b.y - a.y) / Math.hypot(vw, vh);
export function duration(a: Camera, b: Camera, vw: number, vh: number, fps: number) {
  return Math.ceil(
    fps * Math.max(0.35, (1.875 * dist(a, b, vw, vh)) / 0.85, 1.875 * Math.abs(Math.log(b.z / a.z))),
  );
}

function direct(plan: Plan, hints: Hint[], limit: number) {
  const { frames, fps, vw, vh, win } = plan;

  const wide = win.w / win.h;
  const baseW = Math.min(vw, vh * wide),
    baseH = baseW / wide;
  // A narrow viewport can open on the first actual action. Avoid an immediate
  // pan across empty space to reach the opposite edge of a desktop page.
  const firstTarget = hints[0]?.box;
  const narrow = plan.height > plan.width && !plan.wholeDevice && firstTarget && !hints[0].reset;
  const home = {
    x: narrow ? clamp(firstTarget.x + firstTarget.w / 2, baseW / 2, vw - baseW / 2)
      : plan.height > plan.width ? baseW / 2 : vw / 2,
    y: vh / 2, z: 1,
  };
  const portrait = plan.height > plan.width;
  const projected = (h: Hint, z: number) =>
    ((h.fontSize || 16) * z * win.w * 390) / (baseW * plan.width);
  const readable = (h: Hint, camera: Camera) => !portrait || projected(h, camera.z) >= 12;
  const inset = 0.08;
  const visible = (c: Camera, b: Box, f = 0.5 - inset) =>
    Math.abs(c.x - b.x - b.w / 2) + b.w / 2 <= (baseW * f) / c.z &&
    Math.abs(c.y - b.y - b.h / 2) + b.h / 2 <= (baseH * f) / c.z;
  const fit = (c: Camera, z: number, b: Box): Camera => {
    const w = baseW / z,
      h = baseH / z;
    const pos = (k: number, l: number, r: number, len: number, max: number) => {
      const lo = r - len * (0.5 - inset),
        hi = l + len * (0.5 - inset);
      const center = r - l <= len ? (l + r) / 2 : l + len * 0.4;
      return clamp(lo <= hi ? clamp(k, lo, hi) : center, len / 2, max - len / 2);
    };
    return { x: pos(c.x, b.x, b.x + b.w, w, vw), y: pos(c.y, b.y, b.y + b.h, h, vh), z };
  };

  // Dynamic programming over ordered subjects. Keep a bounded set of camera
  // states, with a separate cost for each direction of the previous zoom.
  type Path = { camera: Camera; cost: number; direction: number; parent?: Path };
  let paths: Path[] = [{ camera: home, cost: 0, direction: 0 }];
  for (const [i, h] of hints.entries()) {
    const b = h.box;
    const pool = new Map<string, Path>();
    const fitScale = b ? Math.min(baseW / Math.max(1, b.w), baseH / Math.max(1, b.h)) : 1;
    // On phones trade a little padding for legibility, never crop the subject
    // or exceed the real source pixel budget to reach the reading target.
    const readingScale = portrait && !h.zoom ? 12.1 / projected(h, 1) : 1;
    const maxFit = Math.max(0.84 * fitScale, Math.min(readingScale, 0.98 * fitScale));
    const desired = h.zoom ?? Math.max(
      readingScale,
      h.subject === 'panel' ? 1.55 : h.subject === 'result' ? 1.5 : 1.28,
    );
    const zoom = Math.max(1, Math.min(limit, desired, maxFit));
    if (b && maxFit < 1 && (b.w > baseW || b.h > baseH))
      plan.warnings.push(
        'Step ' + (h.step + 1) + ': subject wider than crop, consider a narrow viewport',
      );
    if (h.zoom && zoom + 0.01 < h.zoom)
      plan.warnings.push('Step ' + (h.step + 1) + ': requested zoom limited to ' + round(zoom));
    for (const parent of paths) {
      const prev = parent.camera;
      const add = (camera: Camera, framing = 0) => {
        const delta = Math.log(camera.z / prev.z);
        const direction = Math.abs(delta) > 0.035 ? Math.sign(delta) : parent.direction;
        const reverse = parent.direction * direction < 0 ? 1 : 0;
        const movement = dist(camera, prev, vw, vh);
        const available = Math.min(h.end, hints[i + 1]?.frame ?? frames.length) - h.frame;
        const cut = movement > 0.001 && duration(prev, camera, vw, vh, fps) > available;
        const cost =
          parent.cost +
          framing +
          2 * movement +
          2 * Math.abs(delta) +
          4 * reverse * Math.min(0.25, Math.abs(delta)) +
          (cut ? 0.45 : 0);
        const key = [
          Math.round(camera.x),
          Math.round(camera.y),
          Math.round(camera.z * 1000),
          direction,
        ].join('/');
        const old = pool.get(key);
        if (!old || old.cost > cost) pool.set(key, { camera, cost, direction, parent });
      };
      if (h.reset) {
        add(home);
        continue;
      }
      if (!b || h.lock) {
        add(prev);
        continue;
      }
      if (plan.wholeDevice) {
        // Follow the control gently with the entire display. The renderer
        // moves the bezel and touch marker together, never cropping the UI.
        const z = Math.min(
          limit,
          h.subject === 'result' ? 1.05 : 1.035,
          (plan.width - 0.03 * Math.min(plan.width, plan.height)) / win.w,
        );
        const bias = ((z - 1) / z) * 0.45;
        const point = { x: mix(vw / 2, b.x + b.w / 2, bias), y: mix(vh / 2, b.y + b.h / 2, bias), z };
        add(h.subject === 'drag' ? prev : point);
        continue;
      }
      const center = { x: b.x + b.w / 2, y: b.y + b.h / 2, z: zoom };
      // Include the top context when a result in the upper half would leave
      // a thin slice of the title area just outside the frame.
      if (h.subject === 'result' && center.y < vh / 2 && center.y - baseH / (2 * zoom) < vh * 0.14)
        center.y = baseH / (2 * zoom);
      const alt = [fit(center, zoom, b), fit(prev, zoom, b)];
      // Give a short result label breathing room for an icon and its left-aligned heading.
      if (h.subject === 'result' && plan.height > plan.width && b.w < baseW * 0.45) {
        alt.push(fit({ ...center, x: b.x + (baseW * 0.25) / zoom }, zoom, b));
      }
      if (!h.zoom) {
        alt.push(fit(prev, Math.min(prev.z, zoom), b));
        if (visible(prev, b, 0.49) && prev.z <= limit) alt.push(prev);
        const ahead = hints[i + 1]?.box;
        if (ahead && hints[i + 1].frame - h.frame < fps * 2) {
          const x = Math.min(b.x, ahead.x),
            y = Math.min(b.y, ahead.y);
          const both = {
            x,
            y,
            w: Math.max(b.x + b.w, ahead.x + ahead.w) - x,
            h: Math.max(b.y + b.h, ahead.y + ahead.h) - y,
          };
          const z = Math.min(zoom, (baseW * 0.84) / both.w, (baseH * 0.84) / both.h);
          if (z >= 1) alt.push(fit(prev, z, both));
        }
      }
      for (const c of alt) {
        if (portrait && projected(h, zoom) >= 12 && !readable(h, c)) continue;
        const off = Math.hypot(c.x - center.x, c.y - center.y) / Math.hypot(baseW, baseH);
        const risk = visible(c, b, 0.495) ? 0 : 1;
        const margin =
          plan.height > plan.width && h.subject === 'result' ? ((b.x - c.x) * c.z) / baseW + 0.5 : 0.5;
        const read = Math.abs(Math.log(c.z / zoom)) + Math.max(0, 0.18 - margin) * 2;
        add(c, 5 * read + 4 * risk + off * 1.65);
      }
    }
    paths = Array.from(pool.values())
      .sort((a, b) => a.cost - b.cost)
      .slice(0, 24);
  }
  const selected: Camera[] = [];
  for (let at: Path | undefined = paths[0]; at?.parent; at = at.parent) selected.push(at.camera);
  selected.reverse();
  const keys: { frame: number; end: number; from: Camera; to: Camera }[] = [];
  let prev = home,
    until = 0,
    lastSubject = '',
    lastChange = 0;
  for (const [i, h] of hints.entries()) {
    const b = h.box;
    const fixed = h.lock || h.subject === 'scroll' || h.subject === 'drag';
    let next = h.lock ? prev : selected[i];
    let reason = h.reset
      ? '退出到全景'
      : next === prev
        ? '保持当前构图'
        : h.subject === 'result'
          ? '结果已出现，转向反馈'
          : h.subject === 'panel'
            ? '建立弹窗构图'
            : '跟随操作区';
    if (
      b &&
      !h.zoom &&
      !h.reset &&
      !fixed &&
      visible(prev, b, 0.35) &&
      readable(h, prev) &&
      prev.z > 1.1 &&
      h.subject !== 'result' &&
      h.subject !== 'panel'
    ) {
      next = prev;
      reason = '主体仍在安全区';
    }
    if (fixed) reason = '操作中固定镜头';
    let start = Math.max(until, h.frame),
      end = start;
    if (dist(next, prev, vw, vh) > 0.0001 || Math.abs(next.z - prev.z) > 0.001) {
      const needed = duration(prev, next, vw, vh, fps);
      const deadline = Math.min(
        h.subject === 'result' ? frames.length : h.end,
        hints[i + 1]?.frame ?? frames.length,
      );
      const available = deadline - start;
      const reveal = h.subject === 'panel' && b && !visible(prev, b, 0.5);
      if (!h.reset && (reveal || fixed || needed > 1.2 * fps || available < needed)) {
        if (plan.wholeDevice || (b && visible(prev, b, 0.485) && readable(h, prev) && !h.zoom)) {
          next = prev;
          reason = '停留太短，保留稳定镜头';
        } else {
          plan.cuts.push(start);
          reason += '，在语义边界切镜';
        }
      } else {
        end = start + needed;
        if (end >= frames.length) {
          end = start;
          plan.cuts.push(start);
        }
      }
      if (
        !h.reset &&
        start - lastChange < fps * 0.8 &&
        b &&
        visible(prev, b, 0.48) &&
        readable(h, prev) &&
        !h.zoom &&
        h.subject === lastSubject
      ) {
        next = prev;
        end = start;
        if (plan.cuts.at(-1) === start) plan.cuts.pop();
      }
      if (next !== prev) {
        keys.push({ frame: start, end, from: prev, to: next });
        until = end;
        lastChange = end;
      }
    }
    prev = next;
    lastSubject = h.subject;
    plan.decisions.push({
      step: h.step,
      frame: start,
      end,
      // Legacy captures used the selector here. Plans are also embedded
      // in portable previews, so only expose the public subject category.
      subject: ['panel', 'result', 'drag', 'scroll', 'exit', 'wide'].includes(h.subject)
        ? h.subject : 'target',
      box: b,
      reason,
      camera: next,
      ...(portrait && b && !h.reset && !fixed
        ? { projectedTextPx: round(projected(h, next.z)) }
        : {}),
    });
  }
  let k = 0,
    current = home;
  for (let i = 0; i < frames.length; i++) {
    while (k < keys.length && i >= keys[k].end) current = keys[k++].to;
    const item = keys[k];
    const f = frames[i];
    if (item && i >= item.frame && i < item.end) {
      const p = smooth((i - item.frame) / (item.end - item.frame)),
        a = item.from,
        b = item.to;
      const z = Math.exp(mix(Math.log(a.z), Math.log(b.z), p));
      const x = clamp(mix(a.x, b.x, p), baseW / (2 * z), vw - baseW / (2 * z));
      const y = clamp(mix(a.y, b.y, p), baseH / (2 * z), vh - baseH / (2 * z));
      f.camera = { x: round(x), y: round(y), z: round(z) };
    } else f.camera = current;
  }
}

export function compile(tl: Timeline, edit: Options, tpl: Options, opts: Options): Plan {
  if (!tl.frames.length || tl.steps.some((s) => !s.ok)) throw Error('Cannot render unverified source');
  const { width: vw, height: vh } = tl.viewport;
  const tall = opts.aspect === '9:16',
    square = opts.aspect === '1:1',
    unit = opts.quality === '4k' ? 2 : 1;
  const width = (tall || square ? 1080 : 1920) * unit,
    height = (tall ? 1920 : 1080) * unit;
  const fps = Number(opts.fps || (tl.mode === 'native' ? 60 : 30));
  if (![30, 60].includes(fps)) throw Error('Expected 30 or 60 fps');
  const mobile = tl.mode === 'mobile';
  const multicam = tl.meta.multicam === true;
  const directed = tl.meta.directed === true && !multicam && !mobile;
  if (multicam && width * vh !== height * vw)
    throw Error('Recompose the tracks for the requested aspect ratio');
  const layout = tpl.layout[opts.aspect],
    ratio = mobile || directed || multicam ? vw / vh : tall ? 0.88 : square ? 1.22 : vw / vh;
  // A portrait edit uses a movable window into the desktop instead of letterboxing the entire page.
  const sourceDensity = Math.min(tl.capture.width / vw, tl.capture.height / vh);
  // Reserve enough horizontal space for a 480 CSS px dialog on a phone.
  const widthFraction = tall ? Math.max(layout.width, 0.96) : layout.width;
  const idealWidth = Math.round(
    Math.min(width * widthFraction, height * (mobile ? (tall ? 0.86 : 0.746) : 0.775) * ratio),
  );
  // Some streams may be only 1x. A 2x still must not authorize
  // magnifying the intervening low-resolution frames.
  const sampleWidth = Math.floor(sourceDensity * Math.min(vw, vh * ratio));
  const ww = multicam ? width : unit === 1 && (directed || sampleWidth >= idealWidth * 0.8)
    ? Math.min(idealWidth, sampleWidth) : idealWidth,
    wh = multicam ? height : directed ? ww / ratio : Math.round(ww / ratio);
  const win = {
    x: (width - ww) / 2,
    y: (height - wh) / 2 - (multicam || (tall && !mobile) ? 0 : height * 0.025),
    w: ww,
    h: wh,
  };
  const pixelScale = Math.max(ww / vw, wh / vh);
  const nativeLimit = sourceDensity / pixelScale;
  const limit = Math.min(edit.camera?.maxScale ?? tpl.zoom.maxScale, Math.max(1, nativeLimit));
  const frames: Frame[] = [],
    hints: Hint[] = [],
    warnings = tl.warnings.slice();
  const plan: Plan = {
    locale: tl.meta.lang,
    vw,
    vh,
    win,
    width,
    height,
    fps,
    frames,
    cuts: [],
    warnings,
    decisions: [],
    template: multicam ? { ...tpl, frame: { ...tpl.frame, style: 'none', radius: 0 } }
      : mobile ? { ...tpl, frame: { ...tpl.frame, style: 'phone', radius: 30 } } : tpl,
    brand: opts.brandData || {},
    sounds: [],
    stats: {},
  };
  const director = directed ? directorCamera(plan, limit) : undefined;
  const cards = { ...tl.meta, ...edit.cards };
  const empty = { x: vw / 2, y: vh / 2, z: 1 };
  const card = (title: string, subtitle: string, d: number, step = -1) => {
    if (multicam || opts['no-cards'] || !title) return;
    const beat = (60 * fps) / finite(opts.bpm ?? 108, 50, 220);
    const n =
      opts['beat-sync'] && d > 0
        ? Math.max(1, Math.round(Math.round((frames.length + d * fps) / beat) * beat) - frames.length)
        : Math.round(d * fps);
    for (let i = 0; i < n; i++)
      frames.push({
        t: -1,
        id: -1,
        file: '',
        step,
        camera: empty,
        card: { title, subtitle, u: i / n },
      });
  };
  const introSeconds = mobile && tl.duration < 10 ? Math.min(1.35, tpl.intro.duration) : tpl.intro.duration;
  card(opts.title || cards.title, opts.tagline || cards.tagline, introSeconds);
  let si = 0,
    ci = 0,
    caption = '',
    trimmed = 0;
  const cursor = multicam ? [] : tl.events.filter((e) => e.type === 'cursor');
  const capStart: { n: number; s: string }[] = [];
  const emitContent = (t: number, i: number) => {
    while (si + 1 < tl.frames.length && tl.frames[si + 1].t <= t + 0.00001) si++;
    while (ci + 1 < cursor.length && cursor[ci + 1].t <= t) ci++;
    const a = cursor[ci],
      b = cursor[ci + 1] || a;
    const p = a && b.t > a.t && b.t - a.t < 0.13 ? clamp((t - a.t) / (b.t - a.t), 0, 1) : 0;
    const source = tl.frames[si];
    frames.push({
      step: i,
      t: round(t),
      file: source.file,
      id: source.idx,
      camera: empty,
      cursor:
        a && (!mobile || (t >= a.t - 0.5 / fps && t - a.t <= (a.state === 'swipe' ? 0.055 : 0.35)))
          ? { x: round(mix(a.x!, b.x!, p)), y: round(mix(a.y!, b.y!, p)) }
          : undefined,
    });
  };
  const track = tl.steps.length
    ? tl.steps
    : [{ i: 0, t: 0, end: tl.duration, id: 'source', ok: true, action: 'wait' }];
  const segments: Options[] = [];
  let elapsed = 0,
    emitted = 0;
  for (const [index, step] of track.entries()) {
    const e = edit.steps?.find((a: Options) => (a.id ? a.id === step.id : a.step === step.i)) || {};
    const events = tl.events.filter((a) => a.step === step.i);
    // Skip only the initial state inspection before the first gesture.
    // Keep the original clip intact, including assertions and transitions.
    const firstInput = events.find((e) => e.type === 'click' || e.type === 'drag');
    const lead = mobile && !index && !opts['no-trim'] && firstInput ? Math.max(0, firstInput.t - 1.3) : 0;
    trimmed += lead;
    const start = index ? step.t : lead,
      stop = track[index + 1]?.t ?? tl.duration;
    const len = stop - start;
    if (step.action === 'scene') {
      const sc = events.find((a) => a.type === 'scene');
      card(e.title ?? sc?.title, e.subtitle ?? sc?.subtitle, tpl.scene.duration, index);
      hints.push({
        step: index,
        subject: 'scene',
        frame: frames.length,
        end: frames.length + fps,
        reset: true,
      });
      caption = '';
      capStart.push({ n: frames.length, s: '' });
    }
    const before = frames.length;
    const text = 'caption' in e ? e.caption : events.find((a) => a.type === 'caption')?.text;
    if (text !== undefined) {
      caption = String(text ?? '');
      capStart.push({
        n:
          director
            ? before + Math.max(0, Math.round(((events.find(x =>
              ['click','typing','key','hover'].includes(x.type))?.t ?? start) - start) * fps))
            : !mobile && !tl.meta.urlTour &&
          events.some((x) => x.type === 'result') &&
          step.action === 'click' &&
          events.some((x) => x.subject === 'result')
            ? before + Math.round((events.find((x) => x.type === 'result')!.t - start) * fps)
            : mobile
              ? before +
                Math.max(
                  0,
                  Math.round(((events.find((x) => x.type === 'caption')?.t ?? start) - start) * fps),
                )
              : before,
        s: caption,
      });
    }
    // Collapse only confirmed stationary waits. Preserve every action and response.
    const still = step.action === 'wait' && !tl.frames.some((f) => f.t > start + 0.12 && f.t < stop - 0.12);
    const samples = events.filter((e) => e.type === 'scroll-sample');
    const playbackRate = finite(
      events.find((e) => e.type === 'scroll' && e.state === 'start')?.playbackRate ?? 1,
      1,
      4,
    );
    const scrollStart = clamp((samples[0]?.t ?? start) - start, 0, len);
    const scrollStop = clamp((samples.at(-1)?.t ?? start) - start, scrollStart, len);
    const compression = (scrollStop - scrollStart) * (1 - 1 / playbackRate);
    const shown = still && !multicam && !opts['no-trim'] ? Math.min(len, 1.55) : len - compression;
    const sourceAt = (v: number) =>
      v + Math.min(compression, Math.max(0, v - scrollStart) * (playbackRate - 1));
    const outputAt = (v: number) =>
      v - clamp(v - scrollStart, 0, scrollStop - scrollStart) * (1 - 1 / playbackRate);
    trimmed += Math.max(0, len - compression - shown);
    const hold = finite(e.holdMs ?? ('readHoldMs' in step ? step.readHoldMs : 0) ?? 0, 0, 60000) / 1000;
    elapsed += shown + hold;
    const count = Math.round(elapsed * fps) - emitted;
    emitted += count;
    for (let j = 0; j < count; j++)
      emitContent(Math.min(start + sourceAt(Math.min(j / fps, shown)), stop - 0.000001), step.i);
    segments.push({
      step: step.i,
      start,
      end: stop,
      first: before,
      after: frames.length,
      hold,
      playbackRate,
    });
    const locate = (ev: Ev) =>
      clamp(
        before + Math.round(outputAt(ev.t - start) * fps),
        before,
        Math.max(before, frames.length - 1),
      );
    director?.step(step, events, e, before, frames.length, locate);
    const manual = e.zoom === 'auto' ? undefined : e.zoom;
    if (manual === false)
      hints.push({ frame: before, end: frames.length, reset: true, subject: 'wide', step: index });
    if (e.lock || step.action === 'scroll')
      hints.push({
        frame: before,
        end: frames.length,
        lock: true,
        subject: step.action === 'scroll' ? 'scroll' : 'locked',
        step: index,
      });
    // Only the recorded typing interval sounds. Reading holds and title cards stay quiet.
    let typingStart: Ev | undefined;
    for (const ev of events) {
      if (ev.type === 'click') plan.sounds.push({ n: locate(ev), kind: 'click' });
      if (ev.type === 'typing' && ev.state === 'start') typingStart = ev;
      if (ev.type === 'typing' && ev.state === 'end' && typingStart) {
        const duration =
          Math.min(shown, outputAt(ev.t - start)) - Math.max(0, outputAt(typingStart.t - start));
        if (duration > 0)
          plan.sounds.push({ n: locate(typingStart), kind: 'typing', duration: round(duration) });
        typingStart = undefined;
      }
      if (e.lock || manual === false || !['focus', 'result'].includes(ev.type)) continue;
      const click = events.find((a) => a.type === 'click' || a.type === 'drag');
      const z = manual ?? ev.zoom ?? edit.camera?.scale;
      const pair = ev.kind === 'filter' && ev.box && z == null
        ? filterPair(plan, ev.box, ev.field)
        : undefined;
      const box =
        (ev.type === 'result' ? e.resultRegion : e.actionRegion) || e.region || ev.context || pair || ev.box;
      const subject =
        step.action === 'drag'
          ? 'drag'
          : ev.subject || (ev.type === 'result' ? 'result' : ev.context ? 'panel' : 'target');
      if (
        ev.type === 'focus' &&
        events.some((a) => a.type === 'result' && a.subject === 'panel') &&
        !tall &&
        !square &&
        typeof z !== 'number'
      )
        continue;
      let frame = locate(ev);
      if (subject === 'panel' && ev.type === 'result' && click) {
        // DOM events are on the interaction clock. A modal must not cause a
        // camera cut onto the old page before its first composited sample.
        const old = frames[locate(click)]?.file;
        const stop = Math.min(frames.length, frame + Math.ceil(0.38 * fps) + 1);
        // Never round a boundary down into the preceding press state.
        while (frame + 1 < stop && frames[frame].t < ev.t) frame++;
        for (let k = frame; k < stop; k++) {
          if (frames[k].file !== old) { frame = k; break; }
        }
      }
      hints.push({
        step: index,
        frame,
        box,
        fontSize: ev.fontSize,
        subject,
        end: ev.type === 'focus' && click ? locate(click) : frames.length,
        reset: z === false,
        zoom: typeof z === 'number' ? finite(z, 1, 6) : undefined,
      });
    }
    if (e.zoomOut ?? events.some((a) => a.type === 'zoomout')) {
      const last = events.filter((a) => a.type === 'click' || a.type === 'result').at(-1);
      hints.push({
        step: index,
        reset: true,
        subject: 'exit',
        frame: Math.max(
          before,
          last ? locate(last) + 1 : before,
          frames.length - Math.round(fps * 0.8),
        ),
        end: frames.length,
      });
    }
  }
  const contentEnd = frames.length;
  card(cards.outro?.headline, cards.outro?.cta, tpl.outro.duration);
  if (!contentEnd) throw Error('Empty timeline');
  // A panel owns the whole editing interval, including quiet gaps between fields.
  const grouped: Hint[] = [];
  for (const hint of hints) {
    const last = grouped.at(-1);
    if (
      last?.subject === 'panel' &&
      hint.subject === 'panel' &&
      !hint.zoom &&
      !hint.reset &&
      last.box &&
      hint.box &&
      Math.abs(last.box.x - hint.box.x) + Math.abs(last.box.y - hint.box.y) < 4 &&
      Math.abs(last.box.w - hint.box.w) + Math.abs(last.box.h - hint.box.h) < 4
    ) {
      last.end = hint.end;
      if (hint.fontSize) last.fontSize = Math.min(last.fontSize ?? Infinity, hint.fontSize);
    } else grouped.push(hint);
  }
  if (mobile && !grouped.some((h) => h.zoom !== undefined)) plan.wholeDevice = true;
  if (director) director.finish();
  else if (!multicam) direct(plan, grouped, limit);
  for (const [i, c] of capStart.entries()) {
    const end = Math.min(
      capStart[i + 1]?.n ?? contentEnd,
      c.n + Math.ceil(fps * Math.max(2.7, c.s.length / 6, opts.speechDuration?.get(c.s) ?? 0)),
    );
    for (let n = c.n; n < end; n++) if (!frames[n].card) frames[n].caption = c.s;
  }
  for (const cue of plan.sounds.filter((s) => s.kind === 'click')) {
    for (let n = cue.n; n < Math.min(contentEnd, cue.n + fps * 0.35); n++)
      frames[n].pulse = (n - cue.n) / (fps * 0.35);
  }
  // Keep the real pointer and all click times. Fade it only during a reading
  // hold if it would sit directly on top of the verified result.
  if (!mobile) for (const hint of grouped) {
    const b = hint.box;
    if (!b || hint.subject !== 'result') continue;
    for (let i = hint.frame; i < Math.min(hint.end, frames.length); i++) {
      const frame = frames[i], c = frame.cursor;
      if (!c || (frame.pulse != null && !director) || c.x < b.x - 15 || c.x > b.x + b.w ||
          c.y < b.y - 20 || c.y > b.y + b.h) continue;
      const fade = director && hint.end >= contentEnd ? i - hint.frame : Math.min(i - hint.frame, hint.end - i);
      frame.cursorOpacity = 1 - smooth(clamp(fade / (0.15 * fps), 0, 1));
    }
  }
  const maxZ = frames.reduce((z, f) => Math.max(z, f.camera.z), 1);
  const coverage = round(
    frames.reduce(
      (min, f) =>
        f.card
          ? min
          : Math.min(
              min,
              (tl.frames[f.id]?.hd
                ? Math.min(tl.calibration.anchorWidth / vw, tl.calibration.anchorHeight / vh) / pixelScale
                : nativeLimit) / f.camera.z,
            ),
      Infinity,
    ),
  );
  const approxText = round(
    (((16 * (tall ? 390 : width / unit) * ww) / width) * maxZ) / Math.min(vw, (vh * ww) / wh),
  );
  const keyText = plan.decisions.flatMap((d) => d.projectedTextPx == null ? [] : [d.projectedTextPx]);
  const minKeyText = keyText.length ? Math.min(...keyText) : approxText;
  if (minKeyText < 12)
    warnings.push('Projected key text below 12 logical pixels. Review at viewing size.');
  if (coverage < 0.999)
    warnings.push(
      'Upscaling: source covers ' +
        Math.round(coverage * 100) +
        '% of peak crop. Use a higher resolution or lower zoom.',
    );
  if (unit === 2 && coverage < 0.999 && !opts['allow-upscale'])
    throw Error('Insufficient source pixels for 4K. Select 1080p or explicitly allow upscaling.');
  if (tl.mode !== 'native' && fps === 60)
    warnings.push('60 fps composition. Source has variable cadence.');
  const scroll = tl.events.filter((e) => e.type === 'scroll-sample');
  const percentile = (list: number[]) =>
    list.length ? round(list.sort((a, b) => a - b)[Math.ceil(0.95 * list.length) - 1]) : null;
  const gaps = scroll
    .slice(1)
    .flatMap((e, i) => (e.step === scroll[i].step ? [1000 * (e.t - scroll[i].t)] : []));
  const rawGaps: number[] = [],
    effectiveGaps: number[] = [];
  for (const seg of segments) {
    const active = scroll.filter((e) => e.step === seg.step);
    if (active.length < 2) continue;
    const times = tl.frames.filter((f) => f.t >= active[0].t && f.t <= active.at(-1)!.t && !f.hd);
    for (let i = 1; i < times.length; i++) {
      const dt = (times[i].t - times[i - 1].t) * 1000;
      rawGaps.push(dt);
      effectiveGaps.push(dt / seg.playbackRate);
    }
  }
  const outputGap = percentile(effectiveGaps);
  if (outputGap && outputGap > (1000 / fps) * 1.2)
    warnings.push('Scroll samples too far apart on delivery clock');
  plan.stats = {
    segments,
    coverage,
    estimatedMaxTextPx: approxText,
    ...(tall ? { estimatedMinKeyTextPx: minKeyText } : {}),
    maxZ: round(maxZ),
    trimmedSec: round(trimmed),
    frames: frames.length,
    duration: round(frames.length / fps),
    pageGapP95Ms: percentile(gaps),
    captureGapP95Ms: percentile(rawGaps),
    scrollGapP95: outputGap,
    sourceSamples: tl.frames.length,
    readingHoldsMs: tl.steps.reduce((sum, s) => sum + (s.readHoldMs ?? 0), 0),
  };
  if (multicam) {
    // Motion and result coordinates refer to the already composited feed.
    // Only time mapping changes when re-exporting with holds or a new fps.
    const index = (t: number) => {
      const segment = segments.find(s => t < s.end);
      return segment ? clamp(segment.first + Math.round((t - segment.start) * fps),
        segment.first, segment.after - 1) : frames.length;
    };
    const sourceFps = finite(tl.meta.multicamFps ?? fps, 1, 240);
    plan.multicamMotion = (tl.meta.multicamMotion ?? []).map(([a, b]: [number, number]) =>
      [index(a / sourceFps), index(b / sourceFps)]);
    const mapped = (n: number) => Math.min(index(n / sourceFps), contentEnd - 1);
    plan.checks = tl.meta.multicamChecks?.map((c: Check) => ({
      ...c, at: mapped(c.at), before: c.before == null ? undefined : mapped(c.before),
    })) ?? tl.events.flatMap(e => e.type === 'result' && e.box
      ? [{ kind: 'result', step: e.step, at: Math.min(index(e.t), contentEnd - 1), box: e.box }] : []);
  } else plan.checks = inspections(plan, tl);
  return plan;
}
