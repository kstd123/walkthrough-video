#!/usr/bin/env node
// walkthrough-video CLI
//   walkthrough-video run <storyboard.json> [options]   capture + render (starts the app if needed)
//   walkthrough-video record <storyboard.json>          capture only
//   walkthrough-video render --capture <dir>            re-render an existing capture (new template/aspect)
//   walkthrough-video explore --url <url> [--serve cmd] suggest a storyboard by exploring the app
//   walkthrough-video templates                         list templates
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { record, loadStoryboard } from './record.mjs';
import { explore } from './explore.mjs';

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

// P2: render once per requested language (--lang zh,en,ja,es); other languages reuse the same capture.
function renderLangs(capture, opts, outDir) {
  const langs = opts.lang ? String(opts.lang).split(',').map((s) => s.trim()).filter(Boolean) : [null];
  if (langs.length === 1) return renderAll(capture, opts, outDir, langs[0]);
  const all = [];
  for (const l of langs) {
    const sub = path.join(outDir, l);
    for (const r of renderAll(capture, { ...opts, out: undefined }, sub, l)) all.push({ ...r, lang: l });
  }
  fs.mkdirSync(outDir, { recursive: true });
  fs.writeFileSync(path.join(outDir, 'render-report.json'), JSON.stringify(all, null, 2));
  return all;
}

function renderOne(capture, tpl, aspect, out, opts, lang) {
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
  if (opts.webp) args.push('--webp');
  if (opts['max-size']) args.push('--max-size', String(opts['max-size']));
  if (opts['no-blur']) args.push('--no-blur');
  if (opts['blur-strength']) args.push('--blur-strength', String(opts['blur-strength']));
  if (lang) args.push('--lang', lang);
  if (opts['source-lang']) args.push('--source-lang', String(opts['source-lang']));
  if (opts.translations) args.push('--translations', path.resolve(String(opts.translations)));
  const r = spawnSync('python3', args, { stdio: ['ignore', 'pipe', 'inherit'], encoding: 'utf8' });
  if (r.status !== 0) throw new Error('render failed for ' + tpl + ' ' + (aspect || ''));
  return JSON.parse(r.stdout.trim().split('\n').pop());
}

function renderAll(capture, opts, outDir, lang = null) {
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
    results.push(renderOne(capture, t, a, out, opts, lang));
  }
  fs.writeFileSync(path.join(outDir, 'render-report.json'), JSON.stringify(results, null, 2));
  return results;
}

const HELP = `walkthrough-video — turn a running web app into a publish-ready demo video

Usage:
  walkthrough-video run <storyboard.json> [--template a,b] [--aspect 16:9,1:1,9:16] [--out dir] [--gif] [--music] [--beat-sync] [--frames]
       [--webp] [--max-size 5MB] [--lang zh,en,ja,es] [--translations file.json] [--no-blur]
  walkthrough-video record <storyboard.json> [--out dir]
  walkthrough-video render --capture <dir> [--template a,b] [--aspect ...] [--out dir|file.mp4]
       [--gif] [--webp] [--max-size 5MB] [--lang zh,en,ja,es] [--translations file.json] [--no-blur]
  walkthrough-video strings --capture <dir> [--storyboard sb.json]   list translatable texts (to fill a translations file)

P2 distribution options:
  --webp                 also export an animated WebP (in addition to MP4)
  --max-size 5MB         size budget for GIF/WebP; width/fps/palette are stepped down until it fits
  --lang zh,en,ja,es     render caption + card text in these languages from the same capture (no re-recording);
                         writes <name>.narration.json (narration text) and <name>.i18n.json (translation sources)
  --translations f.json  user translations: {"zh": {"Source": "译文"}} or {"Source": {"zh": "译文"}}
  --source-lang en       language of the storyboard texts (default: storyboard.lang or en)
  --no-blur              disable privacy auto-blur (blur is on when the capture has privacy boxes)
  Translation hook: set WALKTHROUGH_TRANSLATE_CMD (JSON on stdin -> JSON on stdout). Voice hook: WALKTHROUGH_TTS_CMD.
  walkthrough-video explore --url <url> [--serve "<cmd>"] [--out storyboard.auto.json] [--title "..."]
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
  if (cmd === 'record' || cmd === 'run') {
    const file = opts._[1];
    if (!file) throw new Error('storyboard path required');
    const sb = loadStoryboard(file);
    const outDir = path.resolve(String(opts.out && !String(opts.out).endsWith('.mp4') ? opts.out : 'demo-out'));
    const capture = path.join(outDir, 'capture');
    await record(sb, { outDir: capture, baseDir: path.dirname(path.resolve(file)) });
    if (cmd === 'record') { console.log(capture); return; }
    const res = renderLangs(capture, opts, outDir);
    console.log(JSON.stringify(res, null, 2));
    return;
  }
  if (cmd === 'strings') {
    const texts = [];
    const add = (t) => { if (t && !texts.includes(String(t))) texts.push(String(t)); };
    if (opts.capture) {
      const tl = JSON.parse(fs.readFileSync(path.join(path.resolve(String(opts.capture)), 'timeline.json'), 'utf8'));
      const m = tl.meta || {};
      add(m.title); add(m.tagline); if (m.outro) { add(m.outro.headline); add(m.outro.cta); }
      for (const e of tl.events) { if (e.type === 'caption') add(e.text); if (e.type === 'scene') { add(e.title); add(e.subtitle); } }
    }
    const sbf = opts.storyboard || opts._[1];
    if (sbf) {
      const sb = loadStoryboard(sbf);
      add(sb.title); add(sb.tagline); if (sb.outro) { add(sb.outro.headline); add(sb.outro.cta); }
      for (const s of sb.steps || []) { add(s.caption); if (s.action === 'caption') add(s.text); if (s.action === 'scene' || s.scene) { add(s.title); add(s.subtitle); } }
    }
    if (!texts.length) throw new Error('strings needs --capture <dir> or --storyboard <file>');
    const out = {};
    for (const l of String(opts.lang || 'zh,ja,es').split(',')) out[l.trim()] = Object.fromEntries(texts.map((t) => [t, '']));
    console.log(JSON.stringify(out, null, 2));
    return;
  }
  if (cmd === 'render') {
    if (!opts.capture) throw new Error('--capture <dir> required');
    const capture = path.resolve(String(opts.capture));
    const outDir = path.resolve(String(opts.out && !String(opts.out).endsWith('.mp4') ? opts.out : path.join(capture, '..')));
    const res = renderLangs(capture, opts, outDir);
    console.log(JSON.stringify(res, null, 2));
    return;
  }
  throw new Error('unknown command ' + cmd + '\n' + HELP);
}

main().catch((e) => { console.error('[error] ' + (e.message || e)); process.exit(1); });
