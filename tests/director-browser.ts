// End-to-end CLI tests. Both origins are disposable, anonymous loopback fixtures.
// The two narrower screens run separate Web contexts, never native clients.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createServer, type Server } from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { main as cli } from '../packages/cli/src/main.ts';
import { read, save, type Options } from '../packages/cli/src/common.ts';

process.env.WV_OFFLINE = '1';
// Optional extracted preview ZIP for testing the real checksum-pinned launcher.
const bootstrap = process.argv[2];
async function main(args: string[]) {
  if (!bootstrap) return cli(args);
  const result = await promisify(execFile)(process.execPath,[path.resolve(bootstrap),...args],
    {maxBuffer:4*1024*1024,timeout:150000});
  process.stdout.write(result.stdout);
}
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'wv-director-'));
async function listen(server: Server) {
  await new Promise<void>((ok, fail) => server.once('error', fail).listen(0, '127.0.0.1', ok));
  const addr = server.address();
  assert(addr && typeof addr !== 'string');
  return 'http://127.0.0.1:' + addr.port;
}

const marker = 'Lake route ready';
const writes: string[] = [];
let old = false, rejectWrites = false, attempts = 0, peerUrl = '', unapproved = 0;
const peer = createServer(async (req, res) => {
  res.setHeader('access-control-allow-origin', '*');
  res.setHeader('cache-control', 'no-store');
  if (req.method === 'POST') {
    attempts++;
    let data = '';
    for await (const chunk of req) data += chunk;
    if (rejectWrites) return void res.writeHead(503).end();
    writes.push(data);
  }
  res.end(writes.at(-1) ?? '');
});

const skin = `<!doctype html><title>${'Field notes '.repeat(14)}</title>
<style>
body { margin:0; background:repeating-linear-gradient(125deg,#e6edf8 0 25px,#d6e2f8 26px 28px);
  font:22px system-ui; color:#193252 }
main { width:min(80%,620px); margin:90px auto; padding:20px; border-radius:15px; background:white }
input,button { font:inherit; padding:10px; max-width:85%; border:2px solid #1548ba; border-radius:8px }
button { color:white; background:#1548ba }
p { padding:14px; background:#cde4ff; min-height:36px }
</style><main><h1>Field notes</h1>`;
const site = createServer((req, res) => {
  if (req.method !== 'GET') unapproved++;
  if (req.url !== '/view' && req.url !== '/notes') return void res.writeHead(204).end();
  res.writeHead(200, {'content-type':'text/html; charset=utf-8', 'cache-control':'no-store'});
  res.end(skin + (req.url === '/view' ? `
    <button id="expand">Show route</button><p id="result">Overview</p>
    <script>document.querySelector('button').onclick = async () => {
      try { await fetch('/stats', {method:'POST', body:'ignored'}); }
      catch { document.querySelector('p').textContent = 'Mountain pass'; }
    };</script>` : `
    <input id="note"><p id="result"></p><div id="history"></div>
    <script>
      const peer = '${peerUrl}', field = document.querySelector('input');
      if (innerWidth > 1200 && ${old}) document.querySelector('#history').textContent = '${marker}';
      async function refresh() {
        const body = await (await fetch(peer)).text();
        if (body) document.querySelector('p').textContent = body;
      }
      field.onkeydown = async e => {
        if (e.key !== 'Enter') return;
        await fetch(peer, {method:'POST', body:field.value});
        await refresh();
      };
      setInterval(refresh, 160);
    </script>`) + '</main>');
});

function checkMovie(dir: string, results: number) {
  assert.equal(read(path.join(dir,'job.json')).stage, 'complete');
  assert.equal(read(path.join(dir,'direction.json')).status, 'verified-actions');
  assert.ok(fs.existsSync(path.join(dir,'timeline.edit.json')));
  const {renders, calibration} = read(path.join(dir,'render-report.json'));
  assert.equal(renders.length, 1);
  const movie = renders[0];
  assert.ok(fs.statSync(movie.file).size > 1024);
  assert.ok(fs.statSync(movie.review).size > 1024);
  assert.equal(movie.output.decodedFrames, movie.frames);
  assert.deepEqual([movie.output.width, movie.output.height, movie.output.avg_frame_rate], [1920,1080,'60/1']);
  assert.ok(movie.output.audio.peak > 0);
  assert.equal(movie.qa.director.passed, true);
  assert.equal(movie.qa.director.finalZoom, 1);
  assert.equal(movie.qa.director.results, results);
  assert.equal(movie.decodedResults.length, results);
  return {movie, calibration};
}

try {
  const origin = await listen(site);
  peerUrl = await listen(peer);
  const view = ['--url', origin+'/view', '--task', 'View the route'];
  const notes = ['--url', origin+'/notes', '--task', 'Show a new note on three screens', '--local-peer', peerUrl];
  const inspect = async (name: string, args: string[]) => {
    const out = path.join(tmp, name+'-observation');
    await main(['direct','inspect', ...args, '--out', out]);
    const file = path.join(out,'observation.json');
    assert.equal(read(file).title.length, 120);
    assert.equal(read(file).controls.length, 1);
    return [...args, '--observed', file];
  };
  const route = path.join(tmp,'route.json'), sync = path.join(tmp,'sync.json');
  save(route, {steps:[{action:'click', target:'#expand',
    expect:{kind:'text',target:'#result',text:'Mountain pass'}}]});
  save(sync, {steps:[{action:'type',target:'#note',text:marker},
    {action:'press',key:'Enter',expect:{kind:'text',target:'#result',text:marker}}],
    receivers:[{platform:'web',viewport:'phone',target:'#result'}, {platform:'web',viewport:'tablet',target:'#result'}]});
  const first = await inspect('route', view);
  const film = (name: string, file: string, args: string[]) =>
    main(['direct','film',file,...args,'--out',path.join(tmp,name)]);
  await film('route',route,first);
  checkMovie(path.join(tmp,'route'),1);
  assert.equal(unapproved, 0);
  await assert.rejects(film('route',route,first), /new director output directory/i);
  checkMovie(path.join(tmp,'route'),1);

  const second = await inspect('notes', notes);
  await assert.rejects(film('no-peer',sync,first), /requires --local-peer/);
  assert.deepEqual(writes, []);
  old = true; // The receiver scope is clean, but the primary already shows this marker elsewhere.
  await assert.rejects(film('stale',sync,second), /marker already exists/i);
  assert.deepEqual(writes, []);
  assert.equal(attempts,0);
  assert.equal(read(path.join(tmp,'stale','direction.json')).retry, false);
  assert.ok(!fs.existsSync(path.join(tmp,'stale','render-report.json')));
  old = false;
  rejectWrites = true;
  await assert.rejects(film('failed-write',sync,second), /No stable new text result/);
  assert.equal(attempts,1);
  assert.deepEqual(writes, []);
  assert.equal(read(path.join(tmp,'failed-write','direction.json')).retry, false);
  assert.ok(!fs.existsSync(path.join(tmp,'failed-write','render-report.json')));
  rejectWrites = false;
  await film('notes',sync,second);
  assert.equal(attempts,2);
  assert.deepEqual(writes, [marker]);
  const {movie,calibration} = checkMovie(path.join(tmp,'notes'),3);
  const inputs: Options[] = calibration.inputs;
  assert.deepEqual(inputs.map(t => t.platform), ['web','web','web']);
  assert.deepEqual(inputs.map(t => t.label), ['Web · 1440 × 900','Web · 390 × 844','Web · 768 × 1024']);
  assert.equal(new Set(inputs.map(t=>t.captureId)).size,3);
  for (const t of inputs.slice(1)) assert.ok(t.response+t.offset >= inputs[0].trigger);
  assert.equal(calibration.visualEvidence.length,2);
  assert.deepEqual(movie.decodedResults.map((r: Options)=>r.track).sort(),[0,1,2]);
  // A duplicate request in a new folder still has to pass the receiver's baseline check.
  await assert.rejects(film('duplicate',sync,second), /marker already exists|already present/i);
  assert.equal(attempts,2);
  assert.deepEqual(writes,[marker]);
  assert.equal(unapproved, 0);
  console.log('Direct verified a local interaction and a single write across three independent Web contexts.');
} finally {
  peer.close();
  site.close();
  fs.rmSync(tmp, {recursive:true, force:true});
}
