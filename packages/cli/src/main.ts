import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { randomUUID } from 'node:crypto';
import { buildEditTimeline, readEditTimeline, resolveFromTimeline, actionChanges } from './timeline.mjs';
import { analyzeDiff, buildLaunchStoryboard, writeLaunchPack } from './diff_launch.mjs';
import { root, mkdir, save, read, type Options, type Timeline } from './common.ts';
import { copy, resolveLocale } from './locale.ts';
import { splitClauses, detectIntent } from './auto.mjs';
import { mergePrivacy } from './privacy.mjs';
import { checkPreviewFlags } from './safety.mjs';
import { record, captureLayout } from './record.ts';
import { directorOptions } from './director-plan.ts';
import { inspectDirection } from './director-view.ts';
import { directorBoard, filmDirection } from './director.ts';
import { missingText, improve, subtitles, verdict } from './production.ts';
import { primeSpeech, neuralEndpoint } from './narrator.ts';
import { prepareTour, urlOptions } from './url-tour.ts';
import {
  validateMobileFlags,
  mobileDoctor,
  planMobileJob,
  recordMobile,
  writeProposal,
} from './mobile/run.ts';
import { studio } from './studio/run.ts';
import { render } from './render.ts';
import { compile } from './plan.ts';
import { changeSteps, localModel } from './editor.ts';
import { ordered, variants, workers } from './exports.ts';
import { mixBytes, prepareSpeech } from './audio.ts';
import { preview } from './preview.ts';
import { deliveryQuality, quality } from './quality.ts';
import { loadSource } from './media.ts';
import { withBrowserPool } from './browser.ts';
import { pcmData } from './speech.ts';
import { rate, selectDelivery, sizeBudget } from './codec-policy.ts';

export function parse(args: string[]) {
  const opts: Options = { _: [] };
  const flags = [
    'physical',
    'sfx',
    'credit',
    'no-sfx',
    'music',
    'polish',
    'no-trim',
    'no-timeline',
    'no-cards',
    'dry-run',
    'gif',
    'webp',
    'frames',
    'allow-upscale',
    'staged',
    'working',
    'plan-only',
    'no-preview',
    'voice',
    'beat-sync',
    'realtime-scroll',
    'no-anchors',
  ];
  for (let i = 0; i < args.length; i++) {
    const s = args[i];
    if (!s.startsWith('--')) {
      opts._.push(s);
      continue;
    }
    const [key, ...rest] = s.slice(2).split('=');
    if (key === 'url' && Object.hasOwn(opts, key)) throw Error('Provide only one URL.');
    if (
      (args[0] === 'mobile' || args[0] === 'studio' || args[0] === 'direct') &&
      (Object.hasOwn(opts, key) || key === '__proto__' || (flags.includes(key) && rest.length))
    )
      throw Error('Use each ' + args[0] + ' option once and pass boolean flags without a value');
    if (flags.includes(key)) opts[key] = true;
    else if (rest.length) opts[key] = rest.join('=');
    else if (args[i + 1] && !args[i + 1].startsWith('--')) opts[key] = args[++i];
    else throw Error('Missing value for ' + s);
  }
  return opts;
}

export function copyEdits(next: Options, old: Options) {
  const edits = [
    'caption',
    'zoom',
    'zoomOut',
    'region',
    'actionRegion',
    'resultRegion',
    'lock',
    'title',
    'subtitle',
  ];
  for (const n of next.steps) {
    const prev = old.steps.find(
      (s: Options) =>
        (s.id && s.id === n.id) || (!s.id && s.step === n.step && s.action === n.action && s.target === n.target),
    );
    if (!prev) continue;
    for (const k of edits) if (k in prev) n[k] = prev[k];
    if (prev.holdMs != null) {
      // A rerun owns a new clock. Transfer only the user's change to the
      // automatic reading time. Old timelines only had explicit holds.
      const delta = Number(prev.holdMs) - Number(prev.readHoldMs ?? 0);
      n.holdMs = Math.max(0, Math.min(60_000, Number(n.readHoldMs ?? 0) + delta));
    }
  }
  for (const k of ['camera', 'cards', 'brand', 'settings']) if (old[k]) next[k] = old[k];
}

async function present(tl: Timeline, edit: Options, opts: Options, template: string, language: string) {
  const tplPath = path.join(root, 'templates', template + '.json');
  if (!/^[a-z0-9-]+$/.test(template) || !fs.existsSync(tplPath))
    throw Error('Unknown template ' + template);
  const tpl = read(tplPath);
  const doc = structuredClone(edit);
  const brand = opts.brand && opts.brand !== 'none' ? read(opts.brand) : {};
  if (typeof brand.logo === 'string') brand.logo = { path: brand.logo };
  if (brand.logo?.path) opts.logo = path.resolve(path.dirname(path.resolve(opts.brand)), brand.logo.path);
  if (brand.colors) Object.assign(tpl.colors, brand.colors);
  if (brand.background) tpl.background = brand.background;
  if (brand.scene?.duration) tpl.scene.duration = Number(brand.scene.duration);
  if (typeof brand.font === 'string') brand.font = { body: brand.font };
  if (brand.intro?.headline) doc.cards.title = brand.intro.headline;
  if (brand.intro?.tagline) doc.cards.tagline = brand.intro.tagline;
  if (brand.outro) doc.cards.outro = brand.outro;
  for (const k of ['intro', 'outro']) if (brand[k]?.duration) tpl[k].duration = Number(brand[k].duration);
  if (brand.intro?.enabled === false) tpl.intro.duration = 0;
  if (brand.outro?.enabled === false) tpl.outro.duration = 0;
  const dict = opts.translations ? read(opts.translations) : {};
  const lookup = opts.scriptRows?.[language] || dict[language] || tl.meta.i18n?.[language] || dict;
  const translate = (o: Options | undefined, keys: string[]) => {
    if (o) for (const k of keys) if (o[k] && typeof lookup[o[k]] === 'string') o[k] = lookup[o[k]];
  };
  for (const s of doc.steps || []) translate(s, ['caption', 'title', 'subtitle']);
  translate(doc.cards, ['title', 'tagline']);
  translate(doc.cards?.outro, ['headline', 'cta']);
  const brandData = {
    logo: brand.logo ? { ...brand.logo, path: undefined } : undefined,
    name: brand.name || doc.cards?.title || tl.meta.title,
    primaryColor: brand.primaryColor,
    credit: !!opts.credit,
    family:
      typeof brand.font?.body === 'string' && !brand.font.body.includes('/') ? brand.font.body : undefined,
  };
  // A translation changes the captions, fonts and player. It cannot change
  // labels or input pixels from the single sealed capture.
  const locale = resolveLocale(language ? undefined : opts.locale, '', language || tl.meta.lang);
  const localized = { ...tl, meta: { ...tl.meta, lang: locale } };
  let plan = compile(localized, doc, tpl, { ...opts, brandData });
  if (opts.voice) {
    opts.speechLocale=locale;
    await primeSpeech(plan,opts,locale);
    prepareSpeech(plan, doc, opts);
    plan = compile(localized, doc, tpl, { ...opts, brandData });
  }
  if (!opts['no-preview'] || opts._[0] === 'preview') opts.editor = localModel(localized, doc, opts, plan);
  if (!opts.scriptRows && language && language !== tl.meta.lang && !dict[language] && !tl.meta.i18n?.[language])
    plan.warnings.push('Check translations for ' + language);
  return plan;
}

function acquireLock(dir: string, id: string): string {
  const lock = path.join(dir, '.wv.lock');
  try {
    fs.writeFileSync(lock, JSON.stringify({ pid: process.pid, id }), { flag: 'wx' });
  } catch (err) {
    if (!fs.existsSync(lock)) throw err;
    const owner = read(lock);
    try {
      process.kill(owner.pid, 0);
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code === 'ESRCH') {
        fs.renameSync(lock, lock + '.' + randomUUID());
        return acquireLock(dir, id);
      }
    }
    throw Error('Output already in use by job ' + owner.id);
  }
  return lock;
}

function checkFreshMobileOutput(dir: string) {
  if (fs.readdirSync(dir).some((name) => name !== '.wv.lock'))
    throw Error('Review the previous mobile job and use a fresh output directory. No action was repeated.');
}

export async function main(args: string[]) {
  return withBrowserPool(() => run(args));
}
async function run(args: string[]) {
  const production=args[0]==='produce';
  if(production) {
    args=args.slice(1);
    if(!/^https?:\/\//i.test(args[0]) && !['demo','edit','launch'].includes(args[0]))
      throw Error('Use produce URL, produce demo, produce edit TIMELINE or produce launch.');
    if(args.some(s=>/^--(task|plan-only|dry-run|serve|cwd|no-timeline|translations|capture|timeline|url)(=|$)/.test(s) &&
        !(args[0]==='launch' && /^--url(=|$)/.test(s))))
      throw Error('Use a single source. For custom tasks use direct inspect and direct film.');
  }
  checkPreviewFlags(args);
  const opts = parse(args);
  if (production && (opts._.length !== (args[0]==='edit' ? 2 : 1) ||
      (opts.script && args[0]!=='edit') || ('focus' in opts && !String(opts.focus).trim())))
    throw Error('Use one production source and a nonempty focus. Apply a script only to an existing edit.');
  if (production && (!opts.out || /\.(mp4|webm)$/i.test(opts.out))) throw Error('Use a fresh output directory for produce.');
  if (!production && (opts.script || opts.focus || opts['neural-url'] || opts['voice-model']))
    throw Error('Use produce for production options.');
  opts.production=production;
  opts.autoStyle=!opts.template;
  const speechServer=opts['neural-url'];
  if (speechServer) {
    neuralEndpoint(opts['neural-url']);
    opts.voice=true;
  } else if (opts['voice-model']) throw Error('Select a local neural speech endpoint.');
  if (opts.sfx && !opts['no-sfx']) opts['no-sfx'] = false;
  let [cmd, file] = opts._ as string[];
  if (/^--url(?:=|$)/.test(args[0]) && cmd)
    throw Error('Provide only one URL, or put the command first.');
  if (/^https?:\/\//i.test(cmd) || (!cmd && opts.url)) {
    if (cmd && (opts.url || opts._.length !== 1)) throw Error('Provide only one URL.');
    opts.url ??= cmd;
    opts._ = ['auto'];
    cmd = 'auto';
  }
  if (opts['plan-only'] && !['auto', 'demo'].includes(cmd))
    throw Error('Unsupported --plan-only for ' + cmd);
  if (cmd === 'studio') {
    if (args[0] !== 'studio') throw Error('Put studio before its options');
    console.log(JSON.stringify(await studio(opts), null, 2));
    return;
  }
  const direction = cmd === 'direct' ? directorOptions(opts) : undefined;
  if (direction) {
    if (args[0] !== 'direct') throw Error('Put direct before its options');
    delete opts.task;
    file = '';
    Object.assign(opts, {template:direction.template, locale:direction.locale,
      aspect:'16:9', mode:'standard', fps:60, sfx:true, 'no-trim':true, 'no-cards':true});
  }
  const mobile = cmd === 'mobile';
  if (mobile) {
    if (args[0] !== 'mobile') throw Error('Put mobile before its options');
    validateMobileFlags(opts);
    if (file === 'doctor') {
      console.log(JSON.stringify(await mobileDoctor(opts), null, 2));
      return;
    }
    if (file === 'plan') {
      const proposal = planMobileJob(opts);
      if (opts.out) {
        const out = mkdir(path.resolve(opts.out));
        const job = randomUUID();
        const lock = acquireLock(out, job);
        try {
          checkFreshMobileOutput(out);
          writeProposal(out, proposal);
        } finally {
          if (read(lock).id === job) fs.unlinkSync(lock);
        }
      }
      console.log(JSON.stringify(proposal, null, 2));
      return;
    }
    opts.aspect ??= '9:16';
    opts.template ??= 'gradient-launch';
    opts.fps ??= '30';
    opts.sfx ??= !opts['no-sfx'];
    file = '';
  }
  if (
    !['direct', 'mobile', 'auto', 'run', 'demo', 'rerun', 'launch', 'record', 'render', 'edit', 'preview'].includes(
      cmd,
    )
  )
    throw Error('Unknown command. Run walkthrough help');
  if (['demo', 'auto', 'launch'].includes(cmd) || opts.locale !== undefined)
    opts.locale = resolveLocale(opts.locale, opts.task, process.env.LC_ALL || process.env.LC_MESSAGES || process.env.LANG);
  if (cmd === 'demo') {
    cmd = 'auto';
    const demo = read(path.join(root, 'package.json')).walkthroughExample;
    if (!/^[a-z0-9-]+$/.test(demo)) throw Error('Invalid bundled example name');
    const base = path.join(root, 'examples', demo);
    opts.url = pathToFileURL(path.join(base, 'index.html')).href;
    opts.task ??= copy[resolveLocale(opts.locale)].demo;
    opts.title ??= read(path.join(base, 'storyboard.json')).title;
    opts.template ??= 'gradient-launch';
    opts.sfx ??= !opts['no-sfx'];
  }
  if (opts.music) throw Error('Pass --audio-file with your own mono PCM WAV instead of --music.');
  if (opts['audio-file']) pcmData(fs.readFileSync(opts['audio-file']));
  if (opts.voice && !opts['neural-url'] && !['darwin', 'win32'].includes(process.platform))
    throw Error('Local voice requires macOS or Windows. Use captions or --audio-file.');
  if (opts.changes && !['edit', 'preview'].includes(cmd)) throw Error('--changes requires edit or preview');
  if (opts.mode && !['auto', 'native', 'standard'].includes(opts.mode)) throw Error('Unknown capture mode');
  if (opts.hardware && !['auto', 'required', 'off'].includes(opts.hardware))
    throw Error('Unsupported hardware choice');
  if (opts.quality && !['1080p', '4k'].includes(opts.quality))
    throw Error('Expected --quality 1080p or 4k');
  if (opts.fps && !['30', '60'].includes(String(opts.fps))) throw Error('Expected 30 or 60 fps');
  if (opts.aspect?.split(',').some((v: string) => !['16:9', '9:16', '1:1'].includes(v)))
    throw Error('Unknown aspect');
  for (const t of opts.template?.split(',') || [])
    if (!/^[a-z0-9-]+$/.test(t) || !fs.existsSync(path.join(root, 'templates', t + '.json')))
      throw Error('Unknown template ' + t);
  const reuse = ['edit', 'render', 'preview'].includes(cmd);
  if (['run', 'rerun', 'edit', 'record', 'preview'].includes(cmd) && !file)
    throw Error('A storyboard or timeline path is required');
  if (cmd === 'render' && !opts.capture) throw Error('Missing --capture directory');
  if (cmd === 'auto' && (!opts.url || (opts.task !== undefined && !String(opts.task).trim())))
    throw Error('auto --url URL [--task "what to show"]');
  const discover = cmd === 'auto' && opts.task === undefined;
  if (opts.focus && !discover) throw Error('Use --focus with a URL.');
  if (discover) urlOptions(opts);
  const input = file ? path.resolve(file) : '';
  let old: Options | undefined;
  if (input && read(input).kind === 'walkthrough-video/timeline') old = readEditTimeline(input);
  if (['edit', 'preview'].includes(cmd) && !old) throw Error('Expected timeline.edit.json');
  if (cmd === 'rerun' && old && !old.source?.storyboard) throw Error('Original storyboard unavailable');
  const source = old ? resolveFromTimeline(input, old) : null;
  if (cmd === 'rerun' && old?.source?.mode === 'mobile')
    throw Error(
      'Review device state and start a fresh mobile run. Never replay device actions with rerun.',
    );
  const prevDir = source?.dir || (opts.capture ? path.dirname(path.resolve(opts.capture)) : '');
  const explicitMovie = /\.(mp4|webm)$/i.test(opts.out || '') ? path.resolve(opts.out) : '';
  if (opts.jobs != null && !['1', '2'].includes(opts.jobs)) throw Error('Expected --jobs 1 or 2');
  if (!reuse) {
    const outputs = variants({ ...old?.settings, ...opts });
    if (explicitMovie && outputs.length > 1) throw Error('Use an output directory for multiple videos');
  }
  if (explicitMovie) opts.format = path.extname(explicitMovie).slice(1).toLowerCase();
  selectDelivery(
    { codec: opts.codec, hardware: opts.hardware, format: opts.format, logo: false, audio: false },
    { h264: true, hevc: true, av1: true, vp9: true, aac: true, opus: true },
  );
  rate(opts.bitrate, 1920 * 1080);
  sizeBudget(opts['max-size']);
  const out = mkdir(
    path.resolve(explicitMovie ? path.dirname(explicitMovie) : opts.out || prevDir || 'demo-out'),
  );
  const job = randomUUID(),
    lock = acquireLock(out, job);
  const start = Date.now();
  const state = path.join(out, 'job.json');
  let directory = '',
    stage = '';
  const mark = (name: string, extra: Options = {}) => {
    stage = name;
    save(state, { job, stage, capture: directory, elapsedMs: Date.now() - start, ...extra });
  };
  try {
    if (production && fs.readdirSync(out).some(n=>n!=='.wv.lock'))
      throw Error('Use a fresh production directory. Existing output was preserved.');
    if (mobile) checkFreshMobileOutput(out);
    if (direction && fs.readdirSync(out).some(n=>n!=='.wv.lock')) throw Error('Use a new director output directory. No action was replayed.');
    if (direction?.inspect) {
      mark('inspecting');
      await inspectDirection(direction,out);
      mark('observed');
      return;
    }
    mark('preflight');
    if (discover) save(path.join(out, 'url-plan.json'), { job, verified: false, status: 'loading' });
    let tl: Timeline, doc: Options, story, summary;
    let tlFile = path.join(out, 'timeline.edit.json');
    if (reuse) {
      const origin = source?.capture || path.resolve(opts.capture);
      const editFile = old
        ? input
        : opts.timeline
          ? path.resolve(opts.timeline)
          : path.resolve(origin, '..', 'timeline.edit.json');
      if (!opts['no-timeline'] && fs.existsSync(editFile)) {
        doc = old || readEditTimeline(editFile);
        tlFile = editFile;
        const s = resolveFromTimeline(editFile, doc);
        if (s.storyboard && fs.existsSync(s.storyboard) && actionChanges(doc, s.storyboard))
          console.error('Storyboard changed. Editing sealed pixels only. Use rerun for action changes.');
        if (doc.brand && !opts.brand) opts.brand = path.resolve(s.dir, doc.brand);
        for (const [k, v] of Object.entries(doc.settings || {})) opts[k] ??= v;
      } else doc = { cards: {}, steps: [] };
      const loaded = loadSource(origin);
      tl = loaded.tl;
      if (tl.meta.urlTour) {
        delete opts.title;
        delete opts.tagline;
      }
      directory = loaded.dir;
      if (tl.mode === 'mobile') opts.aspect ??= '9:16';
    } else {
      let storyPath = source?.storyboard || input || path.join(out, 'storyboard.json'),
        board: Options;
      const proposal = mobile ? planMobileJob(opts) : undefined;
      if (direction) {
        board = directorBoard(direction);
        storyPath = path.join(out, 'storyboard.json');
      } else if (proposal) {
        if (!proposal.story || proposal.needsReview) {
          save(path.join(out, 'mobile-plan.json'), proposal);
          mark('review');
          console.log(JSON.stringify(proposal, null, 2));
          process.exitCode = 2;
          return;
        }
        board = proposal.story;
        storyPath = path.join(out, 'mobile-story.json');
      } else if (cmd === 'auto') {
        board = { url: opts.url, title: opts.title, lang: opts.locale };
        if (opts.serve) board.serve = { command: opts.serve, cwd: path.resolve(opts.cwd || '.') };
        if (!discover && opts['plan-only']) {
          const steps = splitClauses(opts.task).map((clause) => ({
            clause,
            intent: detectIntent(clause) ?? 'unknown',
            verified: false,
          }));
          const draft = {
            ...board,
            task: opts.task,
            steps,
            needsReview: true,
            reason: 'No interactions performed. Use a demo project or a reviewed storyboard.',
          };
          save(path.join(out, 'intent.json'), draft);
          mark('review');
          console.log(JSON.stringify(draft));
          return;
        }
      } else if (cmd === 'launch') {
        summary = analyzeDiff({
          repo: opts.repo || '.',
          base: opts.base,
          diff: opts.diff,
          staged: !!opts.staged,
          working: !!opts.working,
          pr: opts.pr,
        });
        story = await buildLaunchStoryboard(summary, { ...opts, v2: true, repo: opts.repo || '.' });
        board = story.storyboard;
        storyPath = path.join(out, 'storyboard.launch.json');
        save(storyPath, board);
        save(path.join(out, 'diff-summary.json'), summary);
        if (process.env.WV_LOCAL_ORIGIN && !board._launch?.hero) {
          mark('review');
          return;
        }
        if (opts['dry-run']) {
          writeLaunchPack(out, { summary, story, renders: [] });
          mark('review');
          return;
        }
      } else {
        board = read(storyPath);
        // A recording file is data, never authorization to execute a program.
        delete board.serve;
        if (opts.serve) board.serve = { command: opts.serve, cwd: path.resolve(opts.cwd || '.') };
        if (typeof board.url === 'string' && board.url.startsWith('./')) {
          const base = path.dirname(storyPath);
          const local = path.resolve(base, board.url);
          if (
            !local.startsWith(base + path.sep) ||
            !local.endsWith('.html') ||
            !fs.statSync(local).isFile()
          )
            throw Error('Expected a local HTML page within the storyboard directory');
          board.url = pathToFileURL(local).href;
        }
      }
      if ('privacy-rules' in opts) board.privacy = mergePrivacy(board.privacy, read(opts['privacy-rules']));
      const tourFile = path.join(out, 'url-plan.json');
      let tour: Awaited<ReturnType<typeof prepareTour>>;
      if (discover) {
        mark('discovery');
        tour = await prepareTour(board, opts, captureLayout({ auto: true }, opts, 'standard'),
          plan => save(tourFile, { job, ...plan }));
        if (!tour) {
          mark('review');
          console.log(JSON.stringify(read(tourFile), null, 2));
          return;
        }
        board = tour.board;
      }
      const prior = path.join(out, 'timeline.edit.json');
      if (cmd === 'rerun' && !old && fs.existsSync(prior)) old = readEditTimeline(prior);
      if (!mobile && !board.url) throw Error('Missing product URL');
      if (cmd !== 'auto' && (!Array.isArray(board.steps) || !board.steps.length))
        throw Error('No storyboard actions');
      if (cmd !== 'auto' && board.steps.some((s: Options) => s.uncertain))
        throw Error('Resolve uncertain steps before recording');
      if (!mobile && cmd !== 'auto' && opts.task) throw Error('Use auto for one-sentence tasks');
      directory = mkdir(
        path.join(out, fs.existsSync(path.join(out, 'capture')) ? 'capture-' + job : 'capture'),
      );
      mark('recording');
      const result = direction ? await filmDirection(direction,out,directory,board) : proposal
        ? await recordMobile(opts, proposal, directory, out)
        : await record(board, directory, path.dirname(storyPath), opts);
      tl = result.tl;
      if (tour) {
        const verified = result.board.steps.filter((step: Options) => step.opportunity);
        if (verified.length !== tour.job.steps.length || verified.some((step: Options) => !step.confirmed))
          throw Error('The recorded outcome could not be verified.');
        const steps = tour.job.steps.map((step, i) => ({ ...step, ...verified[i].confirmed }));
        save(tourFile, { job, ...tour.job, steps, status: 'verified', verified: true });
      }
      if (cmd === 'auto' || direction) {
        if (fs.existsSync(storyPath)) storyPath = path.join(out, 'storyboard-' + job + '.json');
        save(storyPath, result.board);
      }
      mark('sealed');
      doc = buildEditTimeline({
        timeline: tl,
        storyboard: result.board,
        storyboardPath: storyPath,
        outDir: out,
        captureDir: directory,
      });
      if (mobile) {
        doc.source.mode = 'mobile';
        doc.about =
          'Edit captions and framing with walkthrough edit. For new actions, review the device state and start a fresh mobile run.';
      }
      if (direction) {
        doc.about = tl.meta.multicam
          ? 'The synchronized layout is sealed. Edit captions with walkthrough edit. For different actions, verify state and inspect a fresh scene.'
          : 'Edit captions and framing with walkthrough edit. For new actions, inspect the current interface and start a fresh director run.';
      }
      doc.version = 2;
      doc.source.captureId = tl.captureId;
      if (old) {
        copyEdits(doc, old);
        for (const [k, v] of Object.entries(old.settings || {})) opts[k] ??= v;
      }
      if (tl.meta.urlTour) {
        // Only use the privacy-checked editorial copy in the storyboard.
        // CLI overrides would otherwise reappear in both the plan and settings.
        delete opts.title;
        delete opts.tagline;
      }
      if (board.brand) opts.brand ??= path.resolve(path.dirname(storyPath), board.brand);
      if (opts.brand && opts.brand !== 'none') doc.brand = path.relative(out, path.resolve(opts.brand));
      else if (opts.brand === 'none') delete doc.brand;
      if (fs.existsSync(tlFile)) fs.copyFileSync(tlFile, path.join(out, 'timeline.' + job + '.json'));
      doc.settings = Object.fromEntries(
        [
          'template',
          'fps',
          'aspect',
          'quality',
          'tagline',
          'title',
          'polish',
          'sfx',
          'sfx-gain',
          'no-sfx',
          'credit',
          'voice',
          'voice-name',
          'beat-sync',
          'bpm',
          'no-cards',
          'no-trim',
        ]
          .filter((k) => k in opts)
          .map((k) => [k, opts[k]]),
      );
      save(tlFile, doc);
      if (cmd === 'record') {
        mark('complete');
        console.log(directory);
        return;
      }
    }
    if (doc.source?.captureId && doc.source.captureId !== tl.captureId)
      throw Error('Edit and source IDs differ');
    if (opts.changes) {
      if (!reuse || !old) throw Error('--changes requires edit or preview with timeline.edit.json');
      doc = changeSteps(doc, read(opts.changes), tl.captureId);
      if (cmd === 'edit') {
        const oldDir = path.dirname(input);
        const relative = (file: string) => path.relative(out, path.resolve(oldDir, file)) || '.';
        for (const k of ['capture', 'storyboard', 'storyboardDir'])
          if (doc.source[k]) doc.source[k] = relative(doc.source[k]);
        if (doc.brand) doc.brand = relative(doc.brand);
        tlFile = path.join(out, 'timeline.edit.json');
        if (fs.existsSync(tlFile)) fs.copyFileSync(tlFile, path.join(out, 'timeline.' + job + '.json'));
        save(tlFile, doc);
      }
    }
    // An edit may supply presentation settings, never a speech server.
    if (speechServer) opts['neural-url']=speechServer;
    else delete opts['neural-url'];
    opts.production=production;
    if (production && (opts.lang || opts.script)) {
      const packet=opts.script ? read(opts.script) : undefined;
      if (!opts.lang && packet?.translations) opts.lang=Object.keys(packet.translations).join(',');
      if (!opts.lang) throw Error('Choose output languages with --lang.');
      const locales = String(opts.lang).split(',');
      if (opts.voice && opts['voice-name'] && locales.length>1)
        throw Error('Use automatic voices for a multilingual batch or name one voice per export.');
      if (new Set(locales).size !== locales.length) throw Error('Duplicate output languages.');
      const {request,missing}=missingText(doc,locales,tl.meta.lang,tl.meta.i18n,packet);
      if(missing.length) {
        const requestFile = path.join(out,'translation-request.json');
        save(requestFile,request);
        mark('translation-required',{missing,requestFile,edit:tlFile});
        console.log(JSON.stringify({stage:'translation-required',missing,requestFile,edit:tlFile}));
        process.exitCode=2;
        return;
      }
      opts.scriptRows=request.translations;
    }
    if (production && opts.voice && !speechServer && !['darwin','win32'].includes(process.platform))
      throw Error('Install a local neural service or use an available system voice.');
    const jobs = variants(opts);
    if (explicitMovie && jobs.length > 1) throw Error('Use an output directory for multiple videos');
    const concurrency = workers(opts, jobs.length, out);
    const renders = await ordered(jobs, concurrency, async ({ lang, template, aspect }, encoded): Promise<Options> => {
      const dest = mkdir(path.join(out, lang)),
        o: Options = { ...opts, aspect };
      const stem = explicitMovie
        ? explicitMovie.slice(0, -path.extname(explicitMovie).length)
        : path.join(dest, template + '_' + aspect.replace(':', 'x'));
      mark('planning');
      if (o['no-sfx']) o.sfx = false;
      // Select the least invasive camera correction before synthesis/encoding.
      // Never change a directed gesture, user lock or the recorded source.
      let edit=doc;
      let decisions;
      if(production && tl.meta.urlTour && !doc.camera?.maxScale && !doc.steps.some((s:Options)=>s.lock)) {
        const draft={...o,voice:false,'no-preview':true};
        const candidates = new Map<number,Options>();
        const base = quality(await present(tl,doc,draft,template,lang),tl);
        if (base.warnings.length) {
          for(const limit of [1.35,1.12]) {
            const cut={...doc,camera:{...doc.camera,maxScale:limit}};
            candidates.set(limit,{cut,qa:quality(await present(tl,cut,draft,template,lang),tl)});
          }
        }
        const {attempts,selected}=improve(base,limit=>candidates.get(limit)!.qa);
        const limit=attempts[selected].maxScale;
        if(limit) edit=candidates.get(limit)!.cut;
        decisions={attempts,selected};
      }
      const plan = await present(tl,edit,o,template,lang);
      const report = quality(plan, tl);
      plan.warnings = report.warnings;
      save(stem + '.plan.json', plan);
      const wav = o['audio-file'] || o.sfx || o.polish || o.voice ? mixBytes(plan, o) : undefined;
      let review;
      if (!opts['no-preview'] || cmd === 'preview') {
        mark('preview');
        review = await preview(plan, directory, stem, o, wav);
        console.error('[preview]', review);
      }
      let product: Options = {};
      if (cmd !== 'preview') {
        mark('rendering');
        product = await render(plan, directory, stem + '.mp4', o, tl, wav, encoded);
        report.warnings.push(...(product.typography ?? []));
        for (const check of product.sourceChanges ?? [])
          if (check.changed < Math.max(6, check.samples * 0.0002))
            report.warnings.push('Step ' + (check.step + (tl.meta.directed ? 0 : 1)) + ' — no clear ' + check.kind + ' change in masked source');
        for (const check of product.decodedResults ?? [])
          if (check.contrast < 16 && !check.effect)
            report.warnings.push('Step ' + (check.step + 1) + ' — exported result is nearly blank at frame ' + check.at);
        const camera = product.decodedCamera;
        if (camera && (camera.unknown || camera.longest >= 3 || camera.stationary / camera.samples >= 0.05)) {
          report.warnings.push('Decoded camera motion needs review');
        }
        const motion = product.decodedMotion;
        if (
          motion &&
          (!motion.samples ||
            motion.stationary / motion.samples >= 0.05 ||
            motion.longest >= 3 ||
            motion.unknown)
        ) {
          report.warnings.push('Decoded motion needs review');
        }
        mark('verifying');
      }
      if(production) fs.writeFileSync(stem+'.vtt',subtitles(plan),{mode:0o600});
      return {
        ...(production?{plannedFrames:plan.frames.length,subtitles:stem+'.vtt',decisions,
          narration:o.voice?(o['neural-url']?'local-neural':'system'):'off'}:{}),
        template,
        aspect,
        lang,
        review,
        mode: tl.mode,
        captureId: tl.captureId,
        plan: stem + '.plan.json',
        ...product,
        completedMs: Date.now() - start,
        qa: deliveryQuality(report, product, o),
      };
    });
    if (summary && story) writeLaunchPack(out, { summary, story, renders: renders as never[] });
    const report = {
      version: 3,
      engine: 'canvas-webcodecs',
      job,
      capture: directory,
      mode: tl.mode,
      source: tl.capture,
      locale: tl.meta.lang,
      calibration: tl.calibration,
      edit: tlFile,
      renders,
      concurrency,
      elapsedMs: Date.now() - start,
    };
    save(path.join(out, cmd === 'preview' ? 'preview-report.json' : 'render-report.json'), report);
    if(production) {
      const status=verdict(renders,jobs.length);
      const receipt={job,status,captureId:tl.captureId,source:tl.meta.urlTour?'url':tl.mode,
        reviewRequired:true,variants:renders.map(r=>({lang:r.lang,aspect:r.aspect,
          decoded:r.output?.decodedFrames,expected:r.plannedFrames,qa:r.qa.status,
          warnings:r.qa.warnings,decisions:r.decisions})),
        files:status==='checked'?renders.map(r=>({file:r.file,subtitles:r.subtitles})):[]};
      save(path.join(out,'production.json'),receipt);
      if(status==='blocked') throw Error('Incomplete production evidence. See production.json.');
      if(status==='review') {
        mark('review');console.log(JSON.stringify(receipt));process.exitCode=2;return;
      }
    }
    if (renders.some(r => r.qa.status === 'blocked'))
      throw Error('Director verification failed. See render-report.json.');
    mark('complete', { review: renders.some((r) => r.qa.status === 'review') });
    console.log(JSON.stringify(report, null, 2));
  } catch (e) {
    if (discover && stage && ['preflight', 'discovery', 'recording'].includes(stage)) {
      const file = path.join(out, 'url-plan.json');
      const prior = fs.existsSync(file) ? read(file) : {};
      if (prior.job === job && prior.status !== 'blocked')
        save(file, { ...prior, verified: false, status: 'failed', failedStage: stage });
    }
    if (stage) mark('failed', { failedStage: stage, reason: (e as Error).message.split('\n')[0] });
    throw e;
  } finally {
    if (read(lock).id === job) fs.unlinkSync(lock);
  }
}
