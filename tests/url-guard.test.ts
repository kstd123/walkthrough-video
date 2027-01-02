import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { test } from 'node:test';
import { gzipSync } from 'node:zlib';
import { launchIsolated } from '../packages/cli/src/browser.ts';
import { assertOpportunity, guardUrlContext, isReadOnlyLabel, validateEntryUrl, waitForGuardedPage } from '../packages/cli/src/url-guard.ts';

test('URL walkthrough accepts public targets or explicit loopback, never credentials or internal literals', () => {
  for (const url of [
    'https://example.com', 'https://example.com/docs?lang=zh#features', 'https://[2606:4700::1111]/',
    'http://127.0.0.1:1234/', 'http://[::1]:8081', 'http://localhost:7777',
  ]) assert.equal(validateEntryUrl(url), new URL(url).href);
  for (const url of [
    'file:///etc/passwd', 'data:text/html,x', 'javascript:alert(1)', 'https://user:password@example.com',
    'http://10.1.2.3', 'https://172.16.1.2', 'http://192.168.0.1', 'http://169.254.169.254',
    'http://0.0.0.0/', 'http://0x7f000001/', 'http://[::ffff:127.0.0.1]', 'http://[fe80::1]',
    'http://[fc00::a]', 'http://metadata.google.internal', 'http://files.local', 'http://intranet',
    'https://login.example.com/', 'https://example.com/oauth2/start', 'https://example.com/sso',
    'https://example.com/?secretKey=hidden', 'https://example.com/?nested=api_key%3Dhidden',
    'https://example.com/?token=hidden', 'https://example.com/#access_token=hidden',
    'https://example.com/?%61pi_Key=hidden', 'https://example.com/?s=demo%40example.org',
    'https://example.com/logout', 'https://example.com/checkout', 'https://example.com/account',
    'https://example.com/%2564elete', 'https://example.com/?action=save',
  ]) assert.throws(() => validateEntryUrl(url), error => !String(error).includes(url), url);
  for (const label of ['Sign in', 'Save changes', 'Delete', '注册', 'ログイン', 'Anmelden'])
    assert.equal(isReadOnlyLabel(label), false);
});

// WV_OFFLINE=1 WV_TEST_URL=1 node --test tests/url-guard.test.ts
test('isolated URL session checks every hop and the live DOM', { skip: process.env.WV_TEST_URL !== '1' }, async t => {
  const seen: string[] = [];
  const trap = createServer((_, res) => { seen.push('other-origin'); res.end(); });
  const server = createServer((req, res) => {
    const url = req.url!;
    seen.push(req.method + ' ' + url);
    if (req.headers.cookie || req.headers.authorization || req.headers['x-http-method-override']) seen.push('credentials');
    if (url === '/start') res.writeHead(301, { location: '/internal' }).end();
    else if (url === '/internal') res.writeHead(302, { location: '/product/' }).end();
    else if (url === '/redirect-then-block') res.writeHead(302, { location: '/away' }).end();
    else if (url === '/away') res.writeHead(307, { location: away }).end();
    else if (url === '/unsafe') res.writeHead(302, { location: '/delete' }).end();
    else if (url === '/file') res.writeHead(200, { 'content-disposition': 'attachment' }).end('file');
    else if (url === '/style.css') res.writeHead(200, { 'content-type': 'text/css', 'content-encoding': 'gzip' }).end(gzipSync('h1{color:green}'));
    else res.writeHead(200, { 'content-type': 'text/html' }).end(`<!doctype html><link rel="stylesheet" href="/style.css">
      <h1>Catalog</h1><form><input type="search"></form>
      <div id="list"><button role="tab">Catalog</button></div>
      <details><summary>Specifications</summary><p>Details</p></details>
      <a href="/guides">Guides</a><h2>Examples</h2>`);
  });
  server.on('upgrade', (_req, socket) => { seen.push('websocket'); socket.destroy(); });
  const listen = async (s: typeof server) => {
    await new Promise<void>(resolve => s.listen(0, '127.0.0.1', resolve));
    t.after(() => { s.close(); });
    const address = s.address();
    assert(address && typeof address !== 'string');
    return 'http://127.0.0.1:' + address.port;
  };
  const away = await listen(trap);
  const origin = await listen(server);
  const browser = await launchIsolated();
  t.after(() => browser.close());
  const context = await browser.newContext({ serviceWorkers: 'block', acceptDownloads: false });
  await guardUrlContext(context, origin + '/start');
  const page = await context.newPage();
  page.setDefaultTimeout(4000);
  await page.goto(origin + '/start');
  await waitForGuardedPage(page);
  assert.equal(page.url(), origin + '/product/');
  assert.equal(await page.locator('h1').evaluate(el => getComputedStyle(el).color), 'rgb(0, 128, 0)');
  const tab = { kind: 'tab', target: 'button', label: 'Catalog' } as const;
  const search = { kind: 'search', target: 'input', label: 'Search', term: 'Catalog' } as const;
  const link = { kind: 'link', target: 'a', label: 'Guides', href: origin + '/guides' } as const;
  await assertOpportunity(page, tab);
  await assertOpportunity(page, search);
  await assertOpportunity(page, link);
  await assertOpportunity(page, { kind: 'detail', target: 'summary', label: 'Specifications' });
  await assertOpportunity(page, { kind: 'section', target: 'h2', label: 'Examples' });
  await page.locator('button').evaluate(el => el.textContent = 'Other');
  await assert.rejects(assertOpportunity(page, tab), /Unsafe/);
  await page.locator('button').evaluate(el => el.textContent = 'Catalog');
  await page.locator('#list').evaluate(el => el.setAttribute('aria-label', 'Publish'));
  await page.locator('form').evaluate(el => el.setAttribute('method', 'post'));
  await page.locator('a').evaluate(el => el.setAttribute('href', '/changed'));
  for (const candidate of [tab, search, link]) await assert.rejects(assertOpportunity(page, candidate), /Unsafe/);

  await page.evaluate(async away => {
    document.cookie = 'session=example';
    await fetch('/readonly', { headers: { Authorization: 'demo', 'X-HTTP-Method-Override': 'PUT' } });
    await fetch('/readonly', { method: 'HEAD' });
    const socket = new WebSocket(location.origin.replace('http:', 'ws:') + '/socket');
    await new Promise<void>(resolve => {
      socket.onclose = socket.onerror = () => resolve();
      setTimeout(resolve, 500);
    });
    await Promise.allSettled([
      ...['POST', 'PUT', 'DELETE', 'PATCH'].map(method => fetch('/write', { method })),
      fetch('/delete'), fetch('/unsafe'), fetch('/away'), fetch(away), fetch('/file'),
    ]);
    window.open('/popup');
    document.querySelector('form')!.submit();
    const image = new Image();
    await new Promise<void>(done => { image.onload = image.onerror = () => done(); image.src = '/away'; });
  }, away);
  assert.equal(context.pages().length, 1);
  for (const url of ['/away', '/unsafe', '/file']) await assert.rejects(page.goto(origin + url));
  await assert.rejects(async () => {
    await page.goto(origin + '/redirect-then-block');
    await waitForGuardedPage(page);
  });
  await context.close();

  // No public network is used here. A synthetic blank page guarded as a
  // public entry must not reach even an otherwise allowed local image.
  const publicContext = await browser.newContext({ serviceWorkers: 'block', acceptDownloads: false });
  await guardUrlContext(publicContext, 'https://example.org/');
  const blank = await publicContext.newPage();
  await blank.evaluate(async target => {
    const img = new Image();
    await new Promise<void>(done => { img.onload = img.onerror = () => done(); img.src = target; });
  }, away);
  await assert.rejects(blank.goto(away));
  assert(seen.includes('HEAD /readonly') && seen.includes('GET /readonly'));
  assert(!seen.some(s => /other-origin|credentials|websocket|^(POST|PUT|PATCH|DELETE)|\/write|\/delete|\/popup/.test(s)), JSON.stringify(seen));
});
