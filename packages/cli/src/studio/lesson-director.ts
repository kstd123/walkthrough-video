import type { Plan } from '../plan.ts';
import { ease, blend, type Scene } from './scene.ts';
import type { Studio } from './director.ts';

type Pose = { x: number; y: number; z: number };
function mix(a: Pose, b: Pose, t: number) {
  if (t <= 0) return a;
  if (t >= 1) return b;
  return { x: blend(a.x, b.x, t), y: blend(a.y, b.y, t), z: blend(a.z, b.z, t) };
}

// In a 540 × 960 frame the header fades to transparent at y=218. Fit
// the tap and result together during inspection, then track the result.
function framing(scene: Scene) {
  const home = Math.min(350, (676 * scene.width) / scene.height);
  const pose = (size = home, y = 226) => ({ x: 270 - size / 2, y, z: size / home });
  function frame(lo: number, hi: number, center: number) {
    const size = Math.min(470, (660 * scene.width) / (hi - lo));
    const scale = size / scene.width;
    const y = Math.max(
      240 - lo * scale,
      Math.min(900 - hi * scale, Math.min(229, Math.max(900 - scene.height * scale, 555 - center * scale))),
    );
    return pose(size, y);
  }
  const [, ay, , ah] = scene.action,
    [, ry, , rh] = scene.feedback ?? scene.action;
  const tap = ay + ah / 2,
    result = ry + rh / 2;
  const focus = frame(Math.min(ay, ry), Math.max(ay + ah, ry + rh), tap);
  const follow = frame(ry, ry + rh, result);
  const travel = Math.abs(follow.y - focus.y) + home * Math.abs(follow.z - focus.z);
  const move = Math.abs(tap - result) > scene.height * 0.23 && travel > 60;
  const seconds = move ? Math.min(1.24, 0.58 + travel / 650) : 0;
  return { home, rest: pose(), focus, follow: move ? follow : focus, seconds };
}
// Preserve the study window around the tap. Extend only reading time for
// longer instructions, with a bounded duration and a still camera.
export function readingTime(base: number, ...lines: (string | undefined)[]) {
  let units = 0;
  for (const letter of lines.filter(Boolean).join(' ')) {
    if (/[\p{Script=Han}\p{Script=Katakana}\p{Script=Hiragana}]/u.test(letter)) units += 2.2;
    else if (/\s/u.test(letter)) units += 0.35;
    else if (/[.?!,;:。！？，、]/u.test(letter)) units += 1.8;
    else units++;
  }
  return Math.round(Math.min(base + 2.6, Math.max(base, 0.28 + units / 18)) * 100) / 100;
}

export function lessonPlan(plan: Plan, studio: Studio, scenes: Scene[], fps: number) {
  let first = 0;
  let prev: Pose | undefined,
    previousHome = 0;
  scenes.forEach((scene, step) => {
    const guide = scene.guide!;
    const { home, rest, focus, follow, seconds } = framing(scene);
    const lead = step === 0 && guide.intro ? readingTime(1.32, guide.intro, guide.lead ?? guide.hint) : 0;
    const note = guide.note ? readingTime(1.88, guide.note, guide.lead ?? guide.hint) : 0;
    const action = readingTime(1.71, scene.title, guide.hint);
    const hit = Math.round((lead + action + note) * fps);
    const end = hit + Math.ceil((scene.durationMs / 1000) * fps),
      final = step === scenes.length - 1;
    const release = end + Math.ceil(0.7 * fps);
    const travel = Math.round(seconds * fps);
    const settle = release + travel + (travel ? Math.round(0.42 * fps) : 0);
    const tail = final ? readingTime(2.15, guide.ending || scene.result, guide.summary) : 0.18;
    const count = settle + Math.round(tail * fps);
    const shot = { scene, first, home, hit: first + hit, timing: { lead, note, action } };
    studio.shots.push(shot);
    if (step) plan.cuts.push(first);
    plan.sounds.push({ kind: 'click', n: shot.hit });
    plan.decisions.push({ frame: shot.hit, end: first + end, subject: 'action', step, reason: scene.title });
    const start = prev
      ? previousHome === home
        ? prev
        : { ...prev, z: (prev.z * previousHome) / home }
      : rest;
    for (let n = 0; n < count; n++) {
      const t = n / fps;
      const origin = note ? mix(start, rest, ease(t / 0.93)) : start;
      const push = ease((t - lead - note) / 1.23);
      const close = mix(origin, focus, push);
      const held = travel ? mix(close, follow, ease((n - release) / travel)) : close;
      const camera = final ? mix(held, rest, ease((n - settle) / fps / 1.13)) : held;
      plan.frames.push({ t: (first + n) / fps, id: first + n, step, file: '', camera });
    }
    prev = follow;
    previousHome = home;
    first += count;
  });
  return plan;
}
