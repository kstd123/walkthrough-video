import {spawn, spawnSync} from 'node:child_process';
import path from 'node:path';
const sleep = ms => new Promise(r=>setTimeout(r,ms));
async function urlUp(url) {
  try { const r = await fetch(url, { redirect: 'manual',signal:AbortSignal.timeout(4000) }); return r.status < 500; } catch { return false; }
}

export async function ensureServer(sb, baseDir, log = console.error) {
  const url = sb.url;
  if (!url) throw new Error('storyboard.url is required');
  if (await urlUp(url)) { log('[server] attaching to ' + url); return null; }
  if (!sb.serve || !sb.serve.command) throw new Error(url + ' is not reachable and storyboard.serve.command is not set');
  log('[server] starting: ' + sb.serve.command);
  const child = spawn(sb.serve.command, { shell: true, cwd: path.resolve(baseDir, sb.serve.cwd || '.'), stdio: ['ignore', 'pipe', 'pipe'], detached: true });
  child.stdout.on('data', () => {}); child.stderr.on('data', () => {});
  const deadline = Date.now() + (sb.serve.timeoutMs || 60000);
  while (Date.now() < deadline) {
    if (await urlUp(url)) { log('[server] ready at ' + url); return child; }
    await sleep(300);
  }
  stopServer(child);
  throw new Error('server did not become ready: ' + url);
}

export function stopServer(child) {
  if (!child?.pid || child.exitCode!==null) return;
  if(process.platform==='win32'){spawnSync('taskkill.exe',['/pid',String(child.pid),'/T','/F'],{windowsHide:true});return;}
  try { process.kill(-child.pid, 'SIGTERM'); } catch {}
}
