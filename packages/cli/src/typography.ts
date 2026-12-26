import type { Locale } from './locale.ts';
type Context = CanvasRenderingContext2D;

// Break a single overlong word only if it cannot fit even on a fresh line.
export function wrapText(ctx: Context, text: string, max: number): string[] {
  const lines: string[] = [];
  for (const part of text.split(/\r?\n/)) {
    let line = '';
    const words = part.match(/\s+|[\p{Script=Latin}\p{M}\d’'-]+|./gu) || [];
    for (const word of words) {
      if (ctx.measureText(line + word).width > max && line.trim()) {
        lines.push(line.trimEnd());
        line = '';
      }
      if (!line && !word.trim()) continue;
      if (ctx.measureText(word).width > max) {
        for (const letter of word) {
          if (line && ctx.measureText(line + letter).width > max) {
            lines.push(line);
            line = '';
          }
          line += letter;
        }
      } else line += word;
    }
    lines.push(line.trimEnd());
  }
  return lines;
}

export function fallbackFonts(lang?: Locale) {
  const jp = '"Hiragino Sans", "Yu Gothic", "Noto Sans CJK JP", "Noto Sans JP"';
  const cn = '"PingFang SC", "Microsoft YaHei", "Noto Sans CJK SC", "Noto Sans SC"';
  return (lang === 'ja' ? jp + ', ' + cn : cn + ', ' + jp) + ', sans-serif';
}

type Layout = { lines: string[]; font: string; px: number };
const cache = new WeakMap<Context, Map<string, Layout>>();

// Wrap before shrinking. A long line may not stretch into a single illegible strip.
export function heading(
  ctx: Context, text: string, x: number, center: number, w: number, h: number,
  max: number, weight: number, font: string, align: CanvasTextAlign = 'center',
) {
  let labels = cache.get(ctx);
  if (!labels) cache.set(ctx, (labels = new Map()));
  const key = JSON.stringify([text, w, h, max, weight, font, ctx.letterSpacing]);
  let result = labels.get(key);
  if (!result) {
    for (let px = max; px >= 1; px--) {
      ctx.font = weight + ' ' + px + 'px ' + font;
      const lines = wrapText(ctx, text, w);
      if (px === 1 || (lines.length * px * 1.14 <= h && lines.every(l => ctx.measureText(l).width <= w))) {
        result = { lines, font: ctx.font, px };
        break;
      }
    }
    if (!result) throw Error('Could not lay out title');
    if (labels.size >= 48) labels.delete(labels.keys().next().value!);
    labels.set(key, result);
  }
  const { lines, px } = result;
  ctx.save();
  ctx.font = result.font;
  ctx.textBaseline = 'middle';
  ctx.textAlign = align;
  lines.forEach((s, i) => ctx.fillText(s, x, center + (i - (lines.length - 1) / 2) * px * 1.14));
  ctx.restore();
  return px;
}

// Layout concerns are local to this render. Keep actual copy out of logs.
const warnings = new WeakMap<object, Set<string>>();
export function typographyIssue(plan: object, issue: string) {
  let list = warnings.get(plan);
  if (!list) warnings.set(plan, (list = new Set()));
  list.add(issue);
}
export function typographyWarnings(plan: object) {
  return [...(warnings.get(plan) ?? [])];
}
