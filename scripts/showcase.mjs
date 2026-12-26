// Maintainer-only gallery builder. The mobile examples are data-only host-agent
// recipes pinned to the exact public fixtures. Never rewrite their source digest.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash, randomUUID } from 'node:crypto';
import { parseArgs } from 'node:util';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';

const root = path.resolve(import.meta.dirname, '..');
const read = file => JSON.parse(fs.readFileSync(file, 'utf8'));
const save = (file, object) => fs.writeFileSync(file, JSON.stringify(object, null, 2) + '\n', { flag: 'wx' });
const examples = path.join(root, 'examples/source-tutorial');
const all = read(path.join(examples, 'captions.json'));
const { values } = parseArgs({ options: {
  locale: { type: 'string' }, out: { type: 'string', default: 'out/v4.1-showcase' },
  plan: { type: 'boolean' }, index: { type: 'boolean' },
}});
if (values.index && (values.locale || values.plan)) throw Error('Use --index by itself.');
const languages = values.index ? [] : values.locale ? [values.locale] : Object.keys(all);
const folder = path.resolve(values.out);
const cli = path.join(root, 'packages/cli/dist/cli.mjs');
if (!fs.existsSync(cli)) throw Error('Run npm run build first.');
function run(args) {
  const p = spawnSync(process.execPath, [cli, ...args], {
    cwd: root, env: { ...process.env, WV_OFFLINE: '1' },
    encoding: 'utf8', timeout: 600000, maxBuffer: 8 * 1024 * 1024,
  });
  if (p.status !== 0) throw p.error || Error(p.stderr.slice(-1200));
  return p.stdout;
}
function check(report, width, height) {
  if (report.mode === 'standard') {
    // Retain the source-cadence warning in the manifest. These are 60 Hz
    // composites of a variable-rate source. Require real, decoded motion.
    assert.deepEqual(report.qa.warnings, ['60 fps composition. Source has variable cadence.']);
    const meter = report.decodedCamera;
    assert.ok(meter && meter.samples >= 8 && !meter.stationary && !meter.unknown, JSON.stringify(meter));
  } else assert.equal(report.qa.status, 'checked', JSON.stringify(report.qa.warnings));
  assert.equal(report.format, 'mp4');
  assert.equal(report.codec, 'h264');
  assert.equal(report.audioCodec, 'aac');
  const o = report.output;
  assert.deepEqual([o.width, o.height, o.avg_frame_rate], [width, height, '60/1']);
  assert.equal(o.decodedFrames, report.qa.frames);
  assert.ok(o.maxPtsError <= 0.000501 && o.audio.peak > 0 && o.pixelFrames > 0);
}
function stageMovie(report, name, dir, info) {
  const file = path.join(dir, name + '.mp4');
  fs.copyFileSync(report.file, file, fs.constants.COPYFILE_EXCL);
  fs.copyFileSync(report.poster, path.join(dir, name + '.png'), fs.constants.COPYFILE_EXCL);
  const { width, height, decodedFrames, duration, maxPtsError } = report.output;
  return {
    name, ...info, width, height, decodedFrames, duration, maxPtsError,
    sha256: createHash('sha256').update(fs.readFileSync(file)).digest('hex'),
  };
}

for (const locale of languages) {
  if (!Object.hasOwn(all, locale)) throw Error('Unknown gallery language');
  const strings = all[locale];
  const dest = path.join(folder, locale);
  if (!values.plan && fs.existsSync(dest)) throw Error('Use a fresh gallery folder. Already present: ' + dest);
  if (!values.plan) fs.mkdirSync(folder, { recursive: true });
  const temp = fs.mkdtempSync(path.join(values.plan ? os.tmpdir() : folder, '.wv-showcase-'));
  const stage = path.join(temp, 'ready');
  fs.mkdirSync(stage);
  try {
    const planned = [];
    const common = ['--locale', locale, '--fps', '60', '--format', 'mp4', '--no-preview'];
    for (const platform of ['ios', 'android']) {
      const file = platform === 'android' ? 'LumoActivity.java' : 'Lumo.swift';
      const source = path.join(root, 'examples/mobile', platform, file);
      const recipe = read(path.join(examples, platform + '.json'));
      const step = recipe.steps[0];
      Object.assign(step.guide, strings.guide);
      step.title = strings.title;
      step.result = strings.result;
      const graph = path.join(temp, platform + '.json');
      save(graph, recipe);
      const opts = ['tutorial', strings.task, '--source', source, '--platform', platform,
        '--recipe', graph, '--quality', '4k', ...common];
      const data = JSON.parse(run(['studio', 'plan', ...opts]));
      const [{ evidence }] = data.jobs;
      assert.equal(evidence.digest, recipe.digest);
      assert.equal(evidence.method, 'agent-graph');
      assert.equal(data.locale, locale);
      planned.push({ platform, opts, digest: evidence.digest });
    }
    console.log(locale, 'source and motion plans verified');
    if (values.plan) continue;

    const outputs = [];
    const web = path.join(temp, 'web');
    run(['demo', '--mode', 'standard', '--sfx', '--aspect', '16:9,9:16', '--out', web, ...common]);
    const report = read(path.join(web, 'render-report.json'));
    assert.equal(report.locale, locale);
    assert.equal(report.renders.length, 2);
    const names = read(path.join(web, 'storyboard.json')).steps.filter(s => s.action === 'type').map(s => s.text);
    assert.ok(names.length === 2 && names[0] === names[1]);
    const actions = read(path.join(report.capture, 'timeline.json')).events.filter(e => e.subject === 'result');
    assert.deepEqual(actions.map(e => e.match), ['exact', 'exact']);
    assert.ok(Math.abs(actions[0].box.x - actions[1].box.x) < 3);
    for (const movie of report.renders) {
      const wide = movie.aspect === '16:9';
      check(movie, wide ? 1920 : 1080, wide ? 1080 : 1920);
      assert.equal(movie.captureId, report.renders[0].captureId);
      assert.ok(movie.sourceChanges.length === 3 && movie.sourceChanges.every(c => c.changed >= 8));
      assert.ok(movie.decodedResults.length >= 2 && movie.decodedResults.every(c => c.contrast >= 16));
      if (wide) assert.ok(movie.qa.framing.some(c => c.kind === 'field' && c.visible >= 0.99));
      const plan = read(movie.plan);
      const captions = [...new Set(plan.frames.map(f => f.caption).filter(Boolean))];
      const frames = plan.sounds.filter(s => s.kind === 'click').map(s => s.n);
      outputs.push(stageMovie(movie, wide ? 'web' : 'portrait', stage, {
        type: 'web', camera: movie.decodedCamera, warnings: movie.qa.warnings, captions, taskName: names[0], clicks: frames,
      }));
    }
    fs.rmSync(web, { recursive: true });
    for (const { platform, opts, digest } of planned) {
      const dir = path.join(temp, platform);
      run(['studio', ...opts, '--out', dir]);
      const movie = read(path.join(dir, platform, 'render-report.json'));
      check(movie, 2160, 3840);
      assert.equal(movie.deviceCapture, false);
      assert.equal(movie.evidence.digest, digest);
      assert.ok(movie.studioChecks[0].feedbackPixels >= 8);
      outputs.push(stageMovie(movie, platform, stage, {
        type: 'simulation', digest, clicks: movie.shots.map(s => s.hit),
        feedbackPixels: movie.studioChecks[0].feedbackPixels,
      }));
      fs.rmSync(dir, { recursive: true });
    }
    save(path.join(stage, 'manifest.json'), { version: read(path.join(root, 'package.json')).version, locale, outputs });
    fs.renameSync(stage, dest);
    console.log(locale, outputs.map(x => [x.name, x.decodedFrames]));
  } finally {
    fs.rmSync(temp, { recursive: true, force: true });
  }
}
if (!values.plan) {
  const template = fs.readFileSync(path.join(examples, 'gallery.html'), 'utf8');
  const ready = Object.keys(all).filter(key => fs.existsSync(path.join(folder, key, 'manifest.json')));
  if (!ready.length) throw Error('No rendered gallery available.');
  const file = path.join(folder, 'index.html');
  const stamp = '<!-- walkthrough-video local gallery -->';
  if (fs.existsSync(file) && !fs.readFileSync(file, 'utf8').startsWith(stamp))
    throw Error('A different index.html already exists at ' + folder);
  const staging = file + '.' + randomUUID();
  fs.writeFileSync(staging, stamp + '\n' + template.replace('/*LOCALES*/[]', JSON.stringify(ready)), { flag: 'wx' });
  fs.renameSync(staging, file);
  console.log(file);
}
