import type { Options, Timeline } from './common.ts';
import type { Plan } from './plan.ts';
import { shortcutLabel } from './director-camera.ts';
import { finite } from './math.ts';

export type Changes = { captureId: string; steps: Options[] };
export function changeSteps(doc: Options, patch: Changes, captureId: string) {
  if (!captureId || patch.captureId !== captureId || !Array.isArray(patch.steps))
    throw Error('Edits belong to another recording');
  const result = structuredClone(doc);
  for (const change of patch.steps) {
    const step = result.steps.find((s: Options) => s.id === change.id);
    if (!step || !change.id) throw Error('Missing edit target');
    for (const [k, v] of Object.entries(change)) {
      if (k === 'id') continue;
      if (k === 'caption' && typeof v === 'string' && v.length <= 500) step.caption = v;
      else if (k === 'lock' && typeof v === 'boolean') step.lock = v;
      else if (k === 'holdMs' && typeof v === 'number') step.holdMs = finite(v, 0, 60000);
      else if (k === 'zoom' && (v === false || v === 'auto' || typeof v === 'number'))
        step.zoom = typeof v === 'number' ? finite(v, 1, 6) : v;
      else throw Error('Invalid edit field ' + k);
    }
  }
  return result;
}
export type EditorModel = { tl: Timeline; doc: Options; opts: Options };
// Include no original URLs, selectors, server commands, private media or input values.
// Keep only samples that can already be seen plus the last frame for each hold.
export function localModel(
  tl: Timeline,
  doc: Options,
  opts: Options,
  p: Plan,
): EditorModel | undefined {
  if (tl.mode === 'legacy' || !doc.steps?.length || !doc.source?.captureId) return;
  const pick = (o: Options, keys: string[]) =>
    Object.fromEntries(keys.filter((k) => k in o).map((k) => [k, o[k]]));
  const frames = new Set(p.frames.map((f) => f.id));
  for (const segment of p.stats.segments) {
    const last = tl.frames.findLast((f) => f.t < segment.end);
    if (last) frames.add(last.idx);
  }
  const safe: Timeline = {
    ...tl,
    privacy: { enabled: tl.privacy.enabled, samples: [] },
    meta: pick(tl.meta, ['title', 'tagline', 'outro', 'lang', 'directed', 'multicam',
      'multicamMotion', 'multicamFps']),
    calibration: pick(tl.calibration, ['anchorWidth', 'anchorHeight']),
    steps: tl.steps.map(({ i, id, action, t, end, ok }) => ({ i, id, action, t, end, ok })),
    frames: tl.frames.filter((f) => frames.has(f.idx)).map((f, idx) => ({ ...f, idx })),
    events: tl.events.map((e) => {
      if (e.type === 'key' && (tl.steps[e.step]?.action !== 'press' || !shortcutLabel(e.text)))
        return { type: 'key', t: e.t, step: e.step };
      return e.subject && !['panel', 'result', 'drag', 'scroll'].includes(e.subject)
        ? { ...e, subject: 'target-' + e.step }
        : e;
    }),
  };
  const d = {
    cards: doc.cards,
    camera: doc.camera,
    steps: doc.steps.map((s: Options) =>
      pick(s, [
        'id',
        'step',
        'caption',
        'holdMs',
        'zoom',
        'zoomOut',
        'lock',
        'region',
        'actionRegion',
        'resultRegion',
        'title',
        'subtitle',
      ]),
    ),
  };
  const o = pick(opts, [
    'fps',
    'aspect',
    'quality',
    'no-cards',
    'no-trim',
    'beat-sync',
    'bpm',
    'allow-upscale',
    'title',
    'tagline',
  ]);
  return { tl: safe, doc: d, opts: o };
}
