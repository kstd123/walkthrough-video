import type { Scene, Rect, Layer, Guide } from './scene.ts';
import type { Platform } from '../mobile/plan.ts';

const white = '#ffffff';
export class Page {
  layers: Layer[] = [];
  targets = new Map<string, Rect>();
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
};
export function sequence(platform: Platform, brand: string, accent: string, steps: Step[]): Scene[] {
  return steps.map(({ from, to, tap, title, result, guide }, i) => {
    if (i && steps[i - 1].to !== from) throw Error('Disconnected screen sequence');
    const action = from.targets.get(tap);
    if (!action) throw Error('The requested control is missing or disabled');
    if (JSON.stringify(from.layers) === JSON.stringify(to.layers)) throw Error('No new visible state');
    const layers: Layer[] = [];
    for (const l of from.layers) layers.push({ ...l, phase: 'before' });
    for (const l of to.layers) layers.push({ ...l, phase: 'after' });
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
      durationMs: guide.motion === 'popup' ? 190 : guide.motion === 'crossfade' ? 245 : 365,
      layers,
    };
  });
}
