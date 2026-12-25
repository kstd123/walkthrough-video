import fs from 'node:fs';
import path from 'node:path';
import { imageSize } from 'image-size';
import { read, type Timeline } from './common.ts';

export function safeMedia(dir: string, name: string) {
  if (!/^\d+\.(jpg|png)$/.test(name)) throw Error('Invalid media reference');
  const file = path.join(dir, 'safe', name);
  if (
    !fs.lstatSync(file).isFile() ||
    fs.realpathSync(file) !== path.join(fs.realpathSync(dir), 'safe', name)
  )
    throw Error('Invalid safe media path');
  return file;
}
export function logoBytes(file: string) {
  const stat = fs.statSync(file);
  if (!stat.isFile() || stat.size > 16 * 1024 * 1024) throw Error('Expected a logo under 16 MiB');
  const data = fs.readFileSync(file);
  const { type, width, height } = imageSize(data);
  if (!type || !['png', 'jpg', 'webp'].includes(type) || width * height > 32_000_000)
    throw Error('Expected PNG, JPEG or WebP logo');
  return data;
}
export function loadSource(dir: string) {
  const tl = read(path.join(dir, 'timeline.json')) as Timeline;
  if (!tl.captureId || !tl.frames?.length || !['standard', 'native', 'mobile'].includes(tl.mode))
    throw Error(
      'Expected a sealed capture from V2 or newer. Use the archived V2 release to migrate older footage.',
    );
  if (tl.steps.some((s) => !s.ok)) throw Error('Incomplete capture');
  for (const name of new Set(tl.frames.map((f) => f.file))) safeMedia(dir, name);
  return { tl, dir };
}
