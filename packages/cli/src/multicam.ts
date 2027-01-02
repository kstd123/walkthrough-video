import fs from 'node:fs';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { type Box, type Ev, type Options, type Timeline, mkdir, read, root, round } from './common.ts';
import { loadSource, safeMedia } from './media.ts';
import { masksAt, seal } from './source.ts';
import { renderer } from './render.ts';
import { compile } from './plan.ts';
import { publicCopy } from './privacy.mjs';
import type { MultiJob, Receiver } from './multicam-film.ts';
import { projectedBox, type Check } from './visual.ts';
import { quality } from './quality.ts';
import {
  framing, primaryAt, receiverAt, movement, project, schedule, showTime, stage, type View, type Schedule,
} from './multicam-layout.ts';

// Internal capture receipts. Never accept paths, clocks, or coordinates for
// supposedly observed results directly from an untrusted action plan.
export type MultiTrack = {
  dir: string;
  platform: 'web' | 'ios' | 'android';
  epochMs?: number;
  trigger?: number;
  response?: number;
  box?: Box;
};
const input = (e: Ev) => ['click', 'key', 'typing', 'drag'].includes(e.type);
const validBox = (b: Box | undefined, view: View): b is Box =>
  !!b && [b.x, b.y, b.w, b.h].every(Number.isFinite) && b.x >= 0 && b.y >= 0 &&
  b.w > 0 && b.h > 0 && b.x + b.w <= view.width + 1 && b.y + b.h <= view.height + 1;

function source(track: MultiTrack) {
  const { tl } = loadSource(track.dir);
  if (tl.meta.multicam || !tl.privacy.enabled || !tl.privacy.samples.length ||
      !tl.calibration.distinctFiles || !Number.isFinite(tl.duration) || tl.duration <= 0 || tl.duration > 180)
    throw Error('Expected an original, complete privacy-sealed capture under three minutes');
  if (track.platform === 'web' ? tl.mode === 'mobile'
    : !['ios', 'android'].includes(track.platform) || tl.mode !== 'mobile' || tl.calibration.platform !== track.platform)
    throw Error('Track label conflicts with native or browser capture evidence');
  const { width, height } = tl.viewport;
  const view = { width, height, pixelWidth: tl.capture.width, pixelHeight: tl.capture.height };
  if (Object.values(view).some(n => !Number.isFinite(n) || n < 1 || n > 16384))
    throw Error('Invalid screen dimensions');
  const epoch = track.epochMs ?? tl.calibration.epochMs;
  if (typeof epoch !== 'number' || !Number.isFinite(epoch) || epoch <= 0)
    throw Error('Missing host clock for synchronized capture');
  for (const [i, frame] of tl.frames.entries()) {
    if (!Number.isFinite(frame.t) || frame.t < 0 || (i && frame.t < tl.frames[i - 1].t))
      throw Error('Unordered or missing frame PTS');
    masksAt(tl, frame.t);
  }
  const label = track.platform === 'web'
    ? 'Web · ' + Math.round(width) + ' × ' + Math.round(height)
    : track.platform === 'ios'
      ? tl.calibration.physical ? 'iOS' : 'iOS Simulator'
      : tl.calibration.physical ? 'Android' : 'Android Emulator';
  return { tl, epoch, view, track, label };
}
type Source = ReturnType<typeof source>;

function receiver(src: Source, first: Source, trigger: number): Receiver {
  const { track, tl, view, label } = src;
  const offset = (src.epoch - first.epoch) / 1000;
  const event = tl.events.find(e => e.type === 'result' && e.box &&
    (track.response == null || Math.abs(e.t - track.response) <= 0.001));
  const response = track.response ?? event?.t;
  const box = track.box ?? event?.box;
  if (!Number.isFinite(response) || response == null || response > tl.duration ||
      !validBox(box, view) || !event?.box ||
      ['x', 'y', 'w', 'h'].some(k =>
        Math.abs(box[k as keyof Box] - event.box![k as keyof Box]) > 1))
    throw Error('No matching visible response recorded for ' + label);
  if (tl.frames[0].t + offset >= trigger || response + offset < trigger)
    throw Error('Receiving capture needs a baseline before the trigger and a result after it');
  if (masksAt(tl, response).some(b =>
    b.x <= box.x && b.y <= box.y && b.x + b.w >= box.x + box.w && b.y + b.h >= box.y + box.h))
    throw Error('Receiver result would be hidden by a privacy mask');
  const taps = tl.events.filter(e => e.type === 'click' && e.t >= response).map(e => {
    if (e.x == null || e.y == null || !Number.isFinite(e.x + e.y) ||
        e.x < 0 || e.y < 0 || e.x > view.width || e.y > view.height || e.t > tl.duration)
      throw Error('Invalid follow-up click');
    return { x: e.x, y: e.y, t: e.t };
  });
  const details = taps.map((tap, i) => {
    const result = tl.events.find(e => e.type === 'result' && e.t > tap.t && e.t < (taps[i+1]?.t ?? Infinity));
    if (!result || !validBox(result.box, view)) throw Error('Missing receiver follow-up result');
    return { action: tap.t, response: result.t, box: result.box };
  });
  return {
    ...view, label, offset, response, box, taps, details, native: track.platform !== 'web',
    samples: tl.frames.map(({ t, file }) => ({ t, file })),
  };
}

function sounds(sources: Source[], s: Schedule, steps: Timeline['steps'], receivers: Receiver[]) {
  const events: Ev[] = [];
  for (const [i, { tl }] of sources.entries()) {
    const r = receivers[i - 1];
    const mapped = (t: number) => showTime(s, t + (r?.offset ?? 0), !!i);
    for (const e of tl.events) {
      if (!input(e) || (r && e.t < r.response)) continue;
      const t = mapped(e.t), step = steps.findLastIndex(a => a.t <= t);
      if (step < 0 || t >= steps.at(-1)!.end || (!r && t > s.panStart)) continue;
      if (e.type === 'typing') {
        events.push({ t, step, type: 'typing', state: e.state });
      } else if (e.type === 'key') {
        events.push({ t, step, type: 'typing', state: 'start' },
          { t: round(t + 0.058), step, type: 'typing', state: 'end' });
      } else if (e.type === 'click' || (e.type === 'drag' && e.state === 'start' &&
          !tl.events.some(c => c.type === 'click' && c.step === e.step)))
        events.push({ t, step, type: 'click' });
    }
  }
  return events;
}

// Store only geometry and frame indices. A step number is local to a
// capture, so two simultaneous receipts stay distinguishable by track.
function projections(job: MultiJob, sources: Source[]) {
  const { primary, receivers, schedule: s, layout } = job;
  const original = sources[0].tl;
  const audit = quality(primary, original).director;
  if (!audit?.passed) throw Error('Primary framing failed: ' + (audit?.failures.join(', ') ?? 'no audit'));
  const checks: Check[] = [];
  const mapPrimary = (frame: number) => Math.ceil(s.lead * s.fps - 1e-5) + frame;
  const primaryBox = (check: Check, at: number) => {
    const t = at / s.fps;
    const { index, f } = primaryAt(primary, s, t);
    const win = stage(layout, s, t)[0];
    const b = projectedBox({ ...primary, win }, check, f);
    if (b.visible < 0.97 || index !== check.at || (check.kind === 'tap' && (!f.cursor || !f.cursorOpacity)))
      throw Error('Missing or clipped primary ' + check.kind);
    return { x: b.x, y: b.y, w: b.w, h: b.h };
  };
  for (const c of primary.checks ?? []) {
    if (c.kind === 'response') continue;
    const at = mapPrimary(c.at);
    const before = c.effect && c.before != null ? mapPrimary(c.before) : undefined;
    const beforeBox = before != null ? primaryBox({ ...c, at: c.before! }, before) : undefined;
    checks.push({ ...c, track: 0, at, box: primaryBox(c, at), before, beforeBox });
  }
  for (const [i, r] of receivers.entries()) {
    const track = i + 1;
    const { tl } = sources[track];
    for (const e of tl.events) {
      if (!['click', 'result'].includes(e.type)) continue;
      if (e.t < r.response || e.t > tl.duration || !Number.isFinite(e.t))
        throw Error('Unexpected receiver action time');
      const tap = e.type === 'click';
      const b = tap ? { x: e.x! - 4, y: e.y! - 4, w: 8, h: 8 } : e.box;
      if (!validBox(b, r)) throw Error('Missing receiver check geometry');
      const time = showTime(s, e.t + r.offset, true);
      const next = r.taps.find(a => a.t > e.t);
      const deadline = next ? showTime(s, next.t + r.offset, true) - 1 / s.fps : Infinity;
      const at = Math.ceil((tap ? time : Math.min(time + 0.32, deadline)) * s.fps);
      const t = at / s.fps;
      if (t < time || t >= s.returnStart) throw Error('Missing readable receiver frame');
      const win = stage(layout, s, t)[track];
      const layer = receiverAt(r, s, win, t);
      const box = project(r, layer.image, b);
      if (box.x < win.x - 0.01 || box.y < win.y - 0.01 ||
          box.x + box.w > win.x + win.w + 0.01 || box.y + box.h > win.y + win.h + 0.01)
        throw Error('Receiver action or result clipped by its window');
      const target = tl.events.find(a => a.type === 'focus' && a.step === e.step)?.box ?? r.box;
      const validHit = tap ? !!layer.touch && layer.touch.t === e.t &&
        e.x! >= target.x && e.x! <= target.x + target.w &&
        e.y! >= target.y && e.y! <= target.y + target.h : undefined;
      if (validHit === false) throw Error('Unverified receiver tap');
      if (masksAt(tl, e.t).some(m => m.x <= b.x && m.y <= b.y &&
          m.x + m.w >= b.x + b.w && m.y + m.h >= b.y + b.h))
        throw Error('Receiver inspection hidden by privacy mask');
      checks.push({ track, step: e.step, at, kind: tap ? 'tap' : 'result', box, validHit });
    }
  }
  for (const [track, { tl }] of sources.entries()) {
    for (const kind of ['tap', 'result']) {
      const expected = tl.events.filter(e => e.type === (kind === 'tap' ? 'click' : 'result')).length;
      if (checks.filter(c => c.track === track && (kind === 'tap') === (c.kind === 'tap')).length !== expected)
        throw Error('Incomplete ' + kind + ' geometry on track ' + track);
    }
  }
  const drags = audit.drags.map(d => ({ ...d, first: mapPrimary(d.first), last: mapPrimary(d.last) }));
  return { checks, drags };
}

export function planMulticam(tracks: MultiTrack[], opts: Options = {}) {
  if (![2, 3].includes(tracks.length)) throw Error('Expected two or three independent captures');
  if ((opts.aspect && opts.aspect !== '16:9') || (opts.quality && opts.quality !== '1080p'))
    throw Error('Cross-screen composition currently requires 16:9 at 1080p');
  const sources = tracks.map(source);
  if (new Set(sources.map(s => s.tl.captureId)).size !== tracks.length)
    throw Error('A second view must come from a distinct capture');
  const labels = sources.map(s => s.label);
  for (const [i, src] of sources.entries()) {
    if (labels.filter(s => s === src.label).length > 1) src.label += '  /  ' + (i + 1);
  }
  const first = sources[0], tl = first.tl;
  const inputs = tl.events.filter(input);
  const trigger = tracks[0].trigger ?? inputs.at(-1)?.t;
  if (trigger == null || !inputs.some(e => Math.abs(e.t - trigger) <= 0.001) || trigger > tl.duration)
    throw Error('Missing recorded initiating action');
  const receivers = sources.slice(1).map(src => receiver(src, first, trigger));
  const arrivals = receivers.map((r, i) => {
    const latest = sources[i + 1].tl.events.findLast(e => input(e) || e.type === 'result');
    return {
      response: r.response + r.offset,
      tap: r.taps.length ? r.taps[0].t + r.offset : undefined,
      last: Math.max(r.response, latest?.t ?? 0, r.taps.at(-1)?.t ?? 0) + r.offset,
    };
  });
  // Do not leave the sending screen before its own confirmation is visible.
  const ready = tl.events.findLast(e => e.type === 'result' && e.t >= trigger && e.box)?.t;
  if (ready == null || ready > tl.duration) throw Error('Missing primary confirmation after initiating action');
  const s = schedule(trigger, inputs[0].t, arrivals, Number(opts.fps ?? 60), ready);
  const template = opts.template ?? 'dark-devtool';
  if (!/^[a-z0-9-]+$/.test(template)) throw Error('Expected a single template');
  const tpl = read(path.join(root, 'templates', template + '.json'));
  const title = publicCopy(tl.meta.title || '', {}, '');
  // All source clocks remain untrimmed. Presentation holds live on the shared
  // compositor clock. Captions and input text never travel between streams.
  const primary = compile({
    ...tl, steps: tl.steps.map(a => ({ ...a, readHoldMs: 0 })),
    events: tl.events.filter(e => e.type !== 'caption').map(e =>
      e.type === 'scroll' ? { ...e, playbackRate: 1 } : e),
  }, {}, tpl, {
    aspect: '16:9', fps: s.fps, 'no-cards': true, 'no-trim': true, brandData: { name: title },
  });
  const layout = framing(sources.map(a => a.view), primary.win);
  const job: MultiJob = { primary, label: first.label, trigger, receivers, schedule: s, layout };
  const duration = s.frames / s.fps;
  const times = [0, s.panStart, s.panEnd, s.returnStart, s.returnEnd].map(t => Math.round(t * s.fps) / s.fps);
  const steps = times.map((t, i) => ({
    t, end: times[i + 1] ?? duration, i, ok: true, id: 'view-' + i, action: 'wait',
  }));
  const events = sounds(sources, s, steps, receivers);
  const { checks, drags } = projections(job, sources);
  const clicks = events.filter(e => e.type === 'click');
  for (const c of checks) {
    const t = c.at / s.fps;
    if (c.kind === 'tap') {
      const event = clicks.shift();
      if (!event || Math.abs(event.t - t) > 2 / s.fps) throw Error('Tap geometry lost its audio cue');
      event.box = c.box;
    } else events.push({ type: 'result', step: steps.findLastIndex(a => a.t <= t), subject: 'result', t, box: c.box });
  }
  if (clicks.length) throw Error('Missing projected tap');
  const size = { width: primary.width, height: primary.height };
  const composite: Timeline = {
    captureId: randomUUID(), mode: 'standard', viewport: size, capture: size, duration,
    privacy: { enabled: true, samples: [] }, frames: [], steps, events: events.sort((a, b) => a.t - b.t),
    warnings: sources.flatMap(a => a.tl.warnings.map(w => a.label + ' — ' + w)),
    calibration: {
      source: 'Synchronized sealed captures',
      timing: 'Shared host clock with editorial holds. Playback delays are not measured network latency.',
      schedule: s,
      inputs: sources.map((a, i) => ({
        captureId: a.tl.captureId, mode: a.tl.mode, platform: a.track.platform, label: a.label,
        offset: (a.epoch - first.epoch) / 1000,
        ...(i ? { response: receivers[i - 1].response, firstShown: showTime(s, arrivals[i - 1].response, true) }
          : { trigger, firstShown: showTime(s, trigger, false) }),
      })),
    },
    meta: { title, lang: opts.locale ?? tl.meta.lang, multicam: true, multicamFps: s.fps,
      multicamMotion: movement(layout, s), multicamChecks: checks, multicamDrags: drags },
  };
  return { job, composite, board: { title, lang: composite.meta.lang, steps: steps.map(({ action, id }) => ({ id, action })) } };
}

export async function composeMulticam(tracks: MultiTrack[], dir: string, opts: Options = {}) {
  const { job, composite: tl, board } = planMulticam(tracks, opts);
  const files = new Map<string, string>();
  for (const [i, stream] of [job.primary.frames, ...job.receivers.map(r => r.samples)].entries()) {
    for (const name of new Set(stream.map(f => f.file)))
      files.set('source/' + i + '/' + name, safeMedia(tracks[i].dir, name));
  }
  mkdir(dir);
  const raw = path.join(dir, 'private');
  if (['safe', 'timeline.json', 'private'].some(name => fs.existsSync(path.join(dir, name))))
    throw Error('Use a fresh output directory for the composition');
  fs.mkdirSync(raw, { mode: 0o700 });
  const { files: names, receipts } = await renderer(raw, files,
    page => page.evaluate(input => window.renderer.multicam(input), job), undefined, 'multicam');
  if (names.length !== job.schedule.frames || receipts.length !== job.receivers.length)
    throw Error('Incomplete rendered composition');
  tl.calibration.visualEvidence = receipts;
  tl.frames = names.map((file, idx) => ({ idx, file, t: round(idx / job.schedule.fps) }));
  // Every layer is loaded exclusively through safeMedia. The generated canvas
  // adds only geometry and standard platform names, so it has no further masks.
  tl.privacy.samples = tl.frames.map(({ t }) => ({ t, boxes: [] }));
  await seal(dir, tl);
  for (const name of new Set(names)) fs.unlinkSync(path.join(raw, name));
  fs.rmdirSync(raw);
  return { tl, board };
}
