// Synthetic local documents. Use only generated names and reserved domains.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { withBrowserPool, sessionBrowser } from '../packages/cli/src/browser.ts';
import { textResults } from '../packages/cli/src/record.ts';
import { main } from '../packages/cli/src/main.ts';
import { read, save, type Ev } from '../packages/cli/src/common.ts';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'wv-auto-'));
const search = '<!doctype html><title>Inbox · demo@example.org</title>' +
  '<nav><button><b>Orion</b></button></nav><input type="search" aria-label="Search" ' +
  'style="margin:32px;font:24px system-ui" oninput="document.querySelector(\'main\').innerText=this.value">' +
  '<main style="margin:80px;font:24px system-ui">Nothing here</main>';
try {
  await withBrowserPool(async () => {
    const browser = await sessionBrowser();
    const page = await browser.newPage();
    await page.setContent(search);
    for (const exact of [true, false]) {
      assert.equal(await textResults(page, 'Orion', exact, true).count(), 0);
      assert.equal(await textResults(page, 'Orion', exact, false).count(), 1);
    }
    await page.fill('input', 'Orion');
    assert.equal(await textResults(page, 'Orion', true, true).evaluate(el => el.tagName), 'MAIN');
    await page.setContent('<nav><li><button>Orion</button></li></nav>' +
      '<main><ul><li><button><span>Orion</span></button></li></ul></main>');
    assert.equal(await textResults(page, 'Orion', true, true).evaluate(el => el.closest('main')?.tagName), 'MAIN');
    await page.close();
  });

  // No h1 and a matching navigation item. A heading timeout is unacceptable.
  const file = path.join(tmp, 'inbox.html');
  const rules = path.join(tmp, 'rules.json');
  const out = path.join(tmp, 'auto');
  fs.writeFileSync(file, search);
  save(rules, { usernames: ['Orion'] });
  await main(['auto', '--url', pathToFileURL(file).href, '--task', 'Search for "Orion"',
    '--locale', 'en', '--mode', 'standard', '--privacy-rules', rules, '--out', out]);
  const [movie] = read(path.join(out, 'render-report.json')).renders;
  for (const target of [movie.review, movie.plan]) {
    const source = fs.readFileSync(target, 'utf8');
    assert.ok(!source.includes('Orion') && !source.includes('demo@example.org'), path.basename(target));
  }
  const timeline = read(path.join(out, 'capture', 'timeline.json'));
  assert.ok(timeline.privacy.samples.some((sample: { boxes: object[] }) => sample.boxes.length));
  assert.ok(timeline.events.some((e: Ev) => e.kind === 'filter' && e.match === 'exact' && e.box!.y > 90));
  console.log('Heading optional, navigation excluded, generated title and captions respect masks');

  const story = path.join(tmp, 'delay.json');
  const delay = path.join(tmp, 'delay');
  fs.writeFileSync(path.join(tmp, 'delay.html'), '<!doctype html><button style="margin:90px" ' +
    'onpointerdown="this.style.background=\'blue\'" ' +
    'onclick="setTimeout(()=>document.querySelector(\'dialog\').showModal(),250)">Open</button>' +
    '<dialog style="width:400px;height:300px">Visible</dialog>');
  save(story, { url: './delay.html', endHoldMs: 200, steps: [
    { action: 'click', target: 'button', afterMs: 720 },
  ] });
  await main(['record', story, '--mode', 'standard', '--out', delay]);
  const events: Ev[] = read(path.join(delay, 'capture', 'timeline.json')).events;
  const delta = events.find(e => e.subject === 'panel')!.t - events.find(e => e.type === 'click')!.t;
  assert.ok(delta >= 0.25 && delta < 0.72, 'Unexpected panel timing ' + delta);
  console.log('Modal observation recorded', delta.toFixed(3), 'seconds after pointer-down');
} finally {
  fs.rmSync(tmp, { recursive: true, force: true });
}
