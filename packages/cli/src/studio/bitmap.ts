import { PNG } from 'pngjs';
import type { Snapshot } from './snapshot.ts';
export function bitmap(s: Snapshot, file: string) {
  const bytes = s.raster(file);
  if (
    !bytes ||
    bytes.length < 32 ||
    bytes.toString('ascii', 1, 4) !== 'PNG' ||
    bytes.readUInt32BE(16) > 1024 ||
    bytes.readUInt32BE(20) > 1024
  )
    throw Error('Expected a local PNG up to 1024 × 1024');
  const { data, width: w, height: h } = PNG.sync.read(bytes);
  return { w, h, rgba: data.toString('base64') };
}
