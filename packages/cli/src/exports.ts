import os from 'node:os';
import fs from 'node:fs';
import { type Options } from './common.ts';

export type Variant = { template: string; aspect: string; lang: string };
export function variants(opts: Options): Variant[] {
  const templates: string[] = (opts.template || 'gradient-launch').split(',');
  const languages: string[] = (opts.lang || '').split(',');
  const aspects: string[] | undefined = opts.aspect?.split(',');
  const paths = new Set<string>();
  const list: Variant[] = [];
  for (const lang of languages) {
    if ((!lang && languages.length > 1) || !/^[A-Za-z0-9-]*$/.test(lang) || /^(con|aux|nul|prn|com[0-9]|lpt[0-9])$/i.test(lang))
      throw Error('Invalid language folder');
    for (const template of templates) {
      const options = aspects || [template === 'social-vertical' ? '9:16' : '16:9'];
      for (const aspect of options) {
        if (!['16:9', '9:16', '1:1'].includes(aspect)) throw Error('Invalid aspect');
        const key = [lang.toLowerCase(), template, aspect].join('/');
        if (paths.has(key)) throw Error('Duplicate output ' + key);
        paths.add(key);
        list.push({ lang, template, aspect });
      }
    }
  }
  return list;
}

export function workers(opts: Options, count: number, out: string) {
  // Two HD pages at most. Keep pixel-intensive and low-resource jobs serial.
  if (count <= 1 || opts.jobs === '1' || opts.quality === '4k' || opts.gif || opts.webp ||
      opts.frames || opts.voice || opts.hardware === 'off') return 1;
  const disk = fs.statfsSync(out);
  if (disk.bavail * disk.bsize < 768 * 1024 * 1024) return 1;
  if (opts.jobs === '2') return 2;
  return os.availableParallelism() >= 6 && os.totalmem() >= 8 * 1024 ** 3 ? 2 : 1;
}

// Completion order can differ from the requested order. On failure drain in-flight
// work before the caller closes the browser, releases the output lock or retries.
export async function ordered<T, R>(list: T[], concurrency: number, work: (item: T, encoded: () => void) => Promise<R>) {
  if (!Number.isInteger(concurrency) || concurrency < 1) throw Error('Invalid export worker count');
  const result: R[] = [];
  let next = 0;
  // Share the hardware encoder. Other work can overlap the previous verification,
  // without forcing the first movie to compete with a second encode.
  let gate = Promise.resolve();
  let failure: { cause: unknown } | undefined;
  const worker = async () => {
    while (!failure && next < list.length) {
      const index = next++;
      const before = gate;
      let release!: () => void;
      gate = new Promise<void>((resolve) => { release = resolve; });
      try {
        await before;
        if (!failure) result[index] = await work(list[index], release);
      } catch (cause) {
        failure ??= { cause };
      } finally {
        release();
      }
    }
  };
  await Promise.all(Array.from({ length: Math.min(list.length, concurrency) }, worker));
  if (failure) throw failure.cause;
  return result;
}
