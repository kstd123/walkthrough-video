import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { spawn, spawnSync } from 'node:child_process';

const root = path.resolve(import.meta.dirname, '../..');
export const distribution =
  path.basename(path.dirname(import.meta.dirname)) === 'skill' &&
  fs.existsSync(path.join(root, 'skill/SKILL.md')) &&
  fs.existsSync(path.join(root, 'install.command'));
export const sourceTree =
  distribution &&
  fs.existsSync(path.join(root, 'scripts/build.mjs')) &&
  fs.existsSync(path.join(root, 'packages/cli/src/cli.ts'));

// The same pinned digest covers the ZIP payload and the public release asset.
// Never resolve the CLI by a package name or execute an unchecked download.
export async function releaseBytes(version) {
  const name = 'walkthrough-video-' + version + '.tgz';
  const bundled = path.join(root, name);
  if (distribution && fs.existsSync(bundled)) return fs.readFileSync(bundled);
  if (process.env.WV_OFFLINE === '1')
    throw Error('CLI is not cached. Run setup once with network access.');
  if (version.includes('-dev.')) throw Error('This development build needs its bundled CLI. Reinstall from the local ZIP or run npm run link:skill.');
  const url = 'https://github.com/kstd123/walkthrough-video/releases/download/v' + version + '/' + name;
  let response;
  try {
    response = await fetch(url, { signal: AbortSignal.timeout(90000) });
  } catch (error) {
    throw Error('Could not download ' + url + '. Check your connection or use the Skill ZIP. ' + error.message);
  }
  const final = new URL(response.url);
  if (
    !response.ok ||
    final.protocol !== 'https:' ||
    !['github.com', 'release-assets.githubusercontent.com', 'objects.githubusercontent.com'].includes(final.host)
  )
    throw Error('CLI download failed (' + response.status + '). Retry or use the Skill ZIP.');
  return Buffer.from(await response.arrayBuffer());
}

// Stage only the registration CLI, never install it in the user's project.
// The exact version and all transitive integrity pins travel with the Skill.
// A source build may proceed concurrently. Registration itself is gated on both.
export async function installAgent(args, prepare = () => path.join(root, 'skill')) {
  if (!distribution) throw Error('Run the installer from the Skill ZIP or a trusted checkout.');
  const [major, minor] = process.versions.node.split('.').map(Number);
  if (major < 22 || (major === 22 && minor < 20))
    throw Error('Agent registration needs Node 22.20 or newer.');
  const work = fs.mkdtempSync(path.join(os.tmpdir(), 'wv-registration-'));
  try {
    const lock = fs.readFileSync(path.join(import.meta.dirname, 'registration-lock.json'));
    const pkg = JSON.parse(lock).packages[''];
    fs.writeFileSync(path.join(work, 'package.json'), JSON.stringify({ ...pkg, private: true }));
    fs.writeFileSync(path.join(work, 'package-lock.json'), lock);
    const cmd = ['ci', '--prefix', work, '--global=false', '--workspaces=false',
      '--ignore-scripts', '--no-audit', '--no-fund', '--no-update-notifier', '--fetch-retries=1',
      process.env.WV_OFFLINE === '1' ? '--offline' : '--prefer-offline'];
    const win = process.platform === 'win32';
    const npm = path.join(path.dirname(process.execPath), 'node_modules/npm/bin/npm-cli.js');
    const child = spawn(win ? process.execPath : 'npm', win ? [npm, ...cmd] : cmd, {
      cwd: work, stdio: ['ignore', 2, 2], timeout: 90000, windowsHide: true,
    });
    const finished = new Promise(resolve => {
      child.once('error', () => resolve(false));
      child.once('close', status => resolve(status === 0));
    });
    let skill;
    try {
      skill = await prepare();
    } catch (error) {
      child.kill();
      await finished;
      throw error;
    }
    if (!await finished)
      throw Error('Could not prepare Agent registration. Check npm connectivity or its offline cache and retry.');
    const tool = path.join(work, 'node_modules/skills');
    const meta = JSON.parse(fs.readFileSync(path.join(tool, 'package.json')));
    if (meta.name !== 'skills' || meta.version !== pkg.dependencies.skills)
      throw Error('Unexpected version of the registration tool.');
    const result = spawnSync(process.execPath, [path.join(tool, 'bin/cli.mjs'), 'add', skill, ...args], {
      cwd: root, windowsHide: true, stdio: 'inherit',
    });
    if (result.status !== 0) throw result.error || Error('Skill installation stopped. Check npm and try again.');
  } finally {
    fs.rmSync(work, { recursive: true, force: true });
  }
}
