import path from 'node:path';
import fs from 'node:fs';
import { hash, tool, read, mkdir, type Timeline } from './common.ts';
import { seal } from './source.ts';

// Migrate into a separate project. Legacy coordinates are CSS pixels multiplied by the old injected zoom.
export async function loadSource(from: string, out: string) {
  const tl = read(path.join(from, 'timeline.json'));
  if (Array.isArray(tl.frames) && tl.captureId) return { tl: tl as Timeline, dir: from };
  const raw = path.join(from, 'raw.webm');
  if (!fs.existsSync(raw)) throw Error('Missing V1 raw.webm or sealed V2 source');
  const key = hash(JSON.stringify(tl) + fs.statSync(raw).mtimeMs + from).slice(0, 24);
  const dir = path.join(out, '.migration-' + key),
    cached = path.join(dir, 'timeline.json');
  if (fs.existsSync(cached)) return { tl: read(cached) as Timeline, dir };
  const priv = mkdir(path.join(dir, 'private'));
  const probe = JSON.parse(
    tool('ffprobe', [
      '-v',
      'error',
      '-select_streams',
      'v:0',
      '-show_entries',
      'stream=width,height:frame=pts_time',
      '-of',
      'json',
      raw,
    ]),
  );
  tl.capture = probe.streams[0];
  tl.viewport = tl.capture;
  tl.mode = 'legacy';
  tl.captureId = key;
  tl.calibration = { source: 'legacy webm' };
  tl.warnings = ['Imported V1 metadata: inferred timing and subjects. Review before sharing.'];
  tl.frames = probe.frames.map((f: any, idx: number) => ({
    idx,
    file: idx + '.png',
    t: Number(f.pts_time),
  }));
  for (const e of tl.events) {
    if (e.step == null) e.step = tl.steps.findLast((s: any) => s.t <= e.t + 0.00001)?.i ?? 0;
  }
  for (const s of tl.steps) s.id = 'v1-' + s.i;
  tl.privacy ??= { enabled: false, samples: [] };
  tool('ffmpeg', [
    '-v',
    'error',
    '-i',
    raw,
    '-vsync',
    '0',
    '-start_number',
    '0',
    path.join(priv, '%d.png'),
  ]);
  await seal(dir, tl);
  return { tl: tl as Timeline, dir };
}
