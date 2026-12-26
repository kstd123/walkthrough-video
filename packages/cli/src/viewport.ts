import type { Box } from './common.ts';
import type { Camera, Plan } from './plan.ts';
import { clamp } from './math.ts';

// One transform shared by the interactive preview and final movie. Keep a
// small border on all sides and a fixed subtitle band below the display.
export function phoneWindow(p: Plan, camera: Camera): Box {
  const { win, vw, vh, width, height } = p;
  const u = Math.min(width, height) / 1080;
  const w = win.w * camera.z,
    h = win.h * camera.z;
  const x = clamp(win.x + win.w / 2 - (w * camera.x) / vw, 12 * u, width - w - 12 * u);
  const y = clamp(win.y + win.h / 2 - (h * camera.y) / vh, 12 * u, win.y + win.h + 30 * u - h);
  return { x, y, w, h };
}
