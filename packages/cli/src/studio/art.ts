import type { Layer } from './scene.ts';
import { dot, pill, type Context } from './screen.ts';
const tiles = new WeakMap<NonNullable<Layer['raster']>, HTMLCanvasElement>();
// Bounded geometry or local pixels only. No SVG documents, URLs or user code.
export function artwork(c: Context, l: Layer, x: number, y: number, ink: string) {
  const [, , w, h] = l.box;
  c.save();
  c.beginPath();
  c.roundRect(x, y, w, h, l.radius ?? 0);
  c.clip();
  if (l.raster) {
    const r = l.raster;
    let tile = tiles.get(r);
    if (!tile) {
      tile = document.createElement('canvas');
      tile.width = r.w;
      tile.height = r.h;
      const ctx = tile.getContext('2d')!,
        d = ctx.createImageData(r.w, r.h),
        raw = atob(r.rgba);
      for (let i = 0; i < raw.length; i++) d.data[i] = raw.charCodeAt(i);
      ctx.putImageData(d, 0, 0);
      tiles.set(r, tile);
    }
    c.drawImage(tile, x, y, w, h);
    c.restore();
    return;
  }
  c.translate(x, y);
  c.scale(w / 24, h / 24);
  const path = (s: string, fill?: string) => {
    const a = new Path2D(s);
    if (fill) {
      c.fillStyle = fill;
      c.fill(a);
    } else {
      c.strokeStyle = ink;
      c.lineWidth = l.stroke ?? 1.85;
      c.lineCap = 'round';
      c.lineJoin = 'round';
      c.stroke(a);
    }
  };
  if (l.path !== undefined) {
    path(l.path, l.stroke === undefined ? ink : undefined);
    c.restore();
    return;
  }
  const icon = l.graphic!;
  switch (icon) {
    case 'more':
    case 'ellipsis':
      for (let i of [6, 12, 18]) dot(c, icon === 'more' ? 12 : i, icon === 'more' ? i : 12, 1.75, ink);
      break;
    case 'triangle':
      path('M0 24L12 0L24 24Z', ink);
      break;
    case 'close':
      path('M4 4L20 20M4 20L20 4');
      break;
    case 'share':
      path('M2 19Q3 8 13 8V3L22 11L13 18V13Q6 13 2 19Z');
      break;
    case 'save':
      path('M5 22V3H19V22L12 16Z');
      break;
    case 'heart':
      path('M12 21C-10 7 6 -2 12 7C18 -2 34 7 12 21Z');
      break;
    case 'comment':
      path('M3 21V7Q3 3 7 3H18Q22 3 22 7V13Q22 17 18 17H9Z');
      break;
    case 'search':
      path('M17 10A7 7 0 1 1 3 10A7 7 0 1 1 17 10M15 15L22 22');
      break;
    case 'copy':
      path('M4 15V2H16M8 7H20V22H8Z');
      break;
    case 'send':
      path('M1 11L23 2L16 22L10 15Z M10 15L23 2', ink);
      break;
    case 'mail':
      path('M2 5H22V19H2ZM2 6L12 14L22 6');
      break;
    case 'chat':
      path('M5 18C-4 13 1 3 12 3C26 3 27 20 12 20H9L3 22Z', ink);
      break;
    case 'photo':
      for (let i = 0; i < 8; i++) {
        c.translate(12, 12);
        c.rotate(Math.PI / 4);
        c.translate(-12, -12);
        pill(c, 9, 1, 6, 11, 3, 'hsla(' + 45 * i + ',86%,55%,.78)');
      }
      break;
    case 'avatar':
      dot(c, 12, 9, 4, ink);
      dot(c, 12, 21, 7, ink);
      break;
    default: {
      // Deterministic sample illustrations for feeds whose media comes from a service.
      const colors = {
        landscape: ['#76bbdf', '#ffe0ab', '#b8c6c4', '#558ca7', '#276074', '#113c4c'],
        sunset: ['#633c89', '#ffb17a', '#d4756b', '#ac556b', '#603361', '#2d234c'],
        coast: ['#30a0c9', '#b6ebfa', '#78bfb5', '#368b9b', '#09617f', '#07304a'],
        ridge: ['#a2b0df', '#fff4df', '#c4bbcc', '#737d9c', '#425278', '#192e50'],
        cloud: ['#dd92bd', '#fddccb', '#ad7a94', '#795477', '#4e476c', '#312740'],
        dusk: ['#0d284e', '#6fa2bd', '#557789', '#234766', '#16314e', '#09192f'],
      }[icon]!;
      const j = ['landscape', 'sunset', 'coast', 'ridge', 'cloud', 'dusk'].indexOf(icon);
      const grad = c.createLinearGradient(0, 0, 0, 15);
      grad.addColorStop(0, colors[0]);
      grad.addColorStop(1, colors[1]);
      c.fillStyle = grad;
      c.fillRect(0, 0, 24, 24);
      const cx = j % 2 ? 7 : 17,
        cy = j % 2 ? 8 : 6;
      c.save();
      c.translate(cx, cy);
      c.scale(1, w / h);
      dot(c, 0, 0, 2.2, '#fff4c6');
      c.restore();
      for (let k = 0; k < 4; k++) {
        c.beginPath();
        c.moveTo(0, 24);
        for (let i = 0; i <= 120; i++) {
          const u = i / 5;
          c.lineTo(
            u,
            11 +
              2.6 * k +
              2.05 * Math.sin(u * 0.29 + j * 2 + k * 4) +
              0.76 * Math.cos(u * 0.8 + k) +
              0.24 * Math.sin(i * 2.2),
          );
        }
        c.lineTo(24, 24);
        c.fillStyle = colors[k + 2];
        c.fill();
      }
      c.fillStyle = colors[5];
      for (let i = 0; i < 58; i++) {
        const u = i * 0.42,
          b = 21 + 2 * Math.sin(u * 0.26 + j),
          a = (0.3 + 0.8 * Math.cos(i * 15) ** 2) * (1 + 1.5 * Math.cos(u * 0.13) ** 4);
        c.beginPath();
        c.moveTo(u, b - a);
        c.lineTo(u - 0.56, b + 1);
        c.lineTo(u + 0.56, b + 1);
        c.fill();
        c.fillRect(u - 0.4, b, 0.8, 6);
      }
    }
  }
  c.restore();
}
