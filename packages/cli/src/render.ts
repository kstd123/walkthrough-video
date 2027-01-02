import fs from 'node:fs';
import path from 'node:path';
import { gateway, allowedFiles } from './gateway.ts';
import { rendererJS } from './embedded.ts';
import { sessionBrowser } from './browser.ts';
import { mixBytes } from './audio.ts';
import type { selectDelivery } from './codec-policy.ts';
import { tryMP4 } from './fallback.ts';
import { logoBytes } from './media.ts';
import { mkdir, type Options, type Timeline } from './common.ts';
import type { Plan } from './plan.ts';
import type { Page } from 'playwright-core';
export { safeMedia } from './media.ts';

declare global {
  interface Window {
    renderer: typeof import('./renderer-page.ts').renderer;
  }
}
let source: string;
export async function renderer<T>(
  work: string,
  files: Map<string, string>,
  fn: (page: Page, server: Awaited<ReturnType<typeof gateway>>) => Promise<T>,
  movie?: string,
  output?: 'multicam',
) {
  const browser = await sessionBrowser();
  const ctx = await browser.newContext({ acceptDownloads: false, serviceWorkers: 'block' });
  let service;
  try {
    service = await gateway(work, files, (source ??= rendererJS()), movie, output);
    const url = service.url;
    await ctx.route('**/*', (r) => (r.request().url().startsWith(url) ? r.continue() : r.abort()));
    const page = await ctx.newPage();
    let last = 0;
    page.on('console', (m) => {
      const n = Number(/^wv-progress (\d+)$/.exec(m.text())?.[1]);
      if (n >= last + 10 || n === 100) {
        console.error('[encode]', n + '%');
        last = n;
      }
    });
    page.on('pageerror', (e) => console.error('[renderer]', e.message));
    await page.goto(url);
    return await fn(page, service);
  } finally {
    await ctx.close().catch(() => {});
    service?.close();
  }
}
export async function extractMobileMovie(
  file: string,
  work: string,
  options: import('./mobile/decode.ts').MobileDecode,
  signal?: AbortSignal,
  initial?: string,
) {
  const files = new Map<string, string>();
  if (initial) files.set('initial', initial);
  return renderer(
    work,
    files,
    async (page) => {
      const cancel = () => void page.close().catch(() => {});
      signal?.throwIfAborted();
      signal?.addEventListener('abort', cancel, { once: true });
      try {
        return await page.evaluate((input) => window.renderer.decodeMobile(input), options);
      } finally {
        signal?.removeEventListener('abort', cancel);
      }
    },
    file,
  );
}

// Source decoding is independent of the delivery codec. A VP9 encoder
// alone cannot ingest Android screenrecord or an AVC XCTest attachment.
export async function probeMobile(opts: Options) {
  const scale = opts.quality === '4k' ? 2 : 1;
  const requests = String(opts.aspect || '9:16')
    .split(',')
    .map((aspect: string) => ({
      width: (aspect === '16:9' ? 1920 : 1080) * scale,
      height: (aspect === '9:16' ? 1920 : 1080) * scale,
      fps: Number(opts.fps || 30),
      audio: !!(opts.sfx && !opts['no-sfx']),
      hardware: opts.hardware,
      bitrate: opts.bitrate,
    }));
  return renderer(
    '',
    new Map(),
    (page) =>
      page.evaluate(async (formats: typeof requests) => {
        if (
          !globalThis.VideoDecoder ||
          !(await VideoDecoder.isConfigSupported({ codec: 'avc1.640032' })).supported
        )
          throw Error('Mobile recording requires a browser with H.264 source decoding.');
        return Promise.all(
          formats.map((o: (typeof formats)[number]) =>
            window.renderer.probe(o.width, o.height, o.fps, o.audio, o.hardware, o.bitrate),
          ),
        );
      }, requests),
    'probe',
  );
}

export async function probeBrowser() {
  return renderer(
    '',
    new Map(),
    (page) => page.evaluate(() => window.renderer.probe(1920, 1080, 60, true)),
    'probe',
  );
}
async function check(page: Page, plan: Plan, tl: Timeline | undefined, opts: Options, exportImages: boolean) {
  const scroll = !tl ? [] : plan.stats.segments
    .filter((s: Options) => tl.steps[s.step]?.action === 'scroll')
    .map((s: Options) => ({
      first: s.first,
      after: s.after,
      scale: tl.capture.height / tl.viewport.height,
      points: tl.events
        .filter((e) => e.type === 'scroll-sample' && e.step === s.step)
        .map((e) => ({ t: e.t, y: e.y! })),
    }));
  const result = plan.decisions.findLast((h) => h.subject === 'result');
  const n = plan.frames.findIndex(
    (f, i) =>
      !f.card && i > (result ? result.end + plan.fps * 0.12 : plan.frames.length * 0.42) && f.pulse == null,
  );
  const shots = opts.frames
    ? [
        ...new Set([
          0,
          ...plan.decisions.flatMap((k) => [k.frame, k.end, Math.max(0, k.end - 1)]),
          plan.frames.length - 1,
        ]),
      ].filter((i) => i >= 0 && i < plan.frames.length)
    : [];
  return page.evaluate((input) => window.renderer.verify(input), {
    plan,
    scroll,
    shots,
    poster: exportImages ? Math.max(0, n) : -1,
    opts: { gif: opts.gif, webp: opts.webp, 'max-size': opts['max-size'], audio: opts.audio },
  });
}
export async function verify(file: string, plan: Plan, tl: Timeline, audio?: boolean) {
  return renderer('', new Map(), (page) => check(page, plan, tl, { audio }, false), file);
}

// Compare against the selection made by the encoder actually used, including
// a software retry or an automatic WebM choice. Never promote mislabeled bytes.
export function assertDelivery(
  expected: ReturnType<typeof selectDelivery>,
  output: { format: string; codec_name: string | null; audio?: { codec: string | null; peak: number } },
  wav?: Buffer,
) {
  if (output.format !== expected.format || output.codec_name !== expected.codec)
    throw Error('Decoded container or video codec differs from the selected delivery');
  if (output.audio?.codec !== expected.audioCodec || !!wav !== !!output.audio)
    throw Error('Decoded audio differs from the selected delivery');
  if (!output.audio || !wav) return;
  const { peak } = output.audio;
  if (!Number.isFinite(peak) || peak < 0) throw Error('Invalid decoded audio peak');
  // readMix() already validated the fixed 44-byte header. An empty effects
  // timeline can legitimately produce a silent track. Check its PCM only if
  // decoding returned silence, avoiding a second scan of audible mixes.
  if (!peak && wav.subarray(44).some(byte => byte !== 0))
    throw Error('Non-silent source mix decoded as silence');
}

export async function render(plan: Plan, dir: string, file: string, opts: Options, tl?: Timeline, pcm?: Buffer, encoded?: () => void) {
  if (!tl && !plan.studio) throw Error("Missing capture timeline");
  const stem = file.slice(0, -4);
  const start = Date.now();
  const work = fs.mkdtempSync(path.join(path.dirname(file), '.wv-'));
  try {
    const files = allowedFiles(
      dir,
      plan.frames.map((f) => f.file),
    );
    const audio = !!(opts['audio-file'] || opts.sfx || opts.polish || opts.voice);
    const mix = audio ? pcm ?? mixBytes(plan, opts) : undefined;
    if (mix) {
      const wav = path.join(work, 'mix.wav');
      fs.writeFileSync(wav, mix);
      files.set('audio', wav);
    }
    if (opts.logo) {
      const logo = path.join(work, 'logo');
      fs.writeFileSync(logo, logoBytes(opts.logo));
      files.set('logo', logo);
    }
    const primary = await renderer(work, files, async (page, server) => {
      const setupMs = Date.now() - start;
      const settings = {
        codec: opts.codec,
        hardware: opts.hardware,
        format: opts.format,
        bitrate: opts.bitrate,
        audio,
        logo: !!opts.logo,
      };
      const encode = (hardware?: string) =>
        page.evaluate(({ plan, options }) => window.renderer.encode(plan, options), {
          plan,
          options: { ...settings, hardware },
        });
      let delivery,
        hwFailure = '';
      try {
        delivery = await encode(opts.hardware);
      } catch (e) {
        if (
          (opts.hardware || 'auto') !== 'auto' ||
          !/VideoEncoder|hardware|EncodingError|encoder error/i.test(String(e))
        )
          throw e;
        hwFailure = 'Hardware encoder failed. Retrying only the sealed export with software encoding.';
        console.error(hwFailure);
        server.reset();
        delivery = await encode('off');
      }
      server.seal();
      encoded?.();
      const rendered = Date.now();
      const qa = await check(page, plan, tl, { ...opts, audio }, true);
      assertDelivery(delivery, qa.output, mix);
      return {
        ...qa,
        ...delivery,
        encoder: delivery.codec,
        setupMs,
        hwFailure,
        encodeAndCompositeMs: rendered - start - setupMs,
        verifyMs: Date.now() - rendered,
      };
    });
    const alternate = await tryMP4(work, opts, primary, plan.fps, (folder, candidate) =>
      renderer(folder, new Map(), (page) => check(page, plan, tl, { ...opts, audio }, true), candidate),
    );
    const converted = alternate?.candidate;
    const assets = converted?.folder || work;
    const product = converted
      ? {
          ...primary,
          ...converted.qa,
          format: 'mp4' as const,
          codec: 'h264' as const,
          encoder: 'libx264',
          audioCodec: audio ? ('aac' as const) : undefined,
          hardwareAcceleration: 'prefer-software' as const,
        }
      : primary;
    if (alternate) console.error('[transcode]', alternate.report.reason);
    const output = stem + '.' + product.format,
      poster = stem + '.poster.png';
    const extras: Options = {};
    for (const key of ['gif', 'webp'])
      if (opts[key]) {
        extras[key] = stem + '.' + key;
        fs.renameSync(path.join(assets, key), extras[key]);
      }
    if (opts.frames) {
      const dest = mkdir(path.join(path.dirname(file), 'frames', path.basename(stem)));
      for (const n of fs.readdirSync(assets).filter((s) => /^\d+\.png$/.test(s)))
        fs.renameSync(path.join(assets, n), path.join(dest, n));
      extras.frames = dest;
    }
    fs.renameSync(path.join(assets, 'poster.png'), poster);
    fs.renameSync(converted?.file || path.join(work, 'partial'), output);
    return {
      ...product,
      transcode: alternate?.report,
      ...extras,
      [product.format]: output,
      file: output,
      poster,
      duration: plan.frames.length / plan.fps,
    };
  } finally {
    fs.rmSync(work, { recursive: true, force: true });
  }
}
