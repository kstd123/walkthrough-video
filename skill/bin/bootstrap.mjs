// Warm launches use a verified cache. Only an explicit local package can override a release.
import fs from 'node:fs';
import { installAgent, sourceTree, distribution, releaseBytes } from './prepare.mjs';
const install = process.argv[2] === '--install-skill';
import os from 'node:os';
import path from 'node:path';
import { createHash, randomUUID } from 'node:crypto';
import { spawnSync, spawn } from 'node:child_process';
import { setTimeout as delay } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';

const version = '5.0.0';
const integrity = 'sha512-1AjCoOzocyrzokJdBNvNLVA1Z96CLoc8XmoHmitefRw3DKvydJqFZEcRS1+b/TI2YV1usrZdNT1tdClK5+QD8g==';
const base = process.env.LOCALAPPDATA || process.env.XDG_CACHE_HOME || path.join(os.homedir(), '.cache');
const home = path.resolve(process.env.WV_HOME || path.join(base, 'walkthrough-video'));
const prefix = path.join(home, 'engines', version, process.platform + '-' + process.arch);
const packageRoot = path.join('node_modules', 'walkthrough-video');
const entry = path.join(packageRoot, 'dist', 'cli.mjs');
const digest = (bytes) => 'sha512-' + createHash('sha512').update(bytes).digest('base64');
const json = (file) => JSON.parse(fs.readFileSync(file, 'utf8'));
const local = process.env.WV_CLI_TARBALL;

// npm creates private bin links and may rewrite executable headers. Fingerprint
// actual installed files once after extraction and again before a warm launch.
function engineDigest(stage) {
  const hash = createHash('sha512');
  const root = path.join(stage, packageRoot);
  function visit(dir) {
    for (const name of fs.readdirSync(dir).sort()) {
      if (name.startsWith('.')) continue;
      const file = path.join(dir, name);
      const stat = fs.lstatSync(file);
      if (stat.isDirectory()) visit(file);
      else if (stat.isFile()) {
        hash.update(JSON.stringify([path.relative(root, file), stat.size]));
        hash.update(fs.readFileSync(file));
      } else throw Error('Unexpected file in CLI cache.');
    }
  }
  visit(root);
  return 'sha512-' + hash.digest('base64');
}

function installed(wanted) {
  try {
    const meta = json(path.join(prefix, 'current.json'));
    if (typeof meta.dir !== 'string' || !/^[a-z0-9-]+$/.test(meta.dir)) return;
    if (!wanted ? meta.local !== true : wanted !== meta.integrity) return;
    const stage = path.join(prefix, meta.dir);
    if (engineDigest(stage) === meta.hash) return path.join(stage, entry);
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
            const pid = json(file)?.pid;
            if (Number.isInteger(pid) && pid > 0) process.kill(pid, 0);
            else abandoned = true;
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
  if (major < 20 || (major === 20 && minor < 19)) throw Error('Node 20.19 or newer is required.');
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
  const ready = installed(wanted);
  if (ready) return ready;
  if (!wanted && process.env.WV_OFFLINE !== '1')
    throw Error('Local development build. In your trusted checkout run npm ci --ignore-scripts, npm run build and npm run link:skill.');
  fs.mkdirSync(prefix, { recursive: true, mode: 0o700 });
  const release = await lock();
  try {
    const ready = installed(wanted);
    if (ready) return ready;
    // Validate the payload under the install lock before allocating a stage.
    // A bad download must leave only the previous verified installation.
    console.error('Preparing walkthrough-video ' + version + ' in the user cache…');
    const data = bytes ?? (await releaseBytes(version));
    if (digest(data) !== wanted) throw Error('CLI integrity check failed.');
    const dir = randomUUID();
    const stage = path.join(prefix, dir);
    const archive = path.join(stage, 'engine.tgz');
    const stamp = path.join(prefix, dir + '.json');
    fs.mkdirSync(stage, { mode: 0o700 });
    try {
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
        // The verified archive includes all runtime dependencies.
        '--offline',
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
          'Could not install the bundled CLI offline. Check npm and free disk space, then retry.',
        );
      fs.unlinkSync(archive);
      const file = path.join(stage, entry);
      const pkg = json(path.join(stage, packageRoot, 'package.json'));
      if (pkg.name !== 'walkthrough-video' || pkg.version !== version)
        throw Error('Expected walkthrough-video@' + version);
      if (!fs.statSync(file).isFile()) throw Error('CLI entry is missing.');
      for (const [name, pinned] of Object.entries(pkg.dependencies || {})) {
        const dep = json(path.join(stage, packageRoot, 'node_modules', name, 'package.json'));
        if (dep.name !== name || dep.version !== pinned)
          throw Error('Expected bundled ' + name + '@' + pinned);
      }
      const hash = engineDigest(stage);
      fs.writeFileSync(
        stamp,
        JSON.stringify({
          dir,
          integrity: wanted,
          hash,
          local: local ? true : undefined,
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
  if (install && !distribution) throw Error('Run the installer from the Skill ZIP or a trusted checkout.');
  const cli = await engine();
  if (install) await installAgent(process.argv.slice(3));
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
