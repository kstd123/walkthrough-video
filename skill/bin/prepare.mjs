// The beta builds a pinned checkout in a disposable directory. Remove this path
// once the release has a verified npm digest. Never install into the target app.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';

const upstream = 'https://github.com/kstd123/walkthrough-video.git';
export const revision = '87bfc0d835acf28da9bf28743c62f2ac87203c51';
export const checkout = path.resolve(import.meta.dirname, '../..');
export const sourceTree =
  path.basename(path.dirname(import.meta.dirname)) === 'skill' &&
  fs.existsSync(path.join(checkout, 'scripts/build.mjs')) &&
  fs.existsSync(path.join(checkout, 'packages/cli/src/cli.ts'));

function run(bin, args, cwd, capture = false, interactive = false) {
  const r = spawnSync(bin, args, {
    cwd,
    windowsHide: true,
    encoding: 'utf8',
    timeout: interactive ? undefined : 180000,
    env: { ...process.env, GIT_TERMINAL_PROMPT: '0' },
    stdio: interactive ? 'inherit' : ['ignore', capture ? 'pipe' : 2, 2],
  });
  if (r.status !== 0)
    throw (
      r.error ||
      Error(
        'Preparing the beta failed during ' +
          args[0] +
          '. Check Git, npm, network access and free disk space.',
      )
    );
  return r.stdout?.trim();
}
function npm(cwd, args, interactive = false) {
  if (process.platform === 'win32') {
    const cli = path.join(path.dirname(process.execPath), 'node_modules/npm/bin/npm-cli.js');
    return run(process.execPath, [cli, ...args], cwd, false, interactive);
  }
  return run('npm', args, cwd, false, interactive);
}

export function installAgent(args) {
  if (!sourceTree) throw Error('Run install.command in the source checkout.');
  npm(
    checkout,
    ['exec', '--yes', '--package=skills@1.12.2', '--', 'skills', 'add', './skill', ...args],
    true,
  );
}

export function packSource() {
  const work = fs.mkdtempSync(path.join(os.tmpdir(), 'wv-preview-'));
  const dir = path.join(work, 'source');
  try {
    fs.mkdirSync(dir);
    if (sourceTree) {
      for (const item of ['package.json', 'package-lock.json', 'scripts/build.mjs', 'packages/cli']) {
        const from = path.join(checkout, item);
        fs.cpSync(from, path.join(dir, item), {
          recursive: true,
          filter: (f) => !['dist', 'node_modules', '.git'].includes(path.basename(f)),
        });
      }
    } else {
      if (!/^[a-f0-9]{40}$/.test(revision))
        throw Error('Prepare the source beta with npm run link:skill first.');
      console.error('Preparing walkthrough-video beta from ' + revision.slice(0, 10) + '…');
      const git = (...args) => run('git', args, dir, true);
      git('init', '--quiet');
      git('fetch', '--quiet', '--depth=1', '--no-tags', upstream, revision);
      if (git('rev-parse', 'FETCH_HEAD') !== revision) throw Error('Unexpected source revision');
      git('checkout', '--quiet', '--detach', revision);
    }
    npm(dir, ['ci', '--ignore-scripts', '--no-fund', '--no-audit', '--include=dev']);
    run(process.execPath, ['scripts/build.mjs'], dir);
    npm(dir, [
      'pack',
      '--silent',
      '--ignore-scripts',
      '--workspace',
      'packages/cli',
      '--pack-destination',
      work,
    ]);
    const packages = fs.readdirSync(work).filter((f) => /^walkthrough-video-[\w.-]+\.tgz$/.test(f));
    if (packages.length !== 1) throw Error('Missing beta archive');
    return fs.readFileSync(path.join(work, packages[0]));
  } finally {
    fs.rmSync(work, { force: true, recursive: true });
  }
}
