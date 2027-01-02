import { lookup } from 'node:dns/promises';
import { request as httpRequest } from 'node:http';
import { request as httpsRequest } from 'node:https';
import { BlockList, isIP } from 'node:net';
import { promisify } from 'node:util';
import { brotliDecompress, unzip } from 'node:zlib';
import type { BrowserContext, Page } from 'playwright-core';
import type { Opportunity } from './discovery.ts';
import { publicCopy } from './privacy.mjs';
import { unsafeAction } from './safety.mjs';

// Reject special-use networks before connecting, including IPv4-mapped IPv6.
// Loopback is an opt-in for an explicit local preview, never a public subresource.
const reserved = new BlockList();
for (const subnet of [
  '0.0.0.0/8', '10.0.0.0/8', '100.64.0.0/10', '127.0.0.0/8', '169.254.0.0/16', '172.16.0.0/12',
  '192.0.0.0/24', '192.0.2.0/24', '192.88.99.0/24', '192.168.0.0/16', '198.18.0.0/15',
  '198.51.100.0/24', '203.0.113.0/24', '224.0.0.0/3', '2001::/23', '2001:db8::/32',
  '2002::/16', '3fff::/20',
]) {
  const [address, bits] = subnet.split('/');
  reserved.addSubnet(address, +bits, isIP(address) === 6 ? 'ipv6' : 'ipv4');
}

function publicAddress(address: string) {
  if (isIP(address) === 4) return !reserved.check(address);
  return isIP(address) === 6 && /^[23]/.test(address) && !reserved.check(address, 'ipv6');
}

const hostName = (url: URL) => url.hostname.replace(/^\[|\]$/g, '').replace(/\.$/, '').toLowerCase();
const loopback = (url: URL) => ['localhost', '127.0.0.1', '::1'].includes(hostName(url));

function webAddress(url: URL) {
  const host = hostName(url);
  if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password) return false;
  if (loopback(url)) return true;
  if (isIP(host)) return publicAddress(host);
  return host.includes('.') && !/(?:^|\.)(?:local|localhost|localdomain|intranet|internal|lan|home|home\.arpa)$/.test(host);
}

function decoded(text: string) {
  for (let i = 0; i < 3 && /%[\da-f]{2}/i.test(text); i++) {
    try { text = decodeURIComponent(text); } catch { return ''; }
  }
  return text.normalize('NFKC').replace(/[\u200b-\u200f\ufeff]/g, '');
}

const privateParam = /(?:^|[?&#;=\/\s])(?:[\w-]*?(?:token|secret|password|passwd|session|signature|api[_-]?key|credential|session[_-]?id|(?:auth|secret|access|private)[_-]?key(?:[_-]?id)?)|key|pwd|auth|authorization|code|sid|jwt|sig|otp)(?:=|:|\/)/i;
const accountHost = /^(?:accounts?|auth|login|sign-?in|oauth2?|sso)\./i;
const unsafeLabel = /\b(?:log ?in|sign ?(?:in|up)|register|auth(?:orize|entication)?|oauth2?|sso|account|password|billing|cart|order|subscribe|follow|download|install|save|create|upload|submit|confirm|activate|approve|accept|reject|join|post|add|edit|update|modify|cancel|vote|like|redeem|apply|enable|disable|toggle|start trial|book now)\b|登录|登陆|注册|密码|订阅|保存|添加|创建|新增|提交|下单|下载|上传|同意|确认|关注|点赞|编辑|修改|ログイン|サインイン|登録|追加|保存|作成|ダウンロード|anmelden|registrieren|speichern|erstellen|herunterladen/i;

export function isReadOnlyLabel(raw: string) {
  const text = decoded(raw).replace(/([a-z])([A-Z])/g, '$1 $2').replace(/[-+_]/g, ' ');
  return !!text.trim() && !unsafeAction(text) && !unsafeLabel.test(text);
}

export function isReadOnlyUrl(raw: string) {
  try {
    if (/^https?:\/\/[^/?#]*@/i.test(raw)) return false;
    const url = new URL(raw);
    const path = decoded(url.pathname + url.search + url.hash);
    return webAddress(url) && !accountHost.test(hostName(url)) && !!path && !privateParam.test(path) && !/https?:\/\/[^/\s]+@/i.test(path) &&
      publicCopy(path, {}, '') === path && isReadOnlyLabel(path.replace(/\bshared(?=[.-])/gi, 'common'));
  } catch { return false; }
}

export function validateEntryUrl(raw: string): string {
  if (!/^https?:\/\/[^\s/\\]/i.test(raw) || /[\\\x00-\x1f]/.test(raw) || !isReadOnlyUrl(raw))
    throw Error('Use a public read-only HTTP(S) URL without credentials, secrets or account actions.');
  const url = new URL(raw);
  if (loopback(url) && !/^https?:\/\/(?:localhost|127\.0\.0\.1|\[::1\])(?=[:/?#]|$)/i.test(raw))
    throw Error('Use an explicit loopback preview URL.');
  return url.href;
}

async function resolveAddress(url: URL) {
  const host = hostName(url);
  if (host === 'localhost') return '127.0.0.1';
  if (isIP(host)) return host; // Already checked as a literal.
  const addresses = await lookup(host, { all: true, order: 'ipv4first' });
  if (!addresses.length || addresses.some(record => !publicAddress(record.address))) throw Error('Non-public host');
  return addresses[0].address;
}

const inflate = promisify(unzip);
const brotli = promisify(brotliDecompress);
const maxBytes = 24 * 1024 * 1024;

// Neither route.continue() nor redirect-following fetch() re-enters the route
// handler for each hop. Send one pinned request, with no cookies, auth or body.
function readResource(url: URL, address: string, method: string, original: Record<string, string>, signal: AbortSignal) {
  const request = url.protocol === 'https:' ? httpsRequest : httpRequest;
  const headers: Record<string, string> = { host: url.host, 'accept-encoding': 'gzip, deflate, br' };
  for (const key of ['accept', 'accept-language', 'user-agent', 'origin', 'range'])
    if (original[key]) headers[key] = original[key];
  return new Promise<{status: number; headers: Record<string, string>; body: Buffer}>((resolve, reject) => {
    const req = request(url, {
      method, headers, hostname: address, agent: false, signal,
      ...(url.protocol === 'https:' && !isIP(hostName(url)) ? { servername: hostName(url) } : {}),
    }, response => {
      const status = response.statusCode || 0;
      const out: Record<string, string> = {};
      for (const [key, value] of Object.entries(response.headers))
        if (typeof value === 'string' && !/^(?:connection|transfer-encoding|content-length|refresh|link|alt-svc|set-cookie|report-to|nel)$/i.test(key))
          out[key] = value;
      const chunks: Buffer[] = [];
      let bytes = 0;
      response.on('error', reject);
      response.on('data', (chunk: Buffer) => {
        if ((bytes += chunk.length) > maxBytes) response.destroy(Error('Asset too large'));
        else chunks.push(chunk);
      });
      response.on('end', async () => {
        try {
          // Chromium expects decoded bytes when a route is fulfilled.
          const encoding = out['content-encoding']?.toLowerCase();
          delete out['content-encoding'];
          let body: Buffer = Buffer.concat(chunks);
          if (body.length && encoding && encoding !== 'identity') {
            const decompress = encoding === 'br' ? brotli : /^(?:gzip|deflate)$/.test(encoding) ? inflate : null;
            if (!decompress) throw Error('Unsupported resource encoding');
            body = await decompress(body, { maxOutputLength: maxBytes });
          }
          resolve({ status, headers: out, body });
        } catch (error) { reject(error); }
      });
    });
    req.on('error', reject);
    req.end();
  });
}

function canonicalUpgrade(from: URL, to: URL) {
  if (loopback(from) || from.port || to.port || to.protocol !== 'https:') return false;
  const host = hostName(from);
  return hostName(to) === host || (!isIP(host) && hostName(to) === (host.startsWith('www.') ? host.slice(4) : 'www.' + host));
}

const deniedMethods = new WeakMap<BrowserContext, number>();
export const blockedRequests = (page: Page) => deniedMethods.get(page.context()) || 0;

export async function guardUrlContext(context: BrowserContext, entry: string): Promise<void> {
  const start = new URL(validateEntryUrl(entry));
  const addresses = new Map<string, Promise<string>>();
  const controller = new AbortController();
  context.once('close', () => controller.abort());
  let origin = start.origin;
  let page: Page | undefined;
  let initial = true, redirects = 0;
  function watch(view: Page) {
    if (page && view !== page) return void view.close().catch(() => {});
    page = view;
    view.on('download', download => { void download.cancel().catch(() => {}); });
  }
  context.pages().forEach(watch);
  context.on('page', watch);
  await context.routeWebSocket('**/*', socket => { void socket.close().catch(() => {}); });
  await context.addInitScript(() => {
    // WebRTC and WebTransport do not use ordinary HTTP route handlers.
    for (const name of ['RTCPeerConnection', 'webkitRTCPeerConnection', 'WebTransport'])
      Object.defineProperty(window, name, { value: undefined });
    window.open = () => null;
    window.addEventListener('submit', event => event.preventDefault(), true);
  });
  await context.route('**/*', async route => {
    const deny = () => route.abort('blockedbyclient').catch(() => {});
    try {
      const request = route.request();
      const method = request.method();
      if (request.frame().page() !== page) return await deny();
      if (method !== 'GET' && method !== 'HEAD') {
        if (new URL(request.url()).origin === origin)
          deniedMethods.set(context, (deniedMethods.get(context) || 0) + 1);
        return await deny();
      }
      const document = request.isNavigationRequest();
      const main = document && request.frame() === page.mainFrame();
      const asset = !document && ['image', 'stylesheet', 'font', 'script', 'media', 'manifest'].includes(request.resourceType());
      function allowed(url: URL) {
        if (!webAddress(url) || ((loopback(url) || loopback(start)) && url.origin !== start.origin)) return false;
        return (asset || url.origin === origin) && isReadOnlyUrl(url.href);
      }
      let url = new URL(request.url());
      for (let hop = 0; hop <= 5; hop++) {
        if (!allowed(url)) return await deny();
        const host = hostName(url);
        if (!addresses.has(host)) addresses.set(host, resolveAddress(url));
        const address = await addresses.get(host)!;
        const { status, headers, body } = await readResource(url, address, method, request.headers(),
          AbortSignal.any([controller.signal, AbortSignal.timeout(15000)]));
        if (status >= 300 && status < 400) {
          if (!headers.location) return await deny();
          const next = new URL(headers.location, url);
          if (!document) { url = next; continue; }
          if (main && initial && canonicalUpgrade(start, next) && isReadOnlyUrl(next.href)) origin = next.origin;
          if (!allowed(next) || ++redirects > 8) return await deny();
          // A real 3xx bypasses Playwright routing. Start a fresh, guarded
          // navigation and keep the canonical page address and relative URLs.
          const target = JSON.stringify(next.href).replace(/</g, '\\u003c');
          await route.fulfill({ contentType: 'text/html', body: '<!doctype html><html data-wv-redirect><script>location.replace(' + target + ')</script>' });
          return;
        }
        if (/attachment/i.test(headers['content-disposition'] || '')) return await deny();
        // Playwright otherwise injects permissive CORS headers on fulfill().
        const requester = request.headers().origin;
        if (requester && requester !== url.origin && !headers['access-control-allow-origin']) return await deny();
        if (document) {
          if (status < 200 || status >= 400 || !/^(?:text\/html|application\/xhtml\+xml)\b/i.test(headers['content-type'] || '')) return await deny();
          if (main) { initial = false; redirects = 0; }
          const policy = "sandbox allow-scripts allow-same-origin; form-action 'none'; object-src 'none'; worker-src 'none'; connect-src 'self'";
          headers['content-security-policy'] = [headers['content-security-policy'], policy].filter(Boolean).join(', ');
          headers['x-dns-prefetch-control'] = 'off';
          headers['referrer-policy'] = 'no-referrer';
        }
        await route.fulfill({ status, headers, body });
        return;
      }
      await deny();
    } catch { await deny(); }
  });
}

// goto() may finish on a temporary redirect document. Wait for the final
// DOM before discovery, and never expose a destination in the diagnostic.
export async function waitForGuardedPage(page: Page): Promise<void> {
  const loaded = await page.waitForFunction(() =>
    document.readyState !== 'loading' && !document.documentElement.hasAttribute('data-wv-redirect') &&
    document.documentURI, undefined, { timeout: 15000 }).then(handle => handle.jsonValue()).catch(() => '');
  if (!loaded || !isReadOnlyUrl(loaded) || !isReadOnlyUrl(page.url()))
    throw Error('Could not load a readable public page. A redirect failed or was blocked by the read-only policy.');
}

// Re-evaluate the actual element after scrolling/hovering. Never trust the
// planner's earlier role, accessible name, target URL or form association.
export async function assertOpportunity(page: Page, candidate: Omit<Opportunity, 'score'>): Promise<void> {
  const { target, label, kind, href, term } = candidate;
  const unsafe = () => Error('Unsafe or changed read-only control. Skipping this action.');
  if (!isReadOnlyUrl(page.url()) || !isReadOnlyLabel(label) || publicCopy(label, {}, '') !== label) throw unsafe();
  if (kind === 'search' && (!term?.trim() || /[\r\n]/.test(term) ||
      publicCopy(term, {}, '') !== term || !isReadOnlyLabel(term))) throw unsafe();
  const locator = page.locator(target);
  if (await locator.count() !== 1 || !await locator.isVisible()) throw unsafe();
  const live = await locator.evaluate((element, kind) => {
    if (!(element instanceof HTMLElement) || !element.isConnected ||
        element.closest('[inert],[hidden],[aria-hidden="true"],[aria-disabled="true"],:disabled,[data-private],[data-sensitive],.private')) return;
    const signals: string[] = [];
    const own = [element.innerText, element.title, element.getAttribute('aria-label')];
    const controls = 'a[href],button,input,select,textarea,summary,[role="link"],[role="button"],[role="tab"],[contenteditable="true"]';
    for (let el: HTMLElement | null = element; el; el = el.parentElement) {
      if (el !== element && el.matches(controls)) return;
      if (el.matches('[data-method]:not([data-method=get i]),[data-http-method]:not([data-http-method=get i])')) return;
      if (getComputedStyle(el).opacity === '0') return;
      for (const name of ['id', 'name', 'title', 'aria-label', 'data-action', 'data-testid', 'data-test',
        'data-demo', 'aria-controls', 'data-intent', 'onclick', 'oninput', 'onchange', 'placeholder', 'formaction']) {
        const value = el.getAttribute(name);
        if (value) signals.push(value);
      }
      const refs = (el.getAttribute('aria-labelledby') || '').trim().split(/\s+/)
        .map(id => id && document.getElementById(id)?.textContent).filter(Boolean).join(' ');
      if (refs) {
        signals.push(refs);
        if (el === element) own.push(refs);
      }
    }
    if (kind === 'section') {
      if (!element.matches('h2,h3,[role=heading]')) return;
      return { signals: [...signals, element.innerText].join(' '), own };
    }
    if (element.isContentEditable || element.querySelector(controls) || element.matches('[formaction],[formmethod],[download],[ping]')) return;
    signals.push(element.innerText);
    const form = (element instanceof HTMLInputElement || element instanceof HTMLButtonElement) ?
      element.form : element.closest('form');
    if (form && (kind !== 'search' || form.method !== 'get' ||
        [...form.elements].some(n => n !== element &&
          n.matches('input:not([type=submit],[type=button],[type=hidden]),textarea,select')))) return;
    if (kind === 'search') {
      if (!(element instanceof HTMLInputElement) || !['search', 'text'].includes(element.type) ||
          element.readOnly || element.value || !['', 'on', 'off'].includes(element.autocomplete)) return;
      const labels = Array.from(element.labels || [], associated => associated.innerText).join(' ');
      signals.push(labels);
      own.push(element.placeholder, labels);
      const search = element.type === 'search' || element.role === 'searchbox' || !!element.closest('search,[role=search]') ||
        /search|find|filter|filtern|rechercher|look ?up|筛选|搜索|搜寻|查找|查询|检索|検索|探す|suche|finden/i.test(signals.join(' '));
      if (!search) return;
      signals.push('search');
    } else if (kind === 'tab') {
      if (element.role !== 'tab' || element.matches('a[href],input,select,textarea,summary,button[type=submit],button[type=reset],[aria-selected=true]') ||
          (element instanceof HTMLButtonElement && element.type !== 'button' && element.form)) return;
    } else if (kind === 'detail') {
      if (!(element.parentElement instanceof HTMLDetailsElement) || element.parentElement.open ||
          element !== element.parentElement.querySelector(':scope > summary')) return;
    } else if (kind === 'link') {
      if (!(element instanceof HTMLAnchorElement) || !element.getAttribute('href') ||
          !['', '_self'].includes(element.target || document.querySelector('base')?.target || '')) return;
      return { signals: signals.join(' '), own, href: element.href };
    } else return;
    return { signals: signals.join(' '), own, action: form?.action };
  }, kind, { timeout: 1500 });
  if (!live || !isReadOnlyLabel(live.signals)) throw unsafe();
  const normalize = (v: string) => v.trim().replace(/\s+/g, ' ').normalize('NFKC');
  // Long labels can be truncated by discovery. Unlabelled native searches use
  // the observed search term itself as the fallback in that snapshot.
  if (!(kind === 'search' && (label === term || !live.own.some(Boolean))) &&
      !live.own.some(text => text && normalize(text).startsWith(normalize(label)))) throw unsafe();
  const current = new URL(page.url());
  if (kind === 'link' && (!live.href || !href || live.href !== new URL(href, current).href)) throw unsafe();
  const destination = live.href || live.action;
  if (destination && (!isReadOnlyUrl(destination) || new URL(destination).origin !== current.origin)) throw unsafe();
}
