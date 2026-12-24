// Manual release command only. No publishing and no keychain setup. Keep the
// developer helpers intact until BOTH distribution binaries are accepted.
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { parseArgs } from 'node:util';

const project = path.resolve(import.meta.dirname, '..');
const targets = ['darwin-arm64', 'darwin-x64'];
export const developerID = 'anchor apple generic and certificate leaf[field.1.2.840.113635.100.6.1.13] exists';
const sha256 = file => createHash('sha256').update(fs.readFileSync(file)).digest('hex');
const read = file => JSON.parse(fs.readFileSync(file, 'utf8'));
const uuid = /^[\da-f]{8}-[\da-f]{4}-[\da-f]{4}-[\da-f]{4}-[\da-f]{12}$/i;

function execute(file, args) {
  try {
    return execFileSync(file, args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'inherit'],
      timeout: 32 * 60_000 });
  } catch (error) {
    // Keep the full command and keychain profile out of reports.
    throw Error(path.basename(file) + ' failed during release preparation (' +
      (error.signal ?? error.status ?? 'tool unavailable') + '). No packages were released.');
  }
}

// The receipt is local build evidence, not a substitute for checking Apple's
// signature. pack-native also checks the actual binary against Developer ID.
export function receiptFor(dir, target, version) {
  const report = read(path.join(dir, 'notary.json'));
  const item = report.receipts?.[target];
  if (report.version !== version || item?.status !== 'Accepted' || !uuid.test(item.id) ||
      item.sha256 !== sha256(path.join(dir, target, 'bin/wv-capture'))) {
    throw Error('Missing, invalid or stale Apple notary receipt for ' + target);
  }
  return item;
}

export function signMacHelpers(root, out, identity, profile, run = execute) {
  if (!identity?.trim() || identity.trim() === '-' || !profile?.trim())
    throw Error('Both WV_SIGN_ID (Developer ID Application) and WV_NOTARY_PROFILE are required.');
  const dest = path.join(out, 'notarized');
  if (fs.existsSync(dest)) throw Error('Choose a fresh --out directory to keep the previous release intact.');
  const { version } = read(path.join(root, 'package.json'));
  for (const target of targets) {
    const meta = read(path.join(root, 'packages/capture-' + target, 'package.json'));
    if (meta.version !== version || meta.name !== '@walkthrough-video/capture-' + target)
      throw Error('Package version or name mismatch for ' + target);
  }
  run(process.execPath, [path.join(root, 'packages/capture-darwin-arm64/build.mjs'), 'arm64', 'x64']);
  fs.mkdirSync(out, {recursive: true});
  const stage = fs.mkdtempSync(path.join(out, '.notary-'));
  const receipts = {};
  try {
    for (const target of targets) {
      const original = path.join(root, 'packages/capture-' + target);
      const dir = path.join(stage, target);
      fs.mkdirSync(path.join(dir, 'bin'), {recursive: true});
      for (const file of ['package.json', 'LICENSE', 'bin/wv-capture'])
        fs.copyFileSync(path.join(original, file), path.join(dir, file));
      const file = path.join(dir, 'bin/wv-capture');
      run('/usr/bin/lipo', [file, '-verify_arch', target === 'darwin-arm64' ? 'arm64' : 'x86_64']);
      run('/usr/bin/codesign', ['--force', '--identifier', 'com.walkthrough-video.capture',
        '--timestamp', '--options', 'runtime', '--sign', identity, file]);
      run('/usr/bin/codesign', ['--verify', '--strict', '-R=' + developerID, file]);
    }
    // Complete both local checks before transmitting either helper to Apple.
    for (const target of targets) {
      const file = path.join(stage, target, 'bin/wv-capture');
      const archive = path.join(stage, target + '.zip');
      const binaryHash = sha256(file);
      run('/usr/bin/ditto', ['-c', '-k', '--norsrc', '--keepParent', file, archive]);
      const response = JSON.parse(run('/usr/bin/xcrun', ['notarytool', 'submit', archive,
        '--keychain-profile', profile, '--wait', '--timeout', '30m', '--output-format', 'json']));
      const { id, status } = response;
      if (status !== 'Accepted' || !uuid.test(id) || sha256(file) !== binaryHash)
        throw Error('Apple did not accept this exact ' + target + ' helper. Submission ' +
          (uuid.test(id) ? id : 'unknown') + '. No release staged.');
      receipts[target] = { id, status, sha256: binaryHash, zipSha256: sha256(archive) };
      fs.unlinkSync(archive);
    }
    const report = { version, receipts };
    fs.writeFileSync(path.join(stage, 'notary.json'), JSON.stringify(report, null, 2) + '\n');
    fs.renameSync(stage, dest);
    return report;
  } finally {
    fs.rmSync(stage, {recursive: true, force: true});
  }
}

if (import.meta.main) {
  const { values } = parseArgs({options: {out: {type: 'string', default: 'out/release'}}});
  if (process.platform !== 'darwin') throw Error('macOS is required to sign the native helpers.');
  const report = signMacHelpers(project, path.resolve(values.out), process.env.WV_SIGN_ID,
    process.env.WV_NOTARY_PROFILE);
  console.log(JSON.stringify(report, null, 2));
}
