// Requires Visual Studio Build Tools (Desktop development with C++) and a Windows 10/11 SDK.
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

if (process.platform !== 'win32' || process.arch !== 'x64') throw Error('Use a Windows x64 build agent.');
const dir = import.meta.dirname;
const scratch = mkdtempSync(path.join(tmpdir(), 'wv-msvc-'));
const bin = path.join(dir, 'bin');
mkdirSync(bin, { recursive: true });
const output = path.join(bin, 'wv-capture.exe');
const candidate = output + '.build-' + process.pid + '.exe';
function run(exe, args, opts = {}) {
  const res = spawnSync(exe, args, { cwd: dir, stdio: 'inherit', ...opts });
  if (res.error || res.status !== 0) throw res.error || Error(exe + ' exited ' + res.status);
  return res.stdout;
}
try {
  if (process.env.VSCMD_ARG_TGT_ARCH !== 'x64') {
    const vswhere = path.join(process.env['ProgramFiles(x86)'], 'Microsoft Visual Studio', 'Installer', 'vswhere.exe');
    if (!existsSync(vswhere)) throw Error('Use an x64 MSVC Developer Command Prompt.');
    const vs = run(vswhere, ['-latest', '-products', '*', '-requires',
      'Microsoft.VisualStudio.Component.VC.Tools.x86.x64', '-property', 'installationPath', '-utf8'],
      { stdio: ['ignore','pipe','inherit'], encoding: 'utf8' }).trim();
    if (!vs) throw Error('MSVC x64 tools are missing.');
    const setup = path.join(scratch, 'env.cmd');
    writeFileSync(setup, '@echo off\r\ncall "%WV_DEV_TOOLS%" -arch=x64 -host_arch=x64 >nul || exit /b 1\r\nset\r\n');
    const env = run(process.env.ComSpec || 'cmd.exe', ['/d','/u','/c','env.cmd'], {
      cwd: scratch, stdio: ['ignore','pipe','inherit'], encoding: 'utf16le',
      env: { ...process.env, WV_DEV_TOOLS: path.join(vs, 'Common7', 'Tools', 'VsDevCmd.bat') },
    });
    for (const entry of env.split(/\r?\n/)) {
      const i = entry.indexOf('=');
      if (i > 0) process.env[entry.slice(0,i)] = entry.slice(i+1);
    }
  }
  run('cl.exe', ['/nologo', '/std:c++20', '/EHsc', '/O2', '/MT', '/utf-8', '/W4', '/DUNICODE', '/D_UNICODE',
    '/Fo' + path.join(scratch, 'Capture.obj'), '/Fe' + candidate,
    'Capture.cpp', '/link', '/DYNAMICBASE', '/NXCOMPAT', 'windowsapp.lib', 'd3d11.lib', 'dxgi.lib',
    'windowscodecs.lib', 'ole32.lib', 'user32.lib', 'cabinet.lib']);
  if (process.env.WV_SIGN_THUMBPRINT) {
    const stamp = new URL(process.env.WV_SIGN_TIMESTAMP);
    if (stamp.protocol !== 'https:') throw Error('Signing timestamp must use HTTPS.');
    run('signtool.exe', ['sign', '/sha1', process.env.WV_SIGN_THUMBPRINT, '/fd','SHA256',
      '/tr', stamp.href, '/td','SHA256', candidate]);
    run('signtool.exe', ['verify', '/pa', candidate]);
  } else console.warn('Unsigned Windows developer build.');
  renameSync(candidate, output);
  run(output, ['status']);
} finally {
  rmSync(candidate, { force: true });
  rmSync(scratch, { recursive: true, force: true });
}
