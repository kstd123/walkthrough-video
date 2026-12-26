import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { copyTree } from '../scripts/pack-cli.mjs';

const root = path.resolve(import.meta.dirname, '..');
test('packaging excludes local files, nested installs and browser caches', (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'wv-copy-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const source = path.join(dir, 'source');
  const dest = path.join(dir, 'copy');
  for (const file of ['SKILL.md', '.env', 'bin/.local-browsers/profile', 'node_modules/extra/index.js']) {
    fs.mkdirSync(path.dirname(path.join(source, file)), { recursive: true });
    fs.writeFileSync(path.join(source, file), file);
  }
  copyTree(source, dest);
  assert.deepEqual(fs.readdirSync(dest).sort(), ['SKILL.md', 'bin']);
  assert.deepEqual(fs.readdirSync(path.join(dest, 'bin')), []);
});

test('standalone launcher verifies its cached engine before starting, even offline', (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'wv-cache-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const skill = path.join(dir, 'standalone');
  fs.mkdirSync(skill);
  for (const file of ['bootstrap.mjs', 'prepare.mjs'])
    fs.copyFileSync(path.join(root, 'skill/bin', file), path.join(skill, file));
  const env = { ...process.env, WV_HOME: dir, WV_OFFLINE: '1' };
  delete (env as NodeJS.ProcessEnv).WV_CLI_TARBALL;
  const run = () =>
    spawnSync(process.execPath, [path.join(skill, 'bootstrap.mjs'), '--version'], {
      cwd: dir,
      env,
      encoding: 'utf8',
      timeout: 15000,
    });
  assert.match(run().stderr, /not cached/);
  const { version } = JSON.parse(fs.readFileSync(path.join(root, 'packages/cli/package.json'), 'utf8'));
  const home = path.join(dir, 'engines', version, process.platform + '-' + process.arch);
  const entry = path.join(home, 'test', 'node_modules/walkthrough-video/dist/cli.mjs');
  fs.mkdirSync(path.dirname(entry), { recursive: true });
  fs.writeFileSync(entry, 'console.log("verified cache")');
  const hash = 'sha512-' + createHash('sha512')
    .update(JSON.stringify([path.join('dist', 'cli.mjs'), fs.statSync(entry).size]))
    .update(fs.readFileSync(entry)).digest('base64');
  const stamp = path.join(home, 'current.json');
  fs.writeFileSync(stamp, JSON.stringify({ dir: 'test', hash, integrity: 'sha512-wrong' }));
  assert.match(run().stderr, /not cached/);
  fs.writeFileSync(stamp, JSON.stringify({ dir: 'test', hash, local: true }));
  const launcher = fs.readFileSync(path.join(skill, 'bootstrap.mjs'), 'utf8');
  const pin = launcher.match(/^const integrity = '([^']*)';$/m);
  assert.ok(pin);
  if (!version.includes('-dev.')) {
    assert.match(pin[1], /^sha512-[a-zA-Z0-9+/]{86}==$/);
    assert.match(run().stderr, /not cached/, 'release rejects an unpinned local cache');
    fs.writeFileSync(stamp, JSON.stringify({ dir: 'test', hash, integrity: pin[1] }));
  }
  assert.equal(run().stdout.trim(), 'verified cache');
  fs.appendFileSync(entry, '\nthrow Error("unverified entry ran")');
  const damaged = run();
  assert.equal(damaged.status, 1);
  assert.match(damaged.stderr, /not cached/);
  assert.equal(damaged.stdout, '');
  assert.equal(fs.existsSync(path.join(home, 'install.lock')), false);
});
test('the ZIP repairs a damaged bundled dependency offline and preserves the last stamp on failure', (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'wv-zip-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const { version } = JSON.parse(fs.readFileSync(path.join(root, 'packages/cli/package.json'), 'utf8'));
  const home = path.join(dir, '隔离测试 home');
  const cache = path.join(home, 'engines', version, process.platform + '-' + process.arch);
  const stamp = path.join(cache, 'current.json');
  const pkg = path.join(dir, 'fixture');
  const dep = path.join(pkg, 'node_modules/wv-test-runtime');
  fs.mkdirSync(dep, { recursive: true });
  fs.mkdirSync(path.join(pkg, 'dist'));
  fs.writeFileSync(path.join(pkg, 'package.json'), JSON.stringify({
    name: 'walkthrough-video', version, dependencies: { 'wv-test-runtime': '1.0.0' },
    bundleDependencies: ['wv-test-runtime'], scripts: { postinstall: 'exit 1' },
  }));
  fs.writeFileSync(path.join(dep, 'package.json'), JSON.stringify({
    name: 'wv-test-runtime', version: '1.0.0', main: 'index.js',
  }));
  fs.writeFileSync(path.join(dep, 'index.js'), 'module.exports = "verified dependency"');
  fs.writeFileSync(path.join(pkg, 'dist/cli.mjs'), 'import msg from "wv-test-runtime"; console.log(msg)');
  const env: NodeJS.ProcessEnv = {
    ...process.env, WV_HOME: home, WV_OFFLINE: '1', npm_config_offline: 'true',
    npm_config_cache: path.join(dir, 'npm'), npm_config_update_notifier: 'false',
  };
  delete env.WV_CLI_TARBALL;
  delete env.WV_INSTALL_ONLY;
  const npm = process.env.npm_execpath || (process.platform === 'win32'
    ? path.join(path.dirname(process.execPath), 'node_modules/npm/bin/npm-cli.js') : '');
  const pack = spawnSync(npm ? process.execPath : 'npm', [
    ...(npm ? [npm] : []), 'pack', '--offline', '--ignore-scripts', '--workspaces=false', '--pack-destination', dir,
  ], { cwd: pkg, env, encoding: 'utf8', timeout: 15000 });
  assert.equal(pack.status, 0, pack.stderr);
  const archive = path.join(dir, 'walkthrough-video-' + version + '.tgz');
  const bytes = fs.readFileSync(archive);
  const sri = 'sha512-' + createHash('sha512').update(bytes).digest('base64');
  fs.cpSync(path.join(root, 'skill'), path.join(dir, 'skill'), { recursive: true });
  fs.copyFileSync(path.join(root, 'install.command'), path.join(dir, 'install.command'));
  const launcher = path.join(dir, 'skill/bin/bootstrap.mjs');
  fs.writeFileSync(launcher, fs.readFileSync(launcher, 'utf8')
    .replace(/^const integrity = '[^']*';$/m, "const integrity = '" + sri + "';"));
  const run = () => spawnSync(process.execPath, [launcher, '--version'], {
    cwd: dir, env, encoding: 'utf8', timeout: 15000,
  });

  fs.mkdirSync(cache, { recursive: true });
  const lock = path.join(cache, 'install.lock');
  fs.writeFileSync(lock, '{}');
  fs.utimesSync(lock, 1, 1);
  const fresh = run();
  assert.equal(fresh.status, 0, fresh.stderr);
  assert.equal(fresh.stdout.trim(), 'verified dependency');
  const first = fs.readFileSync(stamp, 'utf8');
  const stage = JSON.parse(first).dir;
  fs.writeFileSync(archive, 'damaged');
  assert.equal(run().stdout.trim(), 'verified dependency', 'warm cache ignores the damaged archive');
  assert.equal(fs.readFileSync(stamp, 'utf8'), first);
  assert.deepEqual(fs.readdirSync(cache).sort(), ['current.json', stage].sort());
  const entry = path.join(cache, stage, 'node_modules/walkthrough-video/node_modules/wv-test-runtime/index.js');
  fs.writeFileSync(entry, 'module.exports = "corrupt dependency"');
  const bad = run();
  assert.equal(bad.status, 1);
  assert.equal(bad.stdout, '');
  assert.match(bad.stderr, /integrity check failed/);
  assert.equal(fs.readFileSync(stamp, 'utf8'), first);
  assert.deepEqual(fs.readdirSync(cache).sort(), ['current.json', stage].sort());
  fs.writeFileSync(archive, bytes);
  const recovered = run();
  assert.equal(recovered.status, 0, recovered.stderr);
  assert.equal(recovered.stdout.trim(), 'verified dependency');
  assert.notEqual(JSON.parse(fs.readFileSync(stamp, 'utf8')).dir, stage);
  assert.equal(fs.existsSync(lock), false);
});
test('a corrupt CLI bundled with the Skill ZIP fails before npm runs', (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'wv-release-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  fs.cpSync(path.join(root, 'skill'), path.join(dir, 'skill'), { recursive: true });
  fs.copyFileSync(path.join(root, 'install.command'), path.join(dir, 'install.command'));
  const { version } = JSON.parse(fs.readFileSync(path.join(root, 'packages/cli/package.json'), 'utf8'));
  fs.writeFileSync(path.join(dir, 'walkthrough-video-' + version + '.tgz'), 'corrupt');
  const env: NodeJS.ProcessEnv = { ...process.env, WV_HOME: dir, WV_OFFLINE: '1' };
  delete env.WV_CLI_TARBALL;
  const result = spawnSync(process.execPath, ['skill/bin/bootstrap.mjs', '--version'], {
    cwd: dir, env, encoding: 'utf8', timeout: 15000,
  });
  assert.equal(result.status, 1);
  assert.match(result.stderr, /integrity check failed/);
  const cache = path.join(dir, 'engines', version, process.platform + '-' + process.arch);
  assert.deepEqual(fs.readdirSync(cache), []);
});
test('bundled examples use local documents and the published package includes original sample notices', () => {
  for (const dir of ['examples/lumo-tasks', 'examples/lumo-privacy', 'packages/cli/examples/lumo-tasks']) {
    const board = JSON.parse(fs.readFileSync(path.join(dir, 'storyboard.json'), 'utf8'));
    assert.equal(board.url, './index.html');
    assert.equal(board.serve, undefined);
    assert.ok(fs.existsSync(path.join(dir, board.url)));
  }
  assert.deepEqual(
    fs.readFileSync('examples/lumo-tasks/index.html'),
    fs.readFileSync('packages/cli/examples/lumo-tasks/index.html'),
  );
  const notices = fs.readFileSync('packages/cli/assets/sfx/NOTICE', 'utf8');
  assert.match(notices, /Topre/);
  assert.match(notices, /CC0/);
});

test('registration is pinned, stays separate from the runtime and fails before changing agents', (t) => {
  const lock = JSON.parse(fs.readFileSync(path.join(root, 'skill/bin/registration-lock.json'), 'utf8'));
  assert.equal(lock.packages[''].dependencies.skills, '1.12.2');
  for (const [name, entry] of Object.entries<any>(lock.packages)) {
    if (!name) continue;
    assert.ok(entry.resolved.startsWith('https://registry.npmjs.org/'));
    assert.match(entry.integrity, /^sha512-/);
  }
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'wv-registration-test-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  fs.cpSync(path.join(root, 'skill'), path.join(dir, 'skill'), { recursive: true });
  fs.copyFileSync(path.join(root, 'install.command'), path.join(dir, 'install.command'));
  const env = {
    ...process.env, HOME: dir, USERPROFILE: dir, TMPDIR: dir, TMP: dir, TEMP: dir,
    WV_OFFLINE: '1', npm_config_offline: 'true', npm_config_cache: path.join(dir, 'empty'),
    CODEX_HOME: path.join(dir, '.codex'), XDG_CONFIG_HOME: path.join(dir, '.config'),
    XDG_CACHE_HOME: path.join(dir, '.cache'), LOCALAPPDATA: path.join(dir, 'local'),
    APPDATA: path.join(dir, 'roaming'), DISABLE_TELEMETRY: '1', SKILLS_NO_SYNC: '1',
  };
  for (const prepare of ['() => { throw Error("Engine refused") }', '() => "./skill"']) {
    const test = 'import { installAgent } from "./skill/bin/prepare.mjs"; ' +
      'await installAgent(["--global", "-a", "codex", "-y"], ' + prepare + ')';
    const p = spawnSync(process.execPath, ['--input-type=module', '-e', test], {
      cwd: dir, env, encoding: 'utf8', timeout: 15000,
    });
    assert.equal(p.status, 1, String(p.error));
    assert.match(p.stderr, prepare.includes('throw') ? /Engine refused/ : /Could not prepare Agent registration/);
    assert.ok(!fs.existsSync(path.join(dir, '.agents/skills/walkthrough-video')));
    assert.ok(!fs.existsSync(path.join(dir, '.codex/skills/walkthrough-video')));
    assert.ok(!fs.readdirSync(dir).some(f => f.startsWith('wv-registration-')));
  }
});
