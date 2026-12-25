// A local test APK for a disposable emulator, built with the installed Android SDK.
// No network, Gradle cache, user's signing key, or target project is involved.
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { randomBytes } from 'node:crypto';

const sdk = process.env.ANDROID_HOME || process.env.ANDROID_SDK_ROOT;
if (!sdk) throw Error('Set ANDROID_HOME to an SDK containing Platform 35 and Build Tools 35.0.0.');
if (process.platform === 'win32') throw Error('Build this sample on macOS or Linux.');
const tools = path.join(sdk, 'build-tools', '35.0.0');
const android = path.join(sdk, 'platforms', 'android-35', 'android.jar');
const src = import.meta.dirname;
const dest = path.resolve(process.argv[2] || 'out/Lumo.apk');
if (!dest.endsWith('.apk') || fs.existsSync(dest)) throw Error('Choose an unused .apk output path.');
fs.mkdirSync(path.dirname(dest), { recursive: true });
const work = fs.mkdtempSync(path.join(os.tmpdir(), 'wv-demo-apk-'));
const run = (tool, ...args) => execFileSync(tool, args, { cwd: work, stdio: ['ignore', 2, 2] });
try {
  fs.mkdirSync(path.join(work, 'classes'));
  run(
    path.join(tools, 'aapt2'),
    'link',
    '-I',
    android,
    '--manifest',
    path.join(src, 'AndroidManifest.xml'),
    '-o',
    'app.apk',
  );
  run(
    'javac',
    '-source',
    '8',
    '-target',
    '8',
    '-bootclasspath',
    android + path.delimiter + path.join(tools, 'core-lambda-stubs.jar'),
    '-d',
    'classes',
    path.join(src, 'LumoActivity.java'),
  );
  run('jar', 'cf', 'lumo.jar', '-C', 'classes', '.');
  run(path.join(tools, 'd8'), '--lib', android, '--min-api', '26', 'lumo.jar');
  run('jar', 'uf', 'app.apk', 'classes.dex');
  run(path.join(tools, 'zipalign'), '-f', '4', 'app.apk', 'aligned.apk');
  const password = randomBytes(16).toString('hex');
  run(
    'keytool',
    '-genkeypair',
    '-keystore',
    'test.p12',
    '-storepass',
    password,
    '-alias',
    'demo',
    '-keyalg',
    'RSA',
    '-validity',
    '14',
    '-dname',
    'CN=Local Lumo Fixture',
  );
  run(
    path.join(tools, 'apksigner'),
    'sign',
    '--ks',
    'test.p12',
    '--ks-pass',
    'pass:' + password,
    '--out',
    'signed.apk',
    'aligned.apk',
  );
  run(path.join(tools, 'apksigner'), 'verify', 'signed.apk');
  fs.copyFileSync(path.join(work, 'signed.apk'), dest, fs.constants.COPYFILE_EXCL);
  console.log(dest);
} finally {
  fs.rmSync(work, { recursive: true, force: true });
}
