import type { Scene, Rect, Layer, Guide } from './scene.ts';
import type { Platform } from '../mobile/plan.ts';

const white = '#ffffff';
export class Page {
  layers: Layer[] = [];
  targets = new Map<string, Rect>();
  identities = new Map<number, string>();
  identify(key: string, start: number) {
    for (let i = start; i < this.layers.length; i++)
      if (!this.identities.has(i)) this.identities.set(i, key + '/' + (i - start));
  }
  add(l: Layer) {
    this.layers.push(l);
  }
  target(name: string, box: Rect) {
    if (this.targets.has(name)) throw Error('Duplicate interaction in frame');
    this.targets.set(name, box);
  }
}
export type Step = {
  from: Page;
  to: Page;
  tap: string;
  feedback?: Rect;
  title: string;
  result: string;
  guide: Guide;
  durationMs?: number;
};
// A reused component can move only if its identity is unambiguous on both
// pages. Identical anonymous layers can stay in place, never travel by guess.
function repeated(...pages: Page[]) {
  const ambiguous = new Set<string>();
  for (const page of pages) {
    const seen = new Set<string>();
    for (const id of page.identities.values()) {
      if (seen.has(id)) ambiguous.add(id);
      seen.add(id);
    }
  }
  return ambiguous;
}

function identities(page: Page, ambiguous: Set<string>) {
  const counts = new Map<string, number>();
  const ids = page.layers.map((layer, index) => {
    const id = page.identities.get(index);
    const { box, ink, alpha, ...content } = layer;
    // Repeated parts can remain perfectly still at the same coordinates.
    // A different size or title cannot make a repeated identity unique.
    const key = id && !ambiguous.has(id)
      ? JSON.stringify([id, box.slice(2), content])
      : JSON.stringify(layer);
    counts.set(key, (counts.get(key) ?? 0) + 1);
    return key;
  });
  return ids.map(id => counts.get(id) === 1 ? id : undefined);
}

// Align paint order at both ends. A longest common subsequence retains the
// shared parts and crossfades insertions/removals or incompatible z-order.
// Page size is bounded at 128 layers by the graph compiler.
export function reflow(from: Page, to: Page) {
  const ambiguous = repeated(from, to);
  const a = identities(from, ambiguous), b = identities(to, ambiguous);
  const keep = Array.from({ length: a.length + 1 }, () => new Uint16Array(b.length + 1));
  for (let i = a.length - 1; i >= 0; i--)
    for (let j = b.length - 1; j >= 0; j--)
      keep[i][j] = a[i] && a[i] === b[j]
        ? keep[i + 1][j + 1] + 1
        : Math.max(keep[i + 1][j], keep[i][j + 1]);
  const layers: Layer[] = [];
  let i = 0, j = 0;
  while (i < a.length || j < b.length) {
    const left = from.layers[i], right = to.layers[j];
    if (left && right && a[i] && a[i] === b[j]) {
      const dx = right.box[0] - left.box[0], dy = right.box[1] - left.box[1];
      const changed = dx || dy || left.ink !== right.ink || left.alpha !== right.alpha;
      layers.push(changed ? { ...left, to: { dx, dy, ink: right.ink, alpha: right.alpha ?? 1 } } : left);
      i++;
      j++;
    } else if (!right || (left && keep[i + 1][j] >= keep[i][j + 1])) {
      layers.push({ ...left, to: { alpha: 0 } });
      i++;
    } else {
      layers.push({ ...right, alpha: 0, to: { alpha: right.alpha ?? 1 } });
      j++;
    }
  }
  return layers;
}

export function sequence(platform: Platform, brand: string, accent: string, steps: Step[]): Scene[] {
  return steps.map(({ from, to, tap, title, result, guide }, i) => {
    if (i && steps[i - 1].to !== from) throw Error('Disconnected screen sequence');
    const action = from.targets.get(tap);
    if (!action) throw Error('The requested control is missing or disabled');
    if (JSON.stringify(from.layers) === JSON.stringify(to.layers)) throw Error('No new visible state');
    const layers: Layer[] = guide.motion === 'reflow' ? reflow(from, to) : [
      ...from.layers.map(l => ({ ...l, phase: 'before' as const })),
      ...to.layers.map(l => ({ ...l, phase: 'after' as const })),
    ];
    return {
      version: 1,
      platform,
      brand,
      accent,
      title,
      result,
      guide,
      width: 390,
      height: 844,
      action,
      feedback: steps[i].feedback ?? action,
      ...(steps[i].feedback ? { verifyFeedback: true } : {}),
      paper: white,
      durationMs: steps[i].durationMs ?? (guide.motion === 'popup' ? 190 : guide.motion === 'crossfade' ? 245 : 365),
      layers,
    };
  });
}
