#!/usr/bin/env node
// walkthrough-video CLI
//   walkthrough-video run <storyboard.json> [options]   capture + render (starts the app if needed)
//   walkthrough-video record <storyboard.json>          capture only
//   walkthrough-video render --capture <dir>            re-render an existing capture (new template/aspect)
//   walkthrough-video explore --url <url> [--serve cmd] suggest a storyboard by exploring the app
//   walkthrough-video templates                         list templates
//   walkthrough-video launch --url <url> ...            new button/page in a local git diff -> feature launch video + announcement pack
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { record, loadStoryboard } from './record.mjs';
import { explore } from './explore.mjs';
import { analyzeDiff, buildLaunchStoryboard, writeLaunchPack } from './diff_launch.mjs';

const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));

function parse(argv) {
  const opts = { _: [] };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a.startsWith('--')) {
      const k = a.slice(2);
      const v = argv[i + 1];
      if (v === undefined || v.startsWith('--')) opts[k] = true;
      else { opts[k] = v; i++; }
    } else opts._.push(a);
  }
  return opts;
}

function listTemplates() {
  return fs.readdirSync(path.join(ROOT, 'templates')).filter((f) => f.endsWith('.json')).map((f) => JSON.parse(fs.readFileSync(path.join(ROOT, 'templates', f), 'utf8')));
}

function renderOne(capture, tpl, aspect, out, opts) {
  const args = [path.join(ROOT, 'scripts', 'render.py'), '--capture', capture, '--template', tpl, '--out', out];
  if (aspect) args.push('--aspect', aspect);
  if (opts.gif) args.push('--gif');
  if (opts.music) args.push('--music');
  if (opts['beat-sync']) args.push('--beat-sync');
  if (opts.bpm) args.push('--bpm', String(opts.bpm));
  if (opts['no-cards']) args.push('--no-cards');
  if (opts.title) args.push('--title', String(opts.title));
  if (opts.tagline) args.push('--tagline', String(opts.tagline));
  if (opts.fps) args.push('--fps', String(opts.fps));
  if (opts.frames) args.push('--frames-dir', path.join(path.dirname(out), 'frames'));
  const r = spawnSync('python3', args, { stdio: ['ignore', 'pipe', 'inherit'], encoding: 'utf8' });
  if (r.status !== 0) throw new Error('render failed for ' + tpl + ' ' + (aspect || ''));
  return JSON.parse(r.stdout.trim().split('\n').pop());
}

function renderAll(capture, opts, outDir) {
  const tpls = String(opts.template || opts.templates || 'keynote-minimal').split(',').map((s) => s.trim()).filter(Boolean);
  const all = listTemplates();
  const jobs = [];
  for (const t of tpls) {
    const def = all.find((x) => x.id === t);
    if (!def && !fs.existsSync(t)) throw new Error('unknown template: ' + t + '. Available: ' + all.map((x) => x.id).join(', '));
    const aspects = opts.aspect ? String(opts.aspect).split(',') : opts.aspects ? String(opts.aspects).split(',') : [(def && def.defaultAspect) || '16:9'];
    for (const a of aspects) jobs.push([t, a.trim()]);
  }
  fs.mkdirSync(outDir, { recursive: true });
  const results = [];
  for (const [t, a] of jobs) {
    const name = jobs.length === 1 && opts.out && String(opts.out).endsWith('.mp4') ? path.basename(String(opts.out)) : t + '_' + a.replace(':', 'x') + '.mp4';
    const out = jobs.length === 1 && opts.out && String(opts.out).endsWith('.mp4') ? path.resolve(String(opts.out)) : path.join(outDir, name);
    console.error('[render] ' + t + ' ' + a + ' -> ' + out);
    results.push(renderOne(capture, t, a, out, opts));
  }
  fs.writeFileSync(path.join(outDir, 'render-report.json'), JSON.stringify(results, null, 2));
  return results;
}

const HELP = `walkthrough-video — turn a running web app into a publish-ready demo video

Usage:
  walkthrough-video run <storyboard.json> [--template a,b] [--aspect 16:9,1:1,9:16] [--out dir] [--gif] [--music] [--beat-sync] [--frames]
  walkthrough-video record <storyboard.json> [--out dir]
  walkthrough-video render --capture <dir> [--template a,b] [--aspect ...] [--out dir|file.mp4]
  walkthrough-video explore --url <url> [--serve "<cmd>"] [--out storyboard.auto.json] [--title "..."]
  walkthrough-video launch --url <url> [--serve "<cmd>"] [--repo <dir>] [--diff <range>|--base <ref>|--staged|--working|--pr <n>]
                  [--feature "..."] [--title "..."] [--template ...] [--aspect ...] [--out dir] [--gif] [--music] [--dry-run]
  walkthrough-video templates
`;

async function main() {
  const opts = parse(process.argv.slice(2));
  const cmd = opts._[0];
  if (!cmd || opts.help || cmd === 'help') { console.log(HELP); return; }
  if (cmd === 'templates') {
    for (const t of listTemplates()) console.log(t.id.padEnd(18) + ' ' + t.name + ' — ' + t.inspiredBy);
    return;
  }
  if (cmd === 'explore') {
    const sb = await explore(opts);
    const out = path.resolve(String(opts.out || 'storyboard.auto.json'));
    fs.writeFileSync(out, JSON.stringify(sb, null, 2));
    console.error('[explore] wrote ' + out);
    console.log(JSON.stringify(sb, null, 2));
    return;
  }
  if (cmd === 'launch') {
    const outDir = path.resolve(String(opts.out && !String(opts.out).endsWith('.mp4') ? opts.out : 'launch-out'));
    fs.mkdirSync(outDir, { recursive: true });
    const summary = analyzeDiff({ repo: opts.repo || '.', base: opts.base, diff: opts.diff, staged: !!opts.staged, working: !!opts.working, pr: opts.pr });
    fs.writeFileSync(path.join(outDir, 'diff-summary.json'), JSON.stringify(summary, null, 2));
    console.error('[launch] diff ' + summary.range + ': ' + summary.counts.elements + ' new UI elements, ' + summary.counts.routes + ' routes/links -> ' + path.join(outDir, 'diff-summary.json'));
    const story = await buildLaunchStoryboard(summary, { ...opts, repo: opts.repo || '.' });
    const sbFile = path.join(outDir, 'storyboard.launch.json');
    fs.writeFileSync(sbFile, JSON.stringify(story.storyboard, null, 2));
    console.error('[launch] storyboard -> ' + sbFile);
    for (const n of story.notes) console.error('[launch] note: ' + n);
    let renders = [];
    if (!opts['dry-run']) {
      const capture = path.join(outDir, 'capture');
      await record(story.storyboard, { outDir: capture, baseDir: outDir });
      const ropts = { ...opts };
      if (!ropts.title) ropts.title = story.title;
      if (ropts.out && String(ropts.out).endsWith('.mp4')) delete ropts.out;
      renders = renderAll(capture, ropts, outDir);
    }
    writeLaunchPack(outDir, { summary, story, renders });
    console.error('[launch] announcement drafts -> ' + path.join(outDir, 'launch-pack.md'));
    console.log(JSON.stringify({ outDir, feature: story.feature, detected: summary.counts, hero: story.storyboard._launch.hero, route: story.storyboard._launch.route, outcome: story.storyboard._launch.outcome, renders }, null, 2));
    return;
  }
  if (cmd === 'record' || cmd === 'run') {
    const file = opts._[1];
    if (!file) throw new Error('storyboard path required');
    const sb = loadStoryboard(file);
    const outDir = path.resolve(String(opts.out && !String(opts.out).endsWith('.mp4') ? opts.out : 'demo-out'));
    const capture = path.join(outDir, 'capture');
    await record(sb, { outDir: capture, baseDir: path.dirname(path.resolve(file)) });
    if (cmd === 'record') { console.log(capture); return; }
    const res = renderAll(capture, opts, outDir);
    console.log(JSON.stringify(res, null, 2));
    return;
  }
  if (cmd === 'render') {
    if (!opts.capture) throw new Error('--capture <dir> required');
    const capture = path.resolve(String(opts.capture));
    const outDir = path.resolve(String(opts.out && !String(opts.out).endsWith('.mp4') ? opts.out : path.join(capture, '..')));
    const res = renderAll(capture, opts, outDir);
    console.log(JSON.stringify(res, null, 2));
    return;
  }
  throw new Error('unknown command ' + cmd + '\n' + HELP);
}

main().catch((e) => { console.error('[error] ' + (e.message || e)); process.exit(1); });
