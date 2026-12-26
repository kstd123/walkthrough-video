import { paintScreen } from './screen.ts';
import type { Scene } from './scene.ts';
import type { Plan } from '../plan.ts';

function changedAt(a: Uint8ClampedArray, b: Uint8ClampedArray, i: number, min: number) {
  return (
    Math.abs(a[i] - b[i]) >= min ||
    Math.abs(a[i + 1] - b[i + 1]) >= min ||
    Math.abs(a[i + 2] - b[i + 2]) >= min
  );
}
// The full source page is compared separately without titles, tap effects
// or video compression. A decoded pixel can count only where this clean
// page actually changed. A one-point halo tolerates raster subpixel shifts.
function changedPage(scene: Scene) {
  const full = document.createElement('canvas');
  full.width = Math.ceil(scene.width);
  full.height = Math.ceil(scene.height);
  const c = full.getContext('2d', { willReadFrequently: true })!;
  const page = (time: number) => {
    paintScreen(c, scene, time);
    return c.getImageData(0, 0, full.width, full.height).data;
  };
  const a = page(-1),
    b = page(2);
  const mask = new Uint8Array(full.width * full.height);
  for (let i = 0; i < mask.length; i++) {
    if (!changedAt(a, b, i * 4, 18)) continue;
    const x = i % full.width;
    for (let j = i - full.width; j <= i + full.width; j += full.width) {
      if (j < 0 || j >= mask.length) continue;
      if (x) mask[j - 1] = 1;
      mask[j] = 1;
      if (x < full.width - 1) mask[j + 1] = 1;
    }
  }
  return { mask, width: full.width };
}

// Inspect the exported screen area at the same camera pose before & after the tap.
// Neither the title nor the pulse is evidence of a product state change.
export function studioMeter(plan: Plan) {
  if (!plan.studio) return;
  const { shots } = plan.studio;
  const sample = document.createElement('canvas');
  const c = sample.getContext('2d', { willReadFrequently: true })!;
  const changes: {
    step: number;
    before: number;
    after: number;
    changed: number;
    sampled: number;
    feedbackPixels?: number;
  }[] = [];
  let pixels: Uint8ClampedArray | undefined;
  const window = shots.map(({ hit, scene }) => ({
    before: hit - Math.round((scene.guide ? 0.4 : 0.24) * plan.fps),
    after: hit + Math.ceil((scene.durationMs / 1000 + 0.58) * plan.fps),
  }));
  const needsFrame = (n: number) => {
    const { before, after } = window[plan.frames[n].step];
    return n === before || n === after;
  };
  return {
    needsFrame,
    frame(canvas: HTMLCanvasElement, n: number) {
      if (!needsFrame(n)) return;
      const { step, camera } = plan.frames[n];
      const { home, scene } = shots[step];
      const { before, after } = window[step];
      const u = Math.min(plan.width, plan.height) / 540;
      const scale = (home * camera.z) / scene.width;
      const top = Math.max(50, ((scene.guide ? 218 : 0) - camera.y) / scale);
      const bottom = Math.min(scene.height - 17, (plan.height / u - camera.y) / scale);
      const x = camera.x,
        y = camera.y + top * scale;
      const w = scene.width * scale,
        h = (bottom - top) * scale;
      sample.width = Math.round(scene.width);
      sample.height = Math.round(bottom - top);
      c.drawImage(canvas, x * u, y * u, w * u, h * u, 0, 0, sample.width, sample.height);
      const image = c.getImageData(0, 0, sample.width, sample.height).data;
      if (n === before) {
        pixels = image;
        return;
      }
      if (!pixels || pixels.length !== image.length) throw Error('Unstable Studio inspection window');
      const page = scene.guide ? changedPage(scene) : undefined;
      const [left, up, width, height] = scene.action;
      let changed = 0,
        feedbackPixels = 0,
        sampled = 0;
      for (let i = 0; i < pixels.length; i += 4) {
        const dx = ((i / 4) % sample.width) - (left + (scene.feedback ? 0.5 : 0.76) * width);
        const dy = Math.floor(i / 4 / sample.width) + top - (up + (scene.feedback ? 0.5 : 0.93) * height);
        if (!page && dx * dx + dy * dy < 20 * 20) continue;
        sampled++;
        if (!changedAt(pixels, image, i, 36)) continue;
        if (page) {
          const x = (i / 4) % sample.width;
          const y = Math.floor(i / 4 / sample.width) + Math.round(top);
          if (!page.mask[x + y * page.width]) continue;
          if (scene.verifyFeedback && scene.feedback) {
            const [fx, fy, fw, fh] = scene.feedback;
            if (x >= fx && y >= fy && x < fx + fw && y < fy + fh) feedbackPixels++;
          }
        }
        changed++;
      }
      if (changed < 32)
        throw Error('No visible result in Studio shot ' + (step + 1) + '. Check the action and framing.');
      if (scene.verifyFeedback && feedbackPixels < 8)
        throw Error('No verified pixel change at the selected result in Studio shot ' + (step + 1));
      changes.push({
        step,
        before,
        after,
        changed,
        sampled,
        ...(scene.verifyFeedback ? { feedbackPixels } : {}),
      });
      pixels = undefined;
    },
    result() {
      if (changes.length !== shots.length) throw Error('Incomplete Studio validation');
      return changes;
    },
  };
}
