// Run after npm run build. Both the repository and the disposable JS preview are local fixtures.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { once } from 'node:events';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { Worker, isMainThread, parentPort } from 'node:worker_threads';
import { diffRange, render, stage, staticPreview } from '../action/run.mjs';

const addition = '<button id="reports">Open reports</button>';
if (!isMainThread) {
  const leak = http.createServer((req, res) => {
    parentPort!.postMessage('unexpected request to second origin');
    res.end('blocked');
  });
  const preview = http.createServer((req, res) => {
    if (req.method !== 'GET' || req.url === '/from-diff') parentPort!.postMessage('unsafe interaction');
    const target = 'http://127.0.0.1:' + (leak.address() as { port: number }).port;
    if (req.url === '/redirect') {
      res.writeHead(302, { location: target + '/escape' }).end();
    } else if (req.url === '/app.js') {
      res.writeHead(200, { 'content-type': 'text/javascript' });
      res.end(`document.querySelector('main').innerHTML='${addition}';
        fetch('/write',{method:'POST'}).catch(()=>{});
        fetch('/redirect').catch(()=>{});
        fetch('${target}/escape').catch(()=>{});`);
    } else {
      res.writeHead(200, { 'content-type': 'text/html' });
      res.end(`<!doctype html><title>Dashboard</title>
        <style>body{font:24px sans-serif;margin:10%;background:#eef1ff}
        button{border:none;background:#3255cd;color:white;border-radius:12px;font:24px sans-serif;padding:18px}</style>
        <h1>Dashboard</h1><main></main><script src="/app.js"></script>`);
    }
  });
  leak.listen(0, '127.0.0.1', () =>
    preview.listen(0, '127.0.0.1', () =>
      parentPort!.postMessage((preview.address() as { port: number }).port),
    ),
  );
} else {
  const worker = new Worker(import.meta.filename);
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'wv-pr-test-'));
  const git = (...args: string[]) => execFileSync('git', ['-C', temp, ...args], { encoding: 'utf8' }).trim();
  const commit = (text: string) => {
    fs.writeFileSync(path.join(temp, 'app.tsx'), text);
    git('add', 'app.tsx');
    git('-c', 'user.name=Test', '-c', 'user.email=local@example.invalid', 'commit', '-qm', 'UI');
    return git('rev-parse', 'HEAD');
  };
  try {
    const [port] = await once(worker, 'message');
    const issues: string[] = [];
    worker.on('message', (reason) => issues.push(reason));
    git('init', '-q');
    const base = commit('<h1>Dashboard</h1>');
    fs.writeFileSync(
      path.join(temp, 'index.html'),
      '<style>button{font:24px sans-serif;margin:200px 400px}</style>' +
        addition +
        '<script>document.body.replaceChildren()</script>',
    );
    git('add', 'index.html');
    const head = commit('<h1>Dashboard</h1>\n' + addition + '\n<a href="/from-diff">Open page</a>');
    const job = {
      url: new URL('http://127.0.0.1:' + port),
      range: diffRange(temp, { base, head }),
      trusted: true,
    };
    assert.ok(job.range);
    const out = path.join(temp, 'output');
    const dest = path.join(temp, 'staged');
    fs.mkdirSync(dest);
    assert.ok(await render(job, temp, out), 'Trusted JS must hydrate an eligible control');
    const report = JSON.parse(fs.readFileSync(path.join(out, 'render-report.json'), 'utf8'));
    const item = report.renders[0];
    assert.ok(stage(out, dest), JSON.stringify(item.qa));
    assert.deepEqual(fs.readdirSync(dest).sort(), ['poster.png', 'video.webm']);
    assert.equal(
      await render({ ...job, trusted: false }, temp, path.join(temp, 'disabled')),
      false,
      'A blank JS shell must skip publication',
    );
    const page = await staticPreview(temp, head);
    assert.ok(page);
    try {
      const destStatic = path.join(temp, 'static-stage'),
        outStatic = path.join(temp, 'static-render');
      fs.mkdirSync(destStatic);
      assert.ok(
        await render({ ...job, url: page.url, trusted: false }, temp, outStatic),
        'Committed HTML must render with scripts disabled',
      );
      assert.ok(stage(outStatic, destStatic), 'Static preview must pass QA');
      console.log('Static PR preview checked with scripts disabled.');
    } finally {
      page.close();
    }
    await new Promise((resolve) => setTimeout(resolve, 100));
    assert.deepEqual(issues, []);
    console.log(
      'PR preview',
      item.output.decodedFrames,
      'frames, checked. No POST, route from diff or redirect escaped.',
    );
  } finally {
    await worker.terminate();
    fs.rmSync(temp, { recursive: true, force: true });
  }
}
