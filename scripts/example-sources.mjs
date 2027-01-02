import fs from 'node:fs';
import path from 'node:path';

// The bundled sample is ordinary recipe data. Build, packaging and gallery
// checks share its declaration and never infer a file from a product name.
export function exampleSource(platform) {
  if (!['ios','android'].includes(platform)) throw Error('Unknown example platform');
  const recipe = new URL('../examples/source-tutorial/' + platform + '.json', import.meta.url);
  const filename = JSON.parse(fs.readFileSync(recipe, 'utf8')).files.view;
  if (typeof filename !== 'string' || !/^[\w-]+\.(swift|java|kt)$/.test(filename))
    throw Error('Invalid bundled source file');
  const p = path.join(import.meta.dirname, '..', 'examples', 'mobile', platform, filename);
  if (!fs.lstatSync(p).isFile()) throw Error('Missing example source');
  return platform + '/' + filename;
}
