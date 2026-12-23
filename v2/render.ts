import fs from 'node:fs';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { bundle } from '@remotion/bundler';
import { renderMedia, selectComposition, openBrowser, makeCancelSignal } from '@remotion/renderer';
import sharp from 'sharp';
import { mix } from './audio.ts';
import { measureMotion } from './motion.ts';
import { root, mkdir, tool, hash, finite, type Options, type Timeline } from './common.ts';
import type { Plan } from './plan.ts';

export function safeMedia(dir: string, name: string) {
  if (!/^\d+\.(jpg|png)$/.test(name)) throw Error('Invalid media reference');
  const file = path.join(dir, 'safe', name);
  if (
    !fs.lstatSync(file).isFile() ||
    fs.realpathSync(file) !== path.join(fs.realpathSync(dir), 'safe', name)
  )
    throw Error('Invalid safe media path');
  return file;
}
export function verify(file: string, p: Plan) {
  const probe = JSON.parse(
    tool('ffprobe', [
      '-v',
      'error',
      '-select_streams',
      'v:0',
      '-show_entries',
      'stream=codec_name,width,height,avg_frame_rate,nb_frames,color_space,pix_fmt,duration:frame=pts_time',
      '-of',
      'json',
      file,
    ]),
  );
  const s = probe.streams[0];
  const pts = probe.frames.map((f: { pts_time: string }) => Number(f.pts_time));
  if (
    !s ||
    s.width !== p.width ||
    s.height !== p.height ||
    pts.length !== p.frames.length ||
    pts.some((t: number, i: number) => Math.abs(t - i / p.fps) > 0.0002)
  )
    throw Error('Decoded output does not match frame plan');
  return { ...s, decodedFrames: pts.length };
}
function checkDir(name: string) {
  const dir = path.resolve(root, 'node_modules/.cache/wv', name);
  return dir;
}
async function stage() {
  const files = ['Film.tsx', 'Root.tsx'].map((n) => fs.readFileSync(path.join(root, 'v2', n), 'utf8'));
  const id = hash(
    files.join('\n') + fs.readFileSync(path.join(root, 'package-lock.json'), 'utf8'),
  ).slice(0, 16);
  const out = checkDir(id);
  if (!fs.existsSync(path.join(out, 'index.html'))) {
    const tmp = out + '-' + randomUUID();
    await bundle({
      entryPoint: path.join(root, 'v2/Root.tsx'),
      outDir: tmp,
      publicDir: null,
      rootDir: root,
    });
    if (!fs.existsSync(out)) fs.renameSync(tmp, out);
  }
  return out;
}
export async function render(plan: Plan, dir: string, file: string, opts: Options, tl: Timeline) {
  const work = mkdir(fs.mkdtempSync(path.join(path.dirname(file), '.wv-')));
  const pub = mkdir(path.join(work, 'public', 'wv'));
  const original = process.cwd(),
    started = Date.now();
  const partial = path.join(work, 'movie.mp4');
  const poster = file.replace(/\.mp4$/, '.poster.png');
  let shared = false,
    encoder = '',
    hwFailure = '',
    browser;
  const { cancel, cancelSignal } = makeCancelSignal();
  process.on('SIGINT', cancel);
  process.on('SIGTERM', cancel);
  const log = console.log;
  try {
    process.chdir(root);
    const bundled = await stage();
    fs.cpSync(bundled, work, { recursive: true });
    for (const name of new Set(plan.frames.map((f) => f.file).filter(Boolean))) {
      const src = safeMedia(dir, name),
        dest = path.join(pub, name);
      try {
        fs.linkSync(src, dest);
      } catch {
        fs.copyFileSync(src, dest);
      }
    }
    const inputProps: { plan: Plan; media: string; audio?: string; logo?: string } = {
      plan,
      media: '',
    };
    if (opts.music || opts.sfx || opts.polish || opts.voice) {
      inputProps.audio = 'mix.wav';
      mix(plan, opts, path.join(pub, 'mix.wav'));
    }
    if (opts.logo) {
      await sharp(opts.logo)
        .resize({ height: 320, withoutEnlargement: true })
        .png()
        .toFile(path.join(pub, 'logo.png'));
      inputProps.logo = 'logo.png';
    }
    const bundleMs = Date.now() - started;
    browser = await openBrowser('chrome');
    const config = { serveUrl: work, puppeteerInstance: browser, inputProps };
    const composition = await selectComposition({ ...config, id: 'Walkthrough' });
    const setupMs = Date.now() - started;
    const codec = opts.codec || (opts.quality === '4k' ? 'h265' : 'h264');
    if (!['h264', 'h265'].includes(codec)) throw Error('Unsupported delivery codec');
    const max = Math.floor(finite(opts.concurrency ?? (plan.width > 1920 ? 2 : 4), 1, 10));
    console.log = (...a: unknown[]) => {
      if (a.join(' ').includes('Remotion shared-memory capture uses')) shared = true;
      if (process.env.WV_VERBOSE) console.error(...a);
    };
    let progress = -1;
    const encode = async (hardware: boolean) => {
      await renderMedia({
        ...config,
        composition,
        codec,
        outputLocation: partial,
        overwrite: true,
        cancelSignal,
        hardwareAcceleration: hardware ? 'required' : 'disable',
        concurrency: max,
        colorSpace: 'bt709',
        imageFormat: 'png',
        logLevel: 'verbose',
        videoBitrate: opts.bitrate || (opts.quality === '4k' ? '65M' : '24M'),
        ffmpegOverride: ({ args }) => {
          const enc = args.find((a) => /^(libx26[45]|(h264|hevc)_videotoolbox)$/.test(a));
          if (enc) encoder = enc;
          return args;
        },
        onProgress: ({ progress: p }) => {
          if (Math.floor(p * 5) > progress) {
            progress = Math.floor(p * 5);
            console.error('[render]', progress * 20 + '%');
          }
        },
      });
    };
    const hw = opts.hardware ?? 'auto';
    try {
      await encode(hw !== 'off');
    } catch (err) {
      const msg = (err as Error).message;
      if (hw !== 'auto' || !/videotoolbox|hardware|encoder.*failed/i.test(msg)) throw err;
      hwFailure = 'VideoToolbox unavailable. Retried software encoding only.';
      console.error(hwFailure);
      shared = false;
      encoder = '';
      await encode(false);
    }
    console.log = log;
    const rendered = Date.now();
    const output = verify(partial, plan);
    const decodedMotion = measureMotion(partial, plan, tl);
    const result = plan.decisions.findLast((h) => h.subject === 'result');
    const n = plan.frames.findIndex(
      (f, i) =>
        !f.card &&
        i > (result ? result.end + plan.fps * 0.12 : plan.frames.length * 0.42) &&
        f.pulse == null,
    );
    const still = path.join(work, 'poster.png');
    tool('ffmpeg', [
      '-v',
      'error',
      '-ss',
      String(Math.max(0, n) / plan.fps),
      '-i',
      partial,
      '-frames:v',
      '1',
      '-update',
      '1',
      '-y',
      still,
    ]);
    fs.renameSync(still, poster);
    fs.renameSync(partial, file);
    return {
      mp4: file,
      poster,
      output,
      decodedMotion,
      encoder: encoder || 'not reported',
      sharedMemory: shared,
      hwFailure,
      bundleMs,
      setupMs,
      encodeAndCompositeMs: rendered - started - setupMs,
      verifyMs: Date.now() - rendered,
      duration: plan.frames.length / plan.fps,
    };
  } finally {
    console.log = log;
    process.off('SIGINT', cancel);
    process.off('SIGTERM', cancel);
    await browser?.close({ silent: true }).catch(() => {});
    process.chdir(original);
    fs.rmSync(work, { recursive: true, force: true });
  }
}
