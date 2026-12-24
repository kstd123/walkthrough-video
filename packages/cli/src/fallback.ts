import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

type Request = { codec?: string; format?: string; hardware?: string };
type Source = {
  format: string;
  codec: string;
  audioCodec?: string;
  bitrate: number;
  frames: number;
  output: { audio?: { peak: number } };
};
type Decoded = {
  output: {
    format: string;
    codec_name: string | null;
    decodedFrames: number;
    color_space: string;
    audio?: { codec: string | null; peak: number };
  };
};
type Report = {
  status: 'skipped' | 'failed' | 'converted';
  reason: string;
  sourceCodec: string;
  durationMs: number;
};

export function eligibleForMP4(opts: Request, format: string) {
  return (
    format === 'webm' &&
    (opts.codec || 'auto').toLowerCase() === 'auto' &&
    (opts.format || 'auto').toLowerCase() === 'auto' &&
    opts.hardware !== 'required'
  );
}

const windows = process.platform === 'win32';
const permitted = (file: string) =>
  windows
    ? /^[a-z]:\\(?:Program Files(?: \(x86\))?\\ffmpeg[^\\]*\\(?:bin\\)?|Windows\\System32\\)ffmpeg\.exe$/i.test(
        file,
      )
    : /^\/(?:usr\/(?:local\/)?bin|opt\/(?:local|homebrew|ffmpeg)\/bin|(?:opt\/homebrew|usr\/local)\/Cellar\/ffmpeg[^/]*\/[^/]+\/bin)\/ffmpeg$/.test(
        file,
      );

// Search PATH in order, never via a shell, PATHEXT, a Windows shim, or the project tree.
// Resolve Homebrew symlinks and re-check both the binary and its containing directories.
export function systemFFmpeg(search = process.env.PATH || '') {
  for (const entry of search.split(path.delimiter)) {
    if (!path.isAbsolute(entry)) continue;
    const candidate = path.join(entry, windows ? 'ffmpeg.exe' : 'ffmpeg');
    if (!permitted(candidate)) continue;
    try {
      const cwd = fs.realpathSync(process.cwd());
      if (fs.realpathSync(entry) === cwd) continue;
      const file = fs.realpathSync(candidate);
      if (!permitted(file) || path.dirname(file) === cwd || !fs.statSync(file).isFile()) continue;
      fs.accessSync(file, fs.constants.X_OK);
      if (!windows) {
        let trusted = true;
        for (let item = file; item !== '/'; item = path.dirname(item)) {
          const stat = fs.statSync(item);
          if (stat.mode & 0o002 || (stat.uid !== 0 && stat.uid !== process.getuid?.())) {
            trusted = false;
            break;
          }
        }
        if (!trusted) continue;
      }
      return file;
    } catch {
      /* Not executable or disappeared while scanning. */
    }
  }
}

export function transcodeArgs(fps: number, bitrate: number, audio: boolean) {
  if (![30, 60].includes(fps) || !Number.isSafeInteger(bitrate) || bitrate <= 0 || bitrate > 0xffffffff) {
    throw Error('Invalid source video settings.');
  }
  return [
    '-nostdin',
    '-hide_banner',
    '-loglevel',
    'error',
    '-n',
    '-protocol_whitelist',
    'file',
    '-f',
    'matroska',
    '-i',
    'partial',
    '-map',
    '0:v:0',
    ...(audio ? ['-map', '0:a:0'] : ['-an']),
    '-map_metadata',
    '-1',
    '-map_chapters',
    '-1',
    // WebM has millisecond precision. Rebuild the exact cadence from already verified frame order.
    '-vf',
    'settb=1/' + fps + ',setpts=N',
    '-r',
    String(fps),
    '-video_track_timescale',
    '90000',
    '-c:v',
    'libx264',
    '-preset',
    'veryfast',
    '-b:v',
    String(bitrate),
    '-pix_fmt',
    'yuv420p',
    '-colorspace',
    'bt709',
    '-color_primaries',
    'bt709',
    '-color_trc',
    'bt709',
    '-color_range',
    'tv',
    ...(audio ? ['-af', 'asetpts=N/SR/TB', '-c:a', 'aac', '-b:a', '192k', '-ar', '48000', '-ac', '1'] : []),
    '-movflags',
    '+faststart',
    '-f',
    'mp4',
    'candidate.mp4',
  ];
}

function convert(binary: string, cwd: string, args: string[], timeout: number) {
  return new Promise<'cancelled' | 'failed' | 'timeout' | 'ok'>((resolve) => {
    const env: NodeJS.ProcessEnv = { LANG: 'C' };
    if (windows) env.SystemRoot = process.env.SystemRoot;
    const child = spawn(binary, args, { cwd, env, windowsHide: true, stdio: 'ignore', shell: false });
    let cancelled = false,
      expired = false;
    const cancel = () => {
      cancelled = true;
      child.kill('SIGKILL');
    };
    const timer = setTimeout(() => {
      expired = true;
      child.kill('SIGKILL');
    }, timeout);
    process.once('SIGINT', cancel);
    process.once('SIGTERM', cancel);
    const finish = (code: number | null) => {
      clearTimeout(timer);
      process.off('SIGINT', cancel);
      process.off('SIGTERM', cancel);
      resolve(cancelled ? 'cancelled' : expired ? 'timeout' : code === 0 ? 'ok' : 'failed');
    };
    child.once('error', () => finish(null));
    child.once('close', finish);
  });
}

/** Keep the verified WebM and all derived stills untouched until the candidate passes a full browser decode. */
export async function tryMP4<T extends Decoded>(
  work: string,
  opts: Request,
  source: Source,
  fps: number,
  verify: (directory: string, file: string) => Promise<T>,
) {
  if (!eligibleForMP4(opts, source.format)) return;
  const start = Date.now();
  const report = (status: Report['status'], reason: string): Report => ({
    status,
    reason,
    sourceCodec: source.codec,
    durationMs: Date.now() - start,
  });
  if (process.env.WV_NO_TRANSCODE === '1')
    return { report: report('skipped', 'System transcoding is disabled by WV_NO_TRANSCODE=1.') };
  const binary = systemFFmpeg();
  if (!binary) return { report: report('skipped', 'No trusted system FFmpeg was found on PATH.') };
  let phase: 'convert' | 'verify' = 'convert';
  let cancelled = false;
  try {
    const args = transcodeArgs(fps, source.bitrate, !!source.audioCodec);
    const result = await convert(
      binary,
      work,
      args,
      Math.min(900000, Math.max(45000, (source.frames / fps) * 8000)),
    );
    if (result === 'cancelled') {
      cancelled = true;
      throw Error('Transcoding cancelled.');
    }
    if (result === 'timeout') return { report: report('failed', 'System FFmpeg timed out.') };
    if (result !== 'ok')
      return {
        report: report('failed', 'System FFmpeg could not encode the requested H.264 or AAC tracks.'),
      };
    phase = 'verify';
    const file = path.join(work, 'candidate.mp4');
    const folder = fs.mkdtempSync(path.join(work, 'checked-'));
    const qa = await verify(folder, file);
    const out = qa.output;
    if (
      out.format !== 'mp4' ||
      out.codec_name !== 'h264' ||
      out.decodedFrames !== source.frames ||
      out.color_space !== 'bt709' ||
      (source.audioCodec ? out.audio?.codec !== 'aac' : !!out.audio) ||
      ((source.output.audio?.peak || 0) > 0 && !out.audio?.peak)
    )
      throw Error('Unexpected candidate stream.');
    return {
      report: report('converted', 'Verified a system FFmpeg H.264 MP4.'),
      candidate: { file, folder, qa },
    };
  } catch (error) {
    if (cancelled) throw error;
    return {
      report: report(
        'failed',
        phase === 'verify'
          ? 'The converted MP4 failed browser verification.'
          : 'System transcoding was unavailable.',
      ),
    };
  }
}
