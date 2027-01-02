// Pack from an isolated tree. A workspace install can hoist dependencies, and a
// developer's Playwright directory may also contain a multi-GB browser cache.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { pathToFileURL } from 'node:url';

const root = path.resolve(import.meta.dirname, '..');
const source = path.join(root, 'packages', 'cli');
const read = (f) => JSON.parse(fs.readFileSync(f, 'utf8'));

// Digests of the unpacked, non-hidden files from npm ci at the pinned versions.
// Refresh after reviewing new upstream files, licences and runtime dependencies.
const expected = {
  'playwright-core': '7b8fceb06ed3a9718be485b1b2340389d7d34b0b1f757f2e4c71684b99724c2a',
  'image-size': '2cfeb000810c93ffb65b2b86666631b24c3c54337a9dc60536590faae9925bf3',
  pngjs: '021e47a6377fdbd2eff392c4dab399012687f7f9aa5a94c1f455a4560956c5ce',
  'jpeg-js': '4b549d9be8151c477448c4f355238d467221e5d68c1783be72e22d54fbadc564',
};
// Apply the same exclusions to the agent install, ZIP and engine. In particular
// a local .env, browser cache or nested npm tree must stay on the packing host.
export function copyTree(src, dest) {
  fs.cpSync(src, dest, {
    recursive: true,
    filter(file) {
      const name = path.basename(file);
      if (name.startsWith('.') || name === 'node_modules') return false;
      const stat = fs.lstatSync(file);
      if (!stat.isDirectory() && !stat.isFile()) throw Error('Unexpected input ' + name);
      return true;
    },
  });
}

function bundle(temp, name, version) {
  const dest = path.join(temp, 'node_modules', name);
  if (!Object.hasOwn(expected, name)) throw Error('Unreviewed runtime dependency ' + name);
  copyTree(path.join(root, 'node_modules', name), dest);
  const pkg = read(path.join(dest, 'package.json'));
  const hash = createHash('sha256');
  const all = fs.readdirSync(dest, { recursive: true, withFileTypes: true });
  const files = all.filter((d) => d.isFile())
    .map((d) => path.relative(dest, path.join(d.parentPath, d.name)).split(path.sep).join('/')).sort();
  for (const file of files) {
    const bytes = fs.readFileSync(path.join(dest, file));
    hash.update(JSON.stringify([file, createHash('sha256').update(bytes).digest('hex')]));
  }
  if (pkg.name !== name || pkg.version !== version || hash.digest('hex') !== expected[name])
    throw Error('Unexpected ' + name + ' files. Use a clean npm ci --ignore-scripts.');
}

export function packCli(destination) {
  if (!process.env.npm_execpath) throw Error('Use npm run pack:cli -- OUTPUT_DIR.');
  const out = path.resolve(destination);
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'wv-engine-'));
  try {
    const pkg = read(path.join(source, 'package.json'));
    if (!fs.existsSync(path.join(source, 'dist', 'cli.mjs'))) throw Error('Run npm run build first.');
    for (const name of pkg.files) copyTree(path.join(source, name), path.join(temp, name));
    for (const [name, version] of Object.entries(pkg.dependencies)) bundle(temp, name, version);
    pkg.bundleDependencies = Object.keys(pkg.dependencies).sort();
    fs.writeFileSync(path.join(temp, 'package.json'), JSON.stringify(pkg, null, 2) + '\n');
    fs.mkdirSync(out, { recursive: true });
    const [artifact] = JSON.parse(execFileSync(process.execPath, [
      process.env.npm_execpath, 'pack', '--workspaces=false', '--offline', '--ignore-scripts',
      '--json', '--pack-destination', out,
    ], { cwd: temp, encoding: 'utf8' }));
    const file = path.join(out, artifact.filename);
    if (!fs.existsSync(file) ||
        'sha512-' + createHash('sha512').update(fs.readFileSync(file)).digest('base64') !== artifact.integrity)
      throw Error('Missing or invalid packed CLI. Check the output directory and npm dry-run settings.');
    if (artifact.bundled.length !== pkg.bundleDependencies.length ||
        !pkg.bundleDependencies.every((name) => artifact.bundled.includes(name)) ||
        !['dist/cli.mjs', 'dist/display-frames.mjs', 'dist/display-events.mjs', 'dist/THIRD-PARTY.txt'].every((name) => artifact.files.some((f) => f.path === name)))
      throw Error('Incomplete offline engine');
    return artifact;
  } finally {
    fs.rmSync(temp, { recursive: true, force: true });
  }
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href)
  console.log(JSON.stringify([packCli(process.argv[2] || root)]));
