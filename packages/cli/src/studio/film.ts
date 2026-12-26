import { fallbackFonts, heading, typographyIssue } from '../typography.ts';
import { transition, captions } from './lesson-film.ts';
import type { Plan } from '../plan.ts';
import { beat, type Studio } from './director.ts';
import { pill, dot, paintScreen, type Context } from './screen.ts';
import { unit, ease, type Scene } from './scene.ts';

function stops(g: CanvasGradient, list: [number, string][]) {
  for (const [stop, ink] of list) g.addColorStop(stop, ink);
  return g;
}

// One immutable backing per destination; changing the seek order cannot affect a frame.
const plates = new WeakMap<Context, HTMLCanvasElement>();
const colors = new WeakMap<Context, string>();
function backdrop(c: Context, width: number, height: number, scale: number, scene: Scene) {
  const tint = scene.accent;
  let plate = colors.get(c) === tint ? plates.get(c) : undefined;
  if (!plate || plate.width !== c.canvas.width || plate.height !== c.canvas.height) {
    plate = document.createElement('canvas');
    plate.width = c.canvas.width;
    plate.height = c.canvas.height;
    const d = plate.getContext('2d')!;
    d.scale(scale, scale);
    d.fillStyle = stops(d.createLinearGradient(width * 0.3, 0, width * 0.65, height), [
      [0, '#f9faff'],
      [0.28, '#e5e9ff'],
      [0.57, '#beb7fc'],
      [1, '#6650e7'],
    ]);
    d.fillRect(0, 0, width, height);
    function glow(x: number, y: number, r: number, ink: string) {
      const g = d.createRadialGradient(x, y, 0, x, y, r);
      g.addColorStop(0, ink);
      g.addColorStop(1, ink.slice(0, 7) + '00');
      d.fillStyle = g;
      d.fillRect(0, 0, width, height);
    }
    glow(0, height * 0.46, width * 0.7, '#85e8ffff');
    glow(width * 0.9, height * 0.32, width * 0.7, '#ffdef8f0');
    glow(width * 0.95, height * 0.88, width * 0.9, '#3725c2fa');
    d.save();
    d.translate(width * 0.56, height * 0.67);
    d.rotate(-0.53);
    // Backlit satin ribbons, with a fine highlight on the leading edge.
    for (const [i, ink] of ['#9971fa', '#4939dd', '#97ccff'].entries()) {
      d.translate(0, 60 + i * 17);
      d.rotate(-0.1);
      const g = stops(d.createLinearGradient(0, -86, 0, 270), [
        [0, ink + '00'],
        [0.21, '#ffffffbd'],
        [0.31, ink + 'a8'],
        [0.8, ink + '20'],
        [1, ink + '00'],
      ]);
      d.beginPath();
      d.moveTo(-1100, 0);
      d.bezierCurveTo(-400, -400, -100, 215, 640, -224);
      d.lineTo(1180, 1000);
      d.lineTo(-1100, 1000);
      d.closePath();
      d.fillStyle = g;
      d.fill();
      d.lineWidth = i === 1 ? 1.5 : 0.8;
      d.strokeStyle = '#ffffff9f';
      d.stroke();
    }
    d.restore();
    glow(width * 0.25, height * 0.88, width * 0.72, '#e1deffcb');
    glow(width * 0.8, height, width * 0.49, '#96cbffbb');
    if (tint) {
      // Tint the lighting plate, leaving screen colors entirely source-controlled.
      d.save();
      d.globalCompositeOperation = 'color';
      d.globalAlpha = 0.88;
      d.fillStyle = tint;
      d.fillRect(0, 0, width, height);
      d.restore();
    }
    colors.set(c, tint);
    plates.set(c, plate);
  }
  c.drawImage(plate, 0, 0, width, height);
}

function device(c: Context, scene: Scene, scale: number) {
  const w = scene.width,
    h = scene.height;
  const r = scene.platform === 'ios' ? 55 : 31;
  c.save();
  const rim = stops(c.createLinearGradient(-13, 0, w + 13, h * 0.78), [
    [0, '#555367'],
    [0.075, '#fbfafe'],
    [0.14, '#9695a5'],
    [0.22, '#dfdeeb'],
    [0.275, '#6a677b'],
    [0.52, '#ffffff'],
    [0.71, '#575463'],
    [0.9, '#dbdef8'],
    [1, '#6d6983'],
  ]);
  for (const [blur, offset, alpha] of [
    [34, 26, 0.26],
    [9, 8, 0.26],
  ]) {
    c.shadowColor = 'rgba(20,9,76,' + alpha + ')';
    c.shadowBlur = blur * scale;
    c.shadowOffsetY = offset * scale;
    pill(c, -12, -12, w + 24, h + 24, r + 12, '#22203b');
  }
  c.restore();
  pill(c, w + 9, 196, 6, 76, 2, rim);
  pill(c, -15, 159, 6, 30, 2, rim);
  for (const y of [220, 282]) pill(c, -15, y, 6, 52, 2, rim);
  pill(c, -13, -13, w + 26, h + 26, r + 13, '#454454');
  pill(c, -12, -12, w + 24, h + 24, r + 12, rim);
  pill(c, -9, -9, w + 18, h + 18, r + 9, '#1c1d26');
  pill(c, -7, -7, w + 14, h + 14, r + 7, '#07070b');
  c.beginPath();
  c.roundRect(0, 0, w, h, r);
  c.clip();
}

function type(c: Context, scene: Scene, w: number, h: number, into: boolean, t: number, focus: number, p: Plan) {
  const portrait = h > w,
    wide = w > h;
  const x = portrait ? w / 2 : wide ? 235 : 102;
  const y = portrait ? 61 : 220;
  c.save();
  if (portrait) {
    c.globalAlpha = 1 - ease(focus * 1.4);
    c.translate(0, -focus * 114);
  }
  const txt = into ? scene.result : scene.title;
  const face = '"Walkthrough Inter", ' + fallbackFonts(p.locale);
  const size = portrait ? 25 : wide ? 23 : 17;
  c.font = '700 ' + size + 'px ' + face;
  const lw = Math.min(c.measureText(scene.brand).width, 140);
  c.textAlign = 'left';
  c.fillStyle = scene.accent;
  c.fillText(scene.brand, x - lw / 2, y + size * 0.34, 140);
  const fill = stops(c.createLinearGradient(x - 88, 0, x + 122, 0), [
    [0, '#191835'],
    [0.38, '#23203e'],
    [1, scene.accent],
  ]);
  const rise = 1 - ease((t + (into ? 0 : 0.35)) / 0.8);
  c.globalAlpha *= 1 - rise * 0.55;
  c.fillStyle = fill;
  c.textAlign = 'center';
  c.letterSpacing = portrait ? '-1.4px' : '-0.75px';
  const sizeUsed = heading(c, txt, x, y + (portrait ? 70 : wide ? 71 : 45) + rise * 12,
    portrait ? 465 : wide ? 430 : 178, portrait ? 91 : wide ? 102 : 60,
    portrait ? 56 : wide ? 53 : 26, 760, face);
  if (sizeUsed < (portrait ? 23 : wide ? 20 : 14))
    typographyIssue(p, 'Shorten the Studio title or result for this aspect ratio');
  c.restore();
}

function touch(c: Context, s: Scene, dt: number) {
  if (dt < -0.37 || dt > 0.52) return;
  const [x, y, w, h] = s.action;
  const f = unit(dt / 0.49);
  const cx = x + w * (s.feedback ? 0.5 : 0.76),
    cy = y + h * (s.feedback ? 0.5 : 0.93);
  const u = ease((dt + 0.37) / 0.26) * (1 - ease((dt - 0.02) / 0.2));
  c.save();
  if (dt >= 0) {
    c.globalAlpha = 0.83 * (1 - f) ** 1.6;
    c.lineWidth = 2.4 * (1 - f) + 0.5;
    c.strokeStyle = s.accent;
    c.beginPath();
    c.arc(cx, cy, 13 + Math.min(38, s.width - cx - 15) * (1 - (1 - f) ** 3), 0, Math.PI * 2);
    c.stroke();
  }
  c.globalAlpha = u;
  dot(c, cx, cy, 16 - 4 * Math.exp(-((dt / 0.074) ** 2)), '#b7c0ff77');
  dot(c, cx, cy, 9 - 2 * Math.exp(-((dt / 0.074) ** 2)), '#ffffffcc');
  c.restore();
}

// Bake stationary states at the maximum projected size to prevent text hinting
// and subpixel layout changes during a zoom. Transitions get a fresh draw at
// each output timestamp. Keep only one texture, even during reverse scrubbing.
const screens = new WeakMap<Context, { scene: Scene; state: number; bitmap: HTMLCanvasElement }>();
function texture(c: Context, scene: Scene, elapsed: number, k: number) {
  const state = elapsed < 0 ? -1 : Math.min(scene.durationMs / 1000, elapsed);
  const width = Math.ceil((beat(scene).focus ? 744 : 500) * k);
  let rec = screens.get(c);
  if (!rec || rec.scene !== scene || rec.bitmap.width !== width) {
    const bitmap = document.createElement('canvas');
    bitmap.width = width;
    bitmap.height = Math.ceil((scene.height * width) / scene.width);
    rec = { bitmap, scene, state: NaN };
    screens.set(c, rec);
  }
  const { bitmap } = rec;
  if (state !== rec.state) {
    const d = bitmap.getContext('2d', { alpha: false })!;
    d.setTransform(width / scene.width, 0, 0, bitmap.height / scene.height, 0, 0);
    paintScreen(d, scene, state);
    rec.state = state;
  }
  c.imageSmoothingQuality = 'high';
  c.drawImage(bitmap, 0, 0, scene.width, scene.height);
}

export function drawStudio(c: Context, p: Plan, n: number, { shots }: Studio) {
  const { scene, hit, home, first } = shots[p.frames[n].step];
  const k = Math.min(p.width, p.height) / 540,
    w = p.width / k,
    h = p.height / k;
  const { camera } = p.frames[n];
  const t = (n - first) / p.fps;
  const elapsed = (n - hit) / p.fps;
  const into = elapsed > scene.durationMs / 1000 + 0.25;
  const scale = (camera.z * home) / scene.width;
  const motion = beat(scene);
  const focus =
    ease((elapsed + 1.66) / 1.37) - ease((elapsed - scene.durationMs / 1000 - motion.start) / motion.span);
  c.save();
  c.scale(k, k);
  backdrop(c, w, h, k, scene);
  if (!scene.guide) type(c, scene, w, h, into, into ? elapsed - scene.durationMs / 1000 - 0.25 : t, focus, p);
  c.translate(camera.x, camera.y);
  c.scale(scale, scale);
  device(c, scene, scale * k);
  if (scene.guide) transition(c, scene, elapsed, k);
  else texture(c, scene, elapsed, k);
  touch(c, scene, elapsed);
  c.restore();
  if (scene.guide) {
    c.save();
    c.scale(k, k);
    captions(c, p, n, { shots });
    c.restore();
  }
}
