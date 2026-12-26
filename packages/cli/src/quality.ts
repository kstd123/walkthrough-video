import { round, type Options, type Timeline } from './common.ts';
import { checkFraming } from './visual.ts';
import type { Plan } from './plan.ts';

export function quality(p: Plan, tl: Timeline) {
  const cuts = new Set(p.cuts);
  let pan = 0,
    zoom = 0,
    stops = 0,
    samples = 0,
    run = 0,
    longest = 0;
  const movements = new Map<number, typeof tl.events>();
  for (const e of tl.events)
    if (e.type === 'scroll-sample') {
      if (!movements.has(e.step)) movements.set(e.step, []);
      movements.get(e.step)!.push(e);
    }
  for (let i = 1; i < p.frames.length; i++) {
    const f = p.frames[i],
      a = p.frames[i - 1];
    if (f.card || a.card || cuts.has(i)) continue;
    zoom = Math.max(zoom, Math.abs(Math.log(a.camera.z / f.camera.z)) * p.fps);
    pan = Math.max(
      pan,
      (Math.hypot(a.camera.x - f.camera.x, a.camera.y - f.camera.y) * p.fps) / Math.hypot(p.vw, p.vh),
    );
    const points = movements.get(f.step);
    if (!points || f.step !== a.step) {
      run = 0;
      continue;
    }
    const prev = points.findLast((e) => e.t <= a.t),
      curr = points.findLast((e) => e.t <= f.t);
    if (!prev || !curr || (Math.abs(prev.y! - curr.y!) * tl.capture.height) / tl.viewport.height < 2) {
      run = 0;
      continue;
    }
    samples++;
    if (f.file === a.file) {
      stops++;
      longest = Math.max(longest, ++run);
    } else run = 0;
  }
  const framing = checkFraming(p);
  const warnings = [...p.warnings, ...framing.warnings];
  if (samples && (stops / samples >= 0.05 || longest >= 3))
    warnings.push('Scroll cadence needs review');
  if (pan > 0.86 || zoom > 1.01) warnings.push('Camera velocity outside preferred limits');
  if (tl.mode === 'legacy' || !tl.privacy.enabled) warnings.push('Check privacy before sharing');
  return {
    status: warnings.length ? 'review' : 'checked',
    warnings,
    framing: framing.items,
    maxPan: round(pan),
    maxLogZoom: round(zoom),
    cuts: p.cuts,
    scroll: { samples, repeatedSource: stops, longest },
    ...p.stats,
  };
}

// Only quality checks can require review. Keep the original WebM notice in
// qa.warnings for CLI and MCP clients after validating the actual delivery.
export function deliveryQuality<T extends { status: string; warnings: string[] }>(
  checks: T,
  product: Options,
  opts: Options,
) {
  const status = checks.warnings.length ? 'review' : checks.status;
  const auto = (value?: string) => !value || value.toLowerCase() === 'auto';
  if (product.format !== 'webm' || !auto(opts.codec) || !auto(opts.format))
    return { ...checks, status };
  const notice = 'H.264/AAC unavailable. A WebM file was produced with the original audio settings.';
  const reason = product.transcode?.reason;
  return { ...checks, status, warnings: [...checks.warnings, reason ? notice + ' ' + reason : notice] };
}
