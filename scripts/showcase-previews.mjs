// Maintainer-only README excerpts. These local tools are never packaged,
// fetched or invoked by the Skill, the CLI or npm run showcase.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';

const root = path.resolve(import.meta.dirname, '..');
const gallery = path.resolve(process.argv[2] ?? 'out/v4.1-showcase');
const dest = path.join(root, 'docs/previews');
const run = (command, args) => execFileSync(command, args, { stdio: ['ignore', 'ignore', 'pipe'] });
const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'wv-readme-'));
const locales = ['en', 'zh-CN', 'ja', 'de'];
try {
  for (const locale of locales) {
    const dir = path.join(gallery, locale);
    const manifest = JSON.parse(fs.readFileSync(path.join(dir, 'manifest.json'), 'utf8'));
    assert.equal(manifest.locale, locale);
    const inputs = [];
    for (const name of ['web', 'ios', 'android']) {
      const info = manifest.outputs.find(o => o.name === name);
      const movie = path.join(dir, name + '.mp4');
      assert.equal(createHash('sha256').update(fs.readFileSync(movie)).digest('hex'), info.sha256);
      // Align the task submission and phone filter reveal. Do not retime UI motion.
      const t = name === 'web' ? info.clicks[2] / 60 - 0.87 : info.clicks[0] / 60 - 2.09;
      assert.ok(t >= 0 && t + 5.2 <= info.duration);
      inputs.push('-ss', t.toFixed(4), '-i', movie);
    }
    const frames = path.join(temp, locale);
    fs.mkdirSync(frames);
    const filter = [736, 232, 232].map((w, i) =>
      '[' + i + ':v]fps=10,scale=' + w + ':414:flags=lanczos,setsar=1[v' + i + ']'
    ).join(';') + ';[v0][v1][v2]xstack=inputs=3:layout=0_0|746_0|988_0:fill=0x111219[out]';
    run('ffmpeg', ['-nostdin', '-loglevel', 'error', ...inputs, '-an', '-filter_complex', filter,
      '-map', '[out]', '-frames:v', '52', path.join(frames, '%02d.png')]);
    const files = fs.readdirSync(frames).sort().map(f => path.join(frames, f));
    assert.equal(files.length, 52);
    const animated = path.join(temp, locale + '.webp');
    run('img2webp', ['-loop', '0', '-min_size', '-m', '4', '-lossy', '-q', '82',
      '-d', '100', ...files.slice(0, -1), '-d', '850', files.at(-1), '-o', animated]);
    run('cwebp', ['-quiet', '-q', '89', files.at(-1), '-o', path.join(temp, locale + '-still.webp')]);
    console.log(locale, '52 frames', fs.statSync(animated).size, 'bytes');
    fs.rmSync(frames, { recursive: true });
  }
  fs.mkdirSync(dest, { recursive: true });
  for (const file of fs.readdirSync(temp))
    fs.copyFileSync(path.join(temp, file), path.join(dest, file));
} finally {
  fs.rmSync(temp, { recursive: true, force: true });
}
