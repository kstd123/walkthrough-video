import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { session } from './mcp.mjs';

test('stdio handles discovery, legacy initialization and rejects non-session inputs before recording', async () => {
  await session(async ({ request, send, call, directory }: any) => {
    const hello = await request('initialize', { protocolVersion: '2025-06-18' });
    assert.equal(hello.protocolVersion, '2025-06-18');
    send({ method: 'notifications/initialized' });
    assert.deepEqual(await request('ping'), {});
    assert.equal((await request('server/discover')).serverInfo.name, 'walkthrough-video');
    const tools = (await request('tools/list')).tools;
    assert.deepEqual(
      tools.map((t: any) => t.name),
      ['walkthrough_demo', 'walkthrough_reframe'],
    );
    for (const [name, args] of [
      ['walkthrough_record', { task: 'search' }],
      ['walkthrough_demo', { url: 'file:///tmp', aspect: '1:1' }],
      ['walkthrough_reframe', { captureId: '../any', aspect: '16:9' }],
      ['walkthrough_demo', { aspect: '16:9,1:1' }],
    ])
      assert.equal((await call(name, args)).isError, true);
    assert.deepEqual(fs.readdirSync(directory), []);
  });
});
test('the optional recording tool accepts only a task on a local app pinned by the host', async () => {
  await session(async ({ request, call, directory }: any) => {
    assert.equal((await request('tools/list')).tools[2].name, 'walkthrough_record');
    for (const args of [{ task: '--help' }, { task: '' }, { task: 'search', url: 'https://example.org' }])
      assert.equal((await call('walkthrough_record', args)).isError, true);
    assert.deepEqual(fs.readdirSync(directory), []);
  }, 'http://127.0.0.1:3020');
});
