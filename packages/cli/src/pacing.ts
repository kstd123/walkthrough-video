import type { Page, Request } from 'playwright-core';
import { wait, type Step, type Timeline } from './common.ts';

// Only the auto director's reading time can become a still in the edit.
// This never advances a site's clock or changes a checked capture timestamp.
export function autoPacing(page: Page, tl: Pick<Timeline, 'frames' | 'calibration'>, enabled: boolean) {
  const requests = new Set<Request>();
  let lastNetwork = Date.now();
  if (enabled) {
    page.on('request', (request) => {
      lastNetwork = Date.now();
      requests.add(request);
    });
    const finish = (request: Request) => {
      lastNetwork = Date.now();
      requests.delete(request);
    };
    page.on('requestfinished', finish);
    page.on('requestfailed', finish);
  }
  function idle() {
    if (!tl.frames.length || requests.size || Date.now() - lastNetwork < 190) return false;
    const last = tl.frames.at(-1)!;
    const threshold = (Date.now() - tl.calibration.epochMs - 160) / 1000;
    for (let i = tl.frames.length - 1; i >= 0; i--) {
      if (tl.frames[i].file !== last.file) return false;
      if (tl.frames[i].t <= threshold) return true;
    }
    return false;
  }
  return async function pause(step: Step, ms: number, observeMs = 0) {
    if (!enabled || ms < 240) return wait(ms);
    const deadline = Date.now() + ms;
    if (observeMs) await wait(Math.min(ms, observeMs));
    while (Date.now() < deadline - 100) {
      if (idle()) {
        const settled = await page.evaluate(() =>
          document.readyState === 'complete' && document.fonts.status === 'loaded' &&
          !(navigator as Navigator & { virtualKeyboard?: { boundingRect?: DOMRectReadOnly } })
            .virtualKeyboard?.boundingRect?.height &&
          !document.querySelector('iframe,canvas,video,audio,[aria-busy="true"],[role="progressbar"]') &&
          !document.getAnimations().some(a => a.playState === 'running' || a.pending),
        ).catch(() => false);
        if (settled && idle()) {
          const left = Math.max(0, deadline - Date.now());
          step.readHoldMs = (step.readHoldMs || 0) + left;
          return;
        }
      }
      await wait(70);
    }
    await wait(Math.max(0, deadline - Date.now()));
  };
}
