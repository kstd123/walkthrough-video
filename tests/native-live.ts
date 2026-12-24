// Usage: node tests/native-live.ts [--if-available] [--lumo]
// No profile reuse. On headless CI the optional test prints an explicit skip;
// unsupported hardware never counts as a successful native capture.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { PNG } from 'pngjs';
import { withBrowserPool } from '../packages/cli/src/browser.ts';
import { main } from '../packages/cli/src/main.ts';
import { record } from '../packages/cli/src/record.ts';
import { native, pickMode, status } from '../packages/cli/src/native.ts';
import { root, type Options, type Timeline } from '../packages/cli/src/common.ts';
import { validateNativeIndex } from '../packages/cli/src/source.ts';

// The click flips both corner swatches and starts a monotonic binary frame
// counter. A crop including the title bar, desktop or slate fails this test.
const fixture = `<!doctype html><meta charset="utf-8"><title>Window timing</title>
<style>body{background:#ff1800;margin:0}button{position:absolute;left:25%;top:50%;
width:50%;height:20%;font-size:20px}#counter{display:flex;position:absolute;left:0;top:22%;width:100%;height:15%}
i{flex:1;background:#000}</style>
<div id="counter"></div><button id="start">Start animation</button>
<script>
const cells=Array.from({length:8},()=>document.querySelector('#counter').appendChild(document.createElement('i')));
document.querySelector('#start').addEventListener('pointerdown',()=>{
  document.body.style.background='#00ec10';
  let n=0;
  function paint(){
    ++n;
    cells.forEach((c,b)=>c.style.background=n&(1<<b)?'#fff':'#000');
    if(n<88)requestAnimationFrame(paint);
  }
  requestAnimationFrame(paint);
},{once:true})
</script>`;

function checkTiming(dir: string, tl: Timeline) {
  const click = tl.events.find((e) => e.type === 'click')!;
  const samples: { t: number; id: number }[] = [];
  const seen = new Set<string>();
  for (const frame of tl.frames) {
    if (seen.has(frame.file)) continue;
    seen.add(frame.file);
    const image = PNG.sync.read(fs.readFileSync(path.join(dir, 'safe', frame.file)));
    assert.equal(image.width, tl.capture.width);
    assert.equal(image.height, tl.capture.height);
    const rgb = (x: number, y: number) => {
      const start = 4 * (Math.floor(y * image.height) * image.width + Math.floor(x * image.width));
      return image.data.subarray(start, start + 3);
    };
    const a = rgb(0.04, 0.05),
      b = rgb(0.96, 0.95);
    const red = (pixel: Buffer) => pixel[0] > 160 && pixel[1] < 90;
    const green = (pixel: Buffer) => pixel[1] > 160 && pixel[0] < 90;
    assert.ok((red(a) && red(b)) || (green(a) && green(b)), 'Unexpected viewport or calibration slate');
    let id = 0;
    for (let bit = 0; bit < 8; ++bit) if (rgb((bit + 0.5) / 8, 0.3)[0] > 128) id |= 1 << bit;
    if (samples.length) assert.ok(id >= samples.at(-1)!.id, 'Native frame order reversed');
    if (id) assert.ok(green(a));
    if (id !== samples.at(-1)?.id) samples.push({ t: frame.t, id });
  }
  assert.equal(samples[0].id, 0);
  assert.equal(samples.at(-1)!.id, 88, 'Final counter state missing');
  assert.ok(samples.length >= 12, 'Insufficient distinct native updates');
  const latency = samples[1].t - click.t;
  assert.ok(latency >= -0.025 && latency <= 0.25, 'Action/PTS clock mismatch: ' + latency);
  const hz = (samples.length - 2) / (samples.at(-1)!.t - samples[1].t);
  return {
    counterUpdates: samples.length - 1,
    maxCounter: samples.at(-1)!.id,
    clickToChangeMs: Math.round(latency * 1000),
    measuredUpdatesPerSecond: Number(hz.toFixed(2)),
  };
}

const info = status();
if (process.argv.includes('--if-available') && pickMode('auto', info) !== 'native') {
  assert.ok(native && info.helper, 'Optional native package was not built or failed its status check');
  console.log('::notice::SKIPPED live native capture, no standard fallback. ' + JSON.stringify(info));
} else {
  assert.equal(pickMode('native', info), 'native');
  const lumo = process.argv.includes('--lumo');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'wv-native-live-'));
  try {
    const file = path.join(dir, 'fixture.html');
    fs.writeFileSync(file, fixture);
    const board: Options = lumo
      ? {
          url: pathToFileURL(path.join(root, 'examples/lumo-tasks/index.html')).href,
          steps: [
            { action: 'click', target: '#newBtn', afterMs: 240 },
            { action: 'type', target: '#fTitle', text: 'Local demo', delay: 60, afterMs: 250 },
          ],
        }
      : {
          url: pathToFileURL(file).href,
          viewport: { width: 720, height: 480 },
          steps: [{ action: 'click', target: '#start', afterMs: 3100 }],
        };
    board.endHoldMs = 320;
    const { tl } = await withBrowserPool(() =>
      record(board, dir, root, { mode: 'native', aspect: '16:9' }),
    );
    assert.equal(tl.mode, 'native');
    assert.equal(tl.steps.length, board.steps.length);
    assert.ok(tl.steps.every((step) => step.ok));
    assert.ok(tl.privacy.enabled && tl.privacy.samples.length > 1);
    assert.ok(tl.frames.length > 2 && tl.calibration.distinctFiles > 1);
    assert.ok(tl.frames.every((f) => fs.existsSync(path.join(dir, 'safe', f.file))));
    validateNativeIndex(
      tl.frames.map((f) => f.t),
      tl.frames.length,
    );
    if (process.argv.includes('--export')) {
      const output = path.join(dir, 'export');
      await main([
        'render',
        '--capture',
        dir,
        '--out',
        output,
        '--sfx',
        '--no-preview',
        '--no-cards',
        '--no-timeline',
      ]);
      const report = JSON.parse(fs.readFileSync(path.join(output, 'render-report.json'), 'utf8'));
      const item = report.renders[0];
      assert.equal(item.mode, 'native');
      assert.equal(item.captureId, tl.captureId);
      assert.equal(item.output.avg_frame_rate, '60/1');
      assert.equal(item.output.decodedFrames, item.qa.frames);
      assert.equal(item.output.width, 1920);
      assert.equal(item.output.height, 1080);
      assert.ok(item.output.audio.peak > 0);
    }
    console.log(
      JSON.stringify({
        source: tl.calibration.source,
        steps: tl.steps.length,
        width: tl.capture.width,
        height: tl.capture.height,
        frames: tl.frames.length,
        distinct: tl.calibration.distinctFiles,
        duration: tl.duration,
        mode: tl.mode,
        windowChecks: tl.calibration.windowChecks,
        timing: tl.calibration.timing,
        ...(lumo ? {} : checkTiming(dir, tl)),
      }),
    );
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}
