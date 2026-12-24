// No npm or network access on a warm launch. The source build, an explicitly
// supplied package and the published version each have a distinct trust root.
import fs from 'node:fs';
import { packSource, installAgent, sourceTree, revision } from './prepare.mjs';
const install = process.argv[2] === '--install-skill';
import os from 'node:os';
import path from 'node:path';
import { createHash, randomUUID } from 'node:crypto';
import { spawnSync, spawn } from 'node:child_process';
import { setTimeout as delay } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';

const version = '3.0.0-beta.1';
// Set the release tarball SRI after npm publication. Never execute a namesake
// package from a registry while this project is in source-only preview.
const integrity = '';
const base = process.env.LOCALAPPDATA || process.env.XDG_CACHE_HOME || path.join(os.homedir(), '.cache');
const home = path.resolve(process.env.WV_HOME || path.join(base, 'walkthrough-video'));
const prefix = path.join(home, 'engines', version, process.platform + '-' + process.arch);
const entry = path.join('node_modules', 'walkthrough-video', 'dist', 'cli.mjs');
const digest = (bytes) => 'sha512-' + createHash('sha512').update(bytes).digest('base64');
const json = (file) => JSON.parse(fs.readFileSync(file, 'utf8'));
const local = process.env.WV_CLI_TARBALL;

function installed(wanted) {
  try {
    const meta = json(path.join(prefix, 'current.json'));
    if (!wanted && meta.source && meta.source !== revision) return;
    if (!/^[a-z0-9-]+$/.test(meta.dir) || (wanted && wanted !== meta.integrity)) return;
    const file = path.join(prefix, meta.dir, entry);
    if (digest(fs.readFileSync(file)) === meta.hash) return file;
  } catch {
    /* A missing or damaged cache can be rebuilt. */
  }
}

// One writer prepares its own directory. Only a verified package becomes
// current. A crashed writer leaves the previous version usable.
async function lock() {
  const file = path.join(prefix, 'install.lock');
  const until = Date.now() + 180_000;
  const token = randomUUID();
  for (;;) {
    try {
      fs.writeFileSync(file, JSON.stringify({ pid: process.pid, token }), {
        flag: 'wx',
        mode: 0o600,
      });
      return () => {
        try {
          if (json(file).token === token) fs.unlinkSync(file);
        } catch {}
      };
    } catch (err) {
      if (err.code !== 'EEXIST') throw err;
      let abandoned = false;
      try {
        const age = Date.now() - fs.statSync(file).mtimeMs;
        if (age > 1500) {
          try {
            process.kill(json(file).pid, 0);
          } catch (e) {
            abandoned = e.code === 'ESRCH' || e instanceof SyntaxError;
          }
        }
      } catch (e) {
        if (e.code !== 'ENOENT') throw e;
      }
      if (abandoned) {
        try {
          fs.unlinkSync(file);
        } catch (e) {
          if (e.code !== 'ENOENT') throw e;
        }
      }
      if (Date.now() > until) throw Error('Another install is still running. Retry after it finishes.');
      await delay(200);
    }
  }
}

async function engine() {
  const [major, minor] = process.versions.node.split('.').map(Number);
  if (major < 22 || (major === 22 && minor < 20)) throw Error('Node 22.20 or newer is required.');
  const checkout = path.resolve(
    path.dirname(fileURLToPath(import.meta.url)),
    '../../packages/cli/dist/cli.mjs',
  );
  if (
    !install &&
    sourceTree &&
    !local &&
    fs.existsSync(checkout) &&
    path.basename(path.resolve(import.meta.dirname, '..')) === 'skill'
  )
    return checkout;
  if (local && !path.isAbsolute(local)) throw Error('WV_CLI_TARBALL must point to an absolute .tgz path.');
  const bytes = local ? fs.readFileSync(local) : undefined;
  const wanted = bytes ? digest(bytes) : integrity;
  const ready = !install && installed(wanted);
  if (ready) return ready;
  if (!wanted && !sourceTree && !revision)
    throw Error('Prepare this preview with npm run link:skill first.');
  if (!local && process.env.WV_OFFLINE === '1')
    throw Error('CLI is not cached. Run setup once with network access.');
  fs.mkdirSync(prefix, { recursive: true, mode: 0o700 });
  const release = await lock();
  try {
    const ready = !install && installed(wanted);
    if (ready) return ready;
    const dir = randomUUID();
    const stage = path.join(prefix, dir);
    const archive = path.join(stage, 'engine.tgz');
    const stamp = path.join(prefix, dir + '.json');
    fs.mkdirSync(stage, { mode: 0o700 });
    try {
      console.error('Preparing walkthrough-video ' + version + ' in the user cache…');
      let data = bytes || (!wanted ? packSource() : undefined);
      if (!data) {
        const response = await fetch(
          'https://registry.npmjs.org/walkthrough-video/-/walkthrough-video-' + version + '.tgz',
          { redirect: 'error', signal: AbortSignal.timeout(90000) },
        );
        if (!response.ok) throw Error('CLI download failed (' + response.status + '). Retry setup.');
        data = Buffer.from(await response.arrayBuffer());
      }
      if (wanted && digest(data) !== wanted) throw Error('CLI integrity check failed.');
      fs.writeFileSync(archive, data, { mode: 0o600, flag: 'wx' });
      const args = [
        'install',
        '--prefix',
        stage,
        '--global=false',
        '--ignore-scripts',
        '--no-fund',
        '--no-audit',
        '--omit=dev',
        '--no-save',
        '--package-lock=false',
        process.env.WV_OFFLINE === '1' ? '--offline' : '--prefer-offline',
        './engine.tgz',
      ];
      // Invoke the npm CLI directly on Windows. No user argument passes through a shell.
      const npm = path.join(path.dirname(process.execPath), 'node_modules', 'npm', 'bin', 'npm-cli.js');
      const result =
        process.platform === 'win32'
          ? spawnSync(process.execPath, [npm, ...args], { cwd: stage, stdio: ['ignore', 2, 2] })
          : spawnSync('npm', args, { cwd: stage, stdio: ['ignore', 2, 2] });
      if (result.status !== 0)
        throw Error(
          'Could not prepare the CLI. Check npm availability, network and disk space, then retry.',
        );
      fs.unlinkSync(archive);
      const file = path.join(stage, entry);
      const pkg = json(path.join(stage, 'node_modules', 'walkthrough-video', 'package.json'));
      if (pkg.name !== 'walkthrough-video' || pkg.version !== version)
        throw Error('Expected walkthrough-video@' + version);
      const hash = digest(fs.readFileSync(file));
      fs.writeFileSync(
        stamp,
        JSON.stringify({
          dir,
          integrity: wanted || digest(data),
          hash,
          source: !wanted && !sourceTree ? revision : undefined,
        }),
        {
          mode: 0o600,
          flag: 'wx',
        },
      );
      fs.renameSync(stamp, path.join(prefix, 'current.json'));
      return file;
    } catch (error) {
      fs.rmSync(stage, { recursive: true, force: true });
      fs.rmSync(stamp, { force: true });
      throw error;
    }
  } finally {
    release();
  }
}

try {
  if (install && !sourceTree) throw Error('Run install.command from a trusted source checkout.');
  const cli = await engine();
  if (install) installAgent(process.argv.slice(3));
  else if (process.env.WV_INSTALL_ONLY === '1') console.error('Cached walkthrough-video ' + version);
  else {
    const child = spawn(process.execPath, [cli, ...process.argv.slice(2)], { stdio: 'inherit' });
    for (const signal of ['SIGINT', 'SIGTERM']) process.once(signal, () => child.kill(signal));
    child.on('error', (e) => {
      console.error(e.message);
      process.exitCode = 1;
    });
    child.on('exit', (code, signal) => {
      process.exitCode = code ?? (signal === 'SIGINT' ? 130 : 1);
    });
  }
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
