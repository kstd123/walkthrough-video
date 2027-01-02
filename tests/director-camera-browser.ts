// Local synthetic integration test for the actual capture, encoder and offline player.
// Intercept all document requests. No external product or network is involved.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { pathToFileURL } from 'node:url';
import { withBrowserPool, sessionBrowser } from '../packages/cli/src/browser.ts';
import { mkdir, read, root } from '../packages/cli/src/common.ts';
import { record } from '../packages/cli/src/record.ts';
import { compile } from '../packages/cli/src/plan.ts';
import { localModel } from '../packages/cli/src/editor.ts';
import { preview } from '../packages/cli/src/preview.ts';
import { render } from '../packages/cli/src/render.ts';
import { quality, deliveryQuality } from '../packages/cli/src/quality.ts';
import { buildEditTimeline } from '../packages/cli/src/timeline.mjs';

// Keep the full desktop test available. A software-rendered CI VM can
// saturate when reading a 2880x1800 surface twice during a drag. The
// compact fixture keeps the same 800px target, drag distance and frame
// budget, while the capture reads 1800x1200 pixels at 2x device scale.
const compact = process.argv.includes('--compact');
const viewport = compact ? { width: 900, height: 600 } : { width: 1440, height: 900 };
const fixture = `<!doctype html><style>
body {font: 22px sans-serif; margin:80px; background:linear-gradient(120deg,#eef,#fff)}
#zone {width:800px; height:320px; background:repeating-linear-gradient(112deg,#fcfbff 0px 30px,#bdc8fc 32px 34px)}
#position {position:relative; top:100px; left:190px; width:150px; padding:8px; background:#6343ff; color:white}
@media(max-width:900px) {
  body{margin:20px} h1{margin:0;font-size:30px} p{margin:8px 0}
}
</style><h1>Pointer path</h1>
<div id="zone"><div id="position">Position</div></div><p>Waiting</p>
<button id="paint">Paint</button><div id="fill" style="width:150px;height:110px;background:white"></div>
<script>
const zone=document.querySelector('#zone'), box=document.querySelector('#position');
zone.onpointerdown=e=>zone.setPointerCapture(e.pointerId);
zone.onpointermove=e=>{if(e.buttons) box.style.left=(e.clientX-85)+'px'};
zone.onpointerup=()=>document.querySelector('p').textContent='Moved';
document.querySelector('#paint').onclick=()=>document.querySelector('#fill').style.backgroundColor='#123456';
onkeydown=e=>{if(e.key==='Enter')document.querySelector('p').textContent='Finished'};
</script>`;
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'wv-camera-test-'));
try {
  await withBrowserPool(async () => {
    const dir = mkdir(path.join(tmp, 'source'));
    const opts = { 'no-cards': true, 'no-trim': true, aspect: '16:9', fps: 60, sfx: true };
    const { tl, board } = await record({
      directed: true, viewport, title: 'Pointer path',
      url: 'http://127.0.0.1:45678/', endHoldMs: 1900,
      steps: [
        { action: 'wait', ms: 1600 },
        { action: 'drag', target: '#zone', point: [0.25, 0.39], toPoint: [0.68, 0.39],
          expect: { kind: 'text', target: 'p', text: 'Moved' } },
        { action: 'press', key: 'Enter', expect: { kind: 'text', target: 'p', text: 'Finished' } },
        { action: 'click', target: '#paint',
          expect: { kind: 'style', target: '#fill', property: 'background-color' } },
      ],
    }, dir, tmp, opts, {
      prepare: async page => {
        await page.route('**/*', route => route.fulfill({ contentType: 'text/html', body: fixture }));
      },
    });
    const edit = buildEditTimeline({ timeline: tl, storyboard: board, storyboardPath: '',
      outDir: tmp, captureDir: dir });
    Object.assign(edit.source, { captureId: tl.captureId });
    const plan = compile(tl, edit, read(root + '/templates/keynote-minimal.json'), opts);
    const q = quality(plan, tl);
    console.log(JSON.stringify({ viewport, capture: tl.capture, samples: tl.calibration.dragSampling,
      drags: q.director?.drags, failures: q.director?.failures }));
    assert.equal(plan.fps, 60);
    assert.deepEqual([plan.width,plan.height], [1920,1080]);
    assert.ok(q.director && q.director.peakZoom > 1.1);
    assert.equal(q.director?.passed, true, q.director?.failures.join(', '));
    assert.equal(q.director.drags[0].visible, 1);
    assert.equal(q.director.results, 3);
    assert.ok(q.director.motionFrames > 0);
    const stem = path.join(tmp, 'check');
    const output = await render(plan, dir, stem + '.mp4', opts, tl);
    const report = deliveryQuality(q, output, opts);
    console.log(JSON.stringify({ camera: output.decodedCamera, results: output.decodedResults,
      quality: report.director, frames: output.output.decodedFrames, peak: output.output.audio?.peak }));
    assert.ok(report.director?.passed, report.director?.failures.join(', '));
    const solid = output.decodedResults.find(c => c.effect === 'style');
    // Edge ringing can raise maximum contrast on software H.264 encoders.
    // Verify every interior sample against the actual #123456 fill instead.
    assert.equal(solid?.swatch?.length, 36);
    assert.ok(solid!.swatch!.every((channel, i) => Math.abs(channel - [18, 52, 86][i % 3]) <= 8));
    const flat = output.decodedResults.map(c => c.effect ? { ...c, contrast: 0 } : c);
    assert.ok(deliveryQuality(q, { ...output, decodedResults: flat }, opts).director?.passed);
    const masked = output.decodedResults.map(c => c.effect ? { ...c, swatch: Array(36).fill(0) } : c);
    assert.equal(deliveryQuality(q, { ...output, decodedResults: masked }, opts).status, 'blocked');
    const unchanged = output.sourceChanges.map(c => c.effect ? { ...c, changed: 0 } : c);
    assert.equal(deliveryQuality(q, { ...output, sourceChanges: unchanged }, opts).status, 'blocked');
    assert.ok(output.output.audio?.peak);
    const html = await preview(plan, dir, stem, { ...opts, editor: localModel(tl, edit, opts, plan) });
    const browser = await sessionBrowser();
    const page = await browser.newPage();
    try {
      await page.context().setOffline(true);
      await page.goto(pathToFileURL(html).href);
      const n = plan.frames.findIndex(f => f.shortcut?.label === 'Enter');
      assert.ok(n > 0);
      await page.locator('#seek').evaluate((e: HTMLInputElement, n) => {
        e.value = String(n);
        e.dispatchEvent(new Event('input'));
      }, n);
      await page.locator('#plus').click();
      assert.equal(await page.locator('#problem').textContent(), '');
      assert.equal(+(await page.locator('#seek').getAttribute('max'))!, plan.frames.length - 1 + 60);
      await page.locator('#undo').click();
      assert.equal(+(await page.locator('#seek').getAttribute('max'))!, plan.frames.length - 1);
    } finally {
      await page.close();
    }
  });
} finally {
  fs.rmSync(tmp, { recursive: true, force: true });
}
