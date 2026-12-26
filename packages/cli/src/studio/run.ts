import { resolveLocale } from '../locale.ts';
import { mixBytes } from '../audio.ts';
import fs from 'node:fs';
import path from 'node:path';
import { snapshot, readLocal } from './snapshot.ts';
import { tutorial } from './tutorial.ts';
import { reconstruct } from './reconstruct.ts';
import { hash, save, mkdir, type Options } from '../common.ts';
import { platformOf, type Platform } from '../mobile/plan.ts';
import { rate } from '../codec-policy.ts';
import { render } from '../render.ts';
import { preview } from '../preview.ts';
import { studioPlan } from './director.ts';
import { caption, scenes, plain } from './validate.ts';
import type { Scene } from './scene.ts';

const flags = new Set([
  '_',
  'source',
  'scene',
  'task',
  'repo',
  'base',
  'staged',
  'working',
  'head',
  'pick',
  'entry',
  'direction',
  'recipe',
  'diff-hash',
  'platform',
  'locale',
  'terms',
  'out',
  'title',
  'result',
  'fps',
  'aspect',
  'quality',
  'hardware',
  'format',
  'codec',
  'bitrate',
  'no-sfx',
  'sfx',
  'frames',
  'no-preview',
]);
type Job = { platform: Platform; scenes: Scene[]; evidence: Options };

function request(o: Options, task: string, guided: boolean) {
  if (!task) return;
  if (guided) caption(task, 512);
  else plain(task, 512);
  const value = task.normalize('NFKC').toLowerCase();
  const ios = /\b(?:ios|iphone)\b/.test(value),
    android = /\bandroid\b|安卓/.test(value);
  const platform =
    (ios && android) || /双端|两端|両方|両端末|\b(?:both|beide)\b/.test(value)
      ? 'both'
      : ios
        ? 'ios'
        : android
          ? 'android'
          : undefined;
  const set = (key: string, v: string) => {
    if (o[key] !== undefined && o[key] !== v) throw Error('Conflicting ' + key + ' in Studio task');
    o[key] = v;
  };
  if (platform) set('platform', platform);
  if (/4k/.test(value)) set('quality', '4k');
  if (/1080p/.test(value)) set('quality', '1080p');
  if (/60\s*(?:fps|帧|フレーム|bilder)/.test(value)) set('fps', '60');
  if (/30\s*(?:fps|帧|フレーム|bilder)/.test(value)) set('fps', '30');
  if (/竖屏|縦長|縦向き|hochformat|portrait|9:16/.test(value)) set('aspect', '9:16');
  if (/横屏|横長|横向き|querformat|landscape|16:9/.test(value)) set('aspect', '16:9');
  if (/方形|quadratisch|square|1:1/.test(value)) set('aspect', '1:1');
}

export function prepareStudio(opts: Options) {
  const o = { ...opts };
  if (process.env.WV_LOCAL_ORIGIN !== undefined) throw Error('Studio is disabled in a web preview job');
  if (Object.keys(o).some((k) => !flags.has(k)) || o._[0] !== 'studio')
    throw Error('Unsupported Studio option');
  for (const field of [
    'scene',
    'source',
    'repo',
    'base',
    'head',
    'entry',
    'pick',
    'direction',
    'recipe',
    'out',
  ]) {
    if (o[field] !== undefined && (typeof o[field] !== 'string' || !o[field].trim()))
      throw Error('Empty Studio option --' + field);
  }
  const inspect = o._[1] === 'inspect';
  const planning = inspect || o._[1] === 'plan';
  const pos = planning ? 2 : 1;
  const guided = o._[pos] === 'tutorial';
  if (o.terms !== undefined) {
    if (!guided || !inspect) throw Error('--terms is for studio inspect tutorial only');
    caption(o.terms, 280);
  }
  if (o.locale !== undefined) resolveLocale(o.locale);
  const words = o._.slice(pos + Number(guided));
  if (words.length > 1 || (words.length && o.task !== undefined))
    throw Error('Use one quoted sentence or --task');
  const task = words[0] ?? o.task;
  if (guided && (!task || !(o.repo || o.source)))
    throw Error('Use studio tutorial "TASK" with --repo DIR or --source PATH');
  if (o.recipe && (!guided || o.pick || o.direction || inspect))
    throw Error('Use one tutorial recipe without inspect, a pick or direction');
  if (o.scene && task !== undefined) throw Error('Use edits on the scene itself');
  if (task !== undefined) {
    if (!task) throw Error('Missing Studio task');
    request(o, task, guided);
  }
  if ([o.source, o.scene, o.repo].filter((v) => v !== undefined).length !== 1)
    throw Error('Choose --source PATH, --scene JSON or --repo DIR');
  if (o.staged || o.working) {
    if (!o.repo || o.base || o.head || (o.staged && o.working))
      throw Error('Choose one of --working or --staged with --repo and no revision options');
  }
  if ((o.base !== undefined || o.head !== undefined || o['diff-hash'] !== undefined) && !o.repo)
    throw Error('Git options require --repo');
  if (o['diff-hash'] !== undefined && !/^[\da-f]{64}$/.test(o['diff-hash']))
    throw Error('Invalid Git diff hash');
  if ((o.pick || o.direction || o.entry || inspect) && !o.source && !o.repo)
    throw Error('Inspection, selection and direction require native source');
  if ([o.pick, o.direction, inspect].filter(Boolean).length > 1)
    throw Error('Use inspect, --pick or --direction separately');
  if (o.sfx && o['no-sfx']) throw Error('Conflicting sound settings');
  if (o.platform != null && o.platform !== 'both') platformOf(o.platform);
  for (const label of [o.title, o.result])
    if (label !== undefined) {
      if (guided) caption(label, 52);
      else plain(label, 52);
    }
  const aspect = o.aspect ?? '9:16';
  if (
    !['9:16', '1:1', '16:9'].includes(aspect) ||
    !['4k', '1080p'].includes(o.quality ?? '4k') ||
    !['30', '60'].includes(o.fps ?? '60')
  )
    throw Error('Use 9:16, 16:9 or 1:1, 4k or 1080p and 30 or 60 fps');
  const scale = o.quality === '1080p' ? 1 : 2;
  const width = (aspect === '16:9' ? 1920 : 1080) * scale;
  const height = (aspect === '9:16' ? 1920 : 1080) * scale;
  const fps = Number(o.fps ?? '60');
  rate(o.bitrate, width * height);
  const jobs: Job[] = [];
  function add(input: unknown, evidence: Options) {
    const list = scenes(input);
    const platform = list[0].platform;
    if (o.platform && o.platform !== platform && o.platform !== 'both')
      throw Error('Studio platform mismatch');
    if (o.title) list[0].title = o.title;
    if (o.result) list[list.length - 1].result = o.result;
    jobs.push({ platform, scenes: list, evidence });
  }
  if (o.scene) {
    if (o.platform === 'both') throw Error('Use one scene file per platform');
    const text = readLocal(o.scene, 24 * 1024 * 1024);
    add(JSON.parse(text), { kind: 'authored-scene', sha256: hash(text) });
  } else {
    const snap = snapshot(o, guided || !!o.source);
    if (guided && aspect !== '9:16') throw Error('Use portrait for tutorials');

    const platforms: Platform[] =
      o.platform === 'both' ? ['ios', 'android'] : o.platform ? [platformOf(o.platform)] : snap.platforms;
    if (!platforms.length) throw Error('Could not infer an iOS or Android change. Specify --platform.');
    if (platforms.length > 1 && (o.recipe || o.direction || o.pick || o.entry || (o.source && !snap.whole)))
      throw Error('Select a single platform for this source or direction');
    for (const platform of platforms) {
      const job = guided
        ? tutorial(snap, platform, o, task, inspect)
        : reconstruct(snap, platform, o, task ?? '', inspect);
      if (inspect) jobs.push({ platform, scenes: [], evidence: job.evidence });
      else add(job.scenes, job.evidence);
    }
  }
  const settings = {
    locale: resolveLocale(o.locale, task ?? jobs[0]?.scenes[0]?.guide?.hint),
    format: o.format ?? 'auto',
    hardware: o.hardware,
    codec: o.codec,
    bitrate: o.bitrate,
    sfx: !o['no-sfx'],
    frames: o.frames,
  };
  return { planning, width, height, fps, jobs, settings };
}

export async function studio(opts: Options) {
  const { planning, width, height, fps, jobs, settings } = prepareStudio(opts);
  const meta = { mode: 'studio', deviceCapture: false, width, height, fps, locale: settings.locale };
  if (planning)
    return {
      ...meta,
      jobs: jobs.map(({ platform, evidence, scenes }) => ({ platform, evidence, shots: scenes.length })),
    };
  if (!opts.out) throw Error('Studio requires a fresh --out directory');
  const dir = path.resolve(opts.out);
  mkdir(path.dirname(dir));
  // Exclusive creation prevents mixing revisions, concurrent outputs, and stale passes.
  fs.mkdirSync(dir, { mode: 0o700 });
  const outputs = [];
  for (const { platform, evidence, scenes } of jobs) {
    const folder = mkdir(path.join(dir, platform));
    const plan = studioPlan(scenes, width, height, fps, settings.locale);
    const base = path.join(folder, 'studio');
    const sceneFile = path.join(folder, 'scene.json');
    save(sceneFile, scenes.length === 1 ? scenes[0] : scenes);
    const wav = settings.sfx ? mixBytes(plan, settings) : undefined;
    const report = await render(plan, folder, base + '.mp4', settings, undefined, wav);
    const review = opts['no-preview'] ? undefined : await preview(plan, folder, base, settings, wav);
    const concerns = [...plan.warnings, ...report.typography, ...(evidence.review ?? [])];
    const item = {
      platform,
      evidence,
      sceneFile,
      sceneHash: hash(fs.readFileSync(sceneFile)),
      review,
      notice: plan.notice,
      warnings: concerns,
      qa: {
        status: concerns.length ? 'review' : 'checked',
        warnings: concerns,
        frames: report.output.decodedFrames,
      },
      shots: plan.studio!.shots.map(({ first, hit, scene }) => ({
        first,
        hit,
        durationMs: scene.durationMs,
      })),
      ...report,
    };
    save(path.join(folder, 'render-report.json'), { ...meta, ...item });
    outputs.push(item);
  }
  const result = { ...meta, outputs };
  save(path.join(dir, 'render-report.json'), result);
  return result;
}
