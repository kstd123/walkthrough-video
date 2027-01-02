import { fallbackFonts, typographyIssue, wrapText } from './typography.ts';
export { wrapText } from './typography.ts';
import { transform } from './visual.ts';
import { drawStudio } from "./studio/film.ts";
import inter from '@fontsource-variable/inter/files/inter-latin-wght-normal.woff2';
import { phoneWindow, type Plan, type Frame } from './plan.ts';

export type LoadedAssets = { image?: CanvasImageSource; logo?: CanvasImageSource };
type Context = CanvasRenderingContext2D;

let loading: Promise<void> | undefined;
export function configureFilmFonts() {
  return (loading ??= (async () => {
    const face = new FontFace('Walkthrough Inter', 'url(' + inter + ')', { weight: '100 900' });
    document.fonts.add(await face.load());
    await document.fonts.ready;
  })());
}

function family(p: Plan) {
  const face =
    p.template.id === 'editorial-warm'
      ? 'Georgia, "Times New Roman", "Liberation Serif"'
      : p.template.id === 'dark-devtool'
        ? 'Menlo, Consolas, "Liberation Mono"'
        : '"Walkthrough Inter"';
  const prefix = p.brand.family ? JSON.stringify(p.brand.family) + ', ' : '';
  return prefix + face + ', ' + fallbackFonts(p.locale);
}

const bounded = (n: number) => Math.max(0, Math.min(1, n));

function rect(ctx: Context, x: number, y: number, w: number, h: number, r: number) {
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, r);
}

// Keep sublayers on the destination's raster backend. Reading a GPU texture
// into a software canvas can otherwise cause a backend switch mid-seek, with
// different rounding on the next draw of the same translucent shadow.
function layer(destination: Context, alpha = true) {
  const { willReadFrequently } = destination.getContextAttributes();
  return document.createElement('canvas').getContext('2d', { alpha, willReadFrequently })!;
}

// Subpixel gradients have no fine detail. Keep their raster small, but always
// composite the product, lettering and cursor at the full output resolution.
const meshes = new WeakMap<Context, Context>();
function background(ctx: Context, p: Plan, t: number) {
  const {
    width: w,
    height: h,
    template: { background: bg },
  } = p;
  const colors: string[] = bg.colors || [];
  if (bg.type === 'mesh' || bg.type === 'blobs') {
    let c = meshes.get(ctx);
    if (!c) meshes.set(ctx, (c = layer(ctx, false)));
    const x = Math.round((450 * w) / Math.max(w, h)),
      y = Math.round((450 * h) / Math.max(w, h));
    if (c.canvas.width !== x || c.canvas.height !== y) {
      c.canvas.width = x;
      c.canvas.height = y;
    }
    c.fillStyle = '#f7faff';
    c.fillStyle = bg.base || '#f7faff';
    c.fillRect(0, 0, x, y);
    for (let i = colors.length - 1; i >= 0; --i) {
      const a = ((i % 2) * 0.8 + 0.1 + 0.08 * Math.sin(0.32 * t + i)) * x;
      const b = (Math.floor(i / 2) * 0.8 + 0.1 + 0.08 * Math.cos(0.36 * t + i)) * y;
      const rx = Math.max(a, x - a) * Math.SQRT2 * 0.75;
      const ry = Math.max(b, y - b) * Math.SQRT2 * 0.75;
      c.save();
      c.translate(a, b);
      c.scale(rx, ry);
      const g = c.createRadialGradient(0, 0, 0, 0, 0, 1);
      const color = colors[i];
      g.addColorStop(0, color);
      g.addColorStop(1, /^#[0-9a-f]{6}$/i.test(color) ? color + '00' : 'transparent');
      c.fillStyle = g;
      c.fillRect(-1, -1, 2, 2);
      c.restore();
    }

    // A mesh has smooth colour ramps only. Bilinear interpolation avoids
    // cubic overshoot on those ramps. Restore high-quality product sampling.
    ctx.save();
    ctx.imageSmoothingQuality = 'medium';
    ctx.drawImage(c.canvas, 0, 0, w, h);
    ctx.restore();
    return;
  }
  if (bg.type === 'linear') {
    const a = (Number(bg.angle ?? 180) * Math.PI) / 180;
    const x = Math.sin(a),
      y = -Math.cos(a);
    const length = (Math.abs(w * x) + Math.abs(h * y)) / 2;
    const g = ctx.createLinearGradient(
      w / 2 - x * length,
      h / 2 - y * length,
      w / 2 + x * length,
      h / 2 + y * length,
    );
    colors.forEach((v, i) => g.addColorStop(i / Math.max(1, colors.length - 1), v));
    ctx.fillStyle = g;
  } else {
    ctx.fillStyle = bg.type === 'grid' ? '#0b0d11' : bg.color || bg.base || '#101118';
  }
  ctx.fillRect(0, 0, w, h);
  if (bg.type === 'grid') {
    ctx.fillStyle = '#ffffff06';
    const u = Math.min(w, h) / 1080;
    for (let x = 0; x < w; x += 64 * u) ctx.fillRect(x, 0, u, h);
    for (let y = 0; y < h; y += 64 * u) ctx.fillRect(0, y, w, u);
  }
}

// Wrap western words and individual CJK glyphs using actual font metrics.
type Block = {
  lines: string[];
  size: number;
  width: number;
  height: number;
  font: string;
  spacing: string;
};
const layouts = new WeakMap<Context, Map<string, Block>>();
function fit(
  ctx: Context,
  p: Plan,
  text: string,
  maxWidth: number,
  maxHeight: number,
  px: number,
  weight: number,
  spacing: number,
  pad = 0,
): Block {
  let cache = layouts.get(ctx);
  if (!cache) layouts.set(ctx, (cache = new Map()));
  const face = family(p);
  const key = JSON.stringify([face, text, maxWidth, maxHeight, px, weight, spacing, pad]);
  const cached = cache.get(key);
  if (cached) return cached;
  let size = px;
  for (;;) {
    const font = weight + ' ' + size + 'px ' + face;
    ctx.font = font;
    ctx.letterSpacing = size * spacing + 'px';
    const lines = wrapText(ctx, text, maxWidth - 2 * pad * size);
    const width = lines.reduce((w, s) => Math.max(w, ctx.measureText(s).width), 0);
    const height = lines.length * size * 1.22;
    if ((height + pad * size <= maxHeight && width + 2 * size * pad <= maxWidth) || size <= 1) {
      const block = { lines, size, width, height, font, spacing: ctx.letterSpacing };
      if (cache.size >= 24) cache.delete(cache.keys().next().value!);
      cache.set(key, block);
      return block;
    }
    size = Math.max(1, Math.floor(size * 0.92));
  }
}

function textBlock(ctx: Context, block: Block, x: number, y: number, color: string) {
  ctx.font = block.font;
  ctx.letterSpacing = block.spacing;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = color;
  block.lines.forEach((line, i) => ctx.fillText(line, x, y + block.size * 1.22 * (i + 0.5)));
}

function card(ctx: Context, p: Plan, f: Frame, u: number, alpha: number) {
  const { width: w, height: h, template } = p;
  const content = f.card!;
  const title = fit(ctx, p, content.title, 0.86 * w, 0.33 * h, 108 * u, 750, -0.04);
  const sub = content.subtitle && fit(ctx, p, content.subtitle, 0.83 * w, 0.2 * h, 42 * u, 400, 0);
  const gap = sub ? 28 * u : 0;
  const y = (h - title.height - (sub ? sub.height : 0) - gap) / 2 + (1 - alpha) * 24 * u;
  ctx.save();
  ctx.globalAlpha = alpha;
  if (template.background.type === 'mesh') {
    ctx.shadowColor = '#15113244';
    ctx.shadowOffsetY = 3 * u;
    ctx.shadowBlur = 30 * u;
  }
  textBlock(ctx, title, w / 2, y, template.colors.text);
  if (sub) {
    ctx.globalAlpha *= 0.88;
    textBlock(ctx, sub, w / 2, y + title.height + gap, template.colors.text);
  }
  ctx.restore();
}

// The wide shadow is expensive on software rasterizers. Cache one immutable
// decoration layer per destination, never the product image, logo or pointer.
// Both review qualities can safely share this layer at full delivery resolution.
type Decoration = { key: string; ctx: Context };
const decorations = new WeakMap<Context, Decoration>();
function decoration(destination: Context, p: Plan, u: number, bar: number, r: number) {
  const { win, template: t } = p;
  const key = JSON.stringify([
    p.width,
    p.height,
    win.x,
    win.y,
    win.w,
    win.h,
    r,
    bar,
    t.frame.chrome,
    p.brand.name,
    family(p),
  ]);
  const existing = decorations.get(destination);
  if (existing?.key === key) return existing.ctx.canvas;
  const ctx = existing?.ctx ?? layer(destination);
  const { canvas } = ctx;
  canvas.width = p.width;
  canvas.height = p.height;
  ctx.save();
  ctx.translate(win.x, win.y);
  rect(ctx, 0, -bar, win.w, win.h + bar, r);
  ctx.save();
  ctx.shadowColor = '#0004';
  ctx.shadowOffsetY = 28 * u;
  ctx.shadowBlur = 70 * u;
  ctx.fillStyle = 'white';
  ctx.fill();
  ctx.restore();
  ctx.strokeStyle = '#ffffff40';
  ctx.lineWidth = 2 * u;
  ctx.stroke();
  ctx.clip();
  if (bar) {
    ctx.fillStyle = t.frame.chrome === 'dark' ? '#24262c' : '#f5f5f7';
    ctx.fillRect(0, -bar, win.w, bar);
    for (const [i, color] of ['#ff6159', '#ffbe2f', '#27c840'].entries()) {
      ctx.fillStyle = color;
      ctx.beginPath();
      ctx.arc((24.5 + i * 21) * u, -bar / 2, 6.5 * u, 0, Math.PI * 2);
      ctx.fill();
    }
    rect(ctx, win.w * 0.29, -34 * u, win.w * 0.42, 26 * u, 6 * u);
    ctx.fillStyle = '#8882';
    ctx.fill();
    if (p.brand.name) {
      const label = fit(ctx, p, p.brand.name, win.w * 0.39, 24 * u, 16 * u, 400, 0);
      textBlock(ctx, label, win.w / 2, -(bar + label.height) / 2, '#80828a');
    }
  }
  ctx.restore();
  decorations.set(destination, { key, ctx });
  return canvas;
}

// A stationary camera often holds one sealed bitmap across several frames.
// Rasterize the scaled crop only once. A different ImageBitmap (including a
// full-resolution replacement of a proxy) always forces a fresh raster.
type Crop = { ctx: Context; source: ImageBitmap; key: string };
const crops = new WeakMap<Context, Crop>();
function product(
  ctx: Context,
  p: Plan,
  n: number,
  image: CanvasImageSource,
  tx: number,
  ty: number,
  w: number,
  h: number,
) {
  const { win, frames } = p;
  const frame = frames[n];
  const matches = (other: Frame | undefined) =>
    other &&
    !other.card &&
    frame.file === other.file &&
    other.camera.x === frame.camera.x &&
    other.camera.y === frame.camera.y &&
    other.camera.z === frame.camera.z;
  if (
    p.wholeDevice ||
    !(image instanceof ImageBitmap) ||
    (!matches(frames[n - 1]) && !matches(frames[n + 1]))
  ) {
    ctx.drawImage(image, tx, ty, w, h);
    return;
  }
  const left = Math.floor(win.x),
    top = Math.floor(win.y);
  const x = left - win.x,
    y = top - win.y;
  const width = Math.ceil(win.w - x),
    height = Math.ceil(win.h - y);
  const key = [width, height, x, y, tx, ty, w, h].join(',');
  const current = crops.get(ctx);
  if (current?.source === image && current.key === key) {
    ctx.drawImage(current.ctx.canvas, x, y);
    return;
  }
  const crop = current?.ctx ?? layer(ctx);
  const { canvas } = crop;
  if (canvas.width !== width || canvas.height !== height) {
    canvas.width = width;
    canvas.height = height;
  }
  crop.clearRect(0, 0, width, height);
  crop.imageSmoothingQuality = 'high';
  crop.drawImage(image, tx - x, ty - y, w, h);
  crops.set(ctx, { ctx: crop, source: image, key });
  ctx.drawImage(canvas, x, y);
}

let pointer: Path2D | undefined;
function application(
  ctx: Context,
  p: Plan,
  image: CanvasImageSource,
  n: number,
  u: number,
  accent: string,
) {
  const f = p.frames[n];
  const { win, template: t, vw, vh } = p;
  const bar = t.frame.style === 'browser' ? 42 * u : 0;
  const r = t.frame.radius * u;
  ctx.drawImage(decoration(ctx, p, u, bar, r), 0, 0);
  ctx.save();
  ctx.translate(win.x, win.y);
  rect(ctx, 0, -bar, win.w, win.h + bar, r);
  ctx.clip();
  if (bar) {
    ctx.beginPath();
    ctx.rect(0, 0, win.w, win.h);
    ctx.clip();
  }
  const { scale: s, x: tx, y: ty } = transform(p, f);
  product(ctx, p, n, image, tx, ty, vw * s, vh * s);
  if (f.cursor) {
    ctx.globalAlpha *= f.cursorOpacity ?? 1;
    ctx.translate(tx + f.cursor.x * s, ty + f.cursor.y * s);
    ctx.scale(u, u);
    if (f.pulse != null) {
      ctx.save();
      ctx.globalAlpha = bounded(1 - f.pulse);
      ctx.beginPath();
      ctx.arc(0, 0, 15 + 32 * f.pulse, 0, 2 * Math.PI);
      ctx.strokeStyle = ctx.fillStyle = accent;
      ctx.lineWidth = 4;
      ctx.stroke();
      ctx.globalAlpha *= 0.21;
      ctx.fill();
      ctx.restore();
    }
    if (t.frame.style === 'phone') {
      // A touch is visible only while a finger is on the display. Keep the
      // center translucent so it doesn't hide the control underneath it.
      ctx.globalAlpha = 0.88 * (1 - (f.pulse ?? 0));
      ctx.beginPath();
      ctx.arc(0, 0, 15, 0, Math.PI * 2);
      ctx.fillStyle = accent;
      ctx.strokeStyle = '#ffffff';
      ctx.shadowColor = '#11182766';
      ctx.shadowBlur = 8;
      ctx.lineWidth = 3;
      ctx.fill();
      ctx.stroke();
      ctx.restore();
      return;
    }
    pointer ??= new Path2D('M0 0 L0 29 L7 22 L13 34 L19 31 L13 19 L24 19 Z');
    ctx.lineWidth = 2.5;
    ctx.lineJoin = 'round';
    ctx.strokeStyle = '#fff';
    ctx.fillStyle = '#171820';
    ctx.shadowColor = '#0005';
    ctx.shadowOffsetX = u;
    ctx.shadowOffsetY = ctx.shadowBlur = 2 * u;
    ctx.stroke(pointer);
    ctx.fill(pointer);
  }
  ctx.restore();
}

function shortcut(ctx: Context, p: Plan, f: Frame, u: number) {
  if (!f.shortcut) return;
  // Use the margin outside the product. Captions own the lower margin.
  const above = !!f.caption;
  const bar = p.template.frame.style === 'browser' ? 42 * u : 0;
  const top = above ? (p.height > p.width ? p.height * 0.18 : 0) : p.win.y + p.win.h;
  const bottom = above ? p.win.y - bar : p.height - (p.brand.credit ? 52 * u : 0);
  const height = Math.min(48 * u, bottom - top - 10 * u);
  if (height < 28 * u) return;
  ctx.save();
  ctx.translate(p.width / 2, (bottom + top) / 2 + (1 - f.shortcut.alpha) * 4 * u);
  ctx.globalAlpha = f.shortcut.alpha;
  ctx.font = '620 ' + height * 0.54 + 'px "Walkthrough Inter", sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  const width = Math.max(height * 1.15, ctx.measureText(f.shortcut.label).width + height * 0.78);
  rect(ctx, -width / 2, -height / 2, width, height, 0.23 * height);
  ctx.fillStyle = '#14151de8';
  ctx.fill();
  ctx.strokeStyle = '#ffffff4d';
  ctx.lineWidth = 1.5 * u;
  ctx.stroke();
  ctx.fillStyle = '#ffffff';
  ctx.fillText(f.shortcut.label, 0, u);
  ctx.restore();
}

function caption(ctx: Context, p: Plan, n: number, u: number, accent: string) {
  const { width: w, height: h, template: t, win } = p;
  const text = p.frames[n].caption;
  if (!text) return;
  let count = 1;
  while (count < 6 && p.frames[n - count]?.caption === text) count++;
  const fade = count / 6;
  const gap = h - win.y - win.h - (p.wholeDevice ? 30 * u : 0);
  const anchor = h - gap + Math.max(20 * u, gap * 0.1);
  const top = anchor + (1 - fade) * 10 * u;
  const block = fit(
    ctx,
    p,
    text,
    w * 0.9,
    h - anchor - (p.brand.credit ? 52 : 22) * u,
    (h > w ? 50 : 39) * u,
    650,
    -0.018,
    0.68,
  );
  if (block.size / u < (h > w ? 33 : 24) || block.lines.length > 3)
    typographyIssue(p, 'Step ' + (p.frames[n].step + 1) + ' — shorten the caption or split the shot');
  const bw = block.width + block.size * 1.36,
    bh = block.height + block.size * 0.68;
  const social = t.id === 'social-vertical';
  const dark = t.colors.text.toLowerCase().startsWith('#f') || t.id === 'dark-devtool';
  ctx.save();
  ctx.globalAlpha = fade;
  rect(ctx, (w - bw) / 2, top, bw, bh, 0.66 * block.size);
  ctx.fillStyle = social ? accent : dark ? '#070a13e3' : '#fffffff0';
  ctx.fill();
  textBlock(ctx, block, w / 2, top + 0.34 * block.size, social || !dark ? '#14151b' : 'white');
  ctx.restore();
}

function logo(ctx: Context, p: Plan, src: CanvasImageSource, n: number, u: number, alpha: number) {
  const { width: w, height: h, frames } = p;
  const { card, step } = frames[n];
  const opts = p.brand.logo || {};
  const name = step >= 0 ? 'scene' : n < frames.length / 2 ? 'intro' : 'outro';
  if (card ? !(opts.cards || ['intro', 'outro']).includes(name) : opts.watermark === false) return;
  const source = src as HTMLImageElement;
  const ratio = (source.naturalWidth || source.width) / (source.naturalHeight || source.height);
  const height = Math.min(
    1080 * u * (card ? (opts.cardScale ?? 0.1) : (opts.watermarkScale ?? 0.047)),
    (card ? w * 0.4 : w * 0.18) / ratio,
  );
  const width = height * ratio;
  const corner = opts.watermarkPosition || 'top-right';
  const x = card ? (w - width) / 2 : corner.endsWith('right') ? w - width - 24 * u : 24 * u;
  const y = card ? h * 0.16 : corner.startsWith('bottom') ? h - height - 20 * u : 20 * u;
  ctx.globalAlpha = card ? alpha : (opts.watermarkOpacity ?? 0.9);
  ctx.drawImage(src, x, y, width, height);
}

/** Identical logical coordinates for export and review. Decode assets before calling. */
export function drawFrame(ctx: Context, p: Plan, assets: LoadedAssets, n: number): void {
  const f = p.frames[n];
  if (!f) throw RangeError('Frame outside plan');
  if (p.studio) return drawStudio(ctx,p,n,p.studio);
  if (!f.card && !assets.image) throw Error('Missing source image at frame ' + n);
  const u = Math.min(p.width, p.height) / 1080;
  const accent = p.brand.primaryColor || p.template.colors.accent;
  const alpha = f.card ? Math.min(bounded(f.card.u / 0.16), bounded((1 - f.card.u) / 0.13)) : 1;
  ctx.save();
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  // Do not resample a moving background underneath the opaque app window.
  // An integer inset keeps every subpixel of the rounded corners and shadow.
  if (!f.card) {
    const box = p.wholeDevice ? phoneWindow(p, f.camera) : p.win,
      padding = Math.ceil(p.template.frame.radius * u) + 2;
    ctx.save();
    ctx.beginPath();
    ctx.rect(0, 0, p.width, p.height);
    ctx.rect(
      Math.floor(box.x) + padding,
      Math.floor(box.y) + padding,
      box.w - 2 * padding,
      box.h - 2 * padding,
    );
    ctx.clip('evenodd');
    background(ctx, p, n / p.fps);
    ctx.restore();
  } else background(ctx, p, n / p.fps);
  if (f.card) card(ctx, p, f, u, alpha);
  else {
    if (p.height > p.width && p.template.frame.style !== 'phone') {
      const name = fit(
        ctx,
        p,
        p.brand.name || p.template.name,
        p.width * 0.88,
        p.height * 0.09,
        53 * u,
        700,
        -0.01,
      );
      textBlock(ctx, name, p.width / 2, p.height * 0.08, p.template.colors.text);
    }
    if (p.wholeDevice) {
      const box = phoneWindow(p, f.camera);
      ctx.save();
      ctx.translate(box.x, box.y);
      ctx.scale(f.camera.z, f.camera.z);
      ctx.translate(-p.win.x, -p.win.y);
    }
    application(ctx, p, assets.image!, n, u, accent);
    if (p.wholeDevice) ctx.restore();
    caption(ctx, p, n, u, accent);
    shortcut(ctx, p, f, u);
  }
  if (assets.logo) logo(ctx, p, assets.logo, n, u, alpha);
  const remaining = (p.frames.length - n) / p.fps;
  if (p.brand.credit === true && remaining < Math.min(2, p.frames.length / (2 * p.fps))) {
    const label = fit(
      ctx,
      p,
      ({ en: 'Made with', 'zh-CN': '制作工具', ja: '制作ツール', de: 'Erstellt mit' }[p.locale ?? 'en'] || 'Made with') + ' walkthrough-video',
      p.width * 0.75,
      26 * u,
      18 * u,
      550,
      0,
    );
    ctx.globalAlpha = 0.78 * bounded((2 - remaining) / 0.18);
    textBlock(ctx, label, p.width / 2, p.height - 29 * u, p.template.colors.text);
  }
  ctx.restore();
}
