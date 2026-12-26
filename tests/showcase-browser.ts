// Run following npm run showcase. Validate the files and interactive player in
// a temporary, offline profile. No external images, product pages or devices.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { sessionBrowser, withBrowserPool } from '../packages/cli/src/browser.ts';
import { read } from '../packages/cli/src/common.ts';
import { copy, locales } from '../packages/cli/src/locale.ts';

const dir = path.resolve(process.argv[2] || 'out/v4.1-showcase');
const shots = process.argv[3] && path.resolve(process.argv[3]);
if (shots) fs.mkdirSync(shots, { recursive: true });
const labels = { en: 'English', 'zh-CN': '简体中文', ja: '日本語', de: 'Deutsch' };
const kinds = ['web', 'portrait', 'ios', 'android'];
await withBrowserPool(async () => {
  const browser = await sessionBrowser();
  const page = await browser.newPage({ locale: 'en-US', viewport: { width: 1360, height: 950 } });
  const errors: string[] = [];
  page.on('pageerror', e => errors.push(String(e)));
  await page.route(/^https?:/, route => {
    errors.push('Unplanned request');
    return route.abort();
  });
  try {
    await page.goto(pathToFileURL(path.join(dir, 'index.html')).href);
    const select = page.locator('#lang');
    for (const locale of locales) {
      await select.selectOption({ label: labels[locale] });
      const lang = path.join(dir, locale);
      const report = read(path.join(lang, 'manifest.json'));
      assert.equal(report.locale, locale);
      assert.equal(report.outputs.length, 4);
      assert.equal(await page.locator('html').getAttribute('lang'), locale);
      assert.deepEqual(report.outputs[0].clicks, report.outputs[1].clicks);
      for (const [i, info] of report.outputs.entries()) {
        assert.equal(info.name, kinds[i]);
        if (info.type === 'web') {
          assert.equal(info.taskName, copy[locale].task);
          assert.ok(info.captions.includes(copy[locale].find));
          assert.ok(info.camera.samples > 0 && !info.camera.stationary && !info.camera.unknown);
        } else {
          assert.equal(info.type, 'simulation');
          assert.ok(info.feedbackPixels > 8);
        }
        const file = path.join(lang, info.name + '.mp4');
        assert.equal(createHash('sha256').update(fs.readFileSync(file)).digest('hex'), info.sha256);
        const item = page.locator('nav button').nth(i);
        await item.click();
        assert.equal(new URL(page.url()).hash, '#' + locale + '/' + info.name);
        const url = pathToFileURL(file).href;
        assert.equal(await page.locator('#download').getAttribute('href'), url);
        await page.waitForFunction(url => {
          const v = document.querySelector('video')!;
          if (v.error) throw Error(v.error.message);
          return v.readyState >= 1 && v.currentSrc === url && [...document.images].every(img => img.naturalWidth);
        }, url);
        const video = await page.locator('video').evaluate(async (element: HTMLVideoElement, at: number) => {
          element.muted = true;
          element.currentTime = at;
          await element.play();
          await new Promise<void>(resolve => element.requestVideoFrameCallback(() => resolve()));
          element.pause();
          return [element.videoWidth, element.videoHeight, element.duration, element.currentTime];
        }, info.clicks[0] / 60);
        assert.deepEqual(video.slice(0, 2), [info.width, info.height]);
        assert.ok(Math.abs(video[2] - info.duration) < 0.12);
        assert.ok(video[3] >= info.clicks[0] / 60 - 0.05);
        await page.locator('#play').click();
        await page.waitForFunction(() => !document.querySelector('video')!.paused);
        await page.locator('#play').click();
        assert.equal(await page.locator('video').evaluate((v: HTMLVideoElement) => v.paused), true);
        await page.locator('#sound').click();
        assert.equal(await page.locator('video').evaluate((v: HTMLVideoElement) => v.muted), false);
        await page.locator('#sound').click();
        await page.locator('#seek').press('ArrowRight');
        await page.waitForFunction((at) => {
          const v = document.querySelector('video')!;
          return !v.seeking && v.currentTime > at;
        }, video[3]);
        assert.equal(await page.locator('#problem').innerText(), '');
        assert.equal(await page.locator('video').evaluate((v: HTMLVideoElement) => v.controls), false);
        for (const width of [1360, 375]) {
          await page.setViewportSize({ width, height: width === 375 ? 812 : 950 });
          assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1));
          assert.ok(await page.evaluate(() => {
            const v = document.querySelector('video')!.getBoundingClientRect();
            return v.bottom <= document.querySelector('.bar')!.getBoundingClientRect().top + 1;
          }), 'Controls must not cover captions');
          assert.equal(await item.getAttribute('aria-pressed'), 'true');
          if (shots && locale === 'zh-CN' && [0, 3].includes(i))
            await page.screenshot({ path: path.join(shots, info.name + '-' + width + '.jpg'), fullPage: true });
        }
      }
      console.log(locale, '4 movies played, metadata, hashes, mobile and desktop layout checked');
    }
    await page.reload();
    await page.waitForSelector('nav button[aria-pressed=true]');
    assert.equal(await page.locator('#lang').inputValue(), 'de');
    assert.equal(await page.locator('nav button[aria-pressed=true] b').evaluate(el => el.firstChild?.textContent), 'Android');
    // Test the actual <picture> snippets with no GitHub or CDN requests.
    const root = path.resolve(import.meta.dirname, '..');
    const previews = pathToFileURL(path.join(root, 'docs/previews')).href + '/';
    const pictures = locales.map(locale => {
      const file = locale === 'en' ? 'README.md' : 'README.' + locale + '.md';
      const snippet = fs.readFileSync(path.join(root, file), 'utf8').match(/<picture>[\s\S]*?<\/picture>/)?.[0];
      assert.ok(snippet);
      return snippet.replaceAll('docs/previews/', previews);
    });
    for (const [width, motion] of [[375, 'reduce'], [1360, 'no-preference']] as const) {
      await page.setViewportSize({ width, height: 900 });
      await page.emulateMedia({ reducedMotion: motion });
      await page.setContent('<!doctype html><meta charset=utf-8>' + pictures.join(''));
      for (const [i, locale] of locales.entries()) {
        const displayed = await page.locator('img').nth(i).evaluate(async (img: HTMLImageElement) => {
          await img.decode();
          return [img.currentSrc, img.naturalWidth, img.naturalHeight, img.getBoundingClientRect().right <= innerWidth];
        });
        assert.deepEqual(displayed, [previews + locale + (motion === 'reduce' ? '-still' : '') + '.webp', 1220, 414, true]);
      }
    }
    console.log('Gallery deep links and 8 responsive README image sources checked');
    assert.deepEqual(errors, []);
  } finally {
    await page.close();
  }
});
