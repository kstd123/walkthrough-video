// Run explicitly on an isolated Chrome/Edge/Chromium instance. Every request is fulfilled in memory.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { build } from 'esbuild';
import { chromium } from 'playwright-core';
import { PNG } from 'pngjs';
import { root, read } from '../packages/cli/src/common.ts';
import { mix } from '../packages/cli/src/audio.ts';
import type { Plan } from '../packages/cli/src/plan.ts';

declare global {
  interface Window {
    codecTest: typeof import('../packages/cli/src/mobile/decode.ts') &
      typeof import('../packages/cli/src/encode.ts') &
      typeof import('../packages/cli/src/verify.ts') &
      Pick<typeof import('../packages/cli/src/canvas-film.ts'), 'configureFilmFonts'> &
      typeof import('../packages/cli/src/animation.ts');
  }
}

const bundle = await build({
  stdin: {
    resolveDir: path.join(root, 'src'),
    contents: [
      'export { encode, probe } from "./encode.ts"',
      'export { decodeMobile } from "./mobile/decode.ts"',
      'export { decode } from "./verify.ts"',
      'export { animator } from "./animation.ts"',
      'export { configureFilmFonts } from "./canvas-film.ts"',
    ].join(';'),
  },
  bundle: true,
  platform: 'browser',
  globalName: 'codecTest',
  format: 'iife',
  write: false,
  loader: { '.woff2': 'dataurl' },
});
const browser = await chromium.launch(
  process.env.WV_BROWSER_PATH
    ? { executablePath: process.env.WV_BROWSER_PATH }
    : { channel: process.env.WV_CHANNEL || 'chrome' },
);
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'wv-codecs-'));
try {
  const page = await browser.newPage();
  const origin = 'http://127.0.0.1:61337';
  let movie: Buffer = Buffer.alloc(0);
  const wav = path.join(tmp, 'test.wav');
  const mobileFrames: Buffer[] = [];
  await page.route('**/*', async (route) => {
    const req = route.request(),
      url = new URL(req.url());
    if (url.origin !== origin) throw Error('Unexpected external request');
    if (url.pathname === '/mix') return route.fulfill({ contentType: 'audio/wav', path: wav });
    if (url.pathname === '/movie') return route.fulfill({ body: movie, contentType: 'video/mp4' });
    if (/^\/\d{6}\.png$/.test(url.pathname) && req.method() === 'POST') {
      mobileFrames.push(req.postDataBuffer()!);
      return route.fulfill({ status: 204 });
    }
    if (url.pathname === '/video') {
      if (req.method() === 'POST') {
        const bytes = req.postDataBuffer()!;
        const position = Number(url.searchParams.get('at'));
        assert(position >= 0 && position + bytes.length < 16 * 1024 * 1024);
        if (position + bytes.length > movie.length) {
          const next = Buffer.alloc(position + bytes.length);
          movie.copy(next);
          movie = next;
        }
        bytes.copy(movie, position);
        return route.fulfill({ status: 204 });
      }
      return route.fulfill({ body: movie, contentType: 'application/octet-stream' });
    }
    return route.fulfill({ contentType: 'text/html', body: '<!doctype html><title>Codec test</title>' });
  });
  await page.goto(origin);
  await page.addScriptTag({ content: bundle.outputFiles[0].text });
  const caps = await page.evaluate(() => window.codecTest.probe(1920, 1080, 60, true));
  console.log(process.platform, process.arch, browser.version(), JSON.stringify(caps));
  assert(caps.mp4 || caps.webm);
  for (const spec of [
    { fps: 60, codec: 'auto', frameCount: 87 },
    { fps: 30, codec: caps.vp9 && caps.opus ? 'vp9' : 'auto', frameCount: 47 },
  ]) {
    movie = Buffer.alloc(0);
    const { fps, codec, frameCount } = spec;
    const plan: Plan = {
      width: 1920,
      height: 1080,
      fps,
      vw: 640,
      vh: 360,
      win: { x: 320, y: 180, w: 1280, h: 720 },
      brand: {},
      stats: {},
      template: read(path.join(root, 'templates/gradient-launch.json')),
      cuts: [],
      decisions: [],
      warnings: [],
      frames: Array.from({ length: frameCount }, (_, n) => ({
        id: n,
        t: n / fps,
        step: 0,
        camera: { x: 320, y: 180, z: 1 },
        file: n + '.jpg',
      })),
      sounds: [
        { n: 5, kind: 'click' },
        { n: 15, kind: 'typing', duration: 0.44 },
      ],
    };
    mix(plan, { sfx: true }, wav);
    const report = await page.evaluate(
      async ({ plan, codec }) => {
        const { encode, decode, configureFilmFonts, animator } = window.codecTest;
        await configureFilmFonts();
        const c = document.createElement('canvas');
        c.width = plan.vw;
        c.height = plan.vh;
        const x = c.getContext('2d')!;
        const encoded = await encode(
          plan,
          { codec, logo: false, audio: true },
          {
            image: async (file) => {
              const id = Number.parseInt(file, 10);
              x.fillStyle = '#121212';
              x.fillRect(0, 0, c.width, c.height);
              x.fillStyle = '#eee';
              for (let i = 0; i < 8; i++) if (id & (1 << i)) x.fillRect(80 + i * 60, 120, 55, 120);
              return createImageBitmap(c);
            },
            logo: async () => {
              throw Error('Unexpected logo');
            },
            wav: async () => (await fetch('/mix')).arrayBuffer(),
            write: async (data, position) => {
              const response = await fetch('/video?at=' + position, {
                method: 'POST',
                body: new Uint8Array(data),
              });
              if (!response.ok) throw Error('Failed writing video');
            },
            progress: () => {},
          },
        );
        const animations: Record<string, { bytes: number; frames: number; duration: number }> = {};
        const anim = animator(plan, { gif: true, webp: true, 'max-size': '100KB' }, async (kind, bytes) => {
          const reader = new ImageDecoder({ data: new Uint8Array(bytes), type: 'image/' + kind });
          try {
            await reader.tracks.ready;
            const frames = reader.tracks.selectedTrack!.frameCount;
            let duration = 0;
            for (let i = 0; i < frames; i++) {
              const { image } = await reader.decode({ frameIndex: i });
              duration += image.duration!;
              image.close();
            }
            animations[kind] = { bytes: bytes.length, frames, duration: duration / 1e6 };
          } finally {
            reader.close();
          }
        });
        const { width, height, fps } = plan;
        const expected = { width, height, fps, frames: plan.frames.length, audio: true };
        const decoded = await decode('/video', expected, async (canvas, n) => {
          const data = canvas.getContext('2d')!.getImageData(530, 540, 850, 1).data;
          let id = 0;
          for (let bit = 0; bit < 8; bit++) if (data[bit * 120 * 4] > 128) id |= 1 << bit;
          if (n !== id) throw Error('Read back frame ' + id + ' at index ' + n);
          await anim.frame(canvas, n);
        });
        await anim.finish();
        const rejected = await decode('/video', { ...expected, fps: fps * 2 }, async () => {}).then(
          () => false,
          (err) => String(err).includes('PTS mismatch'),
        );
        if (!rejected) throw Error('Verifier accepted the wrong frame rate');
        return { encoded, decoded, animations };
      },
      { plan, codec },
    );
    console.log(JSON.stringify(report));
    assert.equal(report.decoded.decodedFrames, frameCount);
    assert(report.decoded.audio && report.decoded.audio.peak > 0.03);
    if (codec !== 'auto') assert.equal(report.decoded.codec_name, codec);
    if (report.encoded.format === 'mp4') {
      assert(movie.indexOf('moov') > 0 && movie.indexOf('moov') < movie.indexOf('mdat'));
      // The synthetic movie toggles bit 3 at sample 8. Verify localization,
      // opaque redaction before write, and refusal of a hidden/static result.
      mobileFrames.length = 0;
      const imported = await page.evaluate(async (fps) => {
        const area = { x: 0.46, y: 0.49, w: 0.02, h: 0.02 };
        const capture = {
          width: 1920,
          height: 1080,
          fps,
          offset: 0,
          duration: 9.5 / fps,
          masks: [{ x: 0.25, y: 0.45, w: 0.06, h: 0.1 }],
          checks: [{ action: 6 / fps, end: 9 / fps, area }],
        };
        const { decodeMobile } = window.codecTest;
        const good = await decodeMobile(capture);
        const rejection = async (args: typeof capture) => {
          try {
            await decodeMobile(args);
            return '';
          } catch (err) {
            return String(err);
          }
        };
        const covered = await rejection({ ...capture, masks: [...capture.masks, area] });
        const rotated = await rejection({ ...capture, width: 1080, height: 1920 });
        const staticRegion = await rejection({
          ...capture,
          checks: [{ ...capture.checks[0], area: { ...area, x: 0.68 } }],
        });
        return { good, covered, rotated, staticRegion };
      }, fps);
      assert.equal(imported.good.frames.length, 10);
      assert(Math.abs(imported.good.onsets[0]! - 8 / fps) < 0.001);
      assert.match(imported.covered, /No visible result/);
      assert.match(imported.staticRegion, /No visible result/);
      assert.match(imported.rotated, /dimensions differ/);
      assert(mobileFrames.length >= 10);
      for (const data of [mobileFrames[0], mobileFrames[1], mobileFrames.at(-1)!]) {
        const png = PNG.sync.read(data);
        const at = (540 * png.width + 530) * 4;
        assert.deepEqual([...png.data.subarray(at, at + 4)], [37, 43, 54, 255]);
      }
      console.log('Mobile import verified timestamps, masks, geometry and static-result rejection');
    }
    for (const kind of ['gif', 'webp']) {
      const st = report.animations[kind];
      assert(st.bytes <= 100000 && st.frames > 1);
      assert(Math.abs(st.duration - frameCount / fps) <= 0.011);
    }
  }
} finally {
  await browser.close();
  fs.rmSync(tmp, { recursive: true, force: true });
}
