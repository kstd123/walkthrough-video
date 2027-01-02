import fs from 'node:fs';
import path from 'node:path';
import { createHash, randomUUID } from 'node:crypto';
export { native, status, nativeAvailable, pickMode } from './native.ts';
export const root = path.resolve(import.meta.dirname, '..');
export const read = (file: string) => JSON.parse(fs.readFileSync(file, 'utf8'));
export function save(file: string, value: unknown) {
  const tmp = file + '.' + randomUUID() + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(value, null, 2) + '\n', { mode: 0o600 });
  fs.renameSync(tmp, file);
}
export function hash(b: string | Buffer) {
  return createHash('sha256').update(b).digest('hex');
}
export function mkdir(dir: string) {
  fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
  return dir;
}
export type Mode = 'native' | 'standard';
export type Options = Record<string, any>;
export type Box = { x: number; y: number; w: number; h: number };
export type Sample = { t: number; file: string; idx: number; hd?: boolean; imageId?: number };
export type Point = { x: number; y: number };
export type Ev = {
  type: string;
  t: number;
  step: number;
  box?: Box;
  context?: Box;
  subject?: string;
  fontSize?: number;
  zoom?: number | boolean;
  kind?: string;
  x?: number;
  y?: number;
  text?: string;
  state?: string;
  title?: string;
  subtitle?: string;
  playbackRate?: number;
  confidence?: string;
  match?: 'exact' | 'fragment' | 'selector';
  field?: Box;
};
export type Step = {
  i: number;
  id: string;
  action: string;
  t: number;
  end: number;
  ok: boolean;
  error?: string;
  readHoldMs?: number;
};
export type Timeline = {
  viewport: { width: number; height: number };
  capture: { width: number; height: number };
  captureId: string;
  mode: Mode | 'legacy' | 'mobile';
  warnings: string[];
  duration: number;
  frames: Sample[];
  steps: Step[];
  events: Ev[];
  meta: Options;
  calibration: Options;
  privacy: { enabled: boolean; samples: { t: number; boxes: Box[] }[] };
};
export { clamp, round, finite } from './math.ts';
export const wait = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));
