import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { randomUUID } from 'node:crypto';
import { createInterface } from 'node:readline';
import { spawn, type ChildProcess } from 'node:child_process';
import { read, mkdir } from './common.ts';
import { assertTaskSafe } from './safety.mjs';

type Rpc = { jsonrpc: string; id?: number | string; method: string; params?: any };
const versions = ['2026-07-28', '2025-11-25', '2025-06-18', '2025-03-26', '2024-11-05'];
const aspect = { type: 'string', enum: ['16:9', '9:16', '1:1'] };
const tool = (name: string, description: string, properties: object, required: string[] = []) => ({
  name,
  description,
  inputSchema: { type: 'object', properties, required, additionalProperties: false },
});
export async function mcp(version: string) {
  const directory = path.resolve(
    process.env.WV_MCP_OUTPUT || path.join(os.homedir(), 'Walkthrough Videos'),
  );
  const pin = process.env.WV_MCP_ORIGIN;
  if (pin) {
    const u = new URL(pin);
    if (u.origin !== pin || u.protocol !== 'http:' || u.hostname !== '127.0.0.1' || Number(u.port) < 1024)
      throw Error('WV_MCP_ORIGIN must be a loopback HTTP origin on an unprivileged port');
  }
  const tools = [
    tool('walkthrough_demo', 'Record the built-in offline Lumo demo in a temporary profile.', { aspect }),
    tool(
      'walkthrough_reframe',
      'Re-export a previous capture from this session without repeating actions.',
      { captureId: { type: 'string' }, aspect },
      ['captureId', 'aspect'],
    ),
    ...(pin
      ? [
          tool(
            'walkthrough_record',
            'Use only the configured disposable local app. May create test data.',
            { task: { type: 'string', minLength: 1, maxLength: 500 }, aspect },
            ['task'],
          ),
        ]
      : []),
  ];
  const captures = new Map<string, string>();
  const serverInfo = { name: 'walkthrough-video', version };
  const capabilities = { tools: { listChanged: false } };
  const send = (v: unknown) => process.stdout.write(JSON.stringify(v) + '\n');
  let active: { id: string | number; child: ChildProcess; cancelled: boolean } | undefined;
  function cancel() {
    if (!active) return;
    const { child } = active;
    active.cancelled = true;
    child.kill('SIGTERM');
    setTimeout(() => {
      if (child.exitCode === null && child.signalCode === null) child.kill('SIGKILL');
    }, 6000).unref();
  }
  async function call(name: string, args: any, id: string | number) {
    if (active) throw Error('A recording is already running.');
    const schema = tools.find((t) => t.name === name)?.inputSchema;
    if (
      !schema ||
      !args ||
      typeof args !== 'object' ||
      Array.isArray(args) ||
      Object.keys(args).some((k) => !Object.hasOwn(schema.properties, k)) ||
      schema.required.some((k) => !(k in args)) ||
      (args.aspect !== undefined && !aspect.enum.includes(args.aspect))
    )
      throw Error('Invalid tool or arguments');
    let cmd: string[];
    if (name === 'walkthrough_demo') cmd = ['demo'];
    else if (name === 'walkthrough_reframe') {
      const source = captures.get(args.captureId);
      if (!source) throw Error('Unknown capture in this session');
      cmd = ['edit', source];
    } else {
      if (
        !pin ||
        typeof args.task !== 'string' ||
        !args.task.trim() ||
        args.task.length > 500 ||
        args.task.startsWith('--')
      )
        throw Error('Provide a task for the configured local test app');
      assertTaskSafe(args.task);
      cmd = ['auto', '--url', pin, '--task', args.task];
    }
    const dest = mkdir(path.join(directory, randomUUID()));
    const child = spawn(
      process.execPath,
      [
        process.argv[1],
        ...cmd,
        '--mode',
        'standard',
        '--sfx',
        '--aspect',
        args.aspect || '16:9',
        '--out',
        dest,
      ],
      {
        windowsHide: true,
        stdio: ['ignore', 'ignore', 'pipe'],
        env:
          name === 'walkthrough_record'
            ? { ...process.env, WV_LOCAL_ORIGIN: pin, WV_TRUSTED_JS: '1' }
            : process.env,
      },
    );
    active = { id, child, cancelled: false };
    child.stderr?.on('data', (chunk) => process.stderr.write(chunk));
    try {
      const status = await new Promise<number | null>((ok, fail) => {
        child.once('error', fail);
        child.once('exit', ok);
      });
      if (active.cancelled) throw Error('Cancelled');
      if (status !== 0) throw Error('Render stopped. Inspect the local job and stderr before retrying.');
      const report = read(path.join(dest, 'render-report.json'));
      const r = report.renders[0];
      captures.set(r.captureId, report.edit);
      return {
        captureId: r.captureId,
        file: r.file,
        preview: r.review,
        poster: r.poster,
        edit: report.edit,
        mode: r.mode,
        status: r.qa.status,
        warnings: r.qa.warnings,
      };
    } finally {
      active = undefined;
    }
  }
  async function handle(line: string) {
    let req: Rpc;
    try {
      req = JSON.parse(line);
    } catch {
      return send({ jsonrpc: '2.0', id: null, error: { code: -32700, message: 'Parse error' } });
    }
    if (!req || req.jsonrpc !== '2.0' || typeof req.method !== 'string')
      return send({ jsonrpc: '2.0', id: null, error: { code: -32600, message: 'Invalid request' } });
    const { id, method, params } = req;
    if (id === undefined) {
      if (method === 'notifications/cancelled' && active && active.id === params?.requestId) cancel();
      return;
    }
    const result = (result: object) => send({ jsonrpc: '2.0', id, result });
    const requested = params?._meta?.['io.modelcontextprotocol/protocolVersion'];
    if (requested && requested !== versions[0])
      return send({
        jsonrpc: '2.0',
        id,
        error: {
          code: -32022,
          message: 'Unsupported protocol version',
          data: { requested, supported: versions },
        },
      });
    if (method === 'initialize')
      return result({
        serverInfo,
        capabilities,
        protocolVersion: versions.slice(1).includes(params?.protocolVersion)
          ? params.protocolVersion
          : versions[1],
      });
    if (method === 'server/discover')
      return result({ serverInfo, capabilities, protocolVersions: versions });
    if (method === 'ping') return result({});
    if (method === 'tools/list') return result({ tools });
    if (method === 'tools/call') {
      try {
        const product = await call(params?.name, params?.arguments ?? {}, id);
        return result({
          content: [{ type: 'text', text: JSON.stringify(product) }],
          structuredContent: product,
        });
      } catch (e) {
        return result({ isError: true, content: [{ type: 'text', text: (e as Error).message }] });
      }
    }
    return send({ jsonrpc: '2.0', id, error: { code: -32601, message: 'Method not found' } });
  }
  const input = createInterface({ input: process.stdin, crlfDelay: Infinity });
  input.on('line', (line) => {
    void handle(line);
  });
  input.once('close', cancel);
  for (const signal of ['SIGTERM', 'SIGINT'] as const)
    process.once(signal, () => {
      cancel();
      input.close();
    });
}
