import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { session } from './mcp.mjs';

await session(async ({ request, send, call }) => {
  await request('initialize', {
    protocolVersion: '2025-11-25',
    capabilities: {},
    clientInfo: { name: 'smoke', version: '1' },
  });
  send({ method: 'notifications/initialized' });
  const render = async (name, args) => {
    const result = await call(name, args);
    assert.ok(!result.isError, JSON.stringify(result.content));
    const item = result.structuredContent;
    assert.equal(item.status, 'checked', JSON.stringify(item.warnings));
    for (const key of ['file', 'poster', 'preview', 'edit']) assert.ok(fs.statSync(item[key]).size > 0);
    const r = JSON.parse(fs.readFileSync(path.join(path.dirname(item.file), 'render-report.json')))
      .renders[0];
    assert.equal(r.output.decodedFrames, r.qa.frames);
    assert.equal(r.aspect, args.aspect);
    assert.ok(r.output.audio.peak > 0);
    console.log(name, r.mode, r.aspect, r.format, r.output.decodedFrames, r.qa.status);
    return item;
  };
  const first = await render('walkthrough_demo', { aspect: '16:9' });
  const square = await render('walkthrough_reframe', { captureId: first.captureId, aspect: '1:1' });
  assert.equal(first.captureId, square.captureId);
  assert.equal(first.edit, square.edit);
  assert.notEqual(first.file, square.file);
});
