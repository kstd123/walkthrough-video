import fs from 'node:fs';
import path from 'node:path';
import { hash, read, type Options } from './common.ts';
import { resolveLocale } from './locale.ts';
import { publicCopy } from './privacy.mjs';
import { assertTaskSafe } from './safety.mjs';
import { gestureKey, normalizedPoint } from './gestures.ts';
import { selector } from './gesture-proof.ts';
import { validateEntryUrl } from './url-guard.ts';
import { observationSpec } from './mobile/observe.ts';

// A plan describes visible operations, never commands, timing, device access,
// executable snippets, result coordinates, rendering instructions or proof.
function fields(item: Options, keys: string[]) {
  if (!item || typeof item !== 'object' || Array.isArray(item) ||
    Object.keys(item).some(k => !keys.includes(k)))
    throw Error('Unexpected field in director plan');
}
function clean(s: unknown, limit = 140): string {
  if (typeof s !== 'string' || !s.trim() || s.length > limit ||
      /[\x00-\x1f\x7f]/.test(s) || publicCopy(s, {}, '') !== s)
    throw Error('Use short, non-sensitive demo text');
  return s;
}
const checkTarget = (s: unknown) => selector(clean(s, 800));

function checkExpectation(e: Options) {
  const keys: Record<string, string[]> = {
    text: ['target', 'text'], change: ['target', 'region'], visible: ['target'],
    style: ['target', 'property', 'value'], clipboard: ['text'],
  };
  if (!e || typeof e.kind !== 'string' || !Object.hasOwn(keys, e.kind)) throw Error('Unknown result check');
  fields(e, ['kind', ...keys[e.kind]]);
  if ('target' in e || e.kind === 'visible' || e.kind === 'style') checkTarget(e.target);
  if ('text' in e || e.kind === 'text') clean(e.text);
  if (e.kind === 'style') {
    if (!/^[a-z-]+$/.test(clean(e.property, 64))) throw Error('Invalid style property');
    if ('value' in e) clean(e.value);
  }
  if ('region' in e) {
    const r = e.region;
    if (!Array.isArray(r) || r.length !== 4 || !r.every(n => Number.isFinite(n) && n >= 0) ||
        r[2] <= 0 || r[3] <= 0 || r[0]+r[2] > 1.000001 || r[1]+r[3] > 1.000001)
      throw Error('Use a relative region within the comparison target');
  }
}

export function validatePlan(plan: Options, probe = false) {
  fields(plan, ['steps','receivers']);
  if (!Array.isArray(plan.steps) || !plan.steps.length || plan.steps.length > 32)
    throw Error('Expected 1–32 visible actions');
  let typed = 0;
  for (const s of plan.steps) {
    if (!s || !['click','doubleClick','hover','type','press','drag'].includes(s.action))
      throw Error('Unknown director action');
    const keys = s.action === 'press' ? ['key'] : ['target','nth','point'];
    if (s.action === 'type') keys.push('text','clear','enter');
    if (s.action === 'drag') {
      keys.push('to','toNth','toPoint','spatial');
      if ('spatial' in s && (s.spatial !== true || 'receivers' in plan))
        throw Error('Spatial sampling requires a single-screen positional drag');
    }
    fields(s, ['action','expect','caption', ...keys]);
    if ('target' in s || !['type','press'].includes(s.action)) checkTarget(s.target);
    if ('to' in s) checkTarget(s.to);
    if (s.action === 'drag' && !s.to && !s.toPoint) throw Error('Missing drag destination');
    for (const key of ['point','toPoint']) {
      if (key in s) normalizedPoint({x:0,y:0,w:100,h:100}, s[key]);
    }
    for (const key of ['nth','toNth']) {
      if (key in s && (!Number.isSafeInteger(s[key]) || s[key]<0 || s[key]>500))
        throw Error('Invalid visible index');
    }
    if (!s.target && ('point' in s || 'nth' in s) || !s.to && 'toNth' in s)
      throw Error('Missing reference element');
    if (s.action === 'press') gestureKey(s.key);
    if (s.action === 'type') {
      typed += clean(s.text).length;
      if (typed > 480) throw Error('Too much text for a short film');
      for (const k of ['clear','enter']) if (k in s && typeof s[k] !== 'boolean') throw Error('Invalid typing option');
    }
    if ('caption' in s) clean(s.caption, 72);
    if ('expect' in s) checkExpectation(s.expect);
  }
  if (!probe && (!plan.steps.at(-1).expect || !plan.steps.some((s: Options) =>
      s.expect && s.expect.kind !== 'clipboard'))) throw Error('Require a visible result and a verified final action');
  if ('receivers' in plan) {
    const list = plan.receivers, end = plan.steps.at(-1);
    if (probe || !Array.isArray(list) || list.length < 1 || list.length > 2 || end.expect?.kind !== 'text' ||
      end.expect.text.trim().length < 4 || plan.steps.filter((s: Options) =>
        s.action === 'type' && s.text === end.expect.text).length !== 1)
      throw Error('Sync needs one fresh, typed marker verified on the source and each receiver');
    const platforms = new Set<string>();
    for (const r of list) {
      if (r?.platform === 'web') {
        fields(r,['platform','viewport','target']);
        if ('target' in r) checkTarget(r.target);
        if (!['phone','tablet','desktop'].includes(r.viewport)) throw Error('Unknown receiver viewport');
      } else {
        fields(r,['platform','detail']);
        if (!['ios','android'].includes(r.platform) || platforms.has(r.platform))
          throw Error('Use each native receiver once');
        if ('detail' in r) clean(r.detail);
        platforms.add(r.platform);
      }
    }
  }
  return plan;
}

export const screenSizes = {
  phone: {width:390,height:844}, tablet: {width:768,height:1024}, desktop: {width:1440,height:900},
};
export function localOrigin(s: string) {
  const u = new URL(s);
  return u.protocol === 'http:' && u.hostname === '127.0.0.1' && Number(u.port) >= 1024 &&
    !u.username && !u.password;
}
export function directorOptions(opts: Options) {
  const [, kind, file] = opts._, inspect = kind === 'inspect';
  if (process.env.WV_LOCAL_ORIGIN !== undefined || !['inspect','film'].includes(kind) || opts._.length > 3 ||
      (!inspect && !file) || !opts.out || /\.(?:mp4|webm)$/i.test(opts.out))
    throw Error('Use direct inspect [PLAN] or direct film PLAN with --task, --url and a fresh --out directory');
  const allowed = ['_', 'url', 'task','out','locale','local-peer'];
  if (!inspect) allowed.push('ios-device','ios-app','android-device','android-app','observed','template');
  for (const k of Object.keys(opts)) if (!allowed.includes(k)) throw Error('Unsupported director option --' + k);
  opts.task = clean(opts.task, 500);
  assertTaskSafe(opts.task);
  opts.url = validateEntryUrl(opts.url);
  if ('local-peer' in opts && (!localOrigin(opts.url) || !localOrigin(opts['local-peer']) ||
      new URL(opts['local-peer']).origin !== opts['local-peer']))
    throw Error('Only an explicit disposable loopback server may synchronize to a local peer');
  const plan = file ? validatePlan(read(path.resolve(file)), inspect) : {steps:[]};
  const sync = !!plan.receivers;
  if (sync && !opts['local-peer']) throw Error('Sync requires --local-peer for an authorized local test service');
  if (inspect && file && opts['local-peer']) throw Error('Do not rehearse writes on a shared service');
  const receivers: Options[] = (plan.receivers ?? []).map((r: Options) => {
    if (r.platform === 'web') return r;
    return observationSpec({platform:r.platform, detail:r.detail, device:opts[r.platform+'-device'],
      app:opts[r.platform+'-app'], text:plan.steps.at(-1).expect.text });
  });
  for (const p of ['ios','android']) if ((opts[p+'-device'] || opts[p+'-app']) &&
      !receivers.some(r => r.platform === p)) throw Error('Unexpected device option');
  const viewport = screenSizes.desktop;
  const taskId = hash(JSON.stringify([opts.url, opts.task, opts['local-peer'], viewport]));
  const locale = resolveLocale(opts.locale, opts.task);
  const template = opts.template ?? (sync ? 'dark-devtool' :
    plan.steps.some((s: Options) => s.action === 'drag') ? 'keynote-minimal' : 'gradient-launch');
  if (!/^[a-z0-9-]+$/.test(template)) throw Error('Choose one template');
  const observation = inspect ? undefined : readObservation(opts.observed, taskId);
  return {inspect, plan, receivers, taskId, viewport, locale, template, observation,
    task:opts.task as string, url:opts.url as string, peer:opts['local-peer'] as string | undefined};
}
function readObservation(file: string, id: string) {
  if (!file || !fs.statSync(file).isFile()) throw Error('Inspect the task first and provide --observed observation.json');
  const data = read(file);
  if (data.kind !== 'walkthrough/observation' || data.taskId !== id || !Number.isFinite(data.observedAt) ||
       data.observedAt > Date.now() || Date.now()-data.observedAt > 3600_000 ||
       data.viewport?.width !== screenSizes.desktop.width || data.viewport?.height !== screenSizes.desktop.height ||
       data.probe !== hash(JSON.stringify({steps:[]})) || typeof data.title !== 'string' ||
       !Array.isArray(data.controls) || data.controls.length > 350 ||
       !data.controls.every((c: Options) => typeof c?.name === 'string' && typeof c.selector === 'string' &&
         typeof c.role === 'string' && typeof c.disabled === 'boolean' &&
         Array.isArray(c.rect) && c.rect.length === 4 && c.rect.every(Number.isFinite)) ||
       !Array.isArray(data.verified) || data.verified.length)
    throw Error('Refresh the initial observation for this URL and task');
  return data;
}
export type Direction = ReturnType<typeof directorOptions>;
