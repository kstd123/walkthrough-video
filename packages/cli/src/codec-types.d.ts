declare module 'gifenc' {
  export function quantize(
    data: Uint8ClampedArray,
    colors: number,
    options?: { format: 'rgb444' | 'rgb565' },
  ): number[][];
  export function applyPalette(
    data: Uint8ClampedArray,
    palette: number[][],
    format?: 'rgb444' | 'rgb565',
  ): Uint8Array;
  export function GIFEncoder(): {
    writeFrame(
      index: Uint8Array,
      width: number,
      height: number,
      options: { palette: number[][]; delay: number; repeat: number },
    ): void;
    finish(): void;
    bytesView(): Uint8Array;
  };
}
