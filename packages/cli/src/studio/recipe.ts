import type { Platform } from '../mobile/plan.ts';
import type { Site } from './evidence.ts';
import { type Snapshot, readLocal } from './snapshot.ts';
import { object, list, site, literal } from './direction.ts';
import { bitmap } from './bitmap.ts';
import { Page, sequence, type Step } from './pages.ts';
import { dynamic } from './dynamic.ts';
import { plain, caption } from './validate.ts';
import { hash } from '../common.ts';

function id(name: unknown): string {
  if (typeof name !== 'string' || !/^[a-zA-Z]\w{0,39}$/.test(name))
    throw Error('Invalid tutorial identifier');
  return name;
}
// The host agent interprets navigation. Only declarative data and pinned source material cross this boundary.
export function recipe(file: string, s: Snapshot, platform: Platform) {
  const raw = readLocal(file);
  const parsed = JSON.parse(raw);
  if (parsed?.version === 2) return dynamic(parsed, s, platform, hash(raw));
  const r = object(parsed, [
    'version',
    'digest',
    'platform',
    'brand',
    'accent',
    'refs',
    'pages',
    'start',
    'steps',
  ]);
  if (r.version !== 1 || r.digest !== s.digest || r.platform !== platform)
    throw Error('Tutorial recipe platform or source digest mismatch');
  plain(r.brand, 36);
  const refs = new Map<string, { site: Site; text: string }>(),
    sites: Site[] = [],
    assets = new Set<string>();
  if (Object.keys(object(r.refs)).length > 128) throw Error('Too many references');
  for (const [key, val] of Object.entries(r.refs)) {
    const v = object(val, ['file', 'line', 'text']),
      a = { file: v.file, line: v.line };
    caption(v.text, 160);
    if (!literal(s.at(a, platform), v.text)) throw Error('Expected an exact visible label at ' + key);
    refs.set(id(key), { site: a, text: v.text });
  }
  const pages = new Map<string, { page: Page; labels: Set<string> }>();
  if (Object.keys(object(r.pages)).length > 7) throw Error('Too many pages');
  let budget = 0;
  for (const [key, layers] of Object.entries(r.pages)) {
    const page = new Page(),
      labels = new Set<string>();
    for (const item of list(layers, 128)) {
      const { ref, target, disabled, image, ...l } = object(item, [
        'ref',
        'target',
        'disabled',
        'image',
        'graphic',
        'box',
        'ink',
        'radius',
        'size',
        'weight',
        'center',
        'symbol',
        'alpha',
      ]);
      if (disabled !== undefined && typeof disabled !== 'boolean') throw Error('Expected a disabled flag');
      if (ref !== undefined) {
        const a = refs.get(id(ref));
        if (!a) throw Error('Unknown UI label');
        l.text = a.text;
        if (!disabled && (l.alpha ?? 1) >= 0.5) labels.add(ref);
        sites.push(a.site);
      }
      if (image !== undefined) {
        if (!s.images.includes(image)) throw Error('Unknown PNG');
        l.raster = bitmap(s, image);
        assets.add(image);
        budget += l.raster.rgba.length;
        if (budget > 4 * 1024 * 1024) throw Error('Use smaller illustrations');
      }
      if (target !== undefined && !disabled && (l.alpha ?? 1) >= 0.5) {
        if (!Array.isArray(l.box)) throw Error('Expected a target box');
        const [x, y, w, h] = l.box;
        page.target(id(target), [x, ref ? y - h : y, w, h]);
      }
      page.add(l as Parameters<Page['add']>[0]);
    }
    pages.set(id(key), { page, labels });
  }
  let prev = pages.get(id(r.start));
  const steps: Step[] = [],
    route: Site[] = [];
  const visited = new Set([r.start]);
  for (const raw of list(r.steps, 6)) {
    const v = object(raw, ['to', 'action', 'feedback', 'via', 'title', 'guide']);
    const next = pages.get(id(v.to)),
      via = site(v.via),
      line = s.at(via, platform).trim();
    if (!prev || !next || !line || /^(?:\/\/|\/\*|\*|<!--|#)/.test(line) || !/[A-Za-z_]\w+/.test(line))
      throw Error('Missing page or source handler');
    const k = id(v.feedback);
    if (!next.labels.has(k) || [...prev.labels].some((label) => refs.get(label)!.text === refs.get(k)?.text))
      throw Error('Expected newly visible source feedback');
    steps.push({
      from: prev.page,
      to: next.page,
      tap: id(v.action),
      title: v.title,
      result: refs.get(k)!.text,
      guide: object(v.guide) as Step['guide'],
    });
    prev = next;
    visited.add(v.to);
    route.push(via);
  }
  if (visited.size !== pages.size) throw Error('Unreachable page');
  if (![...sites, ...route].some((a) => s.isAdded(a))) throw Error('No evidence from selected changes');
  const scenes = sequence(platform, r.brand, r.accent, steps);
  if (JSON.stringify(scenes).length > 20 * 1024 * 1024) throw Error('Tutorial assets exceed replay budget');
  return {
    scenes,
    evidence: {
      method: 'agent-recipe',
      recipeHash: hash(raw),
      sites,
      route,
      assets: [...assets],
      warnings: ['Host-interpreted navigation and layout. No app execution.'],
    },
  };
}
