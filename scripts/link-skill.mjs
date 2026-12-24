// Install the exact beta built from this checkout, without publishing it.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';

const cwd = path.resolve(import.meta.dirname, '..');
const npm = process.env.npm_execpath;
if (!npm) throw Error('Use npm run link:skill.');
if (!fs.existsSync(path.join(cwd, 'packages/cli/dist/cli.mjs')))
  throw Error('Run npm run build first.');
function run(args, opts = {}) {
  const r = spawnSync(process.execPath, args, { cwd, encoding: 'utf8', stdio: 'inherit', ...opts });
  if (r.status !== 0) throw r.error || Error('Installation stopped.');
  return r.stdout;
}
const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'wv-package-'));
try {
  const [artifact] = JSON.parse(
    run(
      [
        npm,
        'pack',
        '--workspace',
        'packages/cli',
        '--ignore-scripts',
        '--json',
        '--pack-destination',
        temp,
      ],
      { stdio: ['ignore', 'pipe', 'inherit'] },
    ),
  );
  run(['skill/bin/bootstrap.mjs'], {
    env: {
      ...process.env,
      WV_CLI_TARBALL: path.join(temp, artifact.filename),
      WV_INSTALL_ONLY: '1',
    },
  });
  if (!process.argv.includes('--cache-only'))
    run([
      npm,
      'exec',
      '--package=skills@1.12.2',
      '--',
      'skills',
      'add',
      './skill',
      ...process.argv.slice(2),
    ]);
} finally {
  fs.rmSync(temp, { recursive: true, force: true });
}
