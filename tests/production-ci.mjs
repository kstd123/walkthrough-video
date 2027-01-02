// Run through the repository's existing test:guards job. No uploads, accounts,
// hardware devices or public URLs are required for this integration suite.
import {execFileSync} from 'node:child_process';
const run = (...args) => execFileSync(process.execPath,args,{
  stdio:'inherit',env:{...process.env,WV_TEST_GESTURES:'1',WV_OFFLINE:'1'}
});
run('scripts/pages/build.mjs','--check');
if (process.platform==='linux') run('tests/action-preview.ts');
if (process.platform==='linux' || (process.platform==='darwin' && process.arch==='arm64')) {
  run('--test','tests/gestures.test.ts','tests/mobile-observe.test.ts');
  run('tests/director-browser.ts');
  // Spatial capture waits for each real frame. It is never a live fps measurement.
  run('tests/director-camera-browser.ts','--spatial');
  run('tests/director-camera-browser.ts','--probe-realtime');
  run('tests/multicam-browser.ts');
}
