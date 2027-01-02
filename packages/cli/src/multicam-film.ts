import type { Box, Sample, Point } from './common.ts';
import { drawFrame } from './canvas-film.ts';
import type { Plan } from './plan.ts';
import {
  sample, primaryAt, receiverAt, project, ramp, stage, type Layout, type Schedule, type View,
} from './multicam-layout.ts';

export type Receiver = View & {
  samples: Pick<Sample, 'file' | 't'>[];
  offset: number;
  box: Box;
  response: number;
  taps: (Point & { t: number })[];
  details: { action: number; response: number; box: Box }[];
  native: boolean;
  label: string;
};
export type MultiJob = {
  primary: Plan;
  label: string;
  trigger: number;
  schedule: Schedule;
  layout: Layout;
  receivers: Receiver[];
};
type Read = (name: string) => Promise<ImageBitmap>;
type Canvas = CanvasRenderingContext2D;

async function proof(r: Receiver, trigger: number, read: Read,
  response = r.response, box = r.box) {
  const before = sample(r, trigger - r.offset - 0.00001);
  const tap = r.taps.find(tap => tap.t > response)?.t ?? Infinity;
  const end = Math.min(response + 0.24, tap - 0.00001);
  const after = sample(r, end);
  if (before.file === after.file || after.t + r.offset < trigger)
    throw Error('No new receiver pixels between the trigger and the asserted result');
  const canvas = document.createElement('canvas');
  canvas.width = 160;
  canvas.height = 96;
  const c = canvas.getContext('2d', { alpha: false, willReadFrequently: true })!;
  c.imageSmoothingEnabled = false;
  const pixels = async (file: string) => {
    const source = await read(file);
    const b = project(r, { x: 0, y: 0, w: source.width, h: source.height }, box);
    c.drawImage(source, b.x, b.y, b.w, b.h, 0, 0, canvas.width, canvas.height);
    return c.getImageData(0, 0, canvas.width, canvas.height).data;
  };
  const a = await pixels(before.file), b = await pixels(after.file);
  let changed = 0;
  for (let i = 0; i < a.length; i += 4)
    if (Math.max(...[0, 1, 2].map(j => Math.abs(a[i + j] - b[i + j]))) >= 24) changed++;
  if (changed < 20) throw Error('The confirmed region has no visible change on a receiving screen');
  return { before: before.t, after: after.t, changed, sampled: a.length / 4 };
}

function label(c: Canvas, win: Box, text: string, opacity: number, color: string, bar = 0) {
  if (opacity <= 0) return;
  c.save();
  c.globalAlpha = opacity;
  c.font = '620 25px "Walkthrough Inter", sans-serif';
  c.fillStyle = color;
  c.textAlign = 'center';
  c.textBaseline = 'middle';
  c.fillText(text, win.x + win.w / 2, win.y - bar - 41, win.w);
  c.restore();
}

function drawReceiver(
  c: Canvas, r: Receiver, win: Box, image: Box, src: ImageBitmap, pulse: number,
  touch: (Point & { age: number }) | undefined,
) {
  const radius = r.native ? Math.min(win.w, win.h) * 0.105 : 18;
  c.save();
  c.beginPath();
  c.roundRect(win.x, win.y, win.w, win.h, radius);
  c.fillStyle = '#111219';
  c.shadowColor = '#0007';
  c.shadowBlur = 36;
  c.shadowOffsetY = 18;
  c.fill();
  c.shadowColor = 'transparent';
  c.lineWidth = r.native ? 15 : 4;
  c.strokeStyle = '#86889b';
  c.stroke();
  c.lineWidth *= 0.74;
  c.strokeStyle = '#14151d';
  c.stroke();
  c.clip();
  c.drawImage(src, image.x, image.y, image.w, image.h);
  if (pulse > 0 && pulse < 1) {
    const b = project(r, image, r.box);
    const space = 6 + 5 * pulse, lo = Math.max(b.x - space, win.x + 3), top = Math.max(b.y - space, win.y + 3);
    c.globalAlpha = Math.sin(Math.PI * pulse) ** 0.75;
    c.beginPath();
    c.roundRect(lo, top, Math.min(b.x + b.w + space, win.x + win.w - 3) - lo,
      Math.min(b.y + b.h + space, win.y + win.h - 3) - top, 10);
    c.lineWidth = 5;
    c.strokeStyle = '#ffffffb0';
    c.stroke();
    c.lineWidth = 3;
    c.strokeStyle = '#7063ff';
    c.stroke();
  }
  if (touch) {
    const xy = project(r, image, { ...touch, w: 0, h: 0 });
    c.globalAlpha = 1 - touch.age;
    c.beginPath();
    c.arc(xy.x, xy.y, 12 + 32 * touch.age, 0, Math.PI * 2);
    c.lineWidth = 3;
    c.fillStyle = '#796aff55';
    c.strokeStyle = '#796aff';
    c.fill();
    c.stroke();
  }
  c.restore();
}

export async function paintMulticam(
  job: MultiJob, read: Read, send: (name: string, b: Blob) => Promise<void>,
) {
  const { primary: p, receivers, schedule: s, layout } = job;
  const canvas = document.createElement('canvas');
  canvas.width = p.width;
  canvas.height = p.height;
  const c = canvas.getContext('2d', { alpha: false, willReadFrequently: true })!;
  c.imageSmoothingQuality = 'high';
  // Bounded to one current bitmap per stream, even for long native takes.
  const cache = new Map<number, { name: string; img: ImageBitmap }>();
  const bitmap = async (index: number, name: string) => {
    const prev = cache.get(index);
    if (prev?.name === name) return prev.img;
    prev?.img.close();
    const img = await read('source/' + index + '/' + name);
    cache.set(index, { name, img });
    return img;
  };
  try {
    const receipts = await Promise.all(receivers.map(async (r, i) => {
      const read = (name: string) => bitmap(i + 1, name);
      const first = await proof(r, job.trigger, read);
      const details = [];
      for (const d of r.details) details.push(await proof(r, d.action + r.offset, read, d.response, d.box));
      return { ...first, details };
    }));
    const files: string[] = [];
    const { frames } = p;
    const color = p.template.colors.text;
    const bar = p.template.frame.style === 'browser' ? 42 : 0;
    let previous = '';
    for (let n = 0; n < s.frames; n++) {
      const t = n / s.fps;
      const [hero, ...wins] = stage(layout, s, t);
      const { index, f } = primaryAt(p, s, t);
      const source = frames[index];
      const close = ramp(s.returnStart, s.returnEnd, t);
      const layers = wins.map((win, i) => win.x >= p.width + 70 ? undefined :
        receiverAt(receivers[i], s, win, t));
      const key = JSON.stringify([hero, f.file, f.camera, f.cursor, f.cursorOpacity, f.pulse, f.shortcut, layers, close,
        ['mesh', 'blobs'].includes(p.template.background.type) ? n : null]);
      if (key === previous) {
        files.push(files.at(-1)!);
        continue;
      }
      previous = key;
      p.win = hero;
      // Draw just one primary frame so the product cache cannot mistake a
      // moving window for a static crop. Retain the original until the next tick.
      frames[index] = f;
      drawFrame(c, p, { image: await bitmap(0, f.file) }, index);
      frames[index] = source;
      label(c, hero, job.label, close, color, bar);
      const images = await Promise.all(layers.map((a, i) => a && bitmap(i + 1, a.file)));
      for (const [i, a] of layers.entries()) {
        if (!a) continue;
        const r = receivers[i];
        drawReceiver(c, r, a.win, a.image, images[i]!, a.pulse, a.touch);
        label(c, a.win, r.label, 1, color);
      }
      const jpeg = await new Promise<Blob | null>(resolve => canvas.toBlob(resolve, 'image/jpeg', 0.99));
      if (!jpeg) throw Error('Cannot export composite frame');
      const name = String(n).padStart(6, '0') + '.jpg';
      await send(name, jpeg);
      files.push(name);
    }
    return { files, receipts };
  } finally {
    for (const { img } of cache.values()) img.close();
  }
}
