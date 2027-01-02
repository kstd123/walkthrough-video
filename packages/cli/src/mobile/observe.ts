import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { mkdir, save, type Box } from '../common.ts';
import { appId, chooseDevice, devices, lockDevice, type Session } from './devices.ts';
import { androidCapture } from './android.ts';
import { iosCapture } from './ios.ts';
import { platformOf, selector, type Platform } from './plan.ts';
import { importMobile, type CapturedStory } from './timeline.ts';

export type ObserverSpec = {
  platform: Platform;
  app: string;
  device: string;
  text: string;
  detail?: string;
};
export type ObservedCapture = {
  platform: Platform;
  dir: string;
  epochMs: number;
  response: number;
  box: Box;
};

export function observationSpec(spec: ObserverSpec): ObserverSpec {
  if (process.env.WV_LOCAL_ORIGIN !== undefined) throw Error('No device access in a web preview job');
  const platform = platformOf(spec.platform);
  const id = platform === 'ios' ? /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i : /^emulator-\d{1,5}$/;
  if (typeof spec.device !== 'string' || !id.test(spec.device))
    throw Error('Specify a dedicated simulator or emulator, not a physical device');
  const safe = (name: string) => {
    if (typeof name !== 'string' || name.trim() !== name) throw Error('Expected a unique demo label');
    return selector('text:' + name).slice(5);
  };
  const text = safe(spec.text);
  const detail = spec.detail === undefined ? undefined : safe(spec.detail);
  if (detail && text.toLowerCase().includes(detail.toLowerCase()))
    throw Error('The detail must be distinct from the synchronized label');
  return { platform, app: appId(spec.app), device: spec.device, text, detail };
}

// A fresh label alone never authorizes a tap. The sender releases this
// one-shot permission after proving the last action's visible outcome.
export function detailPermission(
  confirmed: Promise<number>, signal: AbortSignal, armedAt: () => number,
) {
  let used = false;
  const receipt = confirmed.then(trigger => ({trigger, at: Date.now()}), () => undefined);
  return async (observedAt: number) => {
    signal.throwIfAborted();
    if (used) throw Error('A detail action cannot be replayed');
    used = true;
    const start = armedAt();
    if (!start || !Number.isFinite(observedAt) || observedAt < start || observedAt > Date.now() + 200)
      throw Error('Invalid native observation clock');
    let stop: () => void;
    const cancelled = new Promise<never>((_, reject) => {
      stop = () => reject(Error('No confirmed sender action. Detail cancelled.'));
      signal.addEventListener('abort', stop, {once: true});
    });
    const timeout = setTimeout(stop!, 10000);
    try {
      const proof = await Promise.race([receipt, cancelled]);
      signal.throwIfAborted();
      if (!proof || !Number.isFinite(proof.trigger) || proof.trigger < start ||
          proof.trigger > observedAt || proof.trigger > proof.at)
        throw Error('Unconfirmed sender action or premature native result');
    } finally {
      clearTimeout(timeout);
      signal.removeEventListener('abort', stop!);
    }
  };
}

// Observe a foreground, pre-installed test build. The synchronization itself
// is passive; a detail tap is dispatched only when explicitly requested.
export async function observeNative(
  input: ObserverSpec, dir: string, ready: () => void, signal: AbortSignal, confirmed?: Promise<number>,
): Promise<ObservedCapture> {
  const spec = observationSpec(input);
  signal.throwIfAborted();
  if (spec.detail && !confirmed) throw Error('Native detail requires sender confirmation');
  let armedAt = 0;
  const authorize = spec.detail ? detailPermission(confirmed!, signal, () => armedAt) : undefined;
  const device = chooseDevice(await devices(spec.platform, signal, false), {
    platform: spec.platform, device: spec.device,
  });
  if (device.physical) throw Error('Native observation is emulator-only');
  signal.throwIfAborted();
  mkdir(dir);
  if (!fs.lstatSync(dir).isDirectory() || fs.readdirSync(dir).length)
    throw Error('Use a separate fresh directory per native observation');
  const stat = fs.statfsSync(dir);
  if (stat.bavail * stat.bsize < 1.5e9) throw Error('Insufficient space for native observation');
  const unlock = lockDevice(device);
  let work = '';
  try {
    work = fs.mkdtempSync(path.join(os.tmpdir(), 'wv-observe-'));
    const session: Session = {
      device, signal, app: spec.app, work, story: {title: spec.platform, masks: [], steps: []},
      observe: {text: spec.text, detail: spec.detail, ready: () => {
        signal.throwIfAborted();
        if (armedAt) throw Error('Duplicate native observer handshake');
        armedAt = Date.now();
        ready();
      }},
    };
    const movie = await (spec.platform === 'ios' ? iosCapture : androidCapture)(session, authorize);
    signal.throwIfAborted();
    const epochMs = movie.epochMs;
    if (!armedAt || epochMs == null || !Number.isFinite(epochMs) || epochMs <= 0)
      throw Error('Missing native capture clock or synchronization handshake');
    const story: CapturedStory = {title: spec.platform, masks: [], steps: [{action: 'observe'}]};
    if (spec.detail) story.steps.push({action: 'tap', target: 'text:' + spec.text, expect: 'text:' + spec.detail});
    const tl = await importMobile(dir, movie, story, spec.platform, false, 60, signal);
    signal.throwIfAborted();
    const event = tl.events.find(e => e.type === 'result' && e.step === 0);
    if (!event?.box) throw Error('No confirmed observation in native capture');
    return {platform: spec.platform, dir, epochMs, response: event.t, box: event.box};
  } catch (error) {
    save(path.join(dir, 'incomplete.json'), {mode: 'observe', platform: spec.platform, finished: false});
    throw error;
  } finally {
    try { unlock(); } finally {
      if (work) fs.rmSync(work, {recursive: true, force: true, maxRetries: 3});
    }
  }
}
