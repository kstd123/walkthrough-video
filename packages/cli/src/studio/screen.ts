import { artwork } from './art.ts';
import { blend, unit, type Scene } from './scene.ts';
export type Context = CanvasRenderingContext2D;
export function pill(
  c: Context,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
  fill: string | CanvasGradient,
) {
  c.fillStyle = fill;
  c.beginPath();
  c.roundRect(x, y, w, h, r);
  c.fill();
}
export function dot(c: Context, x: number, y: number, r: number, ink: string) {
  c.fillStyle = ink;
  c.beginPath();
  c.arc(x, y, r, 0, Math.PI * 2);
  c.fill();
}
function mark(c: Context, name: string, x: number, y: number, w: number, h: number, color: string) {
  c.save();
  c.translate(x + w / 2, y + h / 2);
  c.scale(w / 20, h / 20);
  const draw = (d: string, fill = color) => {
    c.fillStyle = fill;
    c.fill(new Path2D(d));
  };
  switch (name) {
    case 'circle.hexagongrid.fill':
      for (let i = 0; i < 6; i++) {
        dot(c, 6.55, 0, 3, color);
        c.rotate(Math.PI / 3);
      }
      dot(c, 0, 0, 3, color);
      break;
    case 'sun.max.fill':
      dot(c, 0, 0, 4.2, color);
      for (let i = 0; i < 8; i++) {
        pill(c, -0.76, 6, 1.52, 3, 0.74, color);
        c.rotate(Math.PI / 4);
      }
      break;
    case 'folder.fill':
      draw('M-9 -4Q-9 -8 -6 -8L-2 -8L0 -6H7Q10 -6 10 -3H-9Z');
      pill(c, -9, -1.7, 19, 9.2, 1.5, color);
      break;
    case 'paperplane.fill':
      draw('M-9 -2 Q-10 -3 -8 -4 L9 -10 L-2 0 Z M-1 1 L10 -9 L4 8 Q3 10 2 8Z');
      break;
    case 'leaf.fill':
      draw('M-9 -8Q-7 -6 0 -6Q9 -6 7 3Q5 -1 0 0Q-3 0 -6 -3Q-4 1 0 1Q7 0 9 7L7.5 8Q6 4 4 5Q-10 10 -9 -8Z');
      break;
    case 'camera.fill':
      pill(c, -10, -6, 20, 13.8, 2.4, color);
      pill(c, -5, -8.6, 10, 5, 2, color);
      dot(c, 0, 0, 4.9, '#ffffff');
      dot(c, 0, 0, 3.55, color);
      dot(c, 7, -3.2, 0.88, '#ffffff');
      break;
    case 'home':
      draw('M-9 -1L0 -9L9 -1V7Q9 9 7 9H2V2H-2V9H-7Q-9 9 -9 7Z');
      break;
    case 'moon':
      draw('M0 -9A9 9 0 1 0 9 2A8 8 0 0 1 0 -9Z');
      break;
    default: {
      const lines: Record<string, string> = {
        arrow: 'M7 0H-7M-1 -6L-7 0L-1 6',
        chevron: 'M-2 -5L3 0L-2 5',
        check: 'M-6 0L-2 4L6 -4',
        map: 'M-8 -6L-3 -8L3 -6L8 -8V6L3 8L-3 6L-8 8ZM-3 -8V6M3 -6V8',
        play: 'M-7 -7H7Q9 -7 9 -5V5Q9 7 7 7H-7Q-9 7 -9 5V-5Q-9 -7 -7 -7ZM-2 -3L3 0L-2 3Z',
        bell: 'M-7 5Q-6 3 -6 0V-2A6 6 0 0 1 6 -2V0Q6 3 7 5ZM-2 8Q0 10 2 8',
        person: 'M-4 -4A4 4 0 1 0 4 -4A4 4 0 1 0 -4 -4M-8 8Q-8 2 0 2Q8 2 8 8Z',
        sun: 'M-4 0A4 4 0 1 0 4 0A4 4 0 1 0 -4 0M0 -9V-7M0 9V7M-9 0H-7M9 0H7M-6 -6L-5 -5M6 6L5 5M6 -6L5 -5M-6 6L-5 5',
        system: 'M-5 -8H5V8H-5ZM-1 5H1',
        help: 'M-8 0A8 8 0 1 0 8 0A8 8 0 1 0 -8 0M-2 -3C-1 -6 5 -4 1 -1Q0 0 0 1M0 4V4.1',
        info: 'M-8 0A8 8 0 1 0 8 0A8 8 0 1 0 -8 0M0 -1V4M0 -4V-4.1',
        text: 'M-8 6L-3 -6L2 6M-6 2H0M3 6L6 -2L9 6M4 4H8',
        restore: 'M-8 -6V-1H-3M-7 -2A7 7 0 1 1 -6 4M0 -4V0L3 2',
        refresh: 'M-8 -6V-1H-3M-7 -2A7 7 0 1 1 -6 4',
        trash: 'M-8 -5H8M-2 -8H2M-6 -4L-5 8H5L6 -4M-2 -1V5M2 -1V5',
        globe: 'M-8 0A8 8 0 1 0 8 0A8 8 0 1 0 -8 0M0 -8Q-7 0 0 8Q7 0 0 -8M-8 0H8',
        pin: 'M0 9Q-7 1 -7 -2A7 7 0 1 1 7 -2Q7 1 0 9ZM-2 -2A2 2 0 1 0 2 -2A2 2 0 1 0 -2 -2',
      };
      if (!Object.hasOwn(lines, name)) throw Error('Unknown vector symbol');
      c.strokeStyle = color;
      c.lineWidth = name === 'check' ? 2 : 1.55;
      c.lineCap = 'round';
      c.lineJoin = 'round';
      c.stroke(new Path2D(lines[name]));
    }
  }
  c.restore();
}
function status(c: Context, s: Scene) {
  const { width: w, height: h } = s;
  const ios = s.platform === 'ios',
    black = ios ? '#09090b' : '#54565a',
    y = ios ? 29 : 24;
  c.fillStyle = black;
  c.font = ios ? '610 16px system-ui' : '400 14px "Walkthrough Inter"';
  c.fillText('9:41', ios ? 49 : 30, y + 5);
  if (ios) pill(c, w / 2 - 62.5, 11, 125, 37, 20, '#000000');
  const x = w - (ios ? 104 : 94);
  for (let i = 0; i < 4; i++) pill(c, x + i * 4.6, y + 5 - (i + 1) * 2.75, 3.55, (i + 1) * 2.75, 1, black);
  c.strokeStyle = black;
  c.lineWidth = 2.4;
  c.lineCap = 'round';
  for (const radius of [6.2, 10]) {
    c.beginPath();
    c.arc(x + 30, y + 5, radius, -2.33, -0.81);
    c.stroke();
  }
  dot(c, x + 30, y + 4, 1.8, black);
  c.lineWidth = 0.9;
  c.beginPath();
  c.roundRect(x + 46, y - 5.4, 23, 11, 3.4);
  c.stroke();
  pill(c, x + 48, y - 3.5, 19, 7.3, 2, black);
  pill(c, x + 70.3, y - 2, 1.4, 4, 1, black);
  const n = ios ? 140 : 109;
  pill(c, (w - n) / 2, h - (ios ? 12.5 : 13.8), n, ios ? 5 : 3.9, 3, black);
}

const fade = (from: string, to: string, t: number) => {
  const values = [1, 3, 5].map((i) =>
    Math.round(blend(parseInt(from.slice(i, i + 2), 16), parseInt(to.slice(i, i + 2), 16), t)),
  );
  return 'rgb(' + values.join(',') + ')';
};
// Solve cubic-bezier(.42,0,.58,1), rather than sampling the current display clock.
function apple(u: number) {
  if (u === 0 || u === 1) return u;
  let a = 0,
    b = 1,
    x = 0;
  for (let i = 0; i < 17; i++) {
    x = (a + b) / 2;
    if (x * (1.26 + x * (-0.78 + 0.52 * x)) < u) a = x;
    else b = x;
  }
  return x * x * (3 - 2 * x);
}

export function paintScreen(c: Context, s: Scene, seconds: number) {
  const u = unit((1000 * seconds) / s.durationMs),
    ios = s.platform === 'ios';
  const t = ios ? apple(u) : 0.5 - 0.5 * Math.cos(Math.PI * u);
  c.save();
  c.fillStyle = s.paper;
  c.fillRect(0, 0, s.width, s.height);
  c.textAlign = 'left';
  status(c, s);
  const family = ios ? 'system-ui,"Walkthrough Inter",sans-serif' : 'Roboto,"Walkthrough Inter",sans-serif';
  for (const item of s.layers) {
    if ((item.phase === 'before' && seconds >= 0) || (item.phase === 'after' && seconds < 0)) continue;
    const { box, ink, to } = item;
    const alpha = item.alpha ?? 1;
    // Finish exits before a travelling row reaches their text; reveal the new subheading once clear.
    const p = to?.alpha === 0 ? unit(t / 0.285) : alpha === 0 ? unit((t - 0.21) / 0.79) : t;
    c.globalAlpha = blend(alpha, to?.alpha ?? alpha, p);
    if (!c.globalAlpha) continue;
    const x = box[0] + (to?.dx || 0) * t,
      y = box[1] + (to?.dy || 0) * t;
    const color = to?.ink ? fade(ink, to.ink, t) : ink;
    if (item.raster || item.graphic || item.path) artwork(c, item, x, y, color);
    else if (item.text != null) {
      c.fillStyle = color;
      c.font =
        (ios && (item.weight || 400) === 400 ? 360 : item.weight || 400) + ' ' + item.size + 'px ' + family;
      c.textAlign = item.center ? 'center' : 'left';
      c.letterSpacing = (ios ? 0.002 : -0.012) * item.size! + 'px';
      c.fillText(item.text, x + (item.center ? box[2] / 2 : 0), y, box[2]);
      c.letterSpacing = '0px';
    } else if (item.symbol) mark(c, item.symbol, x, y, box[2], box[3], color);
    else pill(c, x, y, box[2], box[3], item.radius || 0, color);
  }
  c.restore();
}
