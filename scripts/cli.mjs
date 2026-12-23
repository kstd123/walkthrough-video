#!/usr/bin/env node
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
const args = process.argv.slice(2);
if (args.includes('--legacy') || process.platform !== 'darwin' || process.arch !== 'arm64') {
  process.argv = process.argv.filter(x => x !== '--legacy');
  await import('./legacy.mjs');
} else {
  const child = spawn(fileURLToPath(new URL('../walkthrough', import.meta.url)), args, {stdio:'inherit'});
  child.on('error', err => { console.error(err.message); process.exitCode=1; });
  child.on('exit', (code, signal) => { process.exitCode=code ?? (signal === 'SIGINT' ? 130 : 1); });
  for (const sig of ['SIGINT','SIGTERM']) process.on(sig, () => child.kill(sig));
}
