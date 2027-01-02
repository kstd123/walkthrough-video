import { spawn, type ChildProcess } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import fs from 'node:fs';
import path from 'node:path';
import { createInterface } from 'node:readline';
import { setTimeout as delay } from 'node:timers/promises';
import type { Box } from '../common.ts';
import { type Session, type Footage, type Receipt, execute, adbTool, appId } from './devices.ts';
import { risky, type Instruction } from './plan.ts';

export type AndroidNode = { attrs: Record<string, string>; box: Box };
// Keep ancestry local to a UI Automator snapshot, never in recordings or
// serialized results. Coincident rectangles alone do not establish ancestry.
const parents = new WeakMap<AndroidNode, AndroidNode>();

function unescapeXml(s: string) {
  return s.replace(/&(?:#(\d+)|#x([0-9a-fA-F]+)|(quot|amp|lt|gt|apos));/g, (_, num, hex, name) =>
    name
      ? ({ amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" } as Record<string, string>)[name]
      : String.fromCodePoint(num ? Number(num) : parseInt(hex, 16)),
  );
}

export function readTree(xml: string, app: string) {
  if (!xml.includes('<hierarchy') || !xml.includes('</hierarchy>'))
    throw Error('No complete Android UI snapshot');
  const nodes: AndroidNode[] = [];
  const stack: (AndroidNode | undefined)[] = [];
  for (const tag of xml.matchAll(/<node\s+([^>]+)>|<\/node\s*>/g)) {
    if (!tag[1]) {
      if (!stack.length) throw Error('No complete Android UI snapshot');
      stack.pop();
      continue;
    }
    const parent = stack.at(-1);
    const open = !tag[1].trimEnd().endsWith('/');
    if (open) stack.push(undefined);
    const attrs: Record<string, string> = Object.fromEntries(
      [...tag[1].matchAll(/([\w-]+)="([^"]*)"/g)].map((m) => [m[1], unescapeXml(m[2])]),
    );
    if (attrs.password === 'true') throw Error('Sensitive input visible. Use a clean demo state.');
    if (attrs.package !== app || attrs['visible-to-user'] === 'false') continue;
    const b = /^\[(\d+),(\d+)]\[(\d+),(\d+)]$/.exec(attrs.bounds);
    if (!b) continue;
    const [x, y, right, bottom] = b.slice(1).map(Number);
    if (right > x && bottom > y) {
      const node = { attrs, box: { x, y, w: right - x, h: bottom - y } };
      nodes.push(node);
      if (open) stack[stack.length - 1] = node;
      if (parent) parents.set(node, parent);
    }
  }
  if (stack.length) throw Error('No complete Android UI snapshot');
  if (!nodes.length) throw Error('Expected app is no longer accessible');
  return nodes;
}

const contains = (a: Box, b: Box) =>
  a.x <= b.x && a.y <= b.y && a.x + a.w >= b.x + b.w && a.y + a.h >= b.y + b.h;

export function matchNode(nodes: AndroidNode[], sel: string, control = false) {
  const value = sel.slice(sel.indexOf(':') + 1);
  const found = nodes.filter(({ attrs: a }) =>
    sel.startsWith('id:')
      ? a['resource-id'] === value || a['resource-id']?.split(':id/')[1] === value
      : a.text === value || a['content-desc'] === value,
  );
  if (found.length > 1) throw Error('Ambiguous mobile selector. Use a unique accessibility ID.');
  const node = found[0];
  if (!node || !control) return node;
  checkControl(nodes, node);
  return node;
}

function checkControl(nodes: AndroidNode[], node: AndroidNode) {
  if (node.attrs.enabled !== 'true') throw Error('Disabled Android control');
  // A button's label can live on a child or on the clickable container.
  for (const { attrs: a, box } of nodes) {
    if (contains(node.box, box) || (a.clickable === 'true' && contains(box, node.box))) {
      if (risky(a.text || '', a['content-desc'] || '', a['resource-id'] || ''))
        throw Error('Unsafe Android control or label');
    }
  }
}

export function observationNode(nodes: AndroidNode[], text: string, control = false) {
  const needle = text.normalize('NFKC').toLowerCase();
  if (!needle.trim()) throw Error('Missing observation label');
  const found = nodes.filter(({attrs}) =>
    !/EditText|TextField|AutoCompleteTextView/.test(attrs.class || '') &&
    attrs.editable !== 'true' && attrs.password !== 'true' &&
    [attrs.text, attrs['content-desc']].some(s => s?.normalize('NFKC').toLowerCase().includes(needle)));
  if (!found.length) return;
  // The dump is in preorder. Its final candidate is a valid leaf only if
  // every other match is a real ancestor and encloses its descendant.
  const node = found.at(-1)!;
  const family = new Set<AndroidNode>();
  for (let n: AndroidNode | undefined = node; n; n = parents.get(n)) family.add(n);
  for (const [i, match] of found.entries()) {
    if (!family.has(match) || (i && !contains(found[i - 1].box, match.box)) ||
        [match.attrs.text, match.attrs['content-desc']].some(s =>
          s?.normalize('NFKC').toLowerCase().split(needle).length > 2))
      throw Error('Ambiguous Android observation');
  }
  if (!control) return node;
  checkControl(nodes, node);
  const controls = nodes.filter(n => n.attrs.clickable === 'true' && n.attrs.enabled === 'true' && contains(n.box, node.box));
  if (controls.length > 1) throw Error('Ambiguous Android detail control');
  if (!controls.length || !family.has(controls[0]))
    throw Error('No enabled Android detail target');
  return node;
}

export function swipePoints(b: Box, dir: string) {
  const x = b.x + b.w / 2,
    y = b.y + b.h / 2;
  const dx = dir === 'left' ? -b.w * 0.3 : dir === 'right' ? b.w * 0.3 : 0;
  const dy = dir === 'up' ? -b.h * 0.3 : dir === 'down' ? b.h * 0.3 : 0;
  return [x - dx, y - dy, x + dx, y + dy].map(Math.round);
}

export function checkWindow(windows: string, app: string) {
  const focused = [...windows.matchAll(/^\s*mCurrentFocus=Window\{(\S+)\s+[^\n]*?\s([\w.-]+)\//gm)];
  if (focused.length !== 1 || focused[0][2] !== app)
    throw Error('Target app lost focus or a system dialog is open.');
  const entry = windows.split(/^\s*Window #\d+ Window\{/m).find((w) => w.startsWith(focused[0][1] + ' '));
  const flags = entry?.match(/\bfl=([^\n}]+)/)?.[1];
  if (!entry || !flags || /\bmDisplayId=(?!0\b)/.test(entry))
    throw Error('Cannot verify the Android window on the primary display.');
  const numeric = flags.match(/^(?:#|0x)([0-9a-f]+)/i);
  if (
    /\bSECURE\b/.test(flags) ||
    /\bFLAG_SECURE\b/.test(entry) ||
    (numeric && parseInt(numeric[1], 16) & 0x2000)
  )
    throw Error('Recording a protected Android window is not supported.');
}

// Avoid screenrecord's implicit 1280x720 encoder fallback, which can letterbox
// a tall phone image and invalidate touch coordinates and privacy masks.
export function recorderSize(width: number, height: number) {
  if (
    ![width, height].every(Number.isSafeInteger) ||
    Math.min(width, height) < 150 ||
    width * height > 16_000_000
  )
    throw Error('Unsupported Android display size');
  return [width, height].map((side) => side - (side % 2)).join('x');
}

// Android screenrecord writes elapsed timestamps in Winscope metadata at the
// tail of its MP4. V2 uses ns and legacy uses µs. Both share /proc/uptime's
// clock. Keep the PID handshake as a labelled fallback on older OEM builds.
export function screenClock(data: Buffer, launch: number, finish: number) {
  for (const v2 of [true, false]) {
    const p = data.lastIndexOf(v2 ? '#VV1NSC0PET1ME2#' : '#VV1NSC0PET1ME!#');
    const records = p + (v2 ? 32 : 20);
    if (p < 0 || records > data.length || (v2 && data.readUInt32LE(p + 16) !== 2)) continue;
    const count = data.readUInt32LE(records - 4);
    if (!count || count > 24000 || records + count * 8 > data.length) continue;
    const timestamp = (index: number) =>
      Number(data.readBigUInt64LE(records + 8 * index)) / (v2 ? 1e9 : 1e6);
    const first = timestamp(0),
      last = timestamp(count - 1);
    if (first < launch - 0.05 || first > launch + 4 || last < first || last > finish + 0.5) continue;
    return { source: v2 ? 'winscope-v2' : 'winscope-v1', first, lastSampleSec: last - first };
  }
  return { source: 'screenrecord-launch-estimate', first: launch, lastSampleSec: null };
}

function readClock(file: string, launch: number, finish: number) {
  const fd = fs.openSync(file, 'r');
  try {
    const size = fs.fstatSync(fd).size;
    if (!size) throw Error('Empty Android recording');
    const data = Buffer.alloc(Math.min(size, 1024 * 1024));
    fs.readSync(fd, data, 0, data.length, size - data.length);
    return screenClock(data, launch, finish);
  } finally {
    fs.closeSync(fd);
  }
}

export function ownsRecording(cmdline: string, expected: string) {
  const argv = cmdline.split('\x00').filter(Boolean);
  return argv[0]?.split('/').at(-1) === 'screenrecord' && argv.at(-1) === expected;
}

function childExit(p: ChildProcess) {
  return new Promise<number | null>((resolve, reject) => {
    p.once('error', reject);
    p.once('close', resolve);
  });
}

function uptime(text: string) {
  const t = Number(text.trim().split(/\s+/)[0]);
  if (!Number.isFinite(t) || t <= 0) throw Error('Invalid device clock');
  return t;
}

function checkAction(nodes: AndroidNode[], step: Instruction, width: number, height: number) {
  const node = matchNode(nodes, step.target, true);
  if (!node) throw Error('Missing Android target. Recording stopped.');
  if (matchNode(nodes, step.expect))
    throw Error('Expected result already present. Use a fresh test state.');
  if (!contains({ x: 0, y: 0, w: width, h: height }, node.box)) throw Error('Offscreen Android target');
  if (
    step.action !== 'swipe' &&
    !nodes.some(
      (n) => n.attrs.clickable === 'true' && n.attrs.enabled === 'true' && contains(n.box, node.box),
    )
  )
    throw Error('No enabled Android tap target');
  if (step.action === 'type' && !/EditText/.test(node.attrs.class))
    throw Error('Expected an editable test field');
  return node.box;
}

export async function androidCapture(session: Session, authorize?: (observedAt: number) => Promise<void>): Promise<Footage> {
  const { device, work, story, signal, observe } = session;
  if (observe && (device.physical || story.steps.length)) throw Error('Invalid emulator observation request');
  if (observe?.detail && !authorize) throw Error('Missing sender confirmation channel');
  const app = appId(session.app);
  const file = path.join(work, 'screen.mp4'),
    mp4 = '/data/local/tmp/wv_' + randomUUID().replaceAll('-', '') + '.mp4';
  const tool = adbTool();
  const adb = (...args: string[]) => execute(tool, ['-s', device.id, ...args], signal);
  const shell = (...args: string[]) => adb('shell', ...args);
  const cleanup = (...args: string[]) =>
    execute(tool, ['-s', device.id, 'shell', ...args], undefined, 6000);
  const now = async () => uptime(await shell('cat', '/proc/uptime'));
  const foreground = async () => checkWindow(await shell('dumpsys', 'window'), app);
  if (
    !device.physical &&
    (await shell('getprop', 'ro.kernel.qemu')).trim() !== '1' &&
    (await shell('getprop', 'ro.boot.qemu')).trim() !== '1'
  )
    throw Error('Unconfirmed emulator identity');
  if (!(await shell('pm', 'path', app)).includes('package:'))
    throw Error('Install the target APK on the selected device.');
  if (!observe) {
    const activity = (
      await shell(
        'cmd',
        'package',
        'resolve-activity',
        '--brief',
        '-a',
        'android.intent.action.MAIN',
        '-c',
        'android.intent.category.LAUNCHER',
        app,
      )
    )
      .trim()
      .split(/\s+/)
      .at(-1)!;
    if (!activity.startsWith(app + '/') || !/^[\w.-]+\/[\w.]+$/.test(activity))
      throw Error('No safe launcher activity for target app');
    await shell('am', 'start', '-W', '-n', activity);
  }
  let rotation = '';
  async function tree() {
    await foreground();
    // Dump to the ADB pipe. No UI XML is left on the device or copied to disk.
    // Let this bounded, read-only query finish before releasing the device.
    // Disconnecting the adb client can leave UI Automator active remotely.
    signal.throwIfAborted();
    const content = await execute(tool, [
      '-s',
      device.id,
      'exec-out',
      'uiautomator',
      'dump',
      '/dev/stdout',
    ]);
    signal.throwIfAborted();
    const angle = content.match(/<hierarchy[^>]*rotation="([0-3])"/)?.[1];
    if (!angle || (rotation && rotation !== angle)) throw Error('Unknown or changed device rotation');
    rotation = angle;
    return readTree(content, app);
  }
  const initial = await tree();
  const dims = [...(await shell('wm', 'size')).matchAll(/(\d+)x(\d+)/g)].at(-1);
  if (!dims) throw Error('Cannot read display size');
  let width = Number(dims[1]),
    height = Number(dims[2]);
  if (Number(rotation) % 2 === 1) [width, height] = [height, width];
  const size = recorderSize(width, height);
  if (observe) {
    if (observationNode(initial, observe.text)) throw Error('Expected sync label already present');
  } else checkAction(initial, story.steps[0], width, height);
  // The emulator wall clock may differ from the host. Map its monotonic
  // timestamps to the host using the shortest measured ADB round trip.
  const clockOrigin = async () => {
    let latency = Infinity, origin = 0;
    for (let n = 0; n < 4; n++) {
      const start = Date.now();
      const deviceTime = await now();
      const end = Date.now();
      if (end - start < latency) {
        origin = (start + end) / 2 - deviceTime * 1000;
        latency = end - start;
      }
    }
    if (!origin || latency > 200) throw Error('Unable to align emulator clock with this recording');
    return origin;
  };
  const epoch = observe ? await clockOrigin() : undefined;
  await foreground();
  signal.throwIfAborted();
  // Neither user text nor app IDs are interpolated into recorder commands.
  const recorder = spawn(
    tool,
    [
      '-s',
      device.id,
      'shell',
      'umask 077; read stamp idle < /proc/uptime; echo "$$ $stamp"; ' +
        'exec screenrecord --time-limit 115 --bit-rate 16000000 --size ' +
        size +
        ' ' +
        mp4,
    ],
    // Keep the recorder out of the terminal signal group. stop() must
    // finish the ownership handshake before asking it to finalize the MP4.
    { detached: process.platform !== 'win32', windowsHide: true, stdio: ['ignore', 'pipe', 'ignore'] },
  );
  const closed = childExit(recorder);
  const lines = createInterface({ input: recorder.stdout! });
  let pid = '',
    stopped = false;
  const receipts: Receipt[] = [];
  async function stop() {
    if (stopped) return;
    stopped = true;
    try {
      if (recorder.exitCode === null && pid) {
        const cmdline = await cleanup('cat', '/proc/' + pid + '/cmdline');
        if (ownsRecording(cmdline, mp4)) await cleanup('kill', '-2', pid);
        else throw Error('Recorder identity changed, refusing to signal it');
      }
      const timer = AbortSignal.timeout(9500);
      const result = await Promise.race([
        closed,
        once(timer, 'abort').then(() => {
          throw Error('Android recorder did not finalize');
        }),
      ]);
      if (result !== 0) throw Error('Android screenrecord failed. Check encoder support.');
    } finally {
      lines.close();
      if (recorder.exitCode === null) recorder.kill();
    }
  }
  try {
    // Always finish the PID handshake before honoring a cancellation so we can stop the owned recorder.
    const [line] = await Promise.race([
      once(lines, 'line', { signal: AbortSignal.timeout(8000) }),
      closed.then(() => {
        throw Error('Android recorder ended before start');
      }),
    ]);
    const ticket = /^([1-9]\d*)\s+(\d+(?:\.\d+)?)$/.exec(line);
    if (!ticket) throw Error('Missing Android recorder PID and start time');
    pid = ticket[1];
    const launch = uptime(ticket[2]);
    const active = async () => {
      signal.throwIfAborted();
      const t = await now();
      if (recorder.exitCode !== null || t - launch > 105)
        throw Error('Mobile recording stopped or time limit exceeded');
      return t;
    };
    await delay(700, undefined, { signal });
    if (observe) {
      const observeLabel = async (label: string, timeout: number) => {
        const deadline = await active() + timeout;
        do {
          const node = observationNode(await tree(), label);
          if (node) return node;
          await delay(180, undefined, {signal});
        } while (await active() < deadline);
        throw Error('Android observation timed out');
      };
      if (observationNode(await tree(), observe.text)) throw Error('Stale Android observation');
      const armed = await active();
      observe.ready();
      const observed = await observeLabel(observe.text, 35);
      receipts.push({ start: launch, action: armed, until: armed, end: await active(),
        target: observed.box, result: observed.box });
      if (observe.detail) {
        const start = await active();
        await delay(900, undefined, {signal});
        await authorize!(epoch! + receipts[0].end * 1000);
        signal.throwIfAborted();
        const screen = await tree();
        const node = observationNode(screen, observe.text, true);
        if (!node || observationNode(screen, observe.detail)) throw Error('Missing action or stale detail');
        const b = node.box;
        if (!contains({ x: 0, y: 0, w: width, h: height }, b)) throw Error('Offscreen Android target');
        await foreground();
        await active();
        const action = uptime(await shell('cat /proc/uptime && input tap ' +
          Math.round(b.x + b.w / 2) + ' ' + Math.round(b.y + b.h / 2)));
        const until = await active();
        const detail = await observeLabel(observe.detail, 7);
        receipts.push({ start, action, until, end: await active(), target: b, result: detail.box });
      }
    }
    for (const step of story.steps) {
      const start = await active();
      const b = checkAction(await tree(), step, width, height);
      await foreground();
      await active();
      const gesture =
        step.action === 'swipe'
          ? 'swipe ' + swipePoints(b, step.direction!).join(' ') + ' 480'
          : 'tap ' + Math.round(b.x + b.w / 2) + ' ' + Math.round(b.y + b.h / 2);
      // Use the device clock directly adjacent to the gesture, independent of ADB latency.
      const action = uptime(await shell('cat /proc/uptime && input ' + gesture));
      if (step.action === 'type') {
        const focused = matchNode(await tree(), step.target, true);
        if (focused?.attrs.focused !== 'true') throw Error('Input did not receive focus');
        if (!/^[A-Za-z0-9][A-Za-z0-9 ._-]{0,39}$/.test(step.text!)) throw Error('Unsupported test text');
        await foreground();
        await active();
        await shell('input', 'text', step.text!.replaceAll(' ', '%s'));
      }
      const until = await active();
      let result: AndroidNode | undefined;
      do {
        await delay(200, undefined, { signal });
        await active();
        result = matchNode(await tree(), step.expect);
      } while (!result && (await now()) - until < 6);
      if (!result) throw Error('Android result absent. No action was replayed.');
      receipts.push({ start, action, until, end: await active(), target: b, result: result.box });
    }
    await delay(1100, undefined, { signal });
    await foreground();
    const finish = await active();
    await stop();
    if (epoch != null && Math.abs(await clockOrigin() - epoch) > 120)
      throw Error('Emulator clock drift exceeded tolerance');
    await adb('pull', mp4, file);
    const { first, source, lastSampleSec } = readClock(file, launch, finish);
    const aligned = receipts.map((r) => ({
      ...r,
      start: Math.max(0, r.start - first),
      action: r.action - first,
      until: r.until! - first,
      end: r.end - first,
    }));
    return {
      width,
      height,
      duration: finish - first,
      offset: 0,
      receipts: aligned,
      file,
      provider: 'adb-screenrecord',
      ...(epoch != null ? {epochMs: epoch + first * 1000} : {}),
      timing: { source, firstFrameDelayMs: Math.round((first - launch) * 1000), lastSampleSec },
    };
  } finally {
    try {
      await stop();
    } finally {
      await cleanup('rm', '-f', mp4).catch(() =>
        console.error('Device unavailable. Delete only ' + mp4 + ' after reconnecting.'),
      );
    }
  }
}
