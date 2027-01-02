import type { Page, Locator, ElementHandle, CDPSession } from 'playwright-core';
import { controlSignals, unsafeAction } from './safety.mjs';
import { wait, clamp, round, type Ev, type Box, type Options, type Point } from './common.ts';
import { prepareProof, selector, type GestureProof } from './gesture-proof.ts';

export { installClipboard, type GestureProof } from './gesture-proof.ts';

export function normalizedPoint(box: Box, point: unknown = [0.5, 0.5]): Point {
  if (!Array.isArray(point) || point.length !== 2 || !point.every(n => Number.isFinite(n) && n >= 0 && n <= 1))
    throw Error('Expected two normalized coordinates');
  const inside = (n: number, size: number) => Math.min(size - 0.5, Math.max(0.5, n * size));
  return { x: round(box.x + inside(point[0], box.w)), y: round(box.y + inside(point[1], box.h)) };
}

type Size = {width: number; height: number};

// Minimum jerk progress along a quadratic Bézier. Clamp the control point,
// not each moving sample, so the path stays smooth along the viewport edge.
export function cursorArc(from: Point, to: Point, size: Size, progress: number, dragging = false) {
  const t = clamp(progress, 0, 1), u = t ** 3 * (10 - 15 * t + 6 * t ** 2);
  const dx = to.x - from.x, dy = to.y - from.y;
  const bend = Math.min(dragging ? 0.06 : 0.15, 125 / Math.max(1, Math.hypot(dx, dy)));
  const axis = (a: number, b: number, offset: number, limit: number) => {
    const control = clamp((a + b) / 2 + offset * bend, 0.5, limit - 0.5);
    return round(a * (1-u) ** 2 + 2 * u * (1-u) * control + b * u ** 2);
  };
  return { x: axis(from.x, to.x, -dy, size.width), y: axis(from.y, to.y, dx, size.height) };
}

export function gestureKey(key: unknown): string {
  if (typeof key !== 'string' ||
    !/^(?:(?:Shift\+)?(?:[a-zA-Z0-9]|Tab)|Enter|Escape|Space|Home|End|Arrow(?:Up|Down|Left|Right)|(?:Control|Meta)\+a)$/.test(key))
    throw Error('Unsupported shortcut for a directed recording');
  return key;
}

function localBox(b: Box, p: Point, precise: boolean): Box {
  if (!precise) return b;
  const x = Math.max(b.x, p.x - 36), y = Math.max(b.y, p.y - 26);
  return {x, y, w: Math.min(b.x + b.w, p.x + 36) - x, h: Math.min(b.y + b.h, p.y + 26) - y};
}

async function stable(loc: Locator, scroll: boolean): Promise<Box> {
  await loc.waitFor({ state: 'visible', timeout: 4000 });
  if (scroll) await loc.scrollIntoViewIfNeeded({timeout: 2500});
  let last: Box | undefined;
  const until = Date.now() + 2000;
  while (Date.now() < until) {
    const r = await loc.boundingBox({timeout: 500});
    if (r && r.width >= 1 && r.height >= 1) {
      const box = {x: r.x, y: r.y, w: r.width, h: r.height};
      if (last && Math.max(Math.abs(last.x - box.x), Math.abs(last.y - box.y),
        Math.abs(last.w - box.w), Math.abs(last.h - box.h)) < 1) return box;
      last = box;
    }
    await wait(52);
  }
  throw Error('Control moved during preparation');
}

async function checkElement(handle: ElementHandle, submit = false) {
  try {
    const info = await handle.evaluate(el => {
      if (!(el instanceof Element) || !el.isConnected || el.closest('[disabled],[aria-disabled=true],[inert],' +
        '[data-private],[data-sensitive],.private,input[type=password],input[type=file],input[type=email],' +
        'input[type=tel],[autocomplete=one-time-code],[autocomplete=current-password],[autocomplete=new-password]'))
        throw Error('Control unavailable or sensitive');
      return {
        global: el === document.body || el === document.documentElement,
        editing: !!el.closest('textarea,input,[contenteditable]:not([contenteditable=false]),[role=textbox]'),
      };
    });
    if (!info.global && unsafeAction(await handle.evaluate(controlSignals))) throw Error('Unsafe action skipped');
    if (submit) {
      const implicit = await handle.evaluateHandle(el => (el as Element).closest('form')?.querySelector(
        'button:not([type]),button[type=submit],input[type=submit],input[type=image]') ?? null);
      try {
        if (implicit.asElement() && unsafeAction(await implicit.evaluate(controlSignals)))
          throw Error('Unsafe form action skipped');
      } finally { await implicit.dispose(); }
    }
    return info;
  } finally { await handle.dispose(); }
}

async function checkHit(loc: Locator, point: Point, bounds: Box, inspectDrag = false) {
  const hit = await loc.evaluateHandle((el, { point, bounds }) => {
    const target = document.elementFromPoint(point.x, point.y);
    const r = el.getBoundingClientRect();
    if (!target || !el.contains(target) || !el.checkVisibility({ opacityProperty: true, visibilityProperty: true }) ||
      Math.max(Math.abs(r.left - bounds.x), Math.abs(r.top - bounds.y),
        Math.abs(r.width - bounds.w), Math.abs(r.height - bounds.h)) > 1.5)
      throw Error('Pointer missed target, or target obscured or moved');
    return target;
  }, {point, bounds}, {timeout: 1500});
  const nativeDrag = inspectDrag && await hit.evaluate(node => {
    for (let e: Element|null=node; e; e=e.parentElement) {
      if ((e instanceof HTMLElement && e.draggable) || e.hasAttribute('draggable') && e.getAttribute('draggable')!=='false') return true;
    }
    return false;
  });
  await checkElement(hit);
  return nativeDrag;
}

// Playwright probes every frame for HTML dragstart on every pressed move.
// For pointer-driven gestures send Chromium the same trusted mouse input
// directly. Limit outstanding events and never replay a missed deadline.
export async function liveMoves(duration:number, send:(progress:number)=>Promise<void>) {
  const start=performance.now(), pending = new Set<Promise<void>>();
  let failure:Error|undefined;
  try {
    for (;;) {
      if (pending.size>=4) await Promise.race(pending);
      if (failure) throw failure;
      const elapsed=performance.now()-start;
      if (elapsed>=duration) break;
      const ack=send(elapsed/duration).catch(e=>{failure??=e instanceof Error ? e : Error(String(e));}).finally(()=>pending.delete(ack));
      pending.add(ack);
      const next = Math.min(duration, (Math.floor(elapsed*120/1000)+1)*1000/120);
      await wait(Math.max(1,Math.ceil(start+next-performance.now())));
    }
  } finally { await Promise.all(pending); }
  if (failure) throw failure;
}

type GestureSettings = {
  viewport?: Size;
  now?: () => number;
  inputScale?: number;
  samplePath?: (step:number,index:number,count:number)=>Promise<number>;
  emit?: (event: Ev) => void;
  masks?: string[];
};

// Both observation and the final isolated take use precisely the same executor.
// Its only state is the pointer position of this page. It never replays an action.
export function createGestures(page: Page, settings: GestureSettings = {}) {
  const vp = settings.viewport ?? page.viewportSize();
  if (!vp) throw Error('Directed recording needs a fixed viewport');
  const size = vp, scale = settings.inputScale ?? 1;
  const now = settings.now ?? (() => performance.now() / 1000);
  let pos = { x: vp.width * 0.63, y: vp.height * 0.75 };
  const target = (name: string, nth?: number) => {
    const loc = page.locator(selector(name)).filter({ visible: true });
    if (nth == null) return loc;
    if (!Number.isSafeInteger(nth) || nth < 0) throw Error('Invalid visible element index');
    return loc.nth(nth);
  };
  const active = () => page.evaluateHandle(() => document.activeElement ?? document.body);
  return async (step: Options, index = 0): Promise<GestureProof | undefined> => {
    const { action, expect } = step;
    const log = (type: string, detail: Partial<Ev> = {}) =>
      settings.emit?.({ type, step: index, t: now(), ...detail });
    const move = async (to: Point, dragging = false, stream?: CDPSession) => {
      if (to.x < 0 || to.y < 0 || to.x >= size.width || to.y >= size.height)
        throw Error('Target outside viewport');
      const from = pos, distance = Math.hypot(to.x - from.x, to.y - from.y);
      const ms = dragging ? clamp(320 + distance * 0.62, 350, 860) : clamp(174 + distance * 0.37, 190, 600);
      const t = performance.now();
      log('cursor', pos);
      if (dragging && step.spatial === true && settings.samplePath) {
        const count = Math.ceil(ms * 60 / 1000);
        for (let i = 0; i <= count; i++) {
          if (performance.now()-t > 30000) throw Error('Spatial drag timed out');
          pos = cursorArc(from, to, size, i/count, true);
          if (i) await page.mouse.move(pos.x * scale, pos.y * scale);
          const observed = await settings.samplePath(index,i,count);
          log('cursor', { ...pos,t:observed });
        }
        return;
      }
      if (stream) {
        await liveMoves(ms, async u=>{
          pos=cursorArc(from,to,size,u,true);
          log('cursor',{...pos,kind:'live'});
          await stream.send('Input.dispatchMouseEvent', { type:'mouseMoved',
            button:'left', buttons:1, force:0.5, x:pos.x*scale, y:pos.y*scale });
        });
        // Keep the Playwright mouse at the exact release point.
        pos=to;
        await page.mouse.move(pos.x*scale,pos.y*scale);
        log('cursor',{...pos,kind:'live'});
        return;
      }
      while (true) {
        const u = Math.min(1, (performance.now() - t) / ms);
        pos = cursorArc(from, to, size, u, dragging);
        await page.mouse.move(pos.x * scale, pos.y * scale);
        log('cursor', pos);
        if (u === 1) break;
        await wait(6);
      }
    };
    const press = async (raw: unknown) => {
      const key = gestureKey(raw);
      const { editing } = await checkElement(await active(), key === 'Enter');
      log('key', { text: editing && /^(Shift\+)?[a-zA-Z0-9]$/.test(key) ? undefined : key });
      await page.keyboard.press(key);
    };
    let copyLabel: string | undefined;
    const visibleLabel = () => page.evaluate(({x,y}) => {
      const hit = document.elementFromPoint(x,y);
      const el = hit?.closest('button,[role=button]') ?? hit;
      return el instanceof HTMLElement && el.checkVisibility({opacityProperty:true,visibilityProperty:true})
        ? el.innerText.trim().slice(0,160) : '';
    }, pos);
    let actionBox: Box = { x: pos.x - 1, y: pos.y - 1, w: 2, h: 2 };
    let proof: Awaited<ReturnType<typeof prepareProof>> | undefined;
    const prepare = async () => {
      if (expect) proof = await prepareProof(page, expect, settings.masks);
    };
    if (action === 'press' || (action === 'type' && step.target == null)) {
      await prepare();
      if (action === 'press') await press(step.key);
    } else {
      if (!['click', 'type', 'hover', 'drag', 'doubleClick'].includes(action))
        throw Error('Unsupported directed action');
      const loc = target(step.target, step.nth);
      const bounds = await stable(loc, true), start = normalizedPoint(bounds, step.point);
      actionBox = localBox(bounds, start, !!step.point);
      let dest: {loc: Locator; point: Point; bounds: Box} | undefined, context: Box | undefined;
      if (action === 'drag') {
        const end = step.to ? target(step.to, step.toNth) : loc;
        const b = end === loc ? bounds : await stable(end, false);
        const point = normalizedPoint(b, step.toPoint);
        if (Math.hypot(point.x - start.x, point.y - start.y) < 5) throw Error('Empty drag');
        await checkHit(end, point, b);
        dest = {loc: end, point, bounds: b};
        const x = Math.min(start.x, point.x), y = Math.min(start.y, point.y);
        context = { x: x - 10, y: y - 10, w: Math.abs(start.x - point.x) + 20, h: Math.abs(start.y - point.y) + 20 };
      }
      const fontSize = await loc.evaluate(el => parseFloat(getComputedStyle(el).fontSize));
      log('focus', { box: actionBox, context, fontSize, subject: dest ? 'drag' : 'target' });
      if (action === 'hover') await prepare();
      await move(start);
      await wait(55);
      if (action !== 'hover') await prepare();
      if (expect?.kind === 'clipboard') copyLabel = await visibleLabel();
      const nativeDrag = await checkHit(loc, pos, bounds, !!dest && !step.spatial);
      if (action === 'hover') log('hover', {box: actionBox, ...pos});
      else {
        if (dest) await checkHit(dest.loc, dest.point, dest.bounds);
        log('click', { ...pos, box: actionBox });
        const stream = dest && !nativeDrag && !step.spatial
          ? await page.context().newCDPSession(page) : undefined;
        try {
          if (dest) log('drag', {state: 'start', ...pos});
          await page.mouse.down();
          try {
            await wait(44);
            if (dest) {
              await move(dest.point, true, stream);
              await wait(48);
            }
          } finally { await page.mouse.up(); }
        } finally { await stream?.detach().catch(()=>{}); }
        if (dest) log('drag', {state: 'end', ...pos});
        if (action === 'doubleClick') {
          await wait(42);
          await checkHit(loc, pos, bounds);
          log('click', { ...pos, box: actionBox });
          await page.mouse.down({clickCount: 2});
          try { await wait(40); } finally { await page.mouse.up({clickCount: 2}); }
        }
      }
    }
    if (action === 'type') {
      if (typeof step.text !== 'string' || !step.text || /[\x00-\x1f\x7f]/.test(step.text))
        throw Error('Expected one line of demo text');
      if (!(await checkElement(await active())).editing) throw Error('Expected an editable field in focus');
      if (step.clear) await page.locator(':focus').fill('', {timeout: 1500});
      if (step.target == null) {
        const visible = await page.evaluate(() => {
          const el = document.activeElement;
          if (!el?.checkVisibility({opacityProperty: true, visibilityProperty: true})) return;
          const {x, y, width: w, height: h} = el.getBoundingClientRect();
          if (w > 4 && h > 4 && x >= 0 && y >= 0 && x + w <= innerWidth && y + h <= innerHeight)
            return {box: {x, y, w, h}, subject: 'target', fontSize: parseFloat(getComputedStyle(el).fontSize)};
        });
        if (visible) log('focus', visible);
      }
      log('typing', {state: 'start'});
      // Anchor completion to dispatch of the last character. A live peer
      // can observe it earlier than the artificial inter-key delay expires.
      const chars = Array.from(step.text as string);
      const last = chars.pop()!;
      if (chars.length) await page.keyboard.type(chars.join(''), {delay: 48});
      log('typing', {state: 'end'});
      await page.keyboard.type(last);
      if (step.enter) await press('Enter');
    }
    const result = proof && await proof(actionBox);
    if (result?.kind === 'clipboard' && copyLabel != null) {
      // Copy success and a visible acknowledgement are separate claims.
      // Keep only a boolean. Collect the cue while the confirmation is visible.
      for (let i=0; i<5; i++) {
        const next = await visibleLabel();
        await wait(65);
        if (next && next !== copyLabel && await visibleLabel() === next) {
          result.feedback = true;
          break;
        }
      }
    }
    if (result && (result.kind !== 'clipboard' || result.feedback)) {
      const { box, kind } = result;
      log('result', { kind, box, subject: 'result', confidence: 'high',
        ...(box.w * box.h > size.width * size.height * 2 / 3 ? {zoom: false} : {}) });
    }
    const reading = step.caption ? clamp(Array.from(step.caption).length * 55 + 280, 570, 1350) : 0;
    await wait(Math.max(reading, result ? 390 : action === 'press' ? 155 : 210));
    return result;
  };
}
