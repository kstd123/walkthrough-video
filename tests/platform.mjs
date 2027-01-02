// Codec support flags are hints. Encode an actual frame counter, then read it back.
import { chromium } from 'playwright-core';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {execFileSync} from 'node:child_process';
const browser = await chromium.launch(
  process.env.WV_BROWSER_PATH
    ? { executablePath: process.env.WV_BROWSER_PATH }
    : { channel: process.env.WV_CHANNEL || 'chrome' },
);
try {
  const page = await browser.newPage();
  await page.route('http://127.0.0.1/**', (r) =>
    r.fulfill({ contentType: 'text/html', body: '<!doctype html><title>Offline codec test</title>' }),
  );
  await page.goto('http://127.0.0.1/');
  const result = await page.evaluate(async () => {
    const width = 1920,
      height = 1080,
      framerate = 60;
    const profiles = ['avc1.640032', 'vp09.00.41.08', 'av01.0.09M.08', 'hvc1.1.6.L123.B0'];
    const support = {};
    const base = { width, height, framerate, bitrate: 12_000_000, latencyMode: 'quality' };
    for (const codec of profiles) {
      support[codec] = {};
      for (const hardwareAcceleration of ['prefer-hardware', 'prefer-software', 'no-preference']) {
        support[codec][hardwareAcceleration] = await VideoEncoder.isConfigSupported({
          ...base,
          codec,
          hardwareAcceleration,
        }).then(
          (r) => !!r.supported,
          () => false,
        );
      }
    }
    for (const codec of ['mp4a.40.2', 'opus']) {
      support[codec] = await AudioEncoder.isConfigSupported({
        codec,
        numberOfChannels: 1,
        sampleRate: 48000,
        bitrate: 192000,
      }).then(
        (r) => !!r.supported,
        () => false,
      );
    }
    const input = document.createElement('canvas');
    input.width = width;
    input.height = height;
    const ctx = input.getContext('2d', { alpha: false });
    const target = new OffscreenCanvas(8, 1).getContext('2d', { willReadFrequently: true });
    const failures = [];
    for (const codec of profiles.slice(0, 3)) {
      if (!support[codec]['no-preference']) continue;
      const errors = [],
        order = [];
      const decoder = new VideoDecoder({
        output(frame) {
          try {
            target.drawImage(frame, 0, 0, 1024, 128, 0, 0, 8, 1);
            const px = target.getImageData(0, 0, 8, 1).data;
            let id = 0;
            for (let i = 0; i < 8; i++) id |= Number(px[i * 4] > 127) << i;
            if (id !== order.length || frame.timestamp !== Math.round((id * 1e6) / framerate))
              errors.push('bad frame ' + id + ' at ' + order.length);
            order.push(id);
          } finally {
            frame.close();
          }
        },
        error: (e) => errors.push(e.message),
      });
      const encoder = new VideoEncoder({
        output(chunk, metadata) {
          if (metadata?.decoderConfig) decoder.configure(metadata.decoderConfig);
          if (decoder.state === 'configured') decoder.decode(chunk);
        },
        error: (e) => errors.push(e.message),
      });
      try {
        encoder.configure({ ...base, codec });
        for (let n = 0; n < 72; n++) {
          ctx.fillStyle = '#183152';
          ctx.fillRect(0, 0, width, height);
          for (let j = 0; j < 8; j++) {
            ctx.fillStyle = n & (1 << j) ? '#fff' : '#000';
            ctx.fillRect(j * 128, 0, 128, 128);
          }
          const frame = new VideoFrame(input, { timestamp: Math.round((n * 1e6) / framerate) });
          try {
            encoder.encode(frame, { keyFrame: n % 30 === 0 });
          } finally {
            frame.close();
          }
          if (encoder.encodeQueueSize > 8)
            await new Promise((ok) => encoder.addEventListener('dequeue', ok, { once: true }));
        }
        await encoder.flush();
        await decoder.flush();
        if (order.length === 72 && !errors.length)
          return { support, codec, decoded: order.length, wrongFrames: 0, failures };
        errors.push('decoded ' + order.length);
      } catch (e) {
        errors.push(e.message);
      } finally {
        if (encoder.state !== 'closed') encoder.close();
        if (decoder.state !== 'closed') decoder.close();
      }
      failures.push({ codec, errors: errors.slice(0, 5) });
    }
    return { support, failures, decoded: 0 };
  });
  const report = { os: process.platform, arch: process.arch, browser: browser.version(), ...result };
  console.log(JSON.stringify(report, null, 2));
  if (process.env.GITHUB_STEP_SUMMARY)
    fs.appendFileSync(
      process.env.GITHUB_STEP_SUMMARY,
      '### WebCodecs 1080p60\n\n    ' + JSON.stringify(report) + '\n',
    );
  assert.equal(report.decoded, 72);
  assert.equal(report.wrongFrames, 0);
} finally {
  await browser.close();
}

// Exercise the private display at full resolution before slower media jobs.
if (process.platform==='linux' && process.env.GITHUB_ACTIONS)
  execFileSync(process.execPath,['tests/director-camera-browser.ts'],{
    stdio:'inherit',env:{...process.env,WV_OFFLINE:'1'}
  });
if(process.env.GITHUB_ACTIONS && process.platform==='darwin' && process.arch==='arm64')
  await import('./display-mac-probe.mjs');
