import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pipeline } from 'node:stream/promises';
import { Readable } from 'node:stream';
import { spawnSync } from 'node:child_process';
import { AsyncLocalStorage } from 'node:async_hooks';
import { chromium, type Browser, type LaunchOptions } from 'playwright-core';

const cache =
  process.env.WV_HOME ||
  path.join(
    process.env.LOCALAPPDATA || process.env.XDG_CACHE_HOME || path.join(os.homedir(), '.cache'),
    'walkthrough-video',
  );
const system =
  process.platform === 'darwin'
    ? [
        '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
        '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge',
        '/Applications/Chromium.app/Contents/MacOS/Chromium',
      ]
    : process.platform === 'win32'
      ? [process.env.PROGRAMFILES, process.env['PROGRAMFILES(X86)'], process.env.LOCALAPPDATA]
          .filter(Boolean)
          .flatMap((p) =>
            ['Google/Chrome/Application/chrome.exe', 'Microsoft/Edge/Application/msedge.exe'].map((f) =>
              path.join(p!, f),
            ),
          )
      : [
          '/usr/bin/google-chrome',
          '/usr/bin/google-chrome-stable',
          '/opt/google/chrome/chrome',
          '/usr/bin/microsoft-edge',
          '/usr/bin/chromium',
          '/usr/bin/chromium-browser',
        ];
const machine =
  process.platform === 'darwin'
    ? process.arch === 'arm64'
      ? 'mac-arm64'
      : 'mac-x64'
    : process.platform === 'win32'
      ? 'win64'
      : 'linux64';
const depot = path.join(cache, 'chrome', machine);
const exe =
  'chrome-' +
  machine +
  '/' +
  (process.platform === 'darwin'
    ? 'Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing'
    : process.platform === 'win32'
      ? 'chrome.exe'
      : 'chrome');
function cached() {
  try {
    const v = fs.readFileSync(path.join(depot, 'current'), 'utf8').trim();
    if (/^\d+(?:\.\d+){3}$/.test(v)) return path.join(depot, v, exe);
  } catch {}
}
function choices(): LaunchOptions[] {
  if (process.env.WV_BROWSER_PATH) return [{ executablePath: path.resolve(process.env.WV_BROWSER_PATH) }];
  if (process.env.WV_CHANNEL) return [{ channel: process.env.WV_CHANNEL }];
  return [...new Set([...system, chromium.executablePath(), cached()])]
    .filter((s): s is string => !!s && fs.existsSync(s))
    .map((executablePath) => ({ executablePath }));
}
export function browserInfo() {
  return { cache, browsers: choices(), node: process.version, os: process.platform, arch: process.arch };
}

// Download only the browser. Do not run a postinstall, install OS packages or fetch a media toolchain.
async function installBrowser() {
  if (process.env.WV_OFFLINE === '1')
    throw Error(
      'No usable cached browser. Run walkthrough setup with network access or set WV_BROWSER_PATH.',
    );
  if (process.platform !== 'darwin' && process.arch !== 'x64')
    throw Error('Install Chromium for this architecture and set WV_BROWSER_PATH.');
  const index = await fetch(
    'https://googlechromelabs.github.io/chrome-for-testing/last-known-good-versions-with-downloads.json',
    { signal: AbortSignal.timeout(20000) },
  );
  if (!index.ok) throw Error('Chrome for Testing metadata unavailable: ' + index.status);
  const { version, downloads } = ((await index.json()) as any).channels.Stable;
  const url = downloads.chrome.find((c: any) => c.platform === machine)?.url;
  if (
    !/^\d+(?:\.\d+){3}$/.test(version) ||
    url !==
      'https://storage.googleapis.com/chrome-for-testing-public/' +
        version +
        '/' +
        machine +
        '/chrome-' +
        machine +
        '.zip'
  )
    throw Error('Unexpected browser download URL');
  const dest = path.join(depot, version);
  fs.mkdirSync(depot, { recursive: true, mode: 0o700 });
  const tmp = fs.mkdtempSync(path.join(depot, '.fetch-'));
  try {
    const zip = path.join(tmp, 'browser.zip');
    console.error('[setup] Downloading Chrome for Testing', version);
    const response = await fetch(url, { signal: AbortSignal.timeout(240000), redirect: 'error' });
    if (!response.ok || !response.body) throw Error('Browser download failed: ' + response.status);
    await pipeline(
      Readable.fromWeb(response.body as any),
      fs.createWriteStream(zip, { flags: 'wx', mode: 0o600 }),
    );
    const args =
      process.platform === 'win32'
        ? ['tar.exe', '-xf', zip, '-C', tmp]
        : process.platform === 'darwin'
          ? ['/usr/bin/ditto', '-x', '-k', zip, tmp]
          : ['unzip', '-q', zip, '-d', tmp];
    const run = spawnSync(args[0], args.slice(1), { timeout: 120000, windowsHide: true });
    if (run.status !== 0 || !fs.existsSync(path.join(tmp, exe)))
      throw Error('Could not unpack Chrome for Testing. Check disk space and unzip.');
    fs.unlinkSync(zip);
    if (!fs.existsSync(path.join(dest, exe))) {
      try {
        fs.renameSync(tmp, dest);
      } catch (e) {
        if (!fs.existsSync(path.join(dest, exe))) throw e;
      }
    }
    const stamp = path.join(depot, 'current-' + process.pid);
    fs.writeFileSync(stamp, version);
    fs.renameSync(stamp, path.join(depot, 'current'));
    return path.join(dest, exe);
  } finally {
    fs.rmSync(tmp, { force: true, recursive: true });
  }
}
async function tryBrowser(config: LaunchOptions) {
  const browser = await chromium.launch({ headless: true, ...config });
  try {
    const page = await browser.newPage();
    await page.route('http://127.0.0.1/**', (r) =>
      r.fulfill({ contentType: 'text/html', body: '<!doctype html>' }),
    );
    await page.goto('http://127.0.0.1/');
    const ok = await page.evaluate(async () => {
      if (
        !globalThis.VideoDecoder ||
        !globalThis.VideoEncoder ||
        !globalThis.AudioEncoder ||
        !globalThis.AudioDecoder
      )
        return false;
      for (const codec of ['avc1.640032', 'vp09.00.41.08', 'av01.0.09M.08']) {
        if (
          await VideoEncoder.isConfigSupported({
            codec,
            width: 1920,
            height: 1080,
            bitrate: 12e6,
            framerate: 30,
          }).then(
            (r) => r.supported,
            () => false,
          )
        )
          return true;
      }
      return false;
    });
    await page.close();
    if (!ok) throw Error('Browser lacks WebCodecs encoders');
    return browser;
  } catch (e) {
    await browser.close();
    throw e;
  }
}
export async function launchIsolated(config: LaunchOptions = {}) {
  const errors: string[] = [];
  for (const candidate of choices()) {
    try {
      return await tryBrowser({ ...config, ...candidate });
    } catch (e) {
      const message = (e as Error).message;
      errors.push(process.env.WV_DEBUG ? message : message.split('\n')[0].slice(0, 350));
    }
  }
  if (process.env.WV_BROWSER_PATH || process.env.WV_CHANNEL) throw Error(errors.join('\n'));
  try {
    return await tryBrowser({ ...config, executablePath: await installBrowser() });
  } catch (e) {
    throw Error(
      [
        ...errors,
        (e as Error).message,
        'Install Chrome / Edge, or point WV_BROWSER_PATH to Chromium. On Linux check system libraries and fonts.',
      ].join('\n'),
    );
  }
}
type Pool = { browser?: Promise<Browser> };
const scope = new AsyncLocalStorage<Pool>();
export async function withBrowserPool<T>(fn: () => Promise<T>): Promise<T> {
  const pool: Pool = {};
  return scope.run(pool, async () => {
    const close = () => pool.browser?.then((b) => b.close()).catch(() => {});
    const cancel = () => {
      void close();
    };
    process.on('SIGINT', cancel);
    process.on('SIGTERM', cancel);
    try {
      return await fn();
    } finally {
      process.off('SIGINT', cancel);
      process.off('SIGTERM', cancel);
      await close();
    }
  });
}
export function sessionBrowser(config?: LaunchOptions) {
  const pool = scope.getStore();
  if (!pool) throw Error('Browser call outside job scope');
  // The pool owns shutdown. Playwright's default SIGINT handler would
  // exit the entire CLI before the recorder can finish device cleanup.
  return (pool.browser ??= launchIsolated({ ...config, handleSIGINT: false, handleSIGTERM: false }));
}
