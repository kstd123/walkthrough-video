import { build } from 'esbuild';
import fs from 'node:fs';
import path from 'node:path';
import { exampleSource } from './example-sources.mjs';
const out = 'packages/cli/dist';
const bundle = async (entry) =>
  (
    await build({
      entryPoints: ['packages/cli/src/' + entry + '.ts'],
      bundle: true,
      write: false,
      platform: 'browser',
      target: 'chrome120',
      format: 'iife',
      minify: true,
      legalComments: 'inline',
      loader: { '.woff2': 'dataurl' },
    })
  ).outputFiles[0].text;
const [player, render] = await Promise.all([bundle('player'), bundle('renderer-page')]);
const result = await build({
  entryPoints: ['packages/cli/src/cli.ts'],
  format: 'esm',
  platform: 'node',
  target: 'node20',
  packages: 'external',
  bundle: true,
  write: false,
  banner: { js: '#!/usr/bin/env node' },
  plugins: [
    {
      name: 'embed-local-renderers',
      setup(b) {
        b.onLoad({ filter: /[\\/]embedded\.ts$/ }, () => ({
          contents:
            'export const PLAYER_JS=' +
            JSON.stringify(player) +
            ';export function rendererJS(){return ' +
            JSON.stringify(render) +
            '}',
        }));
      },
    },
  ],
});
fs.mkdirSync(out, { recursive: true });
// Native capture examples are separate assets. Studio only reads user-selected inputs.
for (const name of ['ios', 'android'].map(exampleSource)) {
  const file = path.join(out, 'mobile', name);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.copyFileSync(path.join('examples/mobile', name), file);
}
for (const file of ['display-frames.mjs','display-events.mjs'])
  fs.copyFileSync(path.join('packages/cli/src',file),path.join(out,file));
const target = path.join(out, 'cli.mjs');
fs.writeFileSync(target + '.tmp', result.outputFiles[0].contents, { mode: 0o755 });
fs.renameSync(target + '.tmp', target);
const notices = ['mediabunny', 'gifenc', '@fontsource-variable/inter'].map((name) => {
  const dir = path.join('node_modules', name);
  const pkg = JSON.parse(fs.readFileSync(path.join(dir, 'package.json'), 'utf8'));
  const file = fs.readdirSync(dir).find((s) => /^license(\.\w+)?$/i.test(s));
  if (!file) throw Error('No license file for ' + name);
  return [
    name + ' ' + pkg.version,
    pkg.license,
    'Unmodified upstream source: https://registry.npmjs.org/' +
      name +
      '/-/' +
      name.split('/').pop() +
      '-' +
      pkg.version +
      '.tgz',
    fs.readFileSync(path.join(dir, file), 'utf8'),
  ].join('\n');
});
fs.writeFileSync(path.join(out, 'THIRD-PARTY.txt'), notices.join('\n\n'));
console.log('Built', target, fs.statSync(target).size, 'bytes');
