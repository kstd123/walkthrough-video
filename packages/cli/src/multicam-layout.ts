import type { Receiver } from './multicam-film.ts';
import type { Plan } from './plan.ts';
import type { Box } from './common.ts';
import { clamp, round } from './math.ts';
import { smooth } from './plan.ts';

export type View = {
  width: number;
  height: number;
  pixelWidth: number;
  pixelHeight: number;
};

export type Arrival = {
  // In seconds, referenced to the start of the initiating capture.
  response: number;
  tap?: number;
  last?: number;
};

// Two shared clocks, not one slip per device. Preserve real differences between
// recipients. Freeze the receiving group together for the camera move and, if
// necessary, for a reading pause before the first follow-up gesture.
export function schedule(trigger: number, firstInput: number, arrivals: Arrival[], fps: number, ready = trigger) {
  if (![30, 60].includes(fps) || ![trigger, firstInput, ready].every(Number.isFinite) || ready < trigger ||
      trigger < 0 || firstInput < 0 || firstInput > trigger || ![1, 2].includes(arrivals.length))
    throw Error('Expected a measured trigger and one or two recipients');
  for (const a of arrivals) {
    if (!Number.isFinite(a.response) || a.response < trigger ||
        (a.tap != null && (!Number.isFinite(a.tap) || a.tap < a.response)) ||
        (a.last != null && (!Number.isFinite(a.last) || a.last < (a.tap ?? a.response))))
      throw Error('A response or follow-up predates its trigger');
  }
  const lead = round(Math.max(0, 1.25 - firstInput, 2.55 - trigger));
  const panStart = lead + ready + 0.48;
  const panEnd = panStart + 1.96;
  const delay = round(panEnd + 0.52 - lead - trigger);
  const tap = Math.min(...arrivals.map(a => a.tap ?? Infinity));
  const latest = Math.max(...arrivals.map(a => a.response));
  // A tap can precede a second screen's response. Hold after the most
  // recent response that was actually visible at the time of that tap.
  const preceding = Math.max(...arrivals.map(a => a.response).filter(t => t < tap));
  const freeze = Number.isFinite(tap + preceding) ? (preceding + tap) / 2 : 0;
  const pause = freeze ? Math.max(0, 1.42 - (tap - preceding)) : 0;
  const last = Math.max(...arrivals.map(a => a.last ?? a.tap ?? a.response));
  const returnStart = lead + delay + pause + Math.max(latest + 2.9, last + 1.32);
  const returnEnd = returnStart + 1.8;
  const frames = Math.ceil((returnEnd + 2.12) * fps);
  if (frames > fps * 180) throw Error('Cross-screen take exceeds three minutes. Check host clocks.');
  return { lead, ready, panStart, panEnd, delay, freeze, pause, returnStart, returnEnd, frames, fps };
}
export type Schedule = ReturnType<typeof schedule>;

export function showTime(s: Schedule, host: number, receiver: boolean) {
  return round(host + s.lead + (receiver ? s.delay + (host > s.freeze ? s.pause : 0) : 0));
}
export function hostTime(s: Schedule, t: number, receiver: boolean) {
  if (!receiver) return t - s.lead;
  const u = t - s.lead - s.delay;
  return u - clamp(u - s.freeze, 0, s.pause);
}

export const ramp = (a: number, b: number, t: number) => smooth(clamp((t - a) / (b - a), 0, 1));
const mix = (a: number, b: number, t: number) => a + (b - a) * t;
function tween(a: Box, b: Box, u: number): Box {
  return { x: mix(a.x, b.x, u), y: mix(a.y, b.y, u), w: mix(a.w, b.w, u), h: mix(a.h, b.h, u) };
}

function fit(v: View, cx: number, cy: number, maxW: number, maxH: number): Box {
  const k = Math.min(maxW / v.width, maxH / v.height, v.pixelWidth / v.width, v.pixelHeight / v.height);
  const w = v.width * k, h = v.height * k;
  return { x: cx - w / 2, y: cy - h / 2, w, h };
}

function row(views: View[]): Box[] {
  const gap = 65, total = 1760 - gap * (views.length - 1);
  const height = Math.min(820, total / views.reduce((sum, v) => sum + v.width / v.height, 0));
  const sizes = views.map(v => fit(v, 0, 0, total, height));
  let x = (total - sizes.reduce((sum, v) => sum + v.w, 0)) / 2 + 80;
  return sizes.map(b => {
    const box = { ...b, x, y: 568 - b.h / 2 };
    x += box.w + gap;
    return box;
  });
}

// The recording aspect determines the layout. A receiver can be another wide
// desktop window, a narrow browser, a tablet, or a portrait mobile capture.
export function framing(views: View[], opening: Box) {
  const receivers = row(views.slice(1));
  // Keep the same left-to-right order in every pose. Interpolating the
  // gaps then cannot make two recordings pass through each other.
  const together = row(views);
  return { opening, receivers, together };
}
export type Layout = ReturnType<typeof framing>;
export function stage(layout: Layout, s: Schedule, t: number) {
  const pan = ramp(s.panStart, s.panEnd, t), out = ramp(s.returnStart, s.returnEnd, t);
  const { opening, receivers, together } = layout;
  return together.map((end, i) => {
    const target = receivers[i - 1];
    const shot = i
      ? tween({ ...target, x: target.x + 1920 }, target, pan)
      : tween(opening, { ...opening, x: -opening.w - 98 }, pan);
    return tween(shot, end, out);
  });
}

// Peak magnification is bounded by source density and by the entire measured
// result. The transform always covers the destination without blank edges.
export function crop(view: View, win: Box, box: Box, amount: number) {
  const native = Math.min(view.pixelWidth / win.w, view.pixelHeight / win.h);
  const fit = 0.87 * Math.min(view.width / box.w, view.height / box.h);
  const peak = Math.max(1, Math.min(native, 1.36, fit));
  const scale = mix(1, peak, amount);
  const w = win.w * scale, h = win.h * scale;
  const dx = (box.x + box.w / 2) / view.width, dy = (box.y + box.h / 2) / view.height;
  // Fit the final view once and interpolate the translation with the zoom.
  // Clamping a moving center per frame introduces a visible speed change.
  const x = win.x + amount * win.w * clamp(0.5 - dx * peak, 1 - peak, 0);
  const y = win.y + amount * win.h * clamp(0.5 - dy * peak, 1 - peak, 0);
  return { x, y, w, h };
}
export function project(view: View, image: Box, b: Box): Box {
  return {
    x: image.x + image.w * b.x / view.width,
    y: image.y + image.h * b.y / view.height,
    w: image.w * b.w / view.width,
    h: image.h * b.h / view.height,
  };
}

// Tell the final decoder which ranges should actually be moving. Ignore the
// subpixel endpoints of each ease, off-screen windows, and editorial holds.
export function movement(layout: Layout, s: Schedule): [number, number][] {
  const result: [number, number][] = [];
  let previous = stage(layout, s, 0);
  for (let n = 1; n < s.frames; n++) {
    const current = stage(layout, s, n / s.fps);
    if (current.some((b, i) => b.x + b.w > 150 && b.x < 1770 &&
        Math.max(Math.abs(b.x - previous[i].x), Math.abs(b.w - previous[i].w)) > 2)) {
      const latest = result.at(-1);
      if (latest && latest[1] === n) latest[1]++;
      else result.push([n, n + 1]);
    }
    previous = current;
  }
  return result.filter(([a, b]) => b - a > 4);
}

// Decode by PTS, not by frame index. A still browser can legitimately hold
// the previous bitmap for many animation frames.
export function sample(r: Receiver, local: number) {
  let a = 0, b = r.samples.length;
  while (b - a > 1) {
    const k = (a + b) >> 1;
    if (r.samples[k].t <= local) a = k;
    else b = k;
  }
  return r.samples[a];
}

// The painter and the delivery checks must use the same pose at the same
// output frame, including the shared pause between arrival and a detail tap.
export function primaryAt(p: Plan, s: Schedule, t: number) {
  const index = clamp(Math.floor(hostTime(s, t, false) * s.fps + 0.00001), 0, p.frames.length - 1);
  const source = p.frames[index];
  const away = ramp(s.panStart - 0.38, s.panStart + 0.45, t);

  const f = {
    ...source,
    shortcut: source.shortcut && {
      ...source.shortcut,
      alpha: source.shortcut.alpha * (1 - away),
    },
    camera: {
      x: source.camera.x * (1 - away) + (p.vw / 2) * away,
      y: source.camera.y * (1 - away) + (p.vh / 2) * away,
      z: 1 + (source.camera.z - 1) * (1 - away),
    },
    cursorOpacity: (source.cursorOpacity ?? 1) * (1 - away),
  };
  return { index, f };
}

export function receiverAt(r: Receiver, s: Schedule, win: Box, t: number) {
  const time = hostTime(s, t, true) - r.offset;
  const file = sample(r, time).file;
  const arrival = showTime(s, r.response + r.offset, true);
  const focus = ramp(arrival - 0.62, arrival + 0.29, t) *
    (1 - ramp(arrival + 1.1, Math.min(s.returnStart, arrival + 2.04), t));
  const tap = r.taps.findLast(tap => tap.t <= time && time - tap.t < 0.45);
  const touch = tap && { ...tap, age: (time - tap.t) / 0.45 };
  const pulse = clamp((t - arrival) / 0.93, 0, 1);
  return { win, image: crop(r, win, r.box, focus), file, pulse, touch };
}
