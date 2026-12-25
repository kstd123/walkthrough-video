import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';

const root = path.resolve(import.meta.dirname, '..');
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
  const hash = 'sha512-' + createHash('sha512').update(fs.readFileSync(entry)).digest('base64');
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
