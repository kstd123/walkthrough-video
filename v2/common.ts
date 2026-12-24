import fs from 'node:fs';
import path from 'node:path';
import { createHash, randomUUID } from 'node:crypto';
import { spawnSync } from 'node:child_process';
export const root = path.resolve(import.meta.dirname, '..');
export const native = path.join(root, 'bin/wv-capture');
export const toolsDir = path.join(root, 'node_modules/@remotion/compositor-darwin-arm64');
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
export function tool(name: string, args: string[], config: Record<string, unknown> = {}) {
  const res = spawnSync(path.join(toolsDir, name), args, {
    cwd: toolsDir,
    encoding: 'utf8',
    maxBuffer: 64 * 1024 * 1024,
    ...config,
  });
  if (res.error || res.status !== 0)
    throw Error(res.error?.message || res.stderr?.slice(-900) || name + ' failed');
  return res.stdout;
}
export type Mode = 'native' | 'standard';
export type Options = Record<string, any>;
export type Box = { x: number; y: number; w: number; h: number };
export type Sample = { t: number; file: string; idx: number; hd?: boolean };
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
};
export type Step = {
  i: number;
  id: string;
  action: string;
  t: number;
  end: number;
  ok: boolean;
  error?: string;
};
export type Timeline = {
  viewport: { width: number; height: number };
  capture: { width: number; height: number };
  captureId: string;
  mode: Mode | 'legacy';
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
export function pickMode(
  request: string,
  status: { metal?: boolean; permission?: boolean; displays?: number },
) {
  if (!['native', 'standard', 'auto'].includes(request))
    throw Error('Use --mode auto, native or standard');
  const ready = status.permission && status.metal && status.displays !== 0;
  if (request === 'native' && status.permission && status.displays === 0)
    throw Error('No active display. Wake the Mac or select --mode standard.');
  if (request === 'native' && !ready)
    throw Error(
      'Native capture requires the Swift helper, Metal and Screen Recording permission. Run walkthrough doctor, then walkthrough authorize or explicitly select --mode standard.',
    );
  return (request === 'standard' || !ready ? 'standard' : 'native') as Mode;
}
export function status() {
  if (!fs.existsSync(native)) return { permission: false, metal: false, helper: false };
  const res = spawnSync(native, ['status'], { encoding: 'utf8', timeout: 5000 });
  return res.status === 0
    ? { helper: true, ...JSON.parse(res.stdout) }
    : { permission: false, metal: false, helper: false };
}
