import { GIFEncoder, applyPalette, quantize } from 'gifenc';
import { sizeBudget } from './codec-policy.ts';
import type { Plan } from './plan.ts';

const cacheBytes = 32 * 1024 * 1024;
const ladder = [
  // Width ratio, sampling stride at 12 fps, palette size, WebP quality.
  [1, 1, 128, 0.84],
  [0.8, 1, 96, 0.7],
  [0.72, 2, 64, 0.6],
  [0.56, 2, 48, 0.45],
  [0.42, 3, 32, 0.34],
  [0.34, 4, 16, 0.26],
] as const;

type Frame = { blob: Blob; n: number };
type Kind = 'webp' | 'gif';
const le24 = (n: number) => [n & 255, (n >>> 8) & 255, (n >>> 16) & 255];
const le32 = (n: number) => [...le24(n), (n >>> 24) & 255];

// Opaque canvas exports contain one VP8 or VP8L chunk. Discard still-image metadata
// (e.g. a browser's ICC profile) instead of embedding complete RIFF files in ANMF.
async function frameChunk(blob: Blob, w: number, h: number, delay: number) {
  const src = new Uint8Array(await blob.arrayBuffer());
  const view = new DataView(src.buffer);
  const tag = (i: number) => view.getUint32(i);
  if (tag(0) !== 0x52494646 || tag(8) !== 0x57454250) throw Error('Invalid WebP still');
  for (let pos = 12; pos + 8 <= src.length; ) {
    const len = view.getUint32(pos + 4, true);
    const next = pos + 8 + len + (len % 2);
    if (next > src.length) break;
    if (tag(pos) === 0x56503820 || tag(pos) === 0x5650384c) {
      const header = new Uint8Array([
        65,
        78,
        77,
        70,
        ...le32(16 + next - pos),
        0,
        0,
        0,
        0,
        0,
        0,
        ...le24(w - 1),
        ...le24(h - 1),
        ...le24(delay),
        2,
      ]);
      return [header, src.subarray(pos, next)];
    }
    pos = next;
  }
  throw Error('Browser did not provide an opaque VP8 image');
}

function webp(canvas: HTMLCanvasElement, quality: number): Promise<Blob> {
  return new Promise((resolve, reject) =>
    canvas.toBlob(
      (b) => (b?.type === 'image/webp' ? resolve(b) : reject(Error('WebP encoder unavailable'))),
      'image/webp',
      quality,
    ),
  );
}

async function compress(
  kind: Kind,
  frames: Frame[],
  total: number,
  fps: number,
  width: number,
  height: number,
  budget: number,
) {
  const canvas = document.createElement('canvas');
  const ctx = canvas.getContext('2d', { alpha: false, willReadFrequently: true })!;
  for (const [scale, step, colors, quality] of ladder) {
    const w = (canvas.width = Math.max(1, Math.round(width * scale)));
    const h = (canvas.height = Math.max(1, Math.round(height * scale)));
    ctx.imageSmoothingQuality = 'high';
    const gif = kind === 'gif' ? GIFEncoder() : null;
    const chunks: Uint8Array[] = [];
    let bytes = 44;
    const unit = gif ? 100 : 1000;
    const at = (i: number) => Math.round(((frames[i]?.n ?? total) * unit) / fps);
    for (let i = 0; i < frames.length; i += step) {
      const delay = at(i + step) - at(i);
      let { blob } = frames[i];
      if (gif || scale !== 1) {
        const image = await createImageBitmap(blob);
        try {
          ctx.drawImage(image, 0, 0, w, h);
        } finally {
          image.close();
        }
      }
      if (gif) {
        if (delay > 0xffff) throw Error('Animation too long for GIF frame delay');
        const rgba = ctx.getImageData(0, 0, w, h).data;
        const palette = quantize(rgba, colors, { format: 'rgb444' });
        gif.writeFrame(applyPalette(rgba, palette, 'rgb444'), w, h, {
          palette,
          delay: delay * 10,
          repeat: 0,
        });
        bytes = gif.bytesView().length + 1;
      } else {
        if (delay > 0xffffff) throw Error('Animation too long for WebP frame delay');
        if (scale !== 1) blob = await webp(canvas, quality);
        for (const chunk of await frameChunk(blob, w, h, delay)) {
          bytes += chunk.length;
          chunks.push(chunk);
        }
      }
      if (bytes > budget) break;
    }
    if (bytes > budget) continue;
    if (gif) {
      gif.finish();
      return gif.bytesView();
    }
    const result = new Uint8Array(bytes);
    result.set([
      82,
      73,
      70,
      70,
      ...le32(bytes - 8),
      87,
      69,
      66,
      80, // RIFF / WEBP
      86,
      80,
      56,
      88,
      ...le32(10),
      2,
      0,
      0,
      0,
      ...le24(w - 1),
      ...le24(h - 1), // VP8X, animation
      65,
      78,
      73,
      77,
      ...le32(6),
      0,
      0,
      0,
      255,
      0,
      0, // ANIM, loop forever
    ]);
    let pos = 44;
    for (const chunk of chunks) {
      result.set(chunk, pos);
      pos += chunk.length;
    }
    return result;
  }
  throw Error(
    kind.toUpperCase() + ' cannot fit ' + budget + ' bytes. Increase --max-size or shorten the clip.',
  );
}

/** Feed decoded frames in presentation order. Only compressed thumbnails survive the callback. */
export function animator(
  p: Plan,
  opts: { gif?: boolean; webp?: boolean; 'max-size'?: string },
  send: (kind: Kind, data: Uint8Array) => Promise<void>,
) {
  const budget = sizeBudget(opts['max-size'], cacheBytes);
  const kinds = (['gif', 'webp'] as const).filter((k) => opts[k]);
  if (!kinds.length) return { async frame(_c: HTMLCanvasElement, _n: number) {}, async finish() {} };
  const target = document.createElement('canvas');
  const width = (target.width = Math.min(p.width, p.height > p.width ? 300 : 440));
  const height = (target.height = Math.max(1, Math.round((width * p.height) / p.width)));
  const ctx = target.getContext('2d', { alpha: false, willReadFrequently: true })!;
  ctx.imageSmoothingQuality = 'high';
  let queue: Frame[] = [],
    bytes = 0,
    stride = 1,
    next = 0;
  return {
    async frame(canvas: HTMLCanvasElement, n: number) {
      if (n !== Math.round((next * p.fps) / 12)) return;
      ctx.drawImage(canvas, 0, 0, width, height);
      const blob = await webp(target, ladder[0][3]);
      queue.push({ blob, n });
      bytes += blob.size;
      // A very long take can outgrow the cache even with compressed frames. Halve cadence
      // consistently across past and future frames while retaining absolute timestamps.
      if (bytes > cacheBytes || queue.length > 4096) {
        queue = queue.filter((_, i) => !(i % 2));
        bytes = queue.reduce((sum, item) => sum + item.blob.size, 0);
        stride *= 2;
      }
      next = queue.length * stride;
    },
    async finish() {
      if (!queue.length) throw Error('No decoded images for animation');
      try {
        for (const kind of kinds) {
          const bytes = await compress(kind, queue, p.frames.length, p.fps, width, height, budget);
          await send(kind, bytes);
        }
      } finally {
        queue.length = 0;
        target.width = target.height = 0;
      }
    },
  };
}
