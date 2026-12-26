import {
  AudioSampleSink,
  Input,
  MP4,
  UrlSource,
  VideoSampleSink,
  WEBM,
  type InputAudioTrack,
} from 'mediabunny';

type Expected = {
  width: number;
  height: number;
  fps: number;
  frames: number;
  audio?: boolean;
};

async function checkAudio(track: InputAudioTrack, target: number) {
  const codec = await track.getCodec();
  const rate = await track.getSampleRate();
  if (rate !== 48000 || (await track.getNumberOfChannels()) !== 1 || !(await track.canDecode()))
    throw Error('Audio track must decode as 48 kHz mono');
  let samples = 0,
    peak = 0,
    end = 0,
    first = 0;
  for await (const sample of new AudioSampleSink(track).samples()) {
    try {
      if (sample.sampleRate !== rate || sample.numberOfChannels !== 1)
        throw Error('Unexpected change of audio layout');
      if (!samples) first = sample.timestamp;
      else if (Math.abs(sample.timestamp - end) > 0.0011) throw Error('Discontinuity in audio timestamps');
      const data = new Float32Array(sample.numberOfFrames);
      sample.copyTo(data, { format: 'f32-planar', planeIndex: 0 });
      for (const x of data) peak = Math.max(peak, Math.abs(x));
      end = sample.timestamp + sample.duration;
      samples += sample.numberOfFrames;
    } finally {
      sample.close();
    }
  }
  // AAC and Opus encode whole access units with leading delay and trailing padding.
  const padding = codec === 'aac' ? (4 * 1024) / rate : (2 * 960) / rate;
  if (
    !samples ||
    !Number.isFinite(peak) ||
    Math.abs(first) > padding ||
    Math.abs(end - target) > padding ||
    Math.abs(samples / rate - target) > padding
  ) {
    throw Error(
      'Decoded audio duration does not match the plan (' + samples + ' samples for ' + target + 's)',
    );
  }
  return { codec, sampleRate: rate, samples, peak, start: first, duration: end - first };
}

/** Verify the bytes actually written, not the pre-encode canvas or the muxer's packet count. */
export async function decode(
  url: string,
  expected: Expected,
  onFrame: (canvas: HTMLCanvasElement, n: number) => Promise<void>,
  needsPixels: (n: number) => boolean = () => true,
) {
  const source = new URL(url, location.href);
  if (
    source.origin !== location.origin ||
    source.protocol !== 'http:' ||
    !['127.0.0.1', 'localhost', '[::1]'].includes(source.hostname)
  ) {
    throw Error('Decoding requires a same-origin local video URL');
  }
  const input = new Input({
    source: new UrlSource(source, {
      getRetryDelay: () => null,
      requestInit: { credentials: 'omit', redirect: 'error', cache: 'no-store' },
      maxCacheSize: 16 * 1024 * 1024,
    }),
    formats: [MP4, WEBM],
  });
  const canvas = document.createElement('canvas');
  try {
    const videos = await input.getVideoTracks(), audios = await input.getAudioTracks();
    if (videos.length !== 1) throw Error('Expected one video track');
    if (audios.length > 1 || (expected.audio != null && audios.length !== Number(expected.audio)))
      throw Error('Unexpected audio track count');
    const [video] = videos, [audio] = audios;
    if (!(await video.canDecode())) throw Error('No decodable video track');
    const width = await video.getDisplayWidth();
    const height = await video.getDisplayHeight();
    if (width !== expected.width || height !== expected.height)
      throw Error('Video dimensions differ from the plan');
    const format = (await input.getFormat()) === MP4 ? 'mp4' : 'webm';
    const codec = await video.getCodec();
    const colors = await video.getColorSpace();
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d', { alpha: false });
    if (!ctx) throw Error('2D canvas unavailable');
    // WebM carries timestamps in whole milliseconds. MP4 must meet the original 200 µs gate.
    const tolerance = format === 'webm' ? 0.000501 : 0.0002;
    let n = 0,
      pixelFrames = 0,
      maxPtsError = 0,
      end = 0;
    let pix_fmt: string | null = null;
    let matrix = colors.matrix;
    for await (const sample of new VideoSampleSink(video).samples()) {
      try {
        if (sample.displayWidth !== width || sample.displayHeight !== height)
          throw Error('Unexpected frame size at frame ' + n);
        const error = Math.abs(sample.timestamp - n / expected.fps);
        if (n >= expected.frames || !(error <= tolerance)) {
          throw Error('Video PTS mismatch at frame ' + n + ': ' + sample.timestamp + 's');
        }
        pix_fmt ??= sample.format;
        matrix ??= sample.colorSpace.matrix;
        maxPtsError = Math.max(maxPtsError, error);
        end = sample.timestamp + sample.duration;
        // Validate every decoded frame. Read back pixels only when a consumer will use them.
        if (needsPixels(n)) {
          sample.draw(ctx, 0, 0, width, height);
          await onFrame(canvas, n);
          pixelFrames++;
        }
        n++;
      } finally {
        sample.close();
      }
    }
    if (!n || n !== expected.frames) throw Error('Decoded ' + n + ' frames, expected ' + expected.frames);
    const target = n / expected.fps;
    if (Math.abs(end - target) > 2 * tolerance) throw Error('Video duration mismatch: ' + end + 's');
    const decodedAudio = audio ? await checkAudio(audio, target) : undefined;
    return {
      width,
      height,
      decodedFrames: n,
      pixelFrames,
      nb_frames: String(n),
      format,
      codec_name: codec === 'avc' ? 'h264' : codec,
      avg_frame_rate: expected.fps + '/1',
      color_space: matrix ?? 'unknown',
      pix_fmt,
      duration: end,
      maxPtsError,
      audio: decodedAudio,
    };
  } finally {
    input.dispose();
    canvas.width = canvas.height = 0;
  }
}
