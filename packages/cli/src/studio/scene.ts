// Resolution-independent drawing commands. No markup, code, file or network references.
export type Rect = [number, number, number, number];
export const graphics = [
  'more',
  'ellipsis',
  'share',
  'close',
  'triangle',
  'search',
  'heart',
  'comment',
  'save',
  'landscape',
  'sunset',
  'coast',
  'ridge',
  'cloud',
  'dusk',
  'photo',
  'copy',
  'send',
  'mail',
  'chat',
  'avatar',
] as const;
export type Guide = {
  hint: string;
  motion: 'crossfade' | 'reflow' | 'push' | 'pop' | 'sheet' | 'popup';
  note?: string;
  ending?: string;
  summary?: string;
  intro?: string;
  lead?: string;
};
export type Layer = {
  // Passive vector geometry in a local 24 x 24 viewBox.
  path?: string;
  stroke?: number;
  graphic?: (typeof graphics)[number];
  raster?: { w: number; h: number; rgba: string };
  box: Rect;
  ink: string;
  radius?: number;
  text?: string;
  size?: number;
  weight?: number;
  center?: boolean;
  symbol?: string;
  // Motion between adjacent states. Boxes use top-left coordinates (text uses baseline).
  to?: { dx?: number; dy?: number; ink?: string; alpha?: number };
  alpha?: number;
  phase?: 'before' | 'after';
};
export type Scene = {
  version: 1;
  platform: 'ios' | 'android';
  width: number;
  height: number;
  paper: string;
  accent: string;
  brand: string;
  /** Legacy field, accepted for replay but ignored. */
  brandMark?: boolean;
  guide?: Guide;
  title: string;
  result: string;
  action: Rect;
  feedback?: Rect;
  verifyFeedback?: boolean;
  durationMs: number;
  layers: Layer[];
};

export const unit = (t: number) => Math.max(0, Math.min(1, t));
export const ease = (u: number) => {
  const t = unit(u);
  return t * t * t * (10 + t * (-15 + 6 * t));
};
export const blend = (a: number, b: number, t: number) => a + (b - a) * t;
