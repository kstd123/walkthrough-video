import type { BrowserContext } from 'playwright-core';

// The PR action pins both planning and capture to a single, disposable HTTP server.
// Ordinary interactive recordings do not set WV_LOCAL_ORIGIN.
function pinnedOrigin() {
  const pin = process.env.WV_LOCAL_ORIGIN;
  if (pin === undefined) return;
  const url = new URL(pin);
  if (
    url.origin !== pin || url.protocol !== 'http:' ||
    url.hostname !== '127.0.0.1' || Number(url.port) < 1024
  ) throw Error('Use a dedicated HTTP preview on 127.0.0.1 with an explicit unprivileged port.');
  return pin;
}

export function assertLocalTarget(url: string, serve?: unknown) {
  const pin = pinnedOrigin();
  if (!pin) return;
  const target = new URL(url);
  if (
    serve != null || target.origin !== pin || target.username || target.password ||
    target.search || target.hash || target.pathname.startsWith('//')
  ) throw Error('PR previews only accept the pinned local page. Serve commands are disabled.');
}

export function localOptions() {
  return pinnedOrigin() ? { serviceWorkers: 'block' as const, javaScriptEnabled: process.env.WV_TRUSTED_JS === '1' } : {};
}

const policy = () => [
  "default-src 'none'", process.env.WV_TRUSTED_JS === '1' ? "script-src 'self' 'unsafe-inline'; connect-src 'self'" : "script-src 'none'", "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data:", "font-src 'self' data:", "base-uri 'none'", "form-action 'none'",
].join('; ');

export async function guardContext(context: BrowserContext) {
  const pin = pinnedOrigin();
  if (!pin) return;
  await context.routeWebSocket('**/*', socket => { void socket.close().catch(() => {}); });
  await context.route('**/*', async route => {
    const req = route.request();
    const url = new URL(req.url());
    const deny = () => route.abort('blockedbyclient').catch(() => {});
    if (url.origin !== pin || url.username || url.password || !['GET', 'HEAD'].includes(req.method())) return deny();
    // continue() follows redirects outside this route handler. Re-serve just the first response.
    try {
      const response = await route.fetch({ maxRedirects: 0, timeout: 15000 });
      try {
        if (response.status() >= 300 && response.status() < 400) return deny();
        const headers = response.headers();
        await route.fulfill({ response, headers: {
          'content-type': headers['content-type'] || 'application/octet-stream',
          'content-security-policy': policy(),
          'x-dns-prefetch-control': 'off',
          'x-content-type-options': 'nosniff',
          'referrer-policy': 'no-referrer',
        } });
      } finally { await response.dispose(); }
    } catch { await deny(); }
  });
}
