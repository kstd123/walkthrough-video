// Run after npm run build. All navigation, input and recording use an ephemeral
// loopback site and the packaged CLI, with no task, external services or assets.
import assert from 'node:assert/strict';
import { execFile, execFileSync } from 'node:child_process';
import fs from 'node:fs';
import { createServer } from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';

execFileSync(process.execPath, ['--test', 'tests/discovery.test.ts', 'tests/url-guard.test.ts', 'tests/url-outcome.test.ts'], {
  cwd: path.join(import.meta.dirname, '..'),
  env: { ...process.env, WV_TEST_URL: '1', WV_OFFLINE: '1' },
  stdio: 'inherit',
});

const catalog = `<!doctype html><html lang="en"><title>Night Atlas</title>
<style>
 body { margin:0; font:20px system-ui; color:#eef6ff; background:#162746 }
 main { width:790px; margin:64px auto }
 input,button,li,summary { font:inherit; padding:12px; border-radius:8px }
 input { width:100% } ul { list-style:none; padding:0 } li { margin:10px 0; background:#253b5c }
 button { float:right } summary { background:#204676 }
</style>
<main>
 <h1>Night Atlas</h1>
 <p>Find a constellation and explore its observing notes.</p>
 <input type="search" aria-label="Find constellations" placeholder="Try Orion">
 <ul><li>Orion constellation</li><li>Andromeda galaxy</li><li>Jupiter moons</li></ul>
 <details><summary>Viewing notes</summary><p>Best viewing after midnight</p></details>
 <button>Delete favorites</button>
 <p data-private>private@example.org</p>
</main>
<script>
 const field = document.querySelector('input');
 // One harmless observation per document, independent of typing cadence.
 field.addEventListener('input', () => fetch('/signal/field'), {once:true});
 field.addEventListener('input', () => {
   for (const row of document.querySelectorAll('li'))
     row.hidden = !row.textContent.toLowerCase().includes(field.value.toLowerCase());
 });
 document.querySelector('summary').onclick = () => fetch('/signal/notes');
 document.querySelector('button').onclick = () => fetch('/signal/forbidden');
</script></html>`;
const gate = '<!doctype html><main><h1>Sign in</h1><input type=password><a href="/catalog">Catalog</a></main>';
const empty = '<!doctype html><main><h1>Favorites</h1><button>Delete favorites</button></main>';
const mirror = '<!doctype html><main><h1>Explorer</h1><input type="search" placeholder="Try Orion">' +
  '<p></p></main><script>document.querySelector("input").oninput = function () {' +
  ' document.querySelector("p").textContent = this.value }</script>';
const pages: Record<string, string> = { '/catalog': catalog, '/entry': gate, '/empty': empty, '/mirror': mirror };
const hits: string[] = [];
let visits = 0;
const server = createServer((req, res) => {
  hits.push(req.method + ' ' + req.url);
  res.setHeader('cache-control', 'no-store');
  let body = pages[req.url!];
  if (req.url === '/changing') {
    // Same accessible control in both sessions. Its filter stops working during capture.
    body = (++visits === 1 ? catalog : catalog.replace('row.hidden =', 'row.hidden = false &&'))
      .replace('/signal/field', '/signal/changing');
  }
  if (!body) return void res.writeHead(204).end();
  res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' }).end(body);
});

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'wv-url-'));
const cli = path.resolve(import.meta.dirname, '../packages/cli/dist/cli.mjs');
const run = promisify(execFile);
const read = (out: string, file: string) => JSON.parse(fs.readFileSync(path.join(out, file), 'utf8'));
try {
  await new Promise<void>((resolve, reject) => server.once('error', reject).listen(0, '127.0.0.1', resolve));
  const address = server.address();
  assert(address && typeof address !== 'string');
  const invoke = (route: string, out: string, ...flags: string[]) => run(process.execPath,
    [cli, 'http://127.0.0.1:' + address.port + route, ...flags, '--out', out],
    { env: { ...process.env, WV_OFFLINE: '1' }, timeout: 180_000, maxBuffer: 4 * 1024 * 1024 });

  const passive = path.join(tmp, 'passive');
  await invoke('/catalog', passive, '--plan-only');
  const draft = read(passive, 'url-plan.json');
  for (const prefix of [['--url'], ['auto', '--url']]) {
    const args = [...prefix, 'http://127.0.0.1:' + address.port + '/catalog', '--plan-only', '--out', passive];
    await run(process.execPath, [cli, ...args], { env: { ...process.env, WV_OFFLINE: '1' }, timeout: 30_000 });
    assert.deepEqual(read(passive, 'url-plan.json').candidates, draft.candidates);
  }
  assert.equal(draft.verified, false);
  assert.match(JSON.stringify(draft.product), /Night Atlas/);
  assert.ok(draft.candidates.some((c: { kind: string }) => c.kind === 'search'));
  assert.doesNotMatch(JSON.stringify(draft), /private@example|Delete favorites/i);
  assert.ok(hits.includes('GET /catalog'));
  assert.ok(!hits.some(s => s.includes('/signal/')), JSON.stringify(hits));
  for (const file of ['render-report.json', 'capture']) assert.ok(!fs.existsSync(path.join(passive, file)));
  console.log('URL planning proposes a search without interacting');

  for (const route of ['/entry', '/empty', '/mirror']) {
    const out = path.join(tmp, route.slice(1));
    await assert.rejects(invoke(route, out, '--no-preview'), (err: NodeJS.ErrnoException) =>
      typeof err.code === 'number' && err.code !== 0);
    assert.ok(hits.includes('GET ' + route));
    const job = read(out, 'url-plan.json');
    assert.equal(job.verified, false);
    assert.equal(job.status, 'blocked');
    if (route === '/mirror') assert.ok(job.skipped.includes('search'));
    assert.ok(!fs.existsSync(path.join(out, 'render-report.json')));
  }
  assert.ok(!hits.some(s => s.includes('/signal/')));
  console.log('Authentication, unsafe-only pages and input echoes stop without a video');

  const changing = path.join(tmp, 'changing');
  await assert.rejects(invoke('/changing', changing, '--no-preview'), /No stable visible outcome/);
  assert.equal(read(changing, 'url-plan.json').verified, false);
  assert.ok(!fs.existsSync(path.join(changing, 'render-report.json')));
  assert.ok(hits.filter(s => s === 'GET /signal/changing').length >= 2, JSON.stringify(hits));
  console.log('A successful rehearsal cannot certify a broken recording');

  // A focus may select observed controls, never replace an absent goal.
  const absent=path.join(tmp,'absent');
  await assert.rejects(run(process.execPath,[cli,'produce','http://127.0.0.1:'+address.port+'/catalog',
    '--focus','absent target','--out',absent],{env:{...process.env,WV_OFFLINE:'1'},timeout:60000}));
  assert.equal(read(absent,'url-plan.json').status,'blocked');
  assert.ok(!fs.existsSync(path.join(absent,'capture')));
  const out = path.join(tmp, 'movie');
  await invoke('/catalog', out, '--no-preview', '--title', 'private@example.org', '--tagline', 'private@example.org');
  for (const file of ['storyboard.json', 'timeline.edit.json', 'gradient-launch_16x9.plan.json']) {
    assert.doesNotMatch(JSON.stringify(read(out, file)), /private@example/);
  }
  const plan = read(out, 'url-plan.json');
  assert.equal(plan.verified, true);
  assert.ok(plan.steps.some((s: { kind: string; proof: string }) =>
    s.kind === 'search' && s.proof === 'search-filter'), JSON.stringify(plan.steps));
  assert.doesNotMatch(JSON.stringify(plan), /private@example|Delete favorites/i);
  assert.ok(hits.filter(s => s === 'GET /signal/field').length >= 2, JSON.stringify(hits));
  assert.ok(hits.every(s => s.startsWith('GET ') && !s.includes('/signal/forbidden')), JSON.stringify(hits));
  const report = read(out, 'render-report.json');
  assert.ok(report.renders.length > 0);
  for (const movie of report.renders) {
    assert.ok(fs.statSync(movie.file).size > 1024);
    assert.ok(movie.output.decodedFrames > 0);
    assert.equal(movie.output.decodedFrames, movie.frames);
    assert.ok(movie.decodedResults.length > 0, 'No result inspected in the exported file');
    assert.equal(movie.review, undefined);
  }
  if(process.platform==='linux' || process.platform==='darwin') {
    const production=path.join(tmp,'production');
    await run(process.execPath,[cli,'produce','http://127.0.0.1:'+address.port+'/catalog','--focus','Find constellations',
      '--lang','en,de','--locale','en','--no-preview','--out',production],
      {env:{...process.env,WV_OFFLINE:'1'},timeout:240000,maxBuffer:4*1024*1024});
    const receipt=read(production,'production.json');
    assert.equal(receipt.status,'checked');
    assert.equal(receipt.files.length,2);
    assert.match(fs.readFileSync(receipt.files[1].subtitles,'utf8'),/suchen/);
    assert.notEqual(receipt.files[0].file,receipt.files[1].file);
  }
  console.log('URL-only CLI rehearsed and captured a real filter, then decoded', report.renders[0].output.decodedFrames, 'frames');
  await assert.rejects(invoke('/missing', out, '--plan-only'));
  const failed = read(out, 'url-plan.json');
  assert.equal(failed.verified, false);
  assert.equal(failed.status, 'failed');
  assert.notEqual(failed.job, plan.job);
  assert.equal(failed.job, read(out, 'job.json').job);
} finally {
  server.close();
  fs.rmSync(tmp, { recursive: true, force: true });
}
