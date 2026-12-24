export type Codec = 'h264' | 'hevc' | 'vp9' | 'av1';
export type Format = 'mp4' | 'webm';
export type Delivery = {
  codec?: string;
  hardware?: string;
  bitrate?: string;
  audio: boolean;
  logo: boolean;
  format?: string;
};

export type Support = Record<Codec | 'aac' | 'opus', boolean>;

export function rate(value: string | undefined, pixels: number) {
  if (value === undefined) return pixels > 1920 * 1080 ? 65_000_000 : 24_000_000;
  const match = /^(\d+(?:\.\d+)?)([mk]?)$/i.exec(String(value));
  const bits = match && Math.round(Number(match[1]) * ({ m: 1e6, k: 1e3 }[match[2].toLowerCase()] ?? 1));
  if (!bits || bits > 0xffffffff) throw Error('Invalid video bitrate. Try 24M or 8000k.');
  return bits;
}

export function selectDelivery(opts: Delivery, available: Support) {
  let codec = opts.codec?.toLowerCase() || 'auto';
  if (codec === 'avc') codec = 'h264';
  if (codec === 'h265') codec = 'hevc';
  const format = opts.format?.toLowerCase() || 'auto';
  if (!['auto', 'mp4', 'webm'].includes(format)) throw Error('Expected mp4, webm or auto');
  if (!['auto', 'h264', 'hevc', 'vp9', 'av1'].includes(codec)) throw Error('Unknown video codec: ' + codec);
  if (opts.hardware && !['required', 'off', 'auto'].includes(opts.hardware))
    throw Error('Invalid hardware option');

  // Do not silently discard the audio track or relabel a WebM as MP4.
  const options: [Codec, Format, 'aac' | 'opus'][] = [
    ['h264', 'mp4', 'aac'],
    ['vp9', 'webm', 'opus'],
    ['av1', 'webm', 'opus'],
  ];
  if (codec === 'hevc') options.push(['hevc', 'mp4', 'aac']);
  if (codec === 'av1' && format === 'mp4') options.push(['av1', 'mp4', 'aac']);
  for (const [video, container, audio] of options) {
    if (format !== 'auto' && container !== format) continue;
    if (codec !== 'auto' && video !== codec) continue;
    if (!available[video] || (opts.audio && !available[audio])) continue;
    return { codec: video, format: container, audioCodec: opts.audio ? audio : undefined };
  }
  throw Error(
    'No supported WebCodecs combination for ' +
      format +
      '/' +
      codec +
      (opts.audio ? ' with audio.' : '.') +
      ' Check browser codecs and --hardware, or try --codec vp9 --format webm.',
  );
}

/** Independently round presentation boundaries to avoid drift at 30 and 60 fps. */
export const pts = (n: number, fps: number) => Math.round((n * 1e6) / fps) / 1e6;

/** Only the sealed mono, little-endian 48 kHz PCM mix produced in audio.ts is accepted. */
export function readMix(data: ArrayBuffer, count: number) {
  const view = new DataView(data);
  if (
    data.byteLength < 44 ||
    view.getUint32(0) !== 0x52494646 ||
    view.getUint32(8) !== 0x57415645 ||
    view.getUint32(12) !== 0x666d7420 ||
    view.getUint32(16, true) !== 16 ||
    view.getUint16(20, true) !== 1 ||
    view.getUint16(22, true) !== 1 ||
    view.getUint32(24, true) !== 48000 ||
    view.getUint16(34, true) !== 16 ||
    view.getUint32(36) !== 0x64617461 ||
    view.getUint32(40, true) !== data.byteLength - 44 ||
    data.byteLength % 2 ||
    Math.abs((data.byteLength - 44) / 2 - count) > 1
  ) {
    throw Error('Expected a 48 kHz mono 16-bit PCM mix matching the plan duration.');
  }
  return new Int16Array(data, 44);
}

const units: Record<string, number> = {
  B: 1,
  KB: 1e3,
  MB: 1e6,
  GB: 1e9,
  K: 1024,
  M: 1024 ** 2,
  KIB: 1024,
  MIB: 1024 ** 2,
};

export function sizeBudget(value?: string, cap = 32 * 1024 * 1024) {
  if (value === undefined) return cap;
  const match = /^(\d+(?:\.\d+)?)\s*([a-z]*)$/i.exec(String(value).trim());
  const bytes = match && Math.floor(Number(match[1]) * units[match[2]?.toUpperCase() || 'B']);
  if (!bytes || !Number.isSafeInteger(bytes)) throw Error('Invalid --max-size. Try 5MB or 800KB.');
  return Math.min(cap, bytes);
}
