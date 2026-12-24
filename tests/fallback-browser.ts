// Emulate open Chromium on an isolated local page. Hide AVC encoding, then also hide decoding.
// Uses the original Lumo fixture and the packaged click sample. No new capture during fallback.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { sessionBrowser, withBrowserPool } from '../packages/cli/src/browser.ts';
import { root, read, type Timeline } from '../packages/cli/src/common.ts';
import { render } from '../packages/cli/src/render.ts';
import { systemFFmpeg } from '../packages/cli/src/fallback.ts';
import type { Plan } from '../packages/cli/src/plan.ts';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'wv-level-2-'));
try {
  await withBrowserPool(async () => {
    const browser = await sessionBrowser();
    const page = await browser.newPage({ viewport: { width: 640, height: 360 } });
    await page.route(/^https?:/, (r) => r.abort());
    await page.goto(pathToFileURL(path.join(root, 'examples/lumo-tasks/index.html')).href);
    fs.mkdirSync(path.join(tmp, 'safe'));
    await page.screenshot({ path: path.join(tmp, 'safe', '1.png') });
    const canDecode = await page.evaluate(
      async () => (await VideoDecoder.isConfigSupported({ codec: 'avc1.640032' })).supported,
    );
    await page.context().close();
    let block = false;
    const create = browser.newContext.bind(browser);
    browser.newContext = async (options) => {
      const ctx = await create(options);
      await ctx.addInitScript((rejectDecoder) => {
        const encode = VideoEncoder.isConfigSupported.bind(VideoEncoder);
        VideoEncoder.isConfigSupported = async (cfg) =>
          cfg.codec.startsWith('avc') ? { supported: false, config: cfg } : encode(cfg);
        if (rejectDecoder) {
          const decode = VideoDecoder.isConfigSupported.bind(VideoDecoder);
          VideoDecoder.isConfigSupported = async (cfg) =>
            cfg.codec.startsWith('avc') ? { supported: false, config: cfg } : decode(cfg);
        }
      }, block);
      return ctx;
    };
    const tl = { steps: [] } as unknown as Timeline;
    const makePlan = (fps: number): Plan => ({
      width: 1920,
      height: 1080,
      vw: 640,
      vh: 360,
      fps,
      win: { x: 320, y: 180, w: 1280, h: 720 },
      brand: {},
      stats: { segments: [] },
      template: read(path.join(root, 'templates/gradient-launch.json')),
      cuts: [],
      decisions: [],
      warnings: [],
      frames: Array.from({ length: fps + 7 }, (_, n) => ({
        id: n,
        t: n / fps,
        step: 0,
        camera: { x: 320, y: 180, z: 1 + n / 1000 },
        file: '1.png',
      })),
      sounds: [{ n: 5, kind: 'click' }],
    });
    const attempt = (name: string, opts: Record<string, unknown>, fps = 30) =>
      render(makePlan(fps), tmp, path.join(tmp, name + '.mp4'), opts, tl);
    if (systemFFmpeg() && canDecode && process.env.WV_NO_TRANSCODE !== '1') {
      for (const fps of [30, 60]) {
        const result = await attempt('converted-' + fps, { sfx: fps === 30, frames: true }, fps);
        assert.equal(result.transcode?.status, 'converted', JSON.stringify(result.transcode));
        assert.equal(result.output.codec_name, 'h264');
        assert.equal(result.output.decodedFrames, fps + 7);
        assert.equal(result.output.audio?.codec, fps === 30 ? 'aac' : undefined);
        assert.ok(fs.statSync(result.poster).size > 100);
        assert.ok(result.file.endsWith('.mp4'));
        console.log(
          'converted',
          fps,
          result.output.decodedFrames,
          result.output.maxPtsError,
          result.output.audio?.peak,
        );
      }
      block = true;
      const rejected = await attempt('rejected', { sfx: true, gif: true, webp: true });
      assert.equal(rejected.transcode?.status, 'failed');
      assert.equal(rejected.output.format, 'webm');
      assert.equal(rejected.output.audio?.codec, 'opus');
      assert.ok(rejected.file.endsWith('.webm'));
      for (const suffix of ['webm', 'poster.png', 'webp', 'gif'])
        assert.ok(fs.statSync(path.join(tmp, 'rejected.' + suffix)).size > 100);
      console.log('recovered', rejected.output.decodedFrames, rejected.transcode.reason);
    } else console.log('System FFmpeg or AVC decode unavailable. Skipped optional conversion.');
    const direct = await attempt('direct', { format: 'webm' });
    assert.equal(direct.output.format, 'webm');
    assert.equal(direct.transcode, undefined);
    assert.ok(!fs.readdirSync(tmp).some((n) => n.startsWith('.wv-')));
  });
} finally {
  fs.rmSync(tmp, { recursive: true, force: true });
}
