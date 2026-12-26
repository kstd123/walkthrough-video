// Synthetic local regression cases only. Neither a device nor an external site is used.
import assert from 'node:assert/strict';
import os from 'node:os';
import fs from 'node:fs';
import path from 'node:path';
import { main } from '../packages/cli/src/main.ts';
import { save, read, type Step } from '../packages/cli/src/common.ts';
import { visibility } from '../packages/cli/src/visibility.ts';
import { build } from 'esbuild';
import { autoPacing } from '../packages/cli/src/pacing.ts';
import { withBrowserPool, sessionBrowser } from '../packages/cli/src/browser.ts';

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'wv-visual-'));
try {
  await withBrowserPool(async () => {
    const browser = await sessionBrowser();
    const page = await browser.newPage({ viewport: { width: 800, height: 630 } });
    const meter = await build({
      entryPoints: ['packages/cli/src/motion.ts'], format: 'iife', globalName: 'meters',
      bundle: true, write: false, platform: 'browser',
    });
    await page.addScriptTag({ content: meter.outputFiles[0].text });
    const motion = await page.evaluate(() => {
      const canvas = document.createElement('canvas');
      canvas.width = 500;
      canvas.height = 400;
      const ctx = canvas.getContext('2d')!;
      const input = {
        width: 500, height: 400, fps: 60,
        win: { x: 100, y: 100, w: 300, h: 200 }, vw: 300, vh: 200, cuts: [5],
        frames: [0, 5, 10, 15, 20, 90, 90, 95].map((x, n) => ({
          camera: { x: 150 + x, y: 100, z: 1.2 },
          cursor: { x: n % 2 ? 180 : 235, y: 144 },
          pulse: n === 3 ? 0.84 : undefined,
        })),
      };
      const check = (window as any).meters.cameraMeter(input);
      for (let n = 0; n < input.frames.length; n++) {
        // Animated surround. The application itself freezes for three frames.
        ctx.fillStyle = n % 2 ? 'red' : 'blue';
        ctx.fillRect(0, 0, canvas.width, canvas.height);
        ctx.fillStyle = 'white';
        ctx.fillRect(100, 100, 300, 200);
        ctx.fillStyle = 'black';
        ctx.fillRect(n === 0 ? 150 : n < 7 ? 155 : 165, 136, 100, 90);
        // A moving pointer alone would clear the ten-pixel change threshold.
        const { cursor, camera, pulse } = input.frames[n];
        const x = 250 + (cursor.x - camera.x) * camera.z, y = 200 + (cursor.y - camera.y) * camera.z;
        ctx.fillRect(x, y, 7, 10);
        if (pulse != null) {
          ctx.beginPath();
          ctx.arc(x, y, (15 + 32 * pulse) * canvas.height / 1080, 0, Math.PI * 2);
          ctx.stroke();
        }
        if (check.needsFrame(n)) check.frame(canvas, n);
      }
      return check.result();
    });
    assert.deepEqual(motion, { samples: 5, stationary: 3, longest: 3, unknown: 0 });
    console.log('Frozen pan detected despite moving cursor, pulse and backdrop. Hold and cut excluded.');
    const checks = await build({
      entryPoints: ['packages/cli/src/visual.ts'], format: 'iife', globalName: 'visual',
      bundle: true, write: false, platform: 'browser',
    });
    await page.addScriptTag({ content: checks.outputFiles[0].text });
    const filtered = await page.evaluate(async () => {
      const canvas = document.createElement('canvas');
      canvas.width = 800;
      canvas.height = 630;
      const ctx = canvas.getContext('2d')!;
      const probe = (window as any).visual.sourceMeter({
        vw: 800, vh: 630, checks: [1, 2].map(at => ({
          before: 0, at, step: 1, kind: 'search', box: { x: 100, y: 400, w: 92, h: 20 },
          exclude: { x: 60, y: 320, w: 120, h: 32 }, field: { x: 220, y: 320, w: 120, h: 32 },
        })),
      });
      ctx.fillStyle = 'white';
      ctx.fillRect(0, 0, 800, 630);
      ctx.fillStyle = 'black';
      ctx.fillRect(100, 400, 92, 20);
      for (const n of [0, 1, 2]) {
        if (n === 1) {
          ctx.fillRect(0, 0, 800, 40); // Unrelated banner changed.
          ctx.fillRect(60, 320, 120, 32);
          ctx.fillRect(220, 320, 120, 32);
        }
        if (n === 2) ctx.fillRect(110, 445, 100, 24);
        const frame = await createImageBitmap(canvas);
        probe.frame(frame, n);
        frame.close();
      }
      return probe.result().map((s: { changed: number }) => s.changed);
    });
    assert.equal(filtered[0], 0);
    assert.ok(filtered[1] > 30);
    console.log('Filter check ignores unrelated banners and both input positions');
    await page.setContent('<div id="long" style="overflow:hidden;white-space:nowrap;text-overflow:ellipsis;width:54px">Long label that must not be silently cropped</div>' +
      '<button id="a" style="position:absolute;top:260px;left:40px">Apply</button>' +
      '<aside style="position:absolute;inset:250px 0 0;background:white"></aside>');
    assert.ok((await page.locator('#long').evaluate(visibility)).clipped);
    assert.equal((await page.locator('#a').evaluate(visibility)).obscured, 9);
    await page.evaluate(() => {
      document.querySelector('aside')!.remove();
      Object.defineProperty(navigator, 'virtualKeyboard', { configurable: true, value: { boundingRect: new DOMRect(0, 250, 800, 380) } });
    });
    assert.ok((await page.locator('#a').evaluate(visibility)).covered);

    await page.evaluate(() => Reflect.deleteProperty(navigator, 'virtualKeyboard'));
    // Real browser request in flight, intercepted locally. No DNS or server request.
    let complete!: () => void;
    const slow = new Promise<void>(resolve => { complete = resolve; });
    await page.route('http://127.0.0.1/**', async route => {
      await slow;
      await route.fulfill({ body: 'complete', headers: { 'Access-Control-Allow-Origin': '*' } });
    });
    const tl = { calibration: { epochMs: Date.now() - 2000 }, frames: [{ t: 0, idx: 0, file: '0.jpg' }] };
    const pace = autoPacing(page, tl, true);
    const step = () => ({ action: 'wait', i: 0, t: 0, end: 0, id: 'pause', ok: true }) as Step;
    const goal = step();
    await page.waitForTimeout(220);
    await pace(goal, 680);
    assert.ok((goal.readHoldMs ?? 0) > 100);
    const load = page.waitForEvent('request');
    const pending = page.evaluate(() => fetch('http://127.0.0.1/test').then(r => r.text()));
    await load;
    const blocked = step();
    await pace(blocked, 380);
    assert.equal(blocked.readHoldMs, undefined, 'a pending request needs the actual recording clock');
    complete();
    assert.equal(await pending, 'complete');
    await page.evaluate(() => document.body.animate([{ opacity: 0.1 }, { opacity: 1 }], {
      duration: 1000, iterations: Infinity,
    }).playState);
    await page.waitForTimeout(240);
    await pace(blocked, 300);
    assert.equal(blocked.readHoldMs, undefined, 'a live animation must not be turned into a hold');
    await page.close();
  });
  console.log('Clipping, overlay, virtual keyboard, network response and animation checks passed');

  // An already visible status with no real change must not pass just because the camera moved.
  fs.writeFileSync(path.join(root, 'index.html'), '<!doctype html><meta charset=utf-8>' +
    '<button id="button" style="margin:120px">Check</button>' +
    '<p id="state" style="margin-left:205px;width:240px">No change</p>');
  const story = path.join(root, 'story.json');
  const out = path.join(root, 'no-change');
  save(story, {
    url: './index.html', endHoldMs: 300,
    steps: [
      { action: 'wait', ms: 450 },
      { action: 'click', target: '#button', result: '#state', resultText: 'No change', readMs: 600,
        caption: 'A very long line with many words '.repeat(10) },
    ],
  });
  await main(['run', story, '--mode', 'standard', '--no-cards', '--no-preview', '--out', out]);
  const result = read(path.join(out, 'render-report.json')).renders[0];
  assert.equal(result.qa.status, 'review');
  assert.ok(result.qa.warnings.some((text: string) => text.includes('no clear result change')));
  assert.ok(result.qa.warnings.some((text: string) => text.includes('shorten the caption')));
  assert.equal(result.sourceChanges[0].changed, 0);
  assert.ok(result.decodedResults[0].contrast > 16);
  const capture = read(path.join(out, 'capture', 'timeline.json'));
  assert.ok(capture.steps[0].end - capture.steps[0].t >= 0.43, 'user-authored wait must remain real');
  assert.ok(capture.steps.every((s: Step) => s.readHoldMs == null));
  console.log('No-change response and unreadable caption correctly require review');
} finally {
  fs.rmSync(root, { recursive: true, force: true });
}
