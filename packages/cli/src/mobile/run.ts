import path from 'node:path';
import fs from 'node:fs';
import os from 'node:os';
import { type Options, save } from '../common.ts';
import { browserInfo } from '../browser.ts';
import { probeMobile } from '../render.ts';
import { selectDelivery } from '../codec-policy.ts';
import { mobilePlan, platformOf, type Proposal, type Story } from './plan.ts';
import { appId, chooseDevice, devices, lockDevice, type Session } from './devices.ts';
import { androidCapture } from './android.ts';
import { iosCapture } from './ios.ts';
import { resolveLocale } from '../locale.ts';
import { importMobile } from './timeline.ts';

const selectors = [
  'platform',
  'task',
  'locale',
  'title',
  'target',
  'expect',
  'plan',
  'repo',
  'base',
  'diff',
  'working',
  'staged',
  'out',
];
const renderOptions = [
  'format',
  'jobs',
  'aspect',
  'quality',
  'template',
  'fps',
  'hardware',
  'codec',
  'bitrate',
  'sfx',
  'no-sfx',
  'no-cards',
  'no-preview',
  'frames',
  'credit',
  'no-trim',
  'allow-upscale',
];
export function validateMobileFlags(opts: Options) {
  if (process.env.WV_LOCAL_ORIGIN !== undefined)
    throw Error('Device access is disabled in a web preview job');
  const sub = opts._[1];
  if (!['doctor', 'plan', 'run'].includes(sub) || opts._.length !== 2)
    throw Error('Use mobile doctor, mobile plan or mobile run.');
  const supported =
    sub === 'doctor'
      ? ['platform', 'physical']
      : sub === 'plan'
        ? selectors
        : [
            ...selectors,
            ...renderOptions,
            'diff-hash',
            'device',
            'app',
            'team',
            'runner',
            'confirm-device',
          ];
  for (const k of Object.keys(opts))
    if (k !== '_' && !supported.includes(k)) throw Error('Unsupported mobile option --' + k);
  if (
    Object.entries(opts).some(([key, value]) => key !== '_' && typeof value === 'string' && !value.trim())
  )
    throw Error('Mobile arguments cannot be empty');
  if (opts.locale !== undefined) resolveLocale(opts.locale);
  if (sub === 'run') {
    appId(opts.app);
    if (opts['confirm-device'] && opts['confirm-device'] !== opts.device)
      throw Error('Device confirmation does not match the selected device');
    if ((opts.team || opts.runner) && !(opts.platform === 'ios' && opts['confirm-device']))
      throw Error('Signing options require an authorized iOS device');
    if (opts.out && /\.(?:mp4|webm)$/i.test(opts.out))
      throw Error('Use a new output directory for mobile recording');
    if (opts.aspect && new Set(opts.aspect.split(',')).size !== opts.aspect.split(',').length)
      throw Error('Duplicate mobile aspect');
  }
}

export async function mobileDoctor(opts: Options) {
  const platforms = opts.platform ? [platformOf(opts.platform)] : (['ios', 'android'] as const);
  const targets = [];
  for (const platform of platforms) {
    try {
      targets.push({
        platform,
        devices: await devices(platform, undefined, !!opts.physical).then((list) =>
          list.filter((d) => opts.physical || !d.physical),
        ),
      });
    } catch (error) {
      targets.push({ platform, error: (error as Error).message });
    }
  }
  return {
    targets,
    browserFound: browserInfo().browsers.length > 0,
    note: 'Install a test build before recording. Use --physical only to include paired devices. Device presence does not prove capture support.',
  };
}
export function planMobileJob(opts: Options) {
  const proposal = mobilePlan(opts);
  if (opts['diff-hash'] != null && (!proposal.diffHash || opts['diff-hash'] !== proposal.diffHash))
    throw Error('The Git change has moved since planning. Review it again before recording.');
  return proposal;
}
export function writeProposal(dir: string, proposal: Proposal) {
  const { story, ...evidence } = proposal;
  save(path.join(dir, 'mobile-plan.json'), evidence);
  if (story) save(path.join(dir, 'mobile-story.json'), story);
}
export async function recordMobile(opts: Options, proposal: Proposal, dir: string, out: string) {
  writeProposal(out, proposal);
  if (proposal.needsReview || !proposal.story)
    throw Error(proposal.reason || 'Review mobile plan before recording');
  const board: Story = proposal.story,
    platform = proposal.platform;
  if (fs.statfsSync(dir).bavail * fs.statfsSync(dir).bsize < 1.5e9)
    throw Error('Not enough free disk space for a mobile recording');
  const controller = new AbortController();
  const signal = controller.signal;
  const cancel = () => controller.abort(Error('Mobile job cancelled. No action was replayed.'));
  const timeout = setTimeout(cancel, 360000);
  let unlock: (() => void) | undefined,
    work = '';
  process.on('SIGINT', cancel);
  process.on('SIGTERM', cancel);
  try {
    const target = chooseDevice(await devices(platform, signal, !!opts['confirm-device']), opts);
    signal.throwIfAborted();
    const formats = await probeMobile(opts);
    for (const support of formats)
      selectDelivery(
        {
          hardware: opts.hardware,
          format: opts.format,
          codec: opts.codec,
          audio: !!(opts.sfx && !opts['no-sfx']),
          logo: false,
        },
        support,
      );
    signal.throwIfAborted();
    unlock = lockDevice(target);
    work = fs.mkdtempSync(path.join(os.tmpdir(), 'wv-mobile-'));
    const session: Session = {
      app: appId(opts.app),
      story: board,
      work,
      device: target,
      signal,
      team: opts.team,
      runner: opts.runner,
    };
    const movie = await (platform === 'android' ? androidCapture : iosCapture)(session);
    // No automatic rerun, including after successful gestures and failed import.
    signal.throwIfAborted();
    unlock();
    unlock = undefined;
    const tl = await importMobile(
      dir,
      movie,
      board,
      platform,
      target.physical,
      Number(opts.fps || 30),
      signal,
      resolveLocale(opts.locale, opts.task ?? board.title),
    );
    return { tl, board };
  } catch (err) {
    save(path.join(dir, 'incomplete.json'), {
      mode: 'mobile',
      platform,
      finished: false,
      retry: 'Check device state before starting a new recording.',
    });
    throw err;
  } finally {
    process.off('SIGINT', cancel);
    process.off('SIGTERM', cancel);
    clearTimeout(timeout);
    try {
      unlock?.();
    } finally {
      if (work) fs.rmSync(work, { force: true, recursive: true, maxRetries: 3 });
    }
  }
}
