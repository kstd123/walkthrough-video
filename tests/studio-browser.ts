// Explicit local, device-free acceptance. Run after npm run build.
// Uses the same browser isolation, encoder, player and verification as the CLI.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { withBrowserPool, sessionBrowser } from '../packages/cli/src/browser.ts';
import { swift, kotlin, fixtureGraph } from './studio-fixtures.ts';
import { read, save } from '../packages/cli/src/common.ts';
import { parse } from '../packages/cli/src/main.ts';
import { studio, prepareStudio } from '../packages/cli/src/studio/run.ts';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'wv-source-test-'));
try {
  await withBrowserPool(async () => {
    const out = path.join(dir, 'output');
    fs.writeFileSync(path.join(dir, 'Venue.swift'), swift);
    fs.writeFileSync(path.join(dir, 'Venue.kt'), kotlin);
    // Keep the full 4K60 gate on Apple Silicon. Other CI hosts exercise the
    // same two adapters and 60 Hz pacing at 1080p with software encoders.
    const hd = process.argv.includes('--hd') ||
      (process.argv.includes('--ci') && !(process.platform === 'darwin' && process.arch === 'arm64'));
    await studio(parse(['studio', 'Show Reserve ' + (hd ? '1080p' : '4k') + ' 60fps', '--source', dir, '--out', out]));
    const summary = read(path.join(out, 'render-report.json'));
    assert.equal(summary.deviceCapture, false);
    assert.equal(summary.outputs.length, 2);
    const browser = await sessionBrowser();
    const page = await browser.newPage();
    const errors: string[] = [];
    page.on('pageerror', (err) => errors.push(String(err)));
    await page.route(/^https?:/, (r) => {
      errors.push(r.request().url());
      return r.abort();
    });
    for (const platform of ['ios', 'android']) {
      const info = read(path.join(out, platform, 'render-report.json'));
      assert.equal(info.evidence.adapter, 'static');
      assert.equal(info.evidence.steps[0].action.file, platform === 'ios' ? 'Venue.swift' : 'Venue.kt');
      assert.equal(info.evidence.steps[0].result.text, 'Seat reserved');
      assert.equal(info.evidence.digest, summary.outputs[0].evidence.digest);
      assert.equal(info.output.width, hd ? 1080 : 2160);
      assert.equal(info.output.height, hd ? 1920 : 3840);
      assert.equal(info.output.avg_frame_rate, '60/1');
      assert.equal(info.output.decodedFrames, 384);
      assert.ok(info.output.maxPtsError <= 0.000501);
      assert.ok(info.output.audio.peak > 0);
      assert.ok(info.studioChecks[0].changed > 500);
      await page.goto(pathToFileURL(info.review).href);
      await page.waitForSelector('canvas[data-frame="0"]');
      await page.locator('#shots button').last().click();
      await page.waitForFunction(() => Number(document.querySelector('canvas')?.dataset.frame) > 200);
      assert.equal(await page.locator('#problem').innerText(), '');
      if (!hd) assert.ok(await page.locator('#hd').isHidden());
      console.log(platform, info.output.codec_name, info.output.decodedFrames, info.studioChecks[0]);
    }
    for (const platform of ['ios', 'android'] as const) {
      const locale = platform === 'ios' ? 'ja' : 'de';
      const args = ['tutorial', 'Reserve', '--source', dir, '--platform', platform, '--locale', locale];
      const inspected = prepareStudio(parse(['studio', 'inspect', ...args]));
      const digest = inspected.jobs[0].evidence.digest;
      const graph = path.join(dir, 'private-' + platform + '.json');
      save(graph, fixtureGraph(digest, platform));
      const output = path.join(dir, 'graph-' + platform);
      await studio(parse(['studio', ...args, '--recipe', graph, '--out', output, '--quality', '1080p', '--fps', '30']));
      const info = read(path.join(output, platform, 'render-report.json'));
      assert.equal(info.evidence.method, 'agent-graph');
      assert.equal(info.evidence.digest, digest);
      assert.equal(info.locale, locale);
      assert.equal(info.qa.status, 'checked', info.qa.warnings.join(', '));
      assert.equal(info.deviceCapture, false);
      assert.ok(info.output.decodedFrames > 120);
      assert.ok(info.output.pixelFrames >= 2);
      assert.ok(info.output.audio.peak > 0);
      assert.ok(info.studioChecks[0].feedbackPixels >= 8);
      await page.goto(pathToFileURL(info.review).href);
      await page.waitForSelector('canvas[data-frame="0"]');
      assert.equal(await page.locator('#problem').innerText(), '');
      console.log('agent-graph', platform, locale, info.output.decodedFrames, info.studioChecks[0]);
    }
    assert.deepEqual(errors, []);
    await page.close();
    // Valid geometry alone is insufficient. A completely opaque layer hides the entire action.
    const scene = read(path.join(out, 'ios', 'scene.json'));
    scene.layers.push({ box: [0, 0, scene.width, scene.height], ink: '#ffffff' });
    const hidden = path.join(dir, 'hidden.json'),
      bad = path.join(dir, 'bad');
    save(hidden, scene);
    await assert.rejects(
      () =>
        studio(
          parse(['studio', '--scene', hidden, '--quality', '1080p', '--fps', '30', '--no-sfx', '--out', bad]),
        ),
      /No visible result in Studio/,
    );
    assert.ok(!fs.existsSync(path.join(bad, 'render-report.json')));
    assert.ok(!fs.readdirSync(path.join(bad, 'ios')).some((s) => /\.(mp4|webm)$/.test(s)));
    console.log('Invisible result rejected without publishing a movie.');
  });
} finally {
  fs.rmSync(dir, { recursive: true, force: true });
}
