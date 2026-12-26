import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { spawnSync } from 'node:child_process';
const root = path.resolve(import.meta.dirname, '..');
const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'wv-install-'));
const win = process.platform === 'win32';
const cmdExe =
  process.env.ComSpec || path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'cmd.exe');
const dir = path.join(temp, '隔离测试 project');
fs.mkdirSync(dir);
const env = {
  ...process.env,
  HOME: dir,
  USERPROFILE: dir,
  CODEX_HOME: path.join(dir, '.codex'),
  CLAUDE_CONFIG_DIR: path.join(dir, '.claude'),
  XDG_CONFIG_HOME: path.join(dir, '.config'),
  XDG_CACHE_HOME: path.join(dir, '.cache'),
  LOCALAPPDATA: path.join(dir, 'appdata'),
  APPDATA: path.join(dir, 'roaming'),
  WV_HOME: path.join(temp, 'cache'),
  npm_config_cache: path.join(temp, 'npm'),
  npm_config_yes: 'true',
  DISABLE_TELEMETRY: '1',
  DO_NOT_TRACK: '1',
  SKILLS_NO_SYNC: '1',
};
delete env.WV_CLI_TARBALL;
delete env.WV_INSTALL_ONLY;
const installed = path.join(dir, '.agents', 'skills', 'walkthrough-video');
const run = (cmd, args, cwd, env) => {
  const p = spawnSync(cmd, args, {
    cwd,
    env,
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'inherit'],
    timeout: 240000,
  });
  if (p.status !== 0) throw p.error || Error(cmd + ' failed (' + p.status + ') ' + p.stdout?.slice(-500));
  return p.stdout;
};
try {
  const total = fs
    .readdirSync('skill', { recursive: true, withFileTypes: true })
    .filter((d) => d.isFile())
    .reduce((n, d) => n + fs.statSync(path.join(d.parentPath, d.name)).size, 0);
  assert(total < 300000, 'Installed Skill is too large');
  const start = Date.now();
  const install = [
    'run',
    'link:skill',
    '--',
    '--global',
    '-a',
    'codex',
    '-a',
    'claude-code',
    '-a',
    'cursor',
    '-y',
  ];
  run(win ? cmdExe : 'npm', win ? ['/d', '/c', 'npm ' + install.join(' ')] : install, root, env);
  for (const name of [
    'SKILL.md',
    'bin/walkthrough',
    'bin/walkthrough.cmd',
    'bin/bootstrap.mjs',
    'bin/prepare.mjs',
    'bin/registration-lock.json',
  ]) {
    let expected = fs.readFileSync(path.join(root, 'skill', name), 'utf8');
    if (name === 'bin/bootstrap.mjs') {
      const { version } = JSON.parse(fs.readFileSync('packages/cli/package.json'));
      const stamp = path.join(env.WV_HOME, 'engines', version, process.platform + '-' + process.arch, 'current.json');
      const { integrity } = JSON.parse(fs.readFileSync(stamp));
      assert.match(integrity, /^sha512-[a-zA-Z0-9+/]{86}==$/);
      expected = expected.replace(/^const integrity = '[^']*';$/m, "const integrity = '" + integrity + "';");
    }
    assert.equal(fs.readFileSync(path.join(installed, name), 'utf8'), expected, name);
  }
  const project = path.join(dir, 'demo');
  fs.mkdirSync(project);
  const ready = Date.now();
  // The fake account is only for skills add. Restore Windows' actual shell folders
  // for installed Chrome/Edge, keeping the isolated engine and temporary profile.
  const runEnv = { ...process.env, WV_HOME: env.WV_HOME, WV_OFFLINE: '1', WV_DEBUG: '1' };
  delete runEnv.WV_CLI_TARBALL;
  delete runEnv.WV_INSTALL_ONLY;

  const launch = (args) =>
    run(
      win ? cmdExe : 'sh',
      win
        ? ['/d', '/c', '..\\.agents\\skills\\walkthrough-video\\bin\\walkthrough.cmd', ...args]
        : [path.join(installed, 'bin', 'walkthrough'), ...args],
      project,
      runEnv,
    );
  assert.equal(
    launch(['--version']).trim(),
    JSON.parse(fs.readFileSync('packages/cli/package.json')).version,
  );
  launch(['demo', '--mode', 'standard', '--locale', 'zh-CN', '--sfx', '--aspect', '16:9,9:16', '--out', 'movie']);
  const movie = path.join(project, 'movie');
  const report = JSON.parse(fs.readFileSync(path.join(movie, 'render-report.json')));
  assert.equal(report.version, 3);
  assert.equal(report.locale, 'zh-CN');
  const storyboard = JSON.parse(fs.readFileSync(path.join(movie, 'storyboard.json')));
  assert.deepEqual(storyboard.steps.filter((s) => s.action === 'type').map((s) => s.text), ['新任务', '新任务']);
  assert.equal(report.renders.length, 2);
  for (const r of report.renders) {
    assert(fs.existsSync(r.file));
    assert(r.output.audio.peak > 0);
    assert.equal(r.qa.status, 'checked', JSON.stringify(r.qa.warnings));
    assert.equal(r.output.decodedFrames, r.qa.frames);
    assert.equal(r.mode, 'standard');
  }
  const end = Date.now();
  const { version, dependencies } = JSON.parse(fs.readFileSync('packages/cli/package.json'));
  const prefix = path.join(env.WV_HOME, 'engines', version, process.platform + '-' + process.arch);
  const { dir: engine } = JSON.parse(fs.readFileSync(path.join(prefix, 'current.json')));
  const runtime = path.join(prefix, engine, 'node_modules', 'walkthrough-video');
  const manifest = JSON.parse(fs.readFileSync(path.join(runtime, 'package.json')));
  assert.deepEqual(manifest.bundleDependencies, Object.keys(dependencies).sort());
  for (const [name, pinned] of Object.entries(dependencies)) {
    const file = path.join(runtime, 'node_modules', name, 'package.json');
    const dep = JSON.parse(fs.readFileSync(file));
    assert.deepEqual([dep.name, dep.version], [name, pinned]);
  }
  // Count all cold-start overhead, even CLI shutdown, against the first finished demo.
  const firstMovieMs = end - start - (report.elapsedMs - report.renders[0].completedMs);
  const result = {
    skillBytes: total,
    firstMovieMs,
    cacheMs: ready - start,
    installAndTwoMoviesMs: end - start,
    formats: report.renders.map((r) => r.format),
    frames: report.renders.map((r) => r.output.decodedFrames),
  };
  console.log(JSON.stringify(result));
  if (process.env.GITHUB_STEP_SUMMARY)
    fs.appendFileSync(
      process.env.GITHUB_STEP_SUMMARY,
      '\n\nInstalled Skill test\n\n    ' + JSON.stringify(result) + '\n',
    );
  run(process.execPath, ['tests/check-project.ts', movie], root, { ...runEnv, WV_VERIFY_LUMO: 'standard' });
  assert(firstMovieMs < 120000, 'Fresh install and first verified demo exceeded 120 seconds');
} finally {
  fs.rmSync(temp, { recursive: true, force: true });
}
