export const clamp = (n: number, a: number, b: number) => Math.max(a, Math.min(b, n));
export const round = (a: number) => Math.round(a * 1e5) / 1e5;
export function finite(n: unknown, lo: number, hi: number) {
  const v = Number(n);
  if (!Number.isFinite(v) || v < lo || v > hi) throw Error('Expected ' + lo + '..' + hi + ', got ' + n);
  return v;
}
