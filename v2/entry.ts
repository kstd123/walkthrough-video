import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { chromium } from 'playwright';
import { ensureBrowser } from '@remotion/renderer';
import { checkPreviewFlags } from '../scripts/safety.mjs';
import { root, native, status, mkdir, tool } from './common.ts';

process.umask(0o077);
const args = process.argv.slice(2);
const cmd = args[0] || 'help';
const run = (file: string, params: string[]) => {
  const s = spawnSync(file, params, { stdio: ['ignore', 2, 2] });
  if (s.status !== 0) throw s.error || Error(file + ' failed. Re-run setup to resume.');
};
async function start() {
  checkPreviewFlags(args);
  if (cmd === 'help' || cmd === '--help' || cmd === '-h') {
    console.log(
      'walkthrough setup | doctor | authorize | demo | auto --url URL --task "…" | run FILE | record FILE | rerun FILE | edit FILE | render --capture DIR | preview FILE | launch --url URL\n--mode auto|standard|native --out DIR --template NAME --aspect 16:9|1:1|9:16 --fps 30|60 --quality 1080p|4k --music --sfx --voice --lang zh,en --no-cards\nSee references/v2.md for options and recovery.',
    );
    return;
  }
  const inspect = cmd === 'doctor',
    setup = cmd === 'setup';
  const planning = args.includes('--plan-only');
  const recording =
    !planning && ['demo', 'auto', 'run', 'record', 'launch', 'rerun', 'explore'].includes(cmd);
  const needsHelper =
    setup ||
    inspect ||
    cmd === 'authorize' ||
    (recording && !args.includes('standard') && !args.includes('--mode=standard'));
  let info = needsHelper ? status() : { helper: false };
  if (!info.helper && !inspect && needsHelper) {
    if (spawnSync('/usr/bin/xcode-select', ['-p'], { stdio: 'ignore' }).status === 0) {
      mkdir(path.dirname(native));
      const temp = native + '.' + process.pid;
      const s = spawnSync(
        '/usr/bin/xcrun',
        [
          'swiftc',
          '-target',
          'arm64-apple-macosx15.0',
          '-O',
          '-parse-as-library',
          'native/Capture.swift',
          '-o',
          temp,
        ],
        { stdio: 'inherit' },
      );
      if (s.status === 0) fs.renameSync(temp, native);
      info = status();
    }
    if (!info.helper)
      console.error(
        'Native helper unavailable. Standard mode remains available. Install the Apple Silicon skill package for native capture.',
      );
  }
  if (cmd === 'authorize') {
    if (!info.helper) throw Error('Missing macOS capture helper.');
    run(native, ['authorize']);
    return;
  }
  if ((setup || recording) && !fs.existsSync(chromium.executablePath()))
    run(process.execPath, ['node_modules/playwright/cli.js', 'install', 'chromium', '--no-shell']);
  const manifest = path.join(root, 'node_modules/.wv-browser');
  const cached = fs.existsSync(manifest) ? fs.readFileSync(manifest, 'utf8') : '';
  let browser = fs.existsSync(cached) ? cached : '';
  if (
    !inspect &&
    !planning &&
    !['record', 'templates', 'strings', 'explore', 'preview'].includes(cmd)
  ) {
    const ensured = await ensureBrowser({ logLevel: 'error' });
    if (!('path' in ensured)) throw Error('Remotion browser unavailable. Retry setup.');
    browser = ensured.path;
    fs.writeFileSync(manifest, browser);
  }
  if (inspect || setup) {
    const ffmpeg = tool('ffmpeg', ['-version']).split('\n')[0];
    const report = {
      node: process.version,
      platform: process.platform,
      arch: process.arch,
      standard: fs.existsSync(chromium.executablePath()),
      native: info,
      remotion: !!browser,
      ffmpeg,
      freeGB: Math.floor((fs.statfsSync(root).bavail * fs.statfsSync(root).bsize) / 1e9),
    };
    console.log(JSON.stringify(report, null, 2));
    if (!report.standard || !report.remotion) process.exitCode = 1;
    return;
  }
  process.chdir(process.env.WV_CALLER || root);
  if (['templates', 'strings', 'explore'].includes(cmd)) {
    await import('../scripts/legacy.mjs');
    return;
  }
  await (await import('./main.ts')).main(args);
}
start().catch((e) => {
  console.error('[walkthrough]', process.env.WV_DEBUG ? e.stack : e.message);
  process.exitCode = 1;
});
