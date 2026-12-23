#!/usr/bin/env node
// record.mjs — start/attach a local app, drive it through a storyboard in a real
// Chromium via Playwright, capture a screencast and an event timeline
// (cursor path, clicks, typed text, target boxes, captions, scenes).
import { chromium } from 'playwright';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { startPrivacySampler } from './privacy.mjs';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const now = () => Date.now();

export function loadStoryboard(file) {
  const txt = fs.readFileSync(file, 'utf8');
  if (/\.json$/i.test(file)) return JSON.parse(txt);
  throw new Error('Storyboards must be .json (keeps the skill dependency-free). Got: ' + file);
}

async function urlUp(url) {
  try { const r = await fetch(url, { redirect: 'manual' }); return r.status < 500; } catch { return false; }
}

export async function ensureServer(sb, baseDir, log = console.error) {
  const url = sb.url;
  if (!url) throw new Error('storyboard.url is required');
  if (await urlUp(url)) { log('[server] attaching to ' + url); return null; }
  if (!sb.serve || !sb.serve.command) throw new Error(url + ' is not reachable and storyboard.serve.command is not set');
  log('[server] starting: ' + sb.serve.command);
  const child = spawn(sb.serve.command, { shell: true, cwd: path.resolve(baseDir, sb.serve.cwd || '.'), stdio: ['ignore', 'pipe', 'pipe'], detached: true });
  child.stdout.on('data', () => {}); child.stderr.on('data', () => {});
  const deadline = now() + (sb.serve.timeoutMs || 60000);
  while (now() < deadline) {
    if (await urlUp(url)) { log('[server] ready at ' + url); return child; }
    await sleep(300);
  }
  try { process.kill(-child.pid); } catch {}
  throw new Error('server did not become ready: ' + url);
}

export function stopServer(child) {
  if (!child) return;
  try { process.kill(-child.pid, 'SIGTERM'); } catch {}
}

const easeInOut = (t) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);

export async function record(sb, { outDir, baseDir = process.cwd(), log = console.error }) {
  fs.mkdirSync(outDir, { recursive: true });
  const vp = sb.viewport || { width: 1440, height: 900 };
  const dsf = sb.deviceScaleFactor || 2;
  const server = await ensureServer(sb, baseDir, log);
  const browser = await chromium.launch({ args: ['--hide-scrollbars'] });
  const timeline = { viewport: vp, deviceScaleFactor: dsf, videoStart: null, events: [], steps: [], meta: { title: sb.title, tagline: sb.tagline, outro: sb.outro || null, lang: sb.lang || null, i18n: sb.i18n || null } };
  let page;
  try {
    // Headless screencast captures CSS pixels only, so emulate HiDPI by laying the
    // page out in a dsf-times larger viewport and scaling it up with CSS zoom.
    const ctx = await browser.newContext({ viewport: { width: vp.width * dsf, height: vp.height * dsf }, deviceScaleFactor: 1 });
    if (dsf !== 1) await ctx.addInitScript((z) => {
      const apply = () => { if (document.documentElement) document.documentElement.style.zoom = String(z); };
      apply();
      document.addEventListener('readystatechange', apply);
      document.addEventListener('DOMContentLoaded', apply);
    }, dsf);
    page = await ctx.newPage();
    const frames = [];
    await page.goto(new URL(sb.startPath || '/', sb.url).href, { waitUntil: 'load' });
    await page.waitForTimeout(sb.settleMs ?? 600);
    const rawPath = path.join(outDir, 'raw.webm');
    await page.screencast.start({ path: rawPath, onFrame: (f) => frames.push(f.timestamp), size: { width: vp.width * dsf, height: vp.height * dsf }, quality: 95, fps: sb.captureFps || 30 });
    // wait for the first frame so the origin is known
    const t0 = now();
    while (!frames.length && now() - t0 < 5000) await sleep(20);
    timeline.videoStart = frames.length ? frames[0] : now();
    timeline.capture = { width: vp.width * dsf, height: vp.height * dsf };
    const T = () => (now() - timeline.videoStart) / 1000;
    // P2 privacy auto-blur: sample sensitive-text boxes while recording (disable with storyboard.privacy = false)
    const privCfg = sb.privacy === false ? null : (sb.privacy && typeof sb.privacy === 'object' ? sb.privacy : {});
    const privacy = privCfg && privCfg.enabled !== false ? startPrivacySampler(page, timeline, T, { usernames: privCfg.usernames || [], selectors: privCfg.selectors || [] }, privCfg.intervalMs || 120) : null;

    let cur = { x: vp.width * dsf * 0.62, y: vp.height * dsf * 0.78 };
    timeline.events.push({ t: T(), type: 'cursor', x: cur.x, y: cur.y });
    await page.mouse.move(cur.x, cur.y);

    const push = (e) => timeline.events.push({ t: +T().toFixed(3), ...e });
    let stepIdx = -1;

    // --- P0 capture hooks: distinct hover events, scroll events, page activity ---
    // A hover is logged once the cursor has arrived on a target and rested there
    // (>= HOVER_MIN_MS), for hover steps and for the short rest before a click.
    const HOVER_MIN_MS = 150;
    const hoverLog = (kind, sel, box, dwellMs) => push({
      type: 'hover', kind, x: +cur.x.toFixed(1), y: +cur.y.toFixed(1), box: rbox(box),
      target: sel ?? null, step: stepIdx, dwellMs: Math.round(dwellMs),
    });
    // Network / loading activity, used by the smart trim (render time map).
    const activity = { requests: 0, pending: 0, lastNetwork: 0, lastMutation: 0, loads: [] };
    page.on('request', () => { activity.requests++; activity.pending++; activity.lastNetwork = now(); });
    const done = () => { activity.pending = Math.max(0, activity.pending - 1); activity.lastNetwork = now(); };
    page.on('requestfinished', done); page.on('requestfailed', done);
    page.on('load', () => activity.loads.push(+T().toFixed(3)));
    const installObserver = () => page.evaluate(() => {
      if (window.__wvActivity) return;
      window.__wvActivity = { lastMutation: Date.now(), mutations: 0 };
      new MutationObserver((list) => {
        // ignore pure attribute churn on <html> (e.g. the capture zoom style)
        if (list.every((m) => m.target === document.documentElement && m.type === 'attributes')) return;
        window.__wvActivity.lastMutation = Date.now();
        window.__wvActivity.mutations += list.length;
      }).observe(document, { subtree: true, childList: true, attributes: true, characterData: true });
    }).catch(() => {});
    page.on('domcontentloaded', () => { installObserver(); });
    await installObserver();
    const sampleActivity = async () => {
      const m = await page.evaluate(() => (window.__wvActivity ? Date.now() - window.__wvActivity.lastMutation : null)).catch(() => null);
      timeline.activity = timeline.activity || [];
      timeline.activity.push({
        t: +T().toFixed(3),
        pendingRequests: activity.pending,
        sinceNetworkMs: activity.lastNetwork ? now() - activity.lastNetwork : null,
        sinceMutationMs: m,
        readyState: await page.evaluate(() => document.readyState).catch(() => null),
      });
    };
    const actTimer = setInterval(() => { sampleActivity(); }, 250);
    // --- end P0 capture hooks ---

    async function moveTo(x, y, ms) {
      const from = { ...cur };
      const dist = Math.hypot(x - from.x, y - from.y);
      if (dist < 2) return;
      const dur = ms ?? Math.min(1100, Math.max(380, 260 + (dist / dsf) * 0.75));
      // gentle arc: control point offset perpendicular to the path
      const nx = -(y - from.y) / dist, ny = (x - from.x) / dist;
      const bend = Math.min(90 * dsf, dist * 0.12) * (Math.random() < 0.5 ? 1 : -1) * 0.6;
      const cx = (from.x + x) / 2 + nx * bend, cy = (from.y + y) / 2 + ny * bend;
      const start = now();
      while (true) {
        const p = Math.min(1, (now() - start) / dur);
        const e = easeInOut(p);
        const px = (1 - e) * (1 - e) * from.x + 2 * (1 - e) * e * cx + e * e * x;
        const py = (1 - e) * (1 - e) * from.y + 2 * (1 - e) * e * cy + e * e * y;
        await page.mouse.move(px, py);
        cur = { x: px, y: py };
        timeline.events.push({ t: +T().toFixed(3), type: 'cursor', x: +px.toFixed(1), y: +py.toFixed(1) });
        if (p >= 1) break;
        await sleep(12);
      }
    }

    async function locate(sel, step) {
      const loc = step.nth != null ? page.locator(sel).nth(step.nth) : page.locator(sel).first();
      await loc.waitFor({ state: 'visible', timeout: step.timeoutMs || 8000 });
      await loc.scrollIntoViewIfNeeded().catch(() => {});
      const box = await loc.boundingBox();
      if (!box) throw new Error('no bounding box for ' + sel);
      return { loc, box };
    }
    const center = (b) => ({ x: b.x + b.width / 2, y: b.y + b.height / 2 });
    const rbox = (b) => ({ x: +b.x.toFixed(1), y: +b.y.toFixed(1), w: +b.width.toFixed(1), h: +b.height.toFixed(1) });

    async function caption(text, step = {}) {
      if (text == null) return;
      push({ type: 'caption', text: String(text), style: step.captionStyle });
    }


    // Context detection: remember visible dialogs/menus so the camera can frame
    // both the trigger and what it opened.
    const DIALOG_SEL = 'dialog[open], [role="dialog"], [role="alertdialog"], [aria-modal="true"], [role="menu"], [role="listbox"]';
    async function visibleDialogs() {
      return await page.evaluate((sel) => {
        const out = [];
        for (const el of document.querySelectorAll(sel)) {
          const r = el.getBoundingClientRect();
          const cs = getComputedStyle(el);
          if (r.width < 40 || r.height < 30 || cs.visibility === 'hidden' || cs.display === 'none' || +cs.opacity === 0) continue;
          if (r.bottom < 0 || r.top > innerHeight) continue;
          out.push({ x: r.x, y: r.y, w: r.width, h: r.height });
        }
        // generic modal pattern: a (semi)transparent fixed backdrop covering most of the
        // viewport that contains a smaller visible panel.
        for (const el of document.querySelectorAll('body *')) {
          const cs = getComputedStyle(el);
          if (cs.position !== 'fixed' || cs.visibility === 'hidden' || cs.display === 'none' || +cs.opacity === 0) continue;
          const r = el.getBoundingClientRect();
          if (r.width < innerWidth * 0.8 || r.height < innerHeight * 0.8) continue;
          const kids = [...el.children].filter((k) => {
            const kr = k.getBoundingClientRect(); const ks = getComputedStyle(k);
            return kr.width > 80 && kr.height > 60 && ks.visibility !== 'hidden' && ks.display !== 'none' && +ks.opacity !== 0;
          });
          if (kids.length !== 1) continue;
          const kr = kids[0].getBoundingClientRect();
          if (kr.width * kr.height > innerWidth * innerHeight * 0.85) continue;
          out.push({ x: kr.x, y: kr.y, w: kr.width, h: kr.height });
        }
        return out;
      }, DIALOG_SEL).catch(() => []);
    }
    const area = (b) => b.w * b.h;
    const capW = vp.width * dsf, capH = vp.height * dsf;
    function pickDialog(list) {
      // ignore full-screen backdrops; prefer the largest remaining panel smaller than 90% of the screen
      const c = list.filter((b) => area(b) < capW * capH * 0.9).sort((a, b) => area(b) - area(a));
      return c[0] || null;
    }
    const rb = (b) => ({ x: +b.x.toFixed(1), y: +b.y.toFixed(1), w: +b.w.toFixed(1), h: +b.h.toFixed(1) });

    const steps = sb.steps || [];
    for (let i = 0; i < steps.length; i++) {
      const s = steps[i];
      const action = s.action || ['goto','click','type','hover','scroll','press','wait','caption','scene','clear'].find((k) => k in s);
      const tStart = T();
      stepIdx = i;
      const rec = { i, action, t: +tStart.toFixed(3) };
      const before = ['click', 'press', 'type'].includes(action) ? pickDialog(await visibleDialogs()) : null;
      try {
        if (s.caption && action !== 'caption') await caption(s.caption, s);
        switch (action) {
          case 'goto': {
            const target = s.url ?? s.goto;
            push({ type: 'cut' });
            await page.goto(new URL(target, sb.url).href, { waitUntil: 'load' });
            await page.waitForTimeout(300);
            break;
          }
          case 'click':
          case 'hover': {
            const sel = s.target ?? s[action];
            const { loc, box } = await locate(sel, s);
            const c = center(box);
            push({ type: 'focus', box: rbox(box), kind: action, zoom: s.zoom });
            await moveTo(c.x, c.y, s.moveMs);
            const dwell = s.hoverMs ?? 220;
            await sleep(dwell);
            if (action === 'hover' && dwell >= HOVER_MIN_MS) hoverLog('hover', sel, box, dwell);
            else if (action === 'click' && dwell >= HOVER_MIN_MS) hoverLog('pre-click', sel, box, dwell);
            if (action === 'click') {
              push({ type: 'click', x: +cur.x.toFixed(1), y: +cur.y.toFixed(1), box: rbox(box) });
              await page.mouse.down(); await sleep(70); await page.mouse.up();
            }
            await sleep(s.afterMs ?? 650);
            break;
          }
          case 'type': {
            const sel = s.target;
            const text = s.text ?? s.type;
            const { loc, box } = await locate(sel, s);
            const c = center(box);
            push({ type: 'focus', box: rbox(box), kind: 'type', zoom: s.zoom });
            await moveTo(c.x, c.y, s.moveMs);
            await sleep(150);
            hoverLog('pre-click', sel, box, 150);
            push({ type: 'click', x: +cur.x.toFixed(1), y: +cur.y.toFixed(1), box: rbox(box) });
            await page.mouse.down(); await sleep(60); await page.mouse.up();
            if (s.clear) { await loc.fill(''); }
            push({ type: 'typing', state: 'start' });
            await loc.pressSequentially(String(text), { delay: s.delay ?? 85 });
            push({ type: 'typing', state: 'end' });
            if (s.enter) { await page.keyboard.press('Enter'); push({ type: 'key', key: 'Enter' }); }
            await sleep(s.afterMs ?? 600);
            break;
          }
          case 'clear': {
            const { loc } = await locate(s.target, s);
            await loc.fill('');
            break;
          }
          case 'press': {
            const key = s.key ?? s.press;
            push({ type: 'key', key });
            await page.keyboard.press(key);
            await sleep(s.afterMs ?? 500);
            break;
          }
          case 'scroll': {
            const dy = s.y ?? s.scroll ?? 400;
            if (s.target) {
              const { box } = await locate(s.target, s);
              const c = center(box); await moveTo(c.x, c.y);
            }
            const n = Math.max(6, Math.round(Math.abs(dy) / 30));
            const scrollY0 = await page.evaluate(() => scrollY).catch(() => null);
            push({ type: 'scroll', state: 'start', dy, y: scrollY0, step: stepIdx });
            for (let k = 0; k < n; k++) { await page.mouse.wheel(0, dy / n); await sleep(22); }
            push({ type: 'scroll', state: 'end', dy, y: await page.evaluate(() => scrollY).catch(() => null), step: stepIdx });
            await sleep(s.afterMs ?? 600);
            break;
          }
          case 'wait': {
            await sleep(s.ms ?? s.wait ?? 800);
            break;
          }
          case 'caption': {
            await caption(s.text ?? s.caption, s);
            if (s.ms) await sleep(s.ms);
            break;
          }
          case 'scene': {
            push({ type: 'scene', title: s.title ?? s.scene, subtitle: s.subtitle || '' });
            await sleep(s.ms ?? 200);
            break;
          }
          default:
            throw new Error('unknown step action at index ' + i + ': ' + JSON.stringify(s));
        }
        if (['click', 'press', 'type'].includes(action) && s.context !== false) {
          await sleep(150);
          const after = pickDialog(await visibleDialogs());
          const focusEv = [...timeline.events].reverse().find((e) => e.type === 'focus' && e.t >= tStart - 0.01);
          if (s.context) {
            const cb = await page.locator(s.context).first().boundingBox().catch(() => null);
            if (cb && focusEv) focusEv.context = rbox(cb);
          } else if (after && focusEv && (!before || Math.abs(after.x - before.x) > 2 || Math.abs(after.w - before.w) > 2)) {
            focusEv.context = rb(after);
          } else if (after && focusEv && before) {
            // interacting inside an open dialog: frame the dialog
            focusEv.context = rb(after);
          }
        }
        if (s.zoomOut) push({ type: 'zoomout' });
        rec.ok = true;
      } catch (err) {
        rec.ok = false; rec.error = String(err.message || err).split('\n')[0];
        push({ type: 'error', step: i, message: rec.error });
        log('[step ' + i + '] FAILED ' + rec.error);
        if (sb.stopOnError) { timeline.steps.push(rec); break; }
      }
      rec.end = +T().toFixed(3);
      timeline.steps.push(rec);
    }
    await sleep(sb.endHoldMs ?? 1200);
    clearInterval(actTimer);
    timeline.loads = activity.loads;
    timeline.captureVersion = 2;
    timeline.duration = +T().toFixed(3);
    if (privacy) {
      await privacy.stop();
      const kinds = {};
      for (const smp of privacy.samples) for (const b of smp.boxes) kinds[b.kind] = (kinds[b.kind] || 0) + 1;
      timeline.privacy.summary = { samples: privacy.samples.length, detections: kinds };
      log('[privacy] ' + privacy.samples.length + ' samples, detections: ' + JSON.stringify(kinds));
    }
    push({ type: 'end' });
    await page.screencast.stop();
    timeline.frames = frames.length;
    fs.writeFileSync(path.join(outDir, 'timeline.json'), JSON.stringify(timeline, null, 2));
    await browser.close();
    const failed = timeline.steps.filter((s) => !s.ok).length;
    log('[record] ' + timeline.duration + 's captured, ' + frames.length + ' frames, ' + failed + ' failed steps');
    return { rawPath, timeline, failed };
  } finally {
    await browser.close().catch(() => {});
    stopServer(server);
  }
}
