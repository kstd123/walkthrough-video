import {
  AudioSample,
  AudioSampleSource,
  CanvasSource,
  Mp4OutputFormat,
  Output,
  Quality,
  StreamTarget,
  WebMOutputFormat,
  canDecodeAudio,
  canDecodeVideo,
  canEncodeAudio,
  canEncodeVideo,
  type StreamTargetChunk,
} from 'mediabunny';
import { typographyWarnings } from './typography.ts';
import { sourceMeter } from './visual.ts';
import { drawFrame } from './canvas-film.ts';
import { pts, rate, readMix, selectDelivery, type Codec, type Delivery } from './codec-policy.ts';
import type { Plan } from './plan.ts';

type IO = {
  image(file: string): Promise<ImageBitmap>;
  logo(): Promise<ImageBitmap>;
  wav(): Promise<ArrayBuffer>;
  write(data: Uint8Array, position: number): Promise<void>;
  progress(ratio: number): void;
};

const channel = { sampleRate: 48000, numberOfChannels: 1 };
const audioQuality = new Quality({ bitrate: 192000 });
const id = { h264: 'avc', hevc: 'hevc', vp9: 'vp9', av1: 'av1' } as const;

function profile(codec: Codec, width: number, height: number) {
  if (codec === 'h264') return width * height > 1920 * 1080 ? 'avc1.640034' : 'avc1.640032';
  return undefined;
}

async function capabilities(width: number, height: number, fps: number, hardware = 'auto', bitrate?: string) {
  const quality = new Quality({ bitrate: rate(bitrate, width * height) });
  async function video(codec: Codec) {
    const fullCodecString = profile(codec, width, height);
    const decode = await canDecodeVideo(id[codec], {
      codec: fullCodecString,
      codedWidth: width,
      codedHeight: height,
    });
    if (!decode) return null;
    const hints: HardwareAcceleration[] =
      hardware === 'off'
        ? ['prefer-software']
        : hardware === 'required'
        ? ['prefer-hardware']
        : ['prefer-hardware', 'prefer-software', 'no-preference'];
    for (const hardwareAcceleration of hints) {
      if (
        await canEncodeVideo(id[codec], {
          width,
          height,
          frameRate: fps,
          quality,
          fullCodecString,
          hardwareAcceleration,
          latencyMode: 'quality',
        })
      )
        return hardwareAcceleration;
    }
    return null;
  }
  const audio = async (codec: 'aac' | 'opus') =>
    (await canEncodeAudio(codec, { ...channel, quality: audioQuality })) &&
    (await canDecodeAudio(codec, channel));
  const checked = (codec: Codec) => video(codec).catch(() => null);
  const [h264, hevc, vp9, av1, aac, opus] = await Promise.all([
    checked('h264'),
    checked('hevc'),
    checked('vp9'),
    checked('av1'),
    audio('aac').catch(() => false),
    audio('opus').catch(() => false),
  ]);
  return { h264: !!h264, hevc: !!hevc, vp9: !!vp9, av1: !!av1, aac, opus, hints: { h264, hevc, vp9, av1 } };
}

export async function probe(
  width: number,
  height: number,
  fps: number,
  withAudio: boolean,
  hardware?: string,
  bitrate?: string,
) {
  const caps = await capabilities(width, height, fps, hardware, bitrate);
  return {
    width,
    height,
    fps,
    withAudio,
    ...caps,
    mp4: caps.h264 && (!withAudio || caps.aac),
    webm: (caps.vp9 || caps.av1) && (!withAudio || caps.opus),
  };
}

export async function encode(plan: Plan, opts: Delivery, io: IO) {
  const { width, height, fps, frames } = plan;
  const changes = sourceMeter(plan);
  if (!frames.length) throw Error('Cannot export an empty plan');
  const caps = await capabilities(width, height, fps, opts.hardware, opts.bitrate);
  const selected = selectDelivery(opts, caps);
  const { codec, format, audioCodec } = selected;
  const hardwareAcceleration = caps.hints[codec]!;
  const bitrate = rate(opts.bitrate, width * height);
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d', { alpha: false, colorSpace: 'srgb' });
  if (!ctx) throw Error('2D canvas unavailable');
  const pcm = audioCodec && readMix(await io.wav(), Math.round((frames.length * 48000) / fps));
  const output = new Output({
    target: new StreamTarget(
      new WritableStream<StreamTargetChunk>({
        write: ({ data, position }) => io.write(data, position),
      }),
      { chunked: true, chunkSize: 512 * 1024 },
    ),
    format: format === 'mp4' ? new Mp4OutputFormat({ fastStart: 'reserve' }) : new WebMOutputFormat(),
  });
  // CanvasSource feeds WebCodecs in quality mode, closes each VideoFrame and awaits both
  // encoder (dequeue at four samples) and muxer backpressure. Do not call add() concurrently.
  const video = new CanvasSource(canvas, {
    codec: id[codec],
    fullCodecString: profile(codec, width, height),
    quality: new Quality({ bitrate }),
    latencyMode: 'quality',
    hardwareAcceleration,
    keyFrameInterval: 2,
  });
  output.addVideoTrack(video, { frameRate: fps, maximumPacketCount: frames.length });
  const audio = audioCodec && new AudioSampleSource({ codec: audioCodec, quality: audioQuality });
  if (audio) output.addAudioTrack(audio, { maximumPacketCount: Math.ceil((frames.length * 140) / fps) + 8 });

  // Cache decoded images only. A repeated still or hold must never initiate another read.
  const cache = new Map<string, ImageBitmap>();
  const limit = Math.min(8, Math.max(2, Math.floor((96 * 1024 * 1024) / (plan.vw * plan.vh * 16))));
  let pending: Promise<ImageBitmap> | undefined,
    pendingFile = '',
    logo: ImageBitmap | undefined;
  let encodedAudio = 0;
  try {
    if (opts.logo) logo = await io.logo();
    await output.start();
    for (let n = 0; n < frames.length; n++) {
      const file = frames[n].file;
      let image: ImageBitmap | undefined;
      if (file) {
        image = cache.get(file) ?? (await (pendingFile === file && pending ? pending : io.image(file)));
        if (pendingFile === file) {
          pending = undefined;
          pendingFile = '';
        }
        cache.delete(file);
        cache.set(file, image);
        while (cache.size > limit) {
          const first = cache.keys().next().value!;
          cache.get(first)!.close();
          cache.delete(first);
        }
      }
      const next = frames[n + 1]?.file;
      if (next && !cache.has(next) && !pending) {
        pendingFile = next;
        pending = io.image(next);
        void pending.catch(() => {}); // awaited on the next iteration, even if it rejects early
      }
      if (image) changes.frame(image, n);
      drawFrame(ctx, plan, { image, logo }, n);
      const start = pts(n, fps);
      await video.add(start, pts(n + 1, fps) - start);
      // Interleave the PCM and video, avoiding muxer queues that grow with the movie duration.
      if (audio && pcm) {
        const until = n === frames.length - 1 ? pcm.length : Math.round(((n + 1) * 48000) / fps);
        if (until > encodedAudio) {
          const sample = new AudioSample({
            data: pcm.subarray(encodedAudio, until),
            format: 's16',
            ...channel,
            timestamp: encodedAudio / 48000,
          });
          try {
            await audio.add(sample);
          } finally {
            sample.close();
          }
          encodedAudio = until;
        }
      }
      if ((n + 1) % 12 === 0 || n === frames.length - 1) io.progress((n + 1) / frames.length);
    }
    await output.finalize();
    return { ...selected, hardwareAcceleration, bitrate, frames: frames.length, audioSamples: encodedAudio,
      sourceChanges: changes.result(), typography: typographyWarnings(plan) };
  } catch (e) {
    await output.cancel().catch(() => {});
    throw e;
  } finally {
    for (const image of cache.values()) image.close();
    if (pending)
      await pending.then(
        (bitmap) => bitmap.close(),
        () => {},
      );
    logo?.close();
    canvas.width = canvas.height = 0;
  }
}
