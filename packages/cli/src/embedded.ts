// Source-tree tests use the same browser build as distribution. The CLI build
// replaces this module with string literals; no build tools run on user devices.
import { buildSync } from 'esbuild';
import path from 'node:path';
function code(name: string) {
  return buildSync({
    entryPoints: [path.join(import.meta.dirname, name + '.ts')],
    bundle: true,
    write: false,
    platform: 'browser',
    format: 'iife',
    target: 'chrome120',
    legalComments: 'inline',
    minify: true,
    loader: { '.woff2': 'dataurl' },
  }).outputFiles[0].text;
}
export const PLAYER_JS = code('player');
export function rendererJS() {
  return code('renderer-page');
}
