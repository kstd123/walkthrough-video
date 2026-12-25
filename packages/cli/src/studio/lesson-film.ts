import { ease, unit, type Scene } from './scene.ts';
import { paintScreen, pill, dot, type Context } from './screen.ts';
import type { Studio } from './director.ts';
import type { Plan } from '../plan.ts';
const surfaces = new WeakMap<Context, { scene: Scene; w: number; pages: HTMLCanvasElement[] }>();
export function transition(c: Context, s: Scene, dt: number, k: number) {
  const w = Math.ceil(474 * k);
  let entry = surfaces.get(c);
  if (!entry || entry.scene !== s || entry.w !== w) {
    const pages = [-1, 2].map((time) => {
      const b = document.createElement('canvas');
      b.width = w;
      b.height = Math.ceil((w * s.height) / s.width);
      const d = b.getContext('2d')!;
      d.scale(w / s.width, b.height / s.height);
      paintScreen(d, s, time);
      return b;
    });
    entry = { scene: s, w, pages };
    surfaces.set(c, entry);
  }
  const [before, after] = entry.pages,
    mode = s.guide!.motion,
    u = ease((dt * 1000) / s.durationMs);
  const image = (b: HTMLCanvasElement, x = 0, y = 0) => c.drawImage(b, x, y, s.width, s.height);
  c.save();
  c.imageSmoothingQuality = 'high';
  if (u <= 0) image(before);
  else if (u >= 1) image(after);
  else if (mode === 'crossfade' || mode === 'popup') {
    image(before);
    c.globalAlpha = u;
    image(after);
  } else if (mode === 'sheet') {
    image(before);
    image(after, 0, (1 - u) * s.height);
  } else {
    const sign = mode === 'pop' ? -1 : 1;
    image(before, -sign * 58 * u);
    image(after, sign * s.width * (1 - u));
  }
  c.restore();
  const a = ease((dt + 1.12) / 0.23) * (1 - ease((dt + 0.65) / 0.22));
  if (!a) return;
  const [x, y, width, height] = s.action,
    pad = 2 + Math.cos(dt * 6);
  c.save();
  c.globalAlpha = a;
  c.strokeStyle = s.accent;
  c.lineWidth = 2;
  c.beginPath();
  c.roundRect(
    x - pad,
    y - pad,
    width + pad * 2,
    height + pad * 2,
    width === height || (height > 45 && width > height * 3) ? height / 2 + pad : 10,
  );
  c.stroke();
  c.globalAlpha *= 0.1;
  c.fillStyle = s.accent;
  c.fill();
  c.restore();
}
// Keep light brand colors on the product itself and preserve the brand
// hue in the headline area only where it remains legible on the pale plate.
function onLight(hex: string) {
  const rgb = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
  const luminosity = rgb.reduce((sum, x, i) => sum + [0.2126, 0.7152, 0.0722][i] * (x / 255) ** 2.2, 0);
  if (luminosity <= 0.16) return hex;
  return 'rgb(' + rgb.map((x) => Math.round(x * (0.16 / luminosity) ** (1 / 2.2))).join(',') + ')';
}
export function captions(c: Context, p: Plan, n: number, studio: Studio) {
  const { shots } = studio,
    step = p.frames[n].step,
    { first, scene: s, hit } = shots[step],
    g = s.guide!;
  const t = (n - first) / p.fps,
    dt = (n - hit) / p.fps;
  const zh = /[\u3400-\u9fff]/.test(s.title + g.hint);
  c.save();
  const mask = c.createLinearGradient(0, 0, 0, 218);
  for (const [x, v] of [
    [0, '#fafbff'],
    [0.77, '#eff2ff'],
    [0.86, '#edf0fff4'],
    [1, '#e9eeff00'],
  ] as const)
    mask.addColorStop(x, v);
  pill(c, 0, 0, 540, 218, 0, mask);
  const text = (
    str: string,
    x: number,
    y: number,
    w: number,
    size: number,
    wt: number,
    color: string,
    al: CanvasTextAlign = 'left',
  ) => {
    c.font = wt + ' ' + size + 'px "Walkthrough Inter","PingFang SC","Noto Sans CJK SC",sans-serif';
    c.textAlign = al;
    c.fillStyle = color;
    const measured = c.measureText(str).width;
    if (measured > w) {
      const fitted = Math.max(size * 0.66, Math.floor((size * w) / measured));
      c.font = wt + ' ' + fitted + 'px "Walkthrough Inter","PingFang SC","Noto Sans CJK SC",sans-serif';
      y -= (size - fitted) * 0.36;
    }
    c.fillText(str, x, y, w);
  };
  const accent = onLight(s.accent);
  dot(c, 38, 38, 6, accent);
  text(s.brand, 52, 45, 255, 20, 760, accent);
  text(
    zh ? '操作教程    /    模拟演示' : 'TUTORIAL    /    SIMULATION',
    507,
    44,
    183,
    14,
    560,
    '#56628a',
    'right',
  );
  const end = step === shots.length - 1 && g.ending && dt > s.durationMs / 1000 + 0.59;
  const intro = !step && g.intro && t < 1.32,
    note = g.note && dt < -1.71;
  const title = end ? g.ending! : intro ? g.intro! : note ? g.note! : s.title;
  const hint = end
    ? (g.summary ?? s.result)
    : intro
      ? (g.lead ?? g.hint)
      : note
        ? (g.lead ?? g.hint)
        : g.hint;
  const age = end
    ? dt - s.durationMs / 1000 - 0.59
    : intro || note
      ? t
      : g.note
        ? dt + 1.71
        : !step && g.intro
          ? t - 1.32
          : t;
  const rise = ease(age / 0.28);
  c.save();
  c.globalAlpha = t < 0.3 && step === 0 ? 1 : 0.38 + 0.62 * rise;
  c.translate(0, 7 - 7 * rise);
  text(title, 270, 111, 475, 40, 750, '#151f47', 'center');
  text(hint, 270, 153, 478, 20, 500, '#43527b', 'center');
  c.restore();
  const width = 476 / shots.length;
  for (const [i, q] of shots.entries()) {
    const x = 32 + i * width,
      end = shots[i + 1]?.first ?? p.frames.length - 1;
    pill(c, x, 177, width - 5, 4, 2, '#d5dcf2');
    const f = unit((n - q.first) / (end - q.first));
    if (f > 0) pill(c, x, 177, (width - 5) * f, 4, 2, accent);
  }
  c.restore();
}
