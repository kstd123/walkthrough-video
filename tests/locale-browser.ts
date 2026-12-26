// Capture real interactions in temporary isolated browser profiles. No network or devices.
import assert from 'node:assert/strict';
import os from 'node:os';
import path from 'node:path';
import fs from 'node:fs';
import { spawnSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';
import { sessionBrowser, withBrowserPool } from '../packages/cli/src/browser.ts';
import { read, type Options } from '../packages/cli/src/common.ts';
import { copy, locales, type Locale } from '../packages/cli/src/locale.ts';

const expected = { en: 'New task', 'zh-CN': '新任务', ja: '新しいタスク', de: 'Neue Aufgabe' };
const local: Locale = process.platform === 'win32' ? 'de'
  : process.platform === 'darwin' ? (process.arch === 'arm64' ? 'ja' : 'zh-CN') : 'en';
for (const locale of process.env.CI && !process.env.WV_ALL_LOCALES ? [local] : locales) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'wv-locale-'));
  try {
    const run = spawnSync(process.execPath, [
      'packages/cli/dist/cli.mjs', 'demo', '--mode', 'standard', '--locale', locale,
      '--aspect', locale === 'de' || locale === 'ja' ? '9:16' : '16:9', '--out', dir,
    ], { encoding: 'utf8', env: { ...process.env, WV_OFFLINE: '1', LANG: 'en_US.UTF-8' }, timeout: 180000 });
    if (run.status !== 0) throw run.error || Error(run.stderr);
    const report = read(path.join(dir, 'render-report.json'));
    assert.equal(report.locale, locale);
    const board = read(path.join(dir, 'storyboard.json'));
    const timeline = read(path.join(report.capture, 'timeline.json'));
    const [movie] = report.renders;
    const plan = read(movie.plan);
    assert.equal(board.lang, locale);
    assert.equal(plan.locale, locale);
    assert.deepEqual(board.steps.filter((s: Options) => s.action === 'type').map((s: Options) => s.text),
      [expected[locale], expected[locale]]);
    const results = timeline.events.filter((e: Options) => e.subject === 'result');
    assert.deepEqual(results.map((e: Options) => e.match), ['exact', 'exact']);
    // English "New task" also matches the toolbar button "+ New task" by substring.
    // The created row and its filtered title must occupy the same result region.
    assert.ok(Math.abs(results[0].box.x - results[1].box.x) <= 2);
    assert.ok(Math.abs(results[0].box.w - results[1].box.w) <= 2);
    assert.ok(movie.decodedResults.every((c: Options) => c.contrast >= 16));
    assert.equal(movie.sourceChanges.length, 3);
    assert.ok(movie.sourceChanges.every((c: Options) => c.changed >= 8));
    assert.ok(results[1].field?.w > 0);
    const field = movie.qa.framing.find((f: Options) => f.kind === 'field');
    if (movie.aspect === '16:9') assert.ok(field?.visible >= 0.99);
    else assert.equal(field, undefined);
    assert.ok(movie.qa.framing.every((c: Options) => c.visible >= 0.97));
    assert.equal(movie.qa.status, 'checked', JSON.stringify(movie.qa.warnings));
    assert.equal(movie.output.decodedFrames, plan.frames.length);
    assert.ok(movie.output.audio.peak > 0);
    assert.equal(plan.sounds.filter((s: Options) => s.kind === 'typing').length, 2);
    const captions = [...new Set(plan.frames.map((f: Options) => f.caption).filter(Boolean))];
    const { demo, createTask, enter, saved, find } = copy[locale];
    assert.deepEqual(captions, [demo, createTask, enter, saved, find]);
    assert.ok(fs.readFileSync(movie.review, 'utf8').includes(find));
    await withBrowserPool(async () => {
      const browser = await sessionBrowser();
      const page = await browser.newPage({ locale: 'en-US', viewport: { width: 375, height: 780 } });
      try {
        const errors: string[] = [];
        page.on('pageerror', e => errors.push(String(e)));
        await page.route(/^https?:/, (route) => {
          errors.push('Unexpected network request');
          return route.abort();
        });
        await page.goto(pathToFileURL(movie.review).href);
        await page.waitForSelector('canvas[data-frame="0"]');
        assert.equal(await page.locator('html').getAttribute('lang'), locale);
        const save = { en: 'Save changes', 'zh-CN': '保存修改文件', ja: '変更を保存', de: 'Speichern' };
        assert.equal(await page.locator('#save').innerText(), save[locale]);
        await page.locator('#next').click();
        await page.waitForSelector('canvas[data-frame="1"]');
        for (const width of [375, 768, 1280]) {
          await page.setViewportSize({ width, height: 800 });
          assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1),
            'Player overflow at ' + width + ' in ' + locale);
        }
        assert.deepEqual(errors, []);
      } finally {
        await page.close();
      }
    });
    console.log(locale, movie.aspect, movie.output.decodedFrames, captions, movie.completedMs);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}
