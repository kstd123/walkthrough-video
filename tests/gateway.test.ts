import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { gateway } from '../packages/cli/src/gateway.ts';

test('media origin has a closed allowlist, enforces range bounds and seals output', async () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'wv-http-'));
  const file = path.join(tmp, 'test');
  fs.writeFileSync(file, 'abcdef');
  const api = await gateway(tmp, new Map([['frame/0.png', file]]), '');
  try {
    const base = api.url;
    assert.equal((await fetch(new URL('/frame/0.png', base))).status, 403);
    for (const name of ['../test', 'test', 'private/0.png', 'frame/0.png?x=1', 'movie']) {
      assert(!(await fetch(base + name)).ok);
    }
    assert.equal(
      (await fetch(base + 'frame/0.png', { headers: { Origin: 'https://untrusted.invalid' } })).status,
      403,
    );
    assert.equal((await fetch(base + 'frame/0.png', { headers: { Range: 'bytes=2-4' } })).status, 206);
    assert.equal((await fetch(base + 'frame/0.png', { headers: { Range: 'bytes=6-' } })).status, 416);
    const write = (offset: number, s: string) =>
      fetch(base + 'write/' + offset, {
        method: 'POST',
        headers: { Origin: new URL(base).origin },
        body: s,
      });
    assert((await write(0, 'abcd')).ok);
    assert((await write(1, 'Z')).ok);
    api.seal();
    assert.equal((await write(1, 'Y')).status, 409);
    assert.equal(await (await fetch(base + 'movie')).text(), 'aZcd');
  } finally {
    api.close();
    fs.rmSync(tmp, { force: true, recursive: true });
  }
});
test('runtime and build packages meet the license policy', () => {
  const deps = JSON.parse(fs.readFileSync('package-lock.json', 'utf8')).packages;
  for (const [n, p] of Object.entries<any>(deps)) {
    if (p.link) continue;
    assert.match(p.license, /^(MIT|ISC|BSD-[23]-Clause|Apache-2\.0|OFL-1\.1|MPL-2\.0)$/i, n);
    assert(!/(@remotion|\/react$|\/webpack$|\/sharp$|ffmpeg)/.test(n), n);
  }
});
