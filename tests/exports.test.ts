import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ordered, workers, variants } from '../packages/cli/src/exports.ts';
import { main } from '../packages/cli/src/main.ts';

function checkpoint() {
  let resolve!: () => void;
  const promise = new Promise<void>((done) => { resolve = done; });
  return { promise, resolve };
}

test('variants have distinct portable paths and fail before browser or device use', async () => {
  assert.equal(variants({ template: 'social-vertical' })[0].aspect, '9:16');
  assert.equal(variants({ aspect: '16:9,1:1', lang: 'en,zh-CN' }).length, 4);
  for (const opts of [{ lang: 'de,DE' }, { aspect: '1:1,1:1' }, { template: 'paper,paper' }])
    assert.throws(() => variants(opts), /Duplicate/);
  for (const lang of ['../en', 'AUX', 'com2', 'fr/de', 'fr.de', 'en,'])
    assert.throws(() => variants({ lang }), /Invalid/);
  await assert.rejects(main(['demo', '--jobs', '4']), /--jobs/);
  await assert.rejects(main(['demo', '--aspect', '9:16,16:9', '--out', 'result.mp4']), /directory/);
  for (const opts of [{ quality: '4k' }, { frames: true }, { webp: true }, { hardware: 'off' }])
    assert.equal(workers({ ...opts, jobs: '2' }, 3, '.'), 1);
});

test('the next encode must wait for seal, but can overlap verification without reordering', async () => {
  const starts: number[] = [];
  let verifying = false;
  const done = checkpoint();
  const results = await ordered([1, 2, 3], 2, async (n, seal) => {
    starts.push(n);
    if (n === 1) {
      await Promise.resolve();
      assert.deepEqual(starts, [1]);
      verifying = true;
      seal();
      await done.promise;
    } else {
      assert.ok(verifying);
      if (n === 3) done.resolve();
    }
    return n * 2;
  });
  assert.deepEqual(starts, [1, 2, 3]);
  assert.deepEqual(results, [2, 4, 6]);
});

test('failures drain in-flight work and never admit another export after cancellation', async () => {
  const events: string[] = [];
  const second = checkpoint();
  await assert.rejects(ordered([1, 2, 3], 2, async (n, seal) => {
    events.push('start ' + n);
    if (n === 1) {
      seal();
      await second.promise;
      throw Error('verification interrupted');
    }
    second.resolve();
    await new Promise<void>(resolve => setImmediate(resolve));
    events.push('drained ' + n);
  }), /interrupted/);
  assert.deepEqual(events, ['start 1', 'start 2', 'drained 2']);
  const called: number[] = [];
  await assert.rejects(ordered([1, 2], 2, async (n) => {
    called.push(n);
    throw Error('cancelled before seal');
  }), /cancelled/);
  assert.deepEqual(called, [1]);
});
