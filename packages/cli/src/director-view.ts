import fs from 'node:fs';
import path from 'node:path';
import type { Page } from 'playwright-core';
import { sessionBrowser } from './browser.ts';
import { save, hash, wait } from './common.ts';
import { publicCopy, scanPrivacyInPage } from './privacy.mjs';
import { guardUrlContext, waitForGuardedPage } from './url-guard.ts';
import { createGestures, installClipboard } from './gestures.ts';
import { type Direction, localOrigin } from './director-plan.ts';

// Collect counts only. Never log socket payloads, headers or page messages.
type Link = { opened:number; sent:number; received:number; closed:number; refused:number; errors:number; failures:string[] };
const links = new WeakMap<Page,Link>();
export const linkStatus = (page:Page) => links.get(page);

// The author cannot enable mutations in a JSON plan. The host must explicitly
// pin both local origins. Remote products keep the existing GET-only policy.
export async function protectPage(page: Page, spec: Direction) {
  page.setDefaultTimeout(6000);
  if (!spec.peer) return guardUrlContext(page.context(), spec.url);
  const base = new URL(spec.url).origin;
  const peer = spec.peer;
  if (!localOrigin(base) || !localOrigin(peer) || new URL(peer).origin !== peer)
    throw Error('Expected two loopback origins');
  const ctx = page.context();
  const stats:Link = {opened:0,sent:0,received:0,closed:0,refused:0,errors:0,failures:[]};
  links.set(page, stats);
  page.on('websocket',ws=>ws.on('socketerror',message=>{
    if (stats.failures.length<6) stats.failures.push(message.replace(/https?:\/\/\S+|wss?:\/\/\S+/g,'…')
      .match(/ERR_[A-Z_]+|handshake|response code: [0-9]{3}|blocked|connection refused|forbidden|response status|connect-src/gi)?.join(' ') || 'socket error');
  }));
  page.on('pageerror',()=>stats.errors++);
  page.on('console',e=>{
    if (e.type()!=='error') return;
    stats.errors++;
    if (stats.failures.length<5) stats.failures.push(e.text().match(
      /content security policy|handshake|private network|ERR_[A-Z_]+|CORS|mixed content|WebSocket|network error|response code: [0-9]{3}|blocked|connection refused|forbidden|response status|connect-src/gi)?.join(' ') || 'runtime');
  });
  ctx.on('page', p => { if (p !== page) void p.close().catch(() => {}); });
  await ctx.addInitScript(() => {
    for (const name of ['RTCPeerConnection','webkitRTCPeerConnection','WebTransport'])
      Object.defineProperty(window, name, {value:undefined});
    window.open = () => null;
    window.addEventListener('submit', e => e.preventDefault(), true);
  });
  await ctx.routeWebSocket('**/*', ws => {
    const u = new URL(ws.url());
    if (!u.username && !u.password && u.origin === peer.replace(/^http:/,'ws:'))
    {
      const server = ws.connectToServer();
      stats.opened++;
      ws.onMessage(frame=>{stats.sent++; server.send(frame);});
      server.onMessage(frame=>{stats.received++; ws.send(frame);});
      server.onClose((code,reason)=>{
        stats.closed++;
        if (code != null && code !== 1000 && code !== 1001 && stats.failures.length<5)
          stats.failures.push('closed ' + code);
        void ws.close({code,reason}).catch(()=>{});
      });
    } else {
      stats.refused++;
      void ws.close().catch(() => {});
    }
  });
  await ctx.route('**/*', async route => {
    const deny = () => route.abort('blockedbyclient').catch(() => {});
    const req = route.request();
    try {
      const u = new URL(req.url());
      const document = req.isNavigationRequest();
      if (req.frame().page() !== page || u.username || u.password ||
        !(u.origin === base || (u.origin === peer && !document)) ||
        !(['GET','HEAD'].includes(req.method()) ||
          (!spec.inspect && !document && u.origin === peer && req.method() === 'POST')))
        return await deny();
      const result = await route.fetch({maxRedirects:0, timeout:30000});
      try {
        if (result.status() >= 300 && result.status() < 400 ||
            /attachment/i.test(result.headers()['content-disposition'] ?? '')) return await deny();
        const headers = result.headers();
        if (document) {
          const policy = "form-action 'none'; object-src 'none'; worker-src 'none'; frame-src 'none'; connect-src 'self' "
              + peer + ' ' + peer.replace(/^http:/,'ws:');
          headers['content-security-policy'] = [headers['content-security-policy'], policy].filter(Boolean).join(', ');
          headers['x-dns-prefetch-control'] = 'off';
        }
        await route.fulfill({response:result, headers});
      } finally { await result.dispose(); }
    } catch { await deny(); }
  });
  // A document re-served by the route above has no original remote IP.
  // Chromium then treats even a loopback WebSocket as a local network request.
  // Scope permission to this single disposable loopback origin and context,
  // after pinning HTTP, WebSocket, navigation and worker destinations.
  await ctx.grantPermissions(['local-network-access'], {origin:base});
}

export async function assertSurface(page: Page, spec: Direction) {
  await waitForGuardedPage(page);
  if (new URL(page.url()).origin !== new URL(spec.url).origin) throw Error('Inspect the canonical URL first');
  // Off-screen controls can have a bounding box in a component catalogue.
  // Never expose or act on a credential field in the actual viewport.
  const sensitive = await page.locator('input[type=password],input[autocomplete=one-time-code],[data-sensitive]')
    .evaluateAll(nodes=>nodes.some(el=>{
      const b=el.getBoundingClientRect();
      return b.width>0 && b.height>0 && b.right>0 && b.bottom>0 && b.top<innerHeight && b.left<innerWidth &&
        el.checkVisibility({opacityProperty:true,visibilityProperty:true});
    }));
  if (sensitive) throw Error('Use a clean publicly accessible demo without sign-in');
}

export async function loadView(spec: Direction, viewport = spec.viewport) {
  const browser = await sessionBrowser({headless:true, args:['--hide-scrollbars','--force-device-scale-factor=2']});
  const ctx = await browser.newContext({viewport, deviceScaleFactor:2, acceptDownloads:false, serviceWorkers:'block'});
  try {
    const page = await ctx.newPage();
    await installClipboard(page);
    await protectPage(page, spec);
    await page.goto(spec.url,{waitUntil:'domcontentloaded', timeout:30000});
    await assertSurface(page, spec);
    await page.evaluate(() => Promise.race([document.fonts.ready.then(()=>{}),new Promise(r=>setTimeout(r,1500))]));
    await wait(1250);
    return page;
  } catch (e) { await ctx.close(); throw e; }
}

async function visibleControls(page: Page) {
  const controls = await page.evaluate(() => {
    const items = Array.from(document.querySelectorAll<HTMLElement>(
      'a[href],button,input,textarea,select,[contenteditable=true],[role],[tabindex],canvas,svg[aria-label],[draggable=true],[title],summary,[data-testid],label'));
    return items.flatMap(el => {
      const b=el.getBoundingClientRect(), tag=el.tagName.toLowerCase();
      if (b.right<=0 || b.bottom<=0 || b.x>=innerWidth || b.y>=innerHeight || b.width<2 || b.height<2 ||
          el.closest('[data-private],[data-sensitive],.private,input[type=password],input[type=hidden]') ||
          !el.checkVisibility({opacityProperty:true,visibilityProperty:true})) return [];
      const role = el.getAttribute('role') || tag;
      const attr = ['data-testid','aria-label','title','placeholder','name'].find(key=>el.getAttribute(key));
      const name = el.getAttribute('aria-label') || el.getAttribute('title') || el.getAttribute('placeholder') ||
        el.innerText?.trim().replace(/\s+/g,' ').slice(0,84) || '';
      let selector = tag;
      if (attr) selector += '[' + attr + '=' + JSON.stringify(el.getAttribute(attr)) + ']';
      else if (el.id && !/[:\d]/.test(el.id)) selector = '#' + CSS.escape(el.id);
      else if (role !== tag) selector += '[role=' + JSON.stringify(role) + ']';
      const rect = [b.x,b.y,b.width,b.height].map(Math.round);
      return [{name, role, selector, rect, disabled:el.matches(':disabled,[aria-disabled=true]')}];
    }).slice(0,350);
  });
  return controls.filter(c => publicCopy(c.name,{},'')===c.name && publicCopy(c.selector,{},'')===c.selector);
}

// Recheck a labelled first target against the same observation the agent saw.
// A canvas subregion or shortcut can have no separate accessibility entry.
export async function assertStart(page: Page, spec: Direction) {
  const seen = spec.observation;
  if (publicCopy((await page.title()).slice(0,120),{},'') !== seen.title)
    throw Error('Product title changed. Inspect a fresh starting view.');
  const first = spec.plan.steps[0];
  if (!first.target) return;
  const pick = (list: typeof seen.controls) => list.filter((c: {selector:string}) =>
    c.selector === first.target)[first.nth ?? 0];
  const prior = pick(seen.controls);
  if (!prior) return;
  const live = pick(await visibleControls(page));
  if (!live || live.disabled || live.role !== prior.role || live.name !== prior.name ||
      live.rect.some((n:number, i:number) => Math.abs(n-prior.rect[i]) > 12))
    throw Error('First control moved or changed. Inspect a fresh starting view.');
}

export async function assertFreshMarker(page: Page, text: string) {
  const present = await page.evaluate(text => document.body.innerText.includes(text) ||
    [...document.querySelectorAll('input, textarea')].some(el =>
      el.checkVisibility() && (el as HTMLInputElement).value.includes(text)), text);
  if (present) throw Error('The synchronization marker already exists on this screen');
}

export async function inspectDirection(spec: Direction, out: string) {
  const page = await loadView(spec);
  try {
    const perform = createGestures(page);
    const verified = [];
    for (const [i,s] of spec.plan.steps.entries()) {
      await assertSurface(page, spec);
      const result = await perform(s,i);
      if (result) verified.push({step:i+1,...result});
    }
    await wait(300);
    await assertSurface(page, spec);
    let controls = await visibleControls(page);
    for (let retry=0; retry<5; retry++) {
      await wait(120);
      const next = await visibleControls(page);
      if (JSON.stringify(next) === JSON.stringify(controls)) break;
      controls = next;
    }
    const title = publicCopy((await page.title()).slice(0,120),{},'');
    const boxes = await page.evaluate(scanPrivacyInPage, {});
    // The optional local preview is never raw when detectable private text is present.
    const preview = !boxes.length && !await page.locator('[data-private],.private').filter({visible:true}).count();
    if (preview) fs.writeFileSync(path.join(out,'view.png'), await page.screenshot({scale:'css'}),{flag:'wx',mode:0o600});
    const data = {kind:'walkthrough/observation', taskId:spec.taskId, observedAt:Date.now(),
      viewport:spec.viewport, title, controls, link:linkStatus(page), verified, probe:hash(JSON.stringify(spec.plan)), preview};
    save(path.join(out,'observation.json'),data);
    console.log(JSON.stringify({title, controls:controls.length, verified, preview, out}));
  } finally { await page.context().close(); }
}
