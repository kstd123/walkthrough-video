import fs from 'node:fs';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { type Box, type Timeline, type Sample, type Ev, round, hash, mkdir } from '../common.ts';
import { extractMobileMovie } from '../render.ts';
import { seal } from '../source.ts';
import type { MobileDecode } from './decode.ts';
import type { Footage } from './devices.ts';
import type { Instruction, Story, Platform } from './plan.ts';

// Passive observations originate only from the simulator driver. They are
// never accepted as instructions in an externally supplied mobile story.
export type CapturedStory = Omit<Story, 'steps'> & {
  steps: (Instruction | {action: 'observe'; caption?: never})[];
};

export function mobileRequest(movie: Footage, board: CapturedStory, fps: number): MobileDecode {
  const { width, height, offset, duration, receipts } = movie;
  if (
    ![width, height, duration, offset].every(Number.isFinite) ||
    width < 150 ||
    height < 150 ||
    offset < 0 ||
    offset > 120 ||
    duration <= 0 ||
    duration > 130 ||
    ![30, 60].includes(fps) ||
    receipts.length !== board.steps.length ||
    !receipts.length
  )
    throw Error('Incomplete or invalid device recording');
  const normalize = (r: Box) => {
    if (
      ![r.x, r.y, r.w, r.h].every(Number.isFinite) ||
      r.x < 0 ||
      r.y < 0 ||
      r.w <= 0 ||
      r.h <= 0 ||
      r.x + r.w > width + 1 ||
      r.y + r.h > height + 1
    )
      throw Error('Mobile UI geometry is outside the recorded screen');
    return { x: r.x / width, y: r.y / height, w: r.w / width, h: r.h / height };
  };
  const checks = receipts.map((r, i) => {
    const until = r.until ?? r.action;
    if (
      ![r.start, r.action, r.end, until].every(Number.isFinite) ||
      r.start < (receipts[i - 1]?.end ?? 0) ||
      r.action < r.start ||
      until < r.action ||
      r.end < until ||
      r.end > duration ||
      r.action >= duration
    )
      throw Error('Invalid mobile event order');
    normalize(r.target);
    const area = normalize(r.result);
    if (
      board.masks.some(
        (b) =>
          b.x <= area.x && b.y <= area.y && b.x + b.w >= area.x + area.w && b.y + b.h >= area.y + area.h,
      )
    )
      throw Error('Result would be hidden by a privacy mask');
    return { action: r.action, end: r.end, area,
      ...(board.steps[i].action === 'observe' ? { passive: true } : {}) };
  });
  return { offset, duration, width, height, fps, checks, masks: board.masks };
}

export function mobileTimeline(
  movie: Footage,
  board: CapturedStory,
  platform: Platform,
  physical: boolean,
  decoded: {
    frames: Sample[];
    width: number;
    height: number;
    sourceSamples: number;
    bytes: number;
    changed: number[];
    onsets?: (number | undefined)[];
    codec: string | null;
  },
): Timeline {
  // Work in logical display points so the camera sees the same subject on a
  // 3x iPhone and a device reporting physical pixels through UI Automator.
  const scale = 390 / Math.min(movie.width, movie.height);
  const viewport = { width: movie.width * scale, height: movie.height * scale };
  const box = (r: Box) => ({ x: r.x * scale, y: r.y * scale, w: r.w * scale, h: r.h * scale });
  const events: Ev[] = [];
  const steps = movie.receipts.map((r, i) => {
    const s = board.steps[i],
      target = box(r.target),
      result = box(r.result);
    const xy = { x: target.x + target.w / 2, y: target.y + target.h / 2 };
    const emit = (type: string, t: number, details: Partial<Ev> = {}) =>
      events.push({ type, t: round(t), step: i, ...details });
    if (s.action === 'observe') {
      const onset = decoded.onsets?.[i];
      if (i !== 0 || onset == null || !Number.isFinite(onset) || onset < r.action || onset > r.end + 0.35)
        throw Error('Missing or late pixel evidence for passive device observation');
      emit('result', onset, { box: result, subject: 'result', fontSize: 17 });
      return { i, id: 'mobile-observe', action: 'observe', t: 0, end: round(r.end), ok: true };
    }
    const focus = Math.max(i ? r.start : 0, r.action - 0.62);
    if (s.caption) emit('caption', focus, { text: s.caption });
    emit('focus', focus, { box: target, subject: s.action === 'swipe' ? 'drag' : 'target', fontSize: 17 });
    if (s.action === 'swipe') {
      const end = Math.min(r.end, r.until ?? r.action + 0.5);
      const dx = s.direction === 'left' ? -target.w * 0.3 : s.direction === 'right' ? target.w * 0.3 : 0;
      const dy = s.direction === 'up' ? -target.h * 0.3 : s.direction === 'down' ? target.h * 0.3 : 0;
      emit('drag', r.action, { box: target });
      for (let k = 0; k <= 30; k++) {
        const p = k / 30;
        emit('cursor', r.action + p * (end - r.action), {
          state: 'swipe',
          x: xy.x + dx * (2 * p - 1),
          y: xy.y + dy * (2 * p - 1),
        });
      }
    } else {
      emit('cursor', r.action, { ...xy, state: 'tap' });
      emit('click', r.action, xy);
      if (s.action === 'type') {
        emit('typing', r.action, { state: 'start' });
        emit('typing', r.until ?? r.end, { state: 'end' });
      }
    }
    // UI Automator can return much later than the animation. Use the
    // changed region to lead the camera, retaining the assertion time.
    const onset = decoded.onsets?.[i] ?? r.end;
    const showResult = Math.min(r.end, Math.max(onset, r.action + 0.18, r.until ?? r.action));
    emit('result', showResult, { box: result, subject: 'result', fontSize: 17 });
    return {
      i,
      id: 'mobile-' + i + '-' + hash(JSON.stringify(s)).slice(0, 12),
      action: s.action === 'tap' ? 'click' : s.action === 'swipe' ? 'drag' : 'type',
      t: round(i ? r.start : 0),
      end: round(r.end),
      ok: true,
    };
  });
  return {
    mode: 'mobile',
    captureId: randomUUID(),
    duration: movie.duration,
    viewport,
    capture: { width: decoded.width, height: decoded.height },
    frames: decoded.frames,
    events,
    steps,
    calibration: {
      ...(movie.epochMs != null ? {epochMs: movie.epochMs} : {}),
      platform,
      physical,
      provider: movie.provider,
      timing: movie.timing,
      sourceCodec: decoded.codec,
      offsetSeconds: movie.offset,
      sourceSamples: decoded.sourceSamples,
      sourceSeconds: movie.duration,
      retainedSamples: decoded.frames.length,
      onsets: decoded.onsets,
      assertionTimes: movie.receipts.map((r) => r.end),
      changedPixels: decoded.changed,
      maskCount: board.masks.length,
      actionTimeBasis: board.steps[0].action === 'observe' ? 'observer armed, then decoded result onset'
        : 'automation dispatch, not a hardware touch timestamp',
    },
    meta: { title: board.title },
    warnings: [],
    // The isolated decoder has already burned normalized masks into every
    // exported bitmap. No extra host-side selectors need evaluating.
    privacy: { enabled: true, samples: decoded.frames.map((f) => ({ t: f.t, boxes: [] })) },
  };
}

export async function importMobile(
  dir: string,
  movie: Footage,
  board: CapturedStory,
  platform: Platform,
  physical: boolean,
  fps: number,
  signal?: AbortSignal,
  locale?: string,
) {
  const request = mobileRequest(movie, board, fps);
  if (movie.initial) {
    const image = fs.lstatSync(movie.initial);
    if (
      !image.isFile() ||
      image.size > 48 * 1024 ** 2 ||
      path.dirname(fs.realpathSync(movie.initial)) !== path.dirname(fs.realpathSync(movie.file))
    )
      throw Error('Invalid initial app frame');
    request.initial = true;
  }
  const size = fs.lstatSync(movie.file);
  if (!size.isFile() || !size.size || size.size > 1024 ** 3) throw Error('Invalid mobile source');
  const raw = mkdir(path.join(dir, 'private'));
  try {
    signal?.throwIfAborted();
    const decoded = await extractMobileMovie(movie.file, raw, request, signal, movie.initial);
    signal?.throwIfAborted();
    const tl = mobileTimeline(movie, board, platform, physical, decoded);
    if (locale) tl.meta.lang = locale;
    await seal(dir, tl);
    return tl;
  } finally {
    fs.rmSync(raw, { recursive: true, force: true });
  }
}
