import fs from 'node:fs';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { spawn } from 'node:child_process';
import { createInterface } from 'node:readline';
import type { Page } from 'playwright';
import sharp from 'sharp';
import {
  hash,
  mkdir,
  native,
  read,
  round,
  wait,
  clamp,
  save,
  type Sample,
  type Timeline,
  type Box,
} from './common.ts';

// JPEG callbacks may arrive out of presentation order. Keep each filename
// paired with its original timestamp. The first callback fixed the action clock.
export function indexStandardFrames(tl: Timeline, anchors: Pick<Sample, 't' | 'file'>[] = []) {
  if (tl.mode !== 'standard') throw Error('Expected standard capture');
  const frames = tl.frames;
  let latest = -Infinity, late = 0;
  for (const f of frames) {
    if (!Number.isFinite(f.t)) throw Error('Invalid capture PTS');
    if (f.t < latest) late++;
    latest = Math.max(latest, f.t);
  }
  const ordered = frames.filter((f) => f.t >= 0);
  if (!ordered.length || ordered[0].t !== 0) throw Error('Missing standard capture origin');
  tl.calibration.lateFrames = late;
  tl.calibration.beforeStart = frames.length - ordered.length;
  for (const { t, file } of anchors) {
    if (!Number.isFinite(t)) throw Error('Invalid anchor PTS');
    if (t >= 0) ordered.push({ t, file, hd: true, idx: ordered.length });
  }
  // Stable sorting lets an equal-time high-resolution anchor win on playback.
  ordered.sort((a, b) => a.t - b.t);
  ordered.forEach((f, idx) => { f.idx = idx; });
  tl.frames = ordered;
}

export async function acquire(page: Page, dir: string, tl: Timeline, windowSize = tl.viewport) {
  const raw = mkdir(path.join(dir, 'private'));
  const { width, height } = windowSize;
  if (tl.mode === 'standard') {
    const deviceScale = await page.evaluate(() => devicePixelRatio);
    let start = 0,
      last = '',
      prev = '',
      pending = 0;
    const writes = new Set<Promise<void>>();
    let failed: Error | undefined;
    await page.screencast.start({
      size: {
        width: Math.round(tl.viewport.width * deviceScale),
        height: Math.round(tl.viewport.height * deviceScale),
      },
      quality: 98,
      onFrame: ({ data, timestamp }) => {
        if (failed) return;
        if (!Number.isFinite(timestamp) || timestamp <= 0) {
          failed = Error('Invalid Chromium capture timestamp');
          return;
        }
        if (!start) start = timestamp;
        const key = hash(data);
        const idx = tl.frames.length;
        if (key !== prev) {
          if (pending >= 12) {
            failed = Error('Capture stalled: disk queue full');
            return;
          }
          last = idx + '.jpg';
          prev = key;
          pending++;
          const p = fs.promises
            .writeFile(path.join(raw, last), data)
            .catch((e) => {
              failed = e;
            })
            .finally(() => {
              pending--;
              writes.delete(p);
            });
          writes.add(p);
        }
        tl.frames.push({ idx, t: round((timestamp - start) / 1000), file: last });
      },
    });
    for (let retry = 0; (!start || pending) && retry < 100; retry++) await wait(50);
    if (!start || failed) throw failed || Error('No frames from Chromium');
    const img = await sharp(path.join(raw, tl.frames[0].file)).metadata();
    tl.capture = { width: img.width!, height: img.height! };
    tl.calibration = {
      source: 'Playwright JPEG',
      epochMs: start,
      deviceScale,
    };
    return {
      start,
      check: () => {
        if (failed) throw failed;
      },
      stop: async () => {
        await page.screencast.stop();
        await Promise.all(writes);
        if (failed) throw failed;
        const { anchors } = tl.calibration;
        if (anchors?.length) {
          const meta = await sharp(path.join(raw, anchors[0].file)).metadata();
          if (meta.width && meta.height && meta.width > tl.capture.width) {
            tl.calibration.anchorWidth = meta.width;
            tl.calibration.anchorHeight = meta.height;
          }
        }
        indexStandardFrames(tl, tl.calibration.anchorWidth ? anchors : []);
      },
      cancel: () => {},
    };
  }
  const token = 'WV-' + randomUUID();
  const old = await page.evaluate((tag) => {
    const old = document.title;
    document.title = tag;
    const mask = document.createElement('div');
    mask.id = tag;
    mask.style.cssText =
      'position:fixed!important;inset:0!important;z-index:2147483647!important;background:#ff00ff!important;display:grid!important;place-items:center!important';
    const dot = document.createElement('div');
    dot.style.cssText = 'height:12px;width:12px;background:#00ff00';
    mask.append(dot);
    document.documentElement.append(mask);
    return old;
  }, token);
  await page.waitForTimeout(350);
  const child = spawn(native, ['record', token, String(width), String(height), dir], {
    stdio: ['pipe', 'pipe', 'inherit'],
  });
  let failure: Error | undefined;
  child.once('error', (err) => (failure = err));
  child.stdin.on('error', (err) => (failure = err));
  const closed = new Promise((resolve) => child.on('close', resolve));
  const msgs: Record<string, any>[] = [];
  createInterface({ input: child.stdout }).on('line', (l) => {
    try {
      const m = JSON.parse(l);
      if (m.error) failure = Error(m.error);
      else msgs.push(m);
    } catch {
      failure = Error('Invalid capture response');
    }
  });
  const check = () => {
    if (failure) throw failure;
  };
  const next = async (key: string) => {
    for (let n = 0; n < 400; n++) {
      check();
      if (msgs.length) {
        const msg = msgs.shift()!;
        if (!(key in msg)) throw Error('Expected ' + key);
        return msg;
      }
      if (child.exitCode !== null || child.signalCode) throw Error('Capture stopped early');
      await wait(50);
    }
    throw Error('Capture timeout: ' + key);
  };
  const cancel = () => {
    if (child.exitCode === null) child.kill();
  };
  try {
    const ready = await next('ready');
    tl.capture = { width: ready.width, height: ready.height };
    await page.evaluate(
      ({ token, old }) => {
        document.getElementById(token)?.remove();
        document.title = old;
      },
      { token, old },
    );
    await page.waitForTimeout(230);
    child.stdin.write('start\n');
    const { start } = await next('start');
    if (Math.abs(Date.now() - start) > 5000) throw Error('Host clock mismatch');
    tl.calibration = { ...ready, epochMs: start, source: 'ScreenCaptureKit ProRes 4444' };
    return {
      start,
      check,
      cancel,
      stop: async () => {
        child.stdin.end('finish\n');
        const end = await next('frames');
        if ((await closed) !== 0) throw Error('Master failed to close');
        const pts: number[] = read(path.join(dir, 'pts.json'));
        if (end.frames !== pts.length) throw Error('Bad source index');
        tl.frames = pts.map((t, idx) => ({ t: round(t), idx, file: idx + '.png' }));
        tl.calibration.idle = end.idle;
      },
    };
  } catch (e) {
    cancel();
    throw e;
  }
}

export async function extractNative(dir: string) {
  const child = spawn(native, ['decode', dir], { stdio: ['ignore', 2, 2] });
  const exit = await new Promise((resolve, reject) => {
    child.on('error', reject);
    child.on('close', resolve);
  });
  if (exit !== 0) throw Error('ProRes extraction failed. The private master has been retained.');
}

export function masksAt(tl: Timeline, t: number) {
  const { samples, enabled } = tl.privacy;
  if (!enabled) return [];
  const masks: Box[] = [];
  const i = samples.findIndex((s) => s.t > t);
  const cut = i === -1 ? samples.length : i;
  const nearest = samples.slice(Math.max(0, cut - 2), cut + 2);
  if (!nearest.length || !nearest.some((s) => Math.abs(s.t - t) < 0.55))
    throw Error('Unverified privacy interval at ' + t + 's');
  for (const sample of nearest) for (const b of sample.boxes) masks.push(b);
  return masks;
}

export async function seal(dir: string, tl: Timeline) {
  const raw = path.join(dir, 'private'),
    safe = mkdir(path.join(dir, 'safe'));

  const done = new Map<string, string>();
  for (let pos = 0; pos < tl.frames.length; pos++) {
    const f = tl.frames[pos];
    if (!Number.isFinite(f.t)) throw Error('Invalid capture PTS');
    if (pos && tl.frames[pos - 1].t > f.t) throw Error('Non-monotone capture PTS');
    const hd = f.file.startsWith('anchor-');
    if (hd) f.hd = true;
    const w = hd ? tl.calibration.anchorWidth : tl.capture.width,
      h = hd ? tl.calibration.anchorHeight : tl.capture.height;
    const sx = w / tl.viewport.width,
      sy = h / tl.viewport.height;
    const boxes = masksAt(tl, f.t);
    const key = f.file + JSON.stringify(boxes);
    if (done.has(key)) {
      f.file = done.get(key)!;
      continue;
    }
    const src = path.join(raw, f.file);
    const name = f.idx + (boxes.length ? '.png' : path.extname(f.file));
    const dest = path.join(safe, name);
    if (!boxes.length)
      await fs.promises.copyFile(src, dest, fs.constants.COPYFILE_EXCL | fs.constants.COPYFILE_FICLONE);
    else {
      const layers = boxes.map((b) => {
        const left = clamp(Math.floor((b.x - 12) * sx), 0, w - 1),
          top = clamp(Math.floor((b.y - 12) * sy), 0, h - 1);
        const width = clamp(Math.ceil((b.x + b.w + 12) * sx) - left, 1, w - left);
        const height = clamp(Math.ceil((b.y + b.h + 12) * sy) - top, 1, h - top);
        return {
          left,
          top,
          input: { create: { width, height, channels: 3 as const, background: '#252b36' } },
        };
      });
      await sharp(src).composite(layers).png({ compressionLevel: 2 }).toFile(dest);
    }
    done.set(key, name);
    f.file = name;
  }
  if (!done.size) throw Error('No video frames');
  tl.calibration.distinctFiles = done.size;
  save(path.join(dir, 'timeline.json'), tl);
}
