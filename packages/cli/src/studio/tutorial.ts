import { sourceIndex } from './index.ts';
import { copy, resolveLocale } from '../locale.ts';
import { hash, type Options } from '../common.ts';
import type { Platform } from '../mobile/plan.ts';
import type { Snapshot } from './snapshot.ts';
import { recipe } from './recipe.ts';
import { reconstruct } from './reconstruct.ts';
import { scenes } from './validate.ts';
import type { Scene } from './scene.ts';
export function tutorial(snap: Snapshot, platform: Platform, o: Options, task: string, inspect: boolean) {
  const baseline = {
    ...snap.evidence,
    digest: snap.digest,
    scope: snap.whole
      ? o.repo
        ? 'revision'
        : 'directory'
      : ('scope' in snap.evidence && snap.evidence.scope) || (o.repo ? 'diff' : 'file'),
    tutorial: true,
    taskHash: hash(task),
  };
  const compile = (list: Scene[], evidence: Options) => {
    const items = scenes(list);
    return {
      scenes: items,
      evidence: {
        ...baseline,
        ...evidence,
        warnings: [...new Set([...snap.warnings, ...(evidence.warnings ?? [])])],
        brand: items[0].brand,
        captions: items.map((s) => ({ title: s.title, guide: s.guide, action: s.action, result: s.result })),
      },
    };
  };

  // Inspection is advisory. A large or custom repository still has a usable
  // pinned digest and index even if static extraction finds no matching action.
  const hints = () => sourceIndex(snap, platform, task, o.terms, o.entry);
  if (o.recipe) {
    const r = recipe(o.recipe, snap, platform);
    return compile(r.scenes, r.evidence);
  }
  try {
    const text = task.replace(/录一个|录一条|操作教程|教程|如何|\btutorial\b|\bhow to\b/gi, ' ');
    const output = reconstruct(snap, platform, o, text.trim(), inspect);
    if (inspect)
      return {
        scenes: [],
        evidence: {
          ...baseline,
          ...output.evidence,
          ...hints(),
          needsDirection: !('candidates' in output.evidence && output.evidence.candidates.length),
          assets: snap.images.slice(0, 80),
        },
      };
    const lang = resolveLocale(o.locale, task);
    return compile(
      output.scenes.map((s, i) => ({
        ...s,
        guide: {
          motion: 'crossfade',
          hint: copy[lang].tap,
          ending: i === output.scenes.length - 1 ? (o.result ?? s.result) : undefined,
          summary: s.brand,
        },
      })),
      output.evidence,
    );
  } catch (err) {
    if (!inspect)
      throw Error(
        (err as Error).message +
          ' For custom layouts and multi-step flows, the host agent should run studio inspect tutorial, trace the production handlers, then supply --recipe FILE.',
        { cause: err },
      );
    return {
      scenes: [],
      evidence: {
        ...baseline,
        needsDirection: true,
        reason: (err as Error).message,
        ...hints(),
        assets: snap.images.slice(0, 80),
      },
    };
  }
}
