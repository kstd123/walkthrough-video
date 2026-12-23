#!/usr/bin/env node
// walkthrough-video CLI
//   walkthrough-video run <storyboard.json> [options]   capture + render (starts the app if needed)
//   walkthrough-video record <storyboard.json>          capture only
//   walkthrough-video render --capture <dir>            re-render an existing capture (new template/aspect)
//   walkthrough-video explore --url <url> [--serve cmd] suggest a storyboard by exploring the app
//   walkthrough-video templates                         list templates
//   walkthrough-video edit <timeline.edit.json>         re-render from the saved capture using the edited timeline
//   walkthrough-video rerun <storyboard|timeline>       record again from the storyboard, then render
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { record, loadStoryboard } from './record.mjs';
import { explore } from './explore.mjs';
import { EDIT_FILE, writeEditTimeline, readEditTimeline, resolveFromTimeline, actionChanges } from './timeline.mjs';

// Brand kit: --brand <file>, or "brand" in the storyboard / timeline (relative to that file).
// Record which brand kit was used so edit / render reuse it later.
function rememberBrand(editFile, brand) {
  if (!brand || !fs.existsSync(editFile)) return;
  const doc = JSON.parse(fs.readFileSync(editFile, 'utf8'));
  doc.brand = path.relative(path.dirname(editFile), brand) || path.basename(brand);
  fs.writeFileSync(editFile, JSON.stringify(doc, null, 2) + '\n');
}

function brandPath(opts, fallback, baseDir) {
  if (opts.brand === false || opts.brand === 'none') return null;
  if (typeof opts.brand === 'string') return path.resolve(opts.brand);
  if (fallback) return path.resolve(baseDir || process.cwd(), fallback);
  return null;
}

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
  if (opts._brand) args.push('--brand', opts._brand);
  if (opts._edit) args.push('--edit-timeline', opts._edit);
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
  walkthrough-video render --capture <dir> [--template a,b] [--aspect ...] [--out dir|file.mp4] [--timeline <timeline.edit.json>] [--brand brand.json]
  walkthrough-video edit <timeline.edit.json> [--template ...] [--aspect ...] [--out dir] [--brand brand.json]
                                            re-render the saved capture with your edits (no browser)
  walkthrough-video rerun <storyboard.json | timeline.edit.json> [run options]
                                            record the storyboard again and render (after UI or action changes)

P3 options: --brand <brand.json> applies a brand kit (logo, primaryColor, font, intro/outro cards).
            --timeline <timeline.edit.json> applies an edited timeline when rendering a capture.
            --no-timeline ignores <out>/timeline.edit.json.  --brand none disables a brand set in the timeline.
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
    const tl = JSON.parse(fs.readFileSync(path.join(capture, 'timeline.json'), 'utf8'));
    const editFile = writeEditTimeline({ timeline: tl, storyboard: sb, storyboardPath: path.resolve(file), outDir, captureDir: capture });
    console.error('[timeline] editable description: ' + editFile);
    opts._brand = brandPath(opts, sb.brand, path.dirname(path.resolve(file)));
    rememberBrand(editFile, opts._brand);
    if (cmd === 'record') { console.log(capture); return; }
    if (!opts['no-timeline']) opts._edit = editFile;
    const res = renderAll(capture, opts, outDir);
    console.log(JSON.stringify(res, null, 2));
    return;
  }
  if (cmd === 'render') {
    if (!opts.capture) throw new Error('--capture <dir> required');
    const capture = path.resolve(String(opts.capture));
    const outDir = path.resolve(String(opts.out && !String(opts.out).endsWith('.mp4') ? opts.out : path.join(capture, '..')));
    let tlFile = typeof opts.timeline === 'string' ? path.resolve(opts.timeline) : path.join(capture, '..', EDIT_FILE);
    let doc = null;
    if (!opts['no-timeline'] && fs.existsSync(tlFile)) { doc = readEditTimeline(tlFile); opts._edit = tlFile; }
    const r = doc ? resolveFromTimeline(tlFile, doc) : null;
    opts._brand = brandPath(opts, doc && doc.brand, r ? r.dir : capture);
    const res = renderAll(capture, opts, outDir);
    console.log(JSON.stringify(res, null, 2));
    return;
  }
  if (cmd === 'edit') {
    const tlFile = path.resolve(String(opts._[1] || opts.timeline || ''));
    if (!opts._[1] && !opts.timeline) throw new Error('edit <timeline.edit.json> required');
    const doc = readEditTimeline(tlFile);
    const r = resolveFromTimeline(tlFile, doc);
    if (!fs.existsSync(path.join(r.capture, 'raw.webm'))) throw new Error('saved capture not found: ' + r.capture + ' (run or rerun first)');
    if (actionChanges(doc, r.storyboard)) console.error('[timeline] note: the storyboard\'s action steps changed since this capture. Edits to captions/zooms are applied, but action changes need: node scripts/cli.mjs rerun ' + path.relative(process.cwd(), tlFile));
    const outDir = path.resolve(String(opts.out && !String(opts.out).endsWith('.mp4') ? opts.out : r.dir));
    console.error('[edit] re-rendering from saved capture ' + r.capture + ' (browser is not started)');
    opts._edit = tlFile;
    opts._brand = brandPath(opts, doc.brand, r.dir);
    const t0 = Date.now();
    const res = renderAll(r.capture, opts, outDir);
    console.error('[edit] done in ' + ((Date.now() - t0) / 1000).toFixed(1) + 's');
    console.log(JSON.stringify(res, null, 2));
    return;
  }
  if (cmd === 'rerun') {
    let file = opts._[1];
    if (!file) throw new Error('rerun <storyboard.json | timeline.edit.json> required');
    file = path.resolve(file);
    let sb, baseDir, outDir;
    if (path.basename(file) === EDIT_FILE || (file.endsWith('.json') && JSON.parse(fs.readFileSync(file, 'utf8') || '{}').kind === 'walkthrough-video/timeline')) {
      const doc = readEditTimeline(file);
      const r = resolveFromTimeline(file, doc);
      if (!r.storyboard) throw new Error('timeline has no source.storyboard; pass the storyboard path instead');
      sb = loadStoryboard(r.storyboard); baseDir = r.storyboardDir; file = r.storyboard;
      outDir = path.resolve(String(opts.out && !String(opts.out).endsWith('.mp4') ? opts.out : r.dir));
      var tlDoc = doc, tlDir = r.dir;
    } else {
      sb = loadStoryboard(file); baseDir = path.dirname(file);
      outDir = path.resolve(String(opts.out && !String(opts.out).endsWith('.mp4') ? opts.out : 'demo-out'));
    }
    const capture = path.join(outDir, 'capture');
    console.error('[rerun] recording ' + file + ' again');
    await record(sb, { outDir: capture, baseDir });
    const tl = JSON.parse(fs.readFileSync(path.join(capture, 'timeline.json'), 'utf8'));
    const editFile = path.join(outDir, EDIT_FILE);
    if (typeof tlDoc !== 'undefined' && fs.existsSync(editFile)) {
      // keep the user's caption/zoom/card edits: carry them over to the fresh timeline by step index
      const fresh = JSON.parse(JSON.stringify(tlDoc));
      const rebuilt = JSON.parse(fs.readFileSync(writeEditTimeline({ timeline: tl, storyboard: sb, storyboardPath: file, outDir, captureDir: capture }), 'utf8'));
      const oldSteps = new Map((fresh.steps || []).map((x) => [x.step, x]));
      rebuilt.steps = rebuilt.steps.map((n) => {
        const o = oldSteps.get(n.step);
        if (!o) return n;
        const m = { ...n };
        for (const k of ['caption', 'zoom', 'zoomOut', 'title', 'subtitle']) if (k in o) m[k] = o[k];
        return m;
      });
      if (fresh.cards) rebuilt.cards = fresh.cards;
      if (fresh.camera) rebuilt.camera = fresh.camera;
      if (fresh.brand) rebuilt.brand = fresh.brand;
      fs.writeFileSync(editFile, JSON.stringify(rebuilt, null, 2) + '\n');
      console.error('[timeline] re-recorded; kept caption/zoom/card edits in ' + editFile);
    } else {
      writeEditTimeline({ timeline: tl, storyboard: sb, storyboardPath: file, outDir, captureDir: capture });
    }
    opts._brand = brandPath(opts, (typeof tlDoc !== 'undefined' && tlDoc.brand) ? path.resolve(tlDir, tlDoc.brand) : sb.brand, baseDir);
    rememberBrand(editFile, opts._brand);
    if (!opts['no-timeline']) opts._edit = editFile;
    const res = renderAll(capture, opts, outDir);
    console.log(JSON.stringify(res, null, 2));
    return;
  }
  throw new Error('unknown command ' + cmd + '\n' + HELP);
}

main().catch((e) => { console.error('[error] ' + (e.message || e)); process.exit(1); });
