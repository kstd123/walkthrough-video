import { round, type Options, type Timeline } from './common.ts';
import { checkFraming, projectedBox, type Check } from './visual.ts';
import { dragBounds } from './director-camera.ts';
import { cameraSamples } from './motion.ts';
import { masksAt } from './source.ts';
import type { Plan } from './plan.ts';

// Measure source holds while the pointer actually travels. A smooth camera
// overlay can otherwise conceal a frozen underlying drag.
export function dragCadence(frames: Plan['frames'], first: number, last: number, fps: number) {
  let maxHold = 0, stalled = false;
  for (let i=first; i<=last;) {
    let j = i;
    while (j < last && frames[j+1].file === frames[i].file) j++;
    const a = frames[i].cursor, b = frames[j].cursor;
    maxHold = Math.max(maxHold, j-i+1);
    if (a && b && Math.hypot(a.x-b.x, a.y-b.y) > 4 && (j-i+1) / fps > 4 / 60) stalled = true;
    i = j+1;
  }
  return {maxHold, stalled};
}

// Measure changes on the original compositor clock, never the output
// timeline. Include every interval intersecting the moving pointer, not the
// intentional holds before the first pixel and after the last one.
export function sourceCadence(tl:Timeline, step:number) {
  const events=tl.events.filter(e=>e.step===step);
  const {start,end}=dragBounds(events);
  const cursor=events.filter(e=>e.type==='cursor' && e.t>=start.t && e.t<=end.t);
  const first=cursor.find(e=>Math.hypot(e.x!-start.x!,e.y!-start.y!)>=1);
  const last=cursor.findLast(e=>Math.hypot(e.x!-end.x!,e.y!-end.y!)>=1);
  // A delayed first move can leap across the 1px boundary. Count
  // real dispatch stalls even if other UI animations kept painting.
  let inputGap=0;
  for (let i=1;i<cursor.length;i++) {
    const a=cursor[i-1],b=cursor[i];
    if (b.kind==='live' && Math.hypot(b.x!-a.x!,b.y!-a.y!)>4)
      inputGap=Math.max(inputGap,b.t-a.t);
  }
  const inputGapMs=round(inputGap*1000);
  const seen=new Set<string|number>();
  const timestamps:number[]=[];
  for (const frame of tl.frames) {
    if (frame.t<start.t || frame.t>end.t || frame.hd) continue;
    const key=frame.imageId ?? frame.file;
    if (seen.has(key) || frame.t<=(timestamps.at(-1)??-Infinity)) continue;
    seen.add(key);
    if (first && last && frame.t>=first.t && frame.t<=last.t) timestamps.push(frame.t);
  }
  const invalid={passed:false,images:timestamps.length,sourceFps:0,maxGapMs:null,inputGapMs};
  if (!first || !last || last.t<=first.t || timestamps.length<2) return invalid;
  // Bound both the interval rate and the coverage of the full active
  // window. A burst in the middle cannot conceal missing edge samples.
  const hz=Math.min(timestamps.length/(last.t-first.t),
    (timestamps.length-1)/(timestamps.at(-1)!-timestamps[0]));
  let gap=Math.max(timestamps[0]-first.t,last.t-timestamps.at(-1)!);
  for (let i=1;i<timestamps.length;i++) gap=Math.max(gap,timestamps[i]-timestamps[i-1]);
  return {passed:hz>=57 && gap<=0.034 && inputGap<=0.034,inputGapMs,images:timestamps.length,sourceFps:round(hz),maxGapMs:round(gap*1000)};
}

function auditDirector(p: Plan, tl: Timeline, pan: number, zoom: number) {
  const failures = new Set<string>();
  const drags: {step: number; first: number; last: number; visible: number; maxHold?: number; source?: ReturnType<typeof sourceCadence>}[] = [];
  const required: Pick<Check, 'step' | 'track' | 'at' | 'effect'>[] = [];
  const hasMasks = tl.privacy.samples.some(s => s.boxes.length);
  let taps = 0, results = 0;
  for (const check of p.checks ?? []) {
    if (check.kind === 'response') continue;
    const visible = projectedBox(p, check).visible;
    if (tl.meta.multicam && !Number.isInteger(check.track))
      failures.add('Missing track identity');
    if (check.effect && !(check.before != null && check.before < check.at))
      failures.add('Missing color-change baseline');
    if (hasMasks) {
      // The mask is applied at the selected source PTS, which may be older
      // than the presentation frame during a static hold.
      const source = tl.frames.find(f => f.idx === p.frames[check.at].id);
      const b = check.box;
      if (!source || masksAt(tl, source.t).some(m => m.x <= b.x && m.y <= b.y &&
          m.x + m.w >= b.x + b.w && m.y + m.h >= b.y + b.h))
        failures.add('Masked subject at step ' + (check.step + 1));
    }
    if (check.kind === 'tap') {
      taps++;
      if (check.validHit !== true || (!tl.meta.multicam && !p.frames[check.at].cursor))
        failures.add('Unverified pointer at step ' + (check.step + 1));
    } else {
      results++;
      required.push({ step: check.step, at: check.at, track: check.track, effect: check.effect });
    }
    if (!(visible >= 0.97))
      failures.add('Clipped ' + check.kind + ' at step ' + (check.step + 1));
  }
  if (taps !== tl.events.filter(e => e.type === 'click').length)
    failures.add('Missing recorded click geometry');
  if (results !== tl.events.filter(e => e.type === 'result').length)
    failures.add('Missing recorded result geometry');
  if (tl.meta.multicam) {
    const positions = new Map(p.frames.map((f, i) => [f.id, i]));
    for (const expected of (tl.meta.multicamChecks ?? []) as Check[]) {
      const found = p.checks?.filter(c => c.track === expected.track && c.step === expected.step &&
        c.kind === expected.kind && c.effect === expected.effect &&
        Math.abs(p.frames[c.at].id - expected.at) <= Math.ceil(tl.meta.multicamFps / p.fps) - 1);
      if (found?.length !== 1)
        failures.add('Missing or displaced projection on track ' + expected.track);
    }
    for (const drag of tl.meta.multicamDrags ?? []) {
      const first = positions.get(drag.first), last = positions.get(drag.last);
      if (first == null || last == null || first >= last || !(drag.visible >= 0.999))
        failures.add('Incomplete projected drag');
      else drags.push({ ...drag, first, last });
    }
  } else {
    for (const seg of p.stats.segments) {
      if (tl.steps[seg.step]?.action !== 'drag') continue;
      const { start, end, box } = dragBounds(tl.events.filter(e => e.step === seg.step));
      const locate = (t: number) => Math.min(seg.after - 1, seg.first + Math.round((t - seg.start) * p.fps));
      const first = locate(start.t), last = locate(end.t);
      let visible = 1;
      for (let at = first; at <= last; at++) {
        const path = projectedBox(p, { kind: 'tap', step: seg.step, at,
          box: { ...box, w: Math.max(1, box.w), h: Math.max(1, box.h) } });
        const point = p.frames[at].cursor;
        const tip = point && projectedBox(p, { kind: 'tap', step: seg.step, at,
          box: { x: point.x - 0.5, y: point.y - 0.5, w: 1, h: 1 } });
        visible = Math.min(visible, path.visible, tip?.visible ?? 0);
      }
      if (!(visible >= 0.999) || last <= first) failures.add('Incomplete drag at step ' + (seg.step + 1));
      const {maxHold, stalled} = dragCadence(p.frames,first,last,p.fps);
      if (stalled) failures.add('Stalled drag source at step ' + (seg.step + 1));
      const spatial=tl.calibration.spatialDrags?.some((s:Options)=>s.step===seg.step);
      const source=p.fps===60 && tl.mode==='standard' && !spatial ? sourceCadence(tl,seg.step) : undefined;
      if (source && !source.passed) failures.add('Insufficient live source cadence at step ' + (seg.step + 1));
      drags.push({ step: seg.step, first, last, visible, maxHold, source });
    }
  }
  if (!(p.stats.coverage >= 0.999)) failures.add('Insufficient source pixels');
  if (p.cuts.length || !(pan <= 0.86 && zoom <= 1.01))
    failures.add('Abrupt camera movement');
  const finalZoom = p.frames.findLast(f => !f.card)?.camera.z;
  if (finalZoom !== 1) failures.add('Missing wide finish');
  return { passed: !failures.size, failures: [...failures], taps, results, drags, required,
    peakZoom: p.stats.maxZ, finalZoom, motionFrames: cameraSamples(p).size };
}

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
  const director = (tl.meta.directed === true || tl.meta.multicam === true)
    ? auditDirector(p, tl, pan, zoom) : undefined;
  return {
    status: director && !director.passed ? 'blocked' : warnings.length ? 'review' : 'checked',
    ...(director ? { director } : {}),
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
export function deliveryQuality<T extends {
  status: string; warnings: string[]; director?: ReturnType<typeof auditDirector>;
}>(
  checks: T,
  product: Options,
  opts: Options,
) {
  // Preview has no encoded bytes. A delivered movie must account for every
  // planned movement and result in the actual decoded stream.
  if (checks.director && product.output) {
    const failures = new Set(checks.director.failures);
    const camera = product.decodedCamera;
    const results = product.decodedResults ?? [];
    if ((camera?.samples ?? 0) !== checks.director.motionFrames)
      failures.add('Incomplete decoded motion inspection');
    if (camera && (camera.unknown || camera.longest >= 3 || (camera.samples > 0 && camera.stationary >= 0.05 * camera.samples)))
      failures.add('Decoded camera stalls');
    if (results.length !== checks.director.results) failures.add('Missing decoded result');
    for (const expected of checks.director.required) {
      const matches = (v: Options) => v.at === expected.at && v.track === expected.track &&
        v.step === expected.step && v.effect === expected.effect;
      const found = results.filter(matches);
      if (found.length !== 1) {
        failures.add('Mismatched or duplicated decoded result at frame ' + expected.at);
        continue;
      }
      const result = found[0];
      if (!expected.effect) {
        if (!(result.contrast >= 16)) failures.add('Blank decoded result at step ' + (result.step + 1));
        continue;
      }
      const source = (product.sourceChanges ?? []).filter(matches);
      const a: number[] = source[0]?.swatch ?? [], b: number[] = result.swatch ?? [];
      const error = a.reduce((sum, value, i) => sum + Math.abs(value - b[i]), 0) / a.length;
      const flat = result.contrast < 16;
      if (source.length !== 1 || !(source[0].changed >= 6) || a.length !== 36 || b.length !== 36 ||
          !(error <= (flat ? 8 : 24)) || !(result.contrast >= 0) ||
          (flat && !(source[0].contrast < 32)))
        failures.add('Unconfirmed decoded color change at frame ' + expected.at);
    }
    checks = { ...checks, director: { ...checks.director, failures: [...failures], passed: !failures.size } };
  }
  const status = checks.director && !checks.director.passed ? 'blocked'
    : checks.warnings.length ? 'review' : checks.status;
  const auto = (value?: string) => !value || value.toLowerCase() === 'auto';
  if (product.format !== 'webm' || !auto(opts.codec) || !auto(opts.format))
    return { ...checks, status };
  const notice = 'H.264/AAC unavailable. A WebM file was produced with the original audio settings.';
  const reason = product.transcode?.reason;
  return { ...checks, status, warnings: [...checks.warnings, reason ? notice + ' ' + reason : notice] };
}
