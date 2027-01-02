// Runs only in the loopback rendering context. No source frame is sent back
// until every per-recording opaque mask has been applied.
import { Input, MP4, QTFF, UrlSource, VideoSampleSink } from 'mediabunny';
import type { Box, Sample } from '../common.ts';
export type MobileDecode = {
  initial?: boolean;
  offset: number;
  duration: number;
  width: number;
  height: number;
  fps: number;
  masks: Box[];
  checks: { action: number; end: number; area: Box; passive?: boolean }[];
};

// A receiver might be armed many seconds before the initiating action. An
// early spinner inside the row is not the onset of the eventual card. Check
// when the pixels that distinguish the confirmed final row actually appeared.
type Candidate = { t: number; pixels: Uint8ClampedArray };
export function confirmedOnset(before: Uint8ClampedArray, final: Uint8ClampedArray, samples: Candidate[]) {
  const delta = (a: Uint8ClampedArray, b: Uint8ClampedArray, i: number) =>
    Math.max(Math.abs(a[i] - b[i]), Math.abs(a[i+1] - b[i+1]), Math.abs(a[i+2] - b[i+2]));
  const changed: number[] = [];
  for (let i = 0; i < before.length; i += 4) if (delta(before, final, i) >= 24) changed.push(i);
  if (changed.length < 8) return;
  let onset: number | undefined;
  for (let i = samples.length - 1; i >= 0; i--) {
    const { pixels, t } = samples[i];
    let matches = 0;
    for (const p of changed) if (delta(pixels, final, p) < delta(before, final, p) * 0.65) matches++;
    if (matches < Math.max(8, changed.length * 0.3)) break;
    onset = t;
  }
  return onset;
}

export async function decodeMobile(options: MobileDecode) {
  const input = new Input({
    source: new UrlSource(new URL('movie', location.href), {
      getRetryDelay: () => null,
      requestInit: { credentials: 'omit', redirect: 'error', cache: 'no-store' },
      maxCacheSize: 16 * 1024 * 1024,
    }),
    formats: [MP4, QTFF],
  });
  try {
    const video = await input.getPrimaryVideoTrack();
    if (!video || !(await video.canDecode())) throw Error('No WebCodecs decoder for this device recording');
    const width = await video.getDisplayWidth(),
      height = await video.getDisplayHeight();
    const { offset, duration, checks } = options;
    if (
      width < 150 ||
      height < 150 ||
      width * height > 16000000 ||
      Math.abs(width / height / (options.width / options.height) - 1) > 0.018
    )
      throw Error('Device and recording dimensions differ. Disable rotation and check display scaling.');
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d', { alpha: false })!;
    const region = document.createElement('canvas');
    region.width = 96;
    region.height = 64;
    const small = region.getContext('2d', { alpha: false, willReadFrequently: true })!;
    // A bilinear kernel can pull changing pixels from outside a small
    // masked UI rectangle. Sample only the pixels inside the result box.
    small.imageSmoothingEnabled = false;
    const fingerprint = (area: Box) => {
      small.drawImage(
        canvas,
        area.x * width,
        area.y * height,
        area.w * width,
        area.h * height,
        0,
        0,
        96,
        64,
      );
      return small.getImageData(0, 0, 96, 64).data;
    };
    const delta = (before: Uint8ClampedArray, after: Uint8ClampedArray) => {
      let count = 0;
      for (let i = 0; i < before.length; i += 4) {
        if (
          Math.max(
            Math.abs(before[i] - after[i]),
            Math.abs(before[i + 1] - after[i + 1]),
            Math.abs(before[i + 2] - after[i + 2]),
          ) >= 24
        )
          count++;
      }
      return count;
    };
    const evidence = checks.map(() => ({
      samples: [] as Candidate[],
      before: null as null | Uint8ClampedArray,
      after: null as null | Uint8ClampedArray,
      onset: undefined as number | undefined,
    }));
    const frames: Sample[] = [];
    let first: number | undefined,
      previous = -Infinity,
      decoded = 0,
      total = 0,
      bytes = 0,
      lastBucket = -1;
    let prevHash = '',
      file = '';
    async function retain(t: number) {
      ctx.fillStyle = '#252b36';
      for (const b of options.masks) {
        const x = Math.floor(b.x * width),
          y = Math.floor(b.y * height);
        ctx.fillRect(x, y, Math.ceil((b.x + b.w) * width) - x, Math.ceil((b.y + b.h) * height) - y);
      }
      // A newly located accessibility element also needs changed pixels in
      // the final recording. Compare matched regions, ignoring global motion.
      for (let n = 0; n < checks.length; n++) {
        const check = checks[n];
        if (
          t < check.action &&
          (!evidence[n].before || t < check.action - 0.18) &&
          t >= (checks[n - 1]?.action ?? 0)
        )
          evidence[n].before = fingerprint(check.area);
        if (t >= check.action && t < (checks[n + 1] ? checks[n + 1].action - 0.12 : duration + 1)) {
          const current = evidence[n];
          current.after = fingerprint(check.area);
          if (check.passive) current.samples.push({ t, pixels: current.after });
          if (current.before && current.onset === undefined && delta(current.before, current.after) >= 8)
            current.onset = t;
        }
      }
      const blob = await new Promise<Blob | null>((r) => canvas.toBlob(r, 'image/png'));
      if (!blob) throw Error('Failed to extract mobile frame');
      const data = await blob.arrayBuffer();
      const hash = Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', data))).join(',');
      if (hash !== prevHash) {
        const key = String(frames.length).padStart(6, '0') + '.png';
        bytes += blob.size;
        if (bytes > 2 * 1024 ** 3) throw Error('Mobile frames exceed 2 GiB. Record a shorter scene.');
        const result = await fetch(key, { method: 'POST', body: data });
        if (!result.ok) throw Error('Could not write a mobile frame');
        file = key;
        prevHash = hash;
      }
      frames.push({ t, idx: frames.length, file });
    }
    for await (const sample of new VideoSampleSink(video).samples()) {
      try {
        if (sample.displayWidth !== width || sample.displayHeight !== height)
          throw Error('Display changed during capture');
        if (!Number.isFinite(sample.timestamp) || sample.timestamp < previous || ++decoded > 24000)
          throw Error('Non-monotonic timestamps or unbounded recording');
        previous = sample.timestamp;
        first ??= sample.timestamp;
        const t = sample.timestamp - first - offset;
        if (t < 0) continue;
        if (t > duration) break;
        // Some VFR streams emit no samples until the first input. Never
        // extend desktop or system frames from before the app was verified.
        if (!total && t > 0.09 && options.initial) {
          const res = await fetch('initial', { credentials: 'omit', redirect: 'error' });
          if (!res.ok) throw Error('Missing initial app frame');
          const still = await createImageBitmap(await res.blob());
          try {
            if (Math.abs(still.width / width - 1) > 0.002 || Math.abs(still.height / height - 1) > 0.002)
              throw Error('Initial app frame dimensions changed');
            ctx.drawImage(still, 0, 0, width, height);
            await retain(0);
          } finally {
            still.close();
          }
        }
        total++;
        const bucket = Math.floor(t * options.fps + 0.00001);
        if (bucket === lastBucket) continue;
        lastBucket = bucket;
        sample.draw(ctx, 0, 0, width, height);
        await retain(t);
      } finally {
        sample.close();
      }
    }
    if (frames.length < 2 || frames[0].t > checks[0].action)
      throw Error('Missing pre-action source frames');
    const changed = evidence.map(({ before, after }, n) => {
      if (!before || !after) throw Error('Video does not cover mobile step ' + (n + 1));
      const count = delta(before, after);
      if (count < 8)
        throw Error(
          'No visible result in recorded region at step ' + (n + 1) + '. Check the masks and device.',
        );
      if (checks[n].passive)
        evidence[n].onset = confirmedOnset(before, after, evidence[n].samples);
      return count;
    });
    return {
      frames,
      width,
      height,
      sourceSamples: total,
      bytes,
      changed,
      onsets: evidence.map((e) => e.onset),
      codec: await video.getCodec(),
    };
  } finally {
    input.dispose();
  }
}
