import { resultMeter } from './visual.ts';
import { studioMeter } from './studio/meter.ts';
import { decodeMobile } from './mobile/decode.ts';
import { configureFilmFonts } from './canvas-film.ts';
import { paintMulticam, type MultiJob } from './multicam-film.ts';
import { encode, probe } from './encode.ts';
import { decode } from './verify.ts';
import { animator } from './animation.ts';
import { cameraMeter, motionMeter, type MotionInput } from './motion.ts';
import type { Delivery } from './codec-policy.ts';
import type { Plan } from './plan.ts';

async function send(key: string, data: Uint8Array | Blob) {
  const res = await fetch(key, {
    method: 'POST',
    body: data instanceof Blob ? data : new Uint8Array(data),
  });
  if (!res.ok) throw Error('Cannot write ' + key + ' (' + res.status + ')');
}
async function png(key: string, canvas: HTMLCanvasElement) {
  const image = await new Promise<Blob | null>((ok) => canvas.toBlob(ok, 'image/png'));
  if (!image) throw Error('PNG export failed');
  await send(key, image);
}
async function get(file: string) {
  const res = await fetch(file, { credentials: 'omit', redirect: 'error' });
  if (!res.ok) throw Error('Missing sealed asset');
  return res;
}
const bitmap = async (file: string) => createImageBitmap(await (await get(file)).blob());
export const renderer = {
  probe,
  decodeMobile,
  async multicam(job: MultiJob) {
    await configureFilmFonts();
    return paintMulticam(job, bitmap, send);
  },
  async encode(plan: Plan, opts: Delivery) {
    await configureFilmFonts();
    return encode(plan, opts, {
      image: (name) => bitmap('frame/' + name),
      logo: () => bitmap('logo'),
      wav: async () => (await get('audio')).arrayBuffer(),
      write: (bytes, position) => send('write/' + position, bytes),
      progress: (r) => console.debug('wv-progress', Math.trunc(100 * r)),
    });
  },
  async verify({
    plan,
    opts,
    scroll,
    poster,
    shots,
  }: {
    plan: Plan;
    opts: any;
    scroll: MotionInput[];
    poster: number;
    shots: number[];
  }) {
    const { width, height, fps, frames } = plan;
    const motion = motionMeter(plan, scroll);
    const camera = cameraMeter(plan);
    const studio = studioMeter(plan);
    const results = resultMeter(plan);
    const anim = animator(plan, opts, send);
    const wanted = new Set(shots);
    const output = await decode(
      'movie',
      { width, height, fps, frames: frames.length, audio: opts.audio },
      async (canvas, n) => {
        if (n === poster) await png('poster.png', canvas);
        if (wanted.has(n)) await png(String(n).padStart(6, '0') + '.png', canvas);
        motion?.frame(canvas, n);
        camera?.frame(canvas, n);
        studio?.frame(canvas, n);
        results.frame(canvas, n);
        await anim.frame(canvas, n);
      },
      (n) => Boolean(n === poster || wanted.has(n) || opts.gif || opts.webp ||
        camera?.needsFrame(n) || studio?.needsFrame(n) || results.needsFrame(n) || scroll.some(({ first, after }) => first <= n && n < after)),
    );
    await anim.finish();
    return { output, decodedCamera: camera?.result(), decodedMotion: motion?.result(), studioChecks: studio?.result(),
      decodedResults: results.result() };
  },
};
Object.assign(window, { renderer });
