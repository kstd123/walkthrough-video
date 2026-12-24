import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import assert from 'node:assert/strict';
import { createInterface } from 'node:readline';
import { once } from 'node:events';

export async function session(fn, pin) {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'wv-mcp-'));
  const env = { ...process.env, WV_MCP_OUTPUT: directory, WV_OFFLINE: '1' };
  if (pin) env.WV_MCP_ORIGIN = pin;
  else delete env.WV_MCP_ORIGIN;
  const child = spawn(process.execPath, ['packages/cli/dist/cli.mjs', 'mcp'], {
    env,
    stdio: ['pipe', 'pipe', 'inherit'],
  });
  const stopped = once(child, 'exit');
  const reader = createInterface({ input: child.stdout })[Symbol.asyncIterator]();
  let next = 0;
  const send = (message) => child.stdin.write(JSON.stringify({ jsonrpc: '2.0', ...message }) + '\n');
  const request = async (method, params = {}) => {
    const id = ++next;
    send({ id, method, params });
    const response = JSON.parse((await reader.next()).value);
    assert.equal(response.id, id);
    assert.equal(response.jsonrpc, '2.0');
    assert.equal(response.error, undefined, JSON.stringify(response.error));
    return response.result;
  };
  const call = (name, args) => request('tools/call', { name, arguments: args });
  const timer = setTimeout(() => child.kill('SIGKILL'), 220_000);
  try {
    await fn({ request, send, call, directory });
  } finally {
    child.stdin.end();
    const [status] = await stopped;
    clearTimeout(timer);
    fs.rmSync(directory, { recursive: true, force: true });
    assert.equal(status, 0);
  }
}
