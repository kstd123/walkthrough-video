// Development builds pin only the ZIP copy. Releases must match the committed Skill.
// Requires npm and zip on the packaging host. No upload or installation.
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { copyTree, packCli } from './pack-cli.mjs';
import { exampleSource } from './example-sources.mjs';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';

const root = path.resolve(import.meta.dirname, '..');
const release = process.argv.includes('--release');
const out = path.join(root, release ? 'out/release' : 'out/v4-dynamic');
const { version } = JSON.parse(fs.readFileSync(path.join(root, 'packages/cli/package.json')));
const expected = release ? /^\d+\.\d+\.\d+$/ : /^\d+\.\d+\.\d+-dev\.\d+$/;
if (!expected.test(version)) throw Error('Version does not match the requested distribution');
const folder = 'walkthrough-video-skill-' + version;
const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'wv-preview-'));
const work = path.join(temp, folder);
try {
  fs.mkdirSync(out, { recursive: true });
  const pkg = packCli(work);
  const digest = pkg.integrity;
  if (pkg.version !== version) throw Error('Invalid local CLI');
  for (const name of [
    ...['ios','android'].map(platform => 'dist/mobile/' + exampleSource(platform)),
    'ios/Walkthrough.swift',
    'ios/Walkthrough.xcodeproj/project.pbxproj',
    'ios/Walkthrough.xcodeproj/xcshareddata/xcschemes/Walkthrough.xcscheme',
  ]) {
    if (!pkg.files.some((f) => f.path === name)) throw Error('Missing ' + name);
  }
  for (const name of ['LICENSE', 'walkthrough', 'walkthrough.cmd', 'install.command', 'skill'])
    copyTree(path.join(root, name), path.join(work, name));
  const bootstrap = path.join(work, 'skill/bin/bootstrap.mjs');
  const source = fs.readFileSync(bootstrap, 'utf8');
  const placeholder = "const integrity = ''";
  const pin = "const integrity = '" + digest + "'";
  if (!source.includes(release ? pin : placeholder) || !source.includes("const version = '" + version + "'"))
    throw Error('Skill version or integrity does not match CLI ' + version + ' ' + digest);
  if (!release) fs.writeFileSync(bootstrap, source.replace(placeholder, pin));
  fs.writeFileSync(
    path.join(work, 'INSTALL.md'),
    [
      '# Walkthrough Video ' + version,
      '',
      '解压后运行 `sh install.command`，Windows 运行 `.\\walkthrough.cmd --install-skill`。选择 Agent 后开启新会话。安装会替换该 Agent 中的同名 Skill。',
      '仅试用 CLI 时运行 `sh walkthrough --version`，Windows 使用 `.\\walkthrough.cmd --version`。本包已包含引擎及其依赖。有 Node 20.19+ 和 npm 即可离线准备引擎。注册 Agent 或补装缺失的 Node 和浏览器可能需要联网。',
      '',
      'Unpack and run `sh install.command` or `.\\walkthrough.cmd --install-skill` on Windows. Choose the agent and start a new conversation. Installing over an existing Skill replaces its instructions.',
      'Try the CLI alone with `sh walkthrough --version` or `.\\walkthrough.cmd --version` on Windows. The included engine and dependencies install offline with Node 20.19+ and npm. Registering the Skill or getting a missing Node runtime or browser may require network access.',
      '',
      'See [agent tutorials](skill/references/tutorial.md) or [Studio](skill/references/studio.md) for device-free demos or [Mobile capture](skill/references/mobile.md) for live app recordings.',
    ].join('\n'),
  );
  const file = folder + '.zip';
  const entries = fs.readdirSync(work, { recursive: true })
    .filter(name => fs.statSync(path.join(work, name)).isFile()).sort();
  for (const name of entries) fs.utimesSync(path.join(work, name), 946684800, 946684800);
  execFileSync('zip', ['-Xq', file, ...entries.map(name => folder + '/' + name.split(path.sep).join('/'))], {
    cwd: temp,
    env: { ...process.env, TZ: 'UTC', COPYFILE_DISABLE: '1' },
  });
  const bytes = fs.readFileSync(path.join(temp, file));
  const sum = createHash('sha256').update(bytes).digest('hex');
  fs.writeFileSync(path.join(out, file), bytes);
  const line = sum + '  ' + file + '\n';
  if (release) {
    const cli = fs.readFileSync(path.join(work, pkg.filename));
    fs.writeFileSync(path.join(out, pkg.filename), cli);
    const cliHash = createHash('sha256').update(cli).digest('hex');
    fs.writeFileSync(path.join(out, 'SHA256SUMS'), cliHash + '  ' + pkg.filename + '\n' + line);
  } else fs.writeFileSync(path.join(out, file + '.sha256'), line);
  console.log(path.join(out, file), sum);
} finally {
  fs.rmSync(temp, { recursive: true, force: true });
}
