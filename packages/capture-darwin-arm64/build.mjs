// Developer builds are always local. Release signing lives in scripts/sign-native.mjs.
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, renameSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

if (process.platform !== 'darwin') throw Error('Build on macOS with the macOS 15 SDK or newer.');
const arches = process.argv.length > 2 ? process.argv.slice(2) : [process.arch];
const run = (command, args) => execFileSync(command, args, { stdio: 'inherit' });
const scratch = mkdtempSync(path.join(tmpdir(), 'wv-swift-'));
try {
  for (const arch of arches) {
    if (!['arm64', 'x64'].includes(arch)) throw Error('Expected arm64 or x64');
    const target = (arch === 'x64' ? 'x86_64' : arch) + '-apple-macosx15.0';
    const bin = path.join(import.meta.dirname, '..', 'capture-darwin-' + arch, 'bin');
    mkdirSync(bin, { recursive: true });
    const output = path.join(bin, 'wv-capture');
    const temp = output + '.build-' + process.pid;
    try {
      run('xcrun', ['swiftc', '-O', '-parse-as-library', '-target', target,
        '-module-cache-path', path.join(scratch, 'modules'),
        path.join(import.meta.dirname, 'Capture.swift'), '-o', temp]);
      run('codesign', ['--force', '--identifier', 'com.walkthrough-video.capture', '--sign', '-', temp]);
      run('codesign', ['--verify', '--strict', temp]);
      console.warn(arch + ': ad-hoc developer build, not notarized.');
      renameSync(temp, output);
    } finally {
      rmSync(temp, { force: true });
    }
    run('file', [output]);
  }
} finally {
  rmSync(scratch, { recursive: true, force: true });
}
