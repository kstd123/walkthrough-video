// Real browser checks on local copies of the bundled demo only.
// Run after setup with PLAYWRIGHT_BROWSERS_PATH=0 node tests/check-guards.ts.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { PNG } from 'pngjs';
import { read, root, save, type Box } from '../packages/cli/src/common.ts';
import { main } from '../packages/cli/src/main.ts';
import { withBrowserPool, sessionBrowser } from '../packages/cli/src/browser.ts';

const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'wv-lumo-'));
const source = path.join(root, 'examples/lumo-tasks/index.html');
try {
  const file = path.join(temp, 'hover.html');
  const html = fs.readFileSync(source, 'utf8');
  fs.writeFileSync(file, html.replace('id="saveBtn"',
    'id="saveBtn" onmouseenter="this.setAttribute(\'aria-label\', \'Save and publish\')"'));
  const unsafe = path.join(temp, 'unsafe');
  await assert.rejects(main([
    'auto', '--url', pathToFileURL(file).href, '--task', 'Create a task',
    '--mode', 'standard', '--out', unsafe,
  ]), /Unsafe action skipped/);
  const incomplete = read(path.join(unsafe, 'capture/incomplete.json'));
  assert.equal(incomplete.steps.at(-1).ok, false);
  assert.equal(incomplete.steps.at(-1).action, 'click');
  assert.equal(fs.existsSync(path.join(unsafe, 'capture/timeline.json')), false);
  assert.equal(fs.existsSync(path.join(unsafe, '.wv.lock')), false);
  console.log('Blocked submit after hover changed the accessible name');

  const story = path.join(temp, 'story.json');
  const extra = path.join(temp, 'extra.json');
  const project = path.join(temp, 'privacy');
  save(story, {
    url: pathToFileURL(source).href,
    privacy: { selectors: ['#newBtn'], usernames: ['Alex'] },
    steps: [{ action: 'wait', ms: 300 }],
  });
  save(extra, { selectors: ['#search'], usernames: ['Lumo'] });
  await main(['record', story, '--mode', 'standard', '--privacy-rules', extra, '--out', project]);
  const capture = path.join(project, 'capture');
  const tl = read(path.join(capture, 'timeline.json'));
  const boxes: (Box & { kind: string })[] = tl.privacy.samples[0].boxes;
  for (const kind of ['marked', 'username'])
    assert.equal(boxes.filter((b) => b.kind === kind).length, 2, kind);
  const frame = path.join(capture, 'safe', tl.frames[0].file);
  for (const b of boxes) {
    const left = Math.floor((b.x + b.w / 2) * tl.capture.width / tl.viewport.width);
    const top = Math.floor((b.y + b.h / 2) * tl.capture.height / tl.viewport.height);
    const image=PNG.sync.read(fs.readFileSync(frame));
    const offset=(top*image.width+left)*4, pixel=image.data.subarray(offset,offset+3);
    assert.deepEqual([...pixel], [37, 43, 54]);
  }
  console.log('Both selectors and both names are opaque in the sealed frame');
  // A real Ctrl+C can race Playwright's own process.exit(130). Exercise the
  // same JS handlers without signaling a terminal or any device.
  await withBrowserPool(async () => {
    const browser = await sessionBrowser();
    const disconnected = new Promise(resolve => browser.once('disconnected', resolve));
    process.emit('SIGINT');
    await disconnected;
    await new Promise(resolve => setTimeout(resolve, 200));
    assert.equal(browser.isConnected(), false);
  });
  console.log('Browser closed on interruption without preempting job cleanup');
} finally {
  fs.rmSync(temp, { recursive: true, force: true });
}
