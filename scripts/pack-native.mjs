// Stage packages without modifying source manifests, publishing, or touching global installs.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { parseArgs } from 'node:util';
import { developerID, receiptFor } from './sign-native.mjs';

const { values } = parseArgs({ options: {
  out: { type: 'string', default: 'out/release' },
  'dry-run': { type: 'boolean', default: false },
  'require-notarized': { type: 'boolean', default: false },
} });
const root = path.resolve(import.meta.dirname, '..');
const out = path.resolve(values.out);
const signed = values['require-notarized'] ? path.join(out, 'notarized') : undefined;
if (signed && process.platform !== 'darwin') throw Error('Verify the signed helpers on macOS.');
const nativeDir = platform => signed ? path.join(signed, platform) : path.join(root, 'packages/capture-' + platform);
const scratch = fs.mkdtempSync(path.join(os.tmpdir(), 'wv-package-'));
const win = process.platform === 'win32';
const target = process.platform + '-' + process.arch;
const targets = ['darwin-arm64', 'darwin-x64', 'win32-x64'];
const cli = path.join(root, 'packages/cli');
const json = file => JSON.parse(fs.readFileSync(file, 'utf8'));
const save = (file, data) => fs.writeFileSync(file, JSON.stringify(data, null, 2) + '\n');
const digest = file => createHash('sha256').update(fs.readFileSync(file)).digest('hex');
const { version } = json(path.join(root, 'package.json'));
const optional = Object.fromEntries(targets.map(os => ['@walkthrough-video/capture-' + os, version]));
const packages = [];
const env = { ...process.env, WV_OFFLINE: '1', WV_HOME: path.join(scratch, 'cache') };
for (const name of ['WV_NATIVE_HELPER', 'NODE_PATH', 'npm_config_workspace', 'npm_config_workspaces'])
  delete env[name];

function run(file, args, cwd, childEnv = env) {
  return execFileSync(file, args, { cwd, env: childEnv, windowsHide: true, encoding: 'utf8',
    timeout: 120_000, stdio: ['ignore', 'pipe', 'inherit'] }).trim();
}
function npm(args, cwd) {
  const npmCli = process.env.npm_execpath ||
    (win ? path.join(path.dirname(process.execPath), 'node_modules/npm/bin/npm-cli.js') : '');
  return run(npmCli ? process.execPath : 'npm',
    [...(npmCli ? [npmCli] : []), ...args, '--ignore-scripts', '--offline', '--no-audit', '--no-fund'], cwd);
}
function signature(file) {
  if (win) {
    // A pwsh parent can set PSModulePath to PowerShell 7 modules that Windows
    // PowerShell 5.1 cannot load. Use the system copy and its own module path.
    const childEnv = { ...env, WV_BINARY: file };
    for (const key of Object.keys(childEnv))
      if (key.toLowerCase() === 'psmodulepath') delete childEnv[key];
    const powershell = path.join(env.SystemRoot || 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
    const state = run(powershell, ['-NonInteractive', '-NoProfile', '-Command',
      '$ErrorActionPreference="Stop"; $env:PSModulePath="$PSHOME\\Modules"; (Get-AuthenticodeSignature -LiteralPath $env:WV_BINARY).Status.ToString()'], scratch, childEnv);
    return state === 'Valid' ? 'Authenticode signature verified' : 'developer build (' + state + ')';
  }
  run('/usr/bin/codesign', ['--verify', '--strict', file], scratch);
  // An ad-hoc signature also passes --verify. Require the Developer ID leaf policy separately.
  try {
    execFileSync('/usr/bin/codesign', ['--verify', '-R=' + developerID, file],
      { stdio: 'ignore', timeout: 10_000 });
    return 'Developer ID verified';
  } catch {
    if (signed) throw Error('A Developer ID Application signature is required.');
    return 'developer build (ad-hoc, not notarized)';
  }
}

function pack(dir, required, build) {
  const meta = json(path.join(dir, 'package.json'));
  assert.equal(meta.version, version, meta.name + ' version mismatch');
  assert.ok(!meta.scripts?.postinstall, 'Unexpected postinstall');
  const [p] = JSON.parse(npm(['pack', '--json', '--pack-destination', scratch, dir], scratch));
  assert.equal(p.name, meta.name);
  const file = p.files.find(f => f.path === required);
  assert.ok(file?.size > 1024, 'Missing binary or CLI in ' + p.name);
  if (!win) assert.ok(file.mode & 0o111, 'Executable permission lost: ' + required);
  assert.ok(!p.files.some(f => /(^|\/)(?:node_modules|showcase|capture|private|scratch)\//.test(f.path)));
  const entry = { name: p.name, version, filename: p.filename, size: p.size,
    sha256: digest(path.join(scratch, p.filename)), build };
  packages.push(entry);
  return entry;
}

function installAndProbe(app, localNative) {
  const dir = path.join(scratch, 'clean-install');
  fs.mkdirSync(dir);
  // Reuse the exact public runtime tarballs already cached by npm ci. The staged
  // native and CLI tarballs must be the only source of the unpublished packages.
  const lock = json(path.join(root, 'package-lock.json'));
  const dependencies = json(path.join(cli, 'package.json')).dependencies;
  const entries = { '': { dependencies } };
  for (const dep of Object.keys(dependencies)) {
    const key = 'node_modules/' + dep;
    const entry = lock.packages[key];
    assert.equal(entry?.version, dependencies[dep]);
    assert.ok(!entry.dependencies, 'Update the isolated runtime lock for ' + dep);
    entries[key] = entry;
  }
  save(path.join(dir, 'package.json'), { private: true, dependencies });
  save(path.join(dir, 'package-lock.json'), { lockfileVersion: 3, requires: true, packages: entries });
  const local = [app, localNative].filter(Boolean).map(p => path.join(scratch, p.filename));
  npm(['install', '--save-exact', '--include=optional', ...local], dir);
  const installed = path.join(dir, 'node_modules/walkthrough-video');
  const pkg = json(path.join(installed, 'package.json'));
  assert.deepEqual(pkg.optionalDependencies, optional);
  const command = path.join(installed, pkg.bin.walkthrough);
  const doctor = JSON.parse(run(process.execPath, [command, 'doctor'], dir));
  assert.equal(doctor.version, version);
  assert.equal(doctor.standard, true, 'WebCodecs browser not available');
  assert.equal(doctor.native.helper, !!localNative, JSON.stringify(doctor.native));
  if (localNative) {
    const installedHelper = path.join(dir, 'node_modules', localNative.name, 'bin', win ? 'wv-capture.exe' : 'wv-capture');
    assert.equal(digest(installedHelper), digest(path.join(nativeDir(target), 'bin', path.basename(installedHelper))));
    assert.equal(doctor.native.backend, win ? 'wgc' : 'sck');
  }
  return { standard: doctor.standard, native: doctor.native };
}

try {
  let localNative;
  for (const platform of targets) {
    if (!platform.startsWith(process.platform + '-')) continue;
    const dir = nativeDir(platform);
    const executable = win ? 'bin/wv-capture.exe' : 'bin/wv-capture';
    const file = path.join(dir, executable);
    if (!fs.existsSync(file) && platform !== target && !signed) continue;
    if (!fs.existsSync(file)) throw Error('Build the ' + target + ' helper first. See packages/NATIVE.md.');
    const meta = json(path.join(dir, 'package.json'));
    assert.equal(meta.name, '@walkthrough-video/capture-' + platform);
    assert.equal(meta.os[0] + '-' + meta.cpu[0], platform);
    if (!win) run('/usr/bin/lipo', [file, '-verify_arch', meta.cpu[0] === 'x64' ? 'x86_64' : 'arm64'], scratch);
    const receipt = signed ? receiptFor(signed, platform, version) : undefined;
    const item = pack(dir, executable, signature(file));
    if (receipt) item.notarization = receipt;
    if (platform === target) localNative = item;
  }
  const staging = path.join(scratch, 'cli');
  fs.mkdirSync(staging);
  const meta = json(path.join(cli, 'package.json'));
  assert.deepEqual(meta.optionalDependencies, optional);
  for (const file of meta.files) {
    const from = path.join(cli, file);
    if (file === 'README.md' && !fs.existsSync(from)) continue;
    fs.cpSync(from, path.join(staging, file), { recursive: true });
  }
  save(path.join(staging, 'package.json'), { ...meta, optionalDependencies: optional });
  const app = pack(staging, 'dist/cli.mjs', 'staged CLI, not published');
  const report = { target, dryRun: values['dry-run'], packages, doctor: installAndProbe(app, localNative) };
  if (!values['dry-run']) {
    fs.mkdirSync(out, { recursive: true });
    for (const item of packages) {
      const dest = path.join(out, item.filename);
      if (fs.existsSync(dest)) assert.equal(digest(dest), item.sha256, 'Refusing to replace a different tarball: ' + dest);
      else fs.copyFileSync(path.join(scratch, item.filename), dest, fs.constants.COPYFILE_EXCL);
    }
    save(path.join(out, 'pack-' + target + '.json'), report);
  }
  console.log(JSON.stringify(report, null, 2));
} finally {
  fs.rmSync(scratch, { recursive: true, force: true });
}
