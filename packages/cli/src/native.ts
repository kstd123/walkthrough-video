import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { createRequire } from 'node:module';
import { spawnSync } from 'node:child_process';

export type NativeStatus = {
  helper: boolean;
  backend: 'sck' | 'wgc' | 'none';
  permission: boolean;
  displays: number;
  graphics: boolean;
  metal: boolean;
  reason?: string;
};

export function capturePackage(platform: string = process.platform, arch: string = process.arch) {
  const key = platform + '-' + arch;
  return ['darwin-arm64', 'darwin-x64', 'win32-x64'].includes(key)
    ? '@walkthrough-video/capture-' + key
    : undefined;
}

const selected = capturePackage();
const windows = process.platform === 'win32';
const backend = !selected ? 'none' : windows ? 'wgc' : 'sck';
const binary = windows ? 'wv-capture.exe' : 'wv-capture';

function executable(file: string): string {
  if (!path.isAbsolute(file)) return '';
  try {
    fs.accessSync(file, fs.constants.X_OK);
    return fs.statSync(file).isFile() ? file : '';
  } catch {
    return '';
  }
}

// Resolve relative to this package only. Never search PATH or the project being recorded.
function locate() {
  if (!selected) return '';
  if (process.env.WV_NATIVE_HELPER) return executable(process.env.WV_NATIVE_HELPER);
  const here = path.dirname(import.meta.dirname);
  const local = path.basename(here) === 'cli' && path.basename(path.dirname(here)) === 'packages';
  if (local) {
    const built = executable(path.join(here, '..', selected.split('/')[1], 'bin', binary));
    if (built) return built;
  }
  try {
    const resolve = createRequire(import.meta.url).resolve;
    const manifest = resolve(selected + '/package.json');
    const meta = JSON.parse(fs.readFileSync(manifest, 'utf8'));
    const pkg = JSON.parse(fs.readFileSync(path.join(here, 'package.json'), 'utf8'));
    if (meta.name !== selected || meta.version !== pkg.version) return '';
    return executable(path.join(path.dirname(manifest), 'bin', binary));
  } catch {
    return '';
  }
}

export const native = locate();

export function status(): NativeStatus {
  const missing = (reason: string): NativeStatus => ({
    helper: false, permission: false, metal: false, graphics: false, displays: 0, backend, reason,
  });
  if (!selected) return missing('No native window capture backend for this platform.');
  if (backend === 'sck' && Number(os.release().split('.')[0]) < 24)
    return missing('Native window capture needs macOS 15 or later.');
  if (!native) return missing('Optional capture helper not installed: ' + selected);
  const result = spawnSync(native, ['status'], {
    encoding: 'utf8', timeout: 5000, maxBuffer: 4096, windowsHide: true,
  });
  if (result.status !== 0) return missing('Capture helper could not start or timed out.');
  try {
    const raw = JSON.parse(result.stdout);
    if (typeof raw.permission !== 'boolean' || !Number.isSafeInteger(raw.displays) ||
        raw.displays < 0 || typeof (raw.graphics ?? raw.metal) !== 'boolean')
      throw Error('Unexpected capture status');
    const graphics = raw.graphics ?? raw.metal;
    const reason = !graphics
      ? windows ? 'Windows Graphics Capture or Direct3D 11 unavailable.' : 'Metal unavailable.'
      : !raw.permission
        ? windows ? 'Window capture unavailable in this session.' : 'Screen Recording permission not granted.'
        : !raw.displays ? 'No active display.' : undefined;
    return {
      backend, helper: true, permission: raw.permission, metal: raw.metal === true,
      graphics, displays: raw.displays, reason,
    };
  } catch {
    return missing('Invalid capture helper status.');
  }
}

function ready(info: Partial<NativeStatus>) {
  return info.helper !== false && info.permission && (info.graphics ?? info.metal) && info.displays !== 0;
}

export function nativeAvailable() {
  return !!ready(status());
}

export function pickMode(request: string, info: Partial<NativeStatus>): 'native' | 'standard' {
  if (!['native', 'standard', 'auto'].includes(request))
    throw Error('Use --mode auto, native or standard');
  if (request === 'standard') return 'standard';
  if (ready(info)) return 'native';
  if (request === 'native') {
    const why = info.reason || (info.displays === 0 ? 'No active display.' : 'Native capture unavailable.');
    throw Error(why + ' Run walkthrough doctor or select --mode standard.');
  }
  return 'standard';
}
