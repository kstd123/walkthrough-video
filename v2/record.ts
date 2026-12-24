import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { chromium, type Page, type Locator } from 'playwright';
import { ensureServer, stopServer } from '../scripts/record.mjs';
import { planFromTask } from '../scripts/auto.mjs';
import { assertTaskSafe, controlSignals, unsafeAction } from '../scripts/safety.mjs';
import { scanPrivacyInPage } from '../scripts/privacy.mjs';
import { acquire, extractNative, seal } from './source.ts';
import {
  hash,
  round,
  save,
  read,
  mkdir,
  wait,
  finite,
  status,
  pickMode,
  type Options,
  type Timeline,
  type Box,
  type Ev,
  type Step,
} from './common.ts';

export function stepId(s: Options, prior: Step[]) {
  const base = hash(JSON.stringify([s.action, s.target, s.nth, s.key, s.url, s.to])).slice(0, 14);
  return s.id || base + '-' + prior.filter((a) => a.id.startsWith(base + '-')).length;
}
const rect = (b: { x: number; y: number; width: number; height: number }) => ({
  x: b.x,
  y: b.y,
  w: b.width,
  h: b.height,
});
async function visiblePanel(page: Page) {
  return page.evaluate(() => {
    const panels = [
      ...document.querySelectorAll(
        'dialog[open],[role=dialog],[aria-modal=true],[role=menu],[role=listbox],.modal,.dialog,.overlay > :first-child',
      ),
    ];
    const hit = panels.find((el) => {
      const r = el.getBoundingClientRect();
      return (
        el.checkVisibility({ opacityProperty: true, visibilityProperty: true }) &&
        r.width > 50 &&
        r.height > 30 &&
        r.top < innerHeight &&
        r.bottom > 0
      );
    });
    if (!hit) return;
    const b = hit.getBoundingClientRect();
    return { x: b.x, y: b.y, w: b.width, h: b.height };
  });
}
async function stable(loc: Locator, ms = 4000) {
  const until = Date.now() + ms;
  let count = 0,
    since = 0,
    old: Box | undefined;
  while (Date.now() < until) {
    if (await loc.isVisible()) {
      const bound = await loc.boundingBox({ timeout: 400 }).catch(() => null);
      if (bound) {
        const b = rect(bound);
        if (
          old &&
          Math.max(
            Math.abs(b.x - old.x),
            Math.abs(b.y - old.y),
            Math.abs(b.w - old.w),
            Math.abs(b.h - old.h),
          ) < 2
        ) {
          if (++count >= 3 && Date.now() - since >= 120) return b;
        } else {
          old = b;
          count = 1;
          since = Date.now();
        }
      }
    } else {
      old = undefined;
    }
    await wait(55);
  }
  throw Error('Expected visible result did not stabilize');
}

async function clock(page: Page) {
  const probes = [];
  for (let i = 0; i < 7; i++) {
    const t0 = Date.now();
    const t = await page.evaluate(() => performance.timeOrigin + performance.now());
    const t1 = Date.now();
    probes.push({ latency: t1 - t0, offset: round((t0 + t1) / 2 - t) });
  }
  return probes.sort((a, b) => a.latency - b.latency)[0];
}

// For a 390pt phone, 16 CSS px at 2x would reach only 11.56pt at 1080p.
// Reserve 25% more density on portrait captures. Keep explicit viewport sizes.
export function captureLayout(board: Options, opts: Options, mode: string) {
  const portrait = opts.aspect
    ? opts.aspect.split(',').includes('9:16')
    : opts.template?.split(',').includes('social-vertical');
  const zoom = portrait && (mode === 'standard' || !board.viewport || board.auto) ? 1.25 : 1;
  const viewport = { ...(board.viewport || { width: 1280 / zoom, height: 800 / zoom }) };
  const windowSize = {
    width: Math.round(viewport.width * zoom),
    height: Math.round(viewport.height * zoom),
  };
  return { viewport, windowSize, zoom };
}

export async function record(input: Options, dir: string, base: string, opts: Options) {
  let board = input;
  if (opts.task) assertTaskSafe(opts.task);
  const automated = !!(opts.task || board.auto || opts._?.[0] === 'launch');
  const requested = String(opts.mode || 'auto'),
    raw =
      requested === 'standard'
        ? { helper: false, metal: false, permission: false, displays: 0 }
        : status();
  const mode = pickMode(requested, raw);
  const warnings: string[] = [];
  if (mode === 'standard' && requested === 'auto') {
    warnings.push(
      'Using standard capture. ' +
        (!raw.helper
          ? 'No Swift helper.'
          : !raw.permission
            ? 'Screen Recording not granted.'
            : raw.displays === 0
              ? 'No active screen.'
              : 'Metal unavailable.'),
    );
    console.error(warnings[0]);
  }
  const { viewport: vp, windowSize, zoom } = captureLayout(board, opts, mode);
  const stat = fs.statfsSync(dir);
  if (stat.bavail * stat.bsize < (mode === 'native' ? 3e9 : 300e6))
    throw Error('Insufficient storage for this recording');
  const tl: Timeline = {
    captureId: randomUUID(),
    mode,
    viewport: vp,
    capture: vp,
    calibration: {},
    warnings,
    steps: [],
    events: [],
    frames: [],
    duration: 0,
    meta: {},
    privacy: { enabled: board.privacy !== false, samples: [] },
  };
  const server = board.url.startsWith('file:') ? null : await ensureServer(board, base);
  let browser: import('playwright').BrowserContext | import('playwright').Browser | undefined,
    profile = '',
    source: Awaited<ReturnType<typeof acquire>> | undefined,
    timer: NodeJS.Timeout | undefined;
  const cancel = () => {
    source?.cancel();
    void browser?.close();
  };
  process.on('SIGTERM', cancel);
  process.on('SIGINT', cancel);
  try {
    let page: Page;
    if (mode === 'native') {
      profile = fs.mkdtempSync(path.join(os.tmpdir(), 'wv-isolated-'));
      mkdir(path.join(profile, 'Default'));
      save(path.join(profile, 'Default', 'Preferences'), {
        translate: { enabled: false },
        credentials_enable_service: false,
        profile: { password_manager_enabled: false },
      });
      const ctx = await chromium.launchPersistentContext(profile, {
        channel: 'chromium',
        headless: false,
        viewport: null,
        acceptDownloads: false,
        args: [
          '--hide-scrollbars',
          '--disable-translate',
          '--window-position=0,0',
          '--window-size=' + windowSize.width + ',' + (windowSize.height + 87),
        ],
      });
      browser = ctx;
      page = ctx.pages()[0] || (await ctx.newPage());
      const actual = await page.evaluate(() => ({
        width: innerWidth,
        height: innerHeight,
        dpr: devicePixelRatio,
      }));
      if (Math.abs(actual.width - windowSize.width) > 2 || Math.abs(actual.height - windowSize.height) > 2)
        warnings.push('Using actual native viewport ' + actual.width + 'x' + actual.height);
      windowSize.width = actual.width;
      windowSize.height = actual.height;
      vp.width = Math.round(actual.width / zoom);
      vp.height = Math.round(actual.height / zoom);
      // ScreenCaptureKit calibrates the real window in points. Interactions,
      // masks and camera subjects continue to use the page's CSS coordinates.
      if (zoom !== 1) {
        const cdp = await ctx.newCDPSession(page);
        await cdp.send('Emulation.setDeviceMetricsOverride', {
          ...vp,
          mobile: false,
          deviceScaleFactor: actual.dpr * zoom,
          scale: zoom,
          dontSetVisibleSize: true,
        });
      }
    } else {
      const standard = await chromium.launch({
        channel: 'chromium',
        headless: true,
        // DPR alone scales screenshots. Chromium's compositor also needs dense
        // backing pixels for the continuous stream (including all movement).
        args: ['--hide-scrollbars', '--force-device-scale-factor=' + 2 * zoom],
      });
      browser = standard;
      page = await standard.newPage({ viewport: vp, deviceScaleFactor: 2 * zoom, acceptDownloads: false });
    }
    const dpr = await page.evaluate(() => devicePixelRatio);
    const inputScale = mode === 'native' ? zoom : 1;
    await page.addInitScript(() => {
      const w = window as any;
      document.addEventListener('pointermove', (e) => {
        w.__wvPointer = { x: e.clientX, y: e.clientY };
      }, true);
      document.addEventListener(
        'pointerdown',
        (e) => {
          w.__wvClick = { t: performance.timeOrigin + performance.now(), x: e.clientX, y: e.clientY };
        },
        true,
      );
    });
    await page.goto(board.startPath ? new URL(board.startPath, board.url).href : board.url, {
      waitUntil: 'load',
    });
    await page.waitForTimeout(board.settleMs ?? 400);
    const offsets = await clock(page);
    const title = await page.title();
    try {
      source = await acquire(page, dir, tl, windowSize);
    } catch (e) {
      if (requested !== 'auto' || mode !== 'native') throw e;
      const reason = 'Native setup failed before first action: ' + (e as Error).message;
      console.error(reason);
      // Same window, no navigation, no repeated operations. Remove any private calibration slate.
      await page.evaluate((t) => {
        document.querySelector('html > div[id^="WV-"]')?.remove();
        document.title = t;
      }, title);
      warnings.push(reason);
      tl.mode = 'standard';
      source = await acquire(page, dir, tl);
    }
    const start = source.start;
    tl.calibration.deviceScale = dpr;
    tl.calibration.inputScale = inputScale;
    const time = () => round((Date.now() - start) / 1000);
    tl.calibration.startClock = offsets;
    let privacyError: Error | undefined,
      busy = false;
    const scan = async () => {
      if (!tl.privacy.enabled || busy) return;
      busy = true;
      try {
        const t = time(),
          boxes = await page.evaluate(scanPrivacyInPage, board.privacy || {});
        tl.privacy.samples.push({ t, boxes });
      } catch (e) {
        if (!/context was destroyed|navigation/i.test(String(e)))
          privacyError = Error('Privacy scan failed');
      } finally {
        busy = false;
      }
    };
    await scan();
    if (tl.privacy.samples.length) tl.privacy.samples[0].t = 0;
    timer = setInterval(scan, 85);
    async function anchor() {
      if (tl.mode !== 'standard' || opts['no-anchors'] || tl.capture.width >= vp.width * dpr) return;
      const t = time();
      const png = await page.screenshot({ type: 'png', scale: 'device', timeout: 3500 });
      // Timestamp at observation, not screenshot transfer completion.
      const file = 'anchor-' + tl.steps.length + '.png';
      fs.writeFileSync(path.join(dir, 'private', file), png);
      const anchors: { file: string; t: number }[] = (tl.calibration.anchors ??= []);
      anchors.push({ file, t });
    }
    await anchor();
    let pos = { x: vp.width * 0.63, y: vp.height * 0.75 };
    tl.events.push({ type: 'cursor', t: 0, step: -1, ...pos });
    let prevPanel: Box | undefined;
    async function run(s: Options) {
      const i = tl.steps.length,
        action =
          s.action ||
          [
            'click',
            'hover',
            'type',
            'press',
            'scroll',
            'wait',
            'scene',
            'caption',
            'clear',
            'goto',
            'drag',
          ].find((k) => k in s);
      const step: Step = {
        i,
        id: stepId({ ...s, action }, tl.steps),
        action,
        t: time(),
        end: 0,
        ok: false,
      };
      if (tl.steps.some((a) => a.id === step.id)) throw Error('Duplicate step ID');
      const log = (type: string, extra: Partial<Ev> = {}) =>
        tl.events.push({ step: i, type, t: time(), ...extra });
      const target = (sel: string) => page.locator(sel).nth(s.nth ?? 0);
      const move = async (x: number, y: number, duration?: number) => {
        const from = pos;
        const dist = Math.hypot(x - from.x, y - from.y);
        const ms = duration ?? Math.min(880, 320 + dist * 0.55);
        const t0 = performance.now();
        while (true) {
          const u = Math.min(1, (performance.now() - t0) / Math.max(1, ms));
          const p = u * u * u * (10 + u * (-15 + 6 * u));
          pos = { x: round(from.x + (x - from.x) * p), y: round(from.y + (y - from.y) * p) };
          await page.mouse.move(pos.x * inputScale, pos.y * inputScale);
          log('cursor', pos);
          if (u === 1) break;
          await wait(10);
        }
      };
      try {
        source!.check();
        if (privacyError) throw privacyError;
        if (s.uncertain) throw Error('Unresolved action, review before recording');
        if (s.caption || action === 'caption')
          log('caption', { text: String(action === 'caption' ? (s.text ?? s.caption) : s.caption) });
        const selection = s.target || s[action];
        if (['click', 'hover', 'type', 'clear', 'drag'].includes(action)) {
          const loc = target(selection);
          await loc.waitFor({ state: 'visible', timeout: s.timeoutMs ?? 6000 });
          await loc.scrollIntoViewIfNeeded();
          const box = await stable(loc, 2000);
          const focus: Ev = {
            type: 'focus',
            step: i,
            t: time(),
            box,
            fontSize: await loc.evaluate((el) => parseFloat(getComputedStyle(el).fontSize)),
            zoom: s.zoom,
            context: prevPanel,
            subject: prevPanel ? 'panel' : selection,
          };
          tl.events.push(focus);
          await move(box.x + box.w / 2, box.y + box.h / 2, s.moveMs);
          await wait(s.hoverMs ?? 140);
          if (action === 'hover') log('hover', { box, ...pos });
          else if (action === 'clear') await loc.fill('');
          else if (action === 'drag') {
            const dest = await stable(target(s.to));
            focus.context = {
              x: Math.min(dest.x, box.x),
              y: Math.min(dest.y, box.y),
              w: Math.max(dest.x + dest.w, box.x + box.w) - Math.min(dest.x, box.x),
              h: Math.max(dest.y + dest.h, box.y + box.h) - Math.min(dest.y, box.y),
            };
            log('drag', { state: 'start' });
            await page.mouse.down();
            await move(dest.x + dest.w / 2, dest.y + dest.h / 2, s.durationMs ?? 800);
            await page.mouse.up();
            log('drag', { state: 'end' });
          } else {
            const hit = await loc.evaluate((el, p) => {
              const actual = (window as any).__wvPointer;
              return actual && Math.hypot(actual.x - p.x, actual.y - p.y) <= 1 &&
                el.contains(document.elementFromPoint(actual.x, actual.y));
            }, pos);
            if (!hit) throw Error('Pointer missed target, or target obscured or moved');
            if (automated && unsafeAction(await loc.evaluate(controlSignals)))
              throw Error('Unsafe action skipped. Review the storyboard.');
            const down = time();
            await page.mouse.down();
            const event = await page.evaluate(() => (window as any).__wvClick).catch(() => null);
            const clickT = event ? round((event.t + offsets.offset - start) / 1000) : down;
            log('click', { ...pos, box, t: Math.abs(clickT - down) < 0.15 ? clickT : down });
            await wait(60);
            await page.mouse.up();
            if (action === 'type') {
              if (s.clear) await loc.fill('');
              log('typing', { state: 'start' });
              await loc.pressSequentially(String(s.text ?? s.type), { delay: s.delay ?? 68 });
              log('typing', { state: 'end' });
              if (s.enter) await loc.press('Enter');
            }
          }
        } else if (action === 'scroll') {
          const dy = finite(s.y ?? s.scroll ?? 480, -30000, 30000);
          // Sample controlled scrolling more densely on high-resolution sources.
          // Never change the timing of a click, a drag, a response, or an explicit realtime scene.
          const playbackRate =
            tl.mode === 'native' && !opts['realtime-scroll'] && !s.realtime ? 2.25 : 1;
          log('scroll', { state: 'start', playbackRate });
          const points = await page.evaluate(
            async ({ dy, ms, sel, linear }) => {
              let el = sel ? document.querySelector(sel) : document.scrollingElement;
              while (el && el.scrollHeight <= el.clientHeight) el = el.parentElement;
              if (!el) throw Error('No scrollable container');
              const a = el.scrollTop,
                t0 = performance.now(),
                points = [];
              while (true) {
                await new Promise(requestAnimationFrame);
                const u = Math.min(1, (performance.now() - t0) / ms);
                el.scrollTo({ top: a + dy * (linear ? u : u * u * (3 - 2 * u)), behavior: 'instant' });
                points.push({ t: performance.timeOrigin + performance.now(), y: el.scrollTop });
                if (u >= 1) break;
              }
              if (Math.abs(a - el.scrollTop) < 1) throw Error('No visible scroll response');
              return points;
            },
            {
              dy,
              ms: finite(s.durationMs ?? Math.max(850, Math.abs(dy) * 1.6), 100, 20000) * playbackRate,
              sel: s.target,
              linear: s.easing === 'linear',
            },
          );
          for (const pt of points)
            log('scroll-sample', { t: round((pt.t + offsets.offset - start) / 1000), y: pt.y });
          log('scroll', { state: 'end' });
        } else if (action === 'goto') {
          log('cut');
          await page.goto(new URL(s.url ?? s.goto, board.url).href);
        } else if (action === 'press') {
          log('key');
          await page.keyboard.press(s.key ?? s.press);
        } else if (action === 'scene')
          log('scene', { title: s.title ?? s.scene, subtitle: s.subtitle });
        else if (action === 'wait' || action === 'caption')
          await wait(finite(s.ms ?? s.wait ?? 0, 0, 120000));
        else throw Error('Unsupported action ' + action);
        if (!['scene', 'caption', 'wait'].includes(action)) {
          const resultLocator = s.result
            ? page.locator(s.result).first()
            : s.resultText || s.searchText
              ? page
                  .getByText(s.resultText || s.searchText, { exact: !s.searchText })
                  .filter({ visible: true })
                  .first()
              : undefined;
          if (resultLocator)
            await resultLocator.waitFor({ state: 'visible', timeout: s.timeoutMs ?? 5000 });
          const appeared = time();
          await wait(s.afterMs ?? 380);
          const panel = await visiblePanel(page);
          const focus = tl.events.find((f) => f.step === i && f.type === 'focus');
          if (focus && s.context) focus.context = await stable(target(s.context));
          else if (focus && s.context === false) focus.context = undefined;
          if (resultLocator) {
            const locator = resultLocator;
            let b = await stable(locator, s.timeoutMs ?? 5000);
            // An ellipsized title often lives in a row as wide as the viewport.
            // Prefer the real glyph bounds, never the empty flex area next to it.
            if (!s.result) {
              const textBox = await locator.evaluate((el) => {
                const range = document.createRange();
                range.selectNodeContents(el);
                const r = range.getBoundingClientRect();
                return { x: r.x, y: r.y, w: r.width, h: r.height };
              });
              if (textBox.w > 0 && textBox.h > 0 && textBox.w < b.w) b = textBox;
            }
            if (b.x < 0 || b.y < 0 || b.x + b.w > vp.width + 1 || b.y + b.h > vp.height + 1)
              throw Error('Result outside the visible viewport');
            if (s.result && s.resultText && !(await locator.innerText()).includes(s.resultText))
              throw Error('Expected text missing');
            await anchor();
            const fontSize = await locator.evaluate((el) => parseFloat(getComputedStyle(el).fontSize));
            log('result', { t: appeared, box: b, fontSize, confidence: 'high', subject: 'result' });
            await wait(s.readMs ?? (s.searchText ? 450 : 1250));
          } else if (panel && !prevPanel && s.context !== false) {
            await anchor();
            log('result', { box: panel, confidence: 'high', subject: 'panel' });
            await wait(400);
          }
          prevPanel = panel;
        }
        if (s.zoomOut) log('zoomout');
        const size = await page.evaluate(() => [innerWidth, innerHeight, devicePixelRatio]);
        if (size[0] !== vp.width || size[1] !== vp.height || size[2] !== dpr)
          throw Error('Viewport changed, calibration invalid');
        step.ok = true;
      } catch (e) {
        step.error = (e as Error).message.split('\n')[0];
        throw Error(
          'Step ' +
            (i + 1) +
            ' (' +
            action +
            ') failed: ' +
            step.error +
            '; recording stopped without retry.',
        );
      } finally {
        step.end = time();
        tl.steps.push(step);
      }
    }
    if (opts.task) {
      const initial = { action: 'caption', text: opts.hook || opts.task };
      await run(initial);
      await run({ action: 'wait', ms: 1400 });
      const planned = await planFromTask({
        url: board.url,
        viewport: vp,
        task: opts.task,
        title: opts.title,
        live: page,
        onStep: run,
        serve: board.serve?.command,
        cwd: board.serve?.cwd,
      } as any);
      board = { ...board, ...planned };
      board.steps[0] = initial;
      await run(board.steps.at(-1));
    } else for (const s of board.steps) await run(s);
    await wait(board.endHoldMs ?? 1100);
    tl.calibration.endClock = await clock(page);
    if (Math.abs(tl.calibration.startClock.offset - tl.calibration.endClock.offset) > 16.7)
      throw Error('Clock calibration drift exceeds one frame');
    tl.duration = time();
    clearInterval(timer);
    while (busy) await wait(4);
    await scan();
    source.check();
    await source.stop();
    if (privacyError) throw privacyError;
    await browser.close();
    tl.meta = {
      title: board.title || title,
      tagline: board.tagline || '',
      outro: board.outro,
      i18n: board.i18n,
      lang: board.lang,
    };
    if (tl.mode === 'native') {
      await extractNative(dir);
      const ids = read(path.join(dir, 'frame-files.json'));
      if (ids.length !== tl.frames.length) throw Error('Native frame manifest mismatch');
      tl.frames.forEach((f, i) => {
        f.file = ids[i] + '.png';
      });
    }
    if (tl.calibration.anchors) {
      const meta = await (await import('sharp'))
        .default(path.join(dir, 'private', tl.calibration.anchors[0].file))
        .metadata();
      if (meta.width && meta.width > tl.capture.width) {
        tl.calibration.anchorWidth = meta.width;
        tl.calibration.anchorHeight = meta.height;
        tl.frames.push(...tl.calibration.anchors);
        tl.frames.sort((a, b) => a.t - b.t);
        tl.frames.forEach((f, idx) => {
          f.idx = idx;
        });
      }
    }
    await seal(dir, tl);
    return { tl, board };
  } catch (error) {
    save(path.join(dir, 'incomplete.json'), { mode: tl.mode, steps: tl.steps, finished: false });
    throw error;
  } finally {
    clearInterval(timer);
    process.off('SIGINT', cancel);
    process.off('SIGTERM', cancel);
    source?.cancel();
    await browser?.close().catch(() => {});
    stopServer(server);
    if (profile) fs.rmSync(profile, { recursive: true, force: true });
  }
}
