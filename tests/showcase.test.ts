// Check public documentation without fetching a remote image or launching a browser.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { locales } from '../packages/cli/src/locale.ts';

const root = path.resolve(import.meta.dirname, '..');
const read = (f: string) => fs.readFileSync(path.join(root, f), 'utf8');
const data = (f: string) => JSON.parse(read('examples/source-tutorial/' + f + '.json'));
test('multilingual previews are small, real animations with a static alternative', () => {
  const docs = read('examples/source-tutorial/README.md');
  const hashes = new Set<string>();
  for (const locale of locales) {
    const page = read(locale === 'en' ? 'README.md' : 'README.' + locale + '.md');
    assert.ok(page.includes('examples/source-tutorial/README.md#' + locale.toLowerCase()));
    assert.ok(docs.includes('name="' + locale.toLowerCase() + '"'));
    assert.ok(page.includes('prefers-reduced-motion: reduce'));
    for (const suffix of ['.webp', '-still.webp']) {
      const file = 'docs/previews/' + locale + suffix;
      const bytes = fs.readFileSync(path.join(root, file));
      assert.ok(page.includes('"' + file + '"'));
      assert.equal(bytes.toString('ascii', 8, 12), 'WEBP');
      assert.equal(bytes.includes(Buffer.from('ANMF')), suffix === '.webp');
      assert.ok(bytes.length < 1024 * 1024);
      const hash = createHash('sha256').update(bytes).digest('hex');
      assert.ok(!hashes.has(hash), 'Duplicate preview for ' + locale);
      hashes.add(hash);
    }
    const archive = page.slice(page.indexOf('<details>'));
    for (const file of ['lumo.webp', 'lumo-16x9.mp4', 'lumo-9x16.mp4'])
      assert.ok(archive.includes('/lumo/' + locale + '/' + file));
    const examples = new Set(Array.from(archive.matchAll(/\/saas\/([\w-]+)\.mp4/g), m => m[1]));
    assert.equal(examples.size, 6);
    assert.ok(archive.includes('id="six-templates-one-capture"') || archive.includes('name="six-templates-one-capture"'));
  }
});

test('gallery recipes stay pinned to the public mobile fixtures across checkouts', () => {
  const captions = data('captions');
  assert.deepEqual(Object.keys(captions).sort(), [...locales].sort());
  for (const [platform, name] of [['ios', 'Lumo.swift'], ['android', 'LumoActivity.java']]) {
    const source = fs.readFileSync(path.join(root, 'examples/mobile', platform, name));
    const recipe = data(platform);
    assert.equal(createHash('sha256').update(source).digest('hex'), recipe.digest);
    assert.ok(recipe.steps[0].guide);
    assert.equal(source.includes(13), false, 'Pin the checked-in fixture to LF on all platforms');
  }
});
