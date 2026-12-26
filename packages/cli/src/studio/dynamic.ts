// The host agent reads the app. This compiler accepts only finite, source-bound
// trees and a connected path. It never imports or evaluates project code.
import { type Options } from '../common.ts';
import type { Platform } from '../mobile/plan.ts';
import type { Snapshot } from './snapshot.ts';
import type { Site } from './evidence.ts';
import type { Rect, Layer, Guide } from './scene.ts';
import { object, list, literal } from './direction.ts';
import { Page, sequence, type Step } from './pages.ts';
import { bitmap } from './bitmap.ts';
import { caption, plain } from './validate.ts';

type Node = { box: Rect; src: Site; start: number; end: number; disabled: boolean };
type Frame = { page: Page; nodes: Map<string, Node> };
function name(k: unknown): string {
  if (typeof k !== 'string' || !/^[A-Za-z][\w-]{0,60}$/.test(k) || ['constructor', 'prototype'].includes(k))
    throw Error('Invalid identifier');
  return k;
}
function pair(raw: unknown, n: number) {
  if (!Array.isArray(raw) || raw.length !== n || raw.some((x) => !Number.isFinite(x) || Math.abs(x) > 2000))
    throw Error('Invalid component geometry');
  return raw as number[];
}
function uniqueLine(file: string, line: unknown, token: string, s: Snapshot, platform: Platform) {
  if (
    typeof file !== 'string' ||
    !Number.isInteger(line) ||
    typeof token !== 'string' ||
    !token.trim() ||
    token.length > 256
  )
    throw Error('Expected [file, line, exact source fragment]');
  const a = { file, line: line as number };
  const text = s.at(a, platform);
  if (!text.includes(token) || /^\s*(?:\*|#\s|<!--|\/\/|\/\*)/.test(text))
    throw Error('Wrong source anchor at ' + file + ':' + line);
  return { at: a, text };
}
function changedProof(before: Page, after: Page, node: Node) {
  const appearance = ({ ink, alpha = 1, radius = 0, ...content }: Layer) => JSON.stringify({
    ...content,
    ink: typeof ink === 'string' ? ink.toLowerCase() : ink,
    alpha,
    radius,
  });
  const visible = after.layers.slice(node.start, node.end);
  const previous = new Set(before.layers.map(appearance));
  if (!visible.some((l) => !previous.has(appearance(l))))
    throw Error('Feedback did not change. Mark a changed node.');
}
function exposed(frame: Frame, node: Node, tap = false) {
  if (node.disabled) throw Error('The selected control is hidden or disabled');
  const [x, y, w, h] = node.box;
  for (const l of frame.page.layers.slice(node.end)) {
    if (l.text || l.symbol || l.graphic || l.path || l.raster || (l.alpha ?? 1) < 0.95) continue;
    const [a, b, c, d] = l.box;
    const radius = Math.min(l.radius ?? 0, c / 2, d / 2);
    const dx = Math.max(Math.abs(x + w / 2 - (a + c / 2)) - c / 2 + radius, 0);
    const dy = Math.max(Math.abs(y + h / 2 - (b + d / 2)) - d / 2 + radius, 0);
    const blocked = tap && Math.hypot(dx, dy) <= radius;
    if (blocked || (a <= x && b <= y && a + c >= x + w && b + d >= y + h))
      throw Error('Selected node covered by a later layer');
  }
}

export function dynamic(input: unknown, s: Snapshot, platform: Platform, recipeHash: string) {
  const d = object(input, [
    'version',
    'platform',
    'digest',
    'brand',
    'accent',
    'start',
    'files',
    'anchors',
    'parts',
    'pages',
    'steps',
    'assumptions',
  ]);
  if (d.version !== 2 || platform !== d.platform || s.digest !== d.digest)
    throw Error('Mismatched source digest or platform. Inspect again.');
  plain(d.brand, 36);
  const files = object(d.files ?? {}),
    parts = object(d.parts ?? {}),
    anchors = object(d.anchors);
  const assumptions: string[] = d.assumptions === undefined ? [] : list(d.assumptions, 20);
  for (const a of assumptions) plain(a, 160);
  const refs = new Map<string, ReturnType<typeof uniqueLine>>();
  if (Object.keys(anchors).length > 256) throw Error('Too many anchors');
  for (const [key, val] of Object.entries(anchors)) {
    const [alias, line, needle] = list(val, 3);
    if (typeof alias !== 'string') throw Error('Missing source file');
    refs.set(
      name(key),
      uniqueLine(Object.hasOwn(files, alias) ? files[alias] : alias, line, needle, s, platform),
    );
  }
  const used = new Set<Site>(),
    assets = new Set<string>();
  const resolve = (key: unknown) => {
    const ref = refs.get(name(key));
    if (!ref) throw Error('Unknown anchor ' + key);
    used.add(ref.at);
    return ref;
  };
  const states = new Map<string, Frame>();
  let size = 0,
    samples = 0,
    count = 0;
  const expand = (frame: Frame, layers: unknown, dx = 0, dy = 0, depth = 0) => {
    if (depth > 10) throw Error('Cyclic or too deeply nested component');
    for (const raw of list(layers, 128)) {
      if (++count > 1800 || frame.page.layers.length >= 128) throw Error('Too many component layers');
      if (raw?.use !== undefined || raw?.children !== undefined) {
        const g = object(raw, ['use', 'children', 'offset', 'flow', 'gap']);
        const [x, y] = pair(g.offset ?? [0, 0], 2);
        if (g.use !== undefined && g.children !== undefined) throw Error('Choose a component or children');
        if (g.use !== undefined && !Object.hasOwn(parts, name(g.use))) throw Error('Unknown component');
        const values = g.use !== undefined ? parts[g.use] : g.children;
        const first = frame.page.layers.length;
        if (!g.flow) {
          expand(frame, values, x + dx, y + dy, depth + 1);
          if (g.use) frame.page.identify('part/' + g.use, first);
          continue;
        }
        if (!['row', 'column'].includes(g.flow) || !Number.isFinite(g.gap ?? 0)) throw Error('Bad stack');
        let pos = 0;
        for (const item of list(values, 128)) {
          const row = g.flow === 'row';
          const start = frame.page.layers.length;
          expand(frame, [item], x + dx + (row ? pos : 0), y + dy + (row ? 0 : pos), depth + 1);
          pos =
            Math.max(
              ...frame.page.layers
                .slice(start)
                .map(({ box: b, text }) => (row ? b[0] + b[2] - x - dx : b[1] + (text ? 0 : b[3]) - dy - y)),
            ) + (g.gap ?? 0);
        }
        if (g.use) frame.page.identify('part/' + g.use, first);
        continue;
      }
      const v = object(raw, [
        'id',
        'src',
        'box',
        'ink',
        'fill',
        'radius',
        'alpha',
        'text',
        'sample',
        'size',
        'weight',
        'center',
        'graphic',
        'symbol',
        'image',
        'path',
        'stroke',
        'disabled',
      ]);
      const [x, y, w, h] = pair(v.box, 4);
      const box: Rect = [dx + x, dy + y, w, h];
      if (w <= 0 || h <= 0 || box[0] < 0 || box[1] < 0 || box[0] + w > 390.001 || box[1] + h > 844.001)
        throw Error('Component outside screen ' + JSON.stringify(box));
      const source = v.src !== undefined ? resolve(v.src) : undefined;
      const start = frame.page.layers.length;
      const ink = v.ink ?? '#192135';
      const styles = {
        ...(v.alpha !== undefined ? { alpha: v.alpha } : {}),
        ...(v.radius !== undefined ? { radius: v.radius } : {}),
      };
      if (v.disabled !== undefined && typeof v.disabled !== 'boolean') throw Error('Bad disabled flag');
      if (v.fill !== undefined) frame.page.add({ box, ink: v.fill, ...styles });
      const keys = ['text', 'sample', 'graphic', 'symbol', 'image', 'path'].filter((k) => v[k] !== undefined);
      if (keys.length > 1 || (!keys.length && v.fill === undefined))
        throw Error('Use one type of content or fill');
      const k = keys[0];
      if (v.stroke !== undefined && k !== 'path') throw Error('Stroke requires a path');
      if (k === 'text' || k === 'sample') {
        const text = v[k];
        caption(text, 160);
        if (k === 'text') {
          if (!source) throw Error('Text requires a source anchor');
          const row = source.text
            .replaceAll('&amp;', '&')
            .replaceAll('&quot;', '"')
            .replaceAll("\\'", "'")
            .replaceAll('&apos;', "'");
          if (
            !literal(row, text) &&
            !row.includes(JSON.stringify(text)) &&
            !row.includes("'" + text + "'") &&
            !row.includes('>' + text + '<')
          )
            throw Error('Unverified UI text at ' + v.src);
        } else {
          if (v.id !== undefined) throw Error('Sample labels cannot be action or feedback nodes');
          samples++;
        }
        const font = v.size ?? 16;
        if (!Number.isFinite(font) || font > h) throw Error('Text does not fit the component height');
        const pad = v.center ? 0 : Math.min(14, w * 0.08);
        frame.page.add({
          box: [box[0] + pad, box[1] + h / 2 + font * 0.35, w - 2 * pad, font],
          text,
          ink,
          size: font,
          center: v.center ?? false,
          weight: v.weight ?? 500,
          ...(v.alpha !== undefined ? { alpha: v.alpha } : {}),
        });
      } else if (k === 'image') {
        if (!s.images.includes(v.image)) throw Error('Unknown snapshot PNG');
        const raster = bitmap(s, v.image);
        size += raster.rgba.length;
        if (size > 4 * 1024 * 1024) throw Error('Image budget exceeded');
        assets.add(v.image);
        frame.page.add({ box, ink, raster, ...styles });
      } else if (k) {
        frame.page.add({
          box,
          ink,
          [k]: v[k],
          ...styles,
          ...(v.stroke !== undefined ? { stroke: v.stroke } : {}),
        } as Layer);
      }
      if (frame.page.layers.length > 128) throw Error('Too many component layers');
      if (v.id !== undefined) {
        const key = name(v.id);
        if (!source || frame.nodes.has(key)) throw Error('Need a unique source-backed node ' + key);
        const disabled = v.disabled === true || (v.alpha ?? 1) < 0.5;
        frame.nodes.set(key, { box, src: source.at, start, end: frame.page.layers.length, disabled });
        if (!disabled) frame.page.target(key, box);
        frame.page.identify('node/' + key, start);
      }
    }
  };
  if (Object.keys(object(d.pages)).length > 7) throw Error('Too many states');
  for (const [key, value] of Object.entries(d.pages)) {
    const frame = { page: new Page(), nodes: new Map<string, Node>() };
    expand(frame, value);
    states.set(name(key), frame);
  }
  let from = name(d.start);
  const visited = new Set([from]),
    steps: Step[] = [],
    route: Options[] = [];
  const changed: Site[] = [];
  for (const raw of list(d.steps, 6)) {
    const v = object(raw, ['action', 'to', 'feedback', 'via', 'title', 'result', 'guide', 'durationMs']);
    const to = name(v.to),
      prev = states.get(from),
      next = states.get(to);
    const a = prev?.nodes.get(name(v.action)),
      b = next?.nodes.get(name(v.feedback));
    if (!a || !b || !prev || !next) throw Error('Missing action or result node in ' + from + ' → ' + to);
    exposed(prev, a, true);
    exposed(next, b);
    changedProof(prev.page, next.page, b);
    const via = (Array.isArray(v.via) ? list(v.via, 8) : [v.via]).map((k) => resolve(k).at);
    for (const link of [a.src, ...via, b.src]) if (s.isAdded(link)) changed.push(link);
    const guide = object(v.guide, ['motion', 'hint', 'intro', 'lead', 'note', 'ending', 'summary']) as Guide;
    if (v.durationMs !== undefined && (!Number.isInteger(v.durationMs) || v.durationMs < 100 || v.durationMs > 1600))
      throw Error('Expected transition duration in 100…1600 ms');
    steps.push({
      durationMs: v.durationMs,
      from: prev.page,
      to: next.page,
      tap: v.action,
      feedback: b.box,
      title: v.title,
      result: v.result,
      guide,
    });
    route.push({
      from,
      to,
      action: v.action,
      control: a.src,
      via,
      feedback: v.feedback,
      outcome: b.src,
      box: b.box,
    });
    visited.add(to);
    from = to;
  }
  if (states.size !== visited.size) throw Error('Unreachable state');
  if (!changed.length) throw Error('No control, handler or outcome in selected changes');
  const scenes = sequence(platform, d.brand, d.accent, steps);
  if (JSON.stringify(scenes).length > 18 * 1024 * 1024) throw Error('Replay data too large');
  return {
    scenes,
    evidence: {
      method: 'agent-graph',
      recipeHash,
      route,
      sites: [...used],
      assets: [...assets],
      samples,
      assumptions,
      warnings: [
        'Host agent interpreted the layout and control flow. Offline simulation.',
        ...(samples ? ['Contains synthetic example copy.'] : []),
      ],
    },
  };
}
