import { copy, type Locale } from '../locale.ts';
import { lessonPlan } from './lesson-director.ts';
import type { Plan, Frame } from '../plan.ts';
import { ease, blend, unit, type Scene } from './scene.ts';

export type Studio = { shots: {
  scene: Scene; first: number; hit: number; home: number;
  timing?: { lead: number; note: number; action: number };
}[] };
// A small result far from the action gets a second, gentle push-in after the
// validation hold. The tap, UI animation and inspection use exactly one pose.
export function beat(scene: Scene) {
  const [ax, ay, aw, ah] = scene.action;
  const [x, y, w, h] = scene.feedback ?? scene.action;
  const distance = Math.hypot(x + w / 2 - ax - aw / 2, y + h / 2 - ay - ah / 2);
  return scene.feedback && w < scene.width * 0.45 && distance > scene.height * 0.3
    ? { start: 1.9, span: 1.18, focus: true }
    : { start: 1.23, span: 1.38, focus: false };
}
export function studioPlan(scenes: Scene[], width = 2160, height = 3840, fps = 60, locale: Locale = 'en'): Plan {
  const [firstScene] = scenes;
  const win = { x: 0, y: 0, w: width, h: height };
  const studio: Studio = { shots: [] };
  const plan: Plan = {
    width,
    height,
    fps,
    vw: firstScene.width,
    vh: firstScene.height,
    frames: [],
    win,
    template: { id: 'studio', name: firstScene.brand },
    cuts: [],
    locale,
    notice: copy[locale].simulation,
    warnings: [],
    decisions: [],
    sounds: [],
    stats: { segments: [] },
    brand: { name: firstScene.brand + ' · Studio' },
    studio,
  };
  if (firstScene.guide) {
    if (width >= height) throw Error('Tutorials currently require a portrait canvas');
    return lessonPlan(plan, studio, scenes, fps);
  }
  for (const [step, scene] of scenes.entries()) {
    const first = plan.frames.length;
    const count = Math.round(fps * (6.4 + Math.max(0, scene.durationMs / 1000 - 0.4)));
    const hit = Math.round(fps * 2.65);
    const end = hit + Math.ceil((scene.durationMs * fps) / 1000);
    const wide = width > height;
    const square = width === height;
    const ratio = scene.width / scene.height;
    const [, ay, , ah] = scene.action;
    const home = (wide || square ? 460 : 675) * ratio;
    studio.shots.push({ scene, first, home, hit: first + hit });
    if (first) plan.cuts.push(first);
    plan.decisions.push(
      { frame: first + hit, end: first + end, subject: 'action', step, reason: '跟随操作区' },
      {
        frame: first + end,
        end: first + end + Math.round(fps * 0.55),
        subject: 'result',
        step,
        reason: '结果已出现，转向反馈',
      },
    );
    plan.sounds.push({ kind: 'click', n: first + hit });
    const motion = beat(scene);
    const frames: Frame[] = Array.from({ length: count }, (_, n) => {
      const t = n / fps;
      const enter = 1 - ease((t + 0.6) / 1.55);
      const push = ease((n - hit + 1.66 * fps) / (1.37 * fps));
      const back = ease((n - end - motion.start * fps) / (motion.span * fps));
      const look = push - back;
      // Stay still while rows move. A tap near the bottom needs the camera to follow it.

      const top = wide || square ? 40 : 204;
      const halfY = wide || square ? 270 : 480;
      const [, ry, , rh] = scene.feedback ?? scene.action;
      const lo = Math.min(ay, ry),
        hi = Math.max(ay + ah, ry + rh);
      const focus = Math.min(wide ? 381 : square ? 314 : 490, ((2 * halfY - 100) * scene.width) / (hi - lo));
      const z = blend(home, focus, look) * (1 - 0.055 * enter + 0.012 * back);
      const cx = blend(wide ? 700 : square ? 396 : 270, wide ? 705 : square ? 365 : 270, look);
      const aim = unit((hi + lo) / 2 / scene.height);
      const limit = 2 * halfY - z / ratio - 38;
      const ideal = Math.min(42, Math.max(limit, halfY * 0.65 - (z / ratio) * aim));
      const fy = scene.feedback
        ? Math.max(40 - (lo * z) / scene.width, Math.min(ideal, 2 * halfY - 44 - (hi * z) / scene.width))
        : ideal;
      const y = blend(top + 32 * enter - 5 * back, fy, look);
      const camera = { x: cx - z / 2, y, z: z / home };
      if (motion.focus && scene.feedback && !wide && !square) {
        const [rx, , rw] = scene.feedback;
        const close = ease(((n - end) / fps - 0.63) / 0.93) * (1 - back);
        const size = 740;
        const left = Math.max(540 - size - 36, Math.min(36, 270 - ((rx + rw / 2) * size) / scene.width));
        const up = Math.max(
          halfY * 2 - size / ratio - 120,
          Math.min(42, halfY * 1.1 - ((ry + rh / 2) * size) / scene.width),
        );
        camera.x = blend(camera.x, left, close);
        camera.y = blend(camera.y, up, close);
        camera.z = blend(camera.z, size / home, close);
      }
      return { t: (first + n) / fps, id: first + n, file: '', step, camera };
    });
    plan.frames.push(...frames);
  }
  return plan;
}
