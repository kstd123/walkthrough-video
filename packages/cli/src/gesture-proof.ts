import { PNG } from 'pngjs';
import type { Page } from 'playwright-core';
import { wait, type Box } from './common.ts';

export type Expectation = {
  kind: 'text' | 'visible' | 'style' | 'change' | 'clipboard';
  target?: string;
  region?: [number, number, number, number];
  text?: string;
  property?: string;
  value?: string;
};
export type GestureProof = {
  kind: Expectation['kind'];
  box: Box;
  changedPixels?: number;
  feedback?: boolean;
};

export function selector(target?: string) {
  if (!target?.trim() || target.includes('>>') || target.length > 800) throw Error('Expected a CSS selector');
  return 'css=' + target;
}

// Only the local test document holds copied content. Nothing is read from the
// OS clipboard, and no clipboard contents are stored in a plan or an event.
export async function installClipboard(page: Page) {
  await page.context().addInitScript(() => {
    let value = '', revision = 0;
    const writeText = async (s: string) => { value = String(s); revision++; };
    const memory = Object.freeze({
      writeText,
      readText: async () => value,
      async write(items: ClipboardItem[]) {
        const item = items.find(i => i.types.includes('text/plain'));
        if (!item) throw Error('The isolated clipboard accepts text only');
        await writeText(await (await item.getType('text/plain')).text());
      },
    });
    Object.defineProperty(navigator, 'clipboard', { value: memory });
    Object.defineProperty(window, '__wvCopyStatus', {
      value: (term: string) => ({ revision, matched: !!value.trim() && value.includes(term) }),
    });
    const original = Document.prototype.execCommand;
    Document.prototype.execCommand = function (name, ui, text) {
      if (/^(cut|paste)$/i.test(name)) return false;
      if (/^copy$/i.test(name)) {
        const el = document.activeElement;
        const selected = el instanceof HTMLTextAreaElement || el instanceof HTMLInputElement
          ? el.value.slice(el.selectionStart || 0, el.selectionEnd || 0) : window.getSelection()?.toString();
        if (!selected) return false;
        void writeText(selected);
        return true;
      }
      return original.call(this, name, ui, text);
    };
  });
}

function copyStatus(page: Page, term = '') {
  return page.evaluate((s) => (window as any).__wvCopyStatus(s), term) as
    Promise<{revision: number; matched: boolean}>;
}

function same(a: Box, b: Box) {
  return Math.max(Math.abs(a.x - b.x), Math.abs(a.y - b.y),
    Math.abs(a.w - b.w), Math.abs(a.h - b.h)) <= 1;
}

// Read only visible, unmasked glyphs, never the value of an editable field.
// A result must appear within the requested scope, not elsewhere on the page.
async function semantic(page: Page, ex: Expectation, masks: string[]) {
  return page.locator(selector(ex.target ?? 'body')).evaluateAll((roots, { kind, text, property, masks }) => {
    const privateOrHidden = '[hidden],[inert],[data-private],[data-sensitive],.private';
    const editable = 'input,textarea,select,[contenteditable]:not([contenteditable=false]),[role=textbox],[role=searchbox]';
    const eligible = (el: Element) => !el.closest(privateOrHidden) && !masks.some(s => el.closest(s)) &&
      el.checkVisibility({ opacityProperty: true, visibilityProperty: true });
    function visible(el: Element, r: DOMRect) {
      const x = Math.max(0, r.left), y = Math.max(0, r.top);
      const w = Math.min(innerWidth, r.right) - x, h = Math.min(innerHeight, r.bottom) - y;
      if (w <= 1 || h <= 1 || !el.contains(document.elementFromPoint(x + w / 2, y + h / 2))) return;
      if (kind === 'text' && (w < r.width - 1 || h < r.height - 1)) return;
      return { x, y, w, h };
    }
    const entries: {box: Box; value?: string}[] = [];
    for (const root of roots) {
      if (!eligible(root)) continue;
      if (kind !== 'text') {
        const box = visible(root, root.getBoundingClientRect());
        if (box) entries.push({ box, value: property && getComputedStyle(root).getPropertyValue(property).trim() });
        continue;
      }
      const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
      const range = document.createRange();
      let node: Node | null;
      while ((node = walker.nextNode())) {
        const el = node.parentElement;
        const start = node.nodeValue?.indexOf(text!) ?? -1;
        if (start < 0 || !el || !eligible(el) || el.closest(editable + ',script,style,template,output')) continue;
        range.setStart(node, start);
        range.setEnd(node, start + text!.length);
        const box = visible(el, range.getBoundingClientRect());
        if (box) entries.push({ box });
      }
    }
    return entries;
  }, { ...ex, masks });
}

type Pixels = { width: number; height: number; data: Uint8Array };

// Require a persistent change to the same pixels in two independent samples.
// Ignore edit fields (including the caret), private areas, buttons and timers.
export function pixelChange(
  area: Box, before: Pixels, previous: Pixels, next: Pixels, exclude: Box[],
): GestureProof | undefined {
  const { width, height } = before;
  if ([previous, next].some(p => p.width !== width || p.height !== height)) throw Error('Unstable result bounds');
  const skip = new Uint8Array(width * height);
  for (const b of exclude) {
    const x = Math.max(0, Math.floor(b.x - area.x) - 3), right = Math.min(width, Math.ceil(b.x + b.w - area.x) + 3);
    if (x >= right) continue;
    const bottom = Math.min(height, Math.ceil(b.y + b.h - area.y) + 3);
    for (let y = Math.max(0, Math.floor(b.y - area.y) - 3); y < bottom; y++)
      skip.fill(1, y * width + x, y * width + right);
  }
  let x = width, y = height, right = 0, bottom = 0, changedPixels = 0;
  for (let i = 0; i < skip.length; i++) {
    if (skip[i]) continue;
    const j = 4 * i;
    const distance = (src: Uint8Array) => Math.max(Math.abs(src[j] - next.data[j]),
      Math.abs(src[j + 1] - next.data[j + 1]), Math.abs(src[j + 2] - next.data[j + 2]));
    if (distance(before.data) < 22 || distance(previous.data) > 8) continue;
    const px = i % width, py = Math.floor(i / width);
    x = Math.min(x, px); y = Math.min(y, py);
    right = Math.max(right, px + 1); bottom = Math.max(bottom, py + 1);
    changedPixels++;
  }
  if (changedPixels < Math.max(12, width * height * 0.0002)) return;
  return { kind: 'change', changedPixels, box: { x: x + area.x, y: y + area.y, w: right - x, h: bottom - y } };
}

async function pixels(page: Page, area: Box, masks: string[]) {
  const skip = await page.evaluate((masks) => {
    const omit = 'input,textarea,select,[contenteditable]:not([contenteditable=false]),[role=textbox],' +
      '[role=searchbox],button,[role=button],time,[role=timer],[data-private],[data-sensitive],.private';
    return [...document.querySelectorAll([omit, ...masks].join(','))].flatMap(el => {
      const { x, y, width: w, height: h } = el.getBoundingClientRect();
      return w && h && x + w > 0 && y + h > 0 && x < innerWidth && y < innerHeight ? [{x,y,w,h}] : [];
    });
  }, masks);
  // A clipped screenshot mutates Chromium's capture surface for a frame.
  // Read the unchanged full viewport, then sample CSS pixel centres privately.
  const view = page.viewportSize();
  if (!view || area.x < 0 || area.y < 0 || area.x + area.w > view.width || area.y + area.h > view.height)
    throw Error('Comparison area outside the viewport');
  const raw = PNG.sync.read(await page.screenshot({ type: 'png', timeout: 3000 }));
  const data = {width: area.w, height: area.h, data: new Uint8Array(area.w * area.h * 4)};
  const sx = raw.width / view.width, sy = raw.height / view.height;
  for (let y = 0; y < area.h; y++) {
    const row = Math.floor((y + area.y + 0.5) * sy) * raw.width;
    for (let x = 0; x < area.w; x++) {
      const at = (row + Math.floor((x + area.x + 0.5) * sx)) * 4;
      const to = (y * area.w + x) * 4;
      for (let c = 0; c < 4; c++) data.data[to + c] = raw.data[at + c];
    }
  }
  return { data, skip };
}

async function bounds(page: Page, ex: Expectation, masks: string[]) {
  const [x, y, w, h] = ex.region ?? [0, 0, 1, 1];
  if (![x,y,w,h].every(Number.isFinite) || x < 0 || y < 0 || w <= 0 || h <= 0 ||
      x + w > 1.000001 || y + h > 1.000001) throw Error('Invalid normalized region');
  const observed = ex.target ? await semantic(page, ex, masks) :
    [{box: await page.evaluate(() => ({ x: 0, y: 0, w: innerWidth, h: innerHeight }))}];
  if (observed.length !== 1) throw Error('Expected one visible comparison target');
  const { box: b } = observed[0];
  const clip = { x: Math.ceil(b.x + x * b.w), y: Math.ceil(b.y + y * b.h),
    w: Math.floor(b.w * w), h: Math.floor(b.h * h) };
  if (clip.w < 2 || clip.h < 2 || clip.w * clip.h > 9e6) throw Error('Invalid comparison area');
  return clip;
}

export async function prepareProof(page: Page, ex: Expectation, masks: string[] = []) {
  const kind = ex.kind;
  const screen = kind === 'change' ? await bounds(page, ex, masks) : undefined;
  const base = screen ? await pixels(page, screen, masks) : undefined;
  const copy = kind === 'clipboard' ? await copyStatus(page) : undefined;
  const initial = screen || copy ? [] : await semantic(page, ex, masks);
  if (kind === 'style') {
    if (!ex.target || !ex.property || initial.length !== 1 || !initial[0].value)
      throw Error('Expected one visible style target and a computed property');
  } else if (kind === 'text' || kind === 'visible') {
    if (kind === 'text' ? !ex.text?.trim() : !ex.target) throw Error('Incomplete result assertion');
    if (initial.length) throw Error('Expected a new visible result. Already present before interaction');
  } else if (!screen && !copy) throw Error('Unsupported result assertion');
  return async (actionBox: Box, timeout = 3500): Promise<GestureProof> => {
    const deadline = Date.now() + timeout;
    let previous: typeof initial[number] | undefined;
    let lastPixels: typeof base;
    do {
      if (copy) {
        const next = await copyStatus(page, ex.text);
        if (next.revision > copy.revision && next.matched) return { kind, box: actionBox };
      } else if (screen && base) {
        const next = await pixels(page, screen, masks);
        if (lastPixels) {
          const proof = pixelChange(screen, base.data, lastPixels.data, next.data,
            [...base.skip, ...lastPixels.skip, ...next.skip]);
          if (proof) return proof;
        }
        lastPixels = next;
      } else {
        const found = await semantic(page, ex, masks);
        const next = found.length === 1 ? found[0] : undefined;
        if (next && previous && same(next.box, previous.box) && next.value === previous.value &&
          (kind !== 'style' || (next.value && next.value !== initial[0].value &&
            (ex.value == null || ex.value === next.value)))) return { kind, box: next.box };
        previous = next;
      }
      await wait(65);
    } while (!page.isClosed() && Date.now() < deadline);
    throw Error('No stable new ' + kind + ' result in the requested scope');
  };
}
