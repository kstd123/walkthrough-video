import type { Layer, Rect, Scene } from './scene.ts';
import type { UI } from './evidence.ts';
import type { Platform } from '../mobile/plan.ts';

export const groupKinds = [
  'choices',
  'links',
  'slider',
  'copy',
  'button',
  'tabs',
  'sheet',
  'switch',
  'rows',
] as const;
export type Group = { kind: (typeof groupKinds)[number]; items: UI[]; selected?: number; heading?: UI };
export type Screen = { header?: UI; groups: Group[]; redacted?: boolean };
type Style = {
  platform: Platform;
  brand: string;
  accent: string;
  title: string;
  result: string;
  durationMs?: number;
};
const W = 390,
  H = 844,
  ink = '#161820',
  secondary = '#525662',
  white = '#ffffff',
  rule = '#eef0f3';
const supportedIcons = [
  'circle.hexagongrid.fill',
  'sun.max.fill',
  'folder.fill',
  'leaf.fill',
  'paperplane.fill',
  'camera.fill',
  'arrow',
  'chevron',
  'check',
  'home',
  'map',
  'play',
  'bell',
  'person',
  'moon',
  'sun',
  'system',
  'help',
  'info',
  'text',
  'restore',
  'refresh',
  'trash',
  'globe',
  'pin',
];
const same = (a: UI, b: UI) => a.file === b.file && a.line === b.line && a.text === b.text;
const shade = (v?: string) => (v && /^#[0-9a-f]{6}$/i.test(v) ? v : undefined);
function screen(s: Screen, target: UI, style: Style) {
  const { platform, accent } = style;
  const ios = platform === 'ios';
  const layers: Layer[] = [];
  let hit: Rect | undefined;
  const mark = (item: UI, r: Rect) => {
    if (same(item, target)) {
      if (hit) throw Error('Ambiguous visible target');
      hit = r;
    }
  };
  function rect(x: number, y: number, w: number, h: number, ink: string, radius = 0) {
    layers.push({ box: [x, y, w, h], ink, radius });
  }
  function icon(symbol: string | undefined, x: number, y: number, size: number, ink: string) {
    if (!symbol || !supportedIcons.includes(symbol)) return false;
    layers.push({ box: [x, y, size, size], symbol, ink });
    return true;
  }
  function label(
    item: UI,
    x: number,
    y: number,
    w: number,
    size: number,
    weight = 500,
    color = ink,
    center = false,
  ) {
    // Keep a hard width budget so captions cannot run into the adjacent control.
    if (item.text.length > 110) throw Error('Choose a shorter visible label');
    layers.push({ text: item.text, box: [x, y, w, size], size, weight, ink: color, center });
  }
  let y = ios ? 76 : 54;
  const left = ios ? 24 : 16;
  if (s.header) {
    rect(0, y - 12, W, 54, white);
    icon('arrow', 14, y + 7, 24, ink);
    label(s.header, ios ? 46 : 53, y + 25, ios ? W - 92 : W - 68, 18, 700, ink, ios);
    mark(s.header, [48, y, W - 96, 38]);
    y += 42;
  }
  const tabHeight = s.groups.some((g) => g.kind === 'tabs') ? 74 : 0;
  const bottom = H - tabHeight - 24;
  if (s.redacted) {
    // No personal feed text/images, fabricated headlines or network assets.
    const muted = '#e6e9ef';
    for (let i = 0; y + 116 < bottom; i++) {
      y += 10;
      rect(10, y, W - 20, 108, white, 10);
      rect(24, y + 17, 68, 10, muted, 5);
      rect(24, y + 38, 212, 13, '#dce0e8', 5);
      rect(24, y + 59, 176 - (i % 3) * 25, 13, '#dce0e8', 5);
      rect(24, y + 84, 94, 8, muted, 4);
      rect(W - 106, y + 14, 82, 80, muted, 8);
      y += 108;
    }
  }
  for (const g of s.groups) {
    if (!g.items.length) throw Error('Empty screen group');
    const n = g.items.length;
    if (g.kind === 'tabs') {
      const w = W / n;
      if (n > 6) throw Error('Too many tabs');
      rect(0, bottom, W, tabHeight, white);
      rect(0, bottom, W, 1, rule);
      for (const [i, u] of g.items.entries()) {
        const color = i === g.selected ? accent : '#a2a5b0';
        const has = icon(u.icon, i * w + w / 2 - 12, bottom + 12, 24, color);
        label(u, i * w + 2, bottom + (has ? 51 : 40), w - 4, has ? 10 : 14, 600, color, true);
        mark(u, [i * w, bottom + 5, w, 52]);
      }
      continue;
    }
    if (g.kind === 'sheet') {
      const top = bottom - 62 * n - 24;
      if (top < 100) throw Error('Sheet too tall');
      rect(0, 46, W, H - 64, '#151724');
      layers[layers.length - 1].alpha = 0.22;
      rect(0, top, W, bottom - top + 6, white, 24);
      for (const [i, u] of g.items.entries()) {
        const row = top + 22 + 62 * i;
        label(u, 24, row + 26, W - 48, i === 0 ? 23 : 17, i === 0 ? 700 : 500);
        mark(u, [24, row, W - 48, 42]);
      }
      y = bottom;
      continue;
    }
    if (g.kind === 'copy') {
      for (const u of g.items) {
        const heading = u.kind === 'title',
          size = Math.min(36, Math.max(12, u.fontSize ?? (heading ? 31 : 17)));
        const color = shade(u.color) ?? (heading ? ink : secondary);
        const pad = icon(u.icon, left, y, size + 3, color) ? size + 10 : 0;
        const step = size + (heading ? 24 : 19);
        label(u, left + pad, y + size, W - left * 2 - pad, size, u.bold || heading ? 700 : 450, color);
        mark(u, [left, y, W - left * 2, step - 5]);
        y += step;
      }
      continue;
    }
    if (g.kind === 'button') {
      for (const u of g.items) {
        const bg = shade(u.background) ?? accent;
        const size = Math.min(22, Math.max(14, u.fontSize ?? 17));
        const w = ios
          ? Math.min(W - 2 * left, Math.max(124, Math.round(u.text.length * size * 0.59 + 40)))
          : W - left * 2;
        rect(left, y, w, 48, bg, ios ? 12 : 24);
        label(u, left + 12, y + 30, w - 24, size, 650, shade(u.color) ?? white, true);
        mark(u, [left + 8, y + 7, w - 16, 29]);
        y += 64;
      }
      continue;
    }
    if (g.kind === 'rows') {
      rect(left, y, W - left * 2, 1, rule);
      y += 4;
      for (const u of g.items) {
        if (u.kind === 'row') {
          label(u, left, y + 31, W - 2 * left - 90, 17, 620);
          mark(u, [left, y, W - 2 * left, 50]);
          y += 58;
        } else if (u.text.length <= 9) {
          label(u, W - left - 75, y - 27, 75, 15, 450, secondary, true);
        } else {
          label(u, left, y - 5, W - 2 * left, 15, 450, secondary);
          y += 12;
        }
      }
      continue;
    }
    const inset = ios ? 16 : 8,
      gap = ios ? 18 : 16,
      rowH = 54;
    y += gap;
    const x = inset + 16;
    const h = g.kind === 'slider' ? 128 : n * rowH;
    rect(inset, y, W - 2 * inset, h, white, ios ? 14 : 8);
    if (g.kind === 'slider') {
      if (n < 2 || n > 6 || g.selected == null) throw Error('A slider needs steps and selection');
      if (g.heading) {
        const offset = icon(g.heading.icon, x, y + 11, 30, ink) ? 42 : 0;
        label(g.heading, x + offset, y + 33, W - x * 2 - offset, 17, 680);
      }
      const edge = x + 30,
        run = W - 2 * edge;
      rect(edge, y + 71, run, 1, '#737785');
      for (const [i, u] of g.items.entries()) {
        const cx = edge + (run * i) / (n - 1),
          on = g.selected === i;
        rect(cx - 7, y + 64, 14, 14, '#737785', 7);
        label(u, cx - 49, y + 106, 98, 16, on ? 680 : 500, on ? ink : '#737785', true);
        mark(u, [cx - 16, y + 55, 32, 32]);
      }
      rect(edge + (run * g.selected) / (n - 1) - 7, y + 64, 14, 14, accent, 7);
    } else
      for (const [i, u] of g.items.entries()) {
        const row = y + i * rowH,
          on = i === g.selected;
        const offset = icon(u.icon, x, row + 14, 26, ink) ? 39 : 0;
        if (i) rect(x, row, W - 2 * x, 1, rule);
        const choice = g.kind === 'choices';
        const right = W - x - 22;
        label(
          u,
          x + offset,
          row + 33,
          W - 2 * x - offset - 52,
          Math.max(12, Math.min(u.fontSize ?? 16, 19)),
          u.bold || choice ? 670 : 540,
          choice ? (on ? '#000000' : secondary) : ink,
        );
        if (choice) {
          rect(right, row + 16, 22, 22, on ? accent : '#c4c8d1', 11);
          rect(right + 1.6, row + 17.6, 18.8, 18.8, white, 10);
          if (on) icon('check', right + 2, row + 18, 18, accent);
        } else if (g.kind === 'switch') {
          rect(right - 20, row + 14, 42, 26, on ? accent : '#d1d4db', 13);
          rect(right + (on ? -2 : -18), row + 16, 22, 22, white, 11);
        } else icon('chevron', right, row + 16, 20, '#9a9fab');
        mark(u, [right - 6, row + 11, 34, 32]);
      }
    y += h;
  }
  if (y > bottom + 16) throw Error('Scene would overflow. Choose the relevant visible controls.');
  if (!hit) throw Error('Missing visible action or result in screen');
  return { layers, hit: hit as Rect };
}
export function compose(style: Style, from: Screen, into: Screen, action: UI, result: UI): Scene {
  const a = screen(from, action, style),
    b = screen(into, result, style);
  const layers: Layer[] = [];
  // Unchanged controls stay sharp. Only exiting/entering layers cross-fade.
  const used = new Set<number>();
  const keys = b.layers.map((l) => JSON.stringify(l));
  for (const old of a.layers) {
    const key = JSON.stringify(old);
    const i = keys.findIndex((k, i) => k === key && !used.has(i));
    if (i !== -1) {
      used.add(i);
      layers.push(old);
    } else if (old.radius === 7 && old.box[2] === 14 && old.ink === style.accent) {
      const j = b.layers.findIndex(
        (l, k) =>
          !used.has(k) &&
          l.radius === 7 &&
          l.box[2] === 14 &&
          l.ink === style.accent &&
          l.box[1] === old.box[1],
      );
      if (j < 0) layers.push({ ...old, to: { alpha: 0 } });
      else {
        used.add(j);
        layers.push({ ...old, to: { dx: b.layers[j].box[0] - old.box[0] } });
      }
    } else layers.push({ ...old, to: { alpha: 0 } });
  }
  for (const [i, l] of b.layers.entries())
    if (!used.has(i)) layers.push({ ...l, alpha: 0, to: { alpha: l.alpha ?? 1 } });
  if (!layers.some((l) => l.to)) throw Error('No visible state change for this interaction');
  return {
    version: 1,
    width: W,
    height: H,
    paper: from.header || into.header ? '#f6f7f8' : white,
    ...style,
    action: a.hit,
    feedback: b.hit,
    durationMs: style.durationMs ?? 340,
    layers,
  };
}
