import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import test from 'node:test';
import { receiptFor, signMacHelpers } from '../scripts/sign-native.mjs';

// The fake runner has no access to credentials, subprocesses or network.
test('release signing cannot start with absent credentials or an ad-hoc identity', () => {
  for (const [identity, profile] of [['', 'profile'], ['-', 'profile'], ['identity', '']]) {
    assert.throws(() => signMacHelpers('', '', identity, profile, () => assert.fail()), /WV_SIGN_ID/);
  }
});

test('stage both signed helpers only on matching, accepted Apple receipts', (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'wv-notary-test-'));
  t.after(() => fs.rmSync(root, {recursive: true, force: true}));
  const version = '0.0.1-test';
  fs.writeFileSync(path.join(root, 'package.json'), JSON.stringify({version}));
  const targets = ['darwin-arm64', 'darwin-x64'];
  for (const target of targets) {
    const pkg = path.join(root, 'packages/capture-' + target);
    fs.mkdirSync(path.join(pkg, 'bin'), {recursive: true});
    fs.writeFileSync(path.join(pkg, 'package.json'),
      JSON.stringify({version, name: '@walkthrough-video/capture-' + target}));
    fs.writeFileSync(path.join(pkg, 'LICENSE'), 'fixture');
    fs.writeFileSync(path.join(pkg, 'bin/wv-capture'), 'original-' + target);
  }
  const out = path.join(root, 'artifacts');
  const staged = path.join(out, 'notarized');
  let rejectSecond = true;
  const fake = (command: string, args: string[]) => {
    const dest = args.at(-1)!;
    if (command === '/usr/bin/codesign' && args[0] === '--force') {
      assert.ok(args.includes('--timestamp'));
      assert.ok(args.includes('runtime'));
      fs.appendFileSync(dest, '-signed');
    }
    if (command === '/usr/bin/ditto') fs.copyFileSync(args.at(-2)!, dest);
    if (command === '/usr/bin/xcrun') {
      assert.ok(args.includes('--wait') && args.includes('--keychain-profile') && args.includes('json'));
      const status = rejectSecond && args[2].endsWith('x64.zip') ? 'Invalid' : 'Accepted';
      return JSON.stringify({status, id: 'aacb3dc0-a728-48dc-b4a9-741d1584c846'});
    }
    return '';
  };
  const prepare = () => signMacHelpers(root, out, 'test-identity', 'test-profile', fake);
  assert.throws(prepare, /did not accept/);
  assert.deepEqual(fs.readdirSync(out), []);
  rejectSecond = false;
  const report = prepare();
  assert.ok(!JSON.stringify(report).includes('test-profile'));
  assert.throws(prepare, /previous release/);
  for (const target of targets) {
    const binary = path.join(staged, target, 'bin/wv-capture');
    assert.equal(receiptFor(staged, target, version).status, 'Accepted');
    assert.throws(() => receiptFor(staged, target, '0.0.2-test'), /stale/);
    fs.appendFileSync(binary, 'corrupt');
    assert.throws(() => receiptFor(staged, target, version), /stale/);
    assert.equal(fs.readFileSync(path.join(root, 'packages/capture-' + target, 'bin/wv-capture'), 'utf8'),
      'original-' + target);
  }
});
