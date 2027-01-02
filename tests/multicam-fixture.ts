import fs from 'node:fs';
import path from 'node:path';
import { PNG } from 'pngjs';
import { randomUUID } from 'node:crypto';
import { mkdir, type Timeline } from '../packages/cli/src/common.ts';
import { seal } from '../packages/cli/src/source.ts';
import type { MultiTrack } from '../packages/cli/src/multicam.ts';

// Purely geometric frames. No app, product name, site or adapter.
export async function fixture(out: string, kind: MultiTrack['platform'], primary = false, changed = true) {
  const dir = fs.mkdtempSync(path.join(out, 'track-'));
  const raw = mkdir(path.join(dir, 'private'));
  const width = primary ? 1280 : 390, height = primary ? 800 : 812;
  const box = { x: 56, y: 170, w: 214, h: 55 };
  const detail = { ...box, y: 420 };
  const capture = { width: width * 2, height: height * 2 };
  const tl: Timeline = {
    mode: kind === 'web' ? 'standard' : 'mobile', captureId: randomUUID(), duration: 4.1,
    calibration: { epochMs: primary ? 100000 : 99500, platform: kind, physical: false },
    viewport: { width, height }, capture, warnings: [], meta: { lang: 'en', directed: primary },
    steps: [{ action: primary ? 'click' : 'wait', i: 0, id: 'input', t: 0, end: 4.1, ok: true }],
    events: primary ? [
      { type: 'focus', step: 0, t: 0.1, box },
      { type: 'cursor', step: 0, t: 1.4, x: 105, y: 200 },
      { type: 'click', step: 0, t: 1.4, x: 105, y: 200, box },
      { type: 'result', step: 0, t: 1.7, box },
    ] : [
      { type: 'result', step: 0, t: 2.1, box },
      { type: 'focus', step: 1, t: 2.2, box },
      { type: 'click', step: 1, t: 2.5, x: 140, y: 200 },
      { type: 'result', step: 1, t: 2.9, box: detail },
    ],
    privacy: { enabled: true, samples: Array.from({ length: 10 }, (_, i) => ({ t: i / 2, boxes: [] })) },
    frames: (primary ? [0, 1.45] : [0, 2.07, 2.86]).map((t, idx) => ({ idx, t, file: idx + '.png' })),
  };
  for (const { file, idx } of tl.frames) {
    const img = new PNG(capture);
    for (let i = 0; i < img.data.length; i += 4) {
      const x = i / 4 % img.width / 2, y = Math.floor(i / 4 / img.width) / 2;
      const inside = x >= box.x && x < box.x + box.w &&
        ((y >= box.y && y < box.y + box.h) || (idx === 2 && y >= detail.y && y < detail.y + detail.h));
      const color = inside && idx && changed ? (x % 62 > 35 ? 0xa3d5ffff : 0x122559ff)
        : y < 60 ? 0x235589ff : y % 84 < 5 ? 0xabbceeff : 0xf5f7ffff;
      img.data.writeUInt32BE(color, i);
    }
    fs.writeFileSync(path.join(raw, file), PNG.sync.write(img));
  }
  await seal(dir, tl);
  return { dir, platform: kind };
}
