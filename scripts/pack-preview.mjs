// Development builds pin only the ZIP copy. Releases must match the committed Skill.
// Requires npm and zip on the packaging host. No upload or installation.
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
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
fs.mkdirSync(out, { recursive: true });
fs.mkdirSync(work);
try {
  const [pkg] = JSON.parse(
    execFileSync(
      process.execPath,
      [
        process.env.npm_execpath,
        'pack',
        '--workspace',
        'packages/cli',
        '--ignore-scripts',
        '--json',
        '--pack-destination',
        work,
      ],
      { cwd: root, encoding: 'utf8' },
    ),
  );
  const digest =
    'sha512-' +
    createHash('sha512')
      .update(fs.readFileSync(path.join(work, pkg.filename)))
      .digest('base64');
  if (pkg.version !== version || digest !== pkg.integrity) throw Error('Invalid local CLI');
  for (const name of [
    'dist/cli.mjs',
    'dist/mobile/ios/Lumo.swift',
    'dist/mobile/android/LumoActivity.java',
    'ios/Walkthrough.swift',
    'ios/Walkthrough.xcodeproj/project.pbxproj',
    'ios/Walkthrough.xcodeproj/xcshareddata/xcschemes/Walkthrough.xcscheme',
  ]) {
    if (!pkg.files.some((f) => f.path === name)) throw Error('Missing ' + name);
  }
  for (const name of ['LICENSE', 'walkthrough', 'walkthrough.cmd', 'install.command', 'skill']) {
    fs.cpSync(path.join(root, name), path.join(work, name), {
      recursive: true,
      filter: (file) => !fs.lstatSync(file).isSymbolicLink() && path.basename(file) !== '.DS_Store',
    });
  }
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
      '解压后在当前目录运行 `sh install.command`，Windows 运行 `.\\walkthrough.cmd --install-skill`。首次准备需要 npm 联网。选择要安装的 Agent，在新会话中使用。安装同名 Skill 会替换该 Agent 的原版本。',
      '仅试用 CLI 时运行 `./walkthrough studio inspect tutorial "演示操作流程" --repo DIR`，Windows 使用 `.\\walkthrough.cmd`。Studio 无需设备或移动 SDK，移动实录仍有额外环境要求。',
      '',
      'Unpack and run `sh install.command` or `.\\walkthrough.cmd --install-skill` on Windows. Choose the agent and start a new conversation. Installing over an existing Skill replaces its instructions. Use the included walkthrough launcher directly to try the CLI without replacing the Skill. The first install needs npm access.',
      '',
      'See [agent tutorials](skill/references/tutorial.md) or [Studio](skill/references/studio.md) for device-free demos or [Mobile capture](skill/references/mobile.md) for live app recordings.',
    ].join('\n'),
  );
  const file = folder + '.zip';
  const entries = fs.readdirSync(work, { recursive: true })
    .filter(name => fs.statSync(path.join(work, name)).isFile()).sort();
  for (const name of entries) fs.utimesSync(path.join(work, name), 946684800, 946684800);
  execFileSync('zip', ['-Xq', file, ...entries.map(name => path.join(folder, name))], {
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
