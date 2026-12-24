// Build both architecture-specific npm packages from one Swift source tree.
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, renameSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

if (process.platform !== 'darwin') throw Error('Build on macOS with the macOS 15 SDK or newer.');
const arches = process.argv.length > 2 ? process.argv.slice(2) : [process.arch];
const { WV_SIGN_ID: identity, WV_NOTARY_PROFILE: profile } = process.env;
if (profile && !identity) throw Error('Notarization requires a Developer ID signing identity.');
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
      const sign = identity ? ['--timestamp', '--options', 'runtime', '--sign', identity] : ['--sign', '-'];
      run('codesign', ['--force', '--identifier', 'com.walkthrough-video.capture', ...sign, temp]);
      run('codesign', ['--verify', '--strict', temp]);
      if (profile) {
        const zip = path.join(scratch, arch + '.zip');
        run('ditto', ['-c', '-k', '--norsrc', '--keepParent', temp, zip]);
        run('xcrun', ['notarytool', 'submit', zip, '--keychain-profile', profile, '--wait']);
      } else {
        console.warn(arch + (identity ? ': signed, not notarized.' : ': ad-hoc developer build, not notarized.'));
      }
      renameSync(temp, output);
    } finally {
      rmSync(temp, { force: true });
    }
    run('file', [output]);
  }
} finally {
  rmSync(scratch, { recursive: true, force: true });
}
