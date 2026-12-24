// macOS diagnostic for WindowServer title propagation. Each helper sees EOF on
// stdin before "start", so no recording begins. Only synthetic slates are used.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { setTimeout as wait } from 'node:timers/promises';
import { launchIsolated } from '../packages/cli/src/browser.ts';
import { native, pickMode, status } from '../packages/cli/src/native.ts';

process.env.WV_OFFLINE = '1';
assert.equal(process.platform, 'darwin');
assert.equal(pickMode('native', status()), 'native');
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'wv-lookup-'));
const browsers: Awaited<ReturnType<typeof launchIsolated>>[] = [];

async function windowFixture(left: number) {
  const browser = await launchIsolated({headless:false, args:[
    '--window-size=540,427', '--window-position=' + left + ',0',
  ]});
  browsers.push(browser);
  const page = await browser.newPage({viewport:null});
  await page.setContent('<title>Local test</title><style>body{margin:0;background:#f0f;display:grid;' +
    'place-items:center;height:100vh}i{height:12px;width:12px;background:#0f0}</style><i></i>');
  return page;
}

function lookup(name: string, token: string, size: number[]) {
  const output = path.join(dir, name);
  fs.mkdirSync(output);
  const child = spawn(native, ['record', token, ...size.map(String), output],
    {stdio:['ignore','pipe','inherit'], timeout: 10_000});
  let log = '';
  child.stdout.on('data', chunk => { log += chunk; });
  return new Promise<{windowChecks?: number; error: string}>((resolve, reject) => {
    child.on('error', reject);
    child.on('close', code => {
      try {
        assert.equal(code, 1, 'Capture must terminate before start');
        assert.ok(!fs.existsSync(path.join(output, 'pts.json')));
        const lines = log.trim().split('\n').map(line => JSON.parse(line));
        assert.equal(lines.some(item => item.start !== undefined), false);
        resolve({windowChecks: lines.find(item => item.ready)?.windowChecks, error: lines.at(-1)?.error});
      } catch (error) { reject(error); }
    });
  });
}

try {
  const page = await windowFixture(0);
  const size = await page.evaluate(() => [innerWidth, innerHeight]);
  const token = 'WV-' + randomUUID();
  const delayed = lookup('late', token, size);
  await wait(850);
  await page.evaluate(t => { document.title = t; }, token);
  const ready = await delayed;
  assert.match(ready.error, /Cancelled before capture/);
  assert.ok((ready.windowChecks ?? 0) > 1);

  const missing = await lookup('missing', 'WV-' + randomUUID(), size);
  assert.match(missing.error, /No visible demo window matched/);
  assert.equal(missing.windowChecks, undefined);

  const other = await windowFixture(560);
  await other.evaluate(t => { document.title = t; }, token);
  await wait(500);
  const duplicate = await lookup('duplicate', token, size);
  assert.match(duplicate.error, /Several windows match/);
  assert.equal(duplicate.windowChecks, undefined);
  console.log(JSON.stringify({delayedWindowChecks:ready.windowChecks, missing:'timeout', duplicate:'refused', recordings:0}));
} finally {
  await Promise.all(browsers.map(browser => browser.close()));
  fs.rmSync(dir, {recursive:true, force:true});
}
