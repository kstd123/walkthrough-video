// Run after building the CLI: isolated Chrome, synthetic input, no product page.
import { strict as assert } from 'node:assert';
import { build } from 'esbuild';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { launchIsolated } from '../packages/cli/src/browser.ts';
import { root, read, type Timeline } from '../packages/cli/src/common.ts';
import { compile, type Plan } from '../packages/cli/src/plan.ts';
import { localModel } from '../packages/cli/src/editor.ts';

const tl: Timeline = {
  captureId: 'studio-qa',
  mode: 'standard',
  warnings: [],
  calibration: {},
  meta: { title: 'Orbit', url: 'https://private.example/test', tagline: 'Review every change' },
  viewport: { width: 1200, height: 800 },
  capture: { width: 2400, height: 1600 },
  duration: 2,
  events: [
    { type: 'cursor', x: 600, y: 400, step: 0, t: 0 },
    { type: 'click', x: 600, y: 400, step: 0, t: 0.4 },
    { type: 'result', subject: 'panel', box: { x: 480, y: 320, w: 240, h: 160 }, step: 0, t: 0.5 },
  ],
  frames: [{ file: '0.png', t: 0, idx: 0 }],
  steps: [{ i: 0, id: 'first', action: 'click', t: 0, end: 2, ok: true }],
  privacy: { enabled: true, samples: [] },
};
const doc = {
  source: { captureId: tl.captureId },
  steps: [
    { id: 'first', step: 0, caption: 'Create a task · 创建任务', target: '#hidden-selector' },
  ],
};
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'wv-studio-'));
const browser = await launchIsolated();
try {
  const page = await browser.newPage({ viewport: { width: 1260, height: 800 }, locale: 'en-US' });
  const failures: string[] = [];
  page.on('pageerror', (e) => failures.push(e.message));
  page.on('request', (req) => {
    if (/^https?:/.test(req.url())) failures.push(req.url());
  });
  await page.context().setOffline(true);
  const bundle = await build({
    entryPoints: [path.join(root, 'src/canvas-film.ts')],
    write: false,
    format: 'iife',
    bundle: true,
    minify: true,
    globalName: 'film',
    loader: { '.woff2': 'dataurl' },
  });
  await page.addScriptTag({ content: bundle.outputFiles[0].text });
  type FilmWindow = Window &
    typeof globalThis & { film: typeof import('../packages/cli/src/canvas-film.ts') };
  const source = await page.evaluate(async () => {
    const { configureFilmFonts, wrapText } = (window as FilmWindow).film;
    await configureFilmFonts();
    const source = document.createElement('canvas');
    source.width = 2400;
    source.height = 1600;
    const ctx = source.getContext('2d')!;
    ctx.fillStyle = '#129ab1';
    ctx.fillRect(0, 0, source.width, source.height);
    // High-frequency detail makes a stale proxy visibly different from HD.
    ctx.fillStyle = '#fff';
    for (let x = 1010; x < 1390; x += 4) ctx.fillRect(x, 400, 2, 80);
    ctx.font = '600 32px "Walkthrough Inter"';
    const words = wrapText(
      ctx,
      '新增 Walkthrough 示例 · Review',
      ctx.measureText('Walkthrough').width + 1,
    );
    if (!words.includes('Walkthrough')) throw Error('Latin word split');
    return source.toDataURL().split(',')[1];
  });
  fs.mkdirSync(path.join(dir, 'safe'));
  fs.writeFileSync(path.join(dir, 'safe', '0.png'), Buffer.from(source, 'base64'));
  const tplDir = path.join(root, 'templates');
  const templates = fs
    .readdirSync(tplDir)
    .filter((n) => n.endsWith('.json'))
    .sort();
  assert.equal(templates.length, 6);
  let count = 0;
  const options = { aspect: '16:9', 'no-cards': true, brandData: { name: 'Orbit' } };
  for (const aspect of ['16:9', '1:1', '9:16']) {
    const fingerprints = new Set<string>();
    for (const template of templates) {
      const plan = compile(tl, doc, read(path.join(tplDir, template)), { ...options, aspect });
      const result = await page.evaluate(
        async ({ plan: p, source }) => {
          const { drawFrame } = (window as FilmWindow).film;
          const c = document.createElement('canvas');
          c.width = p.width;
          c.height = p.height;
          // Force one raster backend throughout this readback-heavy pixel test.
          const ctx = c.getContext('2d', {
            alpha: false,
            colorSpace: 'srgb',
            willReadFrequently: true,
          })!;
          const png = new Image();
          png.src = 'data:image/png;base64,' + source;
          await png.decode();
          const image = await createImageBitmap(png);
          const n = p.frames.findIndex((f) => f.pulse === 0);
          drawFrame(ctx, p, { image }, n);
          const pixel = (x: number, y: number) =>
            [...ctx.getImageData(x, y, 1, 1).data].slice(0, 3);
          const mid = p.win.y + p.win.h / 2;
          const center = p.width / 2;
          const product = pixel(center - 50, mid);
          const camera = p.frames[n].camera;
          const scale = Math.max(p.win.w / p.vw, p.win.h / p.vh) * camera.z;
          const cursor = pixel(
            center + (600 - camera.x) * scale + 4,
            mid + (400 - camera.y) * scale + 13,
          );
          const fingerprint = [pixel(5, 5), pixel(c.width - 5, c.height - 5)];
          const once = c.toDataURL();
          drawFrame(ctx, p, { image }, n + 1);
          drawFrame(ctx, p, { image }, n);
          if (c.toDataURL() !== once) throw Error('Non-deterministic film frame: ' + p.template.id);
          const last = p.frames.length - 1;
          drawFrame(ctx, p, { image }, last);
          const noCredit = c.toDataURL();
          if (p.template.id === 'gradient-launch') {
            // The plan, file and camera are unchanged. A replacement bitmap
            // must still invalidate the scaled crop on this same canvas.
            const thumbnail = await createImageBitmap(png, { resizeWidth: 480 });
            drawFrame(ctx, p, { image: thumbnail }, last);
            if (c.toDataURL() === noCredit) throw Error('Old crop survived a resolution switch');
            drawFrame(ctx, p, { image }, last);
            if (c.toDataURL() !== noCredit) throw Error('Full resolution crop was not restored');
            thumbnail.close();
          }
          p.brand.credit = true;
          drawFrame(ctx, p, { image }, last);
          if (c.toDataURL() === noCredit) throw Error('Missing opt-in credit');
          drawFrame(ctx, p, { image }, n);
          if (c.toDataURL() !== once) throw Error('Credit appeared before the ending');
          image.close();
          return { fingerprint, product, cursor };
        },
        { plan, source },
      );
      assert.ok(
        result.product.every((v, i) => Math.abs(v - [18, 154, 177][i]) <= 2),
        template + ' missing content',
      );
      assert.ok(
        result.cursor.every((v) => v < 65),
        template + ' missing cursor',
      );
      fingerprints.add(JSON.stringify(result.fingerprint));
      count++;
    }
    assert.equal(fingerprints.size, templates.length, 'Distinct backgrounds for ' + aspect);
  }
  console.log(
    'Verified',
    count,
    'Canvas templates/aspects, deterministic seeks, pointer position and credits.',
  );
  const { preview } = await import('../packages/cli/src/preview.ts');
  const plan: Plan = compile(tl, doc, read(path.join(tplDir, 'gradient-launch.json')), options);
  const editor = localModel(tl, doc, options, plan);
  plan.warnings.push('</script><script>window.injection=true</script>');
  const file = await preview(plan, dir, path.join(dir, 'review'), { editor, sfx: true });
  const html = fs.readFileSync(file, 'utf8');
  assert.doesNotMatch(html, /private\.example|hidden-selector|<script>window.injection/);
  const copy = path.join(dir, 'single.html');
  fs.copyFileSync(file, copy);
  const canvas = page.locator('canvas');
  await page.goto(pathToFileURL(copy).href);
  await page.waitForSelector('canvas[data-frame="0"]', { timeout: 8000 });
  assert.doesNotMatch(
    await page.innerText('#shots'),
    /\p{Script=Han}/u,
    'Camera controls must match the English review UI',
  );
  await page.click('#next');
  await page.waitForSelector('canvas[data-frame="1"]');
  await page.click('#prev');
  await page.waitForSelector('canvas[data-frame="0"][data-quality=proxy]');
  const proxy = await canvas.evaluate((c) => (c as HTMLCanvasElement).toDataURL());
  await page.click('#hd');
  await page.waitForSelector('canvas[data-frame="0"][data-quality=full]');
  const pixels = await canvas.evaluate((c) => (c as HTMLCanvasElement).toDataURL());
  assert.notEqual(proxy === pixels, true, 'Proxy pixels reused in HD');
  // Same source file and frame, independently loaded export bundle.
  const reference = await browser.newPage();
  await reference.addScriptTag({ content: bundle.outputFiles[0].text });
  const expected = await reference.evaluate(
    async ({ plan, source }) => {
      const { configureFilmFonts, drawFrame } = (window as FilmWindow).film;
      await configureFilmFonts();
      const c = document.createElement('canvas');
      c.width = plan.width;
      c.height = plan.height;
      const ctx = c.getContext('2d', { alpha: false, colorSpace: 'srgb' })!;
      const img = new Image();
      img.src = 'data:image/png;base64,' + source;
      await img.decode();
      const image = await createImageBitmap(img);
      drawFrame(ctx, plan, { image }, 0);
      image.close();
      return c.toDataURL();
    },
    { plan, source },
  );
  assert.equal(pixels === expected, true, 'HD preview / export bitmap mismatch');
  await page.click('#play');
  await page.waitForFunction(() => Number(document.querySelector('canvas')?.dataset.frame) > 1);
  await page.click('#play');
  await page.fill('#caption', 'Change this text 修改字幕');
  await page.selectOption('#camera', 'lock');
  await page.click('#plus');
  await page.click('#undo');
  assert.equal(await page.inputValue('#hold'), '0');
  await page.click('#redo');
  assert.equal(await page.inputValue('#hold'), '1');
  const saved = page.waitForEvent('download');
  await page.click('#save');
  const changes = JSON.parse(fs.readFileSync(await (await saved).path(), 'utf8'));
  assert.deepEqual(changes, {
    captureId: tl.captureId,
    steps: [
      { id: 'first', caption: 'Change this text 修改字幕', lock: true, zoom: 'auto', holdMs: 1000 },
    ],
  });
  assert.equal(await page.textContent('#problem'), '');
  for (const width of [390, 1280]) {
    await page.setViewportSize({ width, height: 840 });
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), width);
    if (process.env.WV_STUDIO_SHOTS)
      await page.screenshot({
        path: path.join(process.env.WV_STUDIO_SHOTS, 'studio-' + width + '.png'),
        fullPage: true,
      });
  }
  assert.deepEqual(failures, []);
  console.log(
    'Offline player accepted one standalone HTML, HD parity, playback, seek, edits, undo, redo and changes export.',
  );
} finally {
  await browser.close();
  fs.rmSync(dir, { recursive: true, force: true });
}
