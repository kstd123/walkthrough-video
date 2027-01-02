import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { localOptions, guardContext, assertLocalTarget } from './local-guard.ts';
import { copy, resolveLocale, detectLocale } from './locale.ts';
import { visibility } from './visibility.ts';
import { autoPacing } from './pacing.ts';
import { hasPrivateDisplay, privateDisplay } from './linux-display.ts';
import { sessionBrowser } from './browser.ts';
import { type Page, type Locator } from 'playwright-core';
import { createGestures, installClipboard, type GestureProof } from './gestures.ts';
import { ensureServer, stopServer } from './serve.mjs';
import { planFromTask } from './auto.mjs';
import { exactInput, tourCopy, bindOpportunity, openProduct, confirmProduct, sectionDistance, positionControl, outcomeCaption } from './url-tour.ts';
import { assertOpportunity, validateEntryUrl } from './url-guard.ts';
import { captureView, verifyOutcome, type ViewEvidence } from './url-outcome.ts';
import { assertTaskSafe, controlSignals, unsafeAction } from './safety.mjs';
import { publicCopy, scanPrivacyInPage } from './privacy.mjs';
import { spatialCapture, stagePaths, type PathSample } from './spatial.ts';
import { acquire, extractNative, seal, suppressBrowserTranslation } from './source.ts';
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
// Apply the same eligibility rule before waiting, preferring exact matches,
// and checking freshness. A search widget or navigation label is never the
// result of a filter. An authored result selector still controls the target.
export function textResults(page: Page, text: string, exact: boolean, automated: boolean) {
  const visible = page.getByText(text, { exact }).filter({ visible: true });
  if (!automated) return visible;
  const outside = (controls: string) => `:not(:is(${controls}), :is(${controls}) *)`;
  const content = outside('nav,header,input,textarea,select,[contenteditable=true],' +
    '[role=search],[role=searchbox],[role=navigation],[role=toolbar],[role=tab]');
  // A clickable row in a list is legitimate content. A button on its own
  // needs an explicit result selector, including when its label is exact.
  const rows = 'li,tr,[role=option],[role=row],[role=listitem],[role=gridcell]';
  return visible.and(page.locator(content +
    `:is(${outside('button,[role=button]')}, :is(${rows}), :is(${rows}) *)`));
}

// Sample while the existing wait runs. A pointer-down highlight can precede
// the actual modal by many frames. Only a visible panel may trigger its cut.
async function visiblePanel(page: Page, observeMs = 0) {
  // Script-free PR previews cannot advance a timer inside the document.
  // Keep the observation deadline on the recorder's clock.
  const stop = Date.now() + observeMs;
  do {
    const panel = await page.evaluate(() => {
      const panels = document.querySelectorAll(
        'dialog[open],[role=dialog],[aria-modal=true],[role=menu],[role=listbox],.modal,.dialog,.overlay > :first-child',
      );
      for (const el of panels) {
        const b = el.getBoundingClientRect();
        if (b.width > 50 && b.height > 30 && b.top < innerHeight && b.bottom > 0 &&
            b.left < innerWidth && b.right > 0 &&
            el.checkVisibility({ opacityProperty: true, visibilityProperty: true }))
          return { x: b.x, y: b.y, w: b.width, h: b.height };
      }
    });
    if (panel || Date.now() >= stop) return panel;
    await wait(16);
  } while (true);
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
    // Avoid an extra polling interval when the third sample is just short
    // of the minimum 120 ms of stable geometry.
    await wait(old ? Math.max(10, Math.min(55, 120 - (Date.now() - since))) : 55);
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

export type RecordHooks = {
  prepare?: (page: Page) => Promise<void>;
  start?: (epochMs: number, timeline: Timeline) => Promise<void>;
  beforeStep?: (index: number) => Promise<void>;
  afterStep?: (index: number, step: Options, result?: GestureProof) => Promise<void>;
  finish?: () => Promise<void>;
};

export async function record(input: Options, dir: string, base: string, opts: Options, hooks?: RecordHooks) {
  let board = input;
  if (opts.task) assertTaskSafe(opts.task);
  const tour = board.urlTour === true;
  const directed = board.directed === true;
  if (directed && (!hooks || tour || opts.task || board.startPath || board.serve || board.privacy === false ||
      opts.mode === 'native' || process.env.WV_LOCAL_ORIGIN))
    throw Error('Directed gestures require the reviewed, isolated director workflow');
  if (tour) {
    if (opts.task || board.serve || process.env.WV_LOCAL_ORIGIN || opts.mode === 'native' || board.privacy === false)
      throw Error('URL walkthroughs require isolated standard capture with privacy enabled.');
    validateEntryUrl(board.url);
  }
  const automated = !!(tour || opts.task || board.auto || opts._?.[0] === 'launch');
  const requested = tour || directed ? 'standard' : String(opts.mode || 'auto'),
    raw =
      requested === 'standard'
        ? { helper: false, metal: false, permission: false, displays: 0, reason: '' }
        : status();
  const mode = pickMode(requested, raw);
  const warnings: string[] = [];
  if (mode === 'standard' && requested === 'auto') {
    console.error('Using standard capture. ' + (raw.reason || 'Native unavailable.'));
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
  assertLocalTarget(board.url, board.serve);
  // Never probe an untrusted URL outside the guarded context, even for a health check.
  const server = tour || directed || board.url.startsWith('file:') ? null : await ensureServer(board, base);
  let display: Awaited<ReturnType<typeof privateDisplay>> | undefined;
  let browser: import('playwright-core').BrowserContext | import('playwright-core').Browser | undefined,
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
      const engine = await sessionBrowser({
        headless: false,
        args: [
          '--hide-scrollbars',
          '--disable-translate',
          '--window-position=0,0',
          '--window-size=' + windowSize.width + ',' + (windowSize.height + 87),
        ],
      });
      const ctx = await engine.newContext({ ...localOptions(), viewport: null, acceptDownloads: false });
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
      const live=directed && Number(opts.fps??60)===60 &&
        board.steps.some((s:Options)=>s.action==='drag' && !s.spatial);
      if (live && zoom===1 && hasPrivateDisplay()) display=await privateDisplay(vp);
      const metal=live && process.platform==='darwin' && process.arch==='arm64';
      const standard = display?.browser ?? await sessionBrowser({
        headless: true,
        // DPR alone scales screenshots. Chromium's compositor also needs dense
        // backing pixels for the continuous stream (including all movement).
        args: ['--hide-scrollbars', '--force-device-scale-factor=' + 2 * zoom,
          ...(metal ? ['--enable-gpu','--use-angle=metal'] : [])],
      });
      browser = await standard.newContext({
        ...localOptions(),
        viewport: vp,
        ...(tour || directed ? { serviceWorkers: 'block' as const } : {}),
        deviceScaleFactor: 2 * zoom,
        acceptDownloads: false,
      });
      page = await browser.newPage();
      await display?.calibrate(page);
    }
    await guardContext(page.context());
    if (directed) await installClipboard(page);
    await hooks?.prepare?.(page);
    const dpr = await page.evaluate(() => devicePixelRatio);
    const inputScale = mode === 'native' ? zoom : 1;
    await page.addInitScript(() => {
      const w = window as any;
      document.addEventListener(
        'pointermove',
        (e) => {
          w.__wvPointer = { x: e.clientX, y: e.clientY };
        },
        true,
      );
      document.addEventListener(
        'pointerdown',
        (e) => {
          w.__wvClick = { t: performance.timeOrigin + performance.now(), x: e.clientX, y: e.clientY };
        },
        true,
      );
    });
    if (mode === 'native') await page.addInitScript(suppressBrowserTranslation);
    const pace = !!opts.task && tl.mode === 'standard' && !opts['no-trim'] && !board.realtime;
    const pause = autoPacing(page, tl, pace);
    if (tour) {
      page.setDefaultTimeout(4500);
      await openProduct(page, board.url);
      await confirmProduct(page, board.privacy);
    } else await page.goto(board.startPath ? new URL(board.startPath, board.url).href : board.url, {
      waitUntil: directed ? 'domcontentloaded' : 'load',
    });
    if (directed) await page.evaluate(() =>
      Promise.race([document.fonts.ready.then(() => {}), new Promise<void>(done => setTimeout(done, 1500))]));
    // Auto already opens with a 1.4 s observed reading step. Start the frame
    // stream during that interval so readiness and capture setup can overlap.
    if (!tour && (!pace || board.settleMs != null)) await page.waitForTimeout(board.settleMs ?? 400);
    const offsets = await clock(page);
    const title = await page.title();
    try {
      source = display ? await display.startCapture(dir,tl) : await acquire(page, dir, tl, windowSize);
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
    await hooks?.start?.(start, tl);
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
    const spatial:PathSample[] = [];
    const gesture = directed ? createGestures(page, {
      viewport: vp, now: time, inputScale, masks: board.privacy?.selectors,
      samplePath: spatialCapture(page,dir,time,spatial),
      emit: event => { tl.events.push(event); },
    }) : undefined;
    let prevPanel: Box | undefined;
    const subjects = new Map<string, number>();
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
      const inspect = async (loc: Locator, region: string) => {
        const v = await loc.evaluate(visibility);
        const label = 'Step ' + (i + 1) + ' — ' + region;
        if (v.covered) warnings.push(label + ' covered by the on-screen keyboard');
        if (v.clipped) warnings.push(label + ' text or bounds are clipped');
        if (v.obscured >= 3) warnings.push(label + ' partially or fully obscured');
      };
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
        source?.check();
        await hooks?.beforeStep?.(i);
        if (s.caption || action === 'caption')
          log('caption', { text: String(action === 'caption' ? (s.text ?? s.caption) : s.caption) });
        let before: ViewEvidence | undefined;
        const opportunity = tour && s.opportunity
          ? await bindOpportunity(page, s.opportunity, board.privacy) : undefined;
        if (tour && !['wait', 'caption'].includes(action)) {
          if (!opportunity || action !== (opportunity.kind === 'section' ? 'scroll' :
              opportunity.kind === 'search' ? 'type' : 'click') || s.nth != null || s.clear || s.enter)
            throw Error('The action differs from the observed URL plan.');
          delete s.confirmed;
          if (action === 'scroll') {
            delete s.target;
            s.y = await sectionDistance(page, opportunity);
            before = await captureView(page, board.privacy);
          } else {
            await positionControl(page, opportunity, true);
            s.target = opportunity.target;
            if (action === 'type') s.text = opportunity.term;
          }
        }
        const selection = s.target || s[action];
        let proof: GestureProof | undefined;
        if (gesture && action !== 'wait') {
          proof = await gesture(s, i);
          if (proof) await anchor();
        } else if (['click', 'hover', 'type', 'clear', 'drag'].includes(action)) {
          const loc = target(selection);
          await loc.waitFor({ state: 'visible', timeout: s.timeoutMs ?? 6000 });
          await loc.scrollIntoViewIfNeeded();
          const box = await stable(loc, 2000);
          const inside = prevPanel && box.x >= prevPanel.x - 1 && box.y >= prevPanel.y - 1 &&
            box.x + box.w <= prevPanel.x + prevPanel.w + 1 &&
            box.y + box.h <= prevPanel.y + prevPanel.h + 1;
          await inspect(loc, 'control');
          if (!subjects.has(selection)) subjects.set(selection, subjects.size);
          const focus: Ev = {
            type: 'focus',
            step: i,
            t: time(),
            box,
            fontSize: await loc.evaluate((el) => parseFloat(getComputedStyle(el).fontSize)),
            zoom: s.zoom,
            context: inside ? prevPanel : undefined,
            subject: inside ? 'panel' : 'target-' + subjects.get(selection),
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
              return (
                actual &&
                Math.hypot(actual.x - p.x, actual.y - p.y) <= 1 &&
                el.contains(document.elementFromPoint(actual.x, actual.y))
              );
            }, pos);
            if (!hit) throw Error('Pointer missed target, or target obscured or moved');
            if (automated && unsafeAction(await loc.evaluate(controlSignals)))
              throw Error('Unsafe action skipped. Review the storyboard.');
            if (automated && s.freshResult && s.resultText &&
                await textResults(page, s.resultText, true, automated).count())
              throw Error('Expected a new, unique result. This label is already visible. No submit was attempted.');
            if (opportunity) {
              await assertOpportunity(page, opportunity);
              before = await captureView(page, board.privacy);
            }
            const down = time();
            await page.mouse.down();
            const event = await page.evaluate(() => (window as any).__wvClick).catch(() => null);
            const clickT = event ? round((event.t + offsets.offset - start) / 1000) : down;
            log('click', { ...pos, box, t: Math.abs(clickT - down) < 0.15 ? clickT : down });
            await wait(60);
            await page.mouse.up();
            if (action === 'type') {
              if (opportunity) await assertOpportunity(page, opportunity);
              if (s.clear) await loc.fill('');
              log('typing', { state: 'start' });
              await loc.pressSequentially(String(s.text ?? s.type), { delay: s.delay ?? 68 });
              log('typing', { state: 'end' });
              if (await loc.isVisible()) await inspect(loc, 'typed value');
              if (s.enter) await loc.press('Enter');
            }
          }
        } else if (action === 'scroll') {
          const dy = finite(s.y ?? s.scroll ?? 480, -30000, 30000);
          // Sample controlled scrolling more densely on high-resolution sources.
          // Never change the timing of a click, a drag, a response, or an explicit realtime scene.
          const playbackRate = tl.mode === 'native' && !opts['realtime-scroll'] && !s.realtime ? 2.25 : 1;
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
        } else if (action === 'scene') log('scene', { title: s.title ?? s.scene, subtitle: s.subtitle });
        else if (action === 'wait' || action === 'caption') {
          const ms = finite(s.ms ?? s.wait ?? 0, 0, 120000);
          if (action === 'wait' && !s.realtime) await pause(step, ms);
          else await wait(ms);
        }
        else throw Error('Unsupported action ' + action);
        if (opportunity && before) {
          const observed = await verifyOutcome(page, before, opportunity, opportunity.kind === 'link' ? 5500 : 3000);
          await confirmProduct(page, board.privacy);
          if(opportunity.kind==='search' && !await exactInput(page,opportunity)) throw Error('Search input changed in the recording.');
          if (s.expectedProof !== observed.proof && opportunity.kind !== 'search')
            throw Error('The recorded interaction did not reproduce the expected result.');
          s.confirmed = { proof: observed.proof, result: observed.label };
          const next = board.steps[i + 1];
          if (next?.action === 'wait') next.caption = outcomeCaption(board.lang, opportunity, observed.label);
          const tight = observed.box.w < vp.width * 0.44 && observed.box.h < vp.height * 0.4;
          log('result', { box: observed.box, confidence: 'high', subject: 'result',
            // A viewport-wide search box may need no zoom while typing.
            // Direct the camera independently once the actual match is visible.
            ...(opportunity.kind === 'search' && tight && !opts.aspect?.includes('9:16') ? { zoom: 1.45 } : {}),
            ...(opportunity.kind === 'search' ? { kind: 'filter' } : {}) });
          await anchor();
          await wait(720);
        } else if (!directed && !['scene', 'caption', 'wait'].includes(action)) {
          const text = s.resultText || s.searchText;
          const exact = text && !s.result ? textResults(page, text, true, automated) : undefined;
          let match: Ev['match'] = s.result ? 'selector' : s.resultText ? 'exact' : 'fragment';
          let candidates = s.result
            ? page.locator(s.result).filter({ visible: true })
            : s.resultText ? exact : s.searchText ? textResults(page, text, false, automated) : undefined;
          if (candidates)
            await candidates.first().waitFor({ state: 'visible', timeout: s.timeoutMs ?? 5000 });
          let appeared = time();
          // Only shorten a default wait once the requested result has appeared.
          // Keep waiting for an unknown popup and always honor an explicit delay.
          if (pace && candidates && s.afterMs == null && !s.realtime)
            await pause(step, 380, 160);
          else if (!candidates && !prevPanel && s.context !== false && (s.afterMs ?? 380) > 0) {
            const delay = s.afterMs ?? 380;
            const [seen] = await Promise.all([
              visiblePanel(page, Math.min(1500, delay)).then(first => first && time())
                .catch(() => undefined), // Navigation may replace the document.
              wait(delay),
            ]);
            appeared = seen ?? time();
          } else await wait(s.afterMs ?? 380);
          // Measure the final box separately, after any entrance animation.
          const panel = await visiblePanel(page);
          const focus = tl.events.find((f) => f.step === i && f.type === 'focus');
          if (focus && s.context) focus.context = await stable(target(s.context));
          else if (focus && s.context === false) focus.context = undefined;
          if (candidates) {
            if (match === 'fragment' && exact && await exact.count()) {
              candidates = exact;
              match = 'exact';
            }
            if (automated && await candidates.count() !== 1)
              throw Error('Ambiguous result. Provide a unique visible label or an explicit result selector.');
            const locator = candidates.first();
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
            await inspect(locator, 'result');
            // Pair the result only with a query that is still visible. The
            // original focus box can be stale after a submit or a layout shift.
            let field: Box | undefined;
            if (s.searchText && selection && action === 'type') {
              const input = target(selection);
              if (await input.isVisible()) {
                const same = await input.evaluate((el, query) =>
                  ('value' in el ? el.value : el.textContent) === query, s.searchText);
                const bounds = same && await input.boundingBox();
                if (bounds) field = rect(bounds);
              }
            }
            log('result', { t: appeared, box: b, fontSize, match, confidence: 'high', subject: 'result',
              ...(s.searchText ? { kind: 'filter', field } : {}) });
            if (s.readMs != null || s.realtime) await wait(s.readMs ?? (s.searchText ? 450 : 1250));
            else await pause(step, s.searchText ? 450 : 1250);
          } else if (panel && !prevPanel && s.context !== false) {
            await anchor();
            log('result', { t: appeared, box: panel, confidence: 'high', subject: 'panel' });
            if (s.realtime) await wait(400);
            else await pause(step, 400);
          }
          prevPanel = panel;
        }
        if (s.zoomOut || (directed && i === board.steps.length - 1)) log('zoomout');
        const size = await page.evaluate(() => [innerWidth, innerHeight, devicePixelRatio]);
        if (size[0] !== vp.width || size[1] !== vp.height || size[2] !== dpr)
          throw Error('Viewport changed, calibration invalid');
        await hooks?.afterStep?.(i, s, proof);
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
      const locale = resolveLocale(opts.locale, opts.task);
      const safeTitle = copy[locale].title;
      if (opts.title) opts.title = publicCopy(opts.title, board.privacy, safeTitle);
      if (opts.tagline) opts.tagline = publicCopy(opts.tagline, board.privacy, '');
      const initial = {
        action: 'caption',
        text: publicCopy(opts.hook || (detectLocale(opts.task) === locale ? opts.task : safeTitle),
          board.privacy, safeTitle),
      };
      await run(initial);
      await run({ action: 'wait', ms: 1400 });
      const planned = await planFromTask({
        url: board.url,
        viewport: vp,
        task: opts.task,
        title: opts.title,
        locale: opts.locale,
        privacy: board.privacy,
        live: page,
        onStep: run,
        serve: board.serve?.command,
        cwd: board.serve?.cwd,
      } as any);
      board = { ...board, ...planned };
      board.steps[0] = initial;
      await run(board.steps.at(-1));
    } else for (const s of board.steps) await run(s);
    if (board.endHoldMs != null || !pace) await wait(board.endHoldMs ?? 1100);
    else await pause(tl.steps.at(-1)!, 1100);
    await hooks?.finish?.();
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
      title: publicCopy(board.title || title, board.privacy, copy[resolveLocale(undefined, '', board.lang)].title),
      tagline: board.tagline || '',
      outro: board.outro,
      i18n: tour && opts.production ? tourCopy(board) : board.i18n,
      lang: board.lang,
      ...(tour ? { urlTour: true } : {}),
      ...(directed ? { directed: true } : {}),
    };
    if (tl.mode === 'native') {
      const ids = await extractNative(dir);
      if (ids.length !== tl.frames.length) throw Error('Native frame manifest mismatch');
      tl.frames.forEach((f, i) => {
        f.file = ids[i] + '.png';
      });
    }
    await seal(dir, tl, stagePaths(tl,spatial));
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
    await display?.close();
    stopServer(server);
  }
}
