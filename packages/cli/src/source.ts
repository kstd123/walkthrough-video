import fs from 'node:fs';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { spawn } from 'node:child_process';
import { createInterface } from 'node:readline';
import type { CDPSession, Page } from 'playwright-core';
import { imageSizeFromFile } from 'image-size/fromFile';
import jpeg from 'jpeg-js';
import { PNG } from 'pngjs';
import { native } from './native.ts';
import {
  hash,
  mkdir,
  read,
  round,
  wait,
  clamp,
  save,
  type Sample,
  type Timeline,
  type Box,
} from './common.ts';

// Chromium may otherwise display its translation bubble above the web content.
// Scope to the one isolated recording document, before any navigation. These
// metadata do not affect the OS profile, page layout or user translation prefs.
export function suppressBrowserTranslation() {
  if (window !== window.top) return;
  const mark = () => {
    if (!document.head) return;
    const meta = document.createElement('meta');
    meta.name = 'google';
    meta.content = 'notranslate';
    document.head.prepend(meta);
    observer.disconnect();
  };
  const observer = new MutationObserver(mark);
  observer.observe(document, { childList: true, subtree: true });
  mark();
}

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
    // playwright-core uses CDP Page.startScreencast here. The callback-only mode
    // keeps JPEGs and native presentation timestamps, with no video recorder.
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
    const img = await imageSizeFromFile(path.join(raw, tl.frames[0].file));
    tl.capture = { width: img.width!, height: img.height! };
    tl.calibration = {
      source: 'Playwright JPEG',
      epochMs: start,
      deviceScale,
    };
    // Compositor screencasts may skip a small moving region for a quarter
    // second. During a drag, also sample the same unmodified surface. Never
    // insert a read across a native sample or infer missing pixels.
    let session: CDPSession | undefined, dragging = false, loop: Promise<void> | undefined;
    const stills: {begin:number; end:number; data:Buffer}[] = [];
    let attempts = 0, bufferedBytes = 0;
    const sample = async () => {
      session ??= await page.context().newCDPSession(page);
      while (dragging && !failed) {
        const begin = Date.now();
        const {data} = await session.send('Page.captureScreenshot',
          {format:'jpeg',quality:95, optimizeForSpeed:true, captureBeyondViewport:false});
        const end = Date.now();
        attempts++;
        // Discard known overlaps immediately. Bound memory independently of
        // the number of drag steps and the complexity of the application.
        if (end >= begin && end-begin <= 80 && bufferedBytes+data.length <= 64*1024*1024 &&
            !tl.frames.slice(-12).some(f => f.t*1000+start >= begin && f.t*1000+start <= end)) {
          const bytes = Buffer.from(data,'base64');
          bufferedBytes += bytes.length;
          stills.push({begin, end, data:bytes});
        }
        if (end-begin < 15) await wait(15-(end-begin));
      }
    };
    return {
      start,
      drag: (active:boolean) => {
        dragging = active;
        if (active && !loop) loop = sample().catch(e => { failed = e; }).finally(() => { loop = undefined; });
      },
      check: () => {
        if (failed) throw failed;
      },
      stop: async () => {
        dragging = false;
        await loop;
        await session?.detach();
        await page.screencast.stop();
        await Promise.all(writes);
        if (failed) throw failed;
        const { anchors } = tl.calibration;
        if (anchors?.length) {
          const meta = await imageSizeFromFile(path.join(raw, anchors[0].file));
          if (meta.width && meta.height && meta.width > tl.capture.width) {
            tl.calibration.anchorWidth = meta.width;
            tl.calibration.anchorHeight = meta.height;
          }
        }
        indexStandardFrames(tl, tl.calibration.anchorWidth ? anchors : []);
        if (attempts) {
          const extra: Sample[] = [];
          let i = 0;
          for (const s of stills) {
            while (i+1 < tl.frames.length && tl.frames[i+1].t*1000+start <= s.begin) i++;
            const a = tl.frames[i], b = tl.frames[i+1];
            const mid = round(((s.begin + s.end)/2-start)/1000);
            if (!b || b.t-a.t < 0.04 || b.t*1000+start <= s.end || Math.min(mid-a.t,b.t-mid) < 0.009) continue;
            const idx = tl.frames.length + tl.calibration.beforeStart + extra.length;
            const file = idx + '.jpg';
            await fs.promises.writeFile(path.join(raw,file),s.data,{flag:'wx',mode:0o600});
            extra.push({idx,file,t:mid});
          }
          tl.calibration.dragSampling = {sampled:attempts, used:extra.length, timestamp:'read-midpoint'};
          tl.frames.push(...extra);
          tl.frames.sort((a,b) => a.t-b.t);
          tl.frames.forEach((f,idx)=>{f.idx=idx;});
          stills.length = 0;
        }
      },
      cancel: () => { dragging = false; },
    };
  }
  if (!native) throw Error('Native capture helper is unavailable');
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
  const child = spawn(native, ['record', token, String(width), String(height), path.resolve(dir)], {
    windowsHide: true,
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
    if (ready.ready !== true || !Number.isSafeInteger(ready.width) || !Number.isSafeInteger(ready.height) ||
        ready.width < 1 || ready.height < 1 || Math.abs(ready.width / width - ready.height / height) > 0.01)
      throw Error('Native viewport calibration mismatch');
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
    if (!Number.isFinite(start) || Math.abs(Date.now() - start) > 5000) throw Error('Host clock mismatch');
    tl.calibration = { ...ready, epochMs: start, source: ready.source || 'ScreenCaptureKit ProRes 4444' };
    return {
      start,
      check,
      cancel,
      stop: async () => {
        child.stdin.end('finish\n');
        const end = await next('frames');
        if ((await closed) !== 0) throw Error('Master failed to close');
        const pts: number[] = read(path.join(dir, 'pts.json'));
        validateNativeIndex(pts, end.frames);
        tl.frames = pts.map((t, idx) => ({ t: round(t), idx, file: idx + '.png' }));
        tl.calibration.idle = end.idle;
        if (end.timing) tl.calibration.timing = end.timing;
      },
    };
  } catch (e) {
    cancel();
    throw e;
  }
}

// Both helpers number frames from zero. An unchanged frame may only refer to
// the previous distinct source image. Validate before turning IDs into paths.
export function validateNativeIndex(pts: number[], count: number, ids?: number[]) {
  if (!Array.isArray(pts) || !count || pts.length !== count || pts[0] !== 0 ||
      pts.some((t, i) => !Number.isFinite(t) || (i > 0 && t < pts[i - 1])))
    throw Error('Bad native capture timestamps');
  if (ids !== undefined && (!Array.isArray(ids) || ids.length !== count ||
      ids.some((id, i) => !Number.isSafeInteger(id) || (id !== i && (!i || id !== ids[i - 1])))))
    throw Error('Bad native frame manifest');
}

export async function extractNative(dir: string) {
  if (!native) throw Error('Native capture helper is unavailable');
  const child = spawn(native, ['decode', path.resolve(dir)], { stdio: ['ignore', 2, 2], windowsHide: true });
  const exit = await new Promise((resolve, reject) => {
    child.on('error', reject);
    child.on('close', resolve);
  });
  if (exit !== 0) throw Error('Native extraction failed. Private source retained.');
  const pts: number[] = read(path.join(dir, 'pts.json'));
  const ids: number[] = read(path.join(dir, 'frame-files.json'));
  validateNativeIndex(pts, pts.length, ids);
  return ids;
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

export async function seal(dir: string, tl: Timeline, afterMasking?: ()=>void) {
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
    if (!/^(?:anchor-)?[0-9]+\.(?:png|jpg)$/.test(f.file) || !Number.isSafeInteger(f.idx) || f.idx < 0)
      throw Error('Invalid source frame path');
    const src = path.join(raw, f.file);
    if (!fs.lstatSync(src).isFile()) throw Error('Source must be a direct frame file');
    const name = f.idx + (boxes.length ? '.png' : path.extname(f.file));
    const dest = path.join(safe, name);
    if (!boxes.length) {
      // A screencast can briefly capture the dimensions of a simultaneous
      // screenshot. The same geometry invariant applies to unmasked frames.
      const meta = await imageSizeFromFile(src);
      if (meta.width !== w || meta.height !== h)
        throw Error('Private frame dimensions changed at ' + f.t + 's');
      await fs.promises.copyFile(src, dest, fs.constants.COPYFILE_EXCL | fs.constants.COPYFILE_FICLONE);
    } else {
      // Source files are uncropped private pixels. Only fully opaque, sealed
      // copies leave this boundary. A size change invalidates all DOM coordinates.
      const bytes = await fs.promises.readFile(src);
      const image = f.file.endsWith('.png') ? PNG.sync.read(bytes) : jpeg.decode(bytes, {
        useTArray: false, formatAsRGBA: true, tolerantDecoding: false,
      });
      if (image.width !== w || image.height !== h) throw Error('Private frame dimensions changed');
      for (const b of boxes) {
        if (![b.x, b.y, b.w, b.h].every(Number.isFinite) || b.w < 0 || b.h < 0)
          throw Error('Invalid privacy rectangle');
        const left = clamp(Math.floor((b.x - 12) * sx), 0, w - 1),
          top = clamp(Math.floor((b.y - 12) * sy), 0, h - 1),
          right = clamp(Math.ceil((b.x + b.w + 12) * sx), left + 1, w),
          bottom = clamp(Math.ceil((b.y + b.h + 12) * sy), top + 1, h);
        const color = Buffer.from([37, 43, 54, 255]);
        for (let row = top; row < bottom; row++)
          image.data.fill(color, (row * w + left) * 4, (row * w + right) * 4);
      }
      const masked = PNG.sync.write({width:w, height:h, data:image.data} as PNG, {
        deflateLevel: 2, filterType: 0,
      });
      await fs.promises.writeFile(dest, masked, { flag: 'wx', mode: 0o600 });
    }
    done.set(key, name);
    f.file = name;
  }
  if (!done.size) throw Error('No video frames');
  tl.calibration.distinctFiles = done.size;
  afterMasking?.();
  save(path.join(dir, 'timeline.json'), tl);
}
