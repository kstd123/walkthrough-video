import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { type Box, type Options, hash, mkdir } from '../common.ts';
import type { Platform, Story } from './plan.ts';

export type Device = { id: string; platform: Platform; physical: boolean; state: string; name?: string };
export type Session = {
  device: Device;
  app: string;
  story: Story;
  work: string;
  signal: AbortSignal;
  team?: string;
  runner?: string;
  observe?: { text: string; detail?: string; ready: () => void };
};
export type Receipt = {
  start: number;
  action: number;
  end: number;
  target: Box;
  result: Box;
  until?: number;
};
export type Footage = {
  file: string;
  initial?: string;
  width: number;
  height: number;
  offset: number;
  duration: number;
  receipts: Receipt[];
  provider: string;
  epochMs?: number;
  timing?: { source: string; firstFrameDelayMs: number; lastSampleSec: number | null };
};
export const appId = (s: unknown) => {
  if (typeof s !== 'string' || s.length > 176 || !/^[A-Za-z][\w-]*(?:\.[A-Za-z0-9_][\w-]*)+$/.test(s))
    throw Error('Specify the installed test app identifier with --app');
  return s;
};
export function execute(
  bin: string,
  args: string[],
  signal?: AbortSignal,
  timeout = 15000,
  ready?: { marker: string; notify: () => void },
): Promise<string> {
  return new Promise((resolve, reject) => {
    signal?.throwIfAborted();
    // Wait for close, including after a cancellation. A child may be
    // finishing a pending device gesture after SIGTERM has been sent.
    const child = spawn(bin, args, {
      detached: process.platform !== 'win32',
      windowsHide: true,
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    const stdout: Buffer[] = [],
      stderr: Buffer[] = [];
    let bytes = 0,
      failure = '',
      force: ReturnType<typeof setTimeout> | undefined;
    function stop(reason: string) {
      if (failure) return;
      failure = reason;
      if (child.exitCode === null && !child.signalCode) {
        child.kill('SIGTERM');
        force = setTimeout(() => {
          if (child.exitCode === null && !child.signalCode) child.kill('SIGKILL');
        }, 3000);
      }
    }
    const cancel = () => stop('cancelled');
    const deadline = setTimeout(() => stop('timeout'), timeout);
    signal?.addEventListener('abort', cancel, { once: true });
    let notified = false;
    const collect = (chunks: Buffer[]) => {
      let suffix = '';
      return (b: Buffer) => {
        bytes += b.length;
        if (bytes > 12 * 1024 * 1024) stop('output exceeded limit');
        else chunks.push(b);
        if (ready && !notified && !failure) {
          const window = suffix + b.toString('utf8');
          suffix = window.slice(-ready.marker.length);
          if (window.includes(ready.marker)) {
            notified = true;
            try { ready.notify(); } catch { stop('readiness failed'); }
          }
        }
      };
    };
    child.stdout.on('data', collect(stdout));
    child.stderr.on('data', collect(stderr));
    child.on('error', (error: NodeJS.ErrnoException) => {
      failure ||= error.code === 'ENOENT' ? 'missing tool' : 'command failed';
    });
    child.once('close', (code) => {
      clearTimeout(deadline);
      clearTimeout(force);
      signal?.removeEventListener('abort', cancel);
      const out = Buffer.concat(stdout).toString('utf8');
      if (ready && !notified && code === 0) failure ||= 'missing observer handshake';
      if (!failure && code === 0) return resolve(out);
      // Return controlled diagnostics only. Never log UI trees, signing
      // credentials, UDIDs, or the raw command output.
      const hint =
        bin === 'xcodebuild'
          ? (out + '\n' + Buffer.concat(stderr).toString('utf8'))
              .split('\n')
              .find((l) => l.includes('WV:'))
              ?.match(/WV: [A-Za-z0-9 .-]+/)?.[0]
          : '';
      reject(
        Error(path.basename(bin) + ' ' + (failure || 'command failed') + (hint ? ' (' + hint + ')' : '')),
      );
    });
  });
}
export const adbTool = () => {
  const sdk = process.env.ANDROID_HOME || process.env.ANDROID_SDK_ROOT;
  const installed =
    sdk && path.join(sdk, 'platform-tools', process.platform === 'win32' ? 'adb.exe' : 'adb');
  return installed && fs.existsSync(installed) ? installed : 'adb';
};
export function androidDevices(output: string): Device[] {
  return output.split(/\r?\n/).flatMap((line) => {
    const match =
      /^([A-Za-z0-9_.:\[\]-]+)\s+(device|unauthorized|offline|recovery|bootloader|no permissions)\b/.exec(
        line,
      );
    if (!match) return [];
    return [
      { id: match[1], platform: 'android', physical: !/^emulator-\d+$/.test(match[1]), state: match[2] },
    ];
  });
}
export function iosDevices(simData: Options, realData: Options): Device[] {
  const devices: Device[] = [];
  for (const [runtime, group] of Object.entries(simData.devices || {})) {
    if (!runtime.includes('.iOS-')) continue;
    for (const sim of group as any[])
      if (sim.isAvailable !== false)
        devices.push({ platform: 'ios', id: sim.udid, state: sim.state, name: sim.name, physical: false });
  }
  for (const real of realData.result?.devices || []) {
    const hw = real.hardwareProperties;
    if (
      !hw?.udid ||
      (!['iPhone', 'iPad', 'iOS', 'iPadOS'].includes(hw.platform) &&
        !['iPhone', 'iPad'].includes(hw.deviceType))
    )
      continue;
    const connected =
      ['connected', 'available', 'acquired'].includes(real.connectionProperties?.tunnelState) ||
      real.connectionProperties?.transportType === 'wired';
    devices.push({
      platform: 'ios',
      id: hw.udid,
      physical: true,
      state: connected ? 'connected' : 'unconfirmed',
    });
  }
  return devices;
}
export async function devices(platform: Platform, signal?: AbortSignal, physical = true) {
  if (platform === 'android') return androidDevices(await execute(adbTool(), ['devices', '-l'], signal));
  if (process.platform !== 'darwin') throw Error('iOS capture needs macOS and Xcode.');
  const sims = JSON.parse(
    await execute('xcrun', ['simctl', 'list', 'devices', 'available', '--json'], signal),
  );
  if (!physical) return iosDevices(sims, {});
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'wv-phones-'));
  try {
    const target = path.join(temp, 'devices.json');
    await execute(
      'xcrun',
      ['devicectl', 'list', 'devices', '--json-output', target, '--timeout', '8'],
      signal,
    );
    return iosDevices(sims, JSON.parse(fs.readFileSync(target, 'utf8')));
  } finally {
    fs.rmSync(temp, { recursive: true, force: true });
  }
}

export function chooseDevice(available: Device[], opts: Options) {
  const list = available.filter(
    (d) =>
      d.platform === opts.platform &&
      (opts.device ? d.id === opts.device : !d.physical && (d.state === 'Booted' || d.state === 'device')),
  );
  if (list.length !== 1)
    throw Error('Select one available --device from mobile doctor. No device was touched.');
  const selected = list[0];
  if (!/^[A-Za-z0-9][A-Za-z0-9_.:\[\]-]{0,159}$/.test(selected.id))
    throw Error('Unexpected device identifier');
  if (selected.physical && (!opts.device || opts['confirm-device'] !== selected.id))
    throw Error('Real device requires explicit permission and matching --device and --confirm-device.');
  if (!selected.physical && opts['confirm-device'])
    throw Error('Unexpected physical device approval for simulator');
  if (selected.platform === 'android' && selected.state !== 'device')
    throw Error('Unlock and authorize the Android device.');
  if (selected.platform === 'ios' && !selected.physical && selected.state !== 'Booted')
    throw Error('Boot the selected iOS simulator first.');
  if (
    selected.platform === 'ios' &&
    selected.physical &&
    (!/^[A-Z0-9]{10}$/.test(opts.team || '') || !opts.runner || !appId(opts.runner))
  )
    throw Error(
      'iOS device requires a signing team and provisioned test runner bundle ID (--team and --runner).',
    );
  return selected;
}
export function lockDevice(d: Device) {
  const root = mkdir(
    path.resolve(
      process.env.WV_HOME || path.join(os.homedir(), '.cache', 'walkthrough-video'),
      'mobile-locks',
    ),
  );
  const file = path.join(root, hash(d.platform + ':' + d.id) + '.lock');
  const stamp = JSON.stringify({ pid: process.pid, created: Date.now() });
  try {
    fs.writeFileSync(file, stamp, { mode: 0o600, flag: 'wx' });
  } catch (e: any) {
    if (e.code !== 'EEXIST') throw e;
    throw Error('Device is already reserved. Check the owner before removing an abandoned lock: ' + file);
  }
  return () => {
    if (fs.existsSync(file) && fs.readFileSync(file, 'utf8') === stamp) fs.unlinkSync(file);
  };
}
