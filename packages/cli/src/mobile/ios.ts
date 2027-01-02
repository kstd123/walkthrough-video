import fs from 'node:fs';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { createServer, type Socket } from 'node:net';
import path from 'node:path';
import { root, read } from '../common.ts';
import { DANGER } from '../safety.mjs';
import { sensitive } from './plan.ts';
import { appId, execute, type Footage, type Session } from './devices.ts';

type Attachment = {
  timestamp: number;
  deviceId: string;
  exportedFileName: string;
  suggestedHumanReadableName: string;
  isAssociatedWithFailure: boolean;
};

// Treat the export as data. Never guess which of several tests, devices or recordings succeeded.
export function iosFootage(dir: string, device: string, stepCount: number): Footage {
  const runs = read(path.join(dir, 'manifest.json'));
  if (!Array.isArray(runs) || runs.length !== 1 || runs[0]?.testIdentifier !== 'Walkthrough/testCapture()')
    throw Error('Expected one Walkthrough iOS recording');
  const files: Attachment[] = runs[0].attachments;
  if (!Array.isArray(files) || files.some((a) => a.isAssociatedWithFailure || a.deviceId !== device))
    throw Error('Failed or mismatched iOS test attachments');

  function attachment(name: RegExp) {
    const matches = files.filter((a) => name.test(a.suggestedHumanReadableName));
    if (matches.length !== 1)
      throw Error('Missing or ambiguous XCTest capture. Check Xcode video support.');
    const { exportedFileName: base, timestamp } = matches[0];
    if (!/^[\w-]+(?:\.(?:png|json|mp4|mov))?$/i.test(base) || !Number.isFinite(timestamp))
      throw Error('Invalid XCTest attachment metadata');
    const file = path.join(dir, base);
    const stat = fs.lstatSync(file);
    if (!stat.isFile() || !stat.size) throw Error('Invalid XCTest media file');
    return { file, timestamp };
  }
  const movie = attachment(/\.(?:mp4|mov)$/i);
  const trace = attachment(/^wv-trace[._].*json$/);
  const initial = attachment(/^wv-anchor[._].*png$/);
  const { startedAt, width, height, duration, receipts } = read(trace.file);
  // Both timestamps are XCTest wall times. All gesture intervals use device uptime.
  // The trace attachment is added immediately after measuring the duration.
  const offset = startedAt - movie.timestamp;
  if (
    ![startedAt, width, height, duration].every(Number.isFinite) ||
    width <= 0 ||
    height <= 0 ||
    offset < 0 ||
    offset > 120 ||
    duration <= 0 ||
    duration > 130 ||
    Math.abs(trace.timestamp - startedAt - duration) > 0.5 ||
    !Array.isArray(receipts) ||
    !receipts.length ||
    receipts.length !== stepCount ||
    !Number.isFinite(receipts[0]?.action) ||
    initial.timestamp < startedAt - 0.01 ||
    initial.timestamp > startedAt + receipts[0].action
  )
    throw Error('Mobile capture clocks or iOS action receipts do not match');
  return {
    provider: 'xctest',
    epochMs: startedAt * 1000,
    file: movie.file,
    initial: initial.file,
    width,
    height,
    offset,
    duration,
    receipts,
  };
}

export function iosArguments(session: Session, runnerDir: string) {
  const { device, work, team, runner } = session;
  if (device.platform !== 'ios' || !/^[A-Fa-f0-9-]{16,64}$/.test(device.id))
    throw Error('Expected a specific iOS device identifier');
  const destination = 'platform=' + (device.physical ? 'iOS' : 'iOS Simulator') + ',id=' + device.id;
  const args = [
    'test',
    '-project',
    path.join(runnerDir, 'Walkthrough.xcodeproj'),
    '-scheme',
    'Walkthrough',
    '-destination',
    destination,
    '-destination-timeout',
    '20',
    '-derivedDataPath',
    path.join(work, 'derived'),
    '-resultBundlePath',
    path.join(work, 'record.xcresult'),
    '-parallel-testing-enabled',
    'NO',
    '-collect-test-diagnostics',
    'never',
  ];
  let base = 'org.walkthroughvideo.RecordingTests';
  if (device.physical) {
    if (!team || !/^[A-Z0-9]{10}$/.test(team) || !runner)
      throw Error('Missing signing team or iOS runner ID');
    base = appId(runner.replace(/\.xctrunner$/, ''));
    // Xcode appends .xctrunner. Do not grant access to update provisioning or enroll devices.
    args.push('DEVELOPMENT_TEAM=' + team, 'PRODUCT_BUNDLE_IDENTIFIER=' + base);
  }
  const target = appId(session.app).toLowerCase();
  if (target === base.toLowerCase() || target === base.toLowerCase() + '.xctrunner')
    throw Error('Use a dedicated signing identifier distinct from the target app');
  return args;
}

type DetailChannel = { port: number; request: string; grant: string };

// Only the simulator test process receives these nonces, via its private
// scheme. The local endpoint exchanges a timestamp and a single permission,
// never the app's labels or any user-controlled commands.
export async function openDetailChannel(signal: AbortSignal, authorize: (observedAt: number) => Promise<void>) {
  signal.throwIfAborted();
  const request = randomUUID(), grant = randomUUID();
  const clients = new Set<Socket>();
  let used = false;
  const server = createServer(socket => {
    if (used || signal.aborted) return socket.destroy();
    clients.add(socket);
    socket.on('error', () => socket.destroy());
    socket.once('close', () => clients.delete(socket));
    socket.setTimeout(12000, () => socket.destroy());
    let message = '';
    socket.on('data', chunk => {
      message += chunk.toString('utf8');
      if (message.length > 64 || used) return socket.destroy();
      if (!message.includes('\n')) return;
      if (!message.startsWith(request + ' ') || !/^\d{13}\n$/.test(message.slice(request.length + 1)))
        return socket.destroy();
      used = true;
      socket.pause();
      void authorize(Number(message.slice(request.length + 1))).then(() => {
        if (signal.aborted || socket.destroyed) socket.destroy();
        else socket.end(grant);
      }, () => socket.destroy());
    });
  });
  const close = () => {
    signal.removeEventListener('abort', close);
    for (const c of clients) c.destroy();
    if (server.listening) server.close();
  };
  server.maxConnections = 8;
  try {
    server.listen({port: 0, host: '127.0.0.1'});
    await once(server, 'listening');
    signal.throwIfAborted();
    signal.addEventListener('abort',close,{once:true});
    const address = server.address();
    if (!address || typeof address === 'string') throw Error('Missing simulator confirmation channel');
    return { config: {port: address.port, request, grant}, close };
  } catch (e) { close(); throw e; }
}

export function prepareIosRunner(
  runner: string, { app, story, observe, device }: Session, marker?: string, channel?: DetailChannel,
) {
  if (observe && (!marker || device.physical || story.steps.length))
    throw Error('Invalid simulator observation request');
  // Xcode can leave its helper installed after the test. Keep user data out of
  // that binary. Base64 in a private scheme also prevents XML or build-setting interpolation.
  const payload = Buffer.from(
    JSON.stringify({
      app: appId(app),
      steps: story.steps.map(({ action, target, expect, text, direction }) => ({
        action,
        target,
        expect,
        text,
        direction,
      })),
      denied: DANGER.source + '|' + sensitive.source,
      observe: observe && { text: observe.text, detail: observe.detail, marker, channel },
    }),
  ).toString('base64');
  fs.cpSync(path.join(root, 'ios'), runner, { recursive: true, errorOnExist: true, force: false });
  const scheme = path.join(
    runner,
    'Walkthrough.xcodeproj',
    'xcshareddata',
    'xcschemes',
    'Walkthrough.xcscheme',
  );
  const xml = fs.readFileSync(scheme, 'utf8');
  if (!xml.includes('__WALKTHROUGH_PLAN__')) throw Error('Invalid iOS runner template');
  fs.writeFileSync(scheme, xml.replace('__WALKTHROUGH_PLAN__', payload));
}

export async function iosCapture(session: Session, authorize?: (observedAt: number) => Promise<void>): Promise<Footage> {
  if (process.platform !== 'darwin') throw Error('iOS automation requires a Mac with Xcode.');
  if (session.observe?.detail && (!authorize || session.device.physical))
    throw Error('Missing simulator sender confirmation channel');
  const { app, work, signal, story, device } = session;
  const runner = path.resolve(work, 'runner');
  const args = iosArguments(session, runner);
  signal.throwIfAborted();
  if (!device.physical) {
    try {
      await execute('xcrun', ['simctl', 'get_app_container', device.id, appId(app), 'app'], signal);
    } catch {
      signal.throwIfAborted();
      throw Error('Install the test app on the selected iOS simulator before recording.');
    }
  }
  const ready = session.observe && {marker: 'WV_ARMED_' + randomUUID(), notify: session.observe.ready};
  const channel = session.observe?.detail ? await openDetailChannel(signal, authorize!) : undefined;
  try {
    prepareIosRunner(runner, session, ready?.marker, channel?.config);
    await execute('xcodebuild', args, signal, 270000, ready);
  } finally { channel?.close(); }
  const dir = path.join(work, 'attachments');
  await execute(
    'xcrun',
    [
      'xcresulttool',
      'export',
      'attachments',
      '--path',
      path.join(work, 'record.xcresult'),
      '--output-path',
      dir,
    ],
    signal,
    45000,
  );
  return iosFootage(dir, device.id, session.observe ? (session.observe.detail ? 2 : 1) : story.steps.length);
}
